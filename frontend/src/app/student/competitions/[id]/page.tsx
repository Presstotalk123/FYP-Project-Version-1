'use client';

import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useRef, useState } from 'react';
import { Tabs } from '@mantine/core';
import { IconArrowRight, IconChartBar, IconCircleCheck, IconLayoutDashboard, IconLock, IconRefresh, IconTarget, IconTrophy } from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { competitionService } from '@/services/competition.service';
import { queryKeys } from '@/services/query-keys';
import { getApiErrorMessage } from '@/utils/api-error';
import { CompetitionShell, ErrorNotice } from '@/components/competition/CompetitionUI';
import styles from '@/components/competition/Competition.module.css';
import { OptionalSurvey } from '@/components/competition/OptionalSurvey';
import { ExplanationGradePanel } from '@/components/competition/ExplanationGradePanel';
import type { CompetitionItem } from '@/types/competition.types';

type MissionFilter = 'all' | 'required' | 'submitted' | 'restored';

function elapsed(seconds: number | null) {
  if (seconds === null) return '—';
  return `${Math.floor(seconds / 60)}m ${(seconds % 60).toFixed(1)}s`;
}

export default function CompetitionOverview() {
  return <CompetitionShell><Suspense fallback={<p role="status">Loading competition…</p>}><CompetitionOverviewContent /></Suspense></CompetitionShell>;
}

function CompetitionOverviewContent() {
  const id = Number(useParams<{ id: string }>().id);
  const router = useRouter();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const restartKey = useRef<string | null>(null);
  const [retryingGrade, setRetryingGrade] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const tab = searchParams.get('tab') === 'missions' ? 'missions' : 'dashboard';
  const status = searchParams.get('status');
  const filter: MissionFilter = status === 'required' || status === 'submitted' || status === 'restored' ? status : 'all';
  const query = useQuery({ queryKey: queryKeys.competition(id, user?.id ?? 0), queryFn: () => competitionService.detail(id), enabled: !!user && Number.isInteger(id), staleTime: 0, refetchOnMount: true, refetchOnWindowFocus: true });
  const comp = query.data;
  const part = comp?.participation;
  const submitted = part?.items.filter(item => item.submitted).length ?? 0;
  const restored = part?.items.filter(item => item.restored).length ?? 0;
  const total = part?.items.length ?? 0;
  const maxPoints = part?.items.reduce((sum, item) => sum + item.points, 0) ?? 0;
  const yourRank = comp?.leaderboard.rows.find(row => row.is_you);
  const visibleMissions = part?.items.filter(item => {
    const matchesStatus = filter === 'all' || (filter === 'required' ? comp?.multi_stage ? !item.restored : !item.submitted : filter === 'submitted' ? item.submitted : item.restored);
    return matchesStatus && `${item.title} ${item.difficulty}`.toLowerCase().includes(search.trim().toLowerCase());
  }) ?? [];

  function view(nextTab: string, nextFilter = filter, replace = false) {
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', nextTab);
    if (nextFilter === 'all') params.delete('status');
    else params.set('status', nextFilter);
    const href = `/student/competitions/${id}?${params}`;
    if (replace) router.replace(href, { scroll: false });
    else router.push(href, { scroll: false });
  }

  function showMissions(nextFilter: MissionFilter = 'all') {
    setSearch('');
    view('missions', nextFilter);
  }
  async function join() {
    setBusy(true); setError('');
    try { await competitionService.join(id); await query.refetch(); }
    catch (err) { setError(getApiErrorMessage(err)); }
    finally { setBusy(false); }
  }
  async function retryGrade(item: CompetitionItem) {
    if (!part || !item.explanation_grade || retryingGrade) return;
    setRetryingGrade(item.key); setError('');
    try {
      await competitionService.retryStudentExplanation(part.id, item.key, item.explanation_grade.submission_id);
      await query.refetch();
    } catch (err) { setError(getApiErrorMessage(err)); }
    finally { setRetryingGrade(null); }
  }
  async function restartPractice() {
    setBusy(true); setError('');
    restartKey.current ??= crypto.randomUUID();
    try {
      await competitionService.restartPractice(id, restartKey.current);
      restartKey.current = null;
      await query.refetch();
      showMissions();
    } catch (err) { setError(getApiErrorMessage(err)); }
    finally { setBusy(false); }
  }
  async function retryStage(item: CompetitionItem) {
    if (!part || busy) return;
    setBusy(true); setError('');
    try {
      await competitionService.retryStage(part.id, item.key);
      queryClient.removeQueries({ queryKey: queryKeys.competitionItem(part.id, item.key, user?.id ?? 0) });
      await query.refetch();
      router.push(`/student/competitions/${id}/incidents/${encodeURIComponent(item.key)}`);
    } catch (err) { setError(getApiErrorMessage(err)); }
    finally { setBusy(false); }
  }
  return <>
    <Link href="/student/competitions">← All competitions</Link>
    <ErrorNotice message={error || (query.error ? getApiErrorMessage(query.error) : '')} />
    {query.isLoading && <p role="status">Loading competition…</p>}
    {comp && <>
      <header className={`${styles.hero} ${styles.competitionHero}`}>
        <div><span className={styles.eyebrow}>Database Rescue · {comp.topic}</span><h1>{comp.title}</h1><p>{comp.description}</p></div>
        <div className={styles.between}>
          <div className={styles.row}><span className={styles.pill}>{comp.open ? 'Open for participation' : 'Participation closed'}</span>{comp.closes_at && <span className={styles.muted}>Closes {new Date(comp.closes_at).toLocaleString()}</span>}</div>
          {part && <button className="btn btn-secondary" onClick={() => void query.refetch()} disabled={query.isFetching}><IconRefresh size={16} aria-hidden="true" />{query.isFetching ? 'Refreshing…' : 'Refresh progress'}</button>}
        </div>
      </header>
      {comp.multi_stage && <div className={styles.notice}>Multi-stage competition: solve each stage in order. A submitted repair must pass all SQL checks to unlock the next stage. You can retry unsolved stages; explanation marks do not control unlocking.</div>}
      {comp.practice && <section className={styles.practiceCard} aria-label="Practice attempts">
        <div><span className={styles.eyebrow}>3 Easy questions · Unlimited attempts</span>
          <h2>{part ? 'Keep practising' : 'A place to get comfortable'}</h2>
          <p>Practise at your own pace. Start a new attempt whenever you like for fresh answers, hints and progress. Each attempt uses the questions available when you start it.</p>
          {part && <p className={styles.muted}>Starting again keeps earlier work on record and resets the progress shown here.</p>}
        </div>
        {part && <button className="btn btn-brand" disabled={busy} onClick={() => void restartPractice()}>{busy ? 'Starting…' : 'Start new attempt'}</button>}
      </section>}
      {!comp.open && <div className={styles.notice}>The participation window is closed. Saved work remains available to view.</div>}
      {!part ? <section className={styles.panel}>
        <h2>Ready to investigate?</h2>
        <p>{comp.multi_stage ? `Join to start the first of ${comp.mission_count} related stages. Follow the story and solve each stage to unlock the next.` : `Join to unlock ${comp.mission_count} missions. Choose any mission, inspect its SQL and records, then explain and submit your answer.`}</p>
        <p className={styles.muted}>{comp.multi_stage ? 'Solve every stage to complete participation.' : 'Submit every required answer to complete participation.'} Answer points combine 75% SQL correctness and 25% explanation grade. Track both in your Dashboard.</p>
        <button className="btn btn-brand" disabled={busy || !comp.open} onClick={() => void join()}>{busy ? 'Joining…' : comp.practice ? 'Start practice' : 'Join competition'}</button>
      </section> : <Tabs value={tab} onChange={value => { if (value) view(value); }} classNames={{ list: styles.sectionTabs, tab: styles.sectionTab }}>
        <Tabs.List aria-label="Competition sections">
          <Tabs.Tab value="dashboard" leftSection={<IconLayoutDashboard size={18} aria-hidden="true" />}>Dashboard</Tabs.Tab>
          <Tabs.Tab value="missions" leftSection={<IconTarget size={18} aria-hidden="true" />}>{comp.multi_stage ? 'Stages' : 'Missions'}</Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="dashboard" pt="lg">
          <div className={styles.stack}>
            <div><h2>Your dashboard</h2><p className={styles.muted}>{comp.practice ? 'Track this practice attempt and start fresh as often as you like.' : 'Track your participation, successful repairs and class standing.'}</p></div>
            <div className={styles.statsGrid}>
              <article className={`${styles.panel} ${styles.statCard}`}><div className={styles.between}><span className={styles.muted}>Answer points</span><IconTrophy size={20} aria-hidden="true" /></div><div className={styles.metric}>{part.points}<span className={styles.metricTotal}> / {maxPoints}</span></div><p className={styles.muted}>75% SQL correctness, 25% explanation.</p></article>
              <article className={`${styles.panel} ${styles.statCard}`}><div className={styles.between}><span className={styles.muted}>Answers submitted</span><IconChartBar size={20} aria-hidden="true" /></div><div className={styles.metric}>{submitted}<span className={styles.metricTotal}> / {total}</span></div><button className={styles.textButton} onClick={() => showMissions('submitted')}>View submitted missions <IconArrowRight size={14} aria-hidden="true" /></button></article>
              <article className={`${styles.panel} ${styles.statCard}`}><div className={styles.between}><span className={styles.muted}>Missions restored</span><IconCircleCheck size={20} aria-hidden="true" /></div><div className={styles.metric}>{restored}<span className={styles.metricTotal}> / {total}</span></div><button className={styles.textButton} onClick={() => showMissions('restored')}>View restored missions <IconArrowRight size={14} aria-hidden="true" /></button></article>
              {comp.leaderboard.enabled && <article className={`${styles.panel} ${styles.statCard}`}><span className={styles.muted}>Class rank</span><div className={styles.metric}>{yourRank ? `#${yourRank.rank}` : '—'}</div><p className={styles.muted}>{yourRank ? `Among ${comp.leaderboard.rows.length} participant${comp.leaderboard.rows.length === 1 ? '' : 's'}` : 'Your rank will appear when available.'}</p></article>}
            </div>

            <div className={styles.grid}>
              <section className={`${styles.panel} ${styles.progressPanel}`}>
                <div className={styles.between}><div><span className={styles.eyebrow}>Participation</span><h2>{part.participation_complete ? 'Complete' : 'In progress'}</h2></div><span className={styles.pill}>{total ? Math.round((comp.multi_stage ? restored : submitted) / total * 100) : 0}% {comp.multi_stage ? 'solved' : 'submitted'}</span></div>
                <p className={styles.muted}>{comp.multi_stage ? part.participation_complete ? 'Every stage is solved. You have completed the story.' : 'Solve every stage to complete the story. Retry an unsolved stage from the Stages tab; later stages stay locked until its repair passes all checks.' : part.participation_complete ? 'Every required mission has a submitted answer. Submitted answers are final.' : 'Submit an answer for every required mission. Incorrect attempts still count toward participation. Submitted answers are final.'}</p>
                <div className={styles.progressRow}><span>{submitted} / {total} answers submitted</span><progress className={styles.progressBar} aria-label="Answers submitted" value={submitted} max={total || 1} /></div>
                <div className={styles.progressRow}><span>{restored} / {total} missions restored</span><progress className={`${styles.progressBar} ${styles.restoredProgress}`} aria-label="Missions restored" value={restored} max={total || 1} /></div>
                <button className="btn btn-brand" onClick={() => showMissions(part.participation_complete ? 'all' : 'required')}>{part.participation_complete ? 'View mission status' : submitted ? 'Continue missions' : 'Start your first mission'}<IconArrowRight size={16} aria-hidden="true" /></button>
              </section>
              {!comp.practice && <section className={styles.panel}><div className={styles.row}><IconTrophy size={20} aria-hidden="true" /><h2 className={styles.inlineHeading}>Skill badges</h2></div><p className={styles.muted}>Recognition for restoring application features.</p>{part.badges.length ? <div className={styles.badges}>{part.badges.map(badge => <span className={styles.earnedBadge} key={badge}><IconCircleCheck size={18} aria-hidden="true" />{badge}</span>)}</div> : <div className={styles.badgePlaceholder}><IconTrophy size={32} aria-hidden="true" /><p>Work towards your first badge</p><p className={styles.muted}>Restore two missions, including a medium or hard mission, to earn a topic badge.</p></div>}</section>}
            </div>

            {submitted > 0 && <section className={styles.panel}>
              <h2>Submitted answers</h2>
              <p className={styles.muted}>{comp.multi_stage ? 'Solved stages are complete. Retry an unsolved stage to continue the story.' : 'Submitted missions are locked.'} You can check your points and retry unavailable explanation grading here.</p>
              {part.items.filter(item => item.submitted).map(item => <div key={item.key}>
                <h3>{item.title}</h3>
                {item.explanation_grade ? <ExplanationGradePanel grade={item.explanation_grade} answerScore={item.answer_score} onRetry={() => void retryGrade(item)} busy={retryingGrade !== null} /> : <p>Answer points: {item.answer_score.total_score}/{item.points}. Grading is pending.</p>}
                {item.can_retry && <button className="btn btn-brand" disabled={busy || !comp.open} onClick={() => void retryStage(item)}>Retry stage {item.stage}</button>}
              </div>)}
            </section>}
            {comp.leaderboard.enabled && <section className={styles.panel}>
              <div className={styles.between}><h2>Leaderboard</h2><span className={styles.muted}>Updated {new Date(comp.leaderboard.updated_at).toLocaleTimeString()}</span></div>
              <p className={styles.muted}>Answer points in your class. Your row is highlighted.</p>
              {comp.leaderboard.rows.length ? <div className={styles.tableWrap}><table className={styles.table}><caption className={styles.srOnly}>Class leaderboard ranked by answer points</caption><thead><tr><th scope="col">Rank</th><th scope="col">Engineer</th><th scope="col">Points</th>{comp.time_tiebreak && <th scope="col">Time to latest restoration</th>}</tr></thead><tbody>{comp.leaderboard.rows.map(row => <tr key={row.alias} className={row.is_you ? styles.yourRow : undefined}><td>{row.rank}</td><td>{row.alias}{row.is_you ? ' (you)' : ''}</td><td>{row.points}</td>{comp.time_tiebreak && <td>{elapsed(row.elapsed_seconds)}</td>}</tr>)}</tbody></table></div> : <p className={styles.notice}>No class results are available yet.</p>}
              <details className={styles.component}><summary>How ranking works</summary><p className={styles.muted}>{comp.time_tiebreak ? 'Equal points are ranked by time from joining to the first successful submission for the most recently restored mission. Judging delays do not add time.' : 'Equal points share a rank.'} Participation is based on submitted answers and does not depend on your rank.</p></details>
            </section>}
            {part.participation_complete && !comp.practice && <OptionalSurvey sessionId={part.id} />}
          </div>
        </Tabs.Panel>

        <Tabs.Panel value="missions" pt="lg">
          <div className={styles.stack}>
            <div><h2>{comp.multi_stage ? 'Story stages' : 'Rescue missions'}</h2><p className={styles.muted}>{comp.multi_stage ? 'Work through the stages in order. Submit a successful repair to unlock the next part of the story.' : 'Choose any mission. Your draft is saved as you work; submit your answer to record participation.'}</p></div>
            <ol className={styles.missionSteps} aria-label="Mission workflow"><li><strong>1. Inspect</strong><span>Read the complaint, SQL and records.</span></li><li><strong>2. Repair</strong><span>Review the query and test your changes.</span></li><li><strong>3. Submit</strong><span>Explain your answer and submit it.</span></li></ol>
            <div className={styles.missionToolbar}>
              <label className={styles.field}>Search missions<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search by title or difficulty" /></label>
              <label className={styles.field}>Mission status<select value={filter} onChange={event => view('missions', event.target.value as MissionFilter, true)}><option value="all">All missions</option><option value="required">Answer needed</option><option value="submitted">Answer submitted</option><option value="restored">Feature restored</option></select></label>
            </div>
            <p className={styles.muted} role="status">Showing {visibleMissions.length} of {total} missions</p>
            <div className={styles.grid}>{visibleMissions.map(item => <article className={`${styles.panel} ${styles.missionCard}`} key={item.key} data-locked={!!item.locked} aria-label={comp.multi_stage ? `Stage ${item.stage}` : undefined}>
              <div className={styles.between}><span className={styles.pill} data-difficulty={item.difficulty}>{item.difficulty}</span><span className={styles.muted}>{item.points} points</span></div>
              {comp.multi_stage && <span className={styles.eyebrow}>Stage {item.stage} of {total}</span>}
              <h3>{item.title}</h3>
              <span className={styles.missionStatus} data-restored={!!item.restored}>{item.locked ? <IconLock size={16} aria-hidden="true" /> : item.restored && <IconCircleCheck size={16} aria-hidden="true" />}{item.locked ? 'Locked' : item.restored ? 'Feature restored · Answer submitted' : item.submitted ? 'Answer submitted · Repair unresolved' : 'Answer needed'}</span>
              <p className={styles.muted}>{item.locked ? 'Solve the previous stages to unlock this part of the story.' : comp.multi_stage && item.submitted ? item.can_retry ? 'This stage is not solved yet. Retry it to repair the query and continue.' : item.restored ? 'Stage solved. View your points and explanation grade on the Dashboard.' : 'Judgement is pending. The next stage opens after this stage is solved.' : item.submitted ? 'Your answer is final. View your points and explanation grade on the Dashboard.' : 'Inspect the problem and submit your answer.'}</p>
              {!item.submitted && !item.locked && <Link className={`btn ${!comp.open ? 'btn-secondary' : 'btn-brand'}`} href={`/student/competitions/${id}/incidents/${encodeURIComponent(item.key)}`}>{!comp.open ? 'View mission' : comp.multi_stage ? 'Open stage' : 'Open mission'}<IconArrowRight size={16} aria-hidden="true" /></Link>}
              {item.can_retry && <button className="btn btn-brand" disabled={busy || !comp.open} onClick={() => void retryStage(item)}>Retry stage {item.stage}</button>}
            </article>)}</div>
            {!visibleMissions.length && <div className={styles.panel}><h3>{total ? 'No missions match your filters' : 'No missions available'}</h3><p className={styles.muted}>{total ? 'Try another title or show all mission statuses.' : 'Your instructor has not added any missions to this competition.'}</p>{total > 0 && <button className="btn btn-secondary" onClick={() => showMissions()}>Clear filters</button>}</div>}
          </div>
        </Tabs.Panel>
      </Tabs>}
    </>}
  </>;
}
