import { useRef, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { UPCARDS, rankLabel, type Rank } from '../engine/cards';
import { rowShortLabel, type RowKey } from '../engine/hand';
import { cellKey } from '../engine/strategy';
import { Tag } from './ui';

export interface CellView {
  className: string;
  content: ReactNode;
  title?: string;
  style?: CSSProperties;
}

/**
 * One block of the strategy chart (hard totals, soft totals or pairs). The dealer row is its own
 * table so it can stay frozen under the top bar while the page scrolls (a header inside the
 * sideways-scrolling box could not); it follows the body's sideways scroll.
 */
export function StrategyGrid({
  caption,
  rows,
  cell,
  selected,
  cursor,
  big = false,
  onCell,
  onCellDown,
  onCellEnter,
}: {
  caption: string;
  rows: readonly RowKey[];
  cell: (row: RowKey, up: Rank) => CellView;
  selected?: string | null;
  cursor?: string | null;
  /** Larger cells that fill the space available. */
  big?: boolean;
  onCell?: (row: RowKey, up: Rank) => void;
  onCellDown?: (row: RowKey, up: Rank, e: PointerEvent) => void;
  onCellEnter?: (row: RowKey, up: Rank, e: PointerEvent) => void;
}) {
  const head = useRef<HTMLDivElement>(null);
  const cls = `sgrid ${big ? 'big' : ''}`;
  const cols = (
    <colgroup>
      <col className="rowh" />
      {UPCARDS.map((u) => (
        <col key={u} />
      ))}
    </colgroup>
  );
  return (
    <div className="chart-block">
      <div className="chart-caption">{caption}</div>
      <div className="chart-head" ref={head}>
        <table className={cls} aria-label={`${caption}: dealer cards`}>
          {cols}
          <thead>
            <tr>
              <th className="rowh" scope="col">
                <span className="sr-only">Hand</span>
              </th>
              {UPCARDS.map((u) => (
                <th key={u} scope="col" title={`Dealer shows ${rankLabel(u)}`}>
                  {rankLabel(u)}
                </th>
              ))}
            </tr>
          </thead>
        </table>
      </div>
      <div
        className="chart-wrap"
        onScroll={(e) => {
          if (head.current) head.current.scrollLeft = e.currentTarget.scrollLeft;
        }}
      >
        <table className={cls} aria-label={caption}>
          {cols}
          <tbody>
            {rows.map((row) => (
              <tr key={row}>
                <th className="rowh" scope="row">
                  {rowShortLabel(row)}
                </th>
                {UPCARDS.map((u) => {
                  const v = cell(row, u);
                  const k = cellKey(row, u);
                  return (
                    <td
                      key={u}
                      className={`cell ${v.className} ${selected === k ? 'sel' : ''} ${cursor === k ? 'cursor' : ''}`}
                      style={v.style}
                      title={v.title}
                      onClick={() => onCell?.(row, u)}
                      onPointerDown={onCellDown ? (e) => onCellDown(row, u, e) : undefined}
                      onPointerEnter={onCellEnter ? (e) => onCellEnter(row, u, e) : undefined}
                      role="gridcell"
                      tabIndex={-1}
                    >
                      {v.content}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ActionLegend() {
  return (
    <div className="legend">
      <span className="item">
        <Tag a="H" /> Hit
      </span>
      <span className="item">
        <Tag a="S" /> Stand
      </span>
      <span className="item">
        <Tag a="Dh" /> Double, else hit
      </span>
      <span className="item">
        <Tag a="Ds" /> Double, else stand
      </span>
      <span className="item">
        <Tag a="P" /> Split
      </span>
      <span className="item">
        <Tag a="Rh" /> Surrender, else hit
      </span>
      <span className="item">
        <Tag a="Rs" /> Surrender, else stand
      </span>
      <span className="item">
        <Tag a="Rp" /> Surrender, else split
      </span>
    </div>
  );
}
