/** Mistake Chart: every practiced spot with a backup play, scored separately for each decision. */
import { rankLabel } from '../engine/cards';
import { ACTION_NAMES } from '../engine/ev';
import { rowLabel } from '../engine/hand';
import { bestOf, cellKey, hasBackup, type StrategyTable } from '../engine/strategy';
import { missScore } from '../state/practice';
import { casesOf, type CaseStat, type CellStat } from '../state/progress';
import { Tag } from './ui';

function Score({ play, s }: { play: string; s: CaseStat }) {
  return (
    <span className="bp-score num">
      <Tag a={play} />
      {s.attempts ? (
        <>
          <b className={s.correct < s.attempts ? 'bad' : 'good'}>{Math.round((s.correct / s.attempts) * 100)}%</b>
          <span className="muted small">
            {s.correct}/{s.attempts}
          </span>
        </>
      ) : (
        <span className="muted">—</span>
      )}
    </span>
  );
}

export function BackupPlays({ table, rows, stats, onPick }: { table: StrategyTable; rows: string[]; stats: Record<string, CellStat>; onPick: (cell: string) => void }) {
  const shown = new Set(rows);
  const list = Object.values(table.cells)
    .filter((c) => hasBackup(c) && shown.has(c.row))
    .map((c) => ({ c, key: cellKey(c.row, c.up), s: casesOf(stats[cellKey(c.row, c.up)]) }))
    .filter(({ s }) => s.first.attempts + s.backup.attempts > 0)
    .sort((a, b) => Math.max(missScore(b.s.first), missScore(b.s.backup)) - Math.max(missScore(a.s.first), missScore(a.s.backup)));
  return (
    <section className="backup-plays">
      <h3>Plays With a Backup</h3>
      <p className="text-2 small">When you can't double or surrender, the right play changes. Each case is scored on its own, weakest first.</p>
      {list.length ? (
        <div className="bp-scroll">
          <table className="data">
            <thead>
              <tr>
                <th>Hand</th>
                <th>Allowed</th>
                <th>Not allowed</th>
              </tr>
            </thead>
            <tbody>
              {list.map(({ c, key, s }) => (
                <tr key={key}>
                  <td>
                    <button className="bp-hand" onClick={() => onPick(key)} title={`${ACTION_NAMES[c.best]}, else ${ACTION_NAMES[bestOf(c.ev, [c.best]) ?? 'H'].toLowerCase()}`}>
                      {rowLabel(c.row)} vs {rankLabel(c.up)}
                    </button>
                  </td>
                  <td>
                    <Score play={c.best} s={s.first} />
                  </td>
                  <td>
                    <Score play={bestOf(c.ev, [c.best]) ?? 'H'} s={s.backup} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted small">Nothing yet. Play some hands in the Table Trainer.</p>
      )}
    </section>
  );
}
