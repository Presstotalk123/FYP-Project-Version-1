'use client';

/**
 * The student's ERD and the tables that implement it, side by side, linked.
 *
 * Hovering an ERD element highlights the table that implements it (and the
 * reverse), and a curve is drawn between the two across the panes. Where
 * consistency.check found that the SQL does not implement the ERD, both ends
 * are marked and the ERD element carries a ⚠ badge; clicking it shows the
 * one-line explanation. Nothing here is a chat message: every explanation is
 * attached to the thing it explains.
 *
 * Highlights passed in (breaks, predictions, diffs) win over the hover focus,
 * so a red "this broke" never turns lilac because the mouse passed over it.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ConsistencyResult,
  ErdView,
  Highlight,
  Pin,
  SchemaState,
} from '@/types/whatif.types';
import { ErdMap } from './ErdMap';
import { SchemaMap } from './SchemaMap';
import { curve, facing, type Point } from './geometry';
import styles from './whatif.module.css';

export interface TwinViewProps {
  erd: ErdView;
  schema: SchemaState;
  consistency?: ConsistencyResult | null;
  erdHighlights?: Record<string, Highlight | undefined>;
  schemaHighlights?: Record<string, Highlight | undefined>;
  showRows?: number;
  markers?: ReadonlySet<string>;
  pins?: Pin[];
  selectable?: boolean;
  /** Link this element (or table) as if hovered, while nothing is hovered. */
  focus?: { erd?: string | null; table?: string | null } | null;
  onSelectErd?: (id: string) => void;
  onSelectTable?: (anchor: string) => void;
  onPinClick?: (pin: Pin, index: number, anchor: DOMRect) => void;
}

interface Link {
  key: string;
  d: string;
  end: Point;
  mismatch: boolean;
}

interface Callout {
  message: string;
  x: number;
  y: number;
}

const CALLOUT_W = 290; // .callout max-width plus its padding

const escapeAttr = (v: string) => v.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

export function TwinView({
  erd,
  schema,
  consistency,
  erdHighlights,
  schemaHighlights,
  showRows,
  markers,
  pins,
  selectable,
  focus,
  onSelectErd,
  onSelectTable,
  onPinClick,
}: TwinViewProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [hoveredErd, setHoverErd] = useState<string | null>(null);
  const [hoveredTable, setHoverTable] = useState<string | null>(null);
  const hovering = hoveredErd !== null || hoveredTable !== null;
  const hoverErd = hovering ? hoveredErd : focus?.erd ?? null;
  const hoverTable = hovering ? hoveredTable : focus?.table ?? null;
  const [links, setLinks] = useState<Link[]>([]);
  const [callout, setCallout] = useState<Callout | null>(null);
  const [tick, setTick] = useState(0);

  const tableOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const l of consistency?.links ?? []) if (l.table) m.set(l.erd_id, l.table);
    return m;
  }, [consistency]);

  const mismatchPairs = useMemo(() => {
    const s = new Set<string>();
    for (const h of consistency?.hints ?? []) for (const id of h.erd_ids) s.add(`${id}|${h.table ?? ''}`);
    return s;
  }, [consistency]);

  // ⚠ on the first ERD element of each hint; amber on every element and table involved.
  const { badges, erdMismatch, schemaMismatch } = useMemo(() => {
    const badges: Record<string, string> = {};
    const erdMismatch: Record<string, Highlight> = {};
    const schemaMismatch: Record<string, Highlight> = {};
    for (const h of consistency?.hints ?? []) {
      const first = h.erd_ids[0];
      if (first) badges[first] = badges[first] ? `${badges[first]}\n${h.message}` : h.message;
      for (const id of h.erd_ids) erdMismatch[id] = 'mismatch';
      if (h.table) schemaMismatch[h.column ? `${h.table}.${h.column}` : h.table] = 'mismatch';
    }
    return { badges, erdMismatch, schemaMismatch };
  }, [consistency]);

  // Which pairs to connect right now.
  const pairs = useMemo(() => {
    if (hoverErd) {
      const table = tableOf.get(hoverErd);
      return table ? [{ erdId: hoverErd, table }] : [];
    }
    if (hoverTable) {
      return [...tableOf.entries()]
        .filter(([, t]) => t === hoverTable)
        .map(([erdId, table]) => ({ erdId, table }));
    }
    return [];
  }, [hoverErd, hoverTable, tableOf]);

  const mergedErd = useMemo(() => {
    const out: Record<string, Highlight | undefined> = { ...erdMismatch };
    for (const p of pairs) out[p.erdId] = 'focus';
    if (hoverErd) out[hoverErd] = 'focus';
    return { ...out, ...stripUndefined(erdHighlights) };
  }, [erdMismatch, pairs, hoverErd, erdHighlights]);

  const mergedSchema = useMemo(() => {
    const out: Record<string, Highlight | undefined> = { ...schemaMismatch };
    for (const p of pairs) out[p.table] = 'focus';
    if (hoverTable) out[hoverTable] = 'focus';
    return { ...out, ...stripUndefined(schemaHighlights) };
  }, [schemaMismatch, pairs, hoverTable, schemaHighlights]);

  // Re-measure on resize and on scroll inside either pane.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const bump = () => setTick((t) => t + 1);
    const ro = new ResizeObserver(bump);
    ro.observe(root);
    root.addEventListener('scroll', bump, true);
    window.addEventListener('scroll', bump, true);
    return () => {
      ro.disconnect();
      root.removeEventListener('scroll', bump, true);
      window.removeEventListener('scroll', bump, true);
    };
  }, []);

  // Positions come from the rendered DOM (the panes scale their SVGs to fit),
  // so they are read after paint.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const root = rootRef.current;
      if (!root) return;
      const origin = root.getBoundingClientRect();
      const next: Link[] = [];
      for (const { erdId, table } of pairs) {
        const a = root.querySelector(`[data-erd-id="${escapeAttr(erdId)}"]`);
        const b = root.querySelector(`[data-table="${escapeAttr(table)}"]`);
        if (!a || !b) continue;
        const [p1, p2] = facing(a.getBoundingClientRect(), b.getBoundingClientRect(), origin);
        next.push({ key: `${erdId}-${table}`, d: curve(p1, p2), end: p2,
                    mismatch: mismatchPairs.has(`${erdId}|${table}`) });
      }
      setLinks(next);
    });
    return () => cancelAnimationFrame(frame);
  }, [pairs, mismatchPairs, tick, erd, schema]);

  const showCallout = useCallback((_id: string, message: string, anchor: DOMRect) => {
    const root = rootRef.current;
    if (!root) return;
    const origin = root.getBoundingClientRect();
    const x = Math.max(0, Math.min(anchor.right - origin.left + 6, origin.width - CALLOUT_W));
    setCallout({ message, x, y: anchor.top - origin.top });
  }, []);

  // With no handler of its own, a pin opens its text where it sits.
  const showPin = useCallback(
    (pin: Pin, index: number, anchor: DOMRect) => showCallout(`pin-${index}`, `${index + 1}. ${pin.text}`, anchor),
    [showCallout],
  );

  useEffect(() => {
    if (!callout) return;
    const close = (ev: KeyboardEvent | MouseEvent) => {
      if (ev instanceof KeyboardEvent && ev.key !== 'Escape') return;
      setCallout(null);
    };
    const t = window.setTimeout(() => {
      window.addEventListener('click', close);
      window.addEventListener('keydown', close);
    }, 0);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', close);
    };
  }, [callout]);

  return (
    <div ref={rootRef} className={styles.twin}>
      <ErdMap
        title="Your ERD"
        view={erd}
        highlights={mergedErd}
        badges={badges}
        markers={markers}
        pins={pins}
        selectable={selectable}
        onHover={setHoverErd}
        onSelect={onSelectErd}
        onPinClick={onPinClick ?? showPin}
        onBadgeClick={showCallout}
      />
      <SchemaMap
        title="Your tables"
        state={schema}
        highlights={mergedSchema}
        showRows={showRows}
        markers={markers}
        pins={pins}
        selectable={selectable}
        onHover={setHoverTable}
        onSelect={onSelectTable}
        onPinClick={onPinClick ?? showPin}
      />
      <svg className={styles.linkLayer} aria-hidden="true">
        {links.map((l) => (
          <g key={l.key}>
            <path className={`${styles.link} ${l.mismatch ? styles.linkMismatch : ''}`} d={l.d} />
            <circle className={l.mismatch ? styles.linkEndMismatch : styles.linkEnd} cx={l.end.x} cy={l.end.y} r={3.5} />
          </g>
        ))}
      </svg>
      {callout && (
        <div className={styles.callout} role="status" style={{ left: callout.x, top: callout.y }}>
          {callout.message.split('\n').map((line, i) => (
            <div key={i}>{line}</div>
          ))}
        </div>
      )}
    </div>
  );
}

function stripUndefined<T>(rec?: Record<string, T | undefined>): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [k, v] of Object.entries(rec ?? {})) if (v !== undefined) out[k] = v;
  return out;
}
