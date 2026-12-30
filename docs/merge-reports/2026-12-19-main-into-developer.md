# Merge report: main into developer (2026-12-19)

## Summary

- **Merge:** `origin/main` (`a693358`) into `developer` (`dcdecd9`, fast-forwarded from `origin/developer` first).
- **Method:** `git merge --no-ff --no-commit origin/main`. The merge is resolved and staged but **not committed**.
- **Size:** 90 files changed (18 added, 72 modified), +3408 / -470 lines against `developer`.
- **Conflicts:** 4 files, 11 conflict hunks. All were additive: each side added something different in the same place, so every resolution keeps both sides. No code from either branch was dropped.
- **Dependencies:** the merged `backend/requirements.txt` and `frontend/package.json` are identical to `developer`'s, because main changed neither.

## What main brought in (33 commits)

- ERD grading in the course notation: connector checks, reflexive relationships, numbers on extra relationships, and the deductions list in the student Rubric tab.
- Assessments: staff can flag a student with a reason, the students table sorts by any column, and anti-cheat (fullscreen, tab-switch warnings, a paste block, an integrity notice on copy, a per-assessment toggle).
- SQL: a concept filter under the SQL category, collapsible, sorted by concept weight. Per-concept scaffolding levels.
- Labs: read-only mode, numbered task dropdowns, kept paragraph spacing, a Database tab on SQL questions, and column names shown in their original case.
- Akela query result fixes.
- The competition MVP added and then reverted (net zero).

## Conflicts and resolutions

### 1. `backend/app/main.py` (1 hunk)

Both sides appended to the startup `ALTER TABLE` list, which adds columns that `create_all` cannot add to existing SQLite tables.

| Side | Added |
|---|---|
| developer | `quests.answers_released_at` |
| main | `concept_mastery.scaffolding_level`, `assessments.anti_cheat_enabled` |

**Resolution:** all three statements are kept.

### 2. `backend/app/models/__init__.py` (1 hunk)

| Side | Change |
|---|---|
| developer | Imports for RA, competition, stars, quest, attendance and normalization models. `__all__` reformatted to one name per line. |
| main | Added `"AssessmentStudentFlag"` to the single-line `__all__`. The import of the model itself merged without a conflict. |

**Resolution:** developer's version, with `"AssessmentStudentFlag"` added to its multi-line `__all__`.

### 3. `frontend/src/app/admin/problems/page.tsx` (5 hunks)

| Hunk | developer | main | Resolution |
|---|---|---|---|
| React import | `useEffect` | `Fragment` | `Fragment, useState, useMemo, useEffect` |
| Module imports | `raProblems` helpers | `QuestionConceptRef`, `ConceptFilterList`, `ConceptListToggle` | Both |
| Data hooks | `useRaQuestions()` and the `?category=ra` effect | `conceptsQuery` (`/lad/concepts`) | Both |
| Start of `filtered` | Normalization category check | `weightOf` helper, `return` changed to `const rows =` | main's structure plus developer's normalization check |
| Category checks in `filtered` | RA category check | `activeConcept` check | Both |

The tail of `filtered` (main's weight sort over `rows`) merged cleanly and now depends on main's structure. That is why main's shape was kept and developer's checks were moved into it.

### 4. `frontend/src/app/student/page.tsx` (4 hunks)

| Hunk | developer | main | Resolution |
|---|---|---|---|
| React and top imports | `StudentPracticeCompetition`, `normalizationService`, `useAuth` | `Fragment` | Both |
| Module imports | `raProblems` helpers | concept filter imports | Both |
| State | `useStarBadges()` | `concept`, `conceptsOpen` state | Both |
| `filtered` | Normalization and RA category checks | `weightOf`, `rows`, `activeConcept` check | main's structure plus both developer checks |

These parts merged cleanly and were checked by hand to make sure they agree:
- The saved-filter restore accepts developer's `normalization` and `ra` categories, and main's concept only under `sql`.
- `?category=ra` still overrides the saved filter.
- Clicking any category, including Normalization and RA, clears the concept.

## Interactions to be aware of

- The concept filter applies only under SQL (`activeConcept` is `null` for every other category), so it never hides Normalization or RA questions.
- `/lad/concepts` failing only hides the concept sub-list, and normalization failing shows developer's "temporarily unavailable" notice. Each degrades without blocking the other.

## Tests written for the conflicts

### Backend: `backend/tests/merge/` (gitignored, like the rest of `backend/tests`)

- `test_merge_main_into_developer.py`, with `_startup_probe.py`, has 27 tests:
  - It builds a database, drops the three conflicting `ALTER TABLE` columns, restarts `app.main`, and asserts all three come back.
  - `AssessmentStudentFlag` is exported and its table is created.
  - Every name in `__all__` resolves, and none appears twice.
  - developer's RA, stars, quest, attendance and normalization tables are registered and created.
  - Routes from both sides are mounted: flag, `/lad/concepts`, RA, normalization, competitions, quests, points, leaderboard, attendance.
- `browser_server.py` is a disposable seeded backend for the browser tests (port 8021).

### Frontend: `frontend/merge-tests/question-lists.spec.ts` with `playwright.merge.config.ts`

There are 19 Playwright tests, run against both the student Questions page and the staff Problems page:
- Every type is listed with the right category counts.
- main's concept filter narrows the list and sorts by weight. The seed data makes the default order differ from the weight order, so the sort is really exercised.
- The concept list collapses and expands.
- developer's Normalization, RA and ERD categories each show only their own questions.
- Switching category clears the concept, and search still works on top of the category.
- Saved filters survive a reload, for both main's concept and developer's categories.
- `?category=ra` opens the RA category.

## Verification results

| Check | Result |
|---|---|
| No conflict markers left in the tree | Pass |
| `npm run typecheck` | Pass |
| `eslint` on both merged pages | Pass |
| `npm run build` | Pass |
| Backend merge tests (27) | 27 passed |
| Frontend merge browser tests (19) | 19 passed |
| Full regression by subagents | No product regressions. One test fixture fixed (see below) |

How to run the tests:

```powershell
cd backend; <python with requirements.txt> -m pytest tests/merge -q
cd frontend; $env:MERGE_TEST_PYTHON="<python with requirements.txt>"; npm run build; npx playwright test --config=playwright.merge.config.ts
```

## Environment notes (not caused by the merge)

- `backend/.env` holds `DEV_LOGIN_ENABLED`, which `developer`'s `Settings` does not define. With that file, `app.main` will not start on this branch, so the merge tests bypass `.env`.
- The shared `backend/venv` is missing developer's packages (`lark`, `z3-solver`, `pypdf`, `python-pptx`, and newer `sqlglot` and `openai`). The tests ran in a separate venv pinned to the shared venv's versions plus those packages. Run `pip install -r backend/requirements.txt` before running the backend locally on this branch.
- `frontend/node_modules` was missing `@xyflow/react` and `katex`. `npm install` added them. `package-lock.json` was restored, so the lockfile is unchanged.

## Regression testing (subagents)

Three subagents checked the merged tree in parallel. They compared failures against `origin/developer` and `origin/main`, using throwaway worktrees or builds where needed.

### Backend: full suite against both parents

| Tree | Passed | Failed | Errors |
|---|---|---|---|
| Merged | 1056 | 59 | 1 |
| origin/developer | 943 | 107 | 32 |
| origin/main | 706 | 54 | 47 |

- `backend/competition_tests`: 163 passed and 1 skipped on both the merged tree and developer. The skip needs PostgreSQL.
- **None of the merged-tree failures is caused by the merge.**
  - 55 failures and 1 collection error fail the same way on both parents. They are tests in the gitignored test folder that are ahead of the committed code: uncommitted ERD course-notation work and dev login.
  - 5 RA tests expect RA to be off, but developer's `config.py` sets `RA_ENABLED = True`. They fail the same way on developer.
- **Startup:** a fresh SQLite database starts, and `/health` returns 200. The merged app has 265 OpenAPI paths and 69 tables, which is exactly developer's plus main's. No route or column from either side is missing.

### Frontend: existing suites

- `typecheck` passes.
- `lint`: 18 errors, all of which also appear on developer and/or main. None is new.
- Merge suite: 19/19.
- Competition suite: 16/16. This needs a build with `NEXT_PUBLIC_API_BASE_URL` set as in CI, and `monaco-editor` installed.
- Normalization suite: 5/7.
  - **One failure was caused by the merge, and it was a test problem: `:218` "assessment wrapper hides all correctness feedback".** main's anti-cheat is on by default, so its fullscreen gate covered the test assessment and blocked keyboard input.
  - **Fix:** `backend/tests/normalization/browser_server.py`, a tracked test fixture, now creates its assessment with `anti_cheat_enabled=0`. The test passes after the fix. No product code changed.
  - **Two failures are not from the merge:** `:65` and `:117` expect a 100% overall score but get 50%. Developer commit `e0b9835` changed partial scoring, and both tests fail the same way on an `origin/developer` build.

### Browser smoke test of features from both branches: 36/37

| Branch | Feature | Result |
|---|---|---|
| main | Sorting the students table, and flagging a student with a reason | Pass |
| main | Anti-cheat toggle, the fullscreen prompt, and copy/paste events on an SQL question | Pass |
| main | SQL question Database tab | Pass |
| main | Read-only labs, numbered lab tasks, and paragraph spacing | Pass |
| main | Concept filter on both lists | Pass |
| main | ERD deductions | Not tested: it needs an LLM-graded submission. Both pages load cleanly. |
| developer | RA pages (question, edit, analytics, playground) | Pass |
| developer | Normalization workspace and edit pages | Pass |
| developer | Competitions | Pass |
| developer | Quests (staff and student) | Pass |
| developer | Leaderboard and stars | Pass |
| developer | Attendance | Pass |
| developer | AskNarelle management | 503 from its API: `ASKNARELLE_API_URL` is unset in the test environment. This is intended, and the merge did not touch `chatbot_management.py`. |

### Environment issues found (not caused by the merge)

- `frontend/node_modules` is missing `monaco-editor`, although the lockfile lists it. Run `npm ci` to restore it.
- `backend/.env` holds `DEV_LOGIN_ENABLED`, which this branch rejects.
- `backend/venv` needs `pip install -r backend/requirements.txt`.
