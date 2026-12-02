/**
 * Accounts and cloud-saved stats (Supabase Auth + Postgres with row-level security).
 *
 * Data model (see supabase/schema.sql):
 *   user_stats    (user_id, data jsonb)               rules, prefs, cells, quiz, trainer, drills, watch
 *   user_sessions (user_id, id, report jsonb, ended)  one row per report card
 *
 * On sign-in the device's progress and the account's are merged (nothing is lost), written back to
 * both, and from then on every local save is pushed to the account (debounced).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { useSyncExternalStore } from 'react';
import { supabaseConfig } from '../supabase.config';
import type { SessionReport } from '../table/report';
import { mergeData, SYNC_KEYS, type Blob, type SyncKey } from './merge';
import { load, onSave, saveQuiet } from './storage';

export const cloudEnabled = Boolean(supabaseConfig.url && supabaseConfig.anonKey);

export interface CloudUser {
  uid: string;
  email: string | null;
  name: string | null;
  photo: string | null;
}

export interface CloudState {
  ready: boolean;
  user: CloudUser | null;
  syncing: boolean;
  lastSync: number | null;
  error: string | null;
  /** The user arrived from a password-reset email and should choose a new password. */
  recovery: boolean;
  /** The account server did not answer (Supabase project paused or down, or the device is offline). */
  unreachable: boolean;
}

let state: CloudState = { ready: !cloudEnabled, user: null, syncing: false, lastSync: null, error: null, recovery: false, unreachable: false };
const subs = new Set<() => void>();
function setState(p: Partial<CloudState>): void {
  state = { ...state, ...p };
  for (const s of subs) s();
}

export function useCloud(): CloudState {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => state,
  );
}

// ---- lazy client --------------------------------------------------------------------------------

let clientPromise: Promise<SupabaseClient> | null = null;
function client(): Promise<SupabaseClient> {
  clientPromise ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(supabaseConfig.url, supabaseConfig.anonKey, {
      // PKCE returns "?code=…" in the query string, which leaves the app's #/route hash alone.
      auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true },
    }),
  );
  return clientPromise;
}

/** Where OAuth / email links should come back to (this page, without the #route). */
function returnUrl(): string {
  return window.location.origin + window.location.pathname;
}

const ROUTE_KEY = 'bjlab.returnRoute';

// ---- auth ---------------------------------------------------------------------------------------

type AuthUser = { id: string; email?: string | null; user_metadata?: Record<string, unknown> };

function toCloudUser(u: AuthUser | null | undefined): CloudUser | null {
  if (!u?.id) return null;
  const meta = (u.user_metadata ?? {}) as Record<string, string | undefined>;
  return { uid: u.id, email: u.email ?? null, name: meta.full_name ?? meta.name ?? null, photo: meta.avatar_url ?? meta.picture ?? null };
}

/**
 * The user saved by Supabase in this browser (its default storage key is sb-<project ref>-auth-token).
 * Read directly so the account button can show at once: Supabase reports the session only after its
 * start-up finishes, which waits on a network token refresh when the saved token has expired.
 */
function storedUser(): CloudUser | null {
  try {
    const ref = new URL(supabaseConfig.url).hostname.split('.')[0];
    const raw = localStorage.getItem(`sb-${ref}-auth-token`);
    if (!raw) return null;
    const s = JSON.parse(raw) as { user?: AuthUser; currentSession?: { user?: AuthUser } };
    return toCloudUser(s.user ?? s.currentSession?.user);
  } catch {
    return null;
  }
}

/** How long to wait for Supabase before showing the account button anyway. */
const READY_TIMEOUT_MS = 4000;

/** The user whose stats are being synced (set only from Supabase's own auth events). */
let syncedUid: string | null = null;

/** Message for when the account server cannot be reached. */
export function unreachableMessage(): string {
  return typeof navigator !== 'undefined' && navigator.onLine === false
    ? "You're offline. Your progress is still saved on this device."
    : "Can't reach the account server right now. Your progress is still saved on this device.";
}

/** Does the Supabase project answer at all? Any HTTP reply counts; only a failed request does not. */
async function serverAnswers(): Promise<boolean> {
  const ctl = new AbortController();
  const t = window.setTimeout(() => ctl.abort(), 6000);
  try {
    await fetch(`${supabaseConfig.url}/auth/v1/health`, { headers: { apikey: supabaseConfig.anonKey }, signal: ctl.signal });
    return true;
  } catch {
    return false;
  } finally {
    window.clearTimeout(t);
  }
}

/** Checks the server again (for example when the sign-in dialog opens) and updates `unreachable`. */
export async function recheckServer(): Promise<void> {
  if (!cloudEnabled) return;
  const ok = await serverAnswers();
  if (ok && state.unreachable) setState({ unreachable: false, error: null });
  else if (!ok) setState({ unreachable: true, error: unreachableMessage() });
}

export function initCloud(): void {
  if (!cloudEnabled) return;
  const saved = storedUser();
  if (saved) setState({ ready: true, user: saved });
  const fallback = window.setTimeout(() => {
    if (!state.ready) setState({ ready: true });
  }, READY_TIMEOUT_MS);
  void serverAnswers().then((ok) => {
    if (ok) return;
    // Keep showing the saved account: the login is not gone, the server just cannot confirm it.
    setState({ ready: true, unreachable: true, error: unreachableMessage(), user: state.user ?? saved });
  });
  client()
    .then((sb) => {
      sb.auth.onAuthStateChange((event, session) => {
        window.clearTimeout(fallback);
        const confirmed = toCloudUser(session?.user);
        // While the server is unreachable, Supabase may report no session only because it could not
        // refresh the saved one: keep showing that account rather than looking signed out.
        const user = confirmed ?? (state.unreachable && saved && event !== 'SIGNED_OUT' ? saved : null);
        const changed = (confirmed?.uid ?? null) !== syncedUid;
        syncedUid = confirmed?.uid ?? null;
        setState({ ready: true, user, recovery: event === 'PASSWORD_RECOVERY' ? true : state.recovery });
        if (changed) {
          // setTimeout: Supabase recommends not awaiting other calls inside this callback.
          if (confirmed) window.setTimeout(() => void syncOnLogin(confirmed.uid), 0);
          else stopAutoSync();
        }
        if (user) restoreRoute();
      });
    })
    .catch((e) => setState({ ready: true, error: friendly(e) }));
}

function restoreRoute(): void {
  try {
    const r = sessionStorage.getItem(ROUTE_KEY);
    if (r) {
      sessionStorage.removeItem(ROUTE_KEY);
      if (r !== window.location.hash) window.location.hash = r;
    }
    // Drop "?code=…" left over from the OAuth redirect.
    if (window.location.search) window.history.replaceState(null, '', returnUrl() + window.location.hash);
  } catch {
    /* ignore */
  }
}

export async function signInWithGoogle(): Promise<void> {
  const sb = await client();
  try {
    sessionStorage.setItem(ROUTE_KEY, window.location.hash);
  } catch {
    /* ignore */
  }
  const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: returnUrl() } });
  if (error) throw error;
}

/* ---------- Google's own sign-in button (Google Identity Services) ---------- */

interface GsiId {
  initialize(cfg: { client_id: string; callback: (r: { credential: string }) => void; nonce: string; use_fedcm_for_prompt?: boolean }): void;
  renderButton(el: HTMLElement, opts: Record<string, unknown>): void;
}
declare global {
  interface Window {
    google?: { accounts: { id: GsiId } };
  }
}

let gsiLoad: Promise<GsiId> | null = null;
function loadGsi(): Promise<GsiId> {
  gsiLoad ??= new Promise<GsiId>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => (window.google?.accounts?.id ? resolve(window.google.accounts.id) : reject(new Error('Google sign-in unavailable')));
    s.onerror = () => {
      gsiLoad = null;
      reject(new Error('Google sign-in unavailable'));
    };
    document.head.appendChild(s);
  });
  return gsiLoad;
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

export const googleButtonEnabled = Boolean(supabaseConfig.googleClientId);

/**
 * Renders Google's sign-in button into `el`. Google returns an ID token, which Supabase exchanges
 * for a session (the hashed nonce goes to Google, the raw one to Supabase). Rejects if Google's
 * script can't load, so the caller can fall back to the redirect flow.
 */
export async function renderGoogleButton(el: HTMLElement, width: number, onError: (msg: string) => void): Promise<void> {
  const gsi = await loadGsi();
  const raw = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  const hashed = await sha256Hex(raw);
  gsi.initialize({
    client_id: supabaseConfig.googleClientId,
    nonce: hashed,
    callback: async ({ credential }) => {
      try {
        const sb = await client();
        const { error } = await sb.auth.signInWithIdToken({ provider: 'google', token: credential, nonce: raw });
        if (error) throw error;
      } catch (e) {
        onError(friendly(e));
      }
    },
  });
  el.replaceChildren();
  gsi.renderButton(el, { type: 'standard', theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with', logo_alignment: 'center', width: Math.min(400, Math.round(width)) });
}

export async function signInWithEmail(email: string, password: string): Promise<void> {
  const sb = await client();
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
}

/** Returns true when the project requires the user to confirm their email before signing in. */
export async function createAccount(email: string, password: string): Promise<boolean> {
  const sb = await client();
  const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: returnUrl() } });
  if (error) throw error;
  return !data.session;
}

export async function resetPassword(email: string): Promise<void> {
  const sb = await client();
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: returnUrl() });
  if (error) throw error;
}

export async function setNewPassword(password: string): Promise<void> {
  const sb = await client();
  const { error } = await sb.auth.updateUser({ password });
  if (error) throw error;
  setState({ recovery: false });
}

/** Signs out and clears the synced stats from this browser (they stay safe in the account). */
export async function signOutCloud(): Promise<void> {
  const sb = await client();
  await flush();
  stopAutoSync();
  currentUid = null;
  await sb.auth.signOut();
  for (const k of SYNC_KEYS) saveQuiet(k, undefined);
  window.dispatchEvent(new Event('bjlab-sync'));
}

export function friendly(e: unknown): string {
  const err = e as { code?: string; message?: string; status?: number; name?: string };
  const msg = err?.message ?? '';
  const byCode: Record<string, string> = {
    invalid_credentials: 'Wrong email or password.',
    email_not_confirmed: 'Confirm your email first (check your inbox for the link).',
    user_already_exists: 'An account with this email already exists. Sign in instead.',
    weak_password: 'Use a stronger password (at least 6 characters).',
    over_email_send_rate_limit: 'Too many emails sent. Try again in a few minutes.',
    over_request_rate_limit: 'Too many attempts. Try again in a few minutes.',
    validation_failed: 'Check the email address and password.',
    provider_disabled: 'Google sign-in is not enabled for this site yet.',
    email_provider_disabled: 'Email sign-in is not enabled for this site yet.',
  };
  if (err?.code && byCode[err.code]) return byCode[err.code];
  if (/Invalid API key|No API key/i.test(msg)) return 'Accounts are misconfigured: the Supabase key is not valid.';
  if (/Failed to fetch|NetworkError|Load failed|fetch failed/i.test(msg) || err?.name === 'AuthRetryableFetchError') return unreachableMessage();
  if (/row-level security|permission denied/i.test(msg)) return 'Your stats could not be saved: check the database policies (supabase/schema.sql).';
  if (/relation .* does not exist|Could not find the table/i.test(msg)) return 'The stats tables are missing: run supabase/schema.sql in the SQL editor.';
  return msg || 'Something went wrong.';
}

// ---- sync ---------------------------------------------------------------------------------------

function localBlob(): Blob {
  const b: Blob = {};
  for (const k of SYNC_KEYS) {
    const v = load<unknown>(k, undefined);
    if (v !== undefined) b[k] = v;
  }
  return b;
}

/** Session id → `end` timestamp as currently stored in the account. */
let pushedSessions = new Map<string, number>();

async function readCloud(uid: string): Promise<Blob> {
  const sb = await client();
  const out: Blob = {};
  const stats = await sb.from('user_stats').select('data').eq('user_id', uid).maybeSingle();
  if (stats.error) throw stats.error;
  const data = (stats.data?.data ?? null) as Partial<Record<SyncKey, unknown>> | null;
  if (data) Object.assign(out, data);
  const sess = await sb.from('user_sessions').select('id, report, ended').eq('user_id', uid);
  if (sess.error) throw sess.error;
  pushedSessions = new Map();
  const list: SessionReport[] = [];
  for (const row of sess.data ?? []) {
    list.push(row.report as SessionReport);
    pushedSessions.set(row.id as string, Number(row.ended));
  }
  if (list.length) out.sessions = list;
  return out;
}

async function writeCloud(uid: string, blob: Blob): Promise<void> {
  const sb = await client();
  const data: Partial<Record<SyncKey, unknown>> = {};
  for (const k of SYNC_KEYS) if (k !== 'sessions' && blob[k] !== undefined) data[k] = blob[k];
  const up = await sb.from('user_stats').upsert({ user_id: uid, data, updated_at: new Date().toISOString() });
  if (up.error) throw up.error;

  const sessions = (blob.sessions as SessionReport[] | undefined) ?? [];
  const changed = sessions.filter((s) => pushedSessions.get(s.id) !== s.end);
  if (changed.length) {
    // JSON round-trip drops `undefined` fields so the jsonb payload is clean.
    const rows = changed.map((s) => ({ user_id: uid, id: s.id, report: JSON.parse(JSON.stringify(s)), ended: s.end }));
    const r = await sb.from('user_sessions').upsert(rows);
    if (r.error) throw r.error;
  }
  const ids = new Set(sessions.map((s) => s.id));
  const gone = Array.from(pushedSessions.keys()).filter((id) => !ids.has(id));
  if (gone.length) {
    const d = await sb.from('user_sessions').delete().eq('user_id', uid).in('id', gone);
    if (d.error) throw d.error;
  }
  pushedSessions = new Map(sessions.map((s) => [s.id, s.end]));
}

let unsub: (() => void) | null = null;
let timer: number | null = null;
let currentUid: string | null = null;

async function syncOnLogin(uid: string): Promise<void> {
  currentUid = uid;
  setState({ syncing: true, error: null });
  try {
    const merged = mergeData(localBlob(), await readCloud(uid));
    for (const k of SYNC_KEYS) saveQuiet(k, merged[k]);
    window.dispatchEvent(new Event('bjlab-sync'));
    await writeCloud(uid, merged);
    setState({ syncing: false, lastSync: Date.now() });
    startAutoSync();
  } catch (e) {
    setState({ syncing: false, error: `Couldn't sync: ${friendly(e)}` });
  }
}

function startAutoSync(): void {
  stopAutoSync();
  unsub = onSave((key) => {
    if (!(SYNC_KEYS as readonly string[]).includes(key)) return;
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(() => void flush(), 1500);
  });
}

function stopAutoSync(): void {
  unsub?.();
  unsub = null;
  if (timer) window.clearTimeout(timer);
  timer = null;
}

async function flush(): Promise<void> {
  if (!currentUid || !unsub) return;
  if (timer) window.clearTimeout(timer);
  timer = null;
  setState({ syncing: true });
  try {
    await writeCloud(currentUid, localBlob());
    setState({ syncing: false, lastSync: Date.now(), error: null });
  } catch (e) {
    setState({ syncing: false, error: `Couldn't save to your account: ${friendly(e)}` });
  }
}

// ---- edge functions -----------------------------------------------------------------------------

/** URL of a Supabase Edge Function. */
export const functionUrl = (name: string): string => `${supabaseConfig.url}/functions/v1/${name}`;

/** The signed-in user's access token (null when signed out or cloud is off). */
export async function accessToken(): Promise<string | null> {
  if (!cloudEnabled) return null;
  const sb = await client();
  const { data } = await sb.auth.getSession();
  return data.session?.access_token ?? null;
}

export const anonKey = (): string => supabaseConfig.anonKey;
