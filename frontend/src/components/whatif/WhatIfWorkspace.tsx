'use client';

/**
 * A What-If run. First the student builds their design in SQL (ImplementStage,
 * a page like any other). Then it goes live: a full-screen workspace for a
 * laptop screen, with seasons of headlines played into their tables
 * (SeasonStep), a final season on their own, and the report.
 *
 *   top bar   back · run · "Season 2 of 3" · stability · brief · next season
 *   rail      one dot per season, the final season, the report
 *   centre    the season (its own workspace and live panel)
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ActionIcon, Alert, Anchor, Button, Collapse, Container, Drawer, Group, Loader, Paper, Stack, Stepper, Text, Title,
  Tooltip,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import {
  IconAlertCircle, IconArrowLeft, IconArrowRight, IconFileDescription, IconFlag, IconLock, IconReport,
} from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DescriptionMarkdown } from '@/components/common/DescriptionMarkdown';
import { queryKeys } from '@/services/query-keys';
import { whatIfService } from '@/services/whatif.service';
import { getApiErrorMessage } from '@/utils/api-error';
import type { WhatIfSequence, WhatIfStepBrief } from '@/types/whatif.types';
import { DesignReport } from './DesignReport';
import { ImplementStage } from './ImplementStage';
import { SeasonStep, seasonLabel } from './SeasonStep';
import { StabilityMeter } from './StabilityMeter';
import s from './season.module.css';

const LIVE_KEY = 'whatif-live-collapsed';

function railState(st: WhatIfStepBrief): string | undefined {
  if (st.status === 'complete') return 'complete';
  if (st.status === 'unresolved') return 'unresolved';
  if (st.status === 'revise') return 'open';
  return undefined;
}

function SeasonsRail({
  seq,
  selected,
  onSelect,
}: {
  seq: WhatIfSequence;
  selected: number | null;
  onSelect: (stepId: number | null) => void;
}) {
  const guided = seq.steps.filter((st) => st.kind !== 'stress_test');
  const final = seq.steps.find((st) => st.kind === 'stress_test');
  const upcoming = seq.robust ? 0 : Math.max(0, seq.max_steps - guided.length);
  return (
    <nav className={s.rail} aria-label="Seasons">
      {guided.map((st, i) => (
        <div key={st.id} style={{ display: 'contents' }}>
          {i > 0 && <span className={s.railLine} aria-hidden />}
          <Tooltip label={`${seasonLabel(st)}: ${st.title || 'Untitled'}`} position="right" withArrow>
            <button type="button" className={s.railDot} data-state={railState(st)} data-active={selected === st.id}
              aria-current={selected === st.id ? 'step' : undefined} onClick={() => onSelect(st.id)}>
              {st.kind === 'migration' ? 'A' : st.step_index}
            </button>
          </Tooltip>
        </div>
      ))}
      {Array.from({ length: upcoming }, (_, i) => (
        <div key={`next-${i}`} style={{ display: 'contents' }}>
          {(guided.length > 0 || i > 0) && <span className={s.railLine} aria-hidden />}
          <Tooltip label="Not yet" position="right" withArrow>
            <button type="button" className={s.railDot} disabled aria-label={`Season ${guided.length + i + 1}, not yet`}>
              <IconLock size={13} />
            </button>
          </Tooltip>
        </div>
      ))}
      <span className={s.railLine} aria-hidden />
      <Tooltip label={final ? 'Final season: on your own' : 'Final season: after the others'} position="right" withArrow>
        <button type="button" className={s.railDot} disabled={!final} data-state={final ? railState(final) : undefined}
          data-active={!!final && selected === final.id} onClick={final ? () => onSelect(final.id) : undefined}
          aria-label="Final season">
          <IconFlag size={14} />
        </button>
      </Tooltip>
      {seq.stage === 'completed' && (
        <>
          <span className={s.railLine} aria-hidden />
          <Tooltip label="Your design report" position="right" withArrow>
            <button type="button" className={s.railDot} data-active={selected === null} onClick={() => onSelect(null)}
              aria-label="Your design report">
              <IconReport size={14} />
            </button>
          </Tooltip>
        </>
      )}
    </nav>
  );
}

const STAGE_INDEX = { implement: 0, whatif: 1, completed: 3, abandoned: 3 } as const;

/** The build stage: a normal page, before the design goes live. */
function BuildPage({ seq, onStart, starting }: { seq: WhatIfSequence; onStart: () => void; starting: boolean }) {
  const [briefOpen, setBriefOpen] = useState(false);
  return (
    <Container fluid px="md" py="md">
      <Stack gap="md">
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <div>
            <Anchor component={Link} href={`/er-diagram/${seq.question.id}`} size="sm" c="dimmed">
              <Group gap={4} wrap="nowrap">
                <IconArrowLeft size={14} /> Back to the question
              </Group>
            </Anchor>
            <Title order={2} mt={4}>
              What if: {seq.question.title}
            </Title>
          </div>
          <Button variant="subtle" size="sm" onClick={() => setBriefOpen((o) => !o)} style={{ flexShrink: 0 }}>
            {briefOpen ? 'Hide the brief' : 'Show the brief'}
          </Button>
        </Group>
        <Collapse in={briefOpen}>
          <Paper withBorder radius="md" p="md">
            <DescriptionMarkdown content={seq.question.problem_statement} />
          </Paper>
        </Collapse>
        <Stepper active={STAGE_INDEX[seq.stage]} size="sm" allowNextStepsSelect={false}>
          <Stepper.Step label="Build it in SQL" description="Tables that hold the brief's data" />
          <Stepper.Step label="Go live" description={`${seq.max_steps} seasons of headlines`} />
          <Stepper.Step label="Final season" description="On your own" />
        </Stepper>
        <ImplementStage sequence={seq} onStart={onStart} starting={starting} />
      </Stack>
    </Container>
  );
}

export function WhatIfWorkspace({ sequenceId }: { sequenceId: number }) {
  const queryClient = useQueryClient();
  const [briefOpen, setBriefOpen] = useState(false);
  const [selected, setSelected] = useState<number | null | undefined>(undefined);
  const [creating, setCreating] = useState<'next' | 'final' | null>(null);
  const [liveCollapsed, setLiveCollapsed] = useState(false);
  const seqKey = queryKeys.whatifSequence(sequenceId);
  const { data: seq, error, isLoading } = useQuery({
    queryKey: seqKey,
    queryFn: () => whatIfService.getSequence(sequenceId),
  });

  // The panel's last state, per browser. Read after mount (the server render
  // cannot see storage), and never trusted to exist.
  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      try {
        if (window.localStorage.getItem(LIVE_KEY) === '1') setLiveCollapsed(true);
      } catch {
        // storage blocked: the panel starts open
      }
    });
    return () => window.cancelAnimationFrame(id);
  }, []);
  const toggleLive = () =>
    setLiveCollapsed((c) => {
      try {
        window.localStorage.setItem(LIVE_KEY, c ? '0' : '1');
      } catch {
        // storage blocked: the choice lasts for this visit only
      }
      return !c;
    });

  const last = seq?.steps[seq.steps.length - 1];
  const done = seq?.stage === 'completed';
  // A finished run opens on its report; otherwise on the latest season.
  const current = selected === undefined ? (done ? null : last?.id ?? null) : selected;
  const currentBrief = seq?.steps.find((st) => st.id === current);
  const { data: site } = useQuery({
    queryKey: queryKeys.whatifSite(current ?? 0),
    queryFn: () => whatIfService.getSite(current as number),
    enabled: !!current && seq?.stage !== 'implement',
  });

  const create = async (kind: 'next' | 'final') => {
    setCreating(kind);
    try {
      const step = kind === 'next'
        ? await whatIfService.createStep(sequenceId)
        : await whatIfService.startFinalRound(sequenceId);
      queryClient.setQueryData(queryKeys.whatifStep(step.id), step);
      await queryClient.invalidateQueries({ queryKey: seqKey });
      setSelected(step.id);
    } catch (err) {
      notifications.show({
        color: 'red',
        title: kind === 'next' ? 'Could not start the season' : 'Could not start the final season',
        message: getApiErrorMessage(err),
      });
    } finally {
      setCreating(null);
    }
  };

  if (isLoading) {
    return (
      <Container py="xl">
        <Group justify="center">
          <Loader />
        </Group>
      </Container>
    );
  }
  if (error || !seq) {
    return (
      <Container py="xl">
        <Alert icon={<IconAlertCircle size={16} />} color="red" title="Could not open this run">
          {getApiErrorMessage(error, 'Not found')}
        </Alert>
      </Container>
    );
  }
  if (seq.stage === 'implement') {
    return <BuildPage seq={seq} onStart={() => create('next')} starting={creating === 'next'} />;
  }

  const guided = seq.steps.filter((st) => st.kind !== 'stress_test');
  const canNext = !seq.ready_for_final && !!last && (last.status === 'complete' || last.status === 'unresolved')
    && seq.steps.length < seq.max_steps;
  const progress = done
    ? 'Run complete'
    : currentBrief?.kind === 'stress_test'
      ? 'Final season'
      : currentBrief
        ? `Season ${guided.findIndex((g) => g.id === currentBrief.id) + 1} of ${seq.max_steps}`
        : '';
  const onRunChanged = () => {
    queryClient.invalidateQueries({ queryKey: seqKey });
    queryClient.invalidateQueries({ queryKey: queryKeys.whatifReport(sequenceId) });
  };

  return (
    <div className={s.shell}>
      <header className={s.topbar}>
        <Tooltip label="Back to the question" withArrow>
          <ActionIcon component={Link} href={`/er-diagram/${seq.question.id}`} variant="subtle" color="gray"
            aria-label="Back to the question">
            <IconArrowLeft size={18} />
          </ActionIcon>
        </Tooltip>
        <div className={s.topTitle}>What if: {seq.question.title}</div>
        {progress && (
          <>
            <span className={s.topDivider} aria-hidden />
            <span className={s.topMeta}>{progress}</span>
          </>
        )}
        <span className={s.topSpacer} />
        {site && current && (
          <Tooltip label="How much of what has happened the site shows correctly" withArrow>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} className={s.topMeta}>
              <StabilityMeter value={site.stability} size={22} />
              {site.stability}%
            </span>
          </Tooltip>
        )}
        <Button variant="subtle" color="gray" size="xs" leftSection={<IconFileDescription size={15} />}
          onClick={() => setBriefOpen(true)}>
          Brief
        </Button>
        {canNext && (
          <Button size="xs" rightSection={<IconArrowRight size={14} />} loading={creating === 'next'}
            onClick={() => create('next')}>
            Next season
          </Button>
        )}
        {seq.ready_for_final && (
          <Tooltip label="Headlines from everything so far, and something new. No clues, no tutor." withArrow>
            <Button size="xs" color="grape" leftSection={<IconFlag size={14} />} loading={creating === 'final'}
              onClick={() => create('final')}>
              {seq.robust ? 'Your design held: final season' : 'Start the final season'}
            </Button>
          </Tooltip>
        )}
        {done && current !== null && (
          <Button size="xs" variant="light" leftSection={<IconReport size={14} />} onClick={() => setSelected(null)}>
            Your report
          </Button>
        )}
      </header>

      <div className={s.body} data-live={current === null ? 'none' : liveCollapsed ? 'collapsed' : undefined}>
        <SeasonsRail seq={seq} selected={current} onSelect={setSelected} />
        {creating && (
          <main className={s.main} style={{ gridColumn: '2 / -1', placeContent: 'center', justifyItems: 'center' }}>
            <Loader />
            <Text size="sm" c="dimmed">
              {creating === 'next' ? 'Writing the next season for your design…' : 'Writing the final season…'}
            </Text>
          </main>
        )}
        {!creating && current === null && (
          <main className={s.mainScroll}>
            <div style={{ maxWidth: 1100, margin: '0 auto' }}>
              <DesignReport sequenceId={sequenceId} />
            </div>
          </main>
        )}
        {!creating && current !== null && (
          <SeasonStep key={current} stepId={current} liveCollapsed={liveCollapsed} onToggleLive={toggleLive}
            onRunChanged={onRunChanged} />
        )}
      </div>

      <Drawer opened={briefOpen} onClose={() => setBriefOpen(false)} position="right" size={440} title="The brief">
        <Stack gap="md">
          <DescriptionMarkdown content={seq.question.problem_statement} />
          {guided.length > 0 && (
            <div>
              <Text size="xs" c="dimmed" tt="uppercase" fw={600} mb={6}>
                Since then
              </Text>
              <Stack gap={6}>
                {guided.map((st) => (
                  <Text key={st.id} size="sm">
                    <b>{seasonLabel(st)}.</b> {st.title}
                  </Text>
                ))}
              </Stack>
            </div>
          )}
        </Stack>
      </Drawer>
    </div>
  );
}
