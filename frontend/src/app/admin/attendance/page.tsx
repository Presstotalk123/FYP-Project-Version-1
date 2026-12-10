'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import { ProtectedRoute } from '@/components/common/ProtectedRoute';
import { DashboardLayout } from '@/components/common/DashboardLayout';
import { UploadSessionModal } from '@/components/attendance/UploadSessionModal';
import { AttendanceTableView } from '@/components/attendance/AttendanceTableView';
import { formatSessionDate } from '@/components/attendance/attendance-format';
import { errorDetail } from '@/components/quests/quest-format';
import { UserRole } from '@/types/user.types';
import { attendanceService } from '@/services/attendance.service';
import { assessmentService } from '@/services/assessment.service';
import { queryKeys } from '@/services/query-keys';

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
  const shown = group ? sessions.filter((s) => s.class_group === group) : sessions;
  // The table is per group: fall back to the first group when "All groups" is picked.
  const tableGroup = group || groups[0] || '';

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
          <select className="da-select" aria-label="Tutorial group" value={tab === 'table' ? tableGroup : group}
            onChange={(e) => setGroup(e.target.value)} style={{ width: 200 }}>
            {tab === 'sessions' && <option value="">All groups</option>}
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

            {!sessionsQuery.isLoading && !sessionsQuery.error && shown.length === 0 && (
              <div className="da-alert alert-info">
                <strong>No Sessions</strong>
                <span>No Wooclap results uploaded{group ? ` for ${group}` : ''} yet. Click Upload Results to add a week.</span>
              </div>
            )}

            {!sessionsQuery.isLoading && !sessionsQuery.error && shown.length > 0 && (
              <div className="table-wrap">
                <table className="da-table">
                  <thead>
                    <tr>
                      <th>Week</th>
                      <th>Group</th>
                      <th>Title</th>
                      <th>Date</th>
                      <th>Status</th>
                      <th>In file</th>
                      <th>Present</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((s) => (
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
            )}
          </>
        )}

        {tab === 'table' && (
          tableGroup ? <AttendanceTableView classGroup={tableGroup} /> : (
            <div className="da-alert alert-info">
              <strong>No Groups</strong>
              <span>No tutorial groups yet.</span>
            </div>
          )
        )}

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
