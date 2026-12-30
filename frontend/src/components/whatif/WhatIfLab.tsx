'use client';

/**
 * What-If as SQL Labs: the student's own live database, an SQL editor, and the
 * diagram one button away. Events arrive as small cards in the right pane (the
 * brief's data, a new requirement, corrupt data) and write their rows straight
 * into the database; the student changes their diagram and tables with plain
 * SQL, then checks the card.
 *
 *   header   back · Diagram · Reset Database · Save and Exit
 *   left     the brief
 *   centre   LabEditorPanel (the same editor as SQL Labs)
 *   right    Results · Visualise · History · Database · Events · Ask Baloo
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Modal } from '@mantine/core';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { TUTOR_NAME } from '@/components/ChatPanel';
import { DescriptionMarkdown } from '@/components/common/DescriptionMarkdown';
import { DrawioBoard, type DrawioBoardHandle } from '@/components/DrawioBoard';
import { DatabaseStateView } from '@/components/workspace/DatabaseStateView';
import { LabEditorPanel } from '@/components/workspace/LabEditorPanel';
import { QueryGraph } from '@/components/workspace/QueryGraph';
import { queryKeys } from '@/services/query-keys';
import { whatIfService } from '@/services/whatif.service';
import { getApiErrorMessage } from '@/utils/api-error';
import type { DatabaseState } from '@/types/lab.types';
import type { ClueResponse, LabCard, LabHistoryEntry, LabRunResult, WhatIfLab as LabData } from '@/types/whatif.types';
import { BalooChat } from './BalooChat';
import { DesignReport } from './DesignReport';
import { EventCard } from './EventCard';

const DIAGRAM_SAVE_DELAY_MS = 2000;
const STARTER_SQL = '-- Your database is live: every statement you run changes it, as in SQL Labs.\n'
  + '-- Start by creating the tables for your diagram.\n';
type Tab = 'results' | 'visualise' | 'history' | 'database' | 'events' | 'baloo';

const sqlKey = (id: number) => `whatif-lab-sql-${id}`;

function Results({ run }: { run: LabRunResult | null }) {
  if (!run) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--text-muted)',
        fontSize: 13 }}>
        Run a query to see results
      </div>
    );
  }
  const failed = run.statements.filter((s) => !s.ok && !s.skipped);
  const ran = run.statements.filter((s) => s.ok).length;
  return (
    <div style={{ padding: 12, display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
        <span style={{ fontSize: 13, fontWeight: 700 }}>Results</span>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <span className={`badge ${failed.length ? 'badge-danger' : 'badge-success'}`}>
            {failed.length ? `${failed.length} failed` : 'Success'}
          </span>
          <span className="badge neutral">{ran} of {run.statements.length} ran</span>
          {run.result && <span className="badge badge-info">{run.result.row_count} rows</span>}
        </div>
      </div>
      {failed.map((s) => (
        <div key={s.index} className="da-alert alert-error" role="alert">
          <strong>Statement {s.index + 1}</strong>
          <span>{s.error}</span>
        </div>
      ))}
      {run.statements.some((s) => s.ran_as) && (
        <p style={{ margin: 0, fontSize: 12, color: 'var(--text-muted)' }}>
          Some MySQL was rewritten for SQLite before it ran.
        </p>
      )}
      {run.result && run.result.rows.length > 0 && (
        <div className="table-wrap">
          <table className="da-table da-table--data">
            <thead>
              <tr>
                {run.result.columns.map((c, i) => <th key={i}>{c}</th>)}
              </tr>
            </thead>
            <tbody>
              {run.result.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((v, i) => (
                    <td key={i}>{v === null ? 'NULL' : typeof v === 'object' ? JSON.stringify(v) : String(v)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {run.result && run.result.rows.length === 0 && (
        <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 13 }}>Query ran. No rows returned.</p>
      )}
      {!run.result && !failed.length && (
        <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 13 }}>
          Done. Your database has changed: see the Database tab.
        </p>
      )}
    </div>
  );
}

function Baloo({ card }: { card: LabCard | null }) {
  if (!card?.step_id) {
    return (
      <p style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: 13, padding: '24px 12px', margin: 0 }}>
        {TUTOR_NAME} joins with the first event.
      </p>
    );
  }
  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', gap: 8, padding: 12, boxSizing: 'border-box' }}>
      <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-muted)' }}>
        About <strong>{card.title || 'this event'}</strong>. {TUTOR_NAME} asks questions and gives hints; it will not
        write your design for you.
      </p>
      <div style={{ flex: 1, minHeight: 0 }}>
        <BalooChat key={card.step_id} stepId={card.step_id} />
      </div>
    </div>
  );
}

function History({ entries, busy, onLoad, onRun }: {
  entries: LabHistoryEntry[];
  busy: boolean;
  onLoad: (sql: string) => void;
  onRun: (sql: string) => void;
}) {
  if (!entries.length) {
    return (
      <p style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: 13, padding: '24px 12px', margin: 0 }}>
        No query history yet. Run SQL to see it here.
      </p>
    );
  }
  return (
    <div style={{ padding: 12, display: 'grid', gap: 8 }}>
      {[...entries].reverse().map((e, i) => (
        <div key={`${e.at}-${i}`} className="card" style={{ padding: '10px 12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6,
            marginBottom: 6 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <span className={`badge ${e.ok ? 'badge-success' : 'badge-danger'}`}>{e.ok ? 'Success' : 'Failed'}</span>
              {e.statements > 1 && <span className="badge neutral">{e.statements} statements</span>}
              {e.rows !== null && <span className="badge badge-info">{e.rows} rows</span>}
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="btn btn-secondary" style={{ minHeight: 26, padding: '0 8px', fontSize: 12 }}
                onClick={() => onLoad(e.sql)} title="Put this SQL in the editor">
                Load
              </button>
              <button type="button" className="btn btn-secondary" style={{ minHeight: 26, padding: '0 8px', fontSize: 12 }}
                onClick={() => onRun(e.sql)} disabled={busy} title="Run this SQL again on your database as it is now">
                Run again
              </button>
            </div>
          </div>
          <p style={{ margin: '0 0 4px', fontSize: 11, color: 'var(--text-muted)' }}>{new Date(e.at).toLocaleString()}</p>
          <pre style={{ margin: 0, fontSize: 12, lineHeight: 1.5, background: 'var(--surface-muted)', color: 'var(--text)',
            padding: '6px 8px', borderRadius: 'var(--radius)', whiteSpace: 'pre-wrap', wordBreak: 'break-word',
            fontFamily: 'var(--font-geist-mono)' }}>
            {e.sql.length > 150 ? `${e.sql.substring(0, 150)}...` : e.sql}
          </pre>
          {e.error && <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--danger)' }}>{e.error}</p>}
        </div>
      ))}
    </div>
  );
}

export function WhatIfLab({ sequenceId }: { sequenceId: number }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const key = queryKeys.whatifLab(sequenceId);
  const { data: lab, error, isLoading } = useQuery({ queryKey: key, queryFn: () => whatIfService.getLab(sequenceId) });
  const [query, setQuery] = useState(STARTER_SQL);
  const [run, setRun] = useState<LabRunResult | null>(null);
  const [tab, setTab] = useState<Tab>('events');
  const [executing, setExecuting] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [diagramOpen, setDiagramOpen] = useState(false);
  // The editor is created the first time the diagram opens, not hidden at page
  // load: draw.io lays the diagram out for the size it starts at, and a hidden
  // frame has none, so the diagram opened off-centre.
  const [diagramMounted, setDiagramMounted] = useState(false);
  const [diagramChat, setDiagramChat] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [clues, setClues] = useState<Record<string, ClueResponse>>({});
  const boardRef = useRef<DrawioBoardHandle>(null);
  const xmlRef = useRef<string | null>(null);
  const saveTimer = useRef<number | null>(null);

  // The editor's text, per run and per browser (the database itself is on the server).
  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      try {
        const saved = window.localStorage.getItem(sqlKey(sequenceId));
        if (saved) setQuery(saved);
      } catch {
        // storage blocked: start from the starter text
      }
    });
    return () => window.cancelAnimationFrame(id);
  }, [sequenceId]);
  const changeQuery = (v: string) => {
    setQuery(v);
    try {
      window.localStorage.setItem(sqlKey(sequenceId), v);
    } catch {
      // storage blocked: the text lasts for this visit only
    }
  };
  useEffect(() => () => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
  }, []);

  const put = (next: LabData) => queryClient.setQueryData(key, next);
  const patch = (fields: Partial<LabData>) =>
    queryClient.setQueryData<LabData>(key, (old) => (old ? { ...old, ...fields } : old));

  const currentXml = useCallback(async (): Promise<string> => {
    try {
      const xml = await boardRef.current?.exportXml();
      if (xml) xmlRef.current = xml;
    } catch {
      // the editor did not answer: use the last autosave
    }
    return xmlRef.current ?? lab?.xml ?? '';
  }, [lab?.xml]);

  const execute = async (sql: string = query) => {
    setExecuting(true);
    try {
      const out = await whatIfService.labRun(sequenceId, sql);
      setRun(out);
      patch({ state: out.state, can_reset: out.can_reset, history: out.history });
      setTab('results');
    } catch (err) {
      notifications.show({ color: 'red', title: 'Could not run it', message: getApiErrorMessage(err) });
    } finally {
      setExecuting(false);
    }
  };

  const reset = () =>
    modals.openConfirmModal({
      title: 'Reset your database?',
      children: (
        <span style={{ fontSize: 14 }}>
          Your database goes back to how it was when the current card arrived. Your SQL in the editor stays.
        </span>
      ),
      labels: { confirm: 'Reset', cancel: 'Cancel' },
      confirmProps: { color: 'red' },
      onConfirm: async () => {
        setResetting(true);
        try {
          const out = await whatIfService.labReset(sequenceId);
          patch({ state: out.state, can_reset: out.can_reset });
          setRun(null);
        } catch (err) {
          notifications.show({ color: 'red', title: 'Could not reset', message: getApiErrorMessage(err) });
        } finally {
          setResetting(false);
        }
      },
    });

  const act = async (label: string, fn: () => Promise<LabData>, done?: (next: LabData) => void) => {
    setBusy(label);
    try {
      const next = await fn();
      put(next);
      done?.(next);
    } catch (err) {
      notifications.show({ color: 'red', title: 'Something went wrong', message: getApiErrorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const check = (card: LabCard) =>
    act(card.id, async () => whatIfService.labCheck(card.step_id as number, await currentXml()), (next) => {
      const after = next.cards.find((c) => c.id === card.id);
      notifications.show(after?.status === 'complete'
        ? { color: 'green', title: 'Card done', message: 'Your design handles it.' }
        : { color: 'orange', title: 'Not yet', message: 'See the card for what still does not fit.' });
    });

  const clue = async (card: LabCard, recordId: string) => {
    try {
      const out = await whatIfService.clue(card.step_id as number, recordId);
      setClues((c) => ({ ...c, [recordId]: out }));
    } catch (err) {
      notifications.show({ color: 'red', title: 'No clue just now', message: getApiErrorMessage(err) });
    }
  };

  if (isLoading) {
    return (
      <div className="loading-center" style={{ minHeight: '50vh' }}>
        <div className="spinner" />
        <span>Loading…</span>
      </div>
    );
  }
  if (error || !lab) {
    return (
      <div style={{ padding: 24, maxWidth: 600 }}>
        <div className="da-alert alert-error" role="alert">
          <strong>Could not open this run</strong>
          <span>{getApiErrorMessage(error, 'Not found')}</span>
        </div>
      </div>
    );
  }

  const done = lab.stage === 'completed';
  const openCards = lab.cards.filter((c) => c.status !== 'complete' && c.status !== 'unresolved');
  const current = openCards[openCards.length - 1] ?? null;
  const guided = lab.cards.filter((c) => c.kind !== 'brief');
  // Baloo talks about the open event, or the latest one once all are closed.
  const tutorCard = (current?.step_id ? current : null) ?? [...guided].reverse().find((c) => c.step_id) ?? null;
  const back = `/er-diagram/${lab.question.id}`;
  const history = lab.history ?? [];
  // The tables' CREATE statements feed the query diagram's join and column detection.
  const schemaSql = lab.state.tables.map((t) => t.create_sql).filter(Boolean).join(';\n') || null;
  const tabs: { id: Tab; label: string }[] = [
    { id: 'results', label: 'Results' },
    { id: 'visualise', label: 'Visualise' },
    { id: 'history', label: `History${history.length ? ` (${history.length})` : ''}` },
    { id: 'database', label: `Database${lab.state.tables.length ? ` (${lab.state.tables.length})` : ''}` },
    { id: 'events', label: `Events${openCards.length ? ` (${openCards.length} open)` : ''}` },
    { id: 'baloo', label: `Ask ${TUTOR_NAME}` },
  ];

  return (
    <div style={{ padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 12, height: 'calc(100vh - 60px)' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <Link href={back} style={{ fontSize: 13, color: 'var(--text-muted)', textDecoration: 'none' }}>
          ← Back to the question
        </Link>
        <span style={{ fontSize: 14, fontWeight: 650, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis',
          whiteSpace: 'nowrap' }}>
          What if: {lab.question.title}
        </span>
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 10 }}>
          {!done && (
            <>
              <button className="btn btn-secondary" style={{ minHeight: 34, padding: '0 12px', fontSize: 13 }}
                onClick={() => { setDiagramMounted(true); setDiagramOpen(true); }}>
                ◇ Diagram
              </button>
              <button className="btn btn-secondary" style={{ minHeight: 34, padding: '0 12px', fontSize: 13 }}
                onClick={reset} disabled={resetting || !lab.can_reset}
                title={lab.can_reset ? 'Back to how the database was when the current card arrived' : 'Nothing to reset yet'}>
                ↻ {resetting ? 'Resetting…' : 'Reset Database'}
              </button>
            </>
          )}
          <button className="btn btn-brand" style={{ minHeight: 34, padding: '0 12px', fontSize: 13 }}
            onClick={() => router.push(back)}>
            Save and Exit
          </button>
        </span>
      </div>

      {done ? (
        <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
          <div style={{ maxWidth: 1100, margin: '0 auto' }}>
            <DesignReport sequenceId={sequenceId} />
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flex: 1, minHeight: 0, border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)', overflow: 'hidden' }}>
          {/* Left: the brief */}
          <div style={{ flex: '0 0 24%', minWidth: 250, background: 'var(--surface)', overflow: 'auto', padding: 16,
            borderRight: '1px solid var(--border)', display: 'grid', alignContent: 'start', gap: 14 }}>
            <div>
              <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase',
                color: 'var(--text-muted)' }}>
                The brief
              </span>
              <div style={{ fontSize: 13.5 }}>
                <DescriptionMarkdown content={lab.question.problem_statement} />
              </div>
            </div>
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-muted)' }}>
              Run SQL to change your database; it keeps every change. Open your diagram from the top. When you think
              your design handles a card, press Check on it.
            </p>
          </div>

          {/* Centre: the editor */}
          <div style={{ flex: '1 1 40%', minWidth: 300, background: 'var(--surface)', overflow: 'hidden' }}>
            <LabEditorPanel query={query} onQueryChange={changeQuery} onExecute={() => execute()}
              onClear={() => changeQuery('')} isExecuting={executing} executionTime={null} />
          </div>

          {/* Right: results, database, events */}
          <div style={{ flex: '0 0 36%', minWidth: 300, background: 'var(--surface)', overflow: 'hidden', display: 'flex',
            flexDirection: 'column', borderLeft: '1px solid var(--border)' }}>
            <div className="tabs tabs-compact" style={{ margin: 0, padding: '0 8px', flexShrink: 0 }}>
              {tabs.map((t) => (
                <button key={t.id} className={`tab${tab === t.id ? ' active' : ''}`} onClick={() => setTab(t.id)}>
                  {t.label}
                </button>
              ))}
            </div>
            <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
              {tab === 'results' && <Results run={run} />}
              {tab === 'visualise' && <QueryGraph query={query} schemaSql={schemaSql} />}
              {tab === 'history' && (
                <History entries={history} busy={executing} onLoad={changeQuery}
                  onRun={(sql) => { changeQuery(sql); execute(sql); }} />
              )}
              {tab === 'database' && (
                <div style={{ padding: 12 }}>
                  <DatabaseStateView databaseState={lab.state as unknown as DatabaseState} isLoading={false} />
                </div>
              )}
              {tab === 'baloo' && <Baloo card={tutorCard} />}
              {tab === 'events' && (
                <div style={{ padding: 12, display: 'grid', gap: 10 }}>
                  {[...lab.cards].reverse().map((card) => (
                    <EventCard key={card.id} card={card} current={card.id === current?.id || card.status === 'revise'}
                      busy={busy === card.id || (card.kind === 'brief' && busy === 'brief')}
                      onCheck={check}
                      onLoadBrief={() => act('brief', () => whatIfService.labBrief(sequenceId))}
                      onClue={clue} clues={clues}
                      onMovedOn={() => queryClient.invalidateQueries({ queryKey: key })} />
                  ))}
                  {(lab.can_next || lab.can_finish) && (
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                      {lab.can_finish && (
                        <button className="btn btn-secondary" style={{ minHeight: 34, fontSize: 13 }}
                          disabled={!!busy} onClick={() => act('finish', () => whatIfService.labFinish(sequenceId), () =>
                            queryClient.invalidateQueries({ queryKey: queryKeys.whatifReport(sequenceId) }))}>
                          {busy === 'finish' ? 'Finishing…' : 'Finish the run'}
                        </button>
                      )}
                      {lab.can_next && (
                        <button className="btn btn-brand" style={{ minHeight: 34, fontSize: 13 }} disabled={!!busy}
                          onClick={() => act('next', () => whatIfService.labNext(sequenceId))}>
                          {busy === 'next' ? 'Writing the next event…' : guided.length ? 'Next event' : 'First event'}
                        </button>
                      )}
                    </div>
                  )}
                  {!lab.can_next && guided.length >= lab.max_steps && !lab.can_finish && (
                    <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-muted)' }}>
                      That was the last event. Close it to finish the run.
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* The diagram, one button away. Kept mounted once opened, so it never reloads. */}
      <Modal opened={diagramOpen} onClose={() => setDiagramOpen(false)} fullScreen keepMounted
        title={
          <span style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            Your diagram
            <button type="button" className={`btn ${diagramChat ? 'btn-brand' : 'btn-secondary'}`}
              style={{ minHeight: 30, padding: '0 10px', fontSize: 13 }} onClick={() => setDiagramChat((v) => !v)}>
              {diagramChat ? `Hide ${TUTOR_NAME}` : `Ask ${TUTOR_NAME}`}
            </button>
          </span>
        }
        styles={{ title: { flex: 1 }, body: { height: 'calc(100vh - 70px)', padding: 0 } }}>
        <div style={{ height: '100%', display: 'flex' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            {diagramMounted && (
              <DrawioBoard
                ref={boardRef}
                initialXml={xmlRef.current ?? lab.xml ?? undefined}
                hideInternalSubmit
                onAutosave={(xml) => {
                  xmlRef.current = xml;
                  if (saveTimer.current) window.clearTimeout(saveTimer.current);
                  saveTimer.current = window.setTimeout(() => {
                    whatIfService.labDiagram(sequenceId, xml).catch(() => undefined);
                  }, DIAGRAM_SAVE_DELAY_MS);
                }}
              />
            )}
          </div>
          {diagramChat && diagramOpen && (
            <div style={{ flex: '0 0 380px', borderLeft: '1px solid var(--border)', background: 'var(--surface)',
              minHeight: 0 }}>
              <Baloo card={tutorCard} />
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
