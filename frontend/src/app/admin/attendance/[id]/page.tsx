'use client';

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import { ProtectedRoute } from '@/components/common/ProtectedRoute';
import { DashboardLayout } from '@/components/common/DashboardLayout';
import { formatSessionDate, sessionLabel } from '@/components/attendance/attendance-format';
import { errorDetail, formatQuestDate } from '@/components/quests/quest-format';
import { UserRole } from '@/types/user.types';
import type { AttendanceRow, TutorialSessionDetail } from '@/types/attendance.types';
import { attendanceService } from '@/services/attendance.service';
import { queryKeys } from '@/services/query-keys';

const sectionTitle: React.CSSProperties = { margin: '24px 0 4px', fontSize: 16 };
const sectionHelp: React.CSSProperties = { margin: '0 0 10px', fontSize: 13, color: 'var(--text-muted)' };

function score(r: AttendanceRow): string {
  if (r.score == null || r.max_score == null) return '—';
  return `${r.score} / ${r.max_score}`;
}

export default function AttendanceSessionPage() {
  const params = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const id = Number(params.id);
  const [busyUser, setBusyUser] = useState<number | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Always refetch on open: corrections may have been made since this was cached.
  const sessionQuery = useQuery({
    queryKey: queryKeys.attendanceSession(id),
    queryFn: () => attendanceService.getSession(id),
    refetchOnMount: 'always',
  });
  const session = sessionQuery.data;

  const saved = (detail: TutorialSessionDetail) => {
    queryClient.setQueryData(queryKeys.attendanceSession(id), detail);
    queryClient.invalidateQueries({ queryKey: queryKeys.attendanceSessions });
    queryClient.invalidateQueries({ queryKey: queryKeys.attendanceTable(detail.class_group) });
    queryClient.invalidateQueries({ queryKey: queryKeys.attendanceAllTables });
  };

  const setPresent = async (row: AttendanceRow, present: boolean) => {
    if (row.user_id == null) return;
    setBusyUser(row.user_id);
    try {
      saved(await attendanceService.setPresent(id, row.user_id, present));
    } catch (err) {
      notifications.show({ title: 'Error', message: errorDetail(err, 'Failed to update attendance'), color: 'red' });
    } finally {
      setBusyUser(null);
    }
  };

  const publish = async () => {
    setPublishing(true);
    try {
      saved(await attendanceService.publish(id));
      notifications.show({ title: 'Success', message: 'Session published', color: 'green' });
    } catch (err) {
      notifications.show({ title: 'Error', message: errorDetail(err, 'Failed to publish the session'), color: 'red' });
    } finally {
      setPublishing(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await attendanceService.remove(id);
      queryClient.invalidateQueries({ queryKey: queryKeys.attendanceSessions });
      queryClient.invalidateQueries({ queryKey: ['attendanceTable'] });
      notifications.show({ title: 'Success', message: 'Session deleted', color: 'green' });
      router.push('/admin/attendance');
    } catch (err) {
      notifications.show({ title: 'Error', message: errorDetail(err, 'Failed to delete the session'), color: 'red' });
      setDeleting(false);
    }
  };

  const rows = session?.rows ?? [];
  const inFile = rows.filter((r) => r.kind === 'matched');
  const missing = rows.filter((r) => r.kind === 'missing');
  const otherGroup = rows.filter((r) => r.kind === 'other_group');
  const unknown = rows.filter((r) => r.kind === 'unknown');

  const presentCell = (r: AttendanceRow) => (
    <td>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span className={`badge ${r.present ? 'badge-success' : 'badge-danger'}`}>{r.present ? 'Present' : 'Absent'}</span>
        {r.overridden && <span className="badge badge-info" title="Changed by staff from what the file says">Corrected</span>}
        <button className="btn btn-secondary" style={{ minHeight: 30, padding: '4px 10px', fontSize: 13 }}
          disabled={busyUser !== null} onClick={() => setPresent(r, !r.present)}>
          {busyUser === r.user_id ? 'Saving…' : r.present ? 'Mark absent' : 'Mark present'}
        </button>
      </div>
    </td>
  );

  return (
    <ProtectedRoute allowedRoles={[UserRole.STAFF, UserRole.ADMIN]}>
      <DashboardLayout>
        <div style={{ maxWidth: 1000, margin: '0 auto' }}>
          <div className="card" style={{ padding: 28 }}>
            <div className="button-row" style={{ marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h3 style={{ margin: 0, fontSize: 20 }}>
                  {session ? `${session.class_group} · ${sessionLabel(session)}` : 'Session'}
                </h3>
                {session && (
                  <span className={`badge ${session.status === 'published' ? 'badge-success' : 'neutral'}`}>
                    {session.status === 'published' ? 'Published' : 'Draft'}
                  </span>
                )}
              </div>
              <div className="button-row">
                <button className="btn btn-secondary" onClick={() => router.push('/admin/attendance')}>All Sessions</button>
                {session && (
                  <button className="btn btn-danger" onClick={() => setConfirmDelete(true)}>Delete</button>
                )}
                {session?.status === 'draft' && (
                  <button className="btn btn-brand" onClick={publish} disabled={publishing}>{publishing ? 'Publishing…' : 'Publish'}</button>
                )}
              </div>
            </div>

            {sessionQuery.isLoading && (
              <div className="loading-center">
                <div className="spinner" />
                <span>Loading session…</span>
              </div>
            )}

            {sessionQuery.error && (
              <div className="da-alert alert-error" role="alert">
                <strong>Error</strong>
                <span>{errorDetail(sessionQuery.error, 'Failed to load the session')}</span>
              </div>
            )}

            {session && (
              <>
                <p style={{ margin: '0 0 12px', fontSize: 14, color: 'var(--text-muted)' }}>
                  {formatSessionDate(session.session_date)}
                  {session.source_filename && <> · {session.source_filename}</>}
                  {' · '}{session.present_count} of {session.roster_count} students in {session.class_group} present
                  {session.published_at && <> · Published {formatQuestDate(session.published_at)}</>}
                </p>

                {session.status === 'draft' ? (
                  <div className="da-alert alert-info">
                    <strong>Draft</strong>
                    <span>Students can&apos;t see this week yet. Check the lists below, correct anyone who was marked wrongly, then Publish.</span>
                  </div>
                ) : (
                  <div className="da-alert alert-info">
                    <strong>Published</strong>
                    <span>Students in {session.class_group} can see this week. Corrections you make now show up for them straight away.</span>
                  </div>
                )}

                <h4 style={sectionTitle}>In the file ({inFile.length})</h4>
                <p style={sectionHelp}>Students of {session.class_group} listed in the Wooclap results.</p>
                {inFile.length === 0 ? <p style={sectionHelp}>None.</p> : (
                  <div className="table-wrap">
                    <table className="da-table">
                      <thead>
                        <tr><th>Student</th><th>Email</th><th>Answered</th><th>Score</th><th>Attendance</th></tr>
                      </thead>
                      <tbody>
                        {inFile.map((r) => (
                          <tr key={r.email}>
                            <td style={{ fontWeight: 600 }}>{r.name || '—'}</td>
                            <td>{r.email}</td>
                            <td>{r.answered} / {r.question_count}</td>
                            <td>{score(r)}</td>
                            {presentCell(r)}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <h4 style={sectionTitle}>Not in the file ({missing.length})</h4>
                <p style={sectionHelp}>Students of {session.class_group} who are not in the Wooclap results, so they count as absent.</p>
                {missing.length === 0 ? <p style={sectionHelp}>None.</p> : (
                  <div className="table-wrap">
                    <table className="da-table">
                      <thead>
                        <tr><th>Student</th><th>Email</th><th>Attendance</th></tr>
                      </thead>
                      <tbody>
                        {missing.map((r) => (
                          <tr key={r.email}>
                            <td style={{ fontWeight: 600 }}>{r.name || '—'}</td>
                            <td>{r.email}</td>
                            {presentCell(r)}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {otherGroup.length > 0 && (
                  <>
                    <h4 style={sectionTitle}>From another group ({otherGroup.length})</h4>
                    <p style={sectionHelp}>Akela students of other tutorial groups who joined this session. It doesn&apos;t count toward their attendance.</p>
                    <div className="table-wrap">
                      <table className="da-table">
                        <thead>
                          <tr><th>Student</th><th>Email</th><th>Their group</th></tr>
                        </thead>
                        <tbody>
                          {otherGroup.map((r) => (
                            <tr key={r.email}>
                              <td style={{ fontWeight: 600 }}>{r.name || '—'}</td>
                              <td>{r.email}</td>
                              <td><span className="badge badge-warn">{r.student_class_group}</span></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}

                {unknown.length > 0 && (
                  <>
                    <h4 style={sectionTitle}>Not Akela students ({unknown.length})</h4>
                    <p style={sectionHelp}>
                      Emails in the file that don&apos;t belong to an Akela student. If one of them signs in to Akela later
                      with this email, they are matched automatically.
                    </p>
                    <div className="table-wrap">
                      <table className="da-table">
                        <thead>
                          <tr><th>Name in Wooclap</th><th>Email</th></tr>
                        </thead>
                        <tbody>
                          {unknown.map((r) => (
                            <tr key={r.email}>
                              <td style={{ fontWeight: 600 }}>{r.wooclap_name || '—'}</td>
                              <td>{r.email}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </div>

        {confirmDelete && session && (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="del-session-title">
            <div className="modal">
              <h3 id="del-session-title">Delete Session</h3>
              <p>
                W{session.week} for {session.class_group} and its attendance will be deleted, including any corrections.
                Students will no longer see it. You can upload the week again afterwards.
              </p>
              <div className="button-row" style={{ justifyContent: 'flex-end' }}>
                <button className="btn btn-secondary" onClick={() => setConfirmDelete(false)} disabled={deleting}>Cancel</button>
                <button className="btn btn-danger" onClick={handleDelete} disabled={deleting}>{deleting ? 'Deleting…' : 'Delete'}</button>
              </div>
            </div>
          </div>
        )}
      </DashboardLayout>
    </ProtectedRoute>
  );
}
