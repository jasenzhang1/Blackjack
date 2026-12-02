import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cloudEnabled, useCloud } from '../state/cloud';
import { askCoach, CoachError, loadChat, saveChat, type ChatMessage } from './coachApi';
import { SuitText } from './SuitText';

/** Light formatting for coach replies: paragraphs, "- " lists and **bold**. */
function Rich({ text }: { text: string }) {
  const inline = (s: string): ReactNode[] =>
    s.split(/(\*\*[^*]+\*\*)/g).map((p, i) =>
      p.startsWith('**') && p.endsWith('**') ? (
        <strong key={i}>
          <SuitText text={p.slice(2, -2)} />
        </strong>
      ) : (
        <SuitText key={i} text={p} />
      ),
    );
  const blocks = text.split(/\n{2,}/);
  return (
    <>
      {blocks.map((b, i) => {
        const lines = b.split('\n');
        if (lines.every((l) => /^\s*([-*•]|\d+\.)\s/.test(l)))
          return (
            <ul key={i}>
              {lines.map((l, j) => (
                <li key={j}>{inline(l.replace(/^\s*([-*•]|\d+\.)\s/, ''))}</li>
              ))}
            </ul>
          );
        return <p key={i}>{lines.flatMap((l, j) => (j ? [<br key={`b${j}`} />, ...inline(l)] : inline(l)))}</p>;
      })}
    </>
  );
}

/**
 * A conversation with the coach about one topic (a hand, or the player's overall game). The
 * history is kept per topic in this browser.
 */
export function CoachChat({ topic, context, starters }: { topic: string; context: string; starters: string[] }) {
  const cloud = useCloud();
  const [msgs, setMsgs] = useState<ChatMessage[]>(() => loadChat(topic));
  const [draft, setDraft] = useState('');
  const [streaming, setStreaming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [msgs.length, streaming]);

  const send = async (text: string) => {
    const t = text.trim();
    if (!t || streaming !== null) return;
    const next: ChatMessage[] = [...msgs, { role: 'user', content: t }];
    setMsgs(next);
    setDraft('');
    setError(null);
    setStreaming('');
    const ctl = new AbortController();
    abort.current = ctl;
    try {
      const reply = await askCoach(context, next.slice(-59), setStreaming, ctl.signal);
      const done: ChatMessage[] = [...next, { role: 'assistant', content: reply }];
      setMsgs(done);
      saveChat(topic, done);
    } catch (e) {
      if (ctl.signal.aborted) {
        setMsgs(msgs);
        setDraft(t);
      } else {
        // Keep the question so it can be sent again; drop it from the thread (roles must alternate).
        setMsgs(msgs);
        setDraft(t);
        setError(e instanceof CoachError ? e.message : 'The coach is unavailable right now.');
      }
    } finally {
      setStreaming(null);
      abort.current = null;
    }
  };

  const clear = () => {
    setMsgs([]);
    saveChat(topic, []);
    setError(null);
  };

  if (!cloudEnabled || !cloud.user) {
    return (
      <div className="coach-chat">
        <p className="muted">{cloudEnabled ? 'Sign in to talk with the coach.' : 'The coach needs accounts, which are off on this site.'}</p>
      </div>
    );
  }

  return (
    <div className="coach-chat">
      <div className="coach-msgs">
        {msgs.length === 0 && streaming === null && (
          <div className="coach-starters">
            {starters.map((s) => (
              <button key={s} className="btn small" onClick={() => send(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`coach-msg ${m.role}`}>
            {m.role === 'assistant' ? <Rich text={m.content} /> : m.content}
          </div>
        ))}
        {streaming !== null && <div className="coach-msg assistant">{streaming ? <Rich text={streaming} /> : <span className="muted">Thinking…</span>}</div>}
        {error && <div className="callout bad">{error}</div>}
        <div ref={end} />
      </div>
      <form
        className="coach-input"
        onSubmit={(e) => {
          e.preventDefault();
          void send(draft);
        }}
      >
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void send(draft);
            }
          }}
          placeholder="Reply to the coach…"
          rows={2}
          maxLength={4000}
        />
        <div className="row tight">
          {streaming !== null ? (
            <button type="button" className="btn" onClick={() => abort.current?.abort()}>
              Stop
            </button>
          ) : (
            <button type="submit" className="btn primary" disabled={!draft.trim()}>
              Send
            </button>
          )}
          {msgs.length > 0 && streaming === null && (
            <button type="button" className="btn ghost small" onClick={clear}>
              Clear
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
