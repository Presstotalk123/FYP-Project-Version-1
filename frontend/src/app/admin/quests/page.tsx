'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import { ProtectedRoute } from '@/components/common/ProtectedRoute';
import { DashboardLayout } from '@/components/common/DashboardLayout';
import { UserRole } from '@/types/user.types';
import { questsService } from '@/services/quests.service';
import { queryKeys } from '@/services/query-keys';
import { capitalize, errorDetail, formatQuestDate } from '@/components/quests/quest-format';

/* ── SVG icons (as on the Assessments page) ── */
const IconPlus = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
  </svg>
);
const IconRefresh = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/>
    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
  </svg>
);
const IconPublish = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>
  </svg>
);
const IconUnpublish = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="10"/><line x1="8" y1="12" x2="16" y2="12"/>
  </svg>
);
const IconEdit = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
  </svg>
);
const IconUsers = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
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

export default function AdminQuestsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [questToDelete, setQuestToDelete] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);

  const questsQuery = useQuery({ queryKey: queryKeys.staffQuests, queryFn: () => questsService.listForStaff() });
  const quests = questsQuery.data ?? [];
  const loading = questsQuery.isLoading;
  const error = questsQuery.error ? errorDetail(questsQuery.error, 'Failed to load quests') : null;
  const refreshing = questsQuery.isFetching;

  const invalidate = (id?: number) => {
    queryClient.invalidateQueries({ queryKey: queryKeys.staffQuests });
    if (id != null) queryClient.invalidateQueries({ queryKey: queryKeys.staffQuest(id) });
  };

  const togglePublish = async (id: number, published: boolean) => {
    try {
      await questsService.setPublished(id, published);
      notifications.show({ title: 'Success', message: published ? 'Quest published' : 'Quest unpublished', color: 'green' });
      invalidate(id);
    } catch (err) {
      notifications.show({ title: 'Error', message: errorDetail(err, 'Failed to update the quest'), color: 'red' });
    }
  };

  const handleDelete = async () => {
    if (questToDelete === null) return;
    setDeleting(true);
    try {
      await questsService.remove(questToDelete);
      notifications.show({ title: 'Success', message: 'Quest deleted', color: 'green' });
      setQuestToDelete(null);
      invalidate();
    } catch (err) {
      notifications.show({ title: 'Error', message: errorDetail(err, 'Failed to delete the quest'), color: 'red' });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <ProtectedRoute allowedRoles={[UserRole.STAFF, UserRole.ADMIN]}>
      <DashboardLayout>
        <div className="page-head">
          <div>
            <h2>Quests</h2>
            <p>Multiple-choice quests for students. Each quest counts toward the topic tiers of the topics it is tagged with.</p>
          </div>
          <div className="button-row">
            <button className="btn btn-secondary" onClick={() => questsQuery.refetch()} disabled={refreshing} title="Reload latest data from the server">
              <IconRefresh />
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>
            <button className="btn btn-brand" onClick={() => router.push('/admin/quests/new')}>
              <IconPlus />
              Create Quest
            </button>
          </div>
        </div>

        {loading && (
          <div className="loading-center">
            <div className="spinner" />
            <span>Loading quests…</span>
          </div>
        )}

        {error && (
          <div className="da-alert alert-error" role="alert">
            <strong>Error</strong>
            <span>{error}</span>
          </div>
        )}

        {!loading && !error && quests.length === 0 && (
          <div className="da-alert alert-info">
            <strong>No Quests</strong>
            <span>No quests yet. Create your first one to get started.</span>
          </div>
        )}

        {!loading && !error && quests.length > 0 && (
          <div className="table-wrap">
            <table className="da-table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Topics</th>
                  <th>Difficulty</th>
                  <th>Questions</th>
                  <th>Class groups</th>
                  <th>Due</th>
                  <th>Status</th>
                  <th>Students</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {quests.map((q) => (
                  <tr key={q.id}>
                    <td style={{ fontWeight: 600 }}>{q.title}</td>
                    <td style={{ maxWidth: 240 }}>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        {q.topics.length === 0
                          ? <span style={{ color: 'var(--text-muted)' }}>—</span>
                          : q.topics.map((t) => <span key={t.key} className="badge brand-badge">{t.label}</span>)}
                      </div>
                    </td>
                    <td><span className={`badge ${q.difficulty}`}>{capitalize(q.difficulty)}</span></td>
                    <td><span className="badge badge-info">{q.question_count}</span></td>
                    <td>{q.class_groups.length ? q.class_groups.join(', ') : 'All'}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{q.due_at ? formatQuestDate(q.due_at) : '—'}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        <span className={`badge ${q.is_published ? 'badge-success' : 'neutral'}`}>
                          {q.is_published ? 'Published' : 'Draft'}
                        </span>
                        {q.answers_released_at ? (
                          <span className="badge badge-info">Answers released</span>
                        ) : q.is_published && q.due_at && new Date(q.due_at) <= new Date() ? (
                          <span className="badge badge-warn" title="Past the due date: release the answers so students can see them">Awaiting release</span>
                        ) : null}
                      </div>
                    </td>
                    <td>{q.student_count}</td>
                    <td>
                      <div className="actions">
                        <button
                          className="icon-btn"
                          title={q.is_published ? 'Unpublish (hide from students)' : 'Publish'}
                          onClick={() => togglePublish(q.id, !q.is_published)}
                          style={{ color: q.is_published ? '#d97706' : '#16a34a' }}
                        >
                          {q.is_published ? <IconUnpublish /> : <IconPublish />}
                        </button>
                        <button className="icon-btn" title="Results" onClick={() => router.push(`/admin/quests/${q.id}?tab=results`)} style={{ color: '#0d9488' }}>
                          <IconUsers />
                        </button>
                        <button className="icon-btn" title="Edit" onClick={() => router.push(`/admin/quests/${q.id}`)} style={{ color: '#6366f1' }}>
                          <IconEdit />
                        </button>
                        <button className="icon-btn" title="Delete" onClick={() => setQuestToDelete(q.id)} style={{ color: '#ef4444' }}>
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

        {questToDelete !== null && (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="del-quest-title">
            <div className="modal">
              <h3 id="del-quest-title">Delete Quest</h3>
              <p>The quest will be hidden from students and staff. Stars and topic tiers students already earned from it are kept.</p>
              <div className="button-row" style={{ justifyContent: 'flex-end' }}>
                <button className="btn btn-secondary" onClick={() => setQuestToDelete(null)} disabled={deleting}>Cancel</button>
                <button className="btn btn-danger" onClick={handleDelete} disabled={deleting}>{deleting ? 'Deleting…' : 'Delete'}</button>
              </div>
            </div>
          </div>
        )}
      </DashboardLayout>
    </ProtectedRoute>
  );
}
