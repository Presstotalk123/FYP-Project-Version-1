# Database Rescue

Database Rescue is a mission-only SQL debugging competition. Students join and open independent incidents in any order; there are no pre-tests or post-tests. Competition runs and points are separate from ordinary SQL practice attempts and mastery.

## Practice competition

The student home and Competition pages feature a **Practice competition** with three ready-to-play Easy SQL debugging questions: filtering passing scores, removing duplicate workshop names, and sorting a price list. It is available to every class, including students with no assigned class, with no participation window or leaderboard.

Students select **Start practice**, then **Start new attempt** whenever they want a fresh set of answers, hints and progress. Attempts are unlimited. Answers remain final within an attempt; starting again retains earlier drafts, submissions and grades on the backend. Each attempt pins its question versions and point settings, so admin edits affect new attempts without changing work already started.

Practice does not record or display an attempt number. Internal session IDs separate fresh work from retained answers. Existing databases automatically remove the old counter while preserving sessions, question versions and submissions.

Admins/staff select **Edit practice competition** in Competition management to edit its title, description, points or selection of exactly three approved Easy questions. Use the question edit links to change an incident, validate and approve a new version, then select that version and save the practice competition. All three questions must share the competition topic. Regular published competitions remain frozen and retain their single-attempt rules.

Use **Create practice competition** in Competition management to create another practice competition, including after deleting the starter. Select exactly three approved Easy questions and choose **Publish practice competition** when ready. The ordinary creation form also has a **Competition type** selector. Deleting a competition preserves its incident library and historical submissions; creating a replacement does not restore the deleted competition. The newest published practice competition appears on the student home page, and all published practice competitions appear on the Competition page.

Practice content is prepared idempotently on the first local student or admin page visit and is never reset on later visits. The normal additive competition migration creates the practice-attempt table and adds a nullable unique origin key for the starter competition. No manual seed command is needed. The API still honors `COMPETITIONS_ENABLED`.

## Preview the presentation examples locally

The disposable demo uses the real Competition APIs with a temporary database. It includes the two requested examples from **Presentation slides 22.10.26.pptx**, slides 5–8:

| Incident                | Difficulty | Points | Fault                                                                |
| ----------------------- | ---------- | ------ | -------------------------------------------------------------------- |
| Empty student directory | Easy       | 10     | Student ID used instead of department ID in the join                 |
| Missing residents       | Medium     | 20     | Ticket-status filter in WHERE removes residents with no open tickets |

Visible records, complaints, SQL and expected behaviour follow the presentation. Each incident also has three private fixtures covering additional IDs, shared names, multiple matches, zero counts and empty data. Repairs are compared by output; equivalent SQL can pass. Reference SQL and private expected rows stay on the backend.

From the repository root, start the demo backend in PowerShell:

```powershell
.\.venv\Scripts\python.exe backend\competition_tests\browser_server.py
```

In a second terminal:

```powershell
cd frontend
$env:NEXT_PUBLIC_API_BASE_URL="http://127.0.0.1:8017/api/v1"
$env:NEXT_PUBLIC_MICROSOFT_CLIENT_ID="00000000-0000-0000-0000-000000000001"
$env:NEXT_PUBLIC_GOOGLE_CLIENT_ID="competition-local-preview"
npm.cmd run dev -- --hostname 127.0.0.1 --port 3017
```

Open **http://127.0.0.1:3017/login**. This preview uses local demo accounts; the Google/Microsoft buttons need real OAuth credentials and do not work with the placeholder IDs above. In this local page's browser developer console, run:

```javascript
{
  const role = "student"; // Change to "staff" for management.
  const response = await fetch(`http://127.0.0.1:8017/test-token/${role}`);
  if (!response.ok) throw new Error("Demo sign-in failed");
  const { token } = await response.json();
  localStorage.setItem("access_token", token);
  location.href =
    role === "staff" ? "/admin/competitions" : "/student/competitions";
}
```

The token endpoint exists only in this loopback demo server. Other application sections require the full backend. Stop either server with Ctrl+C. **Restart the demo backend after changing its packaged examples; all demo work resets on restart.** Development frontend changes refresh automatically.

The competition preview also responds to the shared header's heartbeat, page-leave and star-balance requests. Presence calls are authenticated no-ops, and the demo star balance is zero; competition answer points still use the real Competition APIs. Restart `browser_server.py` after updating its code to load these preview handlers.

## Enable and prepare a real cohort

1. Install backend requirements and run `python run_competition_migration.py` from `backend/` against the intended existing metadata database. This adds the 13 Competition tables without resetting application data. Local SQLite app startup also creates missing tables. **Do not run the legacy `create_tables.py` for an upgrade; it contains destructive reset logic.**
2. Configure a private persistent `COMPETITION_DB_PATH`, accessible to all serving workers. Back up the metadata database and preserve fixture storage. Metadata also stores schema/seed manifests to rebuild missing fixture files.
3. Use the full application's normal API URL, CORS and SSO configuration. Sign in as staff/admin and open **Competition**. Staff authoring works while `COMPETITIONS_ENABLED=False`.
4. Choose **Prepare starter drafts**. This idempotently prepares six bank adaptations (175, 183, 181, 1378, 1581, 1068) plus the two slide examples. It never approves or publishes them. Alternatively import a Question or extracted JSON under **Question sources**.
5. Review source permission, complaints, business rules, difficulty, SQL and explicit expected outputs. Confirm the oracle, validate all scenarios and approve an immutable version. Automatically adapted sources start with duplicate scenario placeholders: replace those with distinct witness/boundary records before validation.
6. Assemble approved incidents into a topic competition. Any mix of difficulties is allowed, including Easy/Medium only. Select the class groups, participation window, answer points and leaderboard tie rule. Publication rejects reused incident identities/schemas and freezes content/scoring.
7. Publish, set `COMPETITIONS_ENABLED=True` and restart the backend. The authenticated capability endpoint makes the student Competition tab visible without a frontend build flag.

Published independent competition definitions remain frozen, including while unpublished; source/draft edits do not alter running competitions. Unpublish hides a competition from students, and republishing restores access to retained work. Unapprove removes incident versions from future competition selection while existing competitions retain their snapshots. Delete removes an item from management and, for competitions, student access; historical versions, submissions and participation records are retained. Update the access window to reopen retained work. Existing databases retain legacy test columns and records without deletion, but those tests are no longer accessible or required. Historical point values for existing published missions remain frozen.

## Student flow and scoring

Join → open a complaint → inspect records and SQL → submit an answer → return to the competition dashboard. Unsubmitted incidents can be attempted in any order. Submission is final: submitted missions cannot be reopened for editing or submitted again, including through another tab or direct API requests.

The presentation examples use **Correct / Incorrect**, an editable SQL query and a **Short explanation**, matching the slides. An incorrect verdict requires a repair attempt. A correct verdict judges the original query. There is no extra mandatory investigation-run or multi-field report for these single-query examples. Both supplied examples contain semantic faults; a repair paired with the wrong verdict does not earn the SQL portion of points.

Bank adaptations can retain the fuller investigation report: a recorded run, evidence, selected component/cause, repair SQL and consequence explanation. Drafts autosave with revisions; stale writes return a conflict. Submitted reports are immutable snapshots. Preview and check repairs before submitting; accepted answers cannot be edited.

Participation completes automatically once every required incident has a nonempty submitted answer, independently of correctness, points, judging availability or speed. Saving drafts and running/checking SQL do not count as submissions. The optional feedback survey then becomes available.

Competitions use **10/20/30 maximum answer points for Easy/Medium/Hard** by default. Each submission earns 75% of that maximum when all SQL checks pass, plus 25% multiplied by its explanation grade divided by 10. For example, a correct Easy repair with explanation 0/10 earns 7.5/10, explanation 5/10 earns 8.75/10, and explanation 10/10 earns 10/10. Each incident accepts one final submission. For historical records with multiple attempts, the best weighted total is preserved. No points are awarded simply for submitting. Checkpoints do not reduce points. Default ranking is answer points descending, then elapsed time from joining to the first accepted successful report for the most recently restored incident. Retries of retained submissions and technical judging delays do not change that incident's award/time. Staff may disable the time tie rule so equal points share rank. A topic badge requires two restored incidents, including a medium/hard incident.

A judging failure retains the accepted answer and participation credit. Retrying its idempotency key, or staff selecting **Retry retained judgement**, rejudges the frozen report even after closing. The SQL portion is counted only after successful SQL judging. An available explanation grade can contribute its portion independently.

Staff can record audited diagnosis/explanation rubric scores and export participation, latest mission outcomes (including missing answers), submissions, events, runs and survey responses. Configure `RESEARCH_EXPORT_SALT` for pseudonymous exports; existing staff/test-group exclusions apply. Narrative and SQL exports remain restricted research data.

## Explanation grading and local configuration

The rubric is `backend/app/data/competition_explanation_rubric.json`: fault diagnosis (0?5) and effect on application results (0?5), total 10. Azure grades the written reasoning against the approved incident version's instructor-authored `fault_cause`, business rules and original/reference SQL. A correct SQL query alone earns no explanation credit. Instructor reviews override automatic marks, including in answer points; retained historical 0?3 reviews are normalized using their original total of 6.

The backend loads `backend/.env` using an absolute path, regardless of the launch directory. Existing `AI_PROVIDER=azure_openai`, `AI_API_KEY`, `AI_MODEL` (deployment name) and `AI_AZURE_ENDPOINT` are sufficient when the optional competition/ERD Azure overrides are unset. Restart an already-running backend after changing configuration or code. The disposable preview resets its temporary database when restarted.

A grading failure retains the submission and any earned 75% SQL portion; the explanation contribution is pending. Students can select **Retry explanation grading** under **Submitted answers** on the competition dashboard, including after the participation window closes. This retries the same retained submission without resubmitting SQL or adding another attempt. A later successful grade updates answer points, ranking and exports automatically. Successful grading retries are cached. Existing retained submissions use the same weighted calculation without rewriting their immutable reports or frozen point maxima. Badges and restoration timestamps still depend on SQL restoration.

The dashboard displays submitted answers' explanation grades, weighted answer points and SQL/explanation breakdown. The dashboard and leaderboard preserve the best total per incident for historical records with multiple submissions. Restricted submission exports show that submission's weighted points; outcome exports show the best incident points alongside the latest report's rubric marks.

Run `python -m pytest backend/competition_tests -q` for the regression suite. `backend/competition_tests/check_explanation_cases.py --case E8 --show` prints the exact "im not too sure" test case. Add `--live` with configured credentials to assess it with real Azure. The optional `RESCUE_TEST_MOCK_EXPLANATION_GRADING=1` preview mode always supplies 9/10 for UI testing; use `0` for real grading.

## Authoring and execution contracts

- Source imports retain original content/hash, identity, parser version and diagnostics. The serving backend creates fixture files.
- The canonical dialect is SQLite, using pinned SQLGlot 30.25.0. Supported generated AST mutations are LEFT→INNER, DISTINCT removal, EXISTS inversion and nullable COUNT. Curated incidents also use wrong join keys, reversed comparisons and WHERE filters on LEFT JOINs.
- Definitions contain 1–4 components, exactly one private culprit, one visible scenario and 2–5 hidden scenarios. A verdict-style incident has one component. Every scenario has explicit expected columns and positional rows. NULL, duplicates, exact whitespace, ordering and numeric tolerance are handled explicitly.
- Validation runs reference and initial SQL against all scenarios. References must match reviewed outputs. Faulty SQL must execute and reproduce the visible complaint; healthy components must remain correct. Distinct fixtures and registered templates are required. Finite tests check fixture coverage, not mathematical SQL equivalence.
- Limits: 20,000 SQL characters, 200 preview rows, 2,000 judged rows, 1 MB output, 5 seconds/query and 15 seconds/overall judging. Each table has at most 2,000 fixture rows. Queries are single read-only SELECTs with an authorizer and deadline; writes, attachments, extensions and randomness are blocked.
- Public responses use an explicit allow list. References, source metadata, private culprit annotations, hidden data and expected outputs are never bundled with student pages.
- Immutable incident artifacts pin source identity/hash and parser version; competition hashes pin selected versions and scoring. Client-provided results and points are never trusted.

## Source utilities

Run imports from `backend/`:

```text
python scripts/prepare_competition_sources.py ../leetcode_questions.json --dry-run
python scripts/prepare_competition_sources.py ../leetcode_questions.json --authorised --api http://localhost:8000/api/v1
```

Writes require a real staff token in `AKELA_ADMIN_TOKEN` and run in idempotent batches. The default API URL is local. From the repository root, `backend/scripts/build_competition_pilot.py` rebuilds bank drafts, and `backend/scripts/build_competition_slides.py` rebuilds the presentation manifest with explicit expected rows. Neither approves generated content.

## Verification

```text
python -m pytest backend/competition_tests -q
cd frontend
npx tsc --noEmit
npx eslint src/components/competition src/app/student/competitions src/app/admin/competitions src/services/competition.service.ts src/types/competition.types.ts
npm run build
npm run test:competition
```

Browser tests need a build with `NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8017/api/v1`, dummy public SSO IDs and installed Chrome (or `PLAYWRIGHT_CHANNEL=chromium`). Set `RESCUE_TEST_PYTHON` to a Python executable with backend dependencies when needed. Playwright starts disposable servers on 8017/3017. If your preview occupies those ports, set `RESCUE_TEST_API_PORT` and `RESCUE_TEST_WEB_PORT` to free ports and build with the matching public API URL.

Browser tests cover direct mission access, the presentation examples, editing/previewing/checking/submitting SQL, autosave/resume, final submission locks, dashboard redirects, grading retries, 75/25 weighted points, completion, staff setup and mobile layout. The GitHub workflow runs SQLite/PostgreSQL backend tests plus frontend checks. Local PostgreSQL tests require `COMPETITION_TEST_DATABASE_URL` with a database name ending in `_test`; each test uses its own disposable schema. A local PostgreSQL server was unavailable during implementation.

Tests live in `backend/competition_tests/` because this repository ignores `backend/tests/`. Existing broader lint/test debt is outside the targeted checks. Google Fonts remain an existing build-time network dependency.

## To run locally

1. Start the backend in a PowerShell terminal:

```powershell
cd "C:\1. NTU\FYP\FYP-Project-Version-1"
.\.venv\Scripts\python.exe backend\competition_tests\browser_server.py
```

2. Start the frontend in another PowerShell terminal:

```powershell
cd "C:\1. NTU\FYP\FYP-Project-Version-1\frontend"

$env:NEXT_PUBLIC_API_BASE_URL="http://127.0.0.1:8017/api/v1"
$env:NEXT_PUBLIC_MICROSOFT_CLIENT_ID="00000000-0000-0000-0000-000000000001"
$env:NEXT_PUBLIC_GOOGLE_CLIENT_ID="competition-local-preview"

npm.cmd run dev -- --hostname 127.0.0.1 --port 3017
```

### To login as test student

1. Return to http://127.0.0.1:3017/login.
2. Right click page, select inspect, select console, paste this into console:

```
{
  const role = "student"; // "staff" = admin; "student" = student
  const response = await fetch(
    `http://127.0.0.1:8017/test-token/${role}`
  );
  if (!response.ok) throw new Error("Preview login failed");
  const { token } = await response.json();
  localStorage.setItem("access_token", token);
  location.href = role === "staff"
    ? "/admin/competitions"
    : "/student/competitions";
}
```

### To login as test admin

1. Return to http://127.0.0.1:3017/login
2. Right click page, select inspect, select console, paste this into console:

```
   {
   const role = "staff"; // "staff" = admin; "student" = student
   const response = await fetch(
   `http://127.0.0.1:8017/test-token/${role}`
   );
   if (!response.ok) throw new Error("Preview login failed");
   const { token } = await response.json();
   localStorage.setItem("access_token", token);
   location.href = role === "staff"
   ? "/admin/competitions"
   : "/student/competitions";
   }
```

## Importing test cases into Developer Deployed on Azure

Deploy the practice and multi-stage feature code before importing this updated pack. Practice is available to every student with unlimited retries, no participation window and no leaderboard. The importer loads data only; it does not deploy code.

1. Sign into developer website (deployed)
2. Copy the complete file contents under backend/scripts/import_competition_dev_pack.js into that page’s browser developer console and run it.
3. When the file picker opens, select backend/app/data/database_rescue_dev_competitions.json
4. Refresh Competition management. The pack contains 22 incidents and five competitions, including Practice competition with three Easy questions. New competitions are drafts; publish them when ready.

## Multi-stage competitions

In Competition management, choose Create multi-stage competition. Write the shared story, select at least two related approved incidents for the same topic, and arrange them with Move up / Move down. Related stages may share a database schema. Multi-stage competitions remain editable after publication until the first student joins. Use Move up / Move down and Save changes to update their order. After a student joins, the editor locks the original questions and offers Create editable copy, which creates a separate draft and leaves the original student work intact.

Students start with stage 1. A submitted repair must pass every visible and hidden SQL check before the next stage opens. Preview/check runs and explanation marks do not unlock stages. Students can use Retry stage after a judged, unsuccessful submission; each earlier report is retained. Solved stages stay complete, and all stages must be solved to finish the competition.

The local preview includes DEV - Database Rescue - Campus Food Drive, with three linked stages: confirmed donations (WHERE), collection-centre coverage (LEFT JOIN), and bulk pickup totals (GROUP BY / HAVING). It is included in backend/app/data/database_rescue_dev_competitions.json, and its private reference repairs and exact datasets are in COMPETITION_DEV_TEST_CASES.md. Restart the disposable preview to load the updated pack.
