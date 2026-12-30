'use client';

/**
 * How well the student saw breaks coming, round by round, ending in the final
 * round they played on their own.
 *
 * Two measures on one 0-100% axis, grouped columns per round: "records called
 * right" (did they say fits/breaks correctly) and "breaks found" (did their marks
 * land on what actually broke). A round can lack one (a change that broke nothing
 * has no breaks to find; a dirty-data step has no per-record calls): that column
 * is absent and the tooltip/table say why, rather than drawing a zero.
 *
 * No value labels on the columns: two labels over a pair of 24px columns collide,
 * and the final round's two numbers already lead the report as stat tiles. The
 * tooltip (hover or keyboard focus) and the table view carry every value.
 *
 * Palette: categorical slots 1 and 2 of the dataviz reference palette, validated
 * on Akela's light surface (all six checks pass). Akela has no dark theme, so the
 * chart has none. Text uses text tokens, never the series colour.
 */

import { useState } from 'react';
import { Button, Group, Table, Text } from '@mantine/core';

const SERIES = [
  { key: 'records', label: 'Headlines called right', color: '#2a78d6' },
  { key: 'breaks', label: 'Breaks found', color: '#eb6834' },
] as const;

type Row = { label: string; records: number | null; breaks: number | null; final: boolean };

const H = 200;
const TOP = 16;
const BOTTOM = 34;
const LEFT = 40;
const COL = 24;
const GAP = 2;
const GROUP_MIN = 92;

const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`);
const why = (key: 'records' | 'breaks') =>
  key === 'breaks' ? 'Nothing broke this season' : 'This season asked you to find bad data, not call headlines';

/** A column with a 4px rounded data-end and a square base. */
function column(x: number, y: number, w: number, h: number): string {
  const r = Math.min(4, h, w / 2);
  return `M ${x} ${y + h} V ${y + r} Q ${x} ${y} ${x + r} ${y} H ${x + w - r} Q ${x + w} ${y} ${x + w} ${y + r} V ${y + h} Z`;
}

export function AnticipationChart({ rows }: { rows: Row[] }) {
  const [hover, setHover] = useState<{ i: number; key: 'records' | 'breaks' } | null>(null);
  const [asTable, setAsTable] = useState(false);
  const plotH = H - TOP - BOTTOM;
  const groupW = GROUP_MIN;
  const width = LEFT + rows.length * groupW + 8;
  const y = (v: number) => TOP + plotH * (1 - v);
  const tip = hover ? rows[hover.i] : null;

  return (
    <div>
      <Group justify="space-between" mb={6}>
        <Group gap="md">
          {SERIES.map((s) => (
            <Group key={s.key} gap={6}>
              <svg width="12" height="12" aria-hidden="true">
                <rect width="12" height="12" rx="2" fill={s.color} />
              </svg>
              <Text size="xs" c="var(--text)">
                {s.label}
              </Text>
            </Group>
          ))}
        </Group>
        <Button variant="subtle" size="xs" onClick={() => setAsTable((t) => !t)}>
          {asTable ? 'Show chart' : 'Show as table'}
        </Button>
      </Group>

      {asTable ? (
        <Table withTableBorder withColumnBorders striped={false}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Season</Table.Th>
              {SERIES.map((s) => (
                <Table.Th key={s.key}>{s.label}</Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((r) => (
              <Table.Tr key={r.label}>
                <Table.Td fw={r.final ? 700 : 400}>{r.label}</Table.Td>
                {SERIES.map((s) => (
                  <Table.Td key={s.key} style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {r[s.key] === null ? <Text span size="sm" c="dimmed">{why(s.key)}</Text> : pct(r[s.key])}
                  </Table.Td>
                ))}
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      ) : (
        <div style={{ position: 'relative', overflowX: 'auto' }}>
          <svg width={width} height={H} role="img" aria-label="How well you anticipated each season"
            style={{ display: 'block', fontFamily: 'var(--font-geist-sans)' }}>
            {[0, 0.25, 0.5, 0.75, 1].map((t) => (
              <g key={t}>
                <line x1={LEFT} x2={width - 4} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeWidth={1} />
                <text x={LEFT - 6} y={y(t)} textAnchor="end" dominantBaseline="middle" fontSize={10.5}
                  fill="var(--text-muted)" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {Math.round(t * 100)}%
                </text>
              </g>
            ))}
            {rows.map((r, i) => {
              const gx = LEFT + i * groupW + (groupW - (COL * 2 + GAP)) / 2;
              return (
                <g key={r.label}>
                  {r.final && (
                    <rect x={LEFT + i * groupW + 4} y={TOP - 8} width={groupW - 8} height={plotH + 8} rx={6}
                      fill="var(--surface-brand)" />
                  )}
                  {SERIES.map((s, j) => {
                    const v = r[s.key];
                    const x = gx + j * (COL + GAP);
                    if (v === null) {
                      return (
                        <text key={s.key} x={x + COL / 2} y={y(0) - 6} textAnchor="middle" fontSize={10}
                          fill="var(--text-muted)">
                          –
                        </text>
                      );
                    }
                    const top = y(v);
                    const h = Math.max(0, y(0) - top);
                    const active = hover?.i === i && hover.key === s.key;
                    return (
                      <g key={s.key}
                        tabIndex={0}
                        role="graphics-symbol"
                        aria-label={`${r.label}, ${s.label}: ${pct(v)}`}
                        onPointerEnter={() => setHover({ i, key: s.key })}
                        onPointerLeave={() => setHover(null)}
                        onFocus={() => setHover({ i, key: s.key })}
                        onBlur={() => setHover(null)}
                        style={{ outline: 'none', cursor: 'default' }}>
                        {/* The hit target is the whole slot, not just the painted column. */}
                        <rect x={x - 1} y={TOP} width={COL + 2} height={plotH} fill="transparent" />
                        <path d={h > 0 ? column(x, top, COL, h) : `M ${x} ${y(0) - 1} h ${COL} v 1 h ${-COL} Z`}
                          fill={s.color} opacity={hover && !active ? 0.55 : 1} />
                      </g>
                    );
                  })}
                  <text x={LEFT + i * groupW + groupW / 2} y={H - BOTTOM + 16} textAnchor="middle" fontSize={11.5}
                    fontWeight={r.final ? 700 : 400} fill="var(--text)">
                    {r.label}
                  </text>
                </g>
              );
            })}
            <line x1={LEFT} x2={width - 4} y1={y(0)} y2={y(0)} stroke="var(--border-strong)" strokeWidth={1} />
          </svg>
          {tip && hover && (
            <div
              role="status"
              style={{
                position: 'absolute',
                left: Math.min(LEFT + hover.i * groupW + groupW / 2, width - 150),
                top: 0,
                transform: 'translateX(-50%)',
                pointerEvents: 'none',
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                borderRadius: 8,
                boxShadow: 'var(--shadow-soft)',
                padding: '6px 10px',
                minWidth: 150,
              }}
            >
              <Text size="xs" c="dimmed">
                {tip.label}
              </Text>
              {SERIES.map((s) => (
                <Group key={s.key} gap={6} wrap="nowrap">
                  <svg width="12" height="4" aria-hidden="true">
                    <rect width="12" height="2" y="1" fill={s.color} />
                  </svg>
                  <Text size="sm" fw={700} style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {pct(tip[s.key])}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {tip[s.key] === null ? why(s.key) : s.label}
                  </Text>
                </Group>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
