'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { competitionService } from '@/services/competition.service';
import { queryKeys } from '@/services/query-keys';
import { getApiErrorMessage } from '@/utils/api-error';
import type { AdminCompetition, CompetitionConfig, StaffSubmission } from '@/types/competition.types';
import { ErrorNotice } from './CompetitionUI';
import { ExplanationGradePanel } from './ExplanationGradePanel';
import styles from './Competition.module.css';

function localDate(value: string | null) { if (!value) return ''; const date = new Date(value); return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }
const defaultConfig: CompetitionConfig = { missions: [], class_groups: [], leaderboard: true, time_tiebreak: true, points: { easy: 10, medium: 20, hard: 30 } };
const practiceDescription = 'Practise three easy SQL questions as many times as you like.';
const competitionDescription = 'Investigate independent database incidents and restore application features.';
const stagedDescription = 'Follow one story across related database incidents. Solve each stage to unlock the next.';

function ReviewCard({ submission, onReviewed }: { submission: StaffSubmission; onReviewed: () => void }) {
  const previous = submission.reviews[0];
  const automatic = submission.explanation_grade?.status === 'graded' ? submission.explanation_grade : null;
  const [diagnosis, setDiagnosis] = useState(previous?.diagnosis_score ?? automatic?.diagnosis_score ?? 0);
  const [explanation, setExplanation] = useState(previous?.explanation_score ?? automatic?.explanation_score ?? 0);
  const [rationale, setRationale] = useState(previous?.rationale ?? '');
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  async function save() { setBusy(true); setError(''); try { await competitionService.review(submission.id, diagnosis, explanation, rationale); onReviewed(); } catch (err) { setError(getApiErrorMessage(err)); } finally { setBusy(false); } }
  return <details className={styles.panel}>
    <summary style={{ cursor: 'pointer', fontWeight: 650 }}>{submission.name} · {submission.item} · {submission.status}{previous ? ' · Reviewed' : automatic ? ' · Automatically graded' : ' · Needs review'}</summary>
    <div className={styles.notice}>Expected cause: {submission.fault_cause}<pre className={styles.code}>{submission.reference_query}</pre></div>
    {(submission.status === 'pending' || submission.status === 'judge_error') && <button className="btn btn-secondary" disabled={busy} onClick={() => { setBusy(true); void competitionService.retryJudgement(submission.id).then(onReviewed).catch(err => setError(getApiErrorMessage(err))).finally(() => setBusy(false)); }}>Retry retained judgement</button>}
    <p className={styles.muted}>Assistance level: {submission.help_level} · Objective repair: {submission.result?.restored ? 'Restored' : 'Not restored'}</p>
    <div className={styles.grid}><div><h3>Verdict</h3><p>{submission.payload.verdict || 'Investigation report'}</p><h3>Evidence</h3><p>{submission.payload.evidence}</p><h3>Diagnosis</h3><p>{submission.payload.diagnosis}</p></div><div><h3>Repair</h3><pre className={styles.code}>{submission.payload.repair_sql}</pre><h3>Consequence explanation</h3><p>{submission.payload.explanation}</p></div></div>
    <ExplanationGradePanel grade={submission.explanation_grade} staff />
    {!automatic && <button className="btn btn-secondary" disabled={busy} onClick={() => { setBusy(true); setError(''); void competitionService.retryExplanationGrade(submission.id).then(onReviewed).catch(err => setError(getApiErrorMessage(err))).finally(() => setBusy(false)); }}>{busy ? 'Grading…' : 'Retry explanation grading'}</button>}
    <p className={styles.muted}>Review fault diagnosis and effect on application results separately, from 0 (absent or incorrect) to 5 (precise cause linked to evidence and corrected output). An instructor review takes precedence over automatic explanation scores in answer points and exports.</p>
    <div className={styles.row}><label className={styles.field}>Diagnosis (0–5)<input type="number" min={0} max={5} value={diagnosis} onChange={e => setDiagnosis(Number(e.target.value))} /></label><label className={styles.field}>Explanation (0–5)<input type="number" min={0} max={5} value={explanation} onChange={e => setExplanation(Number(e.target.value))} /></label></div>
    <label className={styles.field}>Marking rationale<textarea value={rationale} onChange={e => setRationale(e.target.value)} /></label><ErrorNotice message={error} />
    <button className="btn btn-brand" disabled={busy || rationale.trim().length < 5} onClick={() => void save()}>Record rubric review</button>
    {submission.reviews.length > 0 && <p className={styles.muted}>{submission.reviews.length} review record(s). Corrections add a new record; earlier marks are preserved.</p>}
  </details>;
}

export function CompetitionManager({ initial, initialPractice = false, initialMultiStage = false }: { initial?: AdminCompetition; initialPractice?: boolean; initialMultiStage?: boolean }) {
  const router = useRouter(); const { isStaff } = useAuth();
  const queryClient = useQueryClient();
  const [record, setRecord] = useState(initial);
  const [title, setTitle] = useState(initial?.title ?? (initialPractice ? 'Practice competition' : initialMultiStage ? 'Multi-stage competition' : 'Database Rescue: Joins'));
  const [description, setDescription] = useState(initial?.description ?? (initialPractice ? practiceDescription : initialMultiStage ? stagedDescription : competitionDescription));
  const [topic, setTopic] = useState(initial?.topic ?? (initialPractice ? 'sql-basics' : 'joins'));
  const [config, setConfig] = useState<CompetitionConfig>(initial?.config ?? (initialPractice ? { ...defaultConfig, practice: true, leaderboard: false, time_tiebreak: false } : { ...defaultConfig, multi_stage: initialMultiStage }));
  const [groups, setGroups] = useState(initial?.config.class_groups.join(', ') ?? '');
  const [opens, setOpens] = useState(localDate(initial?.opens_at ?? null));
  const [closes, setCloses] = useState(localDate(initial?.closes_at ?? null));
  const [busy, setBusy] = useState(''); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const frozen = !!record?.published || !!record?.content_hash;
  const practice = !!config.practice;
  const multiStage = !!config.multi_stage;
  const contentFrozen = frozen && !practice && (!multiStage || record?.content_editable !== true || initial?.content_editable === false);
  const versions = useQuery({ queryKey: [...queryKeys.competitionVersions, contentFrozen], queryFn: () => competitionService.versions(contentFrozen), enabled: isStaff, staleTime: 0, refetchOnMount: true, refetchOnWindowFocus: true });
  const participants = useQuery({ queryKey: ['competitionParticipants', record?.id], queryFn: () => competitionService.participants(record!.id), enabled: frozen && isStaff, staleTime: 0, refetchOnMount: true });
  const submissions = useQuery({ queryKey: ['competitionSubmissions', record?.id], queryFn: () => competitionService.submissions(record!.id), enabled: frozen && isStaff, staleTime: 0, refetchOnMount: true });
  async function action(kind: string) {
    setBusy(kind); setError(''); setNotice('');
    try {
      let saved = record;
      if (kind === 'save' || kind === 'publish') {
        const body = { title, description, topic, config: { ...config, class_groups: practice ? [] : groups.split(',').map(s => s.trim()).filter(Boolean) }, opens_at: !practice && opens ? new Date(opens).toISOString() : null, closes_at: !practice && closes ? new Date(closes).toISOString() : null };
        if (!contentFrozen) { saved = await competitionService.saveCompetition(body, record?.id); setRecord(saved); }
        if (kind === 'publish' && saved) saved = await competitionService.publish(saved.id);
        setRecord(saved); setNotice(kind === 'publish' ? multiStage ? 'Multi-stage competition published. You can edit it until the first student joins.' : 'Competition published with frozen incident versions.' : saved?.published ? 'Competition changes saved.' : 'Competition draft saved.');
        if (!initial && saved) router.replace(`/admin/competitions/${saved.id}`);
        if (practice) setNotice(kind === 'publish' ? 'Practice competition published for all students.' : saved?.published ? 'Practice competition saved. New attempts use these questions; active attempts keep their original versions.' : 'Practice draft saved. Publish it when it is ready for students.');
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['adminCompetitions'] }),
          queryClient.invalidateQueries({ queryKey: ['studentCompetitions'] }),
          queryClient.invalidateQueries({ queryKey: ['practiceCompetition'] }),
          queryClient.invalidateQueries({ queryKey: ['competition'] }),
        ]);
      } else if (kind === 'window' && record) {
        saved = await competitionService.window(record.id, opens ? new Date(opens).toISOString() : null, closes ? new Date(closes).toISOString() : null);
        setRecord(saved); setNotice('Participation window updated.');
      } else if (kind === 'copy' && record) {
        const source = await competitionService.adminDetail(record.id);
        const copy = await competitionService.saveCompetition({ title: `${source.title.slice(0, 248)} (copy)`, description: source.description,
          topic: source.topic, config: source.config, opens_at: source.opens_at, closes_at: source.closes_at });
        await queryClient.invalidateQueries({ queryKey: ['adminCompetitions'] });
        router.push(`/admin/competitions/${copy.id}`);
      } else if (kind.startsWith('export:') && record) await competitionService.export(record.id, kind.slice(7));
      else if (kind === 'refresh') { await participants.refetch(); await submissions.refetch(); }
    } catch (err) {
      setError(getApiErrorMessage(err));
      if (multiStage && record && (err as { response?: { status?: number } }).response?.status === 409) {
        try { setRecord(await competitionService.adminDetail(record.id)); } catch { /* Keep the original save error visible. */ }
      }
    }
    finally { setBusy(''); }
  }
  const queryError = versions.error || participants.error || submissions.error;
  function moveStage(index: number, direction: -1 | 1) {
    setConfig(current => {
      if (index + direction < 0 || index + direction >= current.missions.length) return current;
      const missions = [...current.missions];
      [missions[index], missions[index + direction]] = [missions[index + direction], missions[index]];
      return { ...current, missions };
    });
  }
  return <>
    <Link href="/admin/competitions">← Competition management</Link><h1>{record ? record.title : practice ? 'Create a practice competition' : multiStage ? 'Create a multi-stage competition' : 'Build a competition'}</h1>
    <ErrorNotice message={error || (queryError ? getApiErrorMessage(queryError) : '')} />{notice && <div className={styles.success} role="status">{notice}</div>}
    {!record && <label className={styles.field}>Competition type<select value={practice ? 'practice' : multiStage ? 'multi-stage' : 'competition'} disabled={!!busy} onChange={e => {
      const nextPractice = e.target.value === 'practice';
      const nextStaged = e.target.value === 'multi-stage';
      setConfig({ ...config, practice: nextPractice, multi_stage: nextStaged, missions: [], class_groups: [], leaderboard: !nextPractice, time_tiebreak: !nextPractice });
      setGroups(''); setOpens(''); setCloses('');
      if (['Database Rescue: Joins', 'Practice competition', 'Multi-stage competition'].includes(title)) setTitle(nextPractice ? 'Practice competition' : nextStaged ? 'Multi-stage competition' : 'Database Rescue: Joins');
      if (topic === 'joins' || topic === 'sql-basics') setTopic(nextPractice ? 'sql-basics' : 'joins');
      if ([practiceDescription, competitionDescription, stagedDescription].includes(description)) setDescription(nextPractice ? practiceDescription : nextStaged ? stagedDescription : competitionDescription);
    }}><option value="competition">Regular competition</option><option value="practice">Practice competition (unlimited attempts)</option><option value="multi-stage">Multi-stage competition (solve to unlock)</option></select></label>}
    {contentFrozen && <div className={styles.notice}>{multiStage ? <><p>Students have joined this competition. Its questions and stage order are locked to keep their answers attached to the correct stages.</p><button className="btn btn-brand" disabled={!!busy} onClick={() => void action('copy')}>{busy === 'copy' ? 'Creating copy...' : 'Create editable copy'}</button><p>The copy starts as a draft with its own student progress.</p></> : 'Published content, incident versions and points are frozen. You can manage the access window below.'}</div>}
    {multiStage && record?.published && !contentFrozen && <div className={styles.notice}>No students have joined yet. You can change the stage order and save your changes here. Editing locks when the first student joins.</div>}
    {practice && <div className={styles.notice}>Practice is open to all students with unlimited attempts and exactly three Easy questions. Save edits here for new attempts. To change a question, edit and approve it below, then select its new version.</div>}
    {multiStage && <div className={styles.notice}>Write one shared story, then choose at least two related incidents that test different SQL concepts. Students must submit a repair that passes every SQL check before the next stage opens. Unsolved stages can be retried. You can edit the story and stage order until the first student joins.</div>}
    <section className={styles.panel}><h2>Competition content</h2><label className={styles.field}>Title<input value={title} disabled={contentFrozen || !!busy} onChange={e => setTitle(e.target.value)} /></label><label className={styles.field}>{multiStage ? 'Shared story' : 'Description'}<textarea value={description} minLength={multiStage ? 15 : undefined} disabled={contentFrozen || !!busy} onChange={e => setDescription(e.target.value)} /></label><div className={styles.grid}><label className={styles.field}>Topic<input value={topic} disabled={contentFrozen || !!busy} onChange={e => setTopic(e.target.value)} /></label><label className={styles.field}>Class groups (comma-separated; empty means all)<input value={groups} disabled={practice || contentFrozen || !!busy} onChange={e => setGroups(e.target.value)} /></label></div>
      <label className={styles.field}>{practice ? "Easy questions (select exactly three)" : multiStage ? "Stage questions" : "Required incidents"}<select multiple size={8} disabled={contentFrozen || !!busy} value={config.missions.map(String)} onChange={e => {
        const selected = Array.from(e.target.selectedOptions).map(o => Number(o.value));
        setConfig({ ...config, missions: multiStage ? [...config.missions.filter(id => selected.includes(id)), ...selected.filter(id => !config.missions.includes(id))] : selected });
      }}>{versions.data?.filter(v => !practice || v.difficulty === 'easy').map(v => <option key={v.id} value={v.id}>v{v.id} · {v.difficulty} · {v.title}</option>)}</select></label>
      {multiStage && <div><h3>Stage order</h3><ol className={styles.stageOrder} aria-label="Stage order">{config.missions.map((versionId, index) => <li key={versionId}>
        <span>Stage {index + 1}: {versions.data?.find(v => v.id === versionId)?.title ?? `Version ${versionId}`}</span>
        <div className={styles.row}><button className="btn btn-secondary" aria-label={`Move stage ${index + 1} up`} disabled={contentFrozen || !!busy || index === 0} onClick={() => moveStage(index, -1)}>Move up</button><button className="btn btn-secondary" aria-label={`Move stage ${index + 1} down`} disabled={contentFrozen || !!busy || index === config.missions.length - 1} onClick={() => moveStage(index, 1)}>Move down</button></div>
      </li>)}</ol>{!config.missions.length && <p className={styles.muted}>Select related questions above, then arrange them in the order students should solve them.</p>}</div>}
      {!contentFrozen && <button className="btn btn-secondary" disabled={versions.isFetching} onClick={() => void versions.refetch()}>{versions.isFetching ? 'Refreshing incidents…' : 'Refresh incidents'}</button>}
      {practice && <div className={styles.row}>{config.missions.map(versionId => {
        const version = versions.data?.find(v => v.id === versionId);
        return version ? <Link key={versionId} className="btn btn-secondary" href={`/admin/competitions/incidents/${version.incident_id}`}>Edit {version.title}</Link> : null;
      })}</div>}
      <p className={styles.muted}>{practice ? "Choose exactly three approved Easy questions for this topic. Replace the old version after editing and approving a question." : multiStage ? "Choose related approved incidents for the same topic. Stages can share the same database schema. Use Move up and Move down to arrange them." : "Choose approved incidents for the topic. Any mix of difficulties is allowed. Each schema appears once."} Each incident identity appears once. Ctrl/Cmd-click to select multiple versions.</p>
      <div className={styles.grid}>{(practice ? ['easy'] : ['easy', 'medium', 'hard']).map(d => <label key={d} className={styles.field}>{d} answer points<input type="number" min={0} max={1000} value={config.points[d]} disabled={contentFrozen || !!busy} onChange={e => setConfig({ ...config, points: { ...config.points, [d]: Number(e.target.value) } })} /></label>)}</div>
      <p className={styles.muted}>Maximum answer points combine 75% for passing all SQL checks and 25% for the explanation grade. The best total per incident counts. {multiStage ? 'Every stage must be solved to complete participation; explanation marks do not control unlocking.' : 'Submitted attempts count toward participation independently of points.'}</p>
      <label className={styles.row}><input type="checkbox" disabled={practice || contentFrozen || !!busy} checked={config.leaderboard} onChange={e => setConfig({ ...config, leaderboard: e.target.checked })} /> Show cohort leaderboard</label>
      <label className={styles.row}><input type="checkbox" disabled={practice || contentFrozen || !!busy} checked={config.time_tiebreak} onChange={e => setConfig({ ...config, time_tiebreak: e.target.checked })} /> Break equal-point ties by time to the most recently restored incident</label>
      {practice && <div className={styles.row} style={{ marginTop: 18 }}><button className="btn btn-brand" disabled={!!busy || config.missions.length !== 3} onClick={() => void action('save')}>{busy === 'save' ? 'Saving...' : 'Save practice competition'}</button>{!record?.published && <button className="btn btn-brand" disabled={!!busy || config.missions.length !== 3} onClick={() => void action('publish')}>{busy === 'publish' ? 'Publishing...' : 'Publish practice competition'}</button>}</div>}
      {!contentFrozen && !practice && <div className={styles.row} style={{ marginTop: 18 }}><button className="btn btn-secondary" disabled={!!busy || (multiStage && (config.missions.length < 2 || description.trim().length < 15))} onClick={() => void action('save')}>{record?.published ? 'Save changes' : 'Save draft'}</button>{!record?.published && <button className="btn btn-brand" disabled={!!busy || (multiStage && (config.missions.length < 2 || description.trim().length < 15))} onClick={() => void action('publish')}>{busy === 'publish' ? 'Publishing…' : multiStage ? 'Publish multi-stage competition' : 'Publish frozen competition'}</button>}</div>}
    </section>
    {!practice && <section className={styles.panel} style={{ marginTop: 20 }}><h2>Participation window</h2><div className={styles.grid}><label className={styles.field}>Opens (your local time)<input type="datetime-local" value={opens} onChange={e => setOpens(e.target.value)} /></label><label className={styles.field}>Closes (your local time)<input type="datetime-local" value={closes} onChange={e => setCloses(e.target.value)} /></label></div><p className={styles.muted}>Empty dates leave the corresponding boundary open. Saved work remains readable after closing.</p>{frozen && <button className="btn btn-secondary" disabled={!!busy} onClick={() => void action('window')}>Update window</button>}</section>}
    {frozen && <>
      <section className={styles.panel} style={{ marginTop: 20 }}><div className={styles.between}><h2>Participation roster</h2><button className="btn btn-secondary" disabled={!!busy} onClick={() => void action('refresh')}>Refresh activity</button></div><p className={styles.muted}>{multiStage ? 'Story completion requires every stage to be solved. Explanation marks do not control progress.' : 'Attendance is independent of correctness, points and manual marking.'}</p><div className={styles.tableWrap}><table className={styles.table}><thead><tr><th>Student</th><th>Class</th><th>Stage</th><th>Attendance</th><th>Missing reports</th><th>Points</th></tr></thead><tbody>{participants.data?.map(p => <tr key={p.id}><td>{p.name || p.email}</td><td>{p.cohort}</td><td>{p.phase}</td><td>{p.participation_complete ? 'Complete' : 'In progress'}</td><td>{p.items.filter(i => !i.submitted).map(i => i.key).join(', ') || 'None'}</td><td>{p.points}</td></tr>)}</tbody></table></div></section>
      <section className={styles.panel} style={{ marginTop: 20 }}><h2>Research and attendance exports</h2><p className={styles.muted}>Exports use the configured research salt and exclude staff/test groups. Raw narratives and SQL are restricted research data and may contain learner-entered identifiers. Outcomes include missing mission reports and separately marked diagnosis/explanation scores.</p><div className={styles.row}>{['participation', 'outcomes', 'submissions', 'events', 'runs', 'survey'].map(mode => <button className="btn btn-secondary" key={mode} disabled={!!busy} onClick={() => void action(`export:${mode}`)}>Export {mode}</button>)}</div></section>
      <section className={styles.stack} style={{ marginTop: 20 }}><h2>Rubric review</h2>{submissions.data?.length === 0 && <p>No reports have been submitted yet.</p>}{submissions.data?.map(s => <ReviewCard key={`${s.id}:${s.reviews.length}:${s.explanation_grade?.status}:${s.explanation_grade?.graded_at}`} submission={s} onReviewed={() => { void submissions.refetch(); void participants.refetch(); }} />)}</section>
    </>}
  </>;
}
