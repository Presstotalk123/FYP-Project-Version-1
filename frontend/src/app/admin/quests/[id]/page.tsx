'use client';

import { useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import { ProtectedRoute } from '@/components/common/ProtectedRoute';
import { DashboardLayout } from '@/components/common/DashboardLayout';
import { QuestForm } from '@/components/quests/QuestForm';
import { QuestResultsPanel } from '@/components/quests/QuestResultsPanel';
import { UserRole } from '@/types/user.types';
import { questsService } from '@/services/quests.service';
import { queryKeys } from '@/services/query-keys';
import { errorDetail, formatQuestDate } from '@/components/quests/quest-format';

type Tab = 'details' | 'results';

export default function EditQuestPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const id = Number(params.id);
  const [tab, setTab] = useState<Tab>(searchParams.get('tab') === 'results' ? 'results' : 'details');
  const [publishing, setPublishing] = useState(false);
  const [confirmRelease, setConfirmRelease] = useState(false);
  const [releasing, setReleasing] = useState(false);

  // Always refetch on open: a student may have attempted since this was cached, which locks the questions.
  const questQuery = useQuery({
    queryKey: queryKeys.staffQuest(id),
    queryFn: () => questsService.getForStaff(id),
    refetchOnMount: 'always',
  });
  const quest = questQuery.data;

  const togglePublish = async () => {
    if (!quest) return;
    setPublishing(true);
    try {
      const saved = await questsService.setPublished(id, !quest.is_published);
      queryClient.setQueryData(queryKeys.staffQuest(id), saved);
      queryClient.invalidateQueries({ queryKey: queryKeys.staffQuests });
      notifications.show({ title: 'Success', message: saved.is_published ? 'Quest published' : 'Quest unpublished', color: 'green' });
    } catch (err) {
      notifications.show({ title: 'Error', message: errorDetail(err, 'Failed to update the quest'), color: 'red' });
    } finally {
      setPublishing(false);
    }
  };

  const handleRelease = async () => {
    setReleasing(true);
    try {
      const saved = await questsService.releaseAnswers(id);
      queryClient.setQueryData(queryKeys.staffQuest(id), saved);
      queryClient.invalidateQueries({ queryKey: queryKeys.staffQuests });
      notifications.show({ title: 'Success', message: 'Answers released', color: 'green' });
      setConfirmRelease(false);
    } catch (err) {
      notifications.show({ title: 'Error', message: errorDetail(err, 'Failed to release the answers'), color: 'red' });
    } finally {
      setReleasing(false);
    }
  };

  return (
    <ProtectedRoute allowedRoles={[UserRole.STAFF, UserRole.ADMIN]}>
      <DashboardLayout>
        <div style={{ maxWidth: 900, margin: '0 auto' }}>
          <div className="card" style={{ padding: 28 }}>
            <div className="button-row" style={{ marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h3 style={{ margin: 0, fontSize: 20 }}>{quest?.title ?? 'Quest'}</h3>
                {quest && (
                  <span className={`badge ${quest.is_published ? 'badge-success' : 'neutral'}`}>
                    {quest.is_published ? 'Published' : 'Draft'}
                  </span>
                )}
                {quest?.answers_released_at && (
                  <span className="badge badge-info">Answers released {formatQuestDate(quest.answers_released_at)}</span>
                )}
              </div>
              <div className="button-row">
                <button className="btn btn-secondary" onClick={() => router.push('/admin/quests')}>All Quests</button>
                {quest && (
                  <button className={`btn ${quest.is_published ? 'btn-secondary' : 'btn-brand'}`} onClick={togglePublish} disabled={publishing}>
                    {publishing ? 'Saving…' : quest.is_published ? 'Unpublish' : 'Publish'}
                  </button>
                )}
                {quest?.is_published && !quest.answers_released_at && (
                  <button className="btn btn-brand" onClick={() => setConfirmRelease(true)}>Release Answers</button>
                )}
              </div>
            </div>

            <div className="tabs">
              <button className={`tab${tab === 'details' ? ' active' : ''}`} onClick={() => setTab('details')}>Details</button>
              <button className={`tab${tab === 'results' ? ' active' : ''}`} onClick={() => setTab('results')}>Results</button>
            </div>

            {questQuery.isLoading && (
              <div className="loading-center">
                <div className="spinner" />
                <span>Loading quest…</span>
              </div>
            )}

            {questQuery.error && (
              <div className="da-alert alert-error" role="alert">
                <strong>Error</strong>
                <span>{errorDetail(questQuery.error, 'Failed to load the quest')}</span>
              </div>
            )}

            {/* Re-mounted when the quest locks or is released so the form switches its read-only fields. */}
            {quest && tab === 'details' && (
              <QuestForm key={`${quest.id}-${quest.locked}-${!!quest.answers_released_at}`} quest={quest} />
            )}
            {quest && tab === 'results' && <QuestResultsPanel questId={quest.id} />}
          </div>
        </div>

        {confirmRelease && quest && (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="release-quest-title">
            <div className="modal">
              <h3 id="release-quest-title">Release Answers</h3>
              <p>
                Every student will see the correct answers, reasons and explanations, and the quest closes: no new
                attempts can be started. This can&apos;t be undone.
              </p>
              {quest.in_progress_count > 0 && (
                <p>
                  <strong>{quest.in_progress_count} {quest.in_progress_count === 1 ? 'student has' : 'students have'}</strong> an
                  attempt in progress. They won&apos;t be able to submit, and those attempts won&apos;t count.
                </p>
              )}
              <div className="button-row" style={{ justifyContent: 'flex-end' }}>
                <button className="btn btn-secondary" onClick={() => setConfirmRelease(false)} disabled={releasing}>Cancel</button>
                <button className="btn btn-brand" onClick={handleRelease} disabled={releasing}>{releasing ? 'Releasing…' : 'Release'}</button>
              </div>
            </div>
          </div>
        )}
      </DashboardLayout>
    </ProtectedRoute>
  );
}
