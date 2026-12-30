'use client';

/**
 * The centre of a season: the student's diagram and tables, always open.
 *
 * Both editors stay mounted (switching views never reloads draw.io or loses
 * the SQL). "Replay the season" rebuilds the tables from this script and plays
 * every headline so far into them; the live panel heals what now fits.
 * "Close the season" does the same and closes it when it holds: every record is
 * stored and the diagram still agrees with the tables (decided by running
 * them, never by a model reading the diagram).
 *
 * An incident picked in the live panel marks its table here: in the SQL editor
 * (its CREATE TABLE), and on the map, which draws the diagram beside the tables.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActionIcon, Button, TextInput, Tooltip } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconAlertTriangle, IconCheck, IconFlagCheck, IconPlayerPlay, IconX } from '@tabler/icons-react';
import { DrawioBoard, type DrawioBoardHandle } from '@/components/DrawioBoard';
import { LabEditorPanel } from '@/components/workspace/LabEditorPanel';
import { whatIfService } from '@/services/whatif.service';
import { getApiErrorMessage } from '@/utils/api-error';
import { diffErd, diffSchema } from '@/utils/whatif-diff';
import type { FixResponse, Highlight, TestResult, WhatIfStep } from '@/types/whatif.types';
import { MoveOnButton } from './MoveOnButton';
import { TwinView } from './TwinView';
import s from './season.module.css';

const DRAFT_SAVE_DELAY_MS = 2500;
type View = 'erd' | 'sql' | 'split' | 'map';

export interface WorkspaceMark {
  table: string | null;
  erdIds: string[];
  label: string;
}

const EMPTY_ERD = { nodes: [], edges: [], bounds: { x: 0, y: 0, w: 0, h: 0 } };


export function SeasonWorkspace({
  step,
  mark,
  onClearMark,
  canReplay,
  onReplayed,
  onFixed,
  onMovedOn,
}: {
  step: WhatIfStep;
  mark: WorkspaceMark | null;
  onClearMark: () => void;
  /** Every headline has been called: until then the season has not been played. */
  canReplay: boolean;
  onReplayed: (result: TestResult) => void;
  onFixed: (result: FixResponse) => void;
  onMovedOn: () => void;
}) {
  const boardRef = useRef<DrawioBoardHandle>(null);
  const xmlRef = useRef<string>(step.draft.xml ?? '');
  const [view, setView] = useState<View>('erd');
  const [sql, setSql] = useState(step.draft.schema_sql ?? '');
  const [rationale, setRationale] = useState(step.submission?.rationale ?? '');
  const [testing, setTesting] = useState(false);
  const [closing, setClosing] = useState(false);
  const [test, setTest] = useState<TestResult | null>(step.submission?.replay ?? null);
  const pending = useRef<{ xml?: string; schema_sql?: string }>({});
  const timer = useRef<number | null>(null);
  const closed = step.status === 'complete' || step.status === 'unresolved';
  const final = step.kind === 'stress_test';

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
  // Side by side only where both fit comfortably. Read after mount: the server
  // render cannot know the width.
  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      if (window.innerWidth >= 1366) setView((v) => (v === 'erd' ? 'split' : v));
    });
    return () => window.cancelAnimationFrame(id);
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

  const replay = async () => {
    setTesting(true);
    try {
      const result = await whatIfService.testStep(step.id, { xml: await currentXml(), schema_sql: sql });
      setTest(result);
      onReplayed(result);
      if (!result.schema_ok) setView((v) => (v === 'erd' ? 'sql' : v));
    } catch (err) {
      notifications.show({ color: 'red', title: 'Could not replay the season', message: getApiErrorMessage(err) });
    } finally {
      setTesting(false);
    }
  };

  const close = async () => {
    setClosing(true);
    try {
      const result = await whatIfService.fix(step.id, { xml: await currentXml(), schema_sql: sql, rationale });
      setTest({ ...result.replay, resolution: result.resolution });
      onFixed(result);
      if (!result.resolution.resolved) {
        notifications.show({ color: 'orange', title: 'Not closed yet', message: 'The season still breaks: see the incidents.' });
      }
    } catch (err) {
      notifications.show({ color: 'red', title: 'Could not close the season', message: getApiErrorMessage(err) });
    } finally {
      setClosing(false);
    }
  };

  const highlights = useMemo(() => {
    const erd: Record<string, Highlight> = { ...diffErd(step.before.erd, test?.erd ?? null).highlights };
    const schema: Record<string, Highlight> = { ...diffSchema(step.before.state, test?.state ?? null).highlights };
    for (const h of test?.resolution?.blocking ?? []) {
      for (const id of h.erd_ids) erd[id] = 'mismatch';
      if (h.table) schema[h.column ? `${h.table}.${h.column}` : h.table] = 'mismatch';
    }
    for (const id of mark?.erdIds ?? []) erd[id] = 'break';
    if (mark?.table) schema[mark.table] = 'break';
    return { erd, schema };
  }, [step.before, test, mark]);

  const res = test?.resolution;
  const counts = test?.counts;
  const blocking = res?.blocking ?? [];
  const showSql = view === 'sql' || view === 'split';
  const showErd = view === 'erd' || view === 'split';

  return (
    <>
      <div className={`${s.panel} ${s.workspace}`}>
        <div className={s.tabs} role="tablist" aria-label="Your design">
          {(
            [
              ['erd', 'Diagram'],
              ['sql', 'Tables (SQL)'],
              ['split', 'Side by side'],
              ['map', 'Map'],
            ] as [View, string][]
          ).map(([v, label]) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} className={s.tab}
              data-active={view === v} onClick={() => setView(v)}>
              {label}
            </button>
          ))}
          <span className={s.tabHint}>
            {final
              ? 'Your design as it stands. The final season is on your own.'
              : 'Change both: the diagram and the tables have to agree.'}
          </span>
        </div>
        <div className={s.panes} data-view={view}>
          {mark && (
            <div className={s.markBanner} role="status">
              <IconAlertTriangle size={14} aria-hidden />
              <span>
                {mark.label}
                {mark.table ? ` · table ${mark.table}` : ''}
              </span>
              {mark.table && !showSql && (
                <Button size="compact-xs" variant="subtle" color="yellow" onClick={() => setView('sql')}>
                  Show in SQL
                </Button>
              )}
              {view !== 'map' && (
                <Button size="compact-xs" variant="subtle" color="yellow" onClick={() => setView('map')}>
                  Show on the map
                </Button>
              )}
              <ActionIcon size="sm" variant="subtle" color="gray" aria-label="Clear the mark" onClick={onClearMark}>
                <IconX size={14} />
              </ActionIcon>
            </div>
          )}
          <div className={s.pane} hidden={!showErd}>
            <DrawioBoard
              ref={boardRef}
              initialXml={step.draft.xml ?? undefined}
              hideInternalSubmit
              onAutosave={(xml) => {
                xmlRef.current = xml;
                queueSave({ xml });
              }}
            />
          </div>
          <div className={s.pane} hidden={!showSql}>
            <LabEditorPanel
              query={sql}
              onQueryChange={(v) => {
                setSql(v);
                queueSave({ schema_sql: v });
              }}
              onExecute={replay}
              onClear={() => setSql(step.before.schema_sql ?? '')}
              isExecuting={testing}
              executionTime={null}
              runLabel="Replay"
              markTable={showSql ? mark?.table ?? null : null}
            />
          </div>
          {view === 'map' && (
            <div className={s.mapPane}>
              <TwinView
                erd={test?.erd ?? step.before.erd ?? EMPTY_ERD}
                schema={test?.state ?? step.before.state}
                consistency={test?.consistency ?? null}
                erdHighlights={highlights.erd}
                schemaHighlights={highlights.schema}
                showRows={3}
                focus={mark ? { erd: mark.erdIds[0] ?? null, table: mark.table } : null}
              />
            </div>
          )}
        </div>
      </div>

      <div className={`${s.panel} ${s.actionBar}`}>
        {closed ? (
          <>
            <span className={s.gatePill} data-ok={step.status === 'complete'}>
              {step.status === 'complete' ? <IconCheck size={13} /> : <IconAlertTriangle size={13} />}
              {step.status === 'complete' ? 'Season closed' : 'Moved on, unresolved'}
            </span>
            {step.submission?.rationale && (
              <span className={s.seasonChange} style={{ flex: 1 }}>&ldquo;{step.submission.rationale}&rdquo;</span>
            )}
          </>
        ) : final ? (
          <span className={s.seasonChange} style={{ flex: 1 }}>
            Call every headline in the live panel. Nothing to fix in the final season: it scores your calls.
          </span>
        ) : (
          <>
            <Tooltip label={canReplay ? 'Rebuild the tables and play every headline so far into them' : 'Call every headline first'} withArrow>
              <Button leftSection={<IconPlayerPlay size={16} />} variant="light" loading={testing}
                disabled={!canReplay || closing} onClick={replay}>
                Replay the season
              </Button>
            </Tooltip>
            {res && counts && (
              <div className={s.gate}>
                <span className={s.gatePill} data-ok={res.records_fit}>
                  {res.records_fit ? <IconCheck size={13} /> : <IconX size={13} />}
                  {counts.stored} of {counts.total - counts.unmapped} stored
                </span>
                <Tooltip
                  multiline
                  w={320}
                  withArrow
                  disabled={blocking.length === 0}
                  label={blocking.map((h) => h.message).join('\n')}
                  style={{ whiteSpace: 'pre-line' }}
                >
                  <span className={s.gatePill} data-ok={res.agrees}>
                    {res.agrees ? <IconCheck size={13} /> : <IconX size={13} />}
                    {res.agrees ? 'Diagram matches tables' : `${blocking.length} mismatch${blocking.length === 1 ? '' : 'es'}`}
                  </span>
                </Tooltip>
              </div>
            )}
            <TextInput
              className={s.rationale}
              size="sm"
              placeholder="What did you change, and why does it handle the season?"
              aria-label="What you changed and why"
              maxLength={2000}
              value={rationale}
              onChange={(e) => setRationale(e.currentTarget.value)}
            />
            <Tooltip
              label={!canReplay ? 'Call every headline first' : !rationale.trim() ? 'Say what you changed first' : 'Replay and close the season if it holds'}
              withArrow
            >
              <Button leftSection={<IconFlagCheck size={16} />} loading={closing}
                disabled={!canReplay || !rationale.trim() || testing} onClick={close}>
                Close the season
              </Button>
            </Tooltip>
            {step.can_move_on && <MoveOnButton stepId={step.id} onMovedOn={onMovedOn} />}
          </>
        )}
      </div>
    </>
  );
}
