'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Menu, Modal } from '@mantine/core';
import { IconArrowUp, IconCheck, IconChevronDown, IconDatabase, IconEdit, IconEyeOff, IconFileUpload, IconPlus, IconRefresh, IconSearch, IconTrash, IconX } from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { competitionService } from '@/services/competition.service';
import { questionService } from '@/services/question.service';
import { queryKeys } from '@/services/query-keys';
import { getApiErrorMessage } from '@/utils/api-error';
import { ProtectedRoute } from '@/components/common/ProtectedRoute';
import { DashboardLayout } from '@/components/common/DashboardLayout';
import { UserRole } from '@/types/user.types';
import { ErrorNotice } from '@/components/competition/CompetitionUI';
import styles from '@/components/competition/Competition.module.css';
import managementStyles from './page.module.css';

const incidentStatuses: Record<string, string> = { draft: 'Draft', validated: 'Validated', needs_review: 'Needs review', approved: 'Approved' };

export default function AdminCompetitions() {
  const { isStaff } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState('competitions');
  const [createOpened, setCreateOpened] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'incident' | 'competition'; id: number | 'all'; title: string; count?: number } | null>(null);
  const [search, setSearch] = useState('');
  const [difficulty, setDifficulty] = useState('all');
  const [status, setStatus] = useState('all');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [origin, setOrigin] = useState<'bank' | 'imported' | 'scratch'>('bank');
  const [questionId, setQuestionId] = useState('');
  const [sourceId, setSourceId] = useState('');
  const [complaint, setComplaint] = useState('Application users report that expected records have disappeared from the report.');
  const [rules, setRules] = useState('Describe which records must be retained, how duplicate matches are handled, and what the application should display.');
  const [authorised, setAuthorised] = useState(false);
  const creatingIncident = createOpened;
  const competitions = useQuery({ queryKey: ['adminCompetitions'], queryFn: competitionService.adminList, enabled: isStaff, staleTime: 0, refetchOnMount: true });
  const incidents = useQuery({ queryKey: queryKeys.competitionIncidents, queryFn: competitionService.incidents, enabled: isStaff, staleTime: 0, refetchOnMount: true });
  const sources = useQuery({ queryKey: queryKeys.competitionSources, queryFn: competitionService.sources, enabled: isStaff && creatingIncident && origin !== 'scratch', staleTime: 0, refetchOnMount: true });
  const questions = useQuery({ queryKey: ['competitionBankQuestions'], queryFn: () => questionService.getQuestions(), enabled: isStaff && creatingIncident && origin === 'bank', staleTime: 0, refetchOnMount: true });

  async function setIncidentApproval(id: number, approved: boolean) {
    if (busy) return;
    setBusy(`${approved ? 'approve' : 'unapprove'}:${id}`); setError(''); setNotice('');
    try {
      if (!approved) {
        await competitionService.unapprove(id);
        setNotice('Incident unapproved. Existing competition versions are preserved.');
        return;
      }
      const validation = await competitionService.validate(id);
      if (!validation.valid) throw new Error(`Validation found issues. ${validation.errors.join(' ')} Open the incident to review and correct its definition.`);
      const version = await competitionService.approve(id);
      setNotice(`Incident approved as version v${version.version_id}. It is now available in the competition builder.`);
    } catch (err) { setError(getApiErrorMessage(err)); }
    finally {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.competitionIncidents }),
        queryClient.invalidateQueries({ queryKey: queryKeys.competitionIncident(id) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.competitionVersions }),
      ]);
      setBusy('');
    }
  }

  async function setCompetitionPublication(id: number, published: boolean) {
    if (busy) return;
    setBusy(`${published ? 'publish' : 'unpublish'}:${id}`); setError(''); setNotice('');
    try {
      const saved = await (published ? competitionService.publish(id) : competitionService.unpublish(id));
      queryClient.setQueryData(['adminCompetition', id], saved);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['adminCompetitions'] }),
        queryClient.invalidateQueries({ queryKey: ['studentCompetitions'] }),
        queryClient.invalidateQueries({ queryKey: ['competition', id] }),
      ]);
      setNotice(published ? 'Competition published with frozen incident versions.' : 'Competition unpublished. Student work is retained for republishing.');
    } catch (err) { setError(getApiErrorMessage(err)); }
    finally { setBusy(''); }
  }

  async function deleteItem() {
    if (!deleteTarget || busy) return;
    const target = deleteTarget;
    const all = target.id === 'all';
    setBusy('delete'); setError(''); setNotice('');
    try {
      let deletedCount = 1;
      if (target.kind === 'incident') {
        if (target.id === 'all') deletedCount = (await competitionService.deleteAllIncidents()).deleted_count;
        else await competitionService.deleteIncident(target.id);
        queryClient.removeQueries({ queryKey: target.id === 'all' ? ['adminCompetitionIncident'] : queryKeys.competitionIncident(target.id) });
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: queryKeys.competitionIncidents }),
          queryClient.invalidateQueries({ queryKey: queryKeys.competitionVersions }),
        ]);
      } else {
        if (target.id === 'all') deletedCount = (await competitionService.deleteAllCompetitions()).deleted_count;
        else await competitionService.deleteCompetition(target.id);
        queryClient.removeQueries({ queryKey: all ? ['adminCompetition'] : ['adminCompetition', target.id] });
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['adminCompetitions'] }),
          queryClient.invalidateQueries({ queryKey: ['studentCompetitions'] }),
          queryClient.invalidateQueries({ queryKey: all ? ['competition'] : ['competition', target.id] }),
        ]);
      }
      setNotice(all ? `${deletedCount} ${target.kind}${deletedCount === 1 ? '' : 's'} deleted.` : `${target.kind === 'incident' ? 'Incident' : 'Competition'} deleted.`);
    } catch (err) { setError(getApiErrorMessage(err)); }
    finally { setDeleteTarget(null); setBusy(''); }
  }

  async function action(kind: 'create' | 'file', file?: File) {
    if (busy) return;
    setBusy(kind); setError(''); setNotice('');
    try {
      if (kind === 'file' && file) {
        if (file.size > 12_000_000) throw new Error('Split source files larger than 12 MB into smaller batches.');
        const entries: unknown = JSON.parse(await file.text());
        if (!Array.isArray(entries) || entries.length > 400 || entries.some(entry => !entry || typeof entry !== 'object' || Array.isArray(entry))) throw new Error('Upload a JSON array of at most 400 source objects.');
        let firstEligible: number | undefined;
        for (let i = 0; i < entries.length; i += 10) {
          const imported = await competitionService.importSources(entries.slice(i, i + 10) as Record<string, unknown>[], false);
          firstEligible ??= imported.find(source => source.eligible)?.id;
        }
        await sources.refetch();
        setOrigin('imported'); setAuthorised(false);
        if (firstEligible !== undefined) setSourceId(String(firstEligible));
        setNotice(`${entries.length} source entries processed. Choose an eligible uploaded source and create a draft to edit the incident and introduce a fault.`);
        return;
      }
      if (origin === 'scratch') {
        router.push('/admin/competitions/incidents/new');
        return;
      }
      if (!authorised) throw new Error('Confirm permission to use the selected exercise before creating an incident.');
      if (origin === 'bank' && !questionId) throw new Error('Choose a SQL question from the question bank.');
      if (origin === 'imported' && !sourceId) throw new Error('Choose an eligible imported source.');
      const source = origin === 'bank'
        ? await competitionService.importQuestion(Number(questionId))
        : await competitionService.source(Number(sourceId));
      await queryClient.invalidateQueries({ queryKey: queryKeys.competitionSources });
      if (!source.eligible) throw new Error(`This exercise needs review before a fault can be added. ${source.diagnostics.join(' ')}`);
      const savedSource = await competitionService.authorise(source.id);
      queryClient.setQueryData(queryKeys.competitionSource(source.id), savedSource);
      const incident = await competitionService.adapt(source.id, complaint, rules);
      await queryClient.invalidateQueries({ queryKey: queryKeys.competitionIncidents });
      router.push(`/admin/competitions/incidents/${incident.id}`);
    } catch (err) { setError(getApiErrorMessage(err)); }
    finally { setBusy(''); }
  }

  const showingIncidents = tab === 'incidents';
  const activeQuery = showingIncidents ? incidents : competitions;
  const practice = competitions.data?.find(comp => comp.config.practice);
  const filteredCompetitions = (competitions.data ?? []).filter(comp => comp.title.toLowerCase().includes(search.toLowerCase()) && (status === 'all' || (comp.published ? 'published' : 'draft') === status));
  const filteredIncidents = (incidents.data ?? []).filter(incident => incident.title.toLowerCase().includes(search.toLowerCase()) && (difficulty === 'all' || incident.difficulty === difficulty) && (status === 'all' || incident.status === status));
  const filteredCount = showingIncidents ? filteredIncidents.length : filteredCompetitions.length;
  const totalCount = showingIncidents ? incidents.data?.length ?? 0 : competitions.data?.length ?? 0;

  return <ProtectedRoute allowedRoles={[UserRole.STAFF, UserRole.ADMIN]}><DashboardLayout>
    <div className={managementStyles.layout}>
      <nav className={managementStyles.sidebar} aria-label="Competition management sections">
        <span className={managementStyles.sidebarLabel}>Management</span>
        {['competitions', 'incidents'].map(value => <button key={value} className={managementStyles.category} aria-pressed={tab === value} disabled={!!busy} onClick={() => { setTab(value); setSearch(''); setDifficulty('all'); setStatus('all'); setError(''); setNotice(''); }}>
          <span>{value === 'incidents' ? 'Incident Management' : 'Competitions'}</span>
          <span className={managementStyles.count} aria-hidden="true">{value === 'incidents' ? incidents.data?.length ?? 0 : competitions.data?.length ?? 0}</span>
        </button>)}
      </nav>
      <div className={managementStyles.content}>
        {!showingIncidents && practice && <section className={styles.practiceCard} aria-label="Manage practice competition"><div><span className={styles.eyebrow}>All students | 3 Easy questions | Unlimited attempts</span><h2>{practice.title}</h2><p>Edit the practice questions and competition details. Changes apply when students start a new attempt.</p></div><Link className="btn btn-brand" href={`/admin/competitions/${practice.id}`}>Edit practice competition</Link></section>}
        <div className={`page-head ${managementStyles.pageHead}`}>
          <div><h2>{showingIncidents ? 'Incident Management' : 'Competitions'}</h2><p>{showingIncidents ? 'Create, review and approve incidents for your competitions.' : 'Create, publish and manage your Database Rescue competitions.'}</p></div>
          <div className="button-row">
            {!showingIncidents && <Link className="btn btn-secondary" href="/admin/competitions/new?mode=practice"><IconPlus size={16} />Create practice competition</Link>}
            {!showingIncidents && <Link className="btn btn-secondary" href="/admin/competitions/new?mode=multi-stage"><IconPlus size={16} />Create multi-stage competition</Link>}
            <button className="btn btn-secondary" disabled={activeQuery.isFetching || !!busy} title="Reload latest data from the server" onClick={() => { setError(''); void activeQuery.refetch(); }}><IconRefresh size={15} />{activeQuery.isFetching ? 'Refreshing…' : 'Refresh'}</button>
            <button className="btn btn-danger" disabled={!!busy || activeQuery.isFetching || !!activeQuery.error || totalCount === 0} onClick={() => setDeleteTarget({ kind: showingIncidents ? 'incident' : 'competition', id: 'all', title: showingIncidents ? 'all incidents' : 'all competitions', count: totalCount })}><IconTrash size={15} />{showingIncidents ? 'Delete all incidents' : 'Delete all competitions'}</button>
            {showingIncidents ? <Menu shadow="md" position="bottom-end" withinPortal>
              <Menu.Target><button className="btn btn-brand" disabled={!!busy}><IconPlus size={16} />Create Incident<IconChevronDown size={14} /></button></Menu.Target>
              <Menu.Dropdown>
                <Menu.Item leftSection={<IconDatabase size={16} />} onClick={() => { setOrigin('bank'); setAuthorised(false); setError(''); setNotice(''); setCreateOpened(true); }}>Question bank</Menu.Item>
                <Menu.Item leftSection={<IconFileUpload size={16} />} onClick={() => { setOrigin('imported'); setAuthorised(false); setError(''); setNotice(''); setCreateOpened(true); }}>Uploaded or previously imported sources</Menu.Item>
                <Menu.Item leftSection={<IconPlus size={16} />} onClick={() => router.push('/admin/competitions/incidents/new')}>Create from scratch</Menu.Item>
              </Menu.Dropdown>
            </Menu> : <Link className="btn btn-brand" href="/admin/competitions/new"><IconPlus size={16} />Create Competition</Link>}
          </div>
        </div>
        <div className="filters" style={{ marginBottom: 18 }}>
          <div className={managementStyles.search}>
            <IconSearch size={15} aria-hidden="true" />
            <input className="da-input" type="search" aria-label={showingIncidents ? 'Search incidents' : 'Search competitions'} placeholder={showingIncidents ? 'Search incidents...' : 'Search competitions...'} value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          {showingIncidents && <select className="da-select" aria-label="Difficulty" value={difficulty} onChange={e => setDifficulty(e.target.value)}><option value="all">All difficulties</option><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select>}
          <select className="da-select" aria-label="Status" value={status} onChange={e => setStatus(e.target.value)}><option value="all">All statuses</option>{Object.entries(showingIncidents ? incidentStatuses : { draft: 'Draft', published: 'Published' }).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select>
        </div>
        {!creatingIncident && <>
          {(error || activeQuery.error) && <div className="da-alert alert-error" role="alert"><strong>Error</strong><span>{error || getApiErrorMessage(activeQuery.error)}</span></div>}
          {notice && <div className="da-alert alert-success" role="status">{notice}</div>}
        </>}
        {activeQuery.isLoading && <div className="loading-center"><div className="spinner" /><span>Loading {showingIncidents ? 'incidents' : 'competitions'}…</span></div>}
        {!activeQuery.isLoading && activeQuery.data && <>
          {filteredCount === 0 ? <div className="da-alert alert-info"><strong>{showingIncidents ? 'No Incidents' : 'No Competitions'}</strong><span>{totalCount === 0 ? showingIncidents ? 'Create an incident to start building your library.' : 'Create incidents and approve their versions, then assemble a competition.' : 'No results found matching the selected filters.'}</span></div> : <div className="table-wrap">
            {showingIncidents ? <table className="da-table" aria-label="Incidents">
              <thead><tr><th>Title</th><th>Topic</th><th>Difficulty</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>{filteredIncidents.map(incident => <tr key={incident.id}>
                <td className={managementStyles.title}>{incident.title}</td><td><span className="badge badge-info">{incident.topic}</span></td>
                <td><span className={`badge ${incident.difficulty}`}>{incident.difficulty.charAt(0).toUpperCase() + incident.difficulty.slice(1)}</span></td>
                <td><span className={`badge ${incident.status === 'approved' ? 'badge-success' : incident.status === 'validated' ? 'badge-info' : 'badge-warn'}`}>{incidentStatuses[incident.status] ?? incident.status}</span></td>
                <td><div className="actions">
                  <button className={`icon-btn ${incident.status === 'approved' ? managementStyles.withdrawAction : managementStyles.approveAction}`} title={incident.status === 'approved' ? 'Unapprove incident' : 'Approve incident'} aria-label={`${incident.status === 'approved' ? 'Unapprove' : 'Approve'} ${incident.title}`} disabled={!!busy} onClick={() => void setIncidentApproval(incident.id, incident.status !== 'approved')}>{incident.status === 'approved' ? <IconX size={15} /> : <IconCheck size={15} />}</button>
                  <Link className={`icon-btn ${managementStyles.editAction}`} title="Review incident" aria-label={`Review ${incident.title}`} href={`/admin/competitions/incidents/${incident.id}`}><IconEdit size={15} /></Link>
                  <button className={`icon-btn ${managementStyles.deleteAction}`} title="Delete" aria-label={`Delete ${incident.title}`} disabled={!!busy} onClick={() => setDeleteTarget({ kind: 'incident', id: incident.id, title: incident.title })}><IconTrash size={15} /></button>
                </div></td>
              </tr>)}</tbody>
            </table> : <table className="da-table" aria-label="Competitions">
              <thead><tr><th>Title</th><th>Topic</th><th>Incidents</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>{filteredCompetitions.map(comp => <tr key={comp.id}>
                <td><div className={managementStyles.title}>{comp.title}{comp.config.practice && <span className="badge badge-info">Practice | Unlimited</span>}</div><div className={managementStyles.description}>{comp.description}</div></td><td><span className="badge badge-info">{comp.topic}</span></td><td>{comp.config.missions.length}</td>
                <td><span className={`badge ${comp.published ? 'badge-success' : 'badge-warn'}`} title={comp.published ? 'Published content and incident versions are frozen' : undefined}>{comp.published ? 'Published' : 'Draft'}</span></td>
                <td><div className="actions">
                  <button className={`icon-btn ${comp.published ? managementStyles.withdrawAction : managementStyles.approveAction}`} title={comp.published ? 'Unpublish competition' : 'Publish competition'} aria-label={`${comp.published ? 'Unpublish' : 'Publish'} ${comp.title}`} disabled={!!busy} onClick={() => void setCompetitionPublication(comp.id, !comp.published)}>{comp.published ? <IconEyeOff size={15} /> : <IconArrowUp size={15} />}</button>
                  <Link className={`icon-btn ${managementStyles.editAction}`} title="Manage competition" aria-label={`Manage ${comp.title}`} href={`/admin/competitions/${comp.id}`}><IconEdit size={15} /></Link>
                  <button className={`icon-btn ${managementStyles.deleteAction}`} title="Delete" aria-label={`Delete ${comp.title}`} disabled={!!busy} onClick={() => setDeleteTarget({ kind: 'competition', id: comp.id, title: comp.title })}><IconTrash size={15} /></button>
                </div></td>
              </tr>)}</tbody>
            </table>}
          </div>}
          <p className={managementStyles.summary}>{filteredCount} of {totalCount} {showingIncidents ? 'incidents' : 'competitions'}</p>
        </>}
        {busy.startsWith('approve:') && <p role="status" className={styles.muted}>Validating and approving incident…</p>}
        {busy.startsWith('publish:') && <p role="status" className={styles.muted}>Publishing competition…</p>}
        {busy.startsWith('unapprove:') && <p role="status" className={styles.muted}>Unapproving incident…</p>}
        {busy.startsWith('unpublish:') && <p role="status" className={styles.muted}>Unpublishing competition…</p>}
      </div>
    </div>
    <Modal opened={deleteTarget !== null} onClose={() => { if (!busy) setDeleteTarget(null); }} title={deleteTarget?.id === 'all' ? `Delete All ${deleteTarget.kind === 'incident' ? 'Incidents' : 'Competitions'}` : `Delete ${deleteTarget?.kind === 'incident' ? 'Incident' : 'Competition'}`} centered closeOnClickOutside={!busy} closeOnEscape={!busy} withCloseButton={!busy}>
      <p>Are you sure you want to delete <strong>{deleteTarget?.title}</strong>{deleteTarget?.id === 'all' ? ` (${deleteTarget.count} items)` : ''}? This action cannot be undone.</p>
      {deleteTarget?.id === 'all' && <p>This includes all {deleteTarget.kind === 'incident' ? 'incidents, including drafts and approved incidents' : 'competitions, including drafts and published competitions'}, even those hidden by your current filters.</p>}
      <p className={styles.muted}>{deleteTarget?.kind === 'incident' ? 'Existing competition versions and student work will be preserved.' : `${deleteTarget?.id === 'all' ? 'All competitions' : 'The competition'} will be removed from student access. Recorded participation will be retained.`}</p>
      <div className="button-row" style={{ justifyContent: 'flex-end' }}>
        <button className="btn btn-secondary" disabled={!!busy} onClick={() => setDeleteTarget(null)}>Cancel</button>
        <button className="btn btn-danger" disabled={!!busy} onClick={() => void deleteItem()}>{busy === 'delete' ? 'Deleting…' : 'Delete'}</button>
      </div>
    </Modal>
    <Modal opened={createOpened} onClose={() => { if (!busy) { setCreateOpened(false); setError(''); setNotice(''); } }} title="Create Incident" size="xl" closeOnClickOutside={!busy} closeOnEscape={!busy} withCloseButton={!busy}>
      <div className={styles.stack}>
      <section className={styles.panel}>
        <h2>Create an incident</h2>
        <p className={styles.muted}>Start from an existing SQL question or write your own incident. Review and approve the resulting draft before adding it to a competition.</p>
        <fieldset disabled={!!busy} style={{ border: 0, padding: 0 }}>
          <legend style={{ fontWeight: 650, marginBottom: 8 }}>How would you like to start?</legend>
          <div className={styles.row}>
            <label className={styles.row}><input type="radio" name="origin" checked={origin === 'bank'} onChange={() => { setOrigin('bank'); setAuthorised(false); setError(''); }} /> Question bank</label>
            <label className={styles.row}><input type="radio" name="origin" checked={origin === 'imported'} onChange={() => { setOrigin('imported'); setAuthorised(false); setError(''); }} /> Uploaded or previously imported sources</label>
            <label className={styles.row}><input type="radio" name="origin" checked={origin === 'scratch'} onChange={() => { setOrigin('scratch'); setAuthorised(false); setError(''); setNotice(''); }} /> Create from scratch</label>
          </div>
        </fieldset>
        {origin === 'imported' && <details className={styles.panel}><summary style={{ cursor: 'pointer', fontWeight: 650 }}>Upload extracted SQL questions (optional)</summary><p className={styles.muted}>Use this when exercises are in a JSON file instead of the application database. Upload a JSON array of at most 400 question entries.</p><label className={styles.field}>Source JSON file<input type="file" accept="application/json,.json" disabled={!!busy} onChange={e => { const file = e.target.files?.[0]; if (file) void action('file', file); e.target.value = ''; }} /></label>{busy === 'file' && <p role="status">Importing source questions…</p>}</details>}
        {origin === 'scratch' ? <p className={styles.muted}>Open the editor with an editable example, then define your own schema, faulty SQL, reference SQL, datasets and expected outputs.</p> : <>
          <p className={styles.muted}>Choose a question. The original exercise is copied automatically so your changes do not alter the question bank. Introduce a fault in the draft editor, manually or using an optional template.</p>
          {origin === 'bank' ? <>
            <label className={styles.field}>SQL question<select disabled={!!busy || questions.isPending || !!questions.error} value={questionId} onChange={e => { setQuestionId(e.target.value); setAuthorised(false); setError(''); }}><option value="">Choose a bank question</option>{questions.data?.map(question => <option key={question.id} value={question.id}>{question.title} · {question.difficulty}</option>)}</select></label>
            {questions.isPending && <p role="status">Loading the question bank…</p>}
            {questions.error && <div className={styles.notice}>The question bank is unavailable from this backend. The lightweight demo supports uploaded sources; the full application backend provides the database question bank. <button className="btn btn-secondary" onClick={() => void questions.refetch()}>Retry loading questions</button></div>}
            {questions.data?.length === 0 && <p className={styles.notice}>The question bank on this backend is empty. Select Uploaded or previously imported sources to upload extracted questions.</p>}
          </> : <>
            <label className={styles.field}>Imported source<select disabled={!!busy || sources.isPending} value={sourceId} onChange={e => { setSourceId(e.target.value); setAuthorised(false); setError(''); }}><option value="">Choose an eligible source</option>{sources.data?.map(source => <option key={source.id} value={source.id} disabled={!source.eligible}>{source.external_id} · {source.title}{source.eligible ? '' : ' (needs review)'}</option>)}</select></label>
            <ErrorNotice message={sources.error ? getApiErrorMessage(sources.error) : ''} />
          </>}
          <label className={styles.field}>Application complaint<textarea disabled={!!busy} value={complaint} onChange={e => setComplaint(e.target.value)} /></label>
          <label className={styles.field}>Required application behaviour<textarea disabled={!!busy} value={rules} onChange={e => setRules(e.target.value)} /></label>
          <label className={styles.row}><input type="checkbox" disabled={!!busy} checked={authorised} onChange={e => { setAuthorised(e.target.checked); setError(''); }} /> I confirm permission to use the selected exercise.</label>
        </>}
        <ErrorNotice message={error} />
        {notice && <div className={styles.success} role="status">{notice}</div>}
        <button className="btn btn-brand" disabled={!!busy} onClick={() => void action('create')}>{busy === 'create' ? 'Creating incident…' : 'Create incident draft'}</button>
        {origin !== 'scratch' && <p className={styles.muted}>In the draft editor, introduce a fault, author distinct hidden datasets and confirm expected outputs before approval.</p>}
      </section>
      {origin !== 'scratch' && <>
        <details className={styles.panel}><summary style={{ cursor: 'pointer', fontWeight: 650 }}>Source import diagnostics</summary><ErrorNotice message={sources.error ? getApiErrorMessage(sources.error) : ''} />{sources.data?.map(source => <details className={styles.component} key={source.id}><summary>{source.external_id} · {source.title} — {source.eligible ? 'Can be adapted' : 'Needs review'}</summary><p>{source.diagnostics.join('\n')}</p><p className={styles.muted}>{source.authorised ? 'Source permission confirmed' : 'Source permission has not been recorded'}</p></details>)}</details>
      </>}
    </div>
    </Modal>
  </DashboardLayout></ProtectedRoute>;
}
