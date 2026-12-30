'use client';

import { useQuery } from '@tanstack/react-query';
import { ProtectedRoute } from '@/components/common/ProtectedRoute';
import { DashboardLayout } from '@/components/common/DashboardLayout';
import { formatSessionDate } from '@/components/attendance/attendance-format';
import { errorDetail } from '@/components/quests/quest-format';
import { UserRole } from '@/types/user.types';
import { attendanceService } from '@/services/attendance.service';
import { queryKeys } from '@/services/query-keys';

const IconRefresh = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/>
    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
  </svg>
);

export default function StudentAttendancePage() {
  const mineQuery = useQuery({ queryKey: queryKeys.myAttendance, queryFn: () => attendanceService.getMine() });
  const mine = mineQuery.data;

  return (
    <ProtectedRoute allowedRoles={[UserRole.STUDENT]}>
      <DashboardLayout>
        <div className="page-head">
          <div>
            <h2>Attendance</h2>
            <p>Your tutorial attendance, from the Wooclap sessions in your tutorials.</p>
          </div>
          <div className="button-row">
            <button className="btn btn-secondary" onClick={() => mineQuery.refetch()} disabled={mineQuery.isFetching} title="Reload latest data from the server">
              <IconRefresh />
              {mineQuery.isFetching ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        </div>

        {mineQuery.isLoading && (
          <div className="loading-center">
            <div className="spinner" />
            <span>Loading attendance…</span>
          </div>
        )}

        {mineQuery.error && (
          <div className="da-alert alert-error" role="alert">
            <strong>Error</strong>
            <span>{errorDetail(mineQuery.error, 'Failed to load your attendance')}</span>
          </div>
        )}

        {mine && !mine.class_group && (
          <div className="da-alert alert-info">
            <strong>No Tutorial Group</strong>
            <span>You aren&apos;t in a tutorial group yet, so there is no attendance to show.</span>
          </div>
        )}

        {mine?.class_group && mine.sessions.length === 0 && (
          <div className="da-alert alert-info">
            <strong>No Tutorials Yet</strong>
            <span>No tutorial attendance has been published for {mine.class_group} yet.</span>
          </div>
        )}

        {mine?.class_group && mine.sessions.length > 0 && (
          <>
            <p style={{ margin: '0 0 12px', fontSize: 15 }}>
              You attended <strong>{mine.attended}</strong> of <strong>{mine.total}</strong> tutorials in {mine.class_group}{' '}
              (<strong>{mine.percent}%</strong>).
            </p>
            <div className="table-wrap">
              <table className="da-table">
                <thead>
                  <tr>
                    <th>Week</th>
                    <th>Title</th>
                    <th>Date</th>
                    <th>Attendance</th>
                  </tr>
                </thead>
                <tbody>
                  {mine.sessions.map((s) => (
                    <tr key={s.id}>
                      <td style={{ fontWeight: 600 }}>W{s.week}</td>
                      <td>{s.title || <span style={{ color: 'var(--text-muted)' }}>—</span>}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{formatSessionDate(s.session_date)}</td>
                      <td>
                        <span className={`badge ${s.present ? 'badge-success' : 'badge-danger'}`}>{s.present ? 'Present' : 'Absent'}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </DashboardLayout>
    </ProtectedRoute>
  );
}
