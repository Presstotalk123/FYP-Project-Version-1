'use client';

import { useQuery } from '@tanstack/react-query';
import { questsService } from '@/services/quests.service';
import { queryKeys } from '@/services/query-keys';
import { errorDetail, formatDuration, formatQuestDate } from './quest-format';

const PASS_PERCENT = 80;

export function QuestResultsPanel({ questId }: { questId: number }) {
  const resultsQuery = useQuery({
    queryKey: queryKeys.staffQuestResults(questId),
    queryFn: () => questsService.results(questId),
  });
  const data = resultsQuery.data;

  if (resultsQuery.isLoading) {
    return (
      <div className="loading-center">
        <div className="spinner" />
        <span>Loading results…</span>
      </div>
    );
  }
  if (resultsQuery.error) {
    return (
      <div className="da-alert alert-error" role="alert">
        <strong>Error</strong>
        <span>{errorDetail(resultsQuery.error, 'Failed to load results')}</span>
      </div>
    );
  }
  if (!data) return null;

  const submitted = data.rows.filter((r) => r.best_percent != null);
  const passed = submitted.filter((r) => (r.best_percent ?? 0) >= PASS_PERCENT).length;

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div className="button-row" style={{ justifyContent: 'flex-start' }}>
        <span className="badge badge-info">{submitted.length} submitted</span>
        <span className="badge badge-success">{passed} at {PASS_PERCENT}% or more</span>
        <button className="btn btn-secondary" style={{ minHeight: 28, padding: '0 10px', fontSize: 12 }}
          onClick={() => resultsQuery.refetch()} disabled={resultsQuery.isFetching}>
          {resultsQuery.isFetching ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {data.rows.length === 0 ? (
        <div className="da-alert alert-info">
          <strong>No attempts yet</strong>
          <span>Results appear here once students submit.</span>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="da-table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Class group</th>
                <th>Attempts</th>
                <th>Best score</th>
                <th>Hints (best)</th>
                <th>Time (best)</th>
                <th>Last submitted</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.student_id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{r.name || r.email}</div>
                    {r.name && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{r.email}</div>}
                  </td>
                  <td>{r.class_group || '—'}</td>
                  <td>{r.attempts}</td>
                  <td>
                    {r.best_percent == null ? <span style={{ color: 'var(--text-muted)' }}>In progress</span> : (
                      <span className={`badge ${r.best_percent >= PASS_PERCENT ? 'badge-success' : 'badge-warn'}`}>
                        {r.best_score} / {r.max_score} ({r.best_percent}%)
                      </span>
                    )}
                  </td>
                  <td>{r.best_percent == null ? '—' : r.best_hints_used}</td>
                  <td>{r.best_time_seconds == null ? '—' : formatDuration(r.best_time_seconds)}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{r.last_submitted_at ? formatQuestDate(r.last_submitted_at) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {submitted.length > 0 && (
        <div style={{ display: 'grid', gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>By question</h3>
          <p style={{ margin: 0, fontSize: 12, color: 'var(--text-muted)' }}>Share of students whose best attempt got each question right.</p>
          <div className="table-wrap">
            <table className="da-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Question</th>
                  <th>Correct</th>
                </tr>
              </thead>
              <tbody>
                {data.questions.map((q, i) => (
                  <tr key={q.question_id}>
                    <td>{i + 1}</td>
                    <td style={{ maxWidth: 520 }}>
                      <span style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{q.text}</span>
                    </td>
                    <td>{q.correct_percent == null ? '—' : `${q.correct_percent}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
