'use client';

/**
 * Stage 1 of a run: implement the ERD in SQL.
 *
 * The student writes CREATE TABLE statements and builds them; the tables appear
 * in the twin view next to their own diagram, linked to the elements they
 * implement, with mismatches marked. Then the brief's own data is loaded into
 * them. Only when every record the original brief allows is stored does the
 * What-If stage open: a change can only be tested against a design that holds
 * the data it started with.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Badge, Button, Group, Paper, RingProgress, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconAlertTriangle, IconCheck, IconDatabaseImport } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { LabEditorPanel } from '@/components/workspace/LabEditorPanel';
import { queryKeys } from '@/services/query-keys';
import { whatIfService } from '@/services/whatif.service';
import { getApiErrorMessage } from '@/utils/api-error';
import type { Highlight, RecordOutcome, StatementResult, WhatIfSequence } from '@/types/whatif.types';
import { RecordCard } from './RecordCard';
import { TwinView } from './TwinView';

const STARTER_SQL = `-- Implement your ER diagram as tables.
-- One CREATE TABLE per entity, and whatever your relationships need.

`;

const DRAFT_SAVE_DELAY_MS = 1500;

function StatementList({ statements }: { statements: StatementResult[] }) {
  const failed = statements.filter((s) => !s.ok && !s.skipped);
  const rewritten = statements.filter((s) => s.ok && s.ran_as);
  if (!statements.length) return null;
  return (
    <Stack gap={6}>
      <Group gap="xs">
        <Badge color={failed.length ? 'red' : 'green'} variant="light">
          {statements.length - failed.length} of {statements.length} statements ran
        </Badge>
        {rewritten.length > 0 && (
          <Badge color="blue" variant="light">
            {rewritten.length} rewritten for SQLite
          </Badge>
        )}
      </Group>
      {failed.map((s) => (
        <Paper key={s.index} withBorder p="xs" radius="sm" style={{ borderLeft: '3px solid var(--error)' }}>
          <Text size="xs" c="dimmed">
            Statement {s.index + 1}
          </Text>
          <Text size="xs" style={{ fontFamily: 'var(--font-geist-mono)', whiteSpace: 'pre-wrap' }} lineClamp={3}>
            {s.sql}
          </Text>
          <Text size="xs" c="red.8" mt={2}>
            {s.error}
          </Text>
        </Paper>
      ))}
    </Stack>
  );
}

export function ImplementStage({
  sequence,
  onStart,
  starting = false,
}: {
  sequence: WhatIfSequence;
  onStart?: () => void;
  starting?: boolean;
}) {
  const queryClient = useQueryClient();
  const [sql, setSql] = useState(sequence.schema_draft_sql || sequence.schema_sql || STARTER_SQL);
  const [building, setBuilding] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [focusRecord, setFocusRecord] = useState<RecordOutcome | null>(null);
  const savedRef = useRef(sql);

  const build = sequence.build;
  const baseline = sequence.baseline;
  const state = baseline?.state ?? build?.state ?? { tables: [] };
  const consistency = baseline?.consistency ?? build?.consistency ?? null;
  const builtCurrent = !!build && sequence.schema_sql === sql;

  // Keep the editor's text on the server while the student types.
  useEffect(() => {
    if (sql === savedRef.current) return;
    const t = window.setTimeout(() => {
      whatIfService
        .saveSchemaDraft(sequence.id, sql)
        .then(() => {
          savedRef.current = sql;
        })
        .catch(() => undefined);
    }, DRAFT_SAVE_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [sql, sequence.id]);

  const update = (patch: Partial<WhatIfSequence>) =>
    queryClient.setQueryData<WhatIfSequence>(queryKeys.whatifSequence(sequence.id), (old) =>
      old ? { ...old, ...patch } : old,
    );

  const runBuild = async () => {
    setBuilding(true);
    setFocusRecord(null);
    try {
      const result = await whatIfService.build(sequence.id, sql);
      savedRef.current = sql;
      update({
        build: result,
        schema_sql: sql,
        schema_draft_sql: sql,
        baseline: sequence.schema_sql === sql ? sequence.baseline : null,
      });
    } catch (err) {
      notifications.show({ color: 'red', title: 'Could not build', message: getApiErrorMessage(err) });
    } finally {
      setBuilding(false);
    }
  };

  const runBaseline = async () => {
    setLoadingData(true);
    setFocusRecord(null);
    try {
      update({ baseline: await whatIfService.loadBaseline(sequence.id) });
    } catch (err) {
      notifications.show({ color: 'red', title: 'Could not load the data', message: getApiErrorMessage(err) });
    } finally {
      setLoadingData(false);
    }
  };

  // Where each record landed, or where it broke: the twin view highlights it.
  const schemaHighlights = useMemo(() => {
    const out: Record<string, Highlight> = {};
    for (const o of baseline?.outcomes ?? []) {
      if (!o.real || !o.table) continue;
      out[o.table] = 'break';
      for (const c of o.columns) out[`${o.table}.${c}`] = 'break';
    }
    return out;
  }, [baseline]);

  const outcomeOf = useMemo(() => new Map((baseline?.outcomes ?? []).map((o) => [o.record_id, o])), [baseline]);
  const summaryOf = (id: string) => baseline?.records.find((r) => r.id === id)?.summary;
  const counts = baseline?.counts;
  const percent = counts && counts.total ? Math.round((counts.stored / (counts.total - counts.unmapped || 1)) * 100) : 0;

  return (
    <Stack gap="md">
      {/* The two maps need width more than height: full width on top, so the
          student's own diagram and their tables read side by side. */}
      <div style={{ minWidth: 0, minHeight: 360 }}>
        {sequence.erd ? (
          <TwinView
            erd={sequence.erd}
            schema={state}
            consistency={consistency}
            schemaHighlights={schemaHighlights}
            showRows={baseline ? 3 : 0}
            focus={focusRecord?.table ? { table: focusRecord.table } : null}
          />
        ) : (
          <Alert color="yellow" icon={<IconAlertTriangle size={16} />}>
            Your diagram could not be drawn here, but you can still build your tables.
          </Alert>
        )}
      </div>

      <Stack gap="sm" style={{ minWidth: 0 }}>
        <Paper withBorder radius="md" style={{ height: 340, overflow: 'hidden' }}>
          <LabEditorPanel
            query={sql}
            onQueryChange={setSql}
            onExecute={runBuild}
            onClear={() => setSql(STARTER_SQL)}
            isExecuting={building}
            executionTime={null}
            runLabel="Build"
          />
        </Paper>
        <Text size="xs" c="dimmed">
          Each build runs your script in a fresh SQLite database. Foreign keys are enforced. MySQL syntax that SQLite
          lacks (AUTO_INCREMENT, ENUM) is rewritten for you.
        </Text>
        {build && <StatementList statements={build.statements} />}
      </Stack>

      <Paper withBorder radius="md" p="md">
        <Group justify="space-between" align="flex-start" wrap="nowrap" gap="md">
          <Group align="center" gap="md" wrap="nowrap">
            <RingProgress
              size={84}
              thickness={8}
              roundCaps
              sections={[{ value: percent, color: baseline?.passed ? 'green' : counts?.real ? 'red' : 'violet' }]}
              label={
                <Text ta="center" size="sm" fw={700}>
                  {counts ? `${counts.stored}/${counts.total - counts.unmapped}` : '–'}
                </Text>
              }
            />
            <div>
              <Title order={5}>Does it hold the brief&apos;s data?</Title>
              <Text size="sm" c="dimmed">
                Akela writes records that the original brief allows and stores them in your tables. All of them must
                fit before any requirement changes.
              </Text>
            </div>
          </Group>
          <Button
            variant={baseline?.passed ? 'default' : 'filled'}
            leftSection={<IconDatabaseImport size={16} />}
            loading={loadingData}
            disabled={!builtCurrent || !build?.schema_ok}
            onClick={runBaseline}
            style={{ flexShrink: 0 }}
          >
            {baseline ? 'Load again' : "Load the brief's data"}
          </Button>
        </Group>

        {!builtCurrent && (
          <Text size="xs" c="dimmed" mt="sm">
            {build ? 'Your script changed since the last build. Build it again first.' : 'Build your tables first.'}
          </Text>
        )}

        {baseline && baseline.records.length > 0 && (
          <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="sm" mt="md">
            {baseline.records.map((r) => (
              <RecordCard
                key={r.id}
                record={r}
                outcome={outcomeOf.get(r.id)}
                summaryOf={summaryOf}
                active={focusRecord?.record_id === r.id}
                onFocus={(o) => setFocusRecord((cur) => (cur?.record_id === o.record_id ? null : o))}
              />
            ))}
          </SimpleGrid>
        )}

        {baseline?.passed && (
          <Alert color="green" icon={<IconCheck size={16} />} mt="md" title="Your tables hold the brief's data">
            <Group justify="space-between" align="center" gap="sm">
              <Text size="sm">Next, the requirements start to change. Akela writes the first change for your design.</Text>
              {onStart && (
                <Button color="green" loading={starting} onClick={onStart}>
                  Start What-If
                </Button>
              )}
            </Group>
          </Alert>
        )}
        {baseline && !baseline.passed && counts && counts.real > 0 && (
          <Alert color="red" icon={<IconAlertTriangle size={16} />} mt="md" title="Your schema rejects data the brief allows">
            Look at the records marked in red, change your tables, build, and load the data again.
          </Alert>
        )}
      </Paper>
    </Stack>
  );
}
