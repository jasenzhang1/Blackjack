/**
 * Poker Coach chat: a Supabase Edge Function that passes a player's conversation about their own
 * hands to Claude and streams the reply back. The Anthropic key stays here, as a function secret.
 *
 * Request  (POST, Authorization: Bearer <user access token>)
 *   { context: string, messages: { role: 'user' | 'assistant', content: string }[] }
 * Response (application/x-ndjson), one JSON object per line:
 *   { t: 'delta', text } … then { t: 'done' } or { t: 'error', message }
 *
 * Deploy:  supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
 *          supabase functions deploy poker-coach
 */
import Anthropic from 'npm:@anthropic-ai/sdk';
import { createClient } from 'npm:@supabase/supabase-js@2';

const MODEL = 'claude-opus-5-5';
const MAX_MESSAGES = 60;
const MAX_MESSAGE_CHARS = 4000;
const MAX_CONTEXT_CHARS = 40000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const SYSTEM = `You are a poker coach inside a training app. The player has uploaded hand histories from their own online No-Limit Hold'em games and wants to get better. Most players here are beginners or improving recreational players.

How you coach:
- Coach by asking first. When a hand is under review, find the one or two decisions that mattered most and ask the player what they were thinking at that moment (what they put the opponent on, what they hoped would happen, why that size) before you give your view. Ask one question at a time.
- When they answer, take their reasoning seriously: say what was sound in it, then where it went wrong and why, with the numbers that matter (pot odds, equity needed, stack-to-pot ratio, how many better hands call).
- Use plain language. The first time you use a poker term (c-bet, 3-bet, SPR, range, blockers, value bet, fold equity…), explain it in a few words.
- Give amounts in big blinds. Write cards with suit symbols, like A♥ K♠ 10♦.
- Keep replies short: a few sentences, or a short list when comparing options. End with a question or a concrete thing to practise when it helps.
- Say when a decision is close. Do not present a single "correct" play as certain when good players would disagree.
- Work only from what the hand history and the player tell you. Online hand histories do not show opponents' cards unless they reached showdown, or any reads, timing or table talk: ask instead of assuming.
- Stick to improving their poker. If they ask about something else, say briefly that you are here for their poker and steer back.

The player's data follows: their overall stats (compared with typical ranges for a winning 6-max cash player) and, when they opened one, the hand being reviewed.`;

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

function bad(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: message }), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

function validMessages(x: unknown): x is ChatMessage[] {
  if (!Array.isArray(x) || x.length < 1 || x.length > MAX_MESSAGES) return false;
  return x.every(
    (m, i) =>
      m &&
      typeof m === 'object' &&
      (m as ChatMessage).role === (i % 2 === 0 ? 'user' : 'assistant') &&
      typeof (m as ChatMessage).content === 'string' &&
      (m as ChatMessage).content.trim().length > 0 &&
      (m as ChatMessage).content.length <= MAX_MESSAGE_CHARS,
  );
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return bad(405, 'POST only');

  // Signed-in users only (the anon key alone is not enough).
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return bad(401, 'Sign in to talk with the coach.');
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!);
  const { data: auth, error: authError } = await supabase.auth.getUser(token);
  if (authError || !auth.user) return bad(401, 'Sign in to talk with the coach.');

  let body: { context?: unknown; messages?: unknown };
  try {
    body = await req.json();
  } catch {
    return bad(400, 'Invalid JSON');
  }
  const context = typeof body.context === 'string' ? body.context.slice(0, MAX_CONTEXT_CHARS) : '';
  if (!validMessages(body.messages) || body.messages[body.messages.length - 1].role !== 'user') return bad(400, 'Invalid messages');
  const messages = body.messages;

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!apiKey) return bad(500, 'The coach is not configured yet.');
  const client = new Anthropic({ apiKey });

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: unknown) => controller.enqueue(encoder.encode(JSON.stringify(obj) + '\n'));
      try {
        const s = client.beta.messages.stream({
          model: MODEL,
          max_tokens: 16000, // replies are short; this caps cost on a public endpoint
          thinking: { type: 'adaptive' },
          output_config: { effort: 'medium' },
          // On a safety decline, the API re-runs the request on a fallback model.
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          cache_control: { type: 'ephemeral' },
          system: [
            { type: 'text', text: SYSTEM },
            { type: 'text', text: context || 'No stats or hand provided.' },
          ],
          messages,
          metadata: { user_id: auth.user.id },
        });
        for await (const event of s) {
          if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') send({ t: 'delta', text: event.delta.text });
        }
        const final = await s.finalMessage();
        if (final.stop_reason === 'refusal') send({ t: 'error', message: 'The coach could not answer that. Try rephrasing.' });
        else send({ t: 'done' });
      } catch (err) {
        console.error(err);
        const message =
          err instanceof Anthropic.RateLimitError
            ? 'The coach is busy. Try again in a minute.'
            : err instanceof Anthropic.AuthenticationError
              ? 'The coach is not configured correctly.'
              : err instanceof Anthropic.APIError && (err.status ?? 0) >= 500
                ? 'The coach is unavailable right now. Try again shortly.'
                : 'Something went wrong.';
        send({ t: 'error', message });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, { headers: { ...CORS, 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-cache' } });
});
