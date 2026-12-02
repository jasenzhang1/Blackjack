/** Data, tabs and small pieces shared by the Poker Coach pages. */
import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Modal } from '../../../components/ui';
import { parseCard, type HCard } from '../../../holdem/cards';
import { gradeHand, VERDICT_LABEL, type HandGrade } from '../../../holdem/grade';
import { heroStats, parseHistory, verdicts, type Hand, type HeroStats, type Verdict } from '../../../holdem/history';
import { deleteUpload, listUploads, saveUpload, type Upload } from '../../../holdem/historyStore';
import { Link } from '../../../router';

export const fmtBB = (x: number, d = 1) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(d)} bb`;
export const fmtDate = (t: number | null) => (t === null ? '' : new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }));
export const fmtRate = (v: Verdict) => (v.value === null ? '—' : !Number.isFinite(v.value) ? '∞' : v.pct ? `${Math.round(v.value * 100)}%` : v.value.toFixed(1));
export const fmtRange = (v: Verdict) => (v.pct ? `${Math.round(v.lo * 100)}–${Math.round(v.hi * 100)}%` : `${v.lo}–${v.hi}`);
export const NO_TRENDS = 'Upload more data to see your trends.';

export function cardsOf(codes: readonly string[] | null | undefined): HCard[] {
  if (!codes) return [];
  try {
    return codes.map(parseCard);
  } catch {
    return [];
  }
}

// ---- data ---------------------------------------------------------------------------------------

let cache: Promise<Upload[]> | null = null;
const listeners = new Set<() => void>();
function reload(): void {
  cache = null;
  for (const l of listeners) l();
}

export interface CoachData {
  loading: boolean;
  uploads: Upload[];
  /** Newest first. */
  hands: Hand[];
  grades: Map<string, HandGrade | null>;
  stats: HeroStats;
  verdicts: Verdict[];
  /** At least one stat has enough hands to judge. */
  hasTrends: boolean;
}

export function useCoachData(): CoachData {
  const [uploads, setUploads] = useState<Upload[] | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const l = () => setTick((t) => t + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  useEffect(() => {
    let live = true;
    cache ??= listUploads().catch(() => []);
    void cache.then((u) => live && setUploads(u));
    return () => {
      live = false;
    };
  }, [tick]);
  return useMemo(() => {
    const list = uploads ?? [];
    const hands = list.flatMap((u) => u.hands).sort((a, b) => (b.date ?? 0) - (a.date ?? 0));
    const stats = heroStats(hands);
    const vs = verdicts(stats);
    return {
      loading: uploads === null,
      uploads: list,
      hands,
      grades: new Map(hands.map((h) => [h.id, gradeHand(h)])),
      stats,
      verdicts: vs,
      hasTrends: vs.some((v) => v.status !== 'few'),
    };
  }, [uploads]);
}

export async function removeUpload(id: string): Promise<void> {
  await deleteUpload(id);
  reload();
}

/** Parses and saves files or pasted text; returns a one-line result. */
export async function importText(existing: readonly Hand[], name: string, text: string): Promise<{ ok: boolean; text: string; added: Hand[] }> {
  const r = parseHistory(text);
  const seen = new Set(existing.map((h) => h.id));
  const fresh = r.hands.filter((h) => !seen.has(h.id) && (seen.add(h.id), true));
  const dupes = r.hands.length - fresh.length;
  if (!fresh.length) return { ok: false, added: [], text: r.unknownFormat ? `${name}: no hands found.` : dupes ? `${name}: already uploaded.` : `${name}: no Hold'em hands.` };
  await saveUpload({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, added: Date.now(), hands: fresh, skipped: r.skipped });
  reload();
  return { ok: true, added: fresh, text: `${name}: ${fresh.length} hands added.` };
}

// ---- layout -------------------------------------------------------------------------------------

const TABS = [
  { to: '/holdem/coach', label: 'Overview' },
  { to: '/holdem/coach/hands', label: 'Hands' },
  { to: '/holdem/coach/trends', label: 'Trends' },
  { to: '/holdem/coach/chat', label: 'Coach' },
  { to: '/holdem/coach/uploads', label: 'Uploads' },
];

export function CoachPage({ children, tab }: { children: ReactNode; tab?: string }) {
  return (
    <main className="page holdem-page coach-page">
      <div className="page-head">
        <h1>Poker Coach</h1>
      </div>
      <nav className="coach-tabs" aria-label="Poker Coach">
        {TABS.map((t) => (
          <Link key={t.to} to={t.to} className={`coach-tab ${tab === t.to ? 'active' : ''}`}>
            {t.label}
          </Link>
        ))}
      </nav>
      {children}
    </main>
  );
}

/** Shown on every tab until something is uploaded. */
export function EmptyState() {
  return (
    <div className="panel coach-empty">
      <p>No hands yet.</p>
      <Link to="/holdem/coach/uploads" className="btn primary">
        Upload hands
      </Link>
    </div>
  );
}

export function GradeBadge({ g }: { g: HandGrade | null | undefined }) {
  if (!g) return <span className="muted">—</span>;
  return (
    <span className="grade-badges">
      {g.boring && <span className="vbadge boring">Boring</span>}
      <span className={`vbadge ${g.verdict}`}>{VERDICT_LABEL[g.verdict]}</span>
    </span>
  );
}

// ---- upload widgets -----------------------------------------------------------------------------

export function UploadZone({ onFiles, onPaste }: { onFiles: (f: FileList | File[]) => void; onPaste: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (e.dataTransfer.files.length) onFiles(e.dataTransfer.files);
  };
  return (
    <div
      className={`panel dropzone ${over ? 'over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <div className="dz-title">Drop hand histories here</div>
      <div className="muted small">PokerStars · GGPoker · ACR · Poker Now</div>
      <div className="row" style={{ justifyContent: 'center', marginTop: 12 }}>
        <button className="btn primary" onClick={() => input.current?.click()}>
          Choose files
        </button>
        <button className="btn" onClick={onPaste}>
          Paste
        </button>
      </div>
      <input
        ref={input}
        type="file"
        accept=".txt,.json,text/plain,application/json"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files?.length) onFiles(e.target.files);
          e.target.value = '';
        }}
      />
    </div>
  );
}

export function PasteModal({ onClose, onImport }: { onClose: () => void; onImport: (text: string) => void }) {
  const [text, setText] = useState('');
  return (
    <Modal
      title="Paste hands"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!text.trim()} onClick={() => onImport(text)}>
            Import
          </button>
        </>
      }
    >
      <textarea className="paste-area" value={text} onChange={(e) => setText(e.target.value)} autoFocus spellCheck={false} />
    </Modal>
  );
}
