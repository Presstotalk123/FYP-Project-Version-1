'use client';

/**
 * One requirement change: predict → see what happened → revise until it fits.
 */

import { useState } from 'react';
import { Alert, Badge, Collapse, Group, Loader, Paper, Stack, Text, Title, UnstyledButton } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconChevronDown, IconChevronRight, IconInfoCircle, IconLockAccess } from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/services/query-keys';
import { whatIfService } from '@/services/whatif.service';
import { getApiErrorMessage } from '@/utils/api-error';
import type { PredictionInput, Scenario, StepStatus, WhatIfStep } from '@/types/whatif.types';
import { AskDrawer } from './AskDrawer';
import { MigrationStep } from './MigrationStep';
import { PredictPanel } from './PredictPanel';
import { RevealPanel } from './RevealPanel';
import { RevisePanel } from './RevisePanel';

const STATUS: Record<StepStatus, { label: string; color: string }> = {
  predict: { label: 'Predict', color: 'violet' },
  revise: { label: 'Breaks your design', color: 'red' },
  complete: { label: 'Handled', color: 'green' },
  unresolved: { label: 'Moved on', color: 'orange' },
};

export function RequirementCard({
  index,
  scenario,
  status,
  dirty = false,
  final = false,
}: {
  index: number;
  scenario: Scenario;
  status: StepStatus;
  dirty?: boolean;
  final?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const meta =
    dirty && status === 'predict'
      ? { label: 'Find the bad rows', color: 'violet' }
      : dirty && status === 'revise'
        ? { label: 'Clean up and redesign', color: 'orange' }
        : STATUS[status];
  return (
    <Paper withBorder radius="md" p="md" style={{ borderLeft: '4px solid var(--brand-lilac)' }}>
      <Group justify="space-between" align="flex-start" wrap="nowrap" gap="sm">
        <div>
          <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
            {final ? 'Final round' : `Change ${index}`}
            {dirty ? ' · Dirty data' : ''}
          </Text>
          <Title order={4} mt={2}>
            {scenario.title}
          </Title>
          <Text size="md" mt={6}>
            {scenario.change}
          </Text>
        </div>
        <Badge color={meta.color} variant="light" style={{ flexShrink: 0 }}>
          {meta.label}
        </Badge>
      </Group>
      {scenario.narrative && (
        <>
          <UnstyledButton onClick={() => setOpen((o) => !o)} mt={6}>
            <Group gap={4}>
              {open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
              <Text size="xs" c="dimmed">
                More context
              </Text>
            </Group>
          </UnstyledButton>
          <Collapse in={open}>
            <Text size="sm" c="dimmed" mt={4}>
              {scenario.narrative}
            </Text>
          </Collapse>
        </>
      )}
      {final && status === 'predict' && (
        <Alert color="violet" variant="light" icon={<IconLockAccess size={16} />} mt="sm">
          On your own this time: no hints and no tutor. Predict every record, then run it.
        </Alert>
      )}
      {!final && scenario.handles_it && status === 'predict' && (
        <Alert color="blue" variant="light" icon={<IconInfoCircle size={16} />} mt="sm">
          Does your design already handle this? Predict as usual. &ldquo;Everything fits&rdquo; can be the right
          answer.
        </Alert>
      )}
    </Paper>
  );
}

export function ChangeStep({ stepId, onResolved }: { stepId: number; onResolved: () => void }) {
  // onResolved: the run's own state changed (a change closed, or the run ended).
  const queryClient = useQueryClient();
  const key = queryKeys.whatifStep(stepId);
  const { data: step, isLoading } = useQuery({ queryKey: key, queryFn: () => whatIfService.getStep(stepId) });
  const [busy, setBusy] = useState(false);
  const [showReveal, setShowReveal] = useState(true);

  if (isLoading || !step) {
    return (
      <Group justify="center" py="xl">
        <Loader />
      </Group>
    );
  }

  const set = (s: WhatIfStep) => queryClient.setQueryData(key, s);

  const predict = async (p: PredictionInput) => {
    setBusy(true);
    try {
      const next = await whatIfService.predict(step.id, p);
      set(next);
      if (next.kind === 'stress_test') onResolved();      // the final round ends the run
    } catch (err) {
      notifications.show({ color: 'red', title: 'Could not run it', message: getApiErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const hint = async () => {
    setBusy(true);
    try {
      set(await whatIfService.biggerHint(step.id));
    } catch (err) {
      notifications.show({ color: 'red', title: 'No hint', message: getApiErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap="md">
      <RequirementCard index={step.step_index} scenario={step.scenario} status={step.status}
        dirty={step.kind === 'migration'} final={step.kind === 'stress_test'} />
      {step.status !== 'predict' && step.kind !== 'stress_test' && step.status !== 'complete' && (
        <Group justify="flex-end" mt={-8}>
          <AskDrawer stepId={step.id} />
        </Group>
      )}

      {step.kind === 'migration' && (
        <MigrationStep
          step={step}
          onResolved={onResolved}
          onMovedOn={async () => {
            await queryClient.invalidateQueries({ queryKey: key });
            onResolved();
          }}
        />
      )}

      {step.kind !== 'migration' && step.status === 'predict' && (
        <PredictPanel step={step} submitting={busy} onSubmit={predict} />
      )}

      {step.kind !== 'migration' && step.status !== 'predict' && step.revealed && (
        <>
          <UnstyledButton onClick={() => setShowReveal((o) => !o)}>
            <Group gap={6}>
              {showReveal ? <IconChevronDown size={16} /> : <IconChevronRight size={16} />}
              <Title order={5}>What the change did</Title>
            </Group>
          </UnstyledButton>
          <Collapse in={showReveal}>
            <RevealPanel step={step} onBiggerHint={hint} hinting={busy} />
          </Collapse>
          {step.kind !== 'stress_test' && (
            <>
              <Title order={5} mt="sm">
                {step.status === 'complete' ? 'Your revision' : 'Revise your design'}
              </Title>
              <RevisePanel
                step={step}
                onSubmitted={async (_result, resolved) => {
                  await queryClient.invalidateQueries({ queryKey: key });
                  if (resolved) {
                    setShowReveal(false);
                    onResolved();
                  }
                }}
                onMovedOn={async () => {
                  await queryClient.invalidateQueries({ queryKey: key });
                  onResolved();
                }}
              />
            </>
          )}
        </>
      )}
    </Stack>
  );
}
