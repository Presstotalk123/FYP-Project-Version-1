'use client';

/**
 * The student's own ER diagram, redrawn so every element can be pointed at.
 *
 * draw.io's canvas lives in an iframe and cannot be highlighted, clicked into
 * or animated from outside, so the What-If views draw the diagram themselves:
 * shapes where the student placed them (erd_view.build), in the Chen shapes
 * the shape library uses, each one addressable by its canonical id. Probes,
 * replay events, pins and the ERD↔SQL links all refer to those ids.
 *
 * Every element group carries data-erd-id, which TwinView reads to draw the
 * line to the table that implements it.
 */

import { useMemo } from 'react';
import type { ErdView, ErdViewNode, Highlight, Pin } from '@/types/whatif.types';
import { along, boxExit, centre, type Box } from './geometry';
import styles from './whatif.module.css';

const PAD = 28;
const UNDRAWN_W = 120;
const UNDRAWN_H = 48;
const UNDRAWN_GAP = 20;

export interface ErdMapProps {
  view: ErdView;
  highlights?: Record<string, Highlight | undefined>;
  /** Elements the student marked as "this breaks" (crack markers). */
  markers?: ReadonlySet<string>;
  pins?: Pin[];
  /** ⚠ badges: element id → message (ERD↔SQL mismatches). */
  badges?: Record<string, string>;
  selectable?: boolean;
  title?: string;
  /** A thumbnail: no minimum width, no frame chrome (the filmstrip). */
  compact?: boolean;
  onHover?: (id: string | null) => void;
  onSelect?: (id: string) => void;
  onPinClick?: (pin: Pin, index: number, anchor: DOMRect) => void;
  onBadgeClick?: (id: string, message: string, anchor: DOMRect) => void;
}

type Placed = ErdViewNode & { box: Box };

/** Drawn nodes where the student put them; described-only ones in a row below. */
function place(view: ErdView): { placed: Placed[]; viewBox: Box } {
  const { bounds } = view;
  const drawn = view.nodes.filter((n) => n.x !== null && n.w !== null);
  const undrawn = view.nodes.filter((n) => n.x === null || n.w === null);
  const placed: Placed[] = drawn.map((n) => ({ ...n, box: { x: n.x!, y: n.y!, w: n.w!, h: n.h! } }));
  const rowY = bounds.y + bounds.h + (drawn.length ? 48 : 0);
  undrawn.forEach((n, i) => {
    placed.push({
      ...n,
      box: { x: bounds.x + i * (UNDRAWN_W + UNDRAWN_GAP), y: rowY, w: UNDRAWN_W, h: UNDRAWN_H },
    });
  });
  const w = Math.max(bounds.w, undrawn.length * (UNDRAWN_W + UNDRAWN_GAP));
  const h = rowY - bounds.y + (undrawn.length ? UNDRAWN_H : 0);
  return { placed, viewBox: { x: bounds.x - PAD, y: bounds.y - PAD, w: w + PAD * 2, h: h + PAD * 2 } };
}

function diamond(b: Box, inset = 0): string {
  const c = centre(b);
  const hw = b.w / 2 - inset * 1.4;
  const hh = b.h / 2 - inset;
  return `${c.x},${c.y - hh} ${c.x + hw},${c.y} ${c.x},${c.y + hh} ${c.x - hw},${c.y}`;
}

function triangle(b: Box): string {
  return `${b.x + b.w / 2},${b.y} ${b.x + b.w},${b.y + b.h} ${b.x},${b.y + b.h}`;
}

function Shape({ node }: { node: Placed }) {
  const b = node.box;
  const c = centre(b);
  switch (node.kind) {
    case 'entity':
      return (
        <>
          <rect className={styles.shape} x={b.x} y={b.y} width={b.w} height={b.h} rx={2} />
          {node.weak && (
            <rect className={styles.shape} x={b.x + 4} y={b.y + 4} width={b.w - 8} height={b.h - 8} rx={1} />
          )}
        </>
      );
    case 'relationship':
      return (
        <>
          <polygon className={styles.shape} points={diamond(b)} />
          {node.identifying && <polygon className={styles.shape} points={diamond(b, 6)} />}
        </>
      );
    case 'attribute': {
      const kind = node.attribute_kind;
      return (
        <>
          <ellipse
            className={styles.shape}
            cx={c.x}
            cy={c.y}
            rx={b.w / 2}
            ry={b.h / 2}
            style={kind === 'derived' ? { strokeDasharray: '4 3' } : undefined}
          />
          {kind === 'multivalued' && (
            <ellipse className={styles.shape} cx={c.x} cy={c.y} rx={b.w / 2 - 4} ry={b.h / 2 - 4} />
          )}
        </>
      );
    }
    case 'isa':
      return <polygon className={styles.shape} points={triangle(b)} />;
  }
}

/** The top-left and top-right of a shape's own outline: where pins and badges
 *  sit, so they touch the diamond or ellipse rather than float at its box corner. */
function corners(node: Placed): { left: { x: number; y: number }; right: { x: number; y: number } } {
  const b = node.box;
  const c = centre(b);
  if (node.kind === 'relationship' || node.kind === 'isa') {
    return { left: { x: c.x - b.w / 4, y: b.y + b.h / 4 }, right: { x: c.x + b.w / 4, y: b.y + b.h / 4 } };
  }
  if (node.kind === 'attribute') {
    const dx = (b.w / 2) * 0.72;
    const dy = (b.h / 2) * 0.72;
    return { left: { x: c.x - dx, y: c.y - dy }, right: { x: c.x + dx, y: c.y - dy } };
  }
  return { left: { x: b.x, y: b.y }, right: { x: b.x + b.w, y: b.y } };
}

/** "I think this breaks": a crack across the top of the shape. */
function Crack({ node }: { node: Placed }) {
  const b = node.box;
  const x = centre(b).x - 9;
  const y = b.y - 16;
  const d = `M ${x} ${y} l 6 7 l -3 3 l 7 6 l -2 2 l 5 4`;
  return (
    <g aria-hidden="true">
      <path d={d} fill="none" stroke="var(--surface)" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
      <path className={styles.crack} d={d} />
    </g>
  );
}

export function ErdMap({
  view,
  highlights,
  markers,
  pins,
  badges,
  selectable = false,
  title,
  compact = false,
  onHover,
  onSelect,
  onPinClick,
  onBadgeClick,
}: ErdMapProps) {
  const { placed, viewBox } = useMemo(() => place(view), [view]);
  const byId = useMemo(() => new Map(placed.map((p) => [p.id, p])), [placed]);

  const erdPins = (pins ?? [])
    .map((pin, index) => ({ pin, index }))
    .filter(({ pin }) => pin.anchor_type === 'erd' && byId.has(pin.anchor_id));

  return (
    <div className={compact ? styles.thumb : styles.frame}>
      {title && <div className={styles.paneTitle}>{title}</div>}
      <svg
        className={compact ? styles.svgCompact : styles.svg}
        viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
        role="img"
        aria-label={title ?? 'ER diagram'}
      >
        {/* Lines first: the shapes are filled, so each line ends at its shape's outline. */}
        {view.edges.map((e) => {
          const a = byId.get(e.from);
          const b = byId.get(e.to);
          if (!a || !b) return null;
          const ca = centre(a.box);
          const cb = centre(b.box);
          return (
            <line
              key={e.id}
              className={`${styles.edge} ${e.kind === 'bare' ? styles.edgeBare : ''}`}
              x1={ca.x}
              y1={ca.y}
              x2={cb.x}
              y2={cb.y}
            />
          );
        })}

        {/* Cardinality at the entity end of each participant line. */}
        {view.edges.map((e) => {
          if (e.kind !== 'participant' || !e.cardinality || !e.entity_id || !e.relationship_id) return null;
          const ent = byId.get(e.entity_id);
          const rel = byId.get(e.relationship_id);
          if (!ent || !rel) return null;
          const exit = boxExit(ent.box, centre(rel.box));
          const p = along(exit, centre(rel.box), 16, -9);
          return (
            <text key={`card-${e.id}`} className={styles.cardinality} x={p.x} y={p.y} textAnchor="middle"
              dominantBaseline="middle">
              {e.cardinality}
            </text>
          );
        })}

        {placed.map((node) => {
          const c = centre(node.box);
          const hl = highlights?.[node.id];
          const marked = markers?.has(node.id) ?? false;
          const interactive = selectable && node.kind !== 'isa';
          const label = node.kind === 'isa' ? node.label || 'ISA' : node.label;
          return (
            <g
              key={node.id}
              data-erd-id={node.id}
              data-hl={hl}
              className={[
                styles.node,
                interactive ? styles.selectable : '',
                node.drawn === false ? styles.undrawn : '',
              ].join(' ')}
              role={interactive ? 'button' : undefined}
              tabIndex={interactive ? 0 : undefined}
              aria-pressed={interactive ? marked : undefined}
              aria-label={`${node.kind} ${label}${node.drawn === false ? ' (described, not drawn)' : ''}`}
              onMouseEnter={() => onHover?.(node.id)}
              onMouseLeave={() => onHover?.(null)}
              onFocus={() => onHover?.(node.id)}
              onBlur={() => onHover?.(null)}
              onClick={interactive ? () => onSelect?.(node.id) : undefined}
              onKeyDown={
                interactive
                  ? (ev) => {
                      if (ev.key === 'Enter' || ev.key === ' ') {
                        ev.preventDefault();
                        onSelect?.(node.id);
                      }
                    }
                  : undefined
              }
            >
              <Shape node={node} />
              <text
                className={`${styles.label} ${node.attribute_kind === 'key' ? styles.labelKey : ''}`}
                x={c.x}
                y={node.kind === 'isa' ? node.box.y + node.box.h * 0.68 : c.y}
                textAnchor="middle"
                dominantBaseline="middle"
              >
                {label}
              </text>
              {node.drawn === false && (
                <text className={styles.tableMeta} x={c.x} y={node.box.y + node.box.h + 13} textAnchor="middle">
                  described, not drawn
                </text>
              )}
              {marked && <Crack node={node} />}
            </g>
          );
        })}

        {badges &&
          Object.entries(badges).map(([id, message]) => {
            const node = byId.get(id);
            if (!node) return null;
            const { x, y } = corners(node).right;
            return (
              <g
                key={`badge-${id}`}
                className={styles.badge}
                role="button"
                tabIndex={0}
                aria-label={`Mismatch: ${message}`}
                onClick={(ev) => onBadgeClick?.(id, message, (ev.currentTarget as Element).getBoundingClientRect())}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    onBadgeClick?.(id, message, (ev.currentTarget as Element).getBoundingClientRect());
                  }
                }}
              >
                <circle className={styles.badgeDot} cx={x} cy={y} r={9} />
                <text className={styles.badgeMark} x={x} y={y + 0.5} textAnchor="middle" dominantBaseline="middle">
                  !
                </text>
              </g>
            );
          })}

        {erdPins.map(({ pin, index }) => {
          const { x, y } = corners(byId.get(pin.anchor_id)!).left;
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
              <circle className={styles.pinDot} cx={x} cy={y} r={11} />
              <text className={styles.pinNumber} x={x} y={y + 0.5} textAnchor="middle" dominantBaseline="middle">
                {index + 1}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
