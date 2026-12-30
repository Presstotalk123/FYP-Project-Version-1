'use client';

/**
 * The end of a run: where the design started, how it evolved, and how well the
 * student came to see breaks coming.
 *
 *   outcome        completed / completed with seasons left open / robust early finish
 *   seasons        closed, incidents seen coming, the final season's calls
 *   anticipation   per season: headlines called right, breaks found (AnticipationChart)
 *   blind spots    per kind of weakness: caught vs missed, worst first
 *   filmstrip      every version of the design; selecting one draws it next to its
 *                  tables, with what changed since the version before highlighted
 *   design review  the AI grader's notes on the final diagram, arriving a little
 *                  after the report (runs.design_review). Advice only: every season
 *                  was closed by running the tables, not by this.
 */

import { useMemo, useState } from 'react';
import { Alert, Badge, Group, Loader, Paper, SimpleGrid, Slider, Stack, Text, Title } from '@mantine/core';
import { IconInfoCircle, IconTrophy } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/services/query-keys';
import { whatIfService } from '@/services/whatif.service';
import { diffErd, diffSchema } from '@/utils/whatif-diff';
import type { DesignReview, RunOutcome, StepStatus } from '@/types/whatif.types';
import { AnticipationChart } from './AnticipationChart';
import { ErdMap } from './ErdMap';
import { TwinView } from './TwinView';
import styles from './whatif.module.css';

const OUTCOME: Record<RunOutcome, { title: string; color: string; text: string }> = {
  completed: { title: 'Run completed', color: 'green', text: 'Your design held every season of this run.' },
  completed_with_unresolved: {
    title: 'Run completed, with seasons left open',
    color: 'orange',
    text: 'You moved on from at least one season. Its headlines still count in your report.',
  },
  robust: {
    title: 'Robust design',
    color: 'violet',
    text: 'Two seasons in a row found nothing to break, so the run went straight to the final season.',
  },
};

const STATUS_BADGE: Record<StepStatus, { label: string; color: string }> = {
  predict: { label: 'Open', color: 'gray' },
  revise: { label: 'Open', color: 'gray' },
  complete: { label: 'Closed', color: 'green' },
  unresolved: { label: 'Moved on', color: 'orange' },
};

const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`);

function Review({ review }: { review: DesignReview | undefined }) {
  if (!review || review.status === 'skipped' || review.status === 'not_yet') return null;
  return (
    <Paper withBorder radius="md" p="md">
      <Group justify="space-between" align="flex-start" wrap="nowrap">
        <div>
          <Title order={5}>Design review</Title>
          <Text size="sm" c="dimmed">
            Akela&apos;s grader read your final diagram against the brief and every season&apos;s new requirements.
          </Text>
        </div>
        {review.status === 'ready' && typeof review.score?.percent === 'number' && (
          <Badge size="lg" variant="light" color="grape" style={{ flexShrink: 0 }}>
            {review.passed}/{review.total} checks · {review.score.percent}%
          </Badge>
        )}
      </Group>
      {review.status === 'pending' && (
        <Group gap="xs" mt="sm">
          <Loader size="xs" />
          <Text size="sm" c="dimmed">
            Reviewing your final diagram. This takes a minute; the notes appear here.
          </Text>
        </Group>
      )}
      {review.status === 'failed' && (
        <Text size="sm" c="dimmed" mt="sm">
          The review could not run this time. It does not change anything above.
        </Text>
      )}
      {review.status === 'ready' && (
        <Stack gap={6} mt="sm">
          {(review.notes ?? []).length === 0 ? (
            <Text size="sm" c="green.8">
              Every check passes.
            </Text>
          ) : (
            (review.notes ?? []).map((n) => (
              <Group key={n.id} gap="xs" align="flex-start" wrap="nowrap">
                <Badge size="sm" variant="light" color={n.status === 'partial' ? 'yellow' : 'orange'} style={{ flexShrink: 0 }}>
                  {n.status === 'partial' ? 'Partly' : 'Not yet'}
                </Badge>
                <Text size="sm">
                  {n.brief_reason || n.id}
                  {n.added_by_run && (
                    <Text span size="xs" c="dimmed">
                      {' '}
                      · from this run&apos;s seasons
                    </Text>
                  )}
                </Text>
              </Group>
            ))
          )}
        </Stack>
      )}
      <Group gap={6} mt="sm" wrap="nowrap">
        <IconInfoCircle size={14} color="var(--text-muted)" style={{ flexShrink: 0 }} />
        <Text size="xs" c="dimmed">
          Notes only. Every season was closed by running your tables, not by this review.
        </Text>
      </Group>
    </Paper>
  );
}

export function DesignReport({ sequenceId }: { sequenceId: number }) {
  const { data: report, isLoading } = useQuery({
    queryKey: queryKeys.whatifReport(sequenceId),
    queryFn: () => whatIfService.getReport(sequenceId),
    // The design review lands a little after the run ends: look again until it does.
    refetchInterval: (q) => (q.state.data?.design_review?.status === 'pending' ? 5000 : false),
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
  const handled = report.seasons?.closed ?? guided.filter((s) => s.status === 'complete').length;
  const final = report.steps.find((s) => s.kind === 'stress_test');
  const incidents = report.incidents;
  // A lab run has no predictions: nothing to chart, and incidents count as fixed.
  const predicted = report.anticipation.some((r) => r.records !== null || r.breaks !== null);

  return (
    <Stack gap="md">
      <Alert color={outcome.color} icon={<IconTrophy size={18} />} title={outcome.title}>
        {outcome.text}
      </Alert>

      <SimpleGrid cols={{ base: 1, sm: 2, md: 4 }} spacing="md">
        <Paper withBorder radius="md" p="md">
          <Text size="sm" c="dimmed">
            {predicted ? 'Seasons closed' : 'Events handled'}
          </Text>
          <Text fw={600} style={{ fontSize: 32 }}>
            {handled}/{guided.length}
          </Text>
        </Paper>
        <Paper withBorder radius="md" p="md">
          <Text size="sm" c="dimmed">
            {incidents?.predicted === false ? 'Incidents fixed' : 'Incidents you saw coming'}
          </Text>
          <Text fw={600} style={{ fontSize: 32 }}>
            {incidents ? `${incidents.caught}/${incidents.total}` : '—'}
          </Text>
        </Paper>
        {final && (
          <>
            <Paper withBorder radius="md" p="md">
              <Text size="sm" c="dimmed">
                Final season, headlines called right
              </Text>
              <Text fw={600} style={{ fontSize: 32 }}>
                {pct(final?.accuracy?.records)}
              </Text>
            </Paper>
            <Paper withBorder radius="md" p="md">
              <Text size="sm" c="dimmed">
                Final season, breaks found
              </Text>
              <Text fw={600} style={{ fontSize: 32 }}>
                {pct(final?.accuracy?.breaks)}
              </Text>
            </Paper>
          </>
        )}
      </SimpleGrid>

      {predicted && (
      <Paper withBorder radius="md" p="md">
        <Title order={5}>Did you see the breaks coming?</Title>
        <Text size="sm" c="dimmed" mb="sm">
          Each season you called every headline before it landed. The final season you played on your own.
        </Text>
        <AnticipationChart rows={report.anticipation} />
      </Paper>
      )}

      {report.blind_spots.length > 0 && (
        <Paper withBorder radius="md" p="md">
          <Title order={5}>Your blind spots</Title>
          <Text size="sm" c="dimmed" mb="sm">
            The kinds of weakness the events tested, and how often you handled them. A new run starts with the ones you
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

      <Review review={report.design_review} />

      <Paper withBorder radius="md" p="md">
        <Title order={5} mb="sm">{predicted ? 'Season by season' : 'Event by event'}</Title>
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
                {s.incidents && (
                  <Text size="xs" c="dimmed" mt={2}>
                    {s.incidents.total === 0
                      ? 'Nothing broke.'
                      : `${s.incidents.caught} of ${s.incidents.total} ${s.kind === 'migration' ? 'bad rows found' : 'breaks called'}.`}
                    {s.replays ? ` ${s.replays} replay${s.replays === 1 ? '' : 's'}.` : ''}
                    {s.clues ? ` ${s.clues} clue${s.clues === 1 ? '' : 's'}.` : ''}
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
