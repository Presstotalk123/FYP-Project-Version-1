'use client';

import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ProtectedRoute } from '@/components/common/ProtectedRoute';
import { DashboardLayout } from '@/components/common/DashboardLayout';
import { StarBadge } from '@/components/common/StarBadge';
import { useStarBadges } from '@/hooks/use-star-badges';
import { UserRole } from '@/types/user.types';
import type { StudentQuestSummary } from '@/types/quest.types';
import { questsService } from '@/services/quests.service';
import { queryKeys } from '@/services/query-keys';
import { capitalize, formatQuestDate } from '@/components/quests/quest-format';

const IconRefresh = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/>
    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
  </svg>
);
const IconPlay = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polygon points="5 3 19 12 5 21 5 3"/>
  </svg>
);
const IconEye = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
  </svg>
);

function status(q: StudentQuestSummary): { label: string; className: string } {
  if (q.in_progress) return { label: 'In progress', className: 'badge-info' };
  if (q.closed) return { label: 'Closed', className: 'neutral' };
  if (q.attempts_used >= q.max_attempts) return { label: 'Done', className: 'neutral' };
  return { label: 'Open', className: 'badge-success' };
}

function actionLabel(q: StudentQuestSummary): string {
  if (q.in_progress) return 'Continue Quest';
  if (q.closed || q.attempts_used >= q.max_attempts) return 'View Results';
  return q.attempts_used > 0 ? 'Try Again' : 'Start Quest';
}

export default function StudentQuestsPage() {
  const router = useRouter();
  const questsQuery = useQuery({ queryKey: queryKeys.studentQuests, queryFn: () => questsService.list() });
  const quests = questsQuery.data ?? [];
  const { starsFor } = useStarBadges();
  const loading = questsQuery.isLoading;
  const error = questsQuery.error
    ? ((questsQuery.error as { response?: { data?: { detail?: string } } }).response?.data?.detail || 'Failed to load quests')
    : null;
  const refreshing = questsQuery.isFetching;
  const refresh = () => questsQuery.refetch();

  return (
    <ProtectedRoute requiredRole={UserRole.STUDENT}>
      <DashboardLayout>
        <div className="page-head">
          <div>
            <h2>Quests</h2>
            <p>Multiple-choice quests set by your teaching team. Score 80% or more to earn stars and progress in their topics.</p>
          </div>
          <div className="button-row">
            <button className="btn btn-secondary" onClick={refresh} disabled={refreshing} title="Reload latest data from the server">
              <IconRefresh />
              {refreshing ? 'Refreshing…' : 'Refresh'}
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
            <strong>No Quests Available</strong>
            <span>No quests are open right now. Check back later!</span>
          </div>
        )}

        {!loading && !error && quests.length > 0 && (
          <div className="grid-3">
            {quests.map((q) => {
              const s = status(q);
              const canAct = q.in_progress || (!q.closed && q.attempts_used < q.max_attempts);
              return (
                <article key={q.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div>
                    <div className="button-row" style={{ marginBottom: 8 }}>
                      <h3 style={{ margin: 0, fontSize: 16 }}>{q.title}</h3>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <span className={`badge ${s.className}`}>{s.label}</span>
                        <span className={`badge ${q.difficulty}`}>{capitalize(q.difficulty)}</span>
                        <StarBadge stars={starsFor('quest', q.id)} title="Stars for scoring 80% or more" />
                      </div>
                    </div>
                    {q.description && (
                      <p style={{ fontSize: 14, color: 'var(--text-muted)', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                        {q.description}
                      </p>
                    )}
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                      {q.topics.map((t) => (
                        <span key={t.key} className="badge brand-badge">{t.label}</span>
                      ))}
                    </div>
                  </div>

                  <div style={{ display: 'grid', gap: 4, fontSize: 13, color: 'var(--text-muted)' }}>
                    <span>{q.question_count} {q.question_count === 1 ? 'question' : 'questions'}</span>
                    <span>{q.due_at ? `Due ${formatQuestDate(q.due_at)}` : 'No due date'}</span>
                    <span>
                      Attempts {q.attempts_used} of {q.max_attempts}
                      {q.best_percent != null ? ` · Best ${q.best_percent}%` : ''}
                    </span>
                  </div>

                  <button
                    className={`btn ${canAct ? 'btn-brand' : 'btn-secondary'}`}
                    onClick={() => router.push(`/student/quests/${q.id}`)}
                    style={{ width: '100%', marginTop: 'auto' }}
                  >
                    {canAct ? <IconPlay /> : <IconEye />}
                    {actionLabel(q)}
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </DashboardLayout>
    </ProtectedRoute>
  );
}
