'use client';

/**
 * The student's database as a map: one box per table, key / foreign-key /
 * unique markers on the columns, a line per foreign key, and optionally the
 * first rows of data. Laid out with dagre, the way QueryGraph lays out a query
 * (workspace/QueryGraph.tsx), but fed by the sandbox's introspection rather
 * than by parsing SQL, so foreign keys and UNIQUE sets are exact.
 *
 * Every table group carries data-table, and every column row
 * data-column="Table.column", for TwinView's links and for anchoring pins.
 */

import { useMemo } from 'react';
import dagre from 'dagre';
import type { Highlight, Pin, SchemaState, SchemaTable } from '@/types/whatif.types';
import { curve, type Point } from './geometry';
import styles from './whatif.module.css';

const HEADER_H = 40;
const ROW_H = 24;
const SAMPLE_H = 18;
const PAD_X = 12;
const MIN_W = 180;
const MAX_W = 340;
const CHAR = 7; // 11.5px mono
const SAMPLE_CHAR = 6.4; // 10.5px mono
const TAG_CHAR = 5.6; // 9px mono, bold

export interface SchemaMapProps {
  state: SchemaState;
  /** Keyed by table name or "Table.column". */
  highlights?: Record<string, Highlight | undefined>;
  /** Sample rows shown under each table (0: none). */
  showRows?: number;
  /** Tables the student marked as "this breaks" (crack markers). */
  markers?: ReadonlySet<string>;
  pins?: Pin[];
  selectable?: boolean;
  title?: string;
  onHover?: (anchor: string | null) => void;
  onSelect?: (anchor: string) => void;
  onPinClick?: (pin: Pin, index: number, anchor: DOMRect) => void;
}

interface Placed {
  table: SchemaTable;
  x: number;
  y: number;
  w: number;
  h: number;
  isLink: boolean;
  fkCols: Set<string>;
  uniqueCols: Set<string>;
}

/** A link (junction) table: its key is made of foreign keys to two or more tables. */
function isLinkTable(t: SchemaTable): boolean {
  if (t.foreign_keys.length < 2 || !t.primary_key.length) return false;
  const fk = new Set(t.foreign_keys.flatMap((f) => f.columns));
  return t.primary_key.filter((c) => fk.has(c)).length >= 2;
}

function cellText(v: unknown): string {
  if (v === null || v === undefined) return 'NULL';
  return String(v);
}

function sampleLine(t: SchemaTable, row: Record<string, unknown>): string {
  return t.sample_data.columns.map((c) => cellText(row[c])).join(' · ');
}

function measure(t: SchemaTable, showRows: number): { w: number; h: number } {
  let w = t.name.length * 8 + 70;
  for (const c of t.columns) w = Math.max(w, (c.name.length + c.type.length) * CHAR + 110);
  const rows = t.sample_data.rows.slice(0, showRows);
  for (const r of rows) w = Math.max(w, sampleLine(t, r).length * SAMPLE_CHAR + PAD_X * 2);
  const sample = rows.length ? rows.length * SAMPLE_H + 14 : 0;
  return { w: Math.min(MAX_W, Math.max(MIN_W, w)), h: HEADER_H + Math.max(1, t.columns.length) * ROW_H + sample + 6 };
}

function fit(text: string, width: number, char: number): string {
  const max = Math.max(4, Math.floor(width / char));
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function SchemaMap({
  state,
  highlights,
  showRows = 0,
  markers,
  pins,
  selectable = false,
  title,
  onHover,
  onSelect,
  onPinClick,
}: SchemaMapProps) {
  const layout = useMemo(() => {
    const g = new dagre.graphlib.Graph({ multigraph: true });
    g.setGraph({ rankdir: 'LR', nodesep: 30, ranksep: 70, marginx: 20, marginy: 20 });
    g.setDefaultEdgeLabel(() => ({}));
    const dims = new Map<string, { w: number; h: number }>();
    for (const t of state.tables) {
      const d = measure(t, showRows);
      dims.set(t.name, d);
      g.setNode(t.name, { width: d.w, height: d.h });
    }
    const names = new Set(state.tables.map((t) => t.name));
    state.tables.forEach((t) =>
      t.foreign_keys.forEach((fk, i) => {
        // Parent left of child: a reference reads left to right.
        if (names.has(fk.ref_table) && fk.ref_table !== t.name) g.setEdge(fk.ref_table, t.name, {}, `${t.name}-${i}`);
      }),
    );
    dagre.layout(g);

    const placed = new Map<string, Placed>();
    for (const t of state.tables) {
      const p = g.node(t.name) as { x: number; y: number };
      const d = dims.get(t.name)!;
      placed.set(t.name, {
        table: t,
        x: p.x - d.w / 2,
        y: p.y - d.h / 2,
        w: d.w,
        h: d.h,
        isLink: isLinkTable(t),
        fkCols: new Set(t.foreign_keys.flatMap((f) => f.columns)),
        uniqueCols: new Set(t.unique.flat()),
      });
    }
    const size = g.graph() as { width?: number; height?: number };
    return { placed, width: Math.max(size.width ?? 0, 240), height: Math.max(size.height ?? 0, 120) };
  }, [state, showRows]);

  const rowY = (p: Placed, column: string | undefined): number => {
    const idx = column ? p.table.columns.findIndex((c) => c.name.toLowerCase() === column.toLowerCase()) : -1;
    return p.y + HEADER_H + (idx >= 0 ? idx : 0) * ROW_H + ROW_H / 2;
  };

  const fkLines = state.tables.flatMap((t) =>
    t.foreign_keys.map((fk, i) => {
      const child = layout.placed.get(t.name);
      const parent = layout.placed.get(fk.ref_table);
      if (!child || !parent) return null;
      if (child === parent) {
        // A self-reference: a loop on the right side.
        const y1 = rowY(child, fk.columns[0]);
        const y2 = rowY(child, fk.ref_columns[0]);
        const x = child.x + child.w;
        return { key: `${t.name}-${i}`, d: `M ${x} ${y1} C ${x + 40} ${y1}, ${x + 40} ${y2}, ${x} ${y2}` };
      }
      const childLeft = child.x >= parent.x;
      const a: Point = { x: childLeft ? child.x : child.x + child.w, y: rowY(child, fk.columns[0]) };
      const b: Point = { x: childLeft ? parent.x + parent.w : parent.x, y: rowY(parent, fk.ref_columns[0]) };
      return { key: `${t.name}-${i}`, d: curve(a, b), end: b };
    }),
  );

  const tablePins = (pins ?? [])
    .map((pin, index) => ({ pin, index }))
    .filter(({ pin }) => pin.anchor_type === 'table' || pin.anchor_type === 'column');

  const anchorOf = (anchor: string) => {
    const [table, column] = anchor.split('.', 2);
    const p = layout.placed.get(table);
    if (!p) return null;
    return { x: p.x, y: column ? rowY(p, column) : p.y };
  };

  if (!state.tables.length) {
    return (
      <div className={styles.frame}>
        {title && <div className={styles.paneTitle}>{title}</div>}
        <div style={{ padding: 24, color: 'var(--text-muted)', fontSize: 13, textAlign: 'center' }}>
          No tables yet. Build your schema to see it here.
        </div>
      </div>
    );
  }

  return (
    <div className={styles.frame}>
      {title && <div className={styles.paneTitle}>{title}</div>}
      <svg
        className={styles.svg}
        viewBox={`0 0 ${layout.width + 40} ${layout.height}`}
        role="img"
        aria-label={title ?? 'Database tables'}
      >
        <defs>
          <marker id="whatif-fk-end" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7"
            orient="auto-start-reverse">
            <path d="M0,0 L8,4 L0,8 z" fill="var(--brand-lilac)" />
          </marker>
        </defs>

        {fkLines.map((l) => l && <path key={l.key} className={styles.fk} d={l.d} markerEnd="url(#whatif-fk-end)" />)}

        {[...layout.placed.values()].map((p) => {
          const t = p.table;
          const hl = highlights?.[t.name];
          const rows = t.sample_data.rows.slice(0, showRows);
          const sampleTop = p.y + HEADER_H + Math.max(1, t.columns.length) * ROW_H + 6;
          return (
            <g
              key={t.name}
              data-table={t.name}
              data-hl={hl}
              className={`${styles.node} ${selectable ? styles.selectable : ''}`}
              role={selectable ? 'button' : undefined}
              tabIndex={selectable ? 0 : undefined}
              aria-pressed={selectable ? markers?.has(t.name) ?? false : undefined}
              aria-label={`Table ${t.name}, ${t.row_count} rows`}
              onMouseEnter={() => onHover?.(t.name)}
              onMouseLeave={() => onHover?.(null)}
              onFocus={() => onHover?.(t.name)}
              onBlur={() => onHover?.(null)}
              onClick={selectable ? () => onSelect?.(t.name) : undefined}
              onKeyDown={
                selectable
                  ? (ev) => {
                      if (ev.key === 'Enter' || ev.key === ' ') {
                        ev.preventDefault();
                        onSelect?.(t.name);
                      }
                    }
                  : undefined
              }
            >
              <rect className={styles.shape} x={p.x} y={p.y} width={p.w} height={p.h} rx={8} />
              <path
                className={p.isLink ? styles.tableHeaderLink : styles.tableHeader}
                d={`M ${p.x + 1} ${p.y + HEADER_H} V ${p.y + 8} Q ${p.x + 1} ${p.y + 1} ${p.x + 8} ${p.y + 1}
                    H ${p.x + p.w - 8} Q ${p.x + p.w - 1} ${p.y + 1} ${p.x + p.w - 1} ${p.y + 8} V ${p.y + HEADER_H} Z`}
              />
              <text className={styles.tableName} x={p.x + PAD_X} y={p.y + 17}>
                {fit(t.name, p.w - PAD_X * 2, 8)}
              </text>
              <text className={styles.tableMeta} x={p.x + PAD_X} y={p.y + 32}>
                {p.isLink ? 'link table · ' : ''}
                {t.row_count} {t.row_count === 1 ? 'row' : 'rows'}
              </text>

              {t.columns.map((c, i) => {
                const y = p.y + HEADER_H + i * ROW_H;
                const tags = [
                  c.pk ? 'PK' : '',
                  p.fkCols.has(c.name) ? 'FK' : '',
                  p.uniqueCols.has(c.name) ? 'U' : '',
                  c.notnull && !c.pk ? 'NN' : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                const nameX = p.x + PAD_X + Math.max(28, tags.length * TAG_CHAR + 8);
                const anchor = `${t.name}.${c.name}`;
                return (
                  <g key={c.name} data-column={anchor}>
                    <rect
                      className={styles.columnRow}
                      data-hl={highlights?.[anchor]}
                      x={p.x + 1}
                      y={y}
                      width={p.w - 2}
                      height={ROW_H}
                    />
                    <text className={styles.tag} x={p.x + PAD_X} y={y + ROW_H / 2} dominantBaseline="middle">
                      {tags}
                    </text>
                    <text className={styles.column} x={nameX} y={y + ROW_H / 2} dominantBaseline="middle"
                      style={c.pk ? { fontWeight: 700 } : undefined}>
                      {fit(c.name, p.x + p.w - nameX - 74, CHAR)}
                    </text>
                    <text className={styles.columnType} x={p.x + p.w - PAD_X} y={y + ROW_H / 2} textAnchor="end"
                      dominantBaseline="middle">
                      {fit(c.type || 'any', 70, 6.4)}
                    </text>
                  </g>
                );
              })}

              {markers?.has(t.name) && (
                <g aria-hidden="true">
                  <path d={`M ${p.x + p.w / 2 - 9} ${p.y - 14} l 6 7 l -3 3 l 7 6 l -2 2 l 5 4`} fill="none"
                    stroke="var(--surface)" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
                  <path className={styles.crack} d={`M ${p.x + p.w / 2 - 9} ${p.y - 14} l 6 7 l -3 3 l 7 6 l -2 2 l 5 4`} />
                </g>
              )}

              {rows.length > 0 && (
                <>
                  <line className={styles.divider} x1={p.x + 8} x2={p.x + p.w - 8} y1={sampleTop - 2} y2={sampleTop - 2} />
                  {rows.map((r, i) => (
                    <text key={i} className={styles.sampleText} x={p.x + PAD_X} y={sampleTop + 12 + i * SAMPLE_H}>
                      {fit(sampleLine(t, r), p.w - PAD_X * 2, SAMPLE_CHAR)}
                    </text>
                  ))}
                </>
              )}
            </g>
          );
        })}

        {tablePins.map(({ pin, index }) => {
          const at = anchorOf(pin.anchor_id);
          if (!at) return null;
          return (
            <g
              key={`pin-${index}`}
              className={styles.pin}
              role="button"
              tabIndex={0}
              aria-label={`Hint ${index + 1}: ${pin.text}`}
              onClick={(ev) => onPinClick?.(pin, index, (ev.currentTarget as Element).getBoundingClientRect())}
              onKeyDown={(ev) => {
                if (ev.key === 'Enter' || ev.key === ' ') {
                  ev.preventDefault();
                  onPinClick?.(pin, index, (ev.currentTarget as Element).getBoundingClientRect());
                }
              }}
            >
              <circle className={styles.pinDot} cx={at.x} cy={at.y} r={11} />
              <text className={styles.pinNumber} x={at.x} y={at.y + 0.5} textAnchor="middle" dominantBaseline="middle">
                {index + 1}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
