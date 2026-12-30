'use client';

/**
 * Change the design until the change fits, then explain it.
 *
 * Both halves of the design are edited here: the diagram in the real draw.io
 * editor (starting from the student's last version) and the SQL. "Test again"
 * replays every record so far, the brief's and every change's, against the
 * revision: fitting the new records by breaking old ones shows up at once.
 * The tested version is drawn next to its tables with what changed glowing
 * (green added, blue changed) and what still breaks in red.
 *
 * Submitting grades the diagram with the full ERD grader against the question's
 * rubric plus this change's checks, and replays the records one last time.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Badge, Button, Group, Loader, Paper, SimpleGrid, Stack, Tabs, Text, Textarea } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconCheck, IconPlayerPlay, IconSend, IconX } from '@tabler/icons-react';
import { DrawioBoard, type DrawioBoardHandle } from '@/components/DrawioBoard';
import { LabEditorPanel } from '@/components/workspace/LabEditorPanel';
import { whatIfService } from '@/services/whatif.service';
import { getApiErrorMessage } from '@/utils/api-error';
import { diffErd, diffSchema } from '@/utils/whatif-diff';
import type { Highlight, StepSubmission, TestResult, WhatIfStep } from '@/types/whatif.types';
import { MoveOnButton } from './MoveOnButton';
import { RecordCard } from './RecordCard';
import { TwinView } from './TwinView';

const DRAFT_SAVE_DELAY_MS = 2500;
const EDITOR_HEIGHT = 520;

function merge(...layers: Record<string, Highlight>[]): Record<string, Highlight> {
  return Object.assign({}, ...layers);
}

export function RevisePanel({
  step,
  onSubmitted,
  onMovedOn,
}: {
  step: WhatIfStep;
  onSubmitted: (result: StepSubmission, resolved: boolean) => void;
  onMovedOn?: () => void;
}) {
  const boardRef = useRef<DrawioBoardHandle>(null);
  const xmlRef = useRef<string>(step.draft.xml ?? '');
  const [sql, setSql] = useState(step.draft.schema_sql ?? '');
  const [tab, setTab] = useState<string | null>(step.submission ? 'result' : 'diagram');
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<TestResult | null>(step.submission?.replay ?? null);
  const [rationale, setRationale] = useState(step.submission?.rationale ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [result, setResult] = useState<StepSubmission | null>(step.submission);
  const pending = useRef<{ xml?: string; schema_sql?: string }>({});
  const timer = useRef<number | null>(null);

  // Autosave the revision to the step, coalesced.
  const queueSave = useCallback(
    (patch: { xml?: string; schema_sql?: string }) => {
      pending.current = { ...pending.current, ...patch };
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        const body = pending.current;
        pending.current = {};
        whatIfService.saveStepDraft(step.id, body).catch(() => undefined);
      }, DRAFT_SAVE_DELAY_MS);
    },
    [step.id],
  );
  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current);
  }, []);

  const currentXml = async (): Promise<string> => {
    try {
      const xml = await boardRef.current?.exportXml();
      if (xml) xmlRef.current = xml;
    } catch {
      // The editor did not answer in time: use the last autosave.
    }
    return xmlRef.current;
  };

  const runTest = async () => {
    setTesting(true);
    try {
      const xml = await currentXml();
      setTest(await whatIfService.testStep(step.id, { xml, schema_sql: sql }));
      setTab('result');
    } catch (err) {
      notifications.show({ color: 'red', title: 'Could not test', message: getApiErrorMessage(err) });
    } finally {
      setTesting(false);
    }
  };

  const submit = async () => {
    setSubmitting(true);
    setProgress('Starting');
    try {
      const xml = await currentXml();
      let latest: StepSubmission | null = null;
      for await (const ev of whatIfService.submitStep(step.id, { xml, schema_sql: sql, rationale })) {
        if (ev.event === 'status') setProgress(ev.data.message);
        if (ev.event === 'error') throw new Error(ev.data.detail);
        if (ev.event === 'result') {
          latest = { ...ev.data, rationale };
          setResult(latest);
          if (ev.data.replay) setTest(ev.data.replay);
        }
        if (ev.event === 'done' && latest) {
          setTab('result');
          onSubmitted(latest, ev.data.resolved);
        }
      }
    } catch (err) {
      notifications.show({ color: 'red', title: 'Could not submit', message: getApiErrorMessage(err) });
    } finally {
      setSubmitting(false);
      setProgress(null);
    }
  };

  const diff = useMemo(() => {
    const erd = diffErd(step.before.erd, test?.erd ?? null);
    const schema = diffSchema(step.before.state, test?.state ?? null);
    return { erd, schema };
  }, [step.before, test]);

  const breakHighlights = useMemo(() => {
    const out: Record<string, Highlight> = {};
    for (const o of test?.outcomes ?? []) {
      if (!o.real || !o.table) continue;
      out[o.table] = 'break';
      for (const c of o.columns) out[`${o.table}.${c}`] = 'break';
    }
    return out;
  }, [test]);

  const resolution = result?.resolution;
  const counts = test?.counts;
  const allRecords = useMemo(() => [...(step.earlier_records ?? []), ...step.records], [step]);
  const summaryOf = (id: string) => allRecords.find((r) => r.id === id)?.summary;

  return (
    <Stack gap="md">
      <Tabs value={tab} onChange={setTab} keepMounted>
        <Tabs.List>
          <Tabs.Tab value="diagram">Your diagram</Tabs.Tab>
          <Tabs.Tab value="sql">Your tables (SQL)</Tabs.Tab>
          <Tabs.Tab value="result" disabled={!test}>
            {test ? (
              <Group gap={6} wrap="nowrap">
                Test result
                <Badge size="xs" color={test.records_fit ? 'green' : 'red'} variant="light">
                  {test.records_fit ? 'all fit' : `${test.counts.real} break`}
                </Badge>
              </Group>
            ) : (
              'Test result'
            )}
          </Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="diagram" pt="sm">
          <Paper withBorder radius="md" style={{ height: EDITOR_HEIGHT, overflow: 'hidden' }}>
            <DrawioBoard
              ref={boardRef}
              initialXml={step.draft.xml ?? undefined}
              hideInternalSubmit
              onAutosave={(xml) => {
                xmlRef.current = xml;
                queueSave({ xml });
              }}
            />
          </Paper>
        </Tabs.Panel>

        <Tabs.Panel value="sql" pt="sm">
          <Paper withBorder radius="md" style={{ height: EDITOR_HEIGHT, overflow: 'hidden' }}>
            <LabEditorPanel
              query={sql}
              onQueryChange={(v) => {
                setSql(v);
                queueSave({ schema_sql: v });
              }}
              onExecute={runTest}
              onClear={() => setSql(step.before.schema_sql ?? '')}
              isExecuting={testing}
              executionTime={null}
              runLabel="Test again"
            />
          </Paper>
          <Text size="xs" c="dimmed" mt={6}>
            Change the CREATE TABLE statements, or add ALTER TABLE ones. Every test rebuilds the tables from this script.
          </Text>
        </Tabs.Panel>

        <Tabs.Panel value="result" pt="sm">
          {test && (
            <Stack gap="md">
              {test.xml_error && (
                <Alert color="yellow">Your diagram could not be read, so the last readable version is shown.</Alert>
              )}
              {!test.schema_ok && (
                <Alert color="red" title="Your script does not build">
                  {test.statements.filter((s) => !s.ok && !s.skipped).map((s) => (
                    <Text key={s.index} size="sm">
                      Statement {s.index + 1}: {s.error}
                    </Text>
                  ))}
                </Alert>
              )}
              <div style={{ minHeight: 340 }}>
                <TwinView
                  erd={test.erd ?? step.before.erd ?? { nodes: [], edges: [], bounds: { x: 0, y: 0, w: 0, h: 0 } }}
                  schema={test.state}
                  consistency={test.consistency}
                  erdHighlights={diff.erd.highlights}
                  schemaHighlights={merge(diff.schema.highlights, breakHighlights)}
                  showRows={4}
                />
              </div>
              {(diff.erd.removed.length > 0 || diff.schema.addedTables.length > 0) && (
                <Text size="xs" c="dimmed">
                  {diff.schema.addedTables.length > 0 && <>New tables: {diff.schema.addedTables.join(', ')}. </>}
                  {diff.erd.removed.length > 0 && <>Removed from the diagram: {diff.erd.removed.map((r) => r.label).join(', ')}.</>}
                </Text>
              )}
              <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="sm">
                {[...test.outcomes]
                  .sort((x, y) => Number(!!y.this_step) - Number(!!x.this_step))
                  .map((o) => {
                    const record = allRecords.find((r) => r.id === o.record_id) ?? {
                      id: o.record_id,
                      summary: summaryOf(o.record_id) ?? o.record_id,
                      facts: [],
                    };
                    return <RecordCard key={o.record_id} record={record} outcome={o} summaryOf={summaryOf} />;
                  })}
              </SimpleGrid>
            </Stack>
          )}
        </Tabs.Panel>
      </Tabs>

      <Paper withBorder radius="md" p="md">
        <Group justify="space-between" align="center" wrap="wrap" gap="sm">
          <Group gap="sm">
            <Button leftSection={<IconPlayerPlay size={16} />} variant="light" loading={testing} onClick={runTest}>
              Test again
            </Button>
            {counts && (
              <Text size="sm" c={test?.records_fit ? 'green.8' : 'red.8'}>
                {counts.stored} of {counts.total - counts.unmapped} records stored
              </Text>
            )}
            {step.test_attempts > 0 && (
              <Text size="xs" c="dimmed">
                {step.test_attempts} {step.test_attempts === 1 ? 'test' : 'tests'} so far
              </Text>
            )}
          </Group>
          {step.can_move_on && onMovedOn && <MoveOnButton stepId={step.id} onMovedOn={onMovedOn} />}
        </Group>
        <Textarea
          mt="md"
          label="What did you change, and why does it handle the new requirement?"
          placeholder="For example: a student can now have several attempts at a course, so…"
          autosize
          minRows={2}
          maxLength={2000}
          value={rationale}
          onChange={(e) => setRationale(e.currentTarget.value)}
        />
        <Group justify="flex-end" mt="sm">
          {submitting && progress && (
            <Group gap={6}>
              <Loader size="xs" />
              <Text size="sm" c="dimmed">
                {progress}…
              </Text>
            </Group>
          )}
          <Button leftSection={<IconSend size={16} />} disabled={!rationale.trim()} loading={submitting} onClick={submit}>
            Submit this revision
          </Button>
        </Group>
      </Paper>

      {resolution && (
        <Alert
          color={resolution.resolved ? 'green' : 'orange'}
          icon={resolution.resolved ? <IconCheck size={16} /> : <IconX size={16} />}
          title={resolution.resolved ? 'Your design handles this change' : 'Not there yet'}
        >
          <Stack gap={4}>
            <Text size="sm">
              {resolution.records_fit ? '✓' : '✗'} Every record so far is stored.
            </Text>
            {resolution.delta_checks.map((c) => (
              <Text key={c.id} size="sm">
                {c.status === 'pass' || c.status === 'not_applicable' ? '✓' : '✗'} {c.brief_reason || c.id}
              </Text>
            ))}
            {typeof result?.score?.percent === 'number' && (
              <Text size="sm" c="dimmed">
                Diagram score against the updated rubric: {result.score.percent}%
              </Text>
            )}
          </Stack>
        </Alert>
      )}
    </Stack>
  );
}
