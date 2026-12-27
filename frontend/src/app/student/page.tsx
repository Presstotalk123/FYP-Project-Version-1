'use client';

import { StudentPracticeCompetition } from '@/components/competition/PracticeCompetitionCard';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { normalizationService } from '@/services/normalization.service';
import { useAuth } from '@/contexts/AuthContext';
import { useRouter } from 'next/navigation';
import { useDebouncedValue } from '@mantine/hooks';
import { Popover } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import { ProtectedRoute } from '@/components/common/ProtectedRoute';
import { DashboardLayout } from '@/components/common/DashboardLayout';
import { LoginCalendar } from '@/components/common/LoginCalendar';
import { PlatformUsageTable } from '@/components/common/PlatformUsageTable';
import { UserRole } from '@/types/user.types';
import { ERDiagramQuestionListItem } from '@/types/er-diagram.types';
import { questionService } from '@/services/question.service';
import { attemptService } from '@/services/attempt.service';
import { erDiagramService } from '@/services/er-diagram.service';
import { settingsService } from '@/services/settings.service';
import { loginActivityService } from '@/services/loginActivity.service';
import { ladService } from '@/services/lad.service';
import { queryKeys } from '@/services/query-keys';
import { byReadmeOrder } from '@/utils/questionOrder';
import { QuestionConceptRef } from '@/types/question.types';
import { ConceptFilterList, ConceptListToggle } from '@/components/common/ConceptFilterList';
// Relational Algebra (FYP): a category of this list while RA is switched on.
import {
  RA_CATEGORY, RA_CATEGORY_LABEL, RaCardBadges, raCategoryFromUrl, raQuestionUrl, raStudentItems, useRaQuestions,
} from '@/components/ra/raProblems';
import { useERAbility } from '@/hooks/use-er-ability';
import { useStarBadges } from '@/hooks/use-star-badges';
import { StarBadge, starsSuffix } from '@/components/common/StarBadge';
import { toERQuestionSubject } from '@/permissions/er-ability';

// The pooled-questions shape mirrors /admin/problems: every source is mapped
// into one uid-namespaced row list, sorted in DATABASE_README_EN.md order (see
// byReadmeOrder), and category / search / difficulty all filter client-side
// across the pool. Labs and assessments deliberately stay on their own pages.
type StudentProblemType = 'normalization-question' | 'sql-question' | 'erd-question' | 'ra-question';
type CategoryFilter = 'normalization' | 'all' | 'sql' | 'erd' | typeof RA_CATEGORY;

interface PooledQuestion {
  uid: string;
  id: number;
  title: string;
  problemType: StudentProblemType;
  /** Lowercase; used for both filtering and the badge class. */
  difficulty: string;
  created_by?: number;
  createdByRole?: string;
  created_at: string;
  // SQL questions imported from LeetCode carry a problem number; ERD questions leave it
  // undefined and sort in the non-LeetCode group (see byReadmeOrder).
  leetcode_id?: number | null;
  // SQL only: concept tags, for the concept filter under "SQL".
  concepts?: QuestionConceptRef[];
  completed?: boolean;
  attempts_count?: number;
  /** ERD only. SQL counts its attempts; ERD records no per-attempt tally, so all
   *  the list can say is that something was graded but did not pass. */
  attempted?: boolean;
  /** RA only: sub-questions on one schema, and how many the student has solved. */
  target?: string;
  bestScore?: number | null;
  feedbackHidden?: boolean;
  parts_total?: number;
  parts_solved?: number;
}

const difficultyClass: Record<string, string> = {
  easy: 'easy',
  medium: 'medium',
  hard: 'hard',
};

// One-shot handoff: saved right before entering a lab, consumed (and cleared)
// on the next mount of this page so it never affects unrelated visits.
const SCROLL_STORAGE_KEY = 'student-problems-scroll';

// Difficulty + category filters, persisted per-tab so returning from a lab keeps
// the student's place in the filtered list. Unlike the scroll key this is NOT
// one-shot — it survives repeated round-trips for the whole session.
const FILTER_STORAGE_KEY = 'student-problems-filters';

const capitalize = (value: string): string =>
  value.charAt(0).toUpperCase() + value.slice(1);

const IconSearch = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
  </svg>
);
const IconCheck = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="20 6 9 17 4 12"/>
  </svg>
);
const IconRefresh = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/>
    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
  </svg>
);
const IconTrash = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
    <path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
  </svg>
);
const IconFlame = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true">
    <path d="M12 2s4 3.5 4 8a4 4 0 0 1-8 0c0-1 .3-1.8.6-2.4C7 8.5 6 10.6 6 13a6 6 0 0 0 12 0c0-5-6-11-6-11z"/>
  </svg>
);
const IconCalendar = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/>
    <line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
  </svg>
);

export default function StudentDashboard() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const normalization = useQuery({ queryKey: queryKeys.normalizationQuestions(user?.id ?? 0), queryFn: normalizationService.list, refetchOnMount: true });
  const normalizationProgress = useQuery({ queryKey: queryKeys.normalizationProgress(user?.id ?? 0), queryFn: normalizationService.progress, refetchOnMount: true });
  const ability = useERAbility();
  const [category, setCategory] = useState<CategoryFilter>('all');
  const { starsFor } = useStarBadges();
  // SQL concept id, only meaningful while category is 'sql'.
  const [concept, setConcept] = useState<number | null>(null);
  // Survives category switches, so collapsing once keeps it collapsed.
  const [conceptsOpen, setConceptsOpen] = useState(true);
  const [difficulty, setDifficulty] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [debouncedSearch] = useDebouncedValue(search, 500);
  const [deletingErdId, setDeletingErdId] = useState<number | null>(null);
  const ra = useRaQuestions();

  // Session-cached (see providers.tsx). SQL is fetched once UNFILTERED — all
  // filtering is client-side across the pool, matching /admin/problems — so the
  // param-encoded key is pinned to its no-filter variant (SqlWorkspace's prefix
  // invalidation still hits it). Progress is invalidated when a question is
  // solved in the workspace; `erdQuestions` is shared with the staff Problems
  // page and force-refetched by ERQuestionForm after a save.
  // refetchOnMount: true reloads a list on return only if a workspace marked it out
  // of date (data stays "fresh" until then), so "✓ Completed" shows without a reload.
  const questionsQuery = useQuery({
    queryKey: queryKeys.studentQuestions({ difficulty: 'all', search: '' }),
    queryFn: () => questionService.getQuestions({}),
    refetchOnMount: true,
  });
  const progressQuery = useQuery({
    queryKey: queryKeys.studentProgress,
    queryFn: () => attemptService.getProgress(),
    refetchOnMount: true,
  });
  const erdQuery = useQuery({
    queryKey: queryKeys.erdQuestions,
    queryFn: () => erDiagramService.getQuestions(),
  });
  const erdProgressQuery = useQuery({
    queryKey: queryKeys.studentErdProgress,
    queryFn: () => erDiagramService.getProgress(),
    refetchOnMount: true,
  });
  // Decides whether the author badge is worth showing (see the badge row below).
  // Deliberately not in the loading gate: the list must not wait on it, and until
  // it resolves the badge is simply absent.
  const erdSettingsQuery = useQuery({
    queryKey: queryKeys.erdSettings,
    queryFn: () => settingsService.getErdSettings(),
  });
  const showAuthorBadge = erdSettingsQuery.data?.student_authoring_enabled ?? false;
  // Names and groups for the concept filter. Like the settings query, kept out of
  // the loading gate: if it fails, only the concept sub-list is missing.
  const conceptsQuery = useQuery({
    queryKey: queryKeys.ladConcepts,
    queryFn: () => ladService.listConcepts(),
  });

  // Login-activity streak + calendar. `calMonth` is the month the calendar is
  // showing (1-12); paging the calendar refetches only that month's active days,
  // while the streak stays global. Defaults to the current (browser) month.
  const now = new Date();
  const [calYear, setCalYear] = useState(now.getFullYear());
  const [calMonth, setCalMonth] = useState(now.getMonth() + 1);
  const loginActivityQuery = useQuery({
    queryKey: queryKeys.studentLoginActivity(calYear, calMonth),
    queryFn: () => loginActivityService.getSummary(calYear, calMonth),
    // Keep the prior month's data on screen while a newly-navigated month loads,
    // so the streak badge never blanks and the calendar doesn't flash empty.
    // (Stale dates carry their own year-month, so they can't mis-highlight the
    // new grid; `isFetching` dims it until the real data arrives.)
    placeholderData: (prev) => prev,
  });
  const streak = loginActivityQuery.data?.current_streak ?? 0;
  const activeDates = useMemo(
    () => new Set(loginActivityQuery.data?.active_dates ?? []),
    [loginActivityQuery.data],
  );

  // Per-day platform time for the same month the calendar shows. Reuses the
  // calendar's year/month paging so the two stay in sync in the Activity popover.
  const usageQuery = useQuery({
    queryKey: queryKeys.studentUsage(calYear, calMonth),
    queryFn: () => loginActivityService.getUsage(calYear, calMonth),
    placeholderData: (prev) => prev,
  });

  const pool = useMemo<PooledQuestion[]>(() => {
    const sqlQuestions = questionsQuery.data ?? [];
    const erdQuestions = erdQuery.data ?? [];
    const progressData = progressQuery.data ?? [];
    const progressMap = new Map(progressData.map((p) => [p.question_id, p]));
    // Only attempted questions come back, so a missing entry means untouched.
    const erdProgressMap = new Map(
      (erdProgressQuery.data ?? []).map((p) => [p.question_id, p]),
    );

    return [
      ...sqlQuestions.map((q) => {
        const prog = progressMap.get(q.id);
        return {
          uid: `sql-${q.id}`,
          id: q.id,
          title: q.title,
          problemType: 'sql-question' as StudentProblemType,
          difficulty: q.difficulty.toLowerCase(),
          created_at: q.created_at,
          leetcode_id: q.leetcode_id,
          concepts: q.concepts ?? [],
          completed: prog?.completed || false,
          attempts_count: prog?.attempts_count || 0,
        };
      }),
      ...erdQuestions.map((e: ERDiagramQuestionListItem) => {
        const prog = erdProgressMap.get(e.id);
        return {
          uid: `erd-${e.id}`,
          id: e.id,
          title: e.title,
          problemType: 'erd-question' as StudentProblemType,
          difficulty: e.difficulty_label.toLowerCase(),
          created_by: e.created_by,
          createdByRole: e.created_by_role,
          created_at: e.created_at,
          completed: prog?.completed ?? false,
          attempted: prog !== undefined,
        };
      }),
      ...(normalization.data ?? []).map(q => {
        const p = normalizationProgress.data?.find(p => p.question_id === q.id);
        return { uid: `normalization-${q.id}`, id: q.id, title: q.title, problemType: 'normalization-question' as StudentProblemType,
          difficulty: q.difficulty, created_by: q.created_by, created_at: q.created_at, target: q.target_normal_form,
          completed: p?.completed, attempted: (p?.attempt_count ?? 0) > 0, bestScore: p?.best_score, feedbackHidden: p?.feedback_hidden };
      }),
      ...raStudentItems(ra.questions),
    ].sort(byReadmeOrder);
  }, [questionsQuery.data, erdQuery.data, progressQuery.data, erdProgressQuery.data, ra.questions, normalization.data, normalizationProgress.data]);

  // Counts reflect the unfiltered pool, like the Problems sidebar.
  const categoryCounts = useMemo(() => {
    const sql = pool.filter((p) => p.problemType === 'sql-question').length;
    const erd = pool.filter((p) => p.problemType === 'erd-question').length;
    const raCount = pool.filter((p) => p.problemType === 'ra-question').length;
    return { all: pool.length, sql, erd, ra: raCount, normalization: pool.filter(p => p.problemType === 'normalization-question').length };
  }, [pool]);

  // Questions per concept, over the unfiltered pool like the category counts.
  const conceptCounts = useMemo(() => {
    const counts = new Map<number, number>();
    for (const p of pool) {
      for (const t of p.concepts ?? []) counts.set(t.concept_id, (counts.get(t.concept_id) ?? 0) + 1);
    }
    return counts;
  }, [pool]);

  // Gated on the category too, so a concept can never narrow the ERD or All lists.
  const activeConcept = category === 'sql' ? concept : null;

  const filtered = useMemo(() => {
    const term = debouncedSearch.trim().toLowerCase();
    const weightOf = (p: PooledQuestion) =>
      p.concepts?.find((t) => t.concept_id === activeConcept)?.weight;

    const rows = pool.filter((p) => {
      if (category === 'normalization' && p.problemType !== 'normalization-question') return false;
      if (category === 'sql' && p.problemType !== 'sql-question') return false;
      if (category === 'erd' && p.problemType !== 'erd-question') return false;
      if (category === RA_CATEGORY && p.problemType !== 'ra-question') return false;
      if (activeConcept !== null && weightOf(p) === undefined) return false;
      if (term && !p.title.toLowerCase().includes(term)) return false;
      if (difficulty !== 'all' && p.difficulty !== difficulty) return false;
      return true;
    });

    // Most relevant first: questions where the concept is central (high weight)
    // before ones that only touch it, README order within the same weight.
    if (activeConcept === null) return rows;
    return rows.sort((a, b) => (weightOf(b) ?? 0) - (weightOf(a) ?? 0) || byReadmeOrder(a, b));
  }, [pool, category, activeConcept, debouncedSearch, difficulty]);

  const loading = (category === 'normalization' && (normalization.isLoading || normalizationProgress.isLoading)) || questionsQuery.isLoading || progressQuery.isLoading || erdQuery.isLoading || ra.isLoading;
  const loadError = questionsQuery.error || progressQuery.error || erdQuery.error || ra.error;
  const error = loadError
    ? ((loadError as { response?: { data?: { detail?: string } } }).response?.data?.detail || 'Failed to load questions')
    : null;
  const refreshing = questionsQuery.isFetching || progressQuery.isFetching || erdQuery.isFetching;
  const refresh = () => {
    normalization.refetch();
    normalizationProgress.refetch();
    questionsQuery.refetch();
    progressQuery.refetch();
    erdQuery.refetch();
  };

  // Restore scroll position once, after the list has finished loading (so
  // the cards are actually in the DOM), when returning from a lab.
  const restoredScrollRef = useRef(false);

  useEffect(() => {
    if (restoredScrollRef.current || loading) return;
    restoredScrollRef.current = true;

    let raw: string | null = null;
    try {
      raw = window.sessionStorage.getItem(SCROLL_STORAGE_KEY);
      window.sessionStorage.removeItem(SCROLL_STORAGE_KEY); // one-shot: consume regardless of outcome
    } catch {
      return;
    }
    if (raw === null) return;

    const y = Number(raw);
    if (!Number.isFinite(y)) return;

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.scrollTo({ top: y, behavior: 'auto' });
      });
    });
  }, [loading]);

  // Restore the difficulty + category filters once on mount (done in an effect,
  // not a lazy initializer, to avoid an SSR/client hydration mismatch). Values
  // are validated against their known unions so stale storage can't put the UI
  // in an invalid state.
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(FILTER_STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        if (saved.category === 'all' || saved.category === 'sql' || saved.category === 'erd'
          || saved.category === 'normalization' || saved.category === RA_CATEGORY) {
          setCategory(saved.category);
        }
        // A concept only applies under SQL, so one saved beside another category is dropped.
        if (saved.category === 'sql' && typeof saved.concept === 'number') {
          setConcept(saved.concept);
        }
        if (['all', 'easy', 'medium', 'hard'].includes(saved.difficulty)) {
          setDifficulty(saved.difficulty);
        }
        if (typeof saved.conceptsOpen === 'boolean') {
          setConceptsOpen(saved.conceptsOpen);
        }
      }
    } catch {
      // best-effort only — never let bad storage break the page
    }
    // The old /ra page sends students here with ?category=ra; that wins over storage.
    if (raCategoryFromUrl()) setCategory(RA_CATEGORY);
  }, []);

  // Persist on change. Skip the very first render so the default `all`/`all`
  // state can't overwrite a saved value before the restore effect's update
  // lands — only real changes (restored values or user picks) get written.
  const skipInitialPersist = useRef(true);
  useEffect(() => {
    if (skipInitialPersist.current) {
      skipInitialPersist.current = false;
      return;
    }
    try {
      window.sessionStorage.setItem(
        FILTER_STORAGE_KEY,
        JSON.stringify({ category, concept, conceptsOpen, difficulty }),
      );
    } catch {
      // best-effort only
    }
  }, [category, concept, conceptsOpen, difficulty]);

  const handleQuestionClick = (item: PooledQuestion) => {
    try {
      window.sessionStorage.setItem(SCROLL_STORAGE_KEY, String(window.scrollY));
    } catch {
      // best-effort only — never block navigation on storage failures
    }
    router.push(item.problemType === 'normalization-question' ? `/student/workspace/${item.id}?type=normalization` : item.problemType === 'erd-question' ? `/er-diagram/${item.id}`
      : item.problemType === 'ra-question' ? raQuestionUrl(item.id) : `/student/workspace/${item.id}`);
  };

  const handleDeleteErdQuestion = async (questionId: number) => {
    if (!window.confirm(`Delete ER question #${questionId}?`)) return;
    try {
      setDeletingErdId(questionId);
      await erDiagramService.deleteQuestion(questionId);
      // Remove from the cached raw list in place — no re-fetch; the derived
      // pool re-renders. Same key as the staff Problems page.
      queryClient.setQueryData<ERDiagramQuestionListItem[]>(queryKeys.erdQuestions, (old) =>
        old?.filter((item) => item.id !== questionId)
      );
    } catch (err) {
      const e = err as { response?: { data?: { detail?: string } }; message?: string };
      notifications.show({
        color: 'red',
        message: e.response?.data?.detail || e.message || 'Failed to delete ER question',
      });
    } finally {
      setDeletingErdId(null);
    }
  };

  const categories: { key: CategoryFilter; label: string; count: number }[] = [
    { key: 'all', label: 'All questions', count: categoryCounts.all },
    { key: 'normalization', label: 'Normalization', count: categoryCounts.normalization },
    { key: 'sql', label: 'SQL', count: categoryCounts.sql },
    { key: 'erd', label: 'ERD', count: categoryCounts.erd },
    ...(ra.enabled ? [{ key: RA_CATEGORY, label: RA_CATEGORY_LABEL, count: categoryCounts.ra }] : []),
  ];

  return (
    <ProtectedRoute requiredRole={UserRole.STUDENT}>
      <DashboardLayout>
        <StudentPracticeCompetition />
        <div style={{ display: 'flex', gap: '28px', alignItems: 'flex-start', minHeight: '100%' }}>
          {/* Left category sidebar — same anatomy as /admin/problems */}
          {/* Scrolls on its own once the SQL concept list makes it taller than the viewport. */}
          <div style={{ width: '180px', flexShrink: 0, display: 'flex', flexDirection: 'column', gap: '8px', position: 'sticky', top: '84px', alignSelf: 'flex-start', maxHeight: 'calc(100vh - 100px)', overflowY: 'auto' }}>
            <span style={{ fontSize: '12px', fontWeight: 650, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '4px', padding: '0 12px', letterSpacing: '0.05em' }}>
              Categories
            </span>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              {categories.map((cat) => {
                const active = category === cat.key;
                return (
                  <Fragment key={cat.key}>
                  {/* A wrapper rather than nesting: the SQL row's collapse toggle is
                      a button too, and buttons can't contain buttons. */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                  <button
                    onClick={() => {
                      setCategory(cat.key);
                      setConcept(null);
                    }}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '10px 12px',
                      borderRadius: 'var(--radius)',
                      border: 'none',
                      background: active ? 'var(--surface-brand)' : 'transparent',
                      color: active ? 'var(--brand-lilac)' : 'var(--brand-charcoal)',
                      fontWeight: active ? 750 : 650,
                      fontSize: '14px',
                      width: '100%',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'background 140ms ease, color 140ms ease',
                    }}
                  >
                    <span>{cat.label}</span>
                    <span style={{ fontSize: '12px', opacity: 0.8 }}>{cat.count}</span>
                  </button>
                  {cat.key === 'sql' && active && conceptCounts.size > 0 && (conceptsQuery.data?.length ?? 0) > 0 && (
                    <ConceptListToggle open={conceptsOpen} onToggle={() => setConceptsOpen((o) => !o)} />
                  )}
                  </div>
                  {cat.key === 'sql' && active && (
                    <ConceptFilterList
                      concepts={conceptsQuery.data ?? []}
                      counts={conceptCounts}
                      selected={concept}
                      onSelect={setConcept}
                      collapsed={!conceptsOpen}
                    />
                  )}
                  </Fragment>
                );
              })}
            </div>
          </div>

          {/* Main content */}
          <div style={{ flex: 1, minWidth: 0 }}>
            {/* Header */}
            <div className="page-head">
              <div>
                <h2>Questions</h2>
                <p>All SQL and ER diagram practice questions in one place.</p>
              </div>
              <div className="button-row">
                {/* Login streak — consecutive days (SGT) ending today. Hidden while
                    the first fetch is in flight so it doesn't flash "No streak". */}
                {!loginActivityQuery.isLoading && (
                  <span
                    className={`badge ${streak > 0 ? 'badge-warn' : 'neutral'}`}
                    title="Consecutive days you've logged in"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                  >
                    <IconFlame />
                    {streak > 0 ? `${streak} day${streak === 1 ? '' : 's'} streak` : 'No streak yet'}
                  </span>
                )}
                <Popover width="auto" position="bottom-end" shadow="md" withinPortal>
                  <Popover.Target>
                    <button className="btn btn-secondary" title="View your login activity">
                      <IconCalendar />
                      Activity
                    </button>
                  </Popover.Target>
                  <Popover.Dropdown>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 340 }}>
                      <LoginCalendar
                        activeDates={activeDates}
                        year={calYear}
                        month={calMonth}
                        loading={loginActivityQuery.isFetching}
                        onNavigate={(y, m) => {
                          setCalYear(y);
                          setCalMonth(m);
                        }}
                      />
                      <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
                        <PlatformUsageTable
                          days={usageQuery.data?.days ?? []}
                          totalSeconds={usageQuery.data?.total_seconds ?? 0}
                          allTimeSeconds={usageQuery.data?.all_time_seconds}
                          allTimeDays={usageQuery.data?.all_time_active_days}
                          loading={usageQuery.isFetching}
                        />
                      </div>
                    </div>
                  </Popover.Dropdown>
                </Popover>
                <button className="btn btn-secondary" onClick={refresh} disabled={refreshing} title="Reload latest data from the server">
                  <IconRefresh />
                  {refreshing ? 'Refreshing…' : 'Refresh'}
                </button>
              </div>
            </div>

            {/* Filters */}
            <div className="filters">
              <select
                className="da-select"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value)}
                style={{ width: 200 }}
                aria-label="Filter by difficulty"
              >
                <option value="all">All Difficulties</option>
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
              <div style={{ position: 'relative', flex: 1, maxWidth: 420 }}>
                <span style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }}>
                  <IconSearch />
                </span>
                <input
                  type="text"
                  className="da-input"
                  placeholder="Search questions…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  style={{ width: '100%', paddingLeft: 34 }}
                  aria-label="Search questions"
                />
              </div>
            </div>

            {/* Loading */}
            {loading && (
              <div className="loading-center">
                <div className="spinner" />
                <span>Loading questions…</span>
              </div>
            )}

            {/* Error */}
            {error && (
              <div className="da-alert alert-error" role="alert">
                <strong>Error</strong>
                <span>{error}</span>
              </div>
            )}

            {/* Pooled questions grid */}
            {!!(normalization.error || normalizationProgress.error) && <div className="da-alert alert-info" role="alert">
              {normalization.error ? 'Normalization questions are temporarily unavailable. You can still use the other question types.' : 'Normalization progress could not be loaded. You can still open questions.'}
            </div>}
            {!loading && !error && (
              filtered.length === 0 ? (
                <p style={{ color: 'var(--text-muted)', textAlign: 'center', marginTop: 40 }}>
                  {pool.length === 0 ? 'No questions available yet.' : 'No questions match your filters.'}
                </p>
              ) : (
                <div className="grid-3">
                  {filtered.map((item) => (
                    <article
                      key={item.uid}
                      className="card question-card"
                      onClick={() => handleQuestionClick(item)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => e.key === 'Enter' && handleQuestionClick(item)}
                      aria-label={`${item.problemType === 'erd-question' ? 'ER question'
                        : item.problemType === 'ra-question' ? 'Relational algebra question' : 'Question'}: ${item.title}`}
                    >
                      <div className="button-row" style={{ marginBottom: 8 }}>
                        {/* Clamped to two lines, as this title was when it sat in
                            its own paragraph below — titles are free text and a
                            long one would otherwise set the height of every card
                            in its grid row. `flex: 1` holds the delete button right. */}
                        <h3 style={{
                          margin: 0, fontSize: 15, flex: 1, minWidth: 0,
                          display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                        }}>
                          {item.title}
                        </h3>
                        {item.problemType === 'erd-question' &&
                          item.created_by !== undefined &&
                          ability.can('delete', toERQuestionSubject({ created_by: item.created_by })) && (
                            <button
                              className="btn btn-ghost"
                              style={{ minHeight: 26, padding: '0 6px', flexShrink: 0 }}
                              disabled={deletingErdId === item.id}
                              aria-label={`Delete ER question ${item.id}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteErdQuestion(item.id);
                              }}
                              onKeyDown={(e) => e.stopPropagation()}
                            >
                              <IconTrash />
                            </button>
                          )}
                      </div>

                      {/* One row, read left to right: who wrote it (only when that can
                          vary — see below), what kind of question it is, how hard, then
                          the student's own progress. Wrapping, not shrinking — the
                          badges do not all fit across a narrow card.

                          `marginTop: auto` pins the row to the bottom of the card, which
                          .question-card makes a flex column for exactly this. Titles
                          clamp to two lines but may take one, and the grid stretches
                          every card to the tallest in its row; without this the badges
                          would sit at whatever height each title happened to end. */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 'auto' }}>
                        {/* Author badge, shown only while staff allow students to write
                            ERD questions. With authoring off every question is staff-
                            written, so the badge would say "Staff" on every card it can
                            appear on and distinguish nothing.

                            ERD only: QuestionListItem carries no author role, and SQL
                            questions are staff-only anyway (create_question is gated by
                            require_staff_role). Admins count as staff deliberately —
                            what a student cares about is whether a peer wrote it, not
                            which kind of account did. */}
                        {showAuthorBadge &&
                          item.problemType === 'erd-question' &&
                          item.createdByRole && (
                            <span className="badge neutral">
                              {item.createdByRole === 'student' ? 'Student' : 'Staff'}
                            </span>
                          )}
                        {/* Tested per type rather than as an either/or, so a third
                            problem type added later shows no badge until someone gives
                            it one, instead of silently inheriting SQL's.

                            Blue rather than /admin/problems' green for SQL: there the
                            type and difficulty sit in separate table columns, here they
                            are adjacent, and badge-success is the same green as easy. */}
                        {item.problemType === 'erd-question' && (
                          <span className="badge brand-badge">ERD</span>
                        )}
                        {item.problemType === 'sql-question' && (
                          <span className="badge badge-info">SQL</span>
                        )}
                        {item.problemType === 'normalization-question' && <>
                          <span className="badge badge-info">Normalization · {item.target}</span>
                          {item.feedbackHidden ? item.attempted && <span className="badge neutral">Submitted</span>
                            : <span className="badge neutral">{item.completed ? 'Completed' : item.attempted ? 'Attempted' : 'New'}{item.bestScore != null ? ` · ${item.bestScore}%` : ''}</span>}
                        </>}
                        {item.problemType === 'ra-question' && (
                          <span className="badge badge-ra">RA</span>
                        )}
                        <span className={`badge ${difficultyClass[item.difficulty] || 'neutral'}`}>
                          {capitalize(item.difficulty)}
                        </span>
                        {/* Each problem type has its own id space, so the lookup must use
                            the card's own kind. RA's badge is in RaCardBadges. SQL/ERD merge
                            into their green Completed badge; normalization's status badge
                            is neutral, so its stars stay a badge of their own. */}
                        {(item.problemType === 'sql-question' || item.problemType === 'erd-question') && (
                          <StarBadge
                            stars={starsFor(item.problemType === 'erd-question' ? 'er_question' : 'question', item.id)}
                            mergedIntoCompleted={item.completed}
                          />
                        )}
                        {item.problemType === 'normalization-question' && !item.feedbackHidden && (
                          <StarBadge stars={starsFor('normalization_question', item.id)} />
                        )}
                        {item.problemType === 'sql-question' &&
                          (item.completed ? (
                            <span className="badge badge-success">
                              <IconCheck />
                              Completed{starsSuffix(starsFor('question', item.id))}
                            </span>
                          ) : (item.attempts_count || 0) > 0 ? (
                            <span className="badge neutral">
                              {item.attempts_count} {(item.attempts_count || 0) === 1 ? 'attempt' : 'attempts'}
                            </span>
                          ) : null)}
                        {/* Same Completed badge as SQL, off the grader's "pass" verdict.
                            The fallback is "Attempted" rather than a count: an ERD
                            conversation keeps only the latest grade, so there is no
                            attempt tally to show. */}
                        {item.problemType === 'erd-question' &&
                          (item.completed ? (
                            <span className="badge badge-success">
                              <IconCheck />
                              Completed{starsSuffix(starsFor('er_question', item.id))}
                            </span>
                          ) : item.attempted ? (
                            <span className="badge neutral">Attempted</span>
                          ) : null)}
                        {item.problemType === 'ra-question' && (
                          <RaCardBadges item={item} completedBadge={(
                            <span className="badge badge-success">
                              <IconCheck />
                              Completed{starsSuffix(starsFor('ra_question', item.id))}
                            </span>
                          )} />
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )
            )}
          </div>
        </div>
      </DashboardLayout>
    </ProtectedRoute>
  );
}
