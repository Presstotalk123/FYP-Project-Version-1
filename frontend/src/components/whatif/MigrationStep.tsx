'use client';

/**
 * A dirty-data step: the database has been in use, and bad rows are already in it.
 *
 *   Find      pick what looks wrong, on the live site or in the tables, and tag
 *             what is wrong with it (one selection, shared with the site)
 *   Clean     DELETE / UPDATE them (dry run on a copy of the live data); the real
 *             facts in the removed rows drop into a "Needs re-entry" tray
 *   Redesign  change the diagram, and migrate the populated tables (ALTER, or
 *             create-copy-drop-rename); real migration errors happen here
 *   Load      the tray goes into the new tables; four checks: cleaned, nothing
 *             real lost, re-entered facts fit, no broken links
 *
 * Each lane opens when the one before it passes. The order is the lesson:
 * cleaning is not the same as throwing information away.
 *
 * Closing the season is decided by running it (the four checks, and the
 * diagram still agreeing with the migrated tables), never by a model grading
 * the diagram. Every action here also changes the live site, so the panel
 * beside this one is told to refresh (onChanged).
 */

import { useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import {
  Alert, Badge, Button, Chip, Group, Paper, RingProgress, SimpleGrid, Stack, Stepper, Tabs, Text, Textarea,
  Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconCheck, IconPlayerPlay, IconSearch, IconSend, IconX } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { DrawioBoard, type DrawioBoardHandle } from '@/components/DrawioBoard';
import { LabEditorPanel } from '@/components/workspace/LabEditorPanel';
import { queryKeys } from '@/services/query-keys';
import { whatIfService } from '@/services/whatif.service';
import { getApiErrorMessage } from '@/utils/api-error';
import { diffSchema } from '@/utils/whatif-diff';
import type { InjectionKind, Resolution, StatementResult, WhatIfStep } from '@/types/whatif.types';
import { KIND_LABEL, LiveTableGrid, rowId, type RowState } from './LiveTableGrid';
import { MoveOnButton } from './MoveOnButton';
import { RecordCard } from './RecordCard';
import { SchemaMap } from './SchemaMap';

const KINDS = Object.keys(KIND_LABEL) as InjectionKind[];
const EDITOR_HEIGHT = 300;

function Failures({ statements }: { statements: StatementResult[] }) {
  const failed = statements.filter((s) => !s.ok && !s.skipped);
  if (!failed.length) return null;
  return (
    <Alert color="red" title="Your script stopped">
      {failed.map((s) => (
        <Text key={s.index} size="sm">
          Statement {s.index + 1}: <code>{s.error}</code>
        </Text>
      ))}
    </Alert>
  );
}

function CheckRing({ ok, label }: { ok: boolean; label: string }) {
  return (
    <Stack gap={4} align="center">
      <RingProgress
        size={72}
        thickness={7}
        roundCaps
        sections={[{ value: 100, color: ok ? 'green' : 'red' }]}
        label={<Group justify="center">{ok ? <IconCheck size={20} color="var(--success)" /> : <IconX size={20} color="var(--error)" />}</Group>}
      />
      <Text size="xs" fw={600}>
        {label}
      </Text>
    </Stack>
  );
}

export function MigrationStep({
  step,
  onResolved,
  onMovedOn,
  onChanged,
  selected,
  setSelected,
  tag,
  setTag,
}: {
  step: WhatIfStep;
  onResolved: () => void;
  onMovedOn?: () => void;
  /** The live data changed (a find, a dry run, a submission): the site should refresh. */
  onChanged?: () => void;
  /** Find's picks, by rowId: owned by the season, so picking on the site picks here too. */
  selected: Map<string, InjectionKind | null>;
  setSelected: Dispatch<SetStateAction<Map<string, InjectionKind | null>>>;
  tag: InjectionKind;
  setTag: (tag: InjectionKind) => void;
}) {
  const queryClient = useQueryClient();
  const key = queryKeys.whatifStep(step.id);
  const boardRef = useRef<DrawioBoardHandle>(null);
  const xmlRef = useRef(step.draft.xml ?? '');
  const [cleanSql, setCleanSql] = useState(step.clean_sql || '-- DELETE or UPDATE the rows that are wrong.\n');
  const [migrateSql, setMigrateSql] = useState(step.migrate_sql || '-- Change the tables so the real facts fit.\n');
  const [busy, setBusy] = useState<string | null>(null);
  const [rationale, setRationale] = useState(step.submission?.rationale ?? '');
  const [resolution, setResolution] = useState<Resolution | null>(step.submission?.resolution ?? null);
  const [tab, setTab] = useState<string | null>('diagram');

  const live = step.live ?? { tables: [] };
  const clean = step.clean_run;
  const migrate = step.migrate_run;
  const found = step.status !== 'predict';
  const cleanOk = !!clean?.cleaned && !!clean.scripts_ok;
  const migrateRan = !!migrate?.scripts_ok && !!migrate.checks;
  const active = !found ? 0 : !cleanOk ? 1 : !migrateRan ? 2 : step.status === 'complete' ? 4 : 3;
  const allRecords = useMemo(() => [...(step.earlier_records ?? []), ...step.records], [step]);
  const summaryOf = (id: string) => allRecords.find((r) => r.id === id)?.summary ?? id;

  const set = (patch: Partial<WhatIfStep>) =>
    queryClient.setQueryData<WhatIfStep>(key, (old) => (old ? { ...old, ...patch } : old));

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try {
      await fn();
      onChanged?.();
    } catch (err) {
      notifications.show({ color: 'red', title: 'Something went wrong', message: getApiErrorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  // ---- Find
  const findStates = useMemo(() => {
    const out: Record<string, RowState> = {};
    if (!found) {
      for (const k of selected.keys()) out[k] = 'selected';
      return out;
    }
    const score = step.find?.score;
    for (const inj of step.find?.injections ?? []) {
      const hit = score?.found.includes(inj.id);
      for (const rk of inj.row_keys) out[rowId(rk.table, rk.key)] = hit ? 'found' : 'missed';
    }
    for (const fp of score?.false_positive ?? []) out[rowId(fp.table, fp.row_key)] = 'false_positive';
    return out;
  }, [found, selected, step.find]);

  const findTags = useMemo(() => {
    const out: Record<string, InjectionKind | null> = {};
    if (!found) {
      for (const [k, v] of selected) out[k] = v;
    } else {
      for (const inj of step.find?.injections ?? []) for (const rk of inj.row_keys) out[rowId(rk.table, rk.key)] = inj.kind;
    }
    return out;
  }, [found, selected, step.find]);

  const toggle = (table: string, k: string) =>
    setSelected((m) => {
      const next = new Map(m);
      const id = rowId(table, k);
      if (next.has(id)) next.delete(id);
      else next.set(id, tag);
      return next;
    });

  const submitFind = () =>
    run('find', async () => {
      const rows = [...selected.entries()].map(([id, t]) => {
        const [table, ...rest] = id.split('|');
        return { table, row_key: rest.join('|'), tag: t };
      });
      set(await whatIfService.findRows(step.id, rows));
    });

  // ---- Clean / Redesign / Load
  const dryClean = () =>
    run('clean', async () => {
      const result = await whatIfService.cleanDryRun(step.id, cleanSql);
      set({ clean_run: result, clean_sql: cleanSql, migrate_run: null });
    });

  const currentXml = async () => {
    try {
      const xml = await boardRef.current?.exportXml();
      if (xml) xmlRef.current = xml;
    } catch {
      // the editor did not answer: use the last autosave
    }
    return xmlRef.current;
  };

  const dryMigrate = () =>
    run('migrate', async () => {
      const xml = await currentXml();
      const result = await whatIfService.migrateDryRun(step.id, { clean_sql: cleanSql, migrate_sql: migrateSql, xml });
      set({ migrate_run: result, migrate_sql: migrateSql });
      setTab('result');
    });

  const submit = () =>
    run('submit', async () => {
      const xml = await currentXml();
      const out = await whatIfService.migrationFix(step.id, {
        clean_sql: cleanSql,
        migrate_sql: migrateSql,
        xml,
        rationale,
      });
      setResolution(out.resolution);
      queryClient.setQueryData(queryKeys.whatifSite(step.id), out.site);
      queryClient.setQueryData(key, out.step);
      if (out.resolution.resolved) onResolved();
    });

  const schemaDiff = useMemo(
    () => diffSchema(step.before.state, migrate?.state ?? null),
    [step.before.state, migrate?.state],
  );
  const score = step.find?.score;
  const checks = migrate?.checks;

  return (
    <Stack gap="md">
      <Stepper active={active} size="sm" allowNextStepsSelect={false}>
        <Stepper.Step label="Find" description="Spot the bad rows" />
        <Stepper.Step label="Clean" description="Remove them safely" />
        <Stepper.Step label="Redesign" description="Diagram and migration" />
        <Stepper.Step label="Load" description="Real facts back in" />
      </Stepper>

      {/* ---- Find */}
      <Paper withBorder radius="md" p="md">
        <Group justify="space-between" align="flex-start" mb="sm" wrap="wrap">
          <div>
            <Title order={5}>Find the rows that are wrong</Title>
            <Text size="sm" c="dimmed">
              {found
                ? 'Green: you found it. Red: you missed it. Grey: it was fine.'
                : 'Pick a kind, then click everything you think is wrong: entries on the live site, or rows here. Click again to unmark.'}
            </Text>
          </div>
          {found && score && (
            <Group gap="xs">
              <Badge size="lg" variant="light" color={score.missed.length ? 'red' : 'green'}>
                {score.found.length}/{score.total} found
              </Badge>
              <Badge size="lg" variant="light" color="violet">
                {score.tags_right} named right
              </Badge>
              {score.false_positive.length > 0 && (
                <Badge size="lg" variant="light" color="gray">
                  {score.false_positive.length} false alarm{score.false_positive.length > 1 ? 's' : ''}
                </Badge>
              )}
            </Group>
          )}
        </Group>
        {!found && (
          <Chip.Group multiple={false} value={tag} onChange={(v) => setTag(v as InjectionKind)}>
            <Group gap="xs" mb="sm">
              {KINDS.map((k) => (
                <Chip key={k} value={k} size="sm" variant="light">
                  {KIND_LABEL[k]}
                </Chip>
              ))}
            </Group>
          </Chip.Group>
        )}
        <LiveTableGrid live={live} rowStates={findStates} tags={findTags} selectable={!found} onToggle={toggle} />
        {!found && (
          <Group justify="flex-end" mt="sm">
            <Text size="sm" c="dimmed">
              {selected.size} marked
            </Text>
            <Button leftSection={<IconSearch size={16} />} loading={busy === 'find'} onClick={submitFind}>
              Check my finds
            </Button>
          </Group>
        )}
      </Paper>

      {/* ---- Clean */}
      {found && (
        <Paper withBorder radius="md" p="md">
          <Title order={5}>Clean them up</Title>
          <Text size="sm" c="dimmed" mb="sm">
            Write DELETE or UPDATE statements. Each dry run starts again from the live data.
          </Text>
          <Paper withBorder radius="md" style={{ height: EDITOR_HEIGHT, overflow: 'hidden' }}>
            <LabEditorPanel query={cleanSql} onQueryChange={setCleanSql} onExecute={dryClean}
              onClear={() => setCleanSql('')} isExecuting={busy === 'clean'} executionTime={null} runLabel="Dry run" />
          </Paper>
          {clean && (
            <Stack gap="sm" mt="md">
              <Failures statements={clean.scripts.clean} />
              <Group gap="xs">
                <Badge size="lg" variant="light" color={clean.cleaned ? 'green' : 'red'}>
                  {clean.cleaned ? 'Every bad row is gone' : `${clean.left.length} bad row${clean.left.length > 1 ? 's' : ''} left`}
                </Badge>
                {Object.entries(clean.real_deleted).map(([t, n]) => (
                  <Badge key={t} size="lg" variant="light" color="orange">
                    {n} good row{n > 1 ? 's' : ''} deleted from {t}
                  </Badge>
                ))}
              </Group>
              {clean.left.length > 0 && (
                <Text size="sm" c="red.8">
                  Still there:{' '}
                  {clean.left.flatMap((l) => l.where.map((w) => `“${w.marker}” in ${w.table}.${w.column}`)).join(', ') ||
                    'a row pointing at something that does not exist'}
                </Text>
              )}
              <LiveTableGrid live={live} after={clean.live} diff={clean.diff} />
              {clean.tray.length > 0 && (
                <Paper radius="md" p="sm" style={{ background: 'var(--surface-brand)' }}>
                  <Text fw={600} size="sm" mb={6}>
                    Needs re-entry: real facts that were inside the rows you removed
                  </Text>
                  <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="sm">
                    {clean.tray.map((r) => (
                      <RecordCard key={r.id} record={r} />
                    ))}
                  </SimpleGrid>
                </Paper>
              )}
            </Stack>
          )}
        </Paper>
      )}

      {/* ---- Redesign */}
      {found && (
        <Paper withBorder radius="md" p="md" style={!cleanOk ? { opacity: 0.55 } : undefined}>
          <Title order={5}>Redesign: diagram and migration</Title>
          <Text size="sm" c="dimmed" mb="sm">
            {cleanOk
              ? 'Change your diagram, then write the migration that changes the tables in place. It runs on the data after your clean-up.'
              : 'Opens once your clean-up removes every bad row.'}
          </Text>
          {cleanOk && (
            <>
              <Tabs value={tab} onChange={setTab} keepMounted>
                <Tabs.List>
                  <Tabs.Tab value="diagram">Your diagram</Tabs.Tab>
                  <Tabs.Tab value="sql">Migration SQL</Tabs.Tab>
                  <Tabs.Tab value="result" disabled={!migrate}>Result</Tabs.Tab>
                </Tabs.List>
                <Tabs.Panel value="diagram" pt="sm">
                  <Paper withBorder radius="md" style={{ height: 480, overflow: 'hidden' }}>
                    <DrawioBoard ref={boardRef} initialXml={step.draft.xml ?? undefined} hideInternalSubmit
                      onAutosave={(xml) => {
                        xmlRef.current = xml;
                      }} />
                  </Paper>
                </Tabs.Panel>
                <Tabs.Panel value="sql" pt="sm">
                  <Paper withBorder radius="md" style={{ height: EDITOR_HEIGHT, overflow: 'hidden' }}>
                    <LabEditorPanel query={migrateSql} onQueryChange={setMigrateSql} onExecute={dryMigrate}
                      onClear={() => setMigrateSql('')} isExecuting={busy === 'migrate'} executionTime={null}
                      runLabel="Dry run migration" />
                  </Paper>
                  <Text size="xs" c="dimmed" mt={6}>
                    SQLite cannot change a column&apos;s key with ALTER. Create the new table, copy the rows across, drop the
                    old one and rename.
                  </Text>
                </Tabs.Panel>
                <Tabs.Panel value="result" pt="sm">
                  {migrate && (
                    <Stack gap="sm">
                      <Failures statements={[...migrate.scripts.clean, ...migrate.scripts.migrate]} />
                      {migrate.state && (
                        <div style={{ minHeight: 280 }}>
                          <SchemaMap title="Your tables after the migration" state={migrate.state} showRows={4}
                            highlights={schemaDiff.highlights} />
                        </div>
                      )}
                    </Stack>
                  )}
                </Tabs.Panel>
              </Tabs>
              <Group mt="sm" justify="space-between">
                <Button leftSection={<IconPlayerPlay size={16} />} variant="light" loading={busy === 'migrate'}
                  onClick={dryMigrate}>
                  Dry run migration
                </Button>
                {step.can_move_on && onMovedOn && <MoveOnButton stepId={step.id} onMovedOn={onMovedOn} />}
              </Group>
            </>
          )}
        </Paper>
      )}

      {/* ---- Load */}
      {migrate && migrate.scripts_ok && checks && (
        <Paper withBorder radius="md" p="md">
          <Title order={5} mb="sm">Load: the real facts, back in</Title>
          <Group gap="xl" mb="md">
            <CheckRing ok={checks.cleaned} label="Bad rows gone" />
            <CheckRing ok={checks.preserved} label="Nothing real lost" />
            <CheckRing ok={checks.reentered} label="Re-entered facts fit" />
            <CheckRing ok={checks.links} label="No broken links" />
          </Group>
          {(migrate.lost ?? []).map((id) => (
            <Alert key={id} color="red" mb="xs" title="Data lost">
              {summaryOf(id)}
            </Alert>
          ))}
          {(migrate.unstorable ?? []).length > 0 && (
            <Text size="sm" c="orange.8" mb="xs">
              Your new tables still have nowhere for:{' '}
              {(migrate.unstorable ?? []).map((u) => `${u.facts.join(', ')} (${summaryOf(u.record_id)})`).join('; ')}
            </Text>
          )}
          {(migrate.reentry ?? []).length > 0 && (
            <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="sm" mb="md">
              {(migrate.reentry ?? []).map((o) => {
                const record = step.records.find((r) => r.id === o.record_id) ?? { id: o.record_id, summary: summaryOf(o.record_id), facts: [] };
                return <RecordCard key={o.record_id} record={record} outcome={o} summaryOf={summaryOf} />;
              })}
            </SimpleGrid>
          )}
          {(migrate.unjudged ?? 0) > 0 && (
            <Text size="xs" c="dimmed" mb="xs">
              {migrate.unjudged} record{(migrate.unjudged ?? 0) > 1 ? 's' : ''} could not be checked automatically and
              {(migrate.unjudged ?? 0) > 1 ? ' do' : ' does'} not count against you.
            </Text>
          )}
          <Textarea
            label="What was wrong with the data, and how does your new design stop it happening again?"
            autosize
            minRows={2}
            maxLength={2000}
            value={rationale}
            onChange={(e) => setRationale(e.currentTarget.value)}
          />
          <Group justify="flex-end" mt="sm">
            <Button leftSection={<IconSend size={16} />} disabled={!rationale.trim() || !migrate.passed}
              loading={busy === 'submit'} onClick={submit}>
              Close the season
            </Button>
          </Group>
          {!migrate.passed && (
            <Text size="xs" c="dimmed" ta="right" mt={4}>
              Opens when all four checks pass.
            </Text>
          )}
        </Paper>
      )}

      {resolution && (
        <Alert color={resolution.resolved ? 'green' : 'orange'}
          icon={resolution.resolved ? <IconCheck size={16} /> : <IconX size={16} />}
          title={resolution.resolved ? 'Cleaned, redesigned and loaded' : 'Not there yet'}>
          <Text size="sm">{resolution.migration_ok ? '✓' : '✗'} All four checks pass.</Text>
          <Text size="sm">
            {resolution.agrees ? '✓' : '✗'} Your diagram still matches your tables.
          </Text>
          {resolution.blocking.map((h) => (
            <Text key={`${h.kind}:${h.message}`} size="sm" c="dimmed" pl="md">
              {h.message}
            </Text>
          ))}
        </Alert>
      )}
    </Stack>
  );
}
