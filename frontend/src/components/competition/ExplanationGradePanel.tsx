'use client';

import type { AnswerScore, ExplanationGrade } from '@/types/competition.types';
import styles from './Competition.module.css';

export function ExplanationGradePanel({ grade, staff = false, answerScore, onRetry, busy = false }: { grade: ExplanationGrade | null; staff?: boolean; answerScore?: AnswerScore; onRetry?: () => void; busy?: boolean }) {
  if (!grade) return <p className={styles.muted}>{staff ? 'This submission has no automatic explanation grade yet.' : 'Answer points: 75% SQL correctness and 25% explanation grade. Your explanation is assessed for fault diagnosis (0–5) and effect on application results (0–5).'}</p>;
  return <section className={styles.panel} aria-label="Explanation grade" style={{ margin: '18px 0' }}>
    <h3>Explanation grade{grade.status === 'graded' ? `: ${grade.total_score}/${grade.max_score}` : ''}</h3>
    {answerScore && <>
      <p><strong>Answer points: {answerScore.total_score}/{answerScore.max_score}</strong></p>
      <p className={styles.muted}>SQL (75%): {answerScore.sql_points} points · Explanation (25%): {answerScore.explanation_points ?? 'pending'}{answerScore.explanation_points !== null ? ' points' : ''}.</p>
    </>}
    {grade.status === 'graded' ? <>
      <p>Fault diagnosis: {grade.diagnosis_score}/5</p>
      <p>Effect on application results: {grade.explanation_score}/5</p>
      <p className={styles.muted}>The explanation grade contributes 25% of answer points; SQL correctness contributes 75%.</p>
      {!staff && <p className={styles.muted}>This grade belongs to your final submitted answer.</p>}
      {staff && <>
        <p><strong>Diagnosis feedback:</strong> {grade.diagnosis_feedback}</p>
        <p><strong>Explanation feedback:</strong> {grade.explanation_feedback}</p>
        <p className={styles.muted}>Azure OpenAI · {grade.model} · {grade.rubric_version}</p>
        {grade.rubric && <details className={styles.component}>
          <summary>Explanation rubric ({grade.rubric_version})</summary>
          {grade.rubric.criteria.map(criterion => <div key={criterion.id}>
            <h4>{criterion.label} (0–{criterion.max_score})</h4>
            {Object.entries(criterion.levels).map(([score, description]) => <p key={score}><strong>{score}:</strong> {description}</p>)}
          </div>)}
        </details>}
      </>}
    </> : <p className={styles.notice}>
      {grade.status === 'grading' ? 'Automatic explanation grading is in progress. Refresh the dashboard to check the result.'
        : grade.error_code === 'configuration' ? 'Automatic explanation grading is not configured. Your submission and SQL points are retained. Ask your instructor or administrator to restore grading, then retry.'
          : 'Automatic explanation grading is temporarily unavailable. Your submission and SQL points are retained; the explanation contribution is pending.'}
    </p>}
    {grade.status !== 'graded' && onRetry && <button className="btn btn-secondary" disabled={busy} onClick={onRetry}>{busy ? 'Grading…' : 'Retry explanation grading'}</button>}
  </section>;
}
