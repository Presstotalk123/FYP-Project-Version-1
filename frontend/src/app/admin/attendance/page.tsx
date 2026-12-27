'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import { ProtectedRoute } from '@/components/common/ProtectedRoute';
import { DashboardLayout } from '@/components/common/DashboardLayout';
import { IconSearch } from '@tabler/icons-react';
import { Pager, usePagedRows } from '@/components/common/Pager';
import { UploadSessionModal } from '@/components/attendance/UploadSessionModal';
import { AttendanceTableView } from '@/components/attendance/AttendanceTableView';
import { formatSessionDate } from '@/components/attendance/attendance-format';
import { errorDetail } from '@/components/quests/quest-format';
import { UserRole } from '@/types/user.types';
import { attendanceService } from '@/services/attendance.service';
import { assessmentService } from '@/services/assessment.service';
import { queryKeys } from '@/services/query-keys';
import type { TutorialSessionSummary } from '@/types/attendance.types';

/* ── SVG icons (as on the Quests page) ── */
const IconUpload = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>
  </svg>
);
const IconRefresh = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/>
    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
  </svg>
);
const IconEdit = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
  </svg>
);
const IconTrash = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="3 6 5 6 21 6"/>
    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
    <path d="M10 11v6"/><path d="M14 11v6"/>
    <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
  </svg>
);

type Tab = 'sessions' | 'table';

type SessionSortKey = 'week' | 'group' | 'title' | 'date' | 'status' | 'in_file' | 'present';

const SESSION_COLUMNS: { key: SessionSortKey; label: string }[] = [
  { key: 'week', label: 'Week' },
  { key: 'group', label: 'Group' },
  { key: 'title', label: 'Title' },
  { key: 'date', label: 'Date' },
  { key: 'status', label: 'Status' },
  { key: 'in_file', label: 'In file' },
  { key: 'present', label: 'Present' },
];

// The value a column sorts by. null means "empty" and always sorts last.
const sessionSortValue = (s: TutorialSessionSummary, key: SessionSortKey): string | number | null => {
  switch (key) {
    case 'week': return s.week;
    case 'group': return s.class_group.toLowerCase();
    case 'title': return s.title ? s.title.toLowerCase() : null;
    case 'date': return s.session_date; // "YYYY-MM-DD" compares fine as a string
    case 'status': return s.status;
    case 'in_file': return s.in_file_count;
    case 'present': return s.present_count;
  }
};

export default function AdminAttendancePage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>('sessions');
  const [group, setGroup] = useState('');
  const [uploading, setUploading] = useState(false);
  const [sessionToDelete, setSessionToDelete] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);

  const groupsQuery = useQuery({ queryKey: queryKeys.questClassGroups, queryFn: () => assessmentService.getAllClassGroups() });
  const groups = groupsQuery.data ?? [];
  const sessionsQuery = useQuery({ queryKey: queryKeys.attendanceSessions, queryFn: () => attendanceService.listSessions() });
  const sessions = sessionsQuery.data ?? [];
  const inGroup = group ? sessions.filter((s) => s.class_group === group) : sessions;

  // Sessions search (title, group or week, e.g. "W3") and column sort, as on an
  // assessment's student list. sort: null = the server's order.
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<{ key: SessionSortKey; dir: 'asc' | 'desc' } | null>(null);
  // Click cycle: ascending → descending → back to the default order.
  const toggleSort = (key: SessionSortKey) =>
    setSort((s) => {
      if (!s || s.key !== key) return { key, dir: 'asc' };
      if (s.dir === 'asc') return { key, dir: 'desc' };
      return null;
    });
  const q = search.trim().toLowerCase();
  const filtered = q
    ? inGroup.filter((s) =>
        `w${s.week}` === q ||
        s.class_group.toLowerCase().includes(q) ||
        (s.title ?? '').toLowerCase().includes(q))
    : inGroup;
  // Empty values always sort last, regardless of direction.
  const shown =
    sort === null
      ? filtered
      : [...filtered].sort((a, b) => {
          const va = sessionSortValue(a, sort.key);
          const vb = sessionSortValue(b, sort.key);
          if (va == null && vb == null) return 0;
          if (va == null) return 1;
          if (vb == null) return -1;
          const cmp =
            typeof va === 'number' && typeof vb === 'number'
              ? va - vb
              : String(va).localeCompare(String(vb), undefined, { numeric: true });
          return sort.dir === 'desc' ? -cmp : cmp;
        });
  const paged = usePagedRows(shown, `${group}|${q}|${sort?.key ?? ''}|${sort?.dir ?? ''}`);

  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.attendanceSessions }),
        queryClient.invalidateQueries({ queryKey: ['attendanceTable'] }),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  const handleDelete = async () => {
    if (sessionToDelete === null) return;
    setDeleting(true);
    try {
      await attendanceService.remove(sessionToDelete);
      notifications.show({ title: 'Success', message: 'Session deleted', color: 'green' });
      setSessionToDelete(null);
      queryClient.invalidateQueries({ queryKey: queryKeys.attendanceSessions });
      queryClient.invalidateQueries({ queryKey: ['attendanceTable'] });
    } catch (err) {
      notifications.show({ title: 'Error', message: errorDetail(err, 'Failed to delete the session'), color: 'red' });
    } finally {
      setDeleting(false);
    }
  };

  const sessionBeingDeleted = sessions.find((s) => s.id === sessionToDelete);

  return (
    <ProtectedRoute allowedRoles={[UserRole.STAFF, UserRole.ADMIN]}>
      <DashboardLayout>
        <div className="page-head">
          <div>
            <h2>Attendance</h2>
            <p>Tutorial attendance from Wooclap results. Everyone listed in a week&apos;s file counts as present.</p>
          </div>
          <div className="button-row">
            <button className="btn btn-secondary" onClick={refresh} disabled={refreshing} title="Reload latest data from the server">
              <IconRefresh />
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>
            <button className="btn btn-brand" onClick={() => setUploading(true)}>
              <IconUpload />
              Upload Results
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', marginBottom: 12 }}>
          <div className="tabs" style={{ marginBottom: 0 }}>
            <button className={`tab${tab === 'sessions' ? ' active' : ''}`} onClick={() => setTab('sessions')}>Sessions</button>
            <button className={`tab${tab === 'table' ? ' active' : ''}`} onClick={() => setTab('table')}>Attendance table</button>
          </div>
          <select className="da-select" aria-label="Tutorial group" value={group}
            onChange={(e) => setGroup(e.target.value)} style={{ width: 200 }}>
            <option value="">All groups</option>
            {groups.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </div>

        {tab === 'sessions' && (
          <>
            {sessionsQuery.isLoading && (
              <div className="loading-center">
                <div className="spinner" />
                <span>Loading sessions…</span>
              </div>
            )}

            {sessionsQuery.error && (
              <div className="da-alert alert-error" role="alert">
                <strong>Error</strong>
                <span>{errorDetail(sessionsQuery.error, 'Failed to load sessions')}</span>
              </div>
            )}

            {!sessionsQuery.isLoading && !sessionsQuery.error && inGroup.length === 0 && (
              <div className="da-alert alert-info">
                <strong>No Sessions</strong>
                <span>No Wooclap results uploaded{group ? ` for ${group}` : ''} yet. Click Upload Results to add a week.</span>
              </div>
            )}

            {!sessionsQuery.isLoading && !sessionsQuery.error && inGroup.length > 0 && (
              <>
              <div className="filters" style={{ marginBottom: 12 }}>
                <div style={{ position: 'relative', flex: 1, maxWidth: 320, minWidth: 160 }}>
                  <span style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none', display: 'flex' }}>
                    <IconSearch size={15} aria-hidden="true" />
                  </span>
                  <input className="da-input" type="search" aria-label="Search sessions" placeholder="Search title, group or week (e.g. W3)…"
                    value={search} onChange={(e) => setSearch(e.target.value)} style={{ paddingLeft: 36, width: '100%' }} />
                </div>
              </div>
              <div className="table-wrap">
                <table className="da-table">
                  <thead>
                    <tr>
                      {SESSION_COLUMNS.map((c) => (
                        <th
                          key={c.key}
                          onClick={() => toggleSort(c.key)}
                          aria-sort={sort?.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                          style={{ cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }}
                        >
                          {c.label}
                          <span aria-hidden="true" style={{ marginLeft: 4, fontSize: 10, opacity: sort?.key === c.key ? 1 : 0.35 }}>
                            {sort?.key === c.key ? (sort.dir === 'asc' ? '▲' : '▼') : '▲▼'}
                          </span>
                        </th>
                      ))}
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.length === 0 && (
                      <tr>
                        <td colSpan={SESSION_COLUMNS.length + 1} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                          No sessions match &ldquo;{search.trim()}&rdquo;.
                        </td>
                      </tr>
                    )}
                    {paged.visible.map((s) => (
                      <tr key={s.id}>
                        <td style={{ fontWeight: 600 }}>W{s.week}</td>
                        <td>{s.class_group}</td>
                        <td>{s.title || <span style={{ color: 'var(--text-muted)' }}>—</span>}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>{formatSessionDate(s.session_date)}</td>
                        <td>
                          <span className={`badge ${s.status === 'published' ? 'badge-success' : 'neutral'}`}>
                            {s.status === 'published' ? 'Published' : 'Draft'}
                          </span>
                        </td>
                        <td>{s.in_file_count}</td>
                        <td>{s.present_count} / {s.roster_count}</td>
                        <td>
                          <div className="actions">
                            <button className="icon-btn" title="Review" onClick={() => router.push(`/admin/attendance/${s.id}`)} style={{ color: '#6366f1' }}>
                              <IconEdit />
                            </button>
                            <button className="icon-btn" title="Delete" onClick={() => setSessionToDelete(s.id)} style={{ color: '#ef4444' }}>
                              <IconTrash />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ marginTop: 12 }}><Pager paged={paged} /></div>
              </>
            )}
          </>
        )}

        {tab === 'table' && <AttendanceTableView classGroup={group} />}

        {uploading && (
          <UploadSessionModal
            groups={groups}
            sessions={sessions}
            defaultGroup={group}
            onClose={() => setUploading(false)}
            onCreated={(created) => {
              queryClient.setQueryData(queryKeys.attendanceSession(created.id), created);
              queryClient.invalidateQueries({ queryKey: queryKeys.attendanceSessions });
              router.push(`/admin/attendance/${created.id}`);
            }}
          />
        )}

        {sessionToDelete !== null && (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="del-session-title">
            <div className="modal">
              <h3 id="del-session-title">Delete Session</h3>
              <p>
                {sessionBeingDeleted ? `W${sessionBeingDeleted.week} for ${sessionBeingDeleted.class_group}` : 'This session'} and
                its attendance will be deleted, including any corrections. Students will no longer see it. You can upload the
                week again afterwards.
              </p>
              <div className="button-row" style={{ justifyContent: 'flex-end' }}>
                <button className="btn btn-secondary" onClick={() => setSessionToDelete(null)} disabled={deleting}>Cancel</button>
                <button className="btn btn-danger" onClick={handleDelete} disabled={deleting}>{deleting ? 'Deleting…' : 'Delete'}</button>
              </div>
            </div>
          </div>
        )}
      </DashboardLayout>
    </ProtectedRoute>
  );
}
