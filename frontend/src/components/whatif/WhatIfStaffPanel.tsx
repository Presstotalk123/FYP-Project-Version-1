'use client';

/**
 * Staff view of What-If on one ER question: its settings, and what Akela
 * generated for each student.
 *
 * Scenarios are written per student by an LLM, so this is where staff steer
 * them before use (guidance) and check them after (the audit). Every step shows
 * what the student saw and what they never did: the probes and bad rows Akela
 * kept with its reasons, the ones it rejected and why, and the student's
 * prediction accuracy. A step that should not have been generated is flagged
 * with a note.
 */

import { useEffect, useState } from 'react';
import {
  Accordion, Alert, Badge, Button, Group, NumberInput, Paper, SegmentedControl, Stack, Switch, Text, Textarea, Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconFlag, IconFlask } from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/services/query-keys';
import { whatIfService } from '@/services/whatif.service';
import { getApiErrorMessage } from '@/utils/api-error';
import type { AuditStep, WhatIfQuestionConfig } from '@/types/whatif.types';

const KIND = { change: 'Change', migration: 'Dirty data', stress_test: 'Final round' } as const;
const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`);

function Claims({ title, items, rejected }: { title: string; items: AuditStep['probes']; rejected?: boolean }) {
  if (!items.length) return null;
  return (
    <div>
      <Text size="xs" fw={700} c={rejected ? 'dimmed' : undefined}>
        {title}
      </Text>
      <Stack gap={2}>
        {items.map((p, i) => (
          <Group key={i} gap={6} wrap="nowrap" align="flex-start">
            <Badge size="xs" variant="light" color={rejected ? 'gray' : 'violet'} style={{ flexShrink: 0 }}>
              {p.kind}
            </Badge>
            <Text size="xs" c={rejected ? 'dimmed' : undefined}>
              {String(p.explanation ?? '')}
              {p.reason ? ` — rejected: ${String(p.reason)}` : ''}
              {Array.isArray(p.markers) && p.markers.length ? ` (markers: ${p.markers.join(', ')})` : ''}
            </Text>
          </Group>
        ))}
      </Stack>
    </div>
  );
}

function StepAudit({ step, onChanged }: { step: AuditStep; onChanged: () => void }) {
  const [note, setNote] = useState(step.staff_note ?? '');
  const [busy, setBusy] = useState(false);
  const save = async (flagged: boolean) => {
    setBusy(true);
    try {
      await whatIfService.flagStep(step.id, flagged, note);
      onChanged();
    } catch (err) {
      notifications.show({ color: 'red', title: 'Could not save', message: getApiErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Paper withBorder radius="md" p="sm" style={step.staff_flag ? { borderColor: 'var(--error)' } : undefined}>
      <Group justify="space-between" align="flex-start" wrap="nowrap">
        <div>
          <Group gap={6}>
            <Badge variant="light">{KIND[step.kind]} {step.kind === 'stress_test' ? '' : step.step_index}</Badge>
            <Badge variant="light" color={step.status === 'complete' ? 'green' : step.status === 'unresolved' ? 'orange' : 'gray'}>
              {step.status}
            </Badge>
            {step.staff_flag && <Badge color="red" leftSection={<IconFlag size={10} />}>Flagged</Badge>}
          </Group>
          <Text fw={600} size="sm" mt={4}>
            {step.scenario?.title}
          </Text>
          <Text size="sm">{step.scenario?.change}</Text>
        </div>
        <Stack gap={0} align="flex-end" style={{ flexShrink: 0 }}>
          <Text size="xs" c="dimmed">
            records {pct(step.accuracy?.records)} · breaks {pct(step.accuracy?.breaks)}
          </Text>
          <Text size="xs" c="dimmed">
            {step.test_attempts} replays{step.clues ? ` · ${step.clues} clues` : ''}
          </Text>
          {step.incidents && step.incidents.total > 0 && (
            <Text size="xs" c="dimmed">
              {step.incidents.caught}/{step.incidents.total} incidents seen coming
            </Text>
          )}
        </Stack>
      </Group>
      <Stack gap={6} mt="xs">
        <Claims title="Kept (the student's design really breaks here)" items={step.probes} />
        <Claims title="Bad rows injected" items={step.injections} />
        <Claims title="Rejected by Akela's checks (never shown)" items={[...step.rejected_probes, ...step.rejected_injections]} rejected />
        {step.records.length > 0 && (
          <Text size="xs" c="dimmed">
            Headlines: {step.records.map((r) => r.headline || r.summary).join(' · ')}
          </Text>
        )}
        {step.rationale && (
          <Text size="xs">
            <b>Rationale:</b> {step.rationale}
          </Text>
        )}
        <Group align="flex-end" gap="xs">
          <Textarea size="xs" placeholder="Note (why this scenario is wrong or unsuitable)" autosize minRows={1}
            value={note} onChange={(e) => setNote(e.currentTarget.value)} style={{ flex: 1 }} />
          {step.staff_flag ? (
            <Button size="xs" variant="default" loading={busy} onClick={() => save(false)}>
              Clear flag
            </Button>
          ) : (
            <Button size="xs" color="red" variant="light" leftSection={<IconFlag size={12} />} loading={busy}
              onClick={() => save(true)}>
              Flag
            </Button>
          )}
        </Group>
      </Stack>
    </Paper>
  );
}

export function WhatIfStaffPanel({ questionId }: { questionId: number }) {
  const queryClient = useQueryClient();
  const configKey = queryKeys.whatifConfig(questionId);
  const runsKey = queryKeys.whatifRuns(questionId);
  const { data: config } = useQuery({ queryKey: configKey, queryFn: () => whatIfService.getConfig(questionId) });
  const { data: runs } = useQuery({ queryKey: runsKey, queryFn: () => whatIfService.listRuns(questionId) });
  const [draft, setDraft] = useState<WhatIfQuestionConfig | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (config && !draft) {
      const id = requestAnimationFrame(() => setDraft(config));
      return () => cancelAnimationFrame(id);
    }
  }, [config, draft]);

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      queryClient.setQueryData(configKey, await whatIfService.saveConfig(questionId, draft));
      notifications.show({ color: 'green', title: 'Saved', message: 'What-If settings for this question are saved.' });
    } catch (err) {
      notifications.show({ color: 'red', title: 'Could not save', message: getApiErrorMessage(err) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Paper withBorder radius="md" p="md" mt="lg">
      <Group gap="xs" mb="xs">
        <IconFlask size={18} />
        <Title order={4}>What-If on this question</Title>
      </Group>
      {config && !config.feature_enabled && (
        <Alert color="yellow" mb="sm">
          What-If is switched off for students (Settings, plus the ERD_WHATIF_ENABLED deployment setting). You can
          prepare these settings now.
        </Alert>
      )}
      {draft && (
        <Stack gap="sm" mb="lg">
          <Switch checked={draft.enabled} label="Offer What-If on this question"
            onChange={(e) => setDraft({ ...draft, enabled: e.currentTarget.checked })} />
          <Textarea label="Guidance for the scenarios" autosize minRows={2} maxLength={4000}
            description="Akela writes each change for the student's own design. Steer it here, for example: stay within a university registry; no payments."
            value={draft.guidance_text} onChange={(e) => setDraft({ ...draft, guidance_text: e.currentTarget.value })} />
          <Group align="flex-end" gap="lg">
            <NumberInput label="Guided changes per run" min={3} max={5} w={180} value={draft.max_steps}
              onChange={(v) => setDraft({ ...draft, max_steps: Number(v) || 3 })} />
            <div>
              <Text size="sm" fw={500} mb={4}>
                Kinds of change
              </Text>
              <SegmentedControl value={draft.scenario_mix}
                onChange={(v) => setDraft({ ...draft, scenario_mix: v as WhatIfQuestionConfig['scenario_mix'] })}
                data={[
                  { value: 'alternate', label: 'Mixed' },
                  { value: 'change_only', label: 'Changes only' },
                  { value: 'migration_only', label: 'Dirty data after the first' },
                ]} />
            </div>
            <Button loading={saving} onClick={save}>
              Save
            </Button>
          </Group>
        </Stack>
      )}

      <Title order={5} mb="xs">
        Runs ({runs?.length ?? 0})
      </Title>
      {runs && runs.length === 0 && (
        <Text size="sm" c="dimmed">
          No student has started a run on this question yet.
        </Text>
      )}
      {runs && runs.length > 0 && (
        <Accordion variant="separated" multiple>
          {runs.map((run) => (
            <Accordion.Item key={run.id} value={String(run.id)}>
              <Accordion.Control>
                <Group justify="space-between" wrap="nowrap" pr="sm">
                  <Text size="sm" fw={600}>
                    {run.student.name || run.student.email}
                    {run.student.class_group ? ` · ${run.student.class_group}` : ''}
                  </Text>
                  <Group gap={6}>
                    <Badge variant="light">{run.stage}</Badge>
                    {run.outcome && <Badge variant="light" color="green">{run.outcome.replace(/_/g, ' ')}</Badge>}
                    {run.design_review?.status === 'ready' && typeof run.design_review.score?.percent === 'number' && (
                      <Badge variant="light" color="grape">review {run.design_review.score.percent}%</Badge>
                    )}
                    {run.steps.some((s) => s.staff_flag) && <Badge color="red">flagged</Badge>}
                  </Group>
                </Group>
              </Accordion.Control>
              <Accordion.Panel>
                <Stack gap="sm">
                  {run.site && (
                    <Text size="xs" c="dimmed">
                      Site: <b>{run.site.name}</b> · pages {run.site.pages.map((pg) => pg.label).join(', ')}
                    </Text>
                  )}
                  {run.steps.length === 0 && (
                    <Text size="sm" c="dimmed">
                      Still building the SQL.
                    </Text>
                  )}
                  {run.steps.map((s) => (
                    <StepAudit key={s.id} step={s} onChanged={() => queryClient.invalidateQueries({ queryKey: runsKey })} />
                  ))}
                </Stack>
              </Accordion.Panel>
            </Accordion.Item>
          ))}
        </Accordion>
      )}
    </Paper>
  );
}
