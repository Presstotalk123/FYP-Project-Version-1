'use client';

import { useMemo, useState } from 'react';
import { Modal } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/services/query-keys';
import { normalizationService } from '@/services/normalization.service';
import type { NormalizationClassStudent } from '@/types/normalization.types';
import { NormalizationAnalytics } from '@/components/normalization/NormalizationAnalytics';
import styles from './NormalizationAnalyticsTab.module.css';

const METRIC_LABEL: React.CSSProperties = {
  fontSize: 13,
  color: 'var(--text-muted)',
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: '0.04em',
};

type SortKey = keyof Pick<NormalizationClassStudent,
  'name' | 'class_group' | 'submissions' | 'questions_tried' | 'questions_accepted' |
  'average_score' | 'best_score' | 'review_pending' | 'first_activity_at' | 'last_activity_at'>;

const COLUMNS: { key: SortKey; label: string; numeric: boolean }[] = [
  { key: 'name', label: 'Student', numeric: false },
  { key: 'class_group', label: 'Class', numeric: false },
  { key: 'submissions', label: 'Submissions', numeric: true },
  { key: 'questions_tried', label: 'Questions tried', numeric: true },
  { key: 'questions_accepted', label: 'Completed', numeric: true },
  { key: 'best_score', label: 'Best score', numeric: true },
  { key: 'average_score', label: 'Avg score', numeric: true },
  { key: 'review_pending', label: 'Pending reviews', numeric: true },
  { key: 'first_activity_at', label: 'First activity', numeric: false },
  { key: 'last_activity_at', label: 'Last activity', numeric: false },
];

const percent = (value: number | null): string => value === null ? '—' : `${value}%`;
const day = (value: string | null): string => value ? new Date(value).toLocaleDateString() : '—';
const csvCell = (value: string | number | null): string => {
  const text = value === null ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

function sortValue(student: NormalizationClassStudent, key: SortKey): string | number | null {
  if (key === 'name') return (student.name || student.email).toLowerCase();
  if (key === 'class_group') return student.class_group?.toLowerCase() || null;
  return student[key];
}

export function NormalizationAnalyticsTab() {
  const [classGroup, setClassGroup] = useState('');
  const [questionToReview, setQuestionToReview] = useState<{ id: number; title: string } | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; direction: 'asc' | 'desc' }>({
    key: 'submissions',
    direction: 'desc',
  });
  const groupsQuery = useQuery({
    queryKey: ['normalizationClassGroups'],
    queryFn: normalizationService.classGroups,
  });
  const analyticsQuery = useQuery({
    queryKey: queryKeys.normalizationClassAnalytics(classGroup || null),
    queryFn: () => normalizationService.classAnalytics(classGroup),
    placeholderData: (previous) => previous,
  });
  const data = analyticsQuery.data;
  const accepted = data?.questions.reduce((total, question) => total + question.accepted, 0) ?? 0;
  const totalSubmissions = data?.totals.submissions ?? 0;

  const students = useMemo(() => {
    const sign = sort.direction === 'asc' ? 1 : -1;
    return [...(data?.students ?? [])].sort((first, second) => {
      const a = sortValue(first, sort.key);
      const b = sortValue(second, sort.key);
      if (a == null && b == null) return 0;
      if (a == null) return 1;
      if (b == null) return -1;
      return sign * (typeof a === 'string' && typeof b === 'string'
        ? a.localeCompare(b)
        : Number(a) - Number(b));
    });
  }, [data, sort]);

  const exportCsv = () => {
    if (!data || analyticsQuery.isPlaceholderData) return;
    const header = ['Name', 'Email', 'Class group', 'Submissions', 'Questions tried',
      'Questions completed', 'Best score', 'Average score', 'Pending reviews', 'First activity', 'Last activity'];
    const lines = students.map((student) => [
      student.name ?? '', student.email, student.class_group ?? '', student.submissions,
      student.questions_tried, student.questions_accepted, student.best_score,
      student.average_score, student.review_pending, student.first_activity_at, student.last_activity_at,
    ].map(csvCell).join(','));
    const blob = new Blob(['\uFEFF' + [header.map(csvCell).join(','), ...lines].join('\r\n')],
      { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = classGroup
      ? `normalization-analytics-${classGroup}.csv`
      : 'normalization-analytics.csv';
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const toggleSort = (key: SortKey) => setSort((current) => ({
    key,
    direction: current.key === key
      ? current.direction === 'asc' ? 'desc' : 'asc'
      : COLUMNS.find((column) => column.key === key)?.numeric ? 'desc' : 'asc',
  }));

  return (
    <>
      <div className="page-head">
        <div>
          <h2>Normalization Analytics</h2>
          <p>How students work through normalization practice questions and where they need review.</p>
        </div>
        <div className={`button-row ${styles.controls}`}>
          <select className="da-select" value={classGroup} onChange={(event) => setClassGroup(event.target.value)}
            aria-label="Class group">
            <option value="">All classes</option>
            {(groupsQuery.data ?? []).map((group) => <option key={group} value={group}>{group}</option>)}
          </select>
          <button type="button" className="btn btn-secondary" onClick={exportCsv}
            disabled={!students.length || analyticsQuery.isPlaceholderData || analyticsQuery.isError}>Export CSV</button>
        </div>
      </div>

      {groupsQuery.isError && (
        <div className="da-alert alert-error" role="alert">Failed to load class groups.</div>
      )}
      {analyticsQuery.isLoading ? (
        <div className="loading-center"><div className="spinner" /><span>Loading normalization analytics…</span></div>
      ) : analyticsQuery.error ? (
        <div className="da-alert alert-error" role="alert"><strong>Error</strong><span>Failed to load normalization analytics.</span></div>
      ) : data && (
        <div className={styles.overview} aria-busy={analyticsQuery.isFetching} style={{ opacity: analyticsQuery.isFetching ? 0.6 : 1 }}>
          <div className={styles.metrics}>
            <article className="card metric" style={{ borderLeft: '3px solid var(--brand-lilac)' }}>
              <div><span style={METRIC_LABEL}>Submissions</span><strong>{data.totals.submissions}</strong>
                <span className={styles.muted}>practice submissions</span></div>
            </article>
            <article className="card metric" style={{ borderLeft: '3px solid var(--success)' }}>
              <div><span style={METRIC_LABEL}>Students Engaged</span><strong>{data.totals.students_engaged}</strong>
                <span className={styles.muted}>of {data.totals.registered_students} registered</span></div>
            </article>
            <article className="card metric" style={{ borderLeft: '3px solid var(--info)' }}>
              <div><span style={METRIC_LABEL}>Avg Score</span><strong>{percent(data.totals.average_score)}</strong>
                <span className={styles.muted}>across scored submissions</span></div>
            </article>
            <article className="card metric" style={{ borderLeft: '3px solid var(--warning)' }}>
              <div><span style={METRIC_LABEL}>Questions</span><strong>{data.totals.questions}</strong>
                <span className={styles.muted}>in the practice bank</span></div>
            </article>
          </div>

          <section className={`card ${styles.outcomes}`} aria-labelledby="normalization-outcomes">
            <h3 id="normalization-outcomes">Submission outcomes</h3>
            {totalSubmissions > 0 ? <>
              <div className={styles.verdictBar} aria-hidden="true">
                <span style={{ width: `${100 * accepted / totalSubmissions}%` }} />
              </div>
              <div className={styles.verdictLegend}>
                <span><i className={styles.accepted} aria-hidden="true" />Accepted <strong>{accepted}</strong></span>
                <span><i aria-hidden="true" />Other submissions <strong>{totalSubmissions - accepted}</strong></span>
              </div>
            </> : <p>No submissions yet.</p>}
            <p>{data.totals.review_pending ? <><strong>{data.totals.review_pending}</strong> pending {data.totals.review_pending === 1 ? 'review' : 'reviews'}</> : 'No pending reviews.'}</p>
          </section>

          <section className={styles.section} aria-labelledby="normalization-questions">
            <h3 id="normalization-questions">Questions</h3>
            {data.questions.length === 0 ? (
              <p>No normalization questions are available.</p>
            ) : (
              <div className="table-wrap"><table className="da-table">
                <thead><tr><th>Question</th><th style={{ textAlign: 'right' }}>Students</th>
                  <th style={{ textAlign: 'right' }}>Submissions</th><th style={{ textAlign: 'right' }}>Accepted submissions</th>
                  <th style={{ textAlign: 'right' }}>Avg score</th><th style={{ textAlign: 'right' }}>Pending reviews</th></tr></thead>
                <tbody>{data.questions.map((question) => <tr key={question.question_id}>
                  <td>
                    <button type="button" className={styles.questionLink} disabled={analyticsQuery.isPlaceholderData}
                      aria-label={`View submissions for ${question.title}`}
                      onClick={() => setQuestionToReview({ id: question.question_id, title: question.title })}>{question.title}</button>
                    {!question.is_published && <span className={`badge badge-warn ${styles.draft}`}>Draft</span>}
                  </td>
                  <td style={{ textAlign: 'right' }}>{question.students_engaged}</td>
                  <td style={{ textAlign: 'right' }}>{question.submissions}</td>
                  <td style={{ textAlign: 'right' }}>{question.accepted}</td>
                  <td style={{ textAlign: 'right' }}>{percent(question.average_score)}</td>
                  <td style={{ textAlign: 'right' }}>{question.review_pending}</td>
                </tr>)}</tbody>
              </table></div>
            )}
          </section>
          <section className={styles.section} aria-labelledby="normalization-students">
            <h3 id="normalization-students">Students</h3>
            {students.length === 0 ? (
              <p>No normalization activity recorded yet.</p>
            ) : (
              <div className="table-wrap"><table className="da-table">
                <thead><tr>{COLUMNS.map((column) => <th key={column.key} scope="col"
                  aria-sort={sort.key === column.key ? sort.direction === 'asc' ? 'ascending' : 'descending' : undefined}
                  style={{ textAlign: column.numeric ? 'right' : 'left' }}>
                  <button type="button" className={styles.sortButton} onClick={() => toggleSort(column.key)}>
                    {column.label}<span aria-hidden="true" className={sort.key === column.key ? styles.sorted : undefined}>
                      {sort.key === column.key ? sort.direction === 'asc' ? '▲' : '▼' : '▲▼'}
                    </span>
                  </button>
                </th>)}</tr></thead>
                <tbody>{students.map((student) => <tr key={student.user_id}>
                  <td><div style={{ fontWeight: 600 }}><span className="pii">{student.name || student.email}</span></div>
                    {student.name && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}><span className="pii">{student.email}</span></div>}</td>
                  <td>{student.class_group || '—'}</td>
                  <td style={{ textAlign: 'right' }}>{student.submissions}</td>
                  <td style={{ textAlign: 'right' }}>{student.questions_tried}</td>
                  <td style={{ textAlign: 'right' }}>{student.questions_accepted}</td>
                  <td style={{ textAlign: 'right' }}>{percent(student.best_score)}</td>
                  <td style={{ textAlign: 'right' }}>{percent(student.average_score)}</td>
                  <td style={{ textAlign: 'right' }}>{student.review_pending}</td>
                  <td>{day(student.first_activity_at)}</td>
                  <td>{day(student.last_activity_at)}</td>
                </tr>)}</tbody>
              </table></div>
            )}
          </section>
        </div>
      )}
      <Modal opened={questionToReview !== null} onClose={() => setQuestionToReview(null)}
        title={questionToReview ? `Submissions · ${questionToReview.title}` : 'Normalization submissions'} size="90%">
        {questionToReview && <NormalizationAnalytics key={questionToReview.id} questionId={questionToReview.id} initialClassGroup={classGroup} />}
      </Modal>
    </>
  );
}
