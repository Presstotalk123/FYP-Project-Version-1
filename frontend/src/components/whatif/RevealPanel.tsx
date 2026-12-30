'use client';

/**
 * What the change actually did, shown one record at a time, then scored.
 *
 * Each record lands in turn; the twin view follows it to its table, and a break
 * turns that place red. Then the prediction is laid over it: the student's own
 * marks become hits (green) or false alarms (grey), the breaks nobody marked
 * pulse red, and numbered pins sit on what was missed. With reduced motion the
 * end state appears at once.
 */

import { useEffect, useMemo, useState } from 'react';
import { Badge, Button, Group, Paper, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { IconBulb } from '@tabler/icons-react';
import { usePrefersReducedMotion } from '@/components/home/Showcase';
import type { Highlight, WhatIfStep } from '@/types/whatif.types';
import { RecordCard } from './RecordCard';
import { TwinView } from './TwinView';

const STEP_MS = 900;

export function RevealPanel({
  step,
  onBiggerHint,
  hinting,
}: {
  step: WhatIfStep;
  onBiggerHint: () => void;
  hinting: boolean;
}) {
  const reduced = usePrefersReducedMotion();
  const revealed = step.revealed!;
  const outcomes = revealed.outcomes;
  const [shown, setShown] = useState(0);
  const count = reduced ? outcomes.length : shown;
  const finished = count >= outcomes.length;

  useEffect(() => {
    if (reduced || shown >= outcomes.length) return;
    const t = window.setTimeout(() => setShown((n) => n + 1), shown === 0 ? 400 : STEP_MS);
    return () => window.clearTimeout(t);
  }, [reduced, shown, outcomes.length]);

  const current = !finished ? outcomes[Math.max(0, count - 1)] : null;
  const card = revealed.scorecard;
  const missed = new Set(card?.missed ?? []);

  const { erdHighlights, schemaHighlights } = useMemo(() => {
    const erd: Record<string, Highlight> = {};
    const schema: Record<string, Highlight> = {};
    const landed = new Set(outcomes.slice(0, count).map((o) => o.record_id));
    for (const b of revealed.breaks) {
      const visible = b.record_ids.length === 0 ? finished : b.record_ids.some((r) => landed.has(r));
      if (!visible) continue;
      const tone: Highlight = finished ? (missed.has(b.id) ? 'missed' : 'hit') : 'break';
      for (const id of b.erd_ids) erd[id] = tone;
      for (const t of b.tables) schema[t] = tone === 'hit' ? 'hit' : 'break';
      for (const c of b.columns) schema[c] = 'break';
    }
    if (finished) {
      for (const m of card?.markers ?? []) {
        if (m.result !== 'false_alarm') continue;
        if (m.anchor_type === 'erd') erd[m.anchor_id] = 'false_alarm';
        else schema[m.anchor_id] = 'false_alarm';
      }
    }
    return { erdHighlights: erd, schemaHighlights: schema };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, finished, revealed]);

  const predicted = step.prediction?.records ?? {};
  const a = card?.accuracy;

  return (
    <Stack gap="md">
      <div style={{ minHeight: 340 }}>
        <TwinView
          erd={step.before.erd ?? { nodes: [], edges: [], bounds: { x: 0, y: 0, w: 0, h: 0 } }}
          schema={revealed.state ?? step.before.state}
          consistency={revealed.consistency}
          erdHighlights={erdHighlights}
          schemaHighlights={schemaHighlights}
          showRows={4}
          markers={new Set((step.prediction?.markers ?? []).map((m) => m.anchor_id))}
          pins={finished ? revealed.pins : undefined}
          focus={current?.table ? { table: current.table } : null}
        />
      </div>

      {finished && card && a && (
        <Paper withBorder radius="md" p="md" style={{ borderColor: 'var(--brand-lilac)' }}>
          <Group justify="space-between" align="flex-start" wrap="wrap" gap="md">
            <div>
              <Title order={5}>How did your prediction do?</Title>
              <Group gap="xs" mt={6}>
                <Badge size="lg" variant="light" color={a.records_correct === a.records_total ? 'green' : 'violet'}>
                  {a.records_correct}/{a.records_total} records called right
                </Badge>
                <Badge size="lg" variant="light" color={a.breaks_found === a.breaks_total ? 'green' : 'red'}>
                  {a.breaks_total === 0 ? 'Nothing broke' : `${a.breaks_found}/${a.breaks_total} breaks found`}
                </Badge>
                {a.false_alarms > 0 && (
                  <Badge size="lg" variant="light" color="gray">
                    {a.false_alarms} false {a.false_alarms === 1 ? 'alarm' : 'alarms'}
                  </Badge>
                )}
              </Group>
            </div>
            {revealed.pins.length > 0 && (
              <Group gap="sm" align="center">
                <Text size="sm" c="dimmed" maw={320}>
                  The numbered pins mark what you missed. Click one for a question to think about.
                </Text>
                <Button
                  variant="light"
                  leftSection={<IconBulb size={16} />}
                  loading={hinting}
                  disabled={step.hint_level >= 3}
                  onClick={onBiggerHint}
                >
                  {step.hint_level >= 3 ? 'Strongest hint shown' : 'Bigger hint'}
                </Button>
              </Group>
            )}
          </Group>
          {revealed.pins.length > 0 && (
            <Stack gap={4} mt="sm">
              {revealed.pins.map((p, i) => (
                <Group key={i} gap={6} wrap="nowrap" align="flex-start">
                  <Badge circle size="sm" color="violet" style={{ flexShrink: 0 }}>
                    {i + 1}
                  </Badge>
                  <Text size="sm">{p.text}</Text>
                </Group>
              ))}
            </Stack>
          )}
        </Paper>
      )}

      <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="sm">
        {step.records.map((r, i) => {
          const outcome = i < count ? outcomes.find((o) => o.record_id === r.id) : null;
          const guess = predicted[r.id];
          const right = card?.records.find((x) => x.record_id === r.id)?.correct;
          return (
            <Stack key={r.id} gap={4} style={{ opacity: outcome || finished ? 1 : 0.45, transition: 'opacity 300ms ease' }}>
              <RecordCard record={r} outcome={outcome} active={current?.record_id === r.id} />
              <Group gap={6}>
                <Text size="xs" c="dimmed">
                  You said: <b>{guess === 'breaks' ? 'Breaks' : 'Fits'}</b>
                </Text>
                {finished && right !== undefined && (
                  <Badge size="xs" color={right ? 'green' : 'red'} variant="light">
                    {right ? 'Right' : 'Not this time'}
                  </Badge>
                )}
              </Group>
            </Stack>
          );
        })}
      </SimpleGrid>
    </Stack>
  );
}
