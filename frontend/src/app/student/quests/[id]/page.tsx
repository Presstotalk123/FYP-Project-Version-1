'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import { ProtectedRoute } from '@/components/common/ProtectedRoute';
import { DashboardLayout } from '@/components/common/DashboardLayout';
import { UserRole } from '@/types/user.types';
import type { StudentQuestDetail, StudentQuestQuestion } from '@/types/quest.types';
import { questsService } from '@/services/quests.service';
import { pointsService } from '@/services/points.service';
import { refreshStars } from '@/hooks/use-my-stars';
import { queryKeys } from '@/services/query-keys';
import { capitalize, errorDetail, formatQuestDate } from '@/components/quests/quest-format';

const IconBack = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>
  </svg>
);
const IconPlay = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polygon points="5 3 19 12 5 21 5 3"/>
  </svg>
);

const OPTION_LETTERS = 'ABCDEF';

// Answers are kept in sessionStorage per attempt so a reload mid-quest doesn't lose them.
const storageKey = (attemptId: number) => `quest-attempt-${attemptId}`;

function loadAnswers(attemptId: number): Record<number, number> {
  try {
    return JSON.parse(sessionStorage.getItem(storageKey(attemptId)) || '{}');
  } catch {
    return {};
  }
}

function optionRowStyle(selected: boolean): React.CSSProperties {
  return {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 10,
    padding: '10px 12px',
    border: `1px solid ${selected ? 'var(--brand-lilac)' : 'var(--border-strong)'}`,
    background: selected ? 'var(--brand-alice)' : undefined,
    borderRadius: 'var(--radius)',
    cursor: 'pointer',
    fontSize: 14,
  };
}

function AttemptQuestion({ q, index, chosen, onChoose, onHint, hintLoading, hintCost, balance }: {
  q: StudentQuestQuestion;
  index: number;
  chosen: number | undefined;
  onChoose: (option: number) => void;
  onHint: () => void;
  hintLoading: boolean;
  hintCost: number;
  /** The student's star balance, or null while it loads (the server checks anyway). */
  balance: number | null;
}) {
  const cantAfford = !q.hint_unlocked && balance !== null && balance < hintCost;
  const label = hintLoading ? 'Opening…'
    : q.hint_unlocked ? '💡 Show hint (unlocked)'
    : cantAfford ? `💡 Need ${hintCost} ⭐ (you have ${balance})`
    : `💡 Show hint (${hintCost} ⭐)`;
  return (
    <article className="card" style={{ display: 'grid', gap: 12 }}>
      <div className="button-row">
        <strong>Question {index + 1}</strong>
        {q.has_hint && !q.hint && (
          <button type="button" className="btn btn-secondary" style={{ minHeight: 28, padding: '0 10px', fontSize: 12 }}
            onClick={onHint} disabled={hintLoading || cantAfford}
            title={q.hint_unlocked
              ? 'You paid for this hint on an earlier attempt. Hints you open are recorded on this attempt'
              : `Costs ${hintCost} stars, once per question. Hints you open are recorded on this attempt`}>
            {label}
          </button>
        )}
      </div>
      <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{q.text}</p>
      {q.hint && (
        <div className="da-alert alert-info">
          <strong>Hint</strong>
          <span>{q.hint}</span>
        </div>
      )}
      <div role="radiogroup" aria-label={`Question ${index + 1} options`} style={{ display: 'grid', gap: 8 }}>
        {q.options.map((o, i) => (
          <label key={i} style={optionRowStyle(chosen === i)}>
            <input type="radio" name={`q-${q.id}`} checked={chosen === i} onChange={() => onChoose(i)} style={{ marginTop: 3 }} />
            <span><strong>{OPTION_LETTERS[i]}.</strong> {o.text}</span>
          </label>
        ))}
      </div>
    </article>
  );
}

function RevealedQuestion({ q, index }: { q: StudentQuestQuestion; index: number }) {
  const right = q.your_answer != null && q.options[q.your_answer]?.is_correct;
  return (
    <article className="card" style={{ display: 'grid', gap: 12 }}>
      <div className="button-row">
        <strong>Question {index + 1}</strong>
        {q.your_answer == null
          ? <span className="badge neutral">Not answered</span>
          : <span className={`badge ${right ? 'badge-success' : 'badge-warn'}`}>{right ? '✓ Correct' : '✗ Incorrect'}</span>}
      </div>
      <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{q.text}</p>
      <div style={{ display: 'grid', gap: 8 }}>
        {q.options.map((o, i) => (
          <div key={i} style={{ ...optionRowStyle(false), cursor: 'default', flexDirection: 'column', gap: 4,
            borderColor: o.is_correct ? '#16a34a' : q.your_answer === i ? '#d97706' : 'var(--border-strong)' }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <span><strong>{OPTION_LETTERS[i]}.</strong> {o.text}</span>
              {o.is_correct && <span className="badge badge-success">Correct answer</span>}
              {q.your_answer === i && <span className="badge neutral">Your answer</span>}
            </div>
            {o.reason && <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{o.reason}</span>}
          </div>
        ))}
      </div>
      {q.explanation && (
        <div className="da-alert alert-info">
          <strong>Explanation</strong>
          <span style={{ whiteSpace: 'pre-wrap' }}>{q.explanation}</span>
        </div>
      )}
      {q.hint && <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>Hint: {q.hint}</span>}
    </article>
  );
}

export default function StudentQuestPage() {
  const params = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const id = Number(params.id);

  const questQuery = useQuery({ queryKey: queryKeys.studentQuest(id), queryFn: () => questsService.get(id) });
  const quest = questQuery.data;
  const attemptId = quest?.current_attempt_id ?? null;

  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);
  const [hintLoading, setHintLoading] = useState<number | null>(null);
  // The question whose hint the student is being asked to pay for.
  const [hintToBuy, setHintToBuy] = useState<number | null>(null);
  // Same cache entry as the nav's star count, so this adds no request.
  const starsQuery = useQuery({ queryKey: queryKeys.myStars, queryFn: () => pointsService.getMyPoints() });
  const balance = starsQuery.data?.balance ?? null;
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    setAnswers(attemptId ? loadAnswers(attemptId) : {});
  }, [attemptId]);

  const choose = (questionId: number, option: number) => {
    if (!attemptId) return;
    setAnswers((prev) => {
      const next = { ...prev, [questionId]: option };
      sessionStorage.setItem(storageKey(attemptId), JSON.stringify(next));
      return next;
    });
  };

  const show = (detail: StudentQuestDetail) => queryClient.setQueryData(queryKeys.studentQuest(id), detail);

  const start = async () => {
    setBusy(true);
    try {
      show(await questsService.start(id));
      queryClient.invalidateQueries({ queryKey: queryKeys.studentQuests });
    } catch (err) {
      notifications.show({ title: 'Error', message: errorDetail(err, 'Could not start the quest'), color: 'red' });
      questQuery.refetch();
    } finally {
      setBusy(false);
    }
  };

  const revealHint = async (questionId: number) => {
    if (!attemptId || !quest) return;
    setHintLoading(questionId);
    try {
      const { hint, stars_spent } = await questsService.revealHint(id, attemptId, questionId);
      show({ ...quest, questions: quest.questions.map((q) => (q.id === questionId ? { ...q, hint, hint_unlocked: true } : q)) });
      if (stars_spent > 0) refreshStars(queryClient);
    } catch (err) {
      notifications.show({ title: 'Error', message: errorDetail(err, 'Could not open the hint'), color: 'red' });
      refreshStars(queryClient); // e.g. not enough stars: show the real balance
    } finally {
      setHintLoading(null);
      setHintToBuy(null);
    }
  };

  // A hint already paid for opens straight away; otherwise confirm the spend first.
  const askForHint = (q: StudentQuestQuestion) => (q.hint_unlocked ? revealHint(q.id) : setHintToBuy(q.id));

  const submit = async () => {
    if (!attemptId) return;
    setBusy(true);
    try {
      const detail = await questsService.submit(id, attemptId, answers);
      sessionStorage.removeItem(storageKey(attemptId));
      setConfirmOpen(false);
      show(detail);
      // A pass can earn stars and tier progress, so refresh those too.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.studentQuests }),
        queryClient.invalidateQueries({ queryKey: queryKeys.myStars }),
        queryClient.invalidateQueries({ queryKey: queryKeys.myStarBadges }),
        queryClient.invalidateQueries({ queryKey: queryKeys.myStarsHistory }),
      ]);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setConfirmOpen(false);
      notifications.show({ title: 'Error', message: errorDetail(err, 'Could not submit the quest'), color: 'red' });
      questQuery.refetch();
    } finally {
      setBusy(false);
    }
  };

  const error = questQuery.error ? errorDetail(questQuery.error, 'Could not load the quest') : null;
  const unanswered = quest ? quest.questions.filter((q) => answers[q.id] === undefined).length : 0;
  const latest = quest?.attempts.filter((a) => a.submitted_at).at(-1);

  return (
    <ProtectedRoute requiredRole={UserRole.STUDENT}>
      <DashboardLayout>
        <div className="page-head">
          <div>
            <h2>{quest?.title ?? 'Quest'}</h2>
            {quest?.description && <p style={{ whiteSpace: 'pre-wrap' }}>{quest.description}</p>}
          </div>
          <div className="button-row">
            <button className="btn btn-secondary" onClick={() => router.push('/student/quests')}>
              <IconBack />
              All Quests
            </button>
          </div>
        </div>

        {questQuery.isLoading && (
          <div className="loading-center">
            <div className="spinner" />
            <span>Loading quest…</span>
          </div>
        )}

        {error && (
          <div className="da-alert alert-error" role="alert">
            <strong>Error</strong>
            <span>{error}</span>
          </div>
        )}

        {quest && (
          <div style={{ display: 'grid', gap: 16, maxWidth: 860 }}>
            <article className="card" style={{ display: 'grid', gap: 10 }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <span className={`badge ${quest.difficulty}`}>{capitalize(quest.difficulty)}</span>
                {quest.topics.map((t) => <span key={t.key} className="badge brand-badge">{t.label}</span>)}
                <span className="badge neutral">⭐ +{quest.stars} at {quest.pass_percent}%</span>
              </div>
              <div style={{ display: 'grid', gap: 4, fontSize: 13, color: 'var(--text-muted)' }}>
                <span>{quest.question_count} {quest.question_count === 1 ? 'question' : 'questions'} · Attempts {quest.attempts_used} of {quest.max_attempts}</span>
                <span>{quest.due_at ? `Due ${formatQuestDate(quest.due_at)}` : 'No due date'}</span>
                <span>
                  {quest.answers_revealed
                    ? 'Answers are shown below.'
                    : 'Answers will be shown when your lecturer releases them.'}
                </span>
              </div>
              {latest && !attemptId && (
                <div className={`da-alert ${(latest.percent ?? 0) >= quest.pass_percent ? 'alert-success' : 'alert-info'}`}>
                  <strong>Attempt {latest.attempt_number}: {latest.score} / {latest.max_score} ({latest.percent}%)</strong>
                  <span>
                    {(latest.percent ?? 0) >= quest.pass_percent
                      ? `You reached ${quest.pass_percent}%.`
                      : `Reach ${quest.pass_percent}% to earn the stars and count toward higher topic tiers.`}
                    {quest.best_percent != null && ` Best so far: ${quest.best_percent}%.`}
                  </span>
                </div>
              )}
              {!attemptId && (
                <div className="button-row" style={{ justifyContent: 'flex-start' }}>
                  <button className="btn btn-brand" onClick={start} disabled={!quest.can_start || busy}>
                    <IconPlay />
                    {busy ? 'Starting…' : quest.attempts_used > 0 ? 'Try Again' : 'Start Quest'}
                  </button>
                  {!quest.can_start && quest.reason_cannot_start && (
                    <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{quest.reason_cannot_start}</span>
                  )}
                </div>
              )}
            </article>

            {attemptId && (
              <>
                {quest.questions.map((q, i) => (
                  <AttemptQuestion
                    key={q.id}
                    q={q}
                    index={i}
                    chosen={answers[q.id]}
                    onChoose={(option) => choose(q.id, option)}
                    onHint={() => askForHint(q)}
                    hintLoading={hintLoading === q.id}
                    hintCost={quest.hint_cost}
                    balance={balance}
                  />
                ))}
                <div className="button-row" style={{ justifyContent: 'flex-end' }}>
                  <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                    {quest.questions.length - unanswered} of {quest.questions.length} answered
                  </span>
                  <button className="btn btn-brand" onClick={() => setConfirmOpen(true)} disabled={busy}>
                    Submit Quest
                  </button>
                </div>
              </>
            )}

            {!attemptId && quest.answers_revealed && quest.questions.map((q, i) => (
              <RevealedQuestion key={q.id} q={q} index={i} />
            ))}
          </div>
        )}

        {hintToBuy !== null && quest && (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="buy-hint-title">
            <div className="modal">
              <h3 id="buy-hint-title">Use Stars for a Hint</h3>
              <p>
                Spend <strong>{quest.hint_cost} ⭐</strong> to see the hint for Question{' '}
                {quest.questions.findIndex((q) => q.id === hintToBuy) + 1}?
                {balance !== null && <> You have {balance} ⭐.</>} You pay once: the hint stays unlocked on
                later attempts. Your marks are not affected, but using a hint rules out the Perfectionist badge
                for this attempt.
              </p>
              <div className="button-row" style={{ justifyContent: 'flex-end' }}>
                <button className="btn btn-secondary" onClick={() => setHintToBuy(null)} disabled={hintLoading !== null}>Cancel</button>
                <button className="btn btn-brand" onClick={() => revealHint(hintToBuy)} disabled={hintLoading !== null}>
                  {hintLoading !== null ? 'Opening…' : `Spend ${quest.hint_cost} ⭐`}
                </button>
              </div>
            </div>
          </div>
        )}

        {confirmOpen && (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="submit-quest-title">
            <div className="modal">
              <h3 id="submit-quest-title">Submit Quest</h3>
              <p>
                {unanswered > 0
                  ? <><strong>{unanswered} {unanswered === 1 ? 'question is' : 'questions are'} unanswered</strong> and will be marked wrong. </>
                  : null}
                Once submitted, this attempt can&apos;t be changed.
              </p>
              <div className="button-row" style={{ justifyContent: 'flex-end' }}>
                <button className="btn btn-secondary" onClick={() => setConfirmOpen(false)} disabled={busy}>Cancel</button>
                <button className="btn btn-brand" onClick={submit} disabled={busy}>{busy ? 'Submitting…' : 'Submit'}</button>
              </div>
            </div>
          </div>
        )}
      </DashboardLayout>
    </ProtectedRoute>
  );
}
