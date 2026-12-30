'use client';

/**
 * A What-If run: implement the design in SQL, then see what requirement changes
 * do to it. This shell holds the run's stage bar and brief; each stage is its
 * own component.
 */

import { useState } from 'react';
import Link from 'next/link';
import {
  Alert, Anchor, Badge, Button, Collapse, Container, Grid, Group, Loader, NavLink, Paper, Stack, Stepper, Text, Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconAlertCircle, IconArrowLeft, IconArrowRight, IconFlag, IconLock, IconReport } from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DescriptionMarkdown } from '@/components/common/DescriptionMarkdown';
import { queryKeys } from '@/services/query-keys';
import { whatIfService } from '@/services/whatif.service';
import { getApiErrorMessage } from '@/utils/api-error';
import type { StepStatus, WhatIfSequence } from '@/types/whatif.types';
import { ChangeStep } from './ChangeStep';
import { DesignReport } from './DesignReport';
import { ImplementStage } from './ImplementStage';

const STEP_COLOR: Record<StepStatus, string> = {
  predict: 'violet',
  revise: 'red',
  complete: 'green',
  unresolved: 'orange',
};

/** The run's requirements, in order: the brief, then each change. */
function RequirementsRail({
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
  return (
    <Paper withBorder radius="md" p="xs">
      <Text size="xs" c="dimmed" tt="uppercase" fw={600} px="xs" pt={4} pb={6}>
        Requirements
      </Text>
      <NavLink label="Original brief" description="Your tables hold its data" leftSection={<Badge circle color="green" size="sm">✓</Badge>} />
      {guided.map((st) => (
        <NavLink
          key={st.id}
          active={selected === st.id}
          label={st.title || `Change ${st.step_index}`}
          description={`Change ${st.step_index}`}
          onClick={() => onSelect(st.id)}
          leftSection={
            <Badge circle color={STEP_COLOR[st.status]} size="sm">
              {st.step_index}
            </Badge>
          }
        />
      ))}
      {!seq.robust && Array.from({ length: Math.max(0, seq.max_steps - guided.length) }, (_, i) => (
        <NavLink key={`next-${i}`} disabled label={`Change ${guided.length + i + 1}`} description="Not yet"
          leftSection={<IconLock size={14} />} />
      ))}
      <NavLink
        disabled={!final}
        active={!!final && selected === final.id}
        label="Final round"
        description="On your own"
        onClick={final ? () => onSelect(final.id) : undefined}
        leftSection={final ? <IconFlag size={14} /> : <IconLock size={14} />}
      />
      {seq.stage === 'completed' && (
        <NavLink active={selected === null} label="Your design report" leftSection={<IconReport size={14} />}
          onClick={() => onSelect(null)} />
      )}
    </Paper>
  );
}

const STAGE_INDEX = { implement: 0, whatif: 1, completed: 3, abandoned: 3 } as const;

export function WhatIfWorkspace({ sequenceId }: { sequenceId: number }) {
  const queryClient = useQueryClient();
  const [briefOpen, setBriefOpen] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const seqKey = queryKeys.whatifSequence(sequenceId);
  const { data: seq, error, isLoading } = useQuery({
    queryKey: seqKey,
    queryFn: () => whatIfService.getSequence(sequenceId),
  });

  const finalRound = async () => {
    setCreating(true);
    try {
      const step = await whatIfService.startFinalRound(sequenceId);
      queryClient.setQueryData(queryKeys.whatifStep(step.id), step);
      await queryClient.invalidateQueries({ queryKey: seqKey });
      setSelected(step.id);
    } catch (err) {
      notifications.show({ color: 'red', title: 'Could not start the final round', message: getApiErrorMessage(err) });
    } finally {
      setCreating(false);
    }
  };

  const nextChange = async () => {
    setCreating(true);
    try {
      const step = await whatIfService.createStep(sequenceId);
      queryClient.setQueryData(queryKeys.whatifStep(step.id), step);
      await queryClient.invalidateQueries({ queryKey: seqKey });
      setSelected(step.id);
    } catch (err) {
      notifications.show({ color: 'red', title: 'Could not start the change', message: getApiErrorMessage(err) });
    } finally {
      setCreating(false);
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

  const active = STAGE_INDEX[seq.stage];
  const passed = !!seq.baseline?.passed;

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

        <Stepper active={active} size="sm" allowNextStepsSelect={false}>
          <Stepper.Step label="Build it in SQL" description="Tables that hold the brief's data" />
          <Stepper.Step
            label="What if…?"
            description={`${seq.max_steps} changes`}
            icon={active < 1 && !passed ? <IconLock size={16} /> : undefined}
          />
          <Stepper.Step label="Final round" description="On your own" />
        </Stepper>

        {seq.stage === 'implement' && (
          <ImplementStage sequence={seq} onStart={nextChange} starting={creating} />
        )}
        {seq.stage !== 'implement' && (() => {
          const last = seq.steps[seq.steps.length - 1];
          const done = seq.stage === 'completed';
          // A finished run opens on its report; otherwise on the latest step.
          const current = done ? selected : selected ?? last?.id ?? null;
          const canNext = !seq.ready_for_final && !!last && (last.status === 'complete' || last.status === 'unresolved')
            && seq.steps.length < seq.max_steps;
          return (
            <Grid gutter="md">
              <Grid.Col span={{ base: 12, lg: 2 }}>
                <RequirementsRail seq={seq} selected={current} onSelect={setSelected} />
              </Grid.Col>
              <Grid.Col span={{ base: 12, lg: 10 }} style={{ minWidth: 0 }}>
              <Stack gap="md">
                {done && current === null && <DesignReport sequenceId={sequenceId} />}
                {current && (
                  <ChangeStep
                    key={current}
                    stepId={current}
                    onResolved={() => {
                      queryClient.invalidateQueries({ queryKey: seqKey });
                      queryClient.invalidateQueries({ queryKey: queryKeys.whatifReport(sequenceId) });
                    }}
                  />
                )}
                {done && current !== null && (
                  <Group justify="flex-end">
                    <Button variant="light" leftSection={<IconReport size={16} />} onClick={() => setSelected(null)}>
                      See your design report
                    </Button>
                  </Group>
                )}
                {seq.ready_for_final && current === last?.id && (
                  <Alert color="violet" title={seq.robust ? 'Your design held twice in a row' : 'Every change done'}>
                    <Group justify="space-between" align="center" gap="sm">
                      <Text size="sm">
                        The final round mixes what you have built with something new. No hints, no tutor: just your
                        prediction.
                      </Text>
                      <Button leftSection={<IconFlag size={16} />} loading={creating} onClick={finalRound}>
                        Start the final round
                      </Button>
                    </Group>
                  </Alert>
                )}
                {canNext && current === last?.id && (
                  <Group justify="flex-end">
                    <Button size="md" rightSection={<IconArrowRight size={16} />} loading={creating} onClick={nextChange}>
                      Next change
                    </Button>
                  </Group>
                )}

              </Stack>
              </Grid.Col>
            </Grid>
          );
        })()}
      </Stack>
    </Container>
  );
}
