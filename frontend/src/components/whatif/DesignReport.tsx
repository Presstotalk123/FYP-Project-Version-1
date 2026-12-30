'use client';

/**
 * The end of a run: where the design started, how it evolved, and how well the
 * student came to see breaks coming.
 *
 *   outcome       completed / completed with unresolved changes / robust early finish
 *   anticipation  per round: records called right, breaks found (AnticipationChart)
 *   blind spots   per kind of weakness: caught vs missed, worst first
 *   filmstrip     every version of the design; selecting one draws it next to its
 *                 tables, with what changed since the version before highlighted
 */

import { useMemo, useState } from 'react';
import { Alert, Badge, Group, Loader, Paper, SimpleGrid, Slider, Stack, Text, Title } from '@mantine/core';
import { IconTrophy } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/services/query-keys';
import { whatIfService } from '@/services/whatif.service';
import { diffErd, diffSchema } from '@/utils/whatif-diff';
import type { RunOutcome, StepStatus } from '@/types/whatif.types';
import { AnticipationChart } from './AnticipationChart';
import { ErdMap } from './ErdMap';
import { TwinView } from './TwinView';
import styles from './whatif.module.css';

const OUTCOME: Record<RunOutcome, { title: string; color: string; text: string }> = {
  completed: { title: 'Run completed', color: 'green', text: 'Your design handled every change in this run.' },
  completed_with_unresolved: {
    title: 'Run completed, with changes left open',
    color: 'orange',
    text: 'You moved on from at least one change. Its requirement is still in your report.',
  },
  robust: {
    title: 'Robust design',
    color: 'violet',
    text: 'Two changes in a row found nothing to break, so the run went straight to the final round.',
  },
};

const STATUS_BADGE: Record<StepStatus, { label: string; color: string }> = {
  predict: { label: 'Open', color: 'gray' },
  revise: { label: 'Open', color: 'gray' },
  complete: { label: 'Handled', color: 'green' },
  unresolved: { label: 'Moved on', color: 'orange' },
};

const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`);

export function DesignReport({ sequenceId }: { sequenceId: number }) {
  const { data: report, isLoading } = useQuery({
    queryKey: queryKeys.whatifReport(sequenceId),
    queryFn: () => whatIfService.getReport(sequenceId),
  });
  const [picked, setPicked] = useState<number | null>(null);

  const versions = report?.versions ?? [];
  const index = picked ?? Math.max(0, versions.length - 1);
  const current = versions[index];
  const previous = index > 0 ? versions[index - 1] : null;
  const diff = useMemo(
    () => ({
      erd: diffErd(previous?.erd ?? null, current?.erd ?? null).highlights,
      schema: diffSchema(previous?.state ?? null, current?.state ?? null).highlights,
    }),
    [previous, current],
  );

  if (isLoading || !report) {
    return (
      <Group justify="center" py="xl">
        <Loader />
      </Group>
    );
  }

  const outcome = OUTCOME[report.outcome];
  const guided = report.steps.filter((s) => s.kind !== 'stress_test');
  const handled = guided.filter((s) => s.status === 'complete').length;
  const final = report.steps.find((s) => s.kind === 'stress_test');

  return (
    <Stack gap="md">
      <Alert color={outcome.color} icon={<IconTrophy size={18} />} title={outcome.title}>
        {outcome.text}
      </Alert>

      <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md">
        <Paper withBorder radius="md" p="md">
          <Text size="sm" c="dimmed">
            Changes handled
          </Text>
          <Text fw={600} style={{ fontSize: 32 }}>
            {handled}/{guided.length}
          </Text>
        </Paper>
        <Paper withBorder radius="md" p="md">
          <Text size="sm" c="dimmed">
            Final round, records called right
          </Text>
          <Text fw={600} style={{ fontSize: 32 }}>
            {pct(final?.accuracy?.records)}
          </Text>
        </Paper>
        <Paper withBorder radius="md" p="md">
          <Text size="sm" c="dimmed">
            Final round, breaks found
          </Text>
          <Text fw={600} style={{ fontSize: 32 }}>
            {pct(final?.accuracy?.breaks)}
          </Text>
        </Paper>
      </SimpleGrid>

      <Paper withBorder radius="md" p="md">
        <Title order={5}>Did you see the breaks coming?</Title>
        <Text size="sm" c="dimmed" mb="sm">
          Each round, before anything ran, you predicted what would happen. The final round you played on your own.
        </Text>
        <AnticipationChart rows={report.anticipation} />
      </Paper>

      {report.blind_spots.length > 0 && (
        <Paper withBorder radius="md" p="md">
          <Title order={5}>Your blind spots</Title>
          <Text size="sm" c="dimmed" mb="sm">
            The kinds of weakness the changes tested, and how often you caught them. A new run starts with the ones you
            missed.
          </Text>
          <Stack gap={6}>
            {report.blind_spots.map((b) => (
              <Group key={b.category} justify="space-between" wrap="nowrap">
                <Text size="sm">{b.label}</Text>
                <Group gap={6} wrap="nowrap">
                  <Badge color="green" variant="light">
                    {b.caught} caught
                  </Badge>
                  <Badge color={b.missed ? 'red' : 'gray'} variant="light">
                    {b.missed} missed
                  </Badge>
                </Group>
              </Group>
            ))}
          </Stack>
        </Paper>
      )}

      <Paper withBorder radius="md" p="md">
        <Title order={5}>How your design evolved</Title>
        <Text size="sm" c="dimmed" mb="sm">
          Select a version, or drag the slider. Green is new since the version before, blue is changed.
        </Text>
        <div className={styles.filmstrip}>
          {versions.map((v, i) => (
            <button
              key={v.label}
              type="button"
              className={styles.frameCard}
              data-active={i === index}
              onClick={() => setPicked(i)}
              aria-pressed={i === index}
            >
              <div className={styles.frameThumb}>{v.erd && <ErdMap view={v.erd} compact />}</div>
              <Text size="xs" fw={700}>
                {v.label}
              </Text>
              {v.title && (
                <Text size="xs" c="dimmed" lineClamp={1}>
                  {v.title}
                </Text>
              )}
            </button>
          ))}
        </div>
        {versions.length > 1 && (
          <Slider
            mt="sm"
            min={0}
            max={versions.length - 1}
            step={1}
            value={index}
            onChange={setPicked}
            label={(i) => versions[i]?.label}
            marks={versions.map((v, i) => ({ value: i, label: i === 0 ? 'Start' : `${i}` }))}
            mb="lg"
          />
        )}
        {current?.erd && (
          <div style={{ marginTop: 16, minHeight: 320 }}>
            <TwinView erd={current.erd} schema={current.state} erdHighlights={diff.erd} schemaHighlights={diff.schema}
              showRows={3} />
          </div>
        )}
        {current?.rationale && (
          <Paper radius="md" p="sm" mt="sm" style={{ background: 'var(--surface-brand)' }}>
            <Text size="xs" c="dimmed">
              Your reasoning
            </Text>
            <Text size="sm">{current.rationale}</Text>
          </Paper>
        )}
      </Paper>

      <Paper withBorder radius="md" p="md">
        <Title order={5} mb="sm">Round by round</Title>
        <Stack gap="xs">
          {report.steps.map((s) => (
            <Group key={s.step_index} justify="space-between" align="flex-start" wrap="nowrap">
              <div>
                <Text size="sm" fw={600}>
                  {s.label}
                  {s.title ? `: ${s.title}` : ''}
                </Text>
                {s.change && (
                  <Text size="xs" c="dimmed">
                    {s.change}
                  </Text>
                )}
              </div>
              <Badge color={STATUS_BADGE[s.status].color} variant="light" style={{ flexShrink: 0 }}>
                {s.kind === 'stress_test' ? 'Played' : STATUS_BADGE[s.status].label}
              </Badge>
            </Group>
          ))}
        </Stack>
      </Paper>
    </Stack>
  );
}
