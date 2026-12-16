# Azure development competition test cases

Private instructor material: this file contains repairs, hidden datasets and answer keys. Do not put it in frontend/public or show it to students.

The pack creates **DEV - Database Rescue - Easy** (5 verdict incidents, 50 maximum points), **DEV - Database Rescue - Medium** (10 verdict incidents, 200 maximum points), **DEV - Database Rescue - Investigation** (1 medium investigation incident with two queries, 20 maximum points), **Practice competition** (3 easy verdict incidents, 30 maximum points), and **DEV - Database Rescue - Campus Food Drive** (3 related stages, 50 maximum points). The four DEV competitions use the joins topic; Practice uses sql-basics. Each incident contains exactly one incorrect query; I01 also includes a healthy reader summary. Practice covers filtering (P01), DISTINCT (P02), and sorting (P03), and allows unlimited retries.

## Run these locally

The disposable local preview automatically includes all five competitions, already approved and published, alongside the original presentation competition. Start or restart it from the repository root with `.\.venv\Scripts\python.exe backend\competition_tests\browser_server.py`, then open http://127.0.0.1:3017/student/competitions using the local student login described in COMPETITION_README.md. Staff can see all 22 imported incidents under Incident Management. No browser importer is needed locally. Restarting this preview restores the original examples and resets its temporary student work; the full application and Azure databases are unaffected.

## Add these to the deployed development site

The deployment workflow watches `developer`; deploying code does not insert competition data. Deploy the practice and multi-stage competition features before importing this updated pack: the backend must accept config.practice and config.multi_stage, support repeatable practice sessions, and enforce stage prerequisites. The importer uses the staff API to load data; it does not deploy code.

1. Sign in as an admin/staff at https://proud-stone-0ec93a000.2.azurestaticapps.net/ and open Competition management.
2. Open `backend/scripts/import_competition_dev_pack.js`, copy its complete contents and run it in the browser developer console on that site. A small import panel appears at the top right of the webpage. Click its Choose File control and select `backend/app/data/database_rescue_dev_competitions.json`. `Promise <pending>` is normal while the script waits for your file. Closing the file picker keeps the panel open so you can retry; Cancel import closes it without making requests. The script uses your existing access token locally; do not paste your token or password into this chat.
3. The script creates/validates/approves the 22 incidents and creates all five competitions as **drafts**. It never publishes, changes existing definitions or creates student submissions. Re-running reuses identical content, including the original Easy/Medium competitions if already imported; conflicting titles stop with an error. A failed run may leave reusable drafts; fix the cause and rerun.
4. In Competition management, open each new competition. For the four DEV competitions, choose the intended test class groups and participation window, save, then Publish. For Practice competition, keep practice mode, all class groups, no dates and no leaderboard; publish it to show the prominent practice card. Empty class groups mean every student can see a published competition. If the student Competition tab is hidden, configure `COMPETITIONS_ENABLED=True` on the Azure backend and restart it.
5. Use a student in an allowed class group. Easy should have 5 missions and 50 maximum points; Medium should have 10 missions and 200 maximum points; Investigation should have 1 mission and 20 maximum points. Campus Food Drive should have three stages and 50 maximum points, with stages 2 and 3 initially locked. A failed submission must leave later stages locked; use Retry stage to submit a new repair. Only a successful submitted repair unlocks the next stage; merely checking a repair or receiving explanation points cannot unlock it. Practice should have 3 Easy missions and 30 maximum points. A submitted answer is final within its session; students can start Practice again without limit. Each restart clears the current answers and points without displaying an attempt number.

The script is restricted to the supplied development site's origin and its deployed backend, https://aidb-backend.azurewebsites.net/api/v1. It does not rely on Azure management credentials or direct database access. Once the feature is deployed, no additional commits or pushes are needed to import this data.

## Exact student test inputs

For E01-E05, M01-M10, P01-P03 and S01-S03 select **Incorrect**. Paste **Reference repair SQL** below into the SQL editor and **Complete explanation** into Short explanation. Preview and check the repair before submitting. I01 uses the investigation report workflow described below, without a Correct / Incorrect choice.

- Complete explanation: proposed diagnosis 4-5/5 and effect 4-5/5; SQL passes all fixtures (three for practice, four for the other incidents). Easy answer points should be 9.5-10/10, Medium 19-20/20 if both criteria fall in those bands. LLM marks can vary; these bands are calibration expectations.
- Correct repair + exact explanation `im not too sure`: expected explanation 0/10; Easy 7.5/10 or Medium 15/20. SQL correctness must not earn explanation marks.
- Original faulty SQL + exact explanation `im not too sure`: SQL must fail at least the visible fixture; expected explanation 0/10 and answer points 0.
- Correct repair + blank explanation: submission must be rejected and the mission must remain editable.
- Correct verdict + correct repair pasted: the original faulty SQL is judged, so SQL points must be 0; the declared verdict contradicts the fault. Use the Incorrect verdict for valid repairs.
- After an accepted submission: return to that competition's Dashboard; show the points and grade; remove the mission edit/review link. Opening its old URL returns to Dashboard. API draft edits/new submissions must return 409 until an unsolved story stage is explicitly retried. Solved story stages stay complete. Other available, unsubmitted missions remain editable.
- For independent competitions, after all required answers, including incorrect ones: participation is Complete and optional feedback appears. No additional completion points are awarded. The Medium and Campus Food Drive competitions can earn the topic badge: Easy has no Medium/Hard incident, and Investigation has only one mission whereas the badge requires two restorations. Campus Food Drive includes medium stages and completes only after all three stages are solved.
- Grading failure: retain the final answer and any 75% SQL points; explanation is pending, not a fabricated zero. Retry explanation grading from Dashboard without creating another submission.

For the food-drive story, use Retry stage after an unsuccessful submission; a solved stage stays complete, and all three stages must be solved to complete participation. For Practice, use Start new attempt to start a fresh session and test another answer variant; earlier submissions remain available to staff. For the independent DEV competitions, use another test student or create a separate competition with the same approved incidents to test another answer variant. Do not try to overwrite the first submission.

## Exact incident authoring fields and datasets

The importer fills these automatically. For manual entry choose Create Incident > Create from scratch. In Overview use topic `joins` for E/M/I/S incidents and `sql-basics` for P01-P03, with the stated difficulty. For E01-E05 and M01-M10 use Student response format `Single-query verdict`; in SQL & fault keep one query, name it `Application report`, and select it as faulty. For S01-S03 use `Single-query verdict` with one faulty query named `Application report`. The three stages deliberately share one schema; create a Multi-stage competition, write its shared story, and order the stages S01, S02, S03. You can reorder a published story and Save changes before any student joins. Once students join, use Create editable copy to prepare a changed order in a new draft without changing their progress. For P01-P03 use `Single-query verdict` with one faulty query named `Application query`. For I01 use `Investigation report`, retain two queries named `Reader directory` and `Reader summary`, and designate only Reader directory as faulty. Component IDs such as `report`, `directory` and `summary` are internal JSON identifiers; retain the IDs assigned by the manual form. Fill the complaint, required behaviour, schema, initial SQL, reference SQL and private cause below. In Result comparison settings enable `Require rows in the expected order` for E/M/I/S incidents and P03, leave it disabled for P01/P02, and use numeric tolerance `0`. In Datasets add the listed datasets (three for practice, four for the others) with exact expected outputs for every component, marking only `visible` as visible. Use the listed fault type, validate, approve, then select the approved versions when creating each competition. JSON null below means a database NULL cell.

## E01 - Student departments are mismatched (easy)

Fault type: `wrong_join_key:v1`. Report style: `verdict`. Faulty component ID: `report`.

**Application complaint**

The student directory shows the wrong department or loses registered students.

**Required application behaviour / component purpose**

Show each student with their department name, ordered by student_id. A student's department_id identifies their department.

**Schema SQL**

```sql
CREATE TABLE E01Departments(department_id INTEGER PRIMARY KEY, department_name TEXT);
CREATE TABLE E01Students(student_id INTEGER PRIMARY KEY, student_name TEXT, department_id INTEGER REFERENCES E01Departments(department_id));
```

**Initial faulty SQL**

```sql
SELECT s.student_id, s.student_name, d.department_name FROM E01Students s JOIN E01Departments d ON s.student_id=d.department_id ORDER BY s.student_id;
```

**Reference repair SQL**

```sql
SELECT s.student_id, s.student_name, d.department_name FROM E01Students s JOIN E01Departments d ON s.department_id=d.department_id ORDER BY s.student_id;
```

**Private fault cause / Complete explanation**

Student IDs and department IDs identify different entities. Comparing s.student_id with d.department_id loses students when those IDs do not overlap and assigns the wrong department when they happen to overlap. Match s.department_id to d.department_id instead. In the visible records Alice belongs to Business and Ben to Engineering; both students must appear once in student_id order.

**Checkpoint hints**

1. Compare the required records and counts with the displayed report.
2. Trace the join, grouping or NULL handling for a record that is missing or counted incorrectly.
3. Student IDs and department IDs identify different entities. Comparing s.student_id with d.department_id loses students when those IDs do not overlap and assigns the wrong department when they happen to overlap. Match s.department_id to d.department_id instead. In the visible records Alice belongs to Business and Ben to Engineering; both students must appear once in student_id order.

**Datasets and exact expected outputs**

Dataset `visible` (visible):

```sql
INSERT INTO E01Departments VALUES (10, 'Engineering'), (20, 'Business');
INSERT INTO E01Students VALUES (1, 'Alice', 20), (2, 'Ben', 10);
```

```json
{
  "columns": [
    "student_id",
    "student_name",
    "department_name"
  ],
  "rows": [
    [
      1,
      "Alice",
      "Business"
    ],
    [
      2,
      "Ben",
      "Engineering"
    ]
  ]
}
```

Dataset `overlapping_ids` (hidden):

```sql
INSERT INTO E01Departments VALUES (1, 'Arts'), (2, 'Science');
INSERT INTO E01Students VALUES (1, 'Dana', 2), (2, 'Eli', 1);
```

```json
{
  "columns": [
    "student_id",
    "student_name",
    "department_name"
  ],
  "rows": [
    [
      1,
      "Dana",
      "Science"
    ],
    [
      2,
      "Eli",
      "Arts"
    ]
  ]
}
```

Dataset `shared_department` (hidden):

```sql
INSERT INTO E01Departments VALUES (9, 'Law');
INSERT INTO E01Students VALUES (30, 'Same', 9), (10, 'Same', 9);
```

```json
{
  "columns": [
    "student_id",
    "student_name",
    "department_name"
  ],
  "rows": [
    [
      10,
      "Same",
      "Law"
    ],
    [
      30,
      "Same",
      "Law"
    ]
  ]
}
```

Dataset `empty` (hidden):

```sql
INSERT INTO E01Departments VALUES (5, 'Unused');
```

```json
{
  "columns": [
    "student_id",
    "student_name",
    "department_name"
  ],
  "rows": []
}
```

## E02 - Library members disappear (easy)

Fault type: `left_to_inner:v1`. Report style: `verdict`. Faulty component ID: `report`.

**Application complaint**

Members with no current loan are missing from the library member report.

**Required application behaviour / component purpose**

Show every member, one row per loan and a NULL loan_id when there is no loan. Order by member_id then loan_id.

**Schema SQL**

```sql
CREATE TABLE E02Members(member_id INTEGER PRIMARY KEY, member_name TEXT);
CREATE TABLE E02Loans(loan_id INTEGER PRIMARY KEY, member_id INTEGER REFERENCES E02Members(member_id));
```

**Initial faulty SQL**

```sql
SELECT m.member_id, m.member_name, l.loan_id FROM E02Members m INNER JOIN E02Loans l ON l.member_id=m.member_id ORDER BY m.member_id, l.loan_id;
```

**Reference repair SQL**

```sql
SELECT m.member_id, m.member_name, l.loan_id FROM E02Members m LEFT JOIN E02Loans l ON l.member_id=m.member_id ORDER BY m.member_id, l.loan_id;
```

**Private fault cause / Complete explanation**

The INNER JOIN retains only members with a matching loan, so a member without a loan disappears. A LEFT JOIN from Members to Loans preserves every member and supplies NULL for an unmatched loan_id. Ava's two loans must produce two rows, while Ben must still appear once with a NULL loan_id; DISTINCT would wrongly hide valid loan rows.

**Checkpoint hints**

1. Compare the required records and counts with the displayed report.
2. Trace the join, grouping or NULL handling for a record that is missing or counted incorrectly.
3. The INNER JOIN retains only members with a matching loan, so a member without a loan disappears. A LEFT JOIN from Members to Loans preserves every member and supplies NULL for an unmatched loan_id. Ava's two loans must produce two rows, while Ben must still appear once with a NULL loan_id; DISTINCT would wrongly hide valid loan rows.

**Datasets and exact expected outputs**

Dataset `visible` (visible):

```sql
INSERT INTO E02Members VALUES (1, 'Ava'), (2, 'Ben');
INSERT INTO E02Loans VALUES (101, 1), (102, 1);
```

```json
{
  "columns": [
    "member_id",
    "member_name",
    "loan_id"
  ],
  "rows": [
    [
      1,
      "Ava",
      101
    ],
    [
      1,
      "Ava",
      102
    ],
    [
      2,
      "Ben",
      null
    ]
  ]
}
```

Dataset `no_loans` (hidden):

```sql
INSERT INTO E02Members VALUES (9, 'Same'), (4, 'Same');
```

```json
{
  "columns": [
    "member_id",
    "member_name",
    "loan_id"
  ],
  "rows": [
    [
      4,
      "Same",
      null
    ],
    [
      9,
      "Same",
      null
    ]
  ]
}
```

Dataset `all_matched` (hidden):

```sql
INSERT INTO E02Members VALUES (3, 'Cara');
INSERT INTO E02Loans VALUES (40, 3);
```

```json
{
  "columns": [
    "member_id",
    "member_name",
    "loan_id"
  ],
  "rows": [
    [
      3,
      "Cara",
      40
    ]
  ]
}
```

Dataset `empty` (hidden):

```sql
-- Empty dataset: leave the records SQL field blank.
```

```json
{
  "columns": [
    "member_id",
    "member_name",
    "loan_id"
  ],
  "rows": []
}
```

## E03 - Outreach targets existing buyers (easy)

Fault type: `invert_exists:v1`. Report style: `verdict`. Faulty component ID: `report`.

**Application complaint**

The outreach list includes customers who already ordered and omits customers who never ordered.

**Required application behaviour / component purpose**

List the customer_id and customer_name of customers with no orders, ordered by customer_id. Customers are identified by ID.

**Schema SQL**

```sql
CREATE TABLE E03Customers(customer_id INTEGER PRIMARY KEY, customer_name TEXT);
CREATE TABLE E03Orders(order_id INTEGER PRIMARY KEY, customer_id INTEGER REFERENCES E03Customers(customer_id));
```

**Initial faulty SQL**

```sql
SELECT c.customer_id, c.customer_name FROM E03Customers c WHERE EXISTS (SELECT 1 FROM E03Orders o WHERE o.customer_id=c.customer_id) ORDER BY c.customer_id;
```

**Reference repair SQL**

```sql
SELECT c.customer_id, c.customer_name FROM E03Customers c WHERE NOT EXISTS (SELECT 1 FROM E03Orders o WHERE o.customer_id=c.customer_id) ORDER BY c.customer_id;
```

**Private fault cause / Complete explanation**

EXISTS selects customers who have an order, which reverses the outreach requirement. Correlated NOT EXISTS selects a customer only when no order belongs to that customer's ID. In the visible data Ava has two orders and must be excluded, while Ben has none and must be included once. Repeated names do not make different customers the same person.

**Checkpoint hints**

1. Compare the required records and counts with the displayed report.
2. Trace the join, grouping or NULL handling for a record that is missing or counted incorrectly.
3. EXISTS selects customers who have an order, which reverses the outreach requirement. Correlated NOT EXISTS selects a customer only when no order belongs to that customer's ID. In the visible data Ava has two orders and must be excluded, while Ben has none and must be included once. Repeated names do not make different customers the same person.

**Datasets and exact expected outputs**

Dataset `visible` (visible):

```sql
INSERT INTO E03Customers VALUES (1, 'Ava'), (2, 'Ben');
INSERT INTO E03Orders VALUES (10, 1), (11, 1);
```

```json
{
  "columns": [
    "customer_id",
    "customer_name"
  ],
  "rows": [
    [
      2,
      "Ben"
    ]
  ]
}
```

Dataset `same_name` (hidden):

```sql
INSERT INTO E03Customers VALUES (7, 'Same'), (8, 'Same');
INSERT INTO E03Orders VALUES (90, 8);
```

```json
{
  "columns": [
    "customer_id",
    "customer_name"
  ],
  "rows": [
    [
      7,
      "Same"
    ]
  ]
}
```

Dataset `no_orders` (hidden):

```sql
INSERT INTO E03Customers VALUES (20, 'Dee'), (10, 'Eli');
```

```json
{
  "columns": [
    "customer_id",
    "customer_name"
  ],
  "rows": [
    [
      10,
      "Eli"
    ],
    [
      20,
      "Dee"
    ]
  ]
}
```

Dataset `empty` (hidden):

```sql
-- Empty dataset: leave the records SQL field blank.
```

```json
{
  "columns": [
    "customer_id",
    "customer_name"
  ],
  "rows": []
}
```

## E04 - Club roster repeats members (easy)

Fault type: `remove_distinct:v1`. Report style: `verdict`. Faulty component ID: `report`.

**Application complaint**

A club member is listed several times when they attend more than one event.

**Required application behaviour / component purpose**

List each member who has attended at least one event exactly once, including their ID, ordered by member_id.

**Schema SQL**

```sql
CREATE TABLE E04Members(member_id INTEGER PRIMARY KEY, member_name TEXT);
CREATE TABLE E04Attendance(attendance_id INTEGER PRIMARY KEY, member_id INTEGER REFERENCES E04Members(member_id), event_name TEXT);
```

**Initial faulty SQL**

```sql
SELECT m.member_id, m.member_name FROM E04Members m JOIN E04Attendance a ON a.member_id=m.member_id ORDER BY m.member_id;
```

**Reference repair SQL**

```sql
SELECT DISTINCT m.member_id, m.member_name FROM E04Members m JOIN E04Attendance a ON a.member_id=m.member_id ORDER BY m.member_id;
```

**Private fault cause / Complete explanation**

The one-to-many join produces one row per attendance record, so a member attending several events is repeated. DISTINCT on both member_id and member_name reduces those rows to one per member without merging different people who share a name. Ava's two attendances should yield one roster row, Ben's single attendance one row, and Cara with no attendance no row.

**Checkpoint hints**

1. Compare the required records and counts with the displayed report.
2. Trace the join, grouping or NULL handling for a record that is missing or counted incorrectly.
3. The one-to-many join produces one row per attendance record, so a member attending several events is repeated. DISTINCT on both member_id and member_name reduces those rows to one per member without merging different people who share a name. Ava's two attendances should yield one roster row, Ben's single attendance one row, and Cara with no attendance no row.

**Datasets and exact expected outputs**

Dataset `visible` (visible):

```sql
INSERT INTO E04Members VALUES (1, 'Ava'), (2, 'Ben'), (3, 'Cara');
INSERT INTO E04Attendance VALUES (10, 1, 'Talk'), (11, 1, 'Trip'), (12, 2, 'Talk');
```

```json
{
  "columns": [
    "member_id",
    "member_name"
  ],
  "rows": [
    [
      1,
      "Ava"
    ],
    [
      2,
      "Ben"
    ]
  ]
}
```

Dataset `shared_names` (hidden):

```sql
INSERT INTO E04Members VALUES (8, 'Same'), (4, 'Same');
INSERT INTO E04Attendance VALUES (1, 8, 'A'), (2, 4, 'B'), (3, 4, 'B');
```

```json
{
  "columns": [
    "member_id",
    "member_name"
  ],
  "rows": [
    [
      4,
      "Same"
    ],
    [
      8,
      "Same"
    ]
  ]
}
```

Dataset `no_attendance` (hidden):

```sql
INSERT INTO E04Members VALUES (20, 'Dee');
```

```json
{
  "columns": [
    "member_id",
    "member_name"
  ],
  "rows": []
}
```

Dataset `empty` (hidden):

```sql
-- Empty dataset: leave the records SQL field blank.
```

```json
{
  "columns": [
    "member_id",
    "member_name"
  ],
  "rows": []
}
```

## E05 - Salary alerts select the wrong staff (easy)

Fault type: `reverse_comparison:v1`. Report style: `verdict`. Faulty component ID: `report`.

**Application complaint**

Payroll alerts identify employees earning less than their manager instead of more.

**Required application behaviour / component purpose**

Show employees whose salary is strictly greater than their own manager's salary, ordered by employee_id. Equal salaries and employees without a manager must be excluded.

**Schema SQL**

```sql
CREATE TABLE E05Employees(employee_id INTEGER PRIMARY KEY, employee_name TEXT, salary INTEGER, manager_id INTEGER REFERENCES E05Employees(employee_id));
```

**Initial faulty SQL**

```sql
SELECT e.employee_id, e.employee_name FROM E05Employees e JOIN E05Employees m ON e.manager_id=m.employee_id WHERE e.salary<m.salary ORDER BY e.employee_id;
```

**Reference repair SQL**

```sql
SELECT e.employee_id, e.employee_name FROM E05Employees e JOIN E05Employees m ON e.manager_id=m.employee_id WHERE e.salary>m.salary ORDER BY e.employee_id;
```

**Private fault cause / Complete explanation**

The self join correctly finds each employee's own manager, but the less-than comparison reverses the salary rule. Use e.salary > m.salary, excluding equal salaries. The manager without a manager has no matching self-join row and must not be reported. In the visible records only Ava earns more than Lead; Ben earns less and Peer earns the same.

**Checkpoint hints**

1. Compare the required records and counts with the displayed report.
2. Trace the join, grouping or NULL handling for a record that is missing or counted incorrectly.
3. The self join correctly finds each employee's own manager, but the less-than comparison reverses the salary rule. Use e.salary > m.salary, excluding equal salaries. The manager without a manager has no matching self-join row and must not be reported. In the visible records only Ava earns more than Lead; Ben earns less and Peer earns the same.

**Datasets and exact expected outputs**

Dataset `visible` (visible):

```sql
INSERT INTO E05Employees VALUES (1, 'Lead', 100, NULL), (2, 'Ava', 120, 1), (3, 'Ben', 80, 1), (4, 'Peer', 100, 1);
```

```json
{
  "columns": [
    "employee_id",
    "employee_name"
  ],
  "rows": [
    [
      2,
      "Ava"
    ]
  ]
}
```

Dataset `own_manager` (hidden):

```sql
INSERT INTO E05Employees VALUES (10, 'Low lead', 50, NULL), (20, 'High lead', 200, NULL), (30, 'Same', 100, 10), (40, 'Same', 100, 20);
```

```json
{
  "columns": [
    "employee_id",
    "employee_name"
  ],
  "rows": [
    [
      30,
      "Same"
    ]
  ]
}
```

Dataset `equal_and_unmanaged` (hidden):

```sql
INSERT INTO E05Employees VALUES (8, 'Lead', 90, NULL), (9, 'Equal', 90, 8), (7, 'Solo', 999, NULL);
```

```json
{
  "columns": [
    "employee_id",
    "employee_name"
  ],
  "rows": []
}
```

Dataset `empty` (hidden):

```sql
-- Empty dataset: leave the records SQL field blank.
```

```json
{
  "columns": [
    "employee_id",
    "employee_name"
  ],
  "rows": []
}
```

## M01 - Residents with no open ticket vanish (medium)

Fault type: `left_join_where:v1`. Report style: `verdict`. Faulty component ID: `report`.

**Application complaint**

The support dashboard drops residents who have no open ticket instead of showing zero.

**Required application behaviour / component purpose**

Show every resident and their number of OPEN tickets, including zero, ordered by resident_id. Ignore CLOSED and NULL statuses.

**Schema SQL**

```sql
CREATE TABLE M01Residents(resident_id INTEGER PRIMARY KEY, resident_name TEXT);
CREATE TABLE M01Tickets(ticket_id INTEGER PRIMARY KEY, resident_id INTEGER REFERENCES M01Residents(resident_id), status TEXT);
```

**Initial faulty SQL**

```sql
SELECT r.resident_id, r.resident_name, COUNT(t.ticket_id) AS open_tickets FROM M01Residents r LEFT JOIN M01Tickets t ON t.resident_id=r.resident_id WHERE t.status='OPEN' GROUP BY r.resident_id, r.resident_name ORDER BY r.resident_id;
```

**Reference repair SQL**

```sql
SELECT r.resident_id, r.resident_name, COUNT(t.ticket_id) AS open_tickets FROM M01Residents r LEFT JOIN M01Tickets t ON t.resident_id=r.resident_id AND t.status='OPEN' GROUP BY r.resident_id, r.resident_name ORDER BY r.resident_id;
```

**Private fault cause / Complete explanation**

WHERE t.status='OPEN' filters after the LEFT JOIN, removing unmatched NULL rows and residents whose only tickets are closed. Put the status predicate in ON so only open tickets match while every resident remains. COUNT(t.ticket_id) ignores the unmatched NULL and gives zero. Ava has one open ticket; Ben has none and Cara has only a closed ticket, so both Ben and Cara must appear with zero.

**Checkpoint hints**

1. Compare the required records and counts with the displayed report.
2. Trace the join, grouping or NULL handling for a record that is missing or counted incorrectly.
3. WHERE t.status='OPEN' filters after the LEFT JOIN, removing unmatched NULL rows and residents whose only tickets are closed. Put the status predicate in ON so only open tickets match while every resident remains. COUNT(t.ticket_id) ignores the unmatched NULL and gives zero. Ava has one open ticket; Ben has none and Cara has only a closed ticket, so both Ben and Cara must appear with zero.

**Datasets and exact expected outputs**

Dataset `visible` (visible):

```sql
INSERT INTO M01Residents VALUES (1, 'Ava'), (2, 'Ben'), (3, 'Cara');
INSERT INTO M01Tickets VALUES (10, 1, 'OPEN'), (11, 1, 'CLOSED'), (12, 3, 'CLOSED');
```

```json
{
  "columns": [
    "resident_id",
    "resident_name",
    "open_tickets"
  ],
  "rows": [
    [
      1,
      "Ava",
      1
    ],
    [
      2,
      "Ben",
      0
    ],
    [
      3,
      "Cara",
      0
    ]
  ]
}
```

Dataset `multiple_and_null` (hidden):

```sql
INSERT INTO M01Residents VALUES (9, 'Same'), (4, 'Same');
INSERT INTO M01Tickets VALUES (20, 4, 'OPEN'), (21, 4, 'OPEN'), (22, 9, NULL);
```

```json
{
  "columns": [
    "resident_id",
    "resident_name",
    "open_tickets"
  ],
  "rows": [
    [
      4,
      "Same",
      2
    ],
    [
      9,
      "Same",
      0
    ]
  ]
}
```

Dataset `no_tickets` (hidden):

```sql
INSERT INTO M01Residents VALUES (7, 'Dee');
```

```json
{
  "columns": [
    "resident_id",
    "resident_name",
    "open_tickets"
  ],
  "rows": [
    [
      7,
      "Dee",
      0
    ]
  ]
}
```

Dataset `empty` (hidden):

```sql
-- Empty dataset: leave the records SQL field blank.
```

```json
{
  "columns": [
    "resident_id",
    "resident_name",
    "open_tickets"
  ],
  "rows": []
}
```

## M02 - Empty projects report one worker (medium)

Fault type: `count_all:v1`. Report style: `verdict`. Faulty component ID: `report`.

**Application complaint**

Projects with no assignments incorrectly show one assigned employee.

**Required application behaviour / component purpose**

Show every project with the count of assignment records, including zero, ordered by project_id.

**Schema SQL**

```sql
CREATE TABLE M02Projects(project_id INTEGER PRIMARY KEY, project_name TEXT);
CREATE TABLE M02Assignments(assignment_id INTEGER PRIMARY KEY, project_id INTEGER REFERENCES M02Projects(project_id), employee_id INTEGER);
```

**Initial faulty SQL**

```sql
SELECT p.project_id, p.project_name, COUNT(*) AS assigned_workers FROM M02Projects p LEFT JOIN M02Assignments a ON a.project_id=p.project_id GROUP BY p.project_id, p.project_name ORDER BY p.project_id;
```

**Reference repair SQL**

```sql
SELECT p.project_id, p.project_name, COUNT(a.assignment_id) AS assigned_workers FROM M02Projects p LEFT JOIN M02Assignments a ON a.project_id=p.project_id GROUP BY p.project_id, p.project_name ORDER BY p.project_id;
```

**Private fault cause / Complete explanation**

A LEFT JOIN produces one NULL-extended row for a project with no assignments. COUNT(*) counts that placeholder and incorrectly returns one. COUNT(a.assignment_id) counts only real assignment records because the assignment primary key cannot be NULL. Thus Build has two workers while Empty must show zero; preserving the LEFT JOIN also keeps projects without any assignment.

**Checkpoint hints**

1. Compare the required records and counts with the displayed report.
2. Trace the join, grouping or NULL handling for a record that is missing or counted incorrectly.
3. A LEFT JOIN produces one NULL-extended row for a project with no assignments. COUNT(*) counts that placeholder and incorrectly returns one. COUNT(a.assignment_id) counts only real assignment records because the assignment primary key cannot be NULL. Thus Build has two workers while Empty must show zero; preserving the LEFT JOIN also keeps projects without any assignment.

**Datasets and exact expected outputs**

Dataset `visible` (visible):

```sql
INSERT INTO M02Projects VALUES (1, 'Build'), (2, 'Empty');
INSERT INTO M02Assignments VALUES (10, 1, 100), (11, 1, 200);
```

```json
{
  "columns": [
    "project_id",
    "project_name",
    "assigned_workers"
  ],
  "rows": [
    [
      1,
      "Build",
      2
    ],
    [
      2,
      "Empty",
      0
    ]
  ]
}
```

Dataset `shared_names` (hidden):

```sql
INSERT INTO M02Projects VALUES (9, 'Same'), (4, 'Same');
INSERT INTO M02Assignments VALUES (20, 9, 300);
```

```json
{
  "columns": [
    "project_id",
    "project_name",
    "assigned_workers"
  ],
  "rows": [
    [
      4,
      "Same",
      0
    ],
    [
      9,
      "Same",
      1
    ]
  ]
}
```

Dataset `no_assignments` (hidden):

```sql
INSERT INTO M02Projects VALUES (8, 'Solo');
```

```json
{
  "columns": [
    "project_id",
    "project_name",
    "assigned_workers"
  ],
  "rows": [
    [
      8,
      "Solo",
      0
    ]
  ]
}
```

Dataset `empty` (hidden):

```sql
-- Empty dataset: leave the records SQL field blank.
```

```json
{
  "columns": [
    "project_id",
    "project_name",
    "assigned_workers"
  ],
  "rows": []
}
```

## M03 - Payment joins inflate order totals (medium)

Fault type: `manual:v1`. Report style: `verdict`. Faulty component ID: `report`.

**Application complaint**

Orders with several payment records show an inflated total value of their line items.

**Required application behaviour / component purpose**

Show each order and the sum of its line-item quantity times unit_price, including zero for an order with no items. Payment records must not multiply item totals. Order by order_id.

**Schema SQL**

```sql
CREATE TABLE M03Orders(order_id INTEGER PRIMARY KEY);
CREATE TABLE M03Items(item_id INTEGER PRIMARY KEY, order_id INTEGER REFERENCES M03Orders(order_id), quantity INTEGER, unit_price INTEGER);
CREATE TABLE M03Payments(payment_id INTEGER PRIMARY KEY, order_id INTEGER REFERENCES M03Orders(order_id), amount INTEGER);
```

**Initial faulty SQL**

```sql
SELECT o.order_id, COALESCE(SUM(i.quantity*i.unit_price),0) AS item_total FROM M03Orders o LEFT JOIN M03Items i ON i.order_id=o.order_id LEFT JOIN M03Payments p ON p.order_id=o.order_id GROUP BY o.order_id ORDER BY o.order_id;
```

**Reference repair SQL**

```sql
SELECT o.order_id, COALESCE(SUM(i.quantity*i.unit_price),0) AS item_total FROM M03Orders o LEFT JOIN M03Items i ON i.order_id=o.order_id GROUP BY o.order_id ORDER BY o.order_id;
```

**Private fault cause / Complete explanation**

Joining both Items and Payments by order creates one joined row for every item/payment combination. SUM therefore counts each item's value once per payment. Payments are not needed for the required item total; remove that join or aggregate each child before joining. Order 1 has item values 20 and 20, so its total must be 40 rather than 80 despite two payments. Order 2 has no items and must remain with zero. SUM(DISTINCT item value) is invalid because different items can legitimately have equal values.

**Checkpoint hints**

1. Compare the required records and counts with the displayed report.
2. Trace the join, grouping or NULL handling for a record that is missing or counted incorrectly.
3. Joining both Items and Payments by order creates one joined row for every item/payment combination. SUM therefore counts each item's value once per payment. Payments are not needed for the required item total; remove that join or aggregate each child before joining. Order 1 has item values 20 and 20, so its total must be 40 rather than 80 despite two payments. Order 2 has no items and must remain with zero. SUM(DISTINCT item value) is invalid because different items can legitimately have equal values.

**Datasets and exact expected outputs**

Dataset `visible` (visible):

```sql
INSERT INTO M03Orders VALUES (1), (2);
INSERT INTO M03Items VALUES (10, 1, 2, 10), (11, 1, 1, 20);
INSERT INTO M03Payments VALUES (100, 1, 20), (101, 1, 20);
```

```json
{
  "columns": [
    "order_id",
    "item_total"
  ],
  "rows": [
    [
      1,
      40
    ],
    [
      2,
      0
    ]
  ]
}
```

Dataset `equal_item_values` (hidden):

```sql
INSERT INTO M03Orders VALUES (7);
INSERT INTO M03Items VALUES (20, 7, 1, 15), (21, 7, 3, 5);
INSERT INTO M03Payments VALUES (1, 7, 10), (2, 7, 10), (3, 7, 10);
```

```json
{
  "columns": [
    "order_id",
    "item_total"
  ],
  "rows": [
    [
      7,
      30
    ]
  ]
}
```

Dataset `no_payments` (hidden):

```sql
INSERT INTO M03Orders VALUES (8), (9);
INSERT INTO M03Items VALUES (30, 8, 2, 7);
```

```json
{
  "columns": [
    "order_id",
    "item_total"
  ],
  "rows": [
    [
      8,
      14
    ],
    [
      9,
      0
    ]
  ]
}
```

Dataset `empty` (hidden):

```sql
-- Empty dataset: leave the records SQL field blank.
```

```json
{
  "columns": [
    "order_id",
    "item_total"
  ],
  "rows": []
}
```

## M04 - Same-name departments share payroll (medium)

Fault type: `manual:v1`. Report style: `verdict`. Faulty component ID: `report`.

**Application complaint**

Separate departments that share a name are merged into one payroll total.

**Required application behaviour / component purpose**

Show every department's ID, name and total employee salary, including zero if unstaffed. Group departments by identity, not just their display name, and order by department_id.

**Schema SQL**

```sql
CREATE TABLE M04Departments(department_id INTEGER PRIMARY KEY, department_name TEXT);
CREATE TABLE M04Employees(employee_id INTEGER PRIMARY KEY, department_id INTEGER REFERENCES M04Departments(department_id), salary INTEGER);
```

**Initial faulty SQL**

```sql
SELECT d.department_id, d.department_name, COALESCE(SUM(e.salary),0) AS payroll FROM M04Departments d LEFT JOIN M04Employees e ON e.department_id=d.department_id GROUP BY d.department_name ORDER BY d.department_id;
```

**Reference repair SQL**

```sql
SELECT d.department_id, d.department_name, COALESCE(SUM(e.salary),0) AS payroll FROM M04Departments d LEFT JOIN M04Employees e ON e.department_id=d.department_id GROUP BY d.department_id, d.department_name ORDER BY d.department_id;
```

**Private fault cause / Complete explanation**

GROUP BY department_name merges distinct departments with the same display name and sums their employees together. Group by department_id and department_name so each department retains its own payroll. Departments 1 and 2 are both called Support but must have separate totals 100 and 250, while the unstaffed Lab stays at zero through LEFT JOIN and COALESCE. SQLite permits the faulty non-grouped ID selection, so the query executes while giving semantically wrong groups.

**Checkpoint hints**

1. Compare the required records and counts with the displayed report.
2. Trace the join, grouping or NULL handling for a record that is missing or counted incorrectly.
3. GROUP BY department_name merges distinct departments with the same display name and sums their employees together. Group by department_id and department_name so each department retains its own payroll. Departments 1 and 2 are both called Support but must have separate totals 100 and 250, while the unstaffed Lab stays at zero through LEFT JOIN and COALESCE. SQLite permits the faulty non-grouped ID selection, so the query executes while giving semantically wrong groups.

**Datasets and exact expected outputs**

Dataset `visible` (visible):

```sql
INSERT INTO M04Departments VALUES (1, 'Support'), (2, 'Support'), (3, 'Lab');
INSERT INTO M04Employees VALUES (10, 1, 100), (11, 2, 200), (12, 2, 50);
```

```json
{
  "columns": [
    "department_id",
    "department_name",
    "payroll"
  ],
  "rows": [
    [
      1,
      "Support",
      100
    ],
    [
      2,
      "Support",
      250
    ],
    [
      3,
      "Lab",
      0
    ]
  ]
}
```

Dataset `empty_same_names` (hidden):

```sql
INSERT INTO M04Departments VALUES (8, 'Same'), (4, 'Same');
```

```json
{
  "columns": [
    "department_id",
    "department_name",
    "payroll"
  ],
  "rows": [
    [
      4,
      "Same",
      0
    ],
    [
      8,
      "Same",
      0
    ]
  ]
}
```

Dataset `unique_names` (hidden):

```sql
INSERT INTO M04Departments VALUES (9, 'Arts');
INSERT INTO M04Employees VALUES (20, 9, 30), (21, 9, 40);
```

```json
{
  "columns": [
    "department_id",
    "department_name",
    "payroll"
  ],
  "rows": [
    [
      9,
      "Arts",
      70
    ]
  ]
}
```

Dataset `empty` (hidden):

```sql
-- Empty dataset: leave the records SQL field blank.
```

```json
{
  "columns": [
    "department_id",
    "department_name",
    "payroll"
  ],
  "rows": []
}
```

## M05 - Course rosters mix academic terms (medium)

Fault type: `wrong_join_key:v1`. Report style: `verdict`. Faulty component ID: `report`.

**Application complaint**

A student's enrolment is repeated against course offerings from other academic terms.

**Required application behaviour / component purpose**

Show each enrolment with the instructor of that exact course_id and term. Both columns identify an offering. Order by enrolment_id.

**Schema SQL**

```sql
CREATE TABLE M05Offerings(course_id INTEGER, term TEXT, instructor TEXT, PRIMARY KEY(course_id,term));
CREATE TABLE M05Enrolments(enrolment_id INTEGER PRIMARY KEY, student_name TEXT, course_id INTEGER, term TEXT, FOREIGN KEY(course_id,term) REFERENCES M05Offerings(course_id,term));
```

**Initial faulty SQL**

```sql
SELECT e.enrolment_id, e.student_name, e.course_id, e.term, o.instructor FROM M05Enrolments e JOIN M05Offerings o ON o.course_id=e.course_id ORDER BY e.enrolment_id;
```

**Reference repair SQL**

```sql
SELECT e.enrolment_id, e.student_name, e.course_id, e.term, o.instructor FROM M05Enrolments e JOIN M05Offerings o ON o.course_id=e.course_id AND o.term=e.term ORDER BY e.enrolment_id;
```

**Private fault cause / Complete explanation**

Course ID alone does not identify an offering because the same course runs in multiple terms. Joining only course_id combines each enrolment with instructors from other terms and duplicates rows. Add o.term=e.term to the join so the composite key matches exactly. Ava's 2026-T1 enrolment must list Dr Tan once and Ben's 2026-T2 enrolment Dr Lim once, without cross-term instructors.

**Checkpoint hints**

1. Compare the required records and counts with the displayed report.
2. Trace the join, grouping or NULL handling for a record that is missing or counted incorrectly.
3. Course ID alone does not identify an offering because the same course runs in multiple terms. Joining only course_id combines each enrolment with instructors from other terms and duplicates rows. Add o.term=e.term to the join so the composite key matches exactly. Ava's 2026-T1 enrolment must list Dr Tan once and Ben's 2026-T2 enrolment Dr Lim once, without cross-term instructors.

**Datasets and exact expected outputs**

Dataset `visible` (visible):

```sql
INSERT INTO M05Offerings VALUES (101, '2026-T1', 'Dr Tan'), (101, '2026-T2', 'Dr Lim');
INSERT INTO M05Enrolments VALUES (1, 'Ava', 101, '2026-T1'), (2, 'Ben', 101, '2026-T2');
```

```json
{
  "columns": [
    "enrolment_id",
    "student_name",
    "course_id",
    "term",
    "instructor"
  ],
  "rows": [
    [
      1,
      "Ava",
      101,
      "2026-T1",
      "Dr Tan"
    ],
    [
      2,
      "Ben",
      101,
      "2026-T2",
      "Dr Lim"
    ]
  ]
}
```

Dataset `same_term_many_courses` (hidden):

```sql
INSERT INTO M05Offerings VALUES (7, 'T1', 'A'), (8, 'T1', 'B'), (7, 'T2', 'C');
INSERT INTO M05Enrolments VALUES (9, 'Same', 8, 'T1'), (4, 'Same', 7, 'T2');
```

```json
{
  "columns": [
    "enrolment_id",
    "student_name",
    "course_id",
    "term",
    "instructor"
  ],
  "rows": [
    [
      4,
      "Same",
      7,
      "T2",
      "C"
    ],
    [
      9,
      "Same",
      8,
      "T1",
      "B"
    ]
  ]
}
```

Dataset `unselected_offering` (hidden):

```sql
INSERT INTO M05Offerings VALUES (6, 'T3', 'Unused');
```

```json
{
  "columns": [
    "enrolment_id",
    "student_name",
    "course_id",
    "term",
    "instructor"
  ],
  "rows": []
}
```

Dataset `empty` (hidden):

```sql
-- Empty dataset: leave the records SQL field blank.
```

```json
{
  "columns": [
    "enrolment_id",
    "student_name",
    "course_id",
    "term",
    "instructor"
  ],
  "rows": []
}
```

## M06 - Unpaid-customer list becomes empty (medium)

Fault type: `manual:v1`. Report style: `verdict`. Faulty component ID: `report`.

**Application complaint**

Adding a paid invoice without an assigned customer makes the unpaid-customer report unexpectedly empty.

**Required application behaviour / component purpose**

Show customers with no PAID invoice, ordered by customer_id. Ignore unpaid invoices and invoices whose customer_id is NULL.

**Schema SQL**

```sql
CREATE TABLE M06Customers(customer_id INTEGER PRIMARY KEY, customer_name TEXT);
CREATE TABLE M06Invoices(invoice_id INTEGER PRIMARY KEY, customer_id INTEGER REFERENCES M06Customers(customer_id), status TEXT);
```

**Initial faulty SQL**

```sql
SELECT c.customer_id, c.customer_name FROM M06Customers c WHERE c.customer_id NOT IN (SELECT i.customer_id FROM M06Invoices i WHERE i.status='PAID') ORDER BY c.customer_id;
```

**Reference repair SQL**

```sql
SELECT c.customer_id, c.customer_name FROM M06Customers c WHERE NOT EXISTS (SELECT 1 FROM M06Invoices i WHERE i.customer_id=c.customer_id AND i.status='PAID') ORDER BY c.customer_id;
```

**Private fault cause / Complete explanation**

The NOT IN subquery includes a NULL customer_id from the unassigned paid invoice. SQL comparisons against NULL are unknown, so NOT IN does not evaluate to true for the other customers and wrongly removes them. Correlated NOT EXISTS checks only paid invoices belonging to each customer's ID and safely ignores NULL customer IDs. Ava has a paid invoice and must be excluded; Ben has only an unpaid invoice and Cara has none, so both must be listed.

**Checkpoint hints**

1. Compare the required records and counts with the displayed report.
2. Trace the join, grouping or NULL handling for a record that is missing or counted incorrectly.
3. The NOT IN subquery includes a NULL customer_id from the unassigned paid invoice. SQL comparisons against NULL are unknown, so NOT IN does not evaluate to true for the other customers and wrongly removes them. Correlated NOT EXISTS checks only paid invoices belonging to each customer's ID and safely ignores NULL customer IDs. Ava has a paid invoice and must be excluded; Ben has only an unpaid invoice and Cara has none, so both must be listed.

**Datasets and exact expected outputs**

Dataset `visible` (visible):

```sql
INSERT INTO M06Customers VALUES (1, 'Ava'), (2, 'Ben'), (3, 'Cara');
INSERT INTO M06Invoices VALUES (10, 1, 'PAID'), (11, 2, 'UNPAID'), (12, NULL, 'PAID');
```

```json
{
  "columns": [
    "customer_id",
    "customer_name"
  ],
  "rows": [
    [
      2,
      "Ben"
    ],
    [
      3,
      "Cara"
    ]
  ]
}
```

Dataset `null_invoice_only` (hidden):

```sql
INSERT INTO M06Customers VALUES (9, 'Same'), (4, 'Same');
INSERT INTO M06Invoices VALUES (20, NULL, 'PAID');
```

```json
{
  "columns": [
    "customer_id",
    "customer_name"
  ],
  "rows": [
    [
      4,
      "Same"
    ],
    [
      9,
      "Same"
    ]
  ]
}
```

Dataset `no_invoices` (hidden):

```sql
INSERT INTO M06Customers VALUES (7, 'Dee');
```

```json
{
  "columns": [
    "customer_id",
    "customer_name"
  ],
  "rows": [
    [
      7,
      "Dee"
    ]
  ]
}
```

Dataset `empty` (hidden):

```sql
-- Empty dataset: leave the records SQL field blank.
```

```json
{
  "columns": [
    "customer_id",
    "customer_name"
  ],
  "rows": []
}
```

## M07 - Unreserved stock shows no availability (medium)

Fault type: `manual:v1`. Report style: `verdict`. Faulty component ID: `report`.

**Application complaint**

Products without reservation records show NULL available stock instead of their full on-hand quantity.

**Required application behaviour / component purpose**

For every product show on_hand minus the total reserved quantity, using zero reservations when none exist. Order by product_id.

**Schema SQL**

```sql
CREATE TABLE M07Stock(product_id INTEGER PRIMARY KEY, product_name TEXT, on_hand INTEGER);
CREATE TABLE M07Reservations(reservation_id INTEGER PRIMARY KEY, product_id INTEGER REFERENCES M07Stock(product_id), quantity INTEGER NOT NULL);
```

**Initial faulty SQL**

```sql
SELECT s.product_id, s.product_name, s.on_hand-SUM(r.quantity) AS available FROM M07Stock s LEFT JOIN M07Reservations r ON r.product_id=s.product_id GROUP BY s.product_id, s.product_name, s.on_hand ORDER BY s.product_id;
```

**Reference repair SQL**

```sql
SELECT s.product_id, s.product_name, s.on_hand-COALESCE(SUM(r.quantity),0) AS available FROM M07Stock s LEFT JOIN M07Reservations r ON r.product_id=s.product_id GROUP BY s.product_id, s.product_name, s.on_hand ORDER BY s.product_id;
```

**Private fault cause / Complete explanation**

For a product with no matching reservations, SUM(r.quantity) is NULL and subtracting NULL from on_hand also yields NULL. Replace only the missing reservation sum with zero using COALESCE(SUM(r.quantity),0), then subtract it from stock. The visible Pen has 10 minus 5 reserved, leaving 5; the Book has no reservations, so it must retain all 8 units. COALESCE(on_hand-SUM(...),0) would incorrectly turn Book's availability into zero.

**Checkpoint hints**

1. Compare the required records and counts with the displayed report.
2. Trace the join, grouping or NULL handling for a record that is missing or counted incorrectly.
3. For a product with no matching reservations, SUM(r.quantity) is NULL and subtracting NULL from on_hand also yields NULL. Replace only the missing reservation sum with zero using COALESCE(SUM(r.quantity),0), then subtract it from stock. The visible Pen has 10 minus 5 reserved, leaving 5; the Book has no reservations, so it must retain all 8 units. COALESCE(on_hand-SUM(...),0) would incorrectly turn Book's availability into zero.

**Datasets and exact expected outputs**

Dataset `visible` (visible):

```sql
INSERT INTO M07Stock VALUES (1, 'Pen', 10), (2, 'Book', 8);
INSERT INTO M07Reservations VALUES (10, 1, 2), (11, 1, 3);
```

```json
{
  "columns": [
    "product_id",
    "product_name",
    "available"
  ],
  "rows": [
    [
      1,
      "Pen",
      5
    ],
    [
      2,
      "Book",
      8
    ]
  ]
}
```

Dataset `zero_and_full` (hidden):

```sql
INSERT INTO M07Stock VALUES (9, 'Same', 0), (4, 'Same', 6);
INSERT INTO M07Reservations VALUES (20, 4, 6);
```

```json
{
  "columns": [
    "product_id",
    "product_name",
    "available"
  ],
  "rows": [
    [
      4,
      "Same",
      0
    ],
    [
      9,
      "Same",
      0
    ]
  ]
}
```

Dataset `no_reservations` (hidden):

```sql
INSERT INTO M07Stock VALUES (7, 'Lamp', 13);
```

```json
{
  "columns": [
    "product_id",
    "product_name",
    "available"
  ],
  "rows": [
    [
      7,
      "Lamp",
      13
    ]
  ]
}
```

Dataset `empty` (hidden):

```sql
-- Empty dataset: leave the records SQL field blank.
```

```json
{
  "columns": [
    "product_id",
    "product_name",
    "available"
  ],
  "rows": []
}
```

## M08 - Latest readings omit quieter devices (medium)

Fault type: `manual:v1`. Report style: `verdict`. Faulty component ID: `report`.

**Application complaint**

The device dashboard keeps readings only from devices updated at the latest time across the entire fleet.

**Required application behaviour / component purpose**

Show every device with its latest reading by recorded_at, keeping every reading tied at that device's latest timestamp. Devices with no readings appear once with NULL reading fields. Order by device_id then reading_id.

**Schema SQL**

```sql
CREATE TABLE M08Devices(device_id INTEGER PRIMARY KEY, device_name TEXT);
CREATE TABLE M08Readings(reading_id INTEGER PRIMARY KEY, device_id INTEGER REFERENCES M08Devices(device_id), recorded_at INTEGER, value INTEGER);
```

**Initial faulty SQL**

```sql
SELECT d.device_id, d.device_name, r.reading_id, r.value FROM M08Devices d LEFT JOIN M08Readings r ON r.device_id=d.device_id WHERE r.recorded_at=(SELECT MAX(recorded_at) FROM M08Readings) ORDER BY d.device_id, r.reading_id;
```

**Reference repair SQL**

```sql
SELECT d.device_id, d.device_name, r.reading_id, r.value FROM M08Devices d LEFT JOIN M08Readings r ON r.device_id=d.device_id AND r.recorded_at=(SELECT MAX(x.recorded_at) FROM M08Readings x WHERE x.device_id=d.device_id) ORDER BY d.device_id, r.reading_id;
```

**Private fault cause / Complete explanation**

The uncorrelated MAX uses the newest timestamp for the entire fleet, so a device whose own latest reading is older disappears. The WHERE predicate also removes devices with no readings. Correlate MAX by device_id and place the timestamp condition in the LEFT JOIN's ON clause. Alpha must show its reading at time 20, Beta its own latest at time 15, and Silent a NULL reading. If a device has several readings at its maximum timestamp, retain all of them rather than choosing an arbitrary one.

**Checkpoint hints**

1. Compare the required records and counts with the displayed report.
2. Trace the join, grouping or NULL handling for a record that is missing or counted incorrectly.
3. The uncorrelated MAX uses the newest timestamp for the entire fleet, so a device whose own latest reading is older disappears. The WHERE predicate also removes devices with no readings. Correlate MAX by device_id and place the timestamp condition in the LEFT JOIN's ON clause. Alpha must show its reading at time 20, Beta its own latest at time 15, and Silent a NULL reading. If a device has several readings at its maximum timestamp, retain all of them rather than choosing an arbitrary one.

**Datasets and exact expected outputs**

Dataset `visible` (visible):

```sql
INSERT INTO M08Devices VALUES (1, 'Alpha'), (2, 'Beta'), (3, 'Silent');
INSERT INTO M08Readings VALUES (10, 1, 10, 40), (11, 1, 20, 42), (12, 2, 15, 30);
```

```json
{
  "columns": [
    "device_id",
    "device_name",
    "reading_id",
    "value"
  ],
  "rows": [
    [
      1,
      "Alpha",
      11,
      42
    ],
    [
      2,
      "Beta",
      12,
      30
    ],
    [
      3,
      "Silent",
      null,
      null
    ]
  ]
}
```

Dataset `tied_latest` (hidden):

```sql
INSERT INTO M08Devices VALUES (9, 'Same'), (4, 'Same');
INSERT INTO M08Readings VALUES (20, 4, 5, 1), (21, 4, 8, 2), (22, 4, 8, 3), (23, 9, 7, 4);
```

```json
{
  "columns": [
    "device_id",
    "device_name",
    "reading_id",
    "value"
  ],
  "rows": [
    [
      4,
      "Same",
      21,
      2
    ],
    [
      4,
      "Same",
      22,
      3
    ],
    [
      9,
      "Same",
      23,
      4
    ]
  ]
}
```

Dataset `no_readings` (hidden):

```sql
INSERT INTO M08Devices VALUES (7, 'Unused');
```

```json
{
  "columns": [
    "device_id",
    "device_name",
    "reading_id",
    "value"
  ],
  "rows": [
    [
      7,
      "Unused",
      null,
      null
    ]
  ]
}
```

Dataset `empty` (hidden):

```sql
-- Empty dataset: leave the records SQL field blank.
```

```json
{
  "columns": [
    "device_id",
    "device_name",
    "reading_id",
    "value"
  ],
  "rows": []
}
```

## M09 - Course completion accepts repeated passes (medium)

Fault type: `manual:v1`. Report style: `verdict`. Faulty component ID: `report`.

**Application complaint**

Students passing one required course several times are marked complete while students passing all distinct required courses can be missed.

**Required application behaviour / component purpose**

List students who passed every distinct required course, ordered by student_id. Repeated passes count once per required course; optional courses do not count. If no courses are required, every student qualifies.

**Schema SQL**

```sql
CREATE TABLE M09Students(student_id INTEGER PRIMARY KEY, student_name TEXT);
CREATE TABLE M09RequiredCourses(course_id INTEGER PRIMARY KEY);
CREATE TABLE M09Passes(pass_id INTEGER PRIMARY KEY, student_id INTEGER REFERENCES M09Students(student_id), course_id INTEGER);
```

**Initial faulty SQL**

```sql
SELECT s.student_id, s.student_name FROM M09Students s WHERE (SELECT COUNT(*) FROM M09Passes p JOIN M09RequiredCourses r ON r.course_id=p.course_id WHERE p.student_id=s.student_id)=(SELECT COUNT(*) FROM M09RequiredCourses) ORDER BY s.student_id;
```

**Reference repair SQL**

```sql
SELECT s.student_id, s.student_name FROM M09Students s WHERE NOT EXISTS (SELECT 1 FROM M09RequiredCourses r WHERE NOT EXISTS (SELECT 1 FROM M09Passes p WHERE p.student_id=s.student_id AND p.course_id=r.course_id)) ORDER BY s.student_id;
```

**Private fault cause / Complete explanation**

COUNT(*) counts pass records rather than coverage of distinct required courses, so two passes for course 101 can incorrectly stand in for courses 101 and 102. Extra repeat passes can also make a fully qualified student's count too large. The double NOT EXISTS checks that no required course lacks a pass for this student; COUNT(DISTINCT required course) is another valid approach. Ava passed both required courses and qualifies, Ben passed only 101 twice and does not, and Cara's repeat pass must not disqualify her. Optional courses never replace a required course; with no required courses all students satisfy the rule.

**Checkpoint hints**

1. Compare the required records and counts with the displayed report.
2. Trace the join, grouping or NULL handling for a record that is missing or counted incorrectly.
3. COUNT(*) counts pass records rather than coverage of distinct required courses, so two passes for course 101 can incorrectly stand in for courses 101 and 102. Extra repeat passes can also make a fully qualified student's count too large. The double NOT EXISTS checks that no required course lacks a pass for this student; COUNT(DISTINCT required course) is another valid approach. Ava passed both required courses and qualifies, Ben passed only 101 twice and does not, and Cara's repeat pass must not disqualify her. Optional courses never replace a required course; with no required courses all students satisfy the rule.

**Datasets and exact expected outputs**

Dataset `visible` (visible):

```sql
INSERT INTO M09Students VALUES (1, 'Ava'), (2, 'Ben'), (3, 'Cara');
INSERT INTO M09RequiredCourses VALUES (101), (102);
INSERT INTO M09Passes VALUES (10, 1, 101), (11, 1, 102), (12, 2, 101), (13, 2, 101), (14, 3, 101), (15, 3, 102), (16, 3, 102);
```

```json
{
  "columns": [
    "student_id",
    "student_name"
  ],
  "rows": [
    [
      1,
      "Ava"
    ],
    [
      3,
      "Cara"
    ]
  ]
}
```

Dataset `optional_courses` (hidden):

```sql
INSERT INTO M09Students VALUES (9, 'Same'), (4, 'Same');
INSERT INTO M09RequiredCourses VALUES (7);
INSERT INTO M09Passes VALUES (20, 4, 8), (21, 9, 7), (22, 9, 8);
```

```json
{
  "columns": [
    "student_id",
    "student_name"
  ],
  "rows": [
    [
      9,
      "Same"
    ]
  ]
}
```

Dataset `no_requirements` (hidden):

```sql
INSERT INTO M09Students VALUES (8, 'Dee'), (3, 'Eli');
INSERT INTO M09Passes VALUES (30, 8, 999);
```

```json
{
  "columns": [
    "student_id",
    "student_name"
  ],
  "rows": [
    [
      3,
      "Eli"
    ],
    [
      8,
      "Dee"
    ]
  ]
}
```

Dataset `empty` (hidden):

```sql
-- Empty dataset: leave the records SQL field blank.
```

```json
{
  "columns": [
    "student_id",
    "student_name"
  ],
  "rows": []
}
```

## M10 - Loyalty totals ignore small payments (medium)

Fault type: `manual:v1`. Report style: `verdict`. Faulty component ID: `report`.

**Application complaint**

Customers whose combined payments reach the loyalty threshold are omitted when no single payment reaches it.

**Required application behaviour / component purpose**

Show customers whose total completed-payment amount is at least 100, including that full total, ordered by customer_id. Amounts are nonnegative and stored as integer units.

**Schema SQL**

```sql
CREATE TABLE M10Customers(customer_id INTEGER PRIMARY KEY, customer_name TEXT);
CREATE TABLE M10Payments(payment_id INTEGER PRIMARY KEY, customer_id INTEGER REFERENCES M10Customers(customer_id), amount INTEGER NOT NULL);
```

**Initial faulty SQL**

```sql
SELECT c.customer_id, c.customer_name, SUM(p.amount) AS total_paid FROM M10Customers c JOIN M10Payments p ON p.customer_id=c.customer_id WHERE p.amount>=100 GROUP BY c.customer_id, c.customer_name ORDER BY c.customer_id;
```

**Reference repair SQL**

```sql
SELECT c.customer_id, c.customer_name, SUM(p.amount) AS total_paid FROM M10Customers c JOIN M10Payments p ON p.customer_id=c.customer_id GROUP BY c.customer_id, c.customer_name HAVING SUM(p.amount)>=100 ORDER BY c.customer_id;
```

**Private fault cause / Complete explanation**

WHERE p.amount>=100 filters individual payment rows before aggregation, omitting customers who qualify through several smaller payments and undercounting a qualifying customer with mixed payment sizes. Group every payment by customer first, then apply HAVING SUM(p.amount)>=100. Ava's payments 60 and 60 sum to 120 and must qualify; Ben's 120 and 20 must total 140 rather than 120. Cara's total 90 is below the threshold and must be absent. A total exactly 100 qualifies.

**Checkpoint hints**

1. Compare the required records and counts with the displayed report.
2. Trace the join, grouping or NULL handling for a record that is missing or counted incorrectly.
3. WHERE p.amount>=100 filters individual payment rows before aggregation, omitting customers who qualify through several smaller payments and undercounting a qualifying customer with mixed payment sizes. Group every payment by customer first, then apply HAVING SUM(p.amount)>=100. Ava's payments 60 and 60 sum to 120 and must qualify; Ben's 120 and 20 must total 140 rather than 120. Cara's total 90 is below the threshold and must be absent. A total exactly 100 qualifies.

**Datasets and exact expected outputs**

Dataset `visible` (visible):

```sql
INSERT INTO M10Customers VALUES (1, 'Ava'), (2, 'Ben'), (3, 'Cara'), (4, 'Dee');
INSERT INTO M10Payments VALUES (10, 1, 60), (11, 1, 60), (12, 2, 120), (13, 2, 20), (14, 3, 90);
```

```json
{
  "columns": [
    "customer_id",
    "customer_name",
    "total_paid"
  ],
  "rows": [
    [
      1,
      "Ava",
      120
    ],
    [
      2,
      "Ben",
      140
    ]
  ]
}
```

Dataset `threshold_and_names` (hidden):

```sql
INSERT INTO M10Customers VALUES (9, 'Same'), (4, 'Same');
INSERT INTO M10Payments VALUES (20, 4, 40), (21, 4, 60), (22, 9, 99);
```

```json
{
  "columns": [
    "customer_id",
    "customer_name",
    "total_paid"
  ],
  "rows": [
    [
      4,
      "Same",
      100
    ]
  ]
}
```

Dataset `no_payments` (hidden):

```sql
INSERT INTO M10Customers VALUES (7, 'Unused');
```

```json
{
  "columns": [
    "customer_id",
    "customer_name",
    "total_paid"
  ],
  "rows": []
}
```

Dataset `empty` (hidden):

```sql
-- Empty dataset: leave the records SQL field blank.
```

```json
{
  "columns": [
    "customer_id",
    "customer_name",
    "total_paid"
  ],
  "rows": []
}
```

## I01 - Reader directory omits readers without locations (medium)

Fault type: `left_to_inner:v1`. Report style: `investigation`. Faulty component ID: `directory`.

**Application complaint**

The reader summary shows two registered readers, but the directory displays only Bo. Ari has no saved location.

**Required application behaviour / component purpose**

The directory must show every reader with their ID, name and city, including NULL city for readers without a location. Show one row per saved location, ordered by reader_id then location_id. The reader summary must count all registered readers once, independently of their locations.

**Schema SQL**

```sql
CREATE TABLE I01Readers(reader_id INTEGER PRIMARY KEY, reader_name TEXT);
CREATE TABLE I01Locations(location_id INTEGER PRIMARY KEY, reader_id INTEGER REFERENCES I01Readers(reader_id), city TEXT);
```

**Initial faulty SQL**

```sql
SELECT r.reader_id, r.reader_name, l.city FROM I01Readers r INNER JOIN I01Locations l ON l.reader_id=r.reader_id ORDER BY r.reader_id, l.location_id;
```

**Reference repair SQL**

```sql
SELECT r.reader_id, r.reader_name, l.city FROM I01Readers r LEFT JOIN I01Locations l ON l.reader_id=r.reader_id ORDER BY r.reader_id, l.location_id;
```

**Private fault cause / Complete explanation**

The INNER JOIN keeps only readers with a matching location, so Ari disappears from the directory even though the healthy reader summary correctly counts two registered readers. A LEFT JOIN from Readers preserves readers without a location and supplies NULL for their city. The repair must show Ari with NULL and Bo with East, retain one row per saved location, and keep distinct readers with the same name. The summary already counts Readers directly and needs no repair.

**Checkpoint hints**

1. Compare the required records and counts with the displayed report.
2. Trace the join, grouping or NULL handling for a record that is missing or counted incorrectly.
3. The INNER JOIN keeps only readers with a matching location, so Ari disappears from the directory even though the healthy reader summary correctly counts two registered readers. A LEFT JOIN from Readers preserves readers without a location and supplies NULL for their city. The repair must show Ari with NULL and Bo with East, retain one row per saved location, and keep distinct readers with the same name. The summary already counts Readers directly and needs no repair.

**Healthy query: Reader summary (`summary`)**

Counts all registered readers.

```sql
SELECT COUNT(*) AS readers FROM I01Readers;
```

Use the same SQL for its initial and reference query; it must remain correct in every dataset.

**Exact student investigation steps**

1. Open I01 under DEV - Database Rescue - Investigation and inspect both application query outputs.
2. Paste this SQL in Investigate and click Run investigation. It returns Ari (reader_id 1), who has no location:

```sql
SELECT r.reader_id, r.reader_name FROM I01Readers r LEFT JOIN I01Locations l ON l.reader_id=r.reader_id WHERE l.location_id IS NULL ORDER BY r.reader_id;
```

3. In Evidence gathered enter:

The summary counts 2 readers, but the original directory shows only Bo. The investigation returns Ari (reader_id 1) with no matching location.

4. Select Reader directory as the suspected query component. In Semantic cause enter:

The directory uses an INNER JOIN, which removes readers without matching locations. The summary counts Readers directly and is already correct.

5. Paste Reference repair SQL into the repair editor. Leave the healthy Reader summary unchanged. Preview and check the repair; all 8 checks (2 queries x 4 datasets) should pass.
6. Paste Complete explanation into Effect on application outputs, then Submit incident report. Expected SQL points: 15/20; explanation contributes up to 5/20. Proposed total with the complete explanation: 19-20/20.
7. Confirm participation completes and the answer is locked. A blank evidence/diagnosis/repair/explanation or a missing investigation run must reject submission. Selecting Reader summary cannot repair the still-faulty directory.

For the no-understanding variants, fill Evidence gathered, Semantic cause and Effect on application outputs with `im not too sure`; keep a real investigation run. With the correct repair expect 15/20 SQL points and proposed explanation 0/10; with the original faulty SQL expect 0 points.
For direct API tests, run investigation SQL through the mission's /runs endpoint and put its returned run_id in the report before saving and submitting. The JSON sample reports omit run_id because it is allocated at runtime.

**Datasets and exact expected outputs**

Dataset `visible` (visible):

```sql
INSERT INTO I01Readers VALUES (1, 'Ari'), (2, 'Bo');
INSERT INTO I01Locations VALUES (10, 2, 'East');
```

```json
{
  "directory": {
    "columns": [
      "reader_id",
      "reader_name",
      "city"
    ],
    "rows": [
      [
        1,
        "Ari",
        null
      ],
      [
        2,
        "Bo",
        "East"
      ]
    ]
  },
  "summary": {
    "columns": [
      "readers"
    ],
    "rows": [
      [
        2
      ]
    ]
  }
}
```

Dataset `shared_names_and_locations` (hidden):

```sql
INSERT INTO I01Readers VALUES (9, 'Same'), (4, 'Same'), (12, 'No location');
INSERT INTO I01Locations VALUES (20, 4, 'North'), (21, 4, 'South'), (22, 9, 'West');
```

```json
{
  "directory": {
    "columns": [
      "reader_id",
      "reader_name",
      "city"
    ],
    "rows": [
      [
        4,
        "Same",
        "North"
      ],
      [
        4,
        "Same",
        "South"
      ],
      [
        9,
        "Same",
        "West"
      ],
      [
        12,
        "No location",
        null
      ]
    ]
  },
  "summary": {
    "columns": [
      "readers"
    ],
    "rows": [
      [
        3
      ]
    ]
  }
}
```

Dataset `no_locations` (hidden):

```sql
INSERT INTO I01Readers VALUES (8, 'Dee'), (7, 'Dee');
```

```json
{
  "directory": {
    "columns": [
      "reader_id",
      "reader_name",
      "city"
    ],
    "rows": [
      [
        7,
        "Dee",
        null
      ],
      [
        8,
        "Dee",
        null
      ]
    ]
  },
  "summary": {
    "columns": [
      "readers"
    ],
    "rows": [
      [
        2
      ]
    ]
  }
}
```

Dataset `empty` (hidden):

```sql
-- Empty dataset: leave the records SQL field blank.
```

```json
{
  "directory": {
    "columns": [
      "reader_id",
      "reader_name",
      "city"
    ],
    "rows": []
  },
  "summary": {
    "columns": [
      "readers"
    ],
    "rows": [
      [
        0
      ]
    ]
  }
}
```

## The wrong pass list (easy)

Fault type: `manual:v1`. Report style: `verdict`. Faulty component ID: `report`.

**Application complaint**

The pass list is showing students who scored below 50, while students who passed are missing.

**Required application behaviour / component purpose**

Show the name and score of every student with a score of at least 50. Include a score of exactly 50. Row order does not matter.

**Schema SQL**

```sql
CREATE TABLE PracticeScores (id INTEGER PRIMARY KEY, name TEXT, score INTEGER);
```

**Initial faulty SQL**

```sql
SELECT name, score FROM PracticeScores WHERE score < 50
```

**Reference repair SQL**

```sql
SELECT name, score FROM PracticeScores WHERE score >= 50
```

**Private fault cause / Complete explanation**

The WHERE condition selects scores below 50. Using >= 50 includes passing students and the boundary score of exactly 50.

**Checkpoint hints**

1. Compare the scores in the table with the pass rule.
2. Which comparison includes both 50 and scores above 50?

**Datasets and exact expected outputs**

Dataset `visible` (visible):

```sql
INSERT INTO PracticeScores VALUES (1,'Aisha',80),(2,'Ben',40),(3,'Chen',50);
```

```json
{
  "columns": [
    "name",
    "score"
  ],
  "rows": [
    [
      "Aisha",
      80
    ],
    [
      "Chen",
      50
    ]
  ]
}
```

Dataset `boundary` (hidden):

```sql
INSERT INTO PracticeScores VALUES (4,'Devi',49),(5,'Eli',50),(6,'Farah',51);
```

```json
{
  "columns": [
    "name",
    "score"
  ],
  "rows": [
    [
      "Eli",
      50
    ],
    [
      "Farah",
      51
    ]
  ]
}
```

Dataset `empty` (hidden):

```sql
-- Empty dataset: leave the records SQL field blank.
```

```json
{
  "columns": [
    "name",
    "score"
  ],
  "rows": []
}
```

## Repeated workshop names (easy)

Fault type: `manual:v1`. Report style: `verdict`. Faulty component ID: `report`.

**Application complaint**

The workshop picker repeats SQL Basics because several students registered for the same workshop.

**Required application behaviour / component purpose**

Show each workshop name exactly once, even when multiple students have registered for it. Row order does not matter.

**Schema SQL**

```sql
CREATE TABLE PracticeRegistrations (id INTEGER PRIMARY KEY, student TEXT, workshop TEXT NOT NULL);
```

**Initial faulty SQL**

```sql
SELECT workshop FROM PracticeRegistrations
```

**Reference repair SQL**

```sql
SELECT DISTINCT workshop FROM PracticeRegistrations
```

**Private fault cause / Complete explanation**

SELECT returns one workshop value per registration, causing duplicates. DISTINCT returns each workshop name only once.

**Checkpoint hints**

1. Look for repeated workshop values in different registration rows.
2. Which SELECT keyword removes duplicate output rows?

**Datasets and exact expected outputs**

Dataset `visible` (visible):

```sql
INSERT INTO PracticeRegistrations VALUES (1,'Aisha','SQL Basics'),(2,'Ben','SQL Basics'),(3,'Chen','Data Design');
```

```json
{
  "columns": [
    "workshop"
  ],
  "rows": [
    [
      "SQL Basics"
    ],
    [
      "Data Design"
    ]
  ]
}
```

Dataset `boundary` (hidden):

```sql
INSERT INTO PracticeRegistrations VALUES (4,'Devi','Joins'),(5,'Eli','Joins'),(6,'Farah','Joins');
```

```json
{
  "columns": [
    "workshop"
  ],
  "rows": [
    [
      "Joins"
    ]
  ]
}
```

Dataset `empty` (hidden):

```sql
-- Empty dataset: leave the records SQL field blank.
```

```json
{
  "columns": [
    "workshop"
  ],
  "rows": []
}
```

## The backwards price list (easy)

Fault type: `manual:v1`. Report style: `verdict`. Faulty component ID: `report`.

**Application complaint**

The shop promises cheapest first, but its catalogue currently displays the most expensive item first.

**Required application behaviour / component purpose**

Show each product name and price in ascending price order, cheapest first. For equal prices, sort product names alphabetically in ascending order.

**Schema SQL**

```sql
CREATE TABLE PracticeProducts (id INTEGER PRIMARY KEY, name TEXT NOT NULL, price INTEGER NOT NULL);
```

**Initial faulty SQL**

```sql
SELECT name, price FROM PracticeProducts ORDER BY price DESC, name ASC
```

**Reference repair SQL**

```sql
SELECT name, price FROM PracticeProducts ORDER BY price ASC, name ASC
```

**Private fault cause / Complete explanation**

ORDER BY price DESC puts the highest price first. ASC puts the cheapest first, while name ASC preserves the required order for price ties.

**Checkpoint hints**

1. Compare the first price in the output with the cheapest price in the table.
2. ASC sorts upwards; DESC sorts downwards. Keep the name tie rule too.

**Datasets and exact expected outputs**

Dataset `visible` (visible):

```sql
INSERT INTO PracticeProducts VALUES (1,'Notebook',5),(2,'Pen',2),(3,'Bag',20);
```

```json
{
  "columns": [
    "name",
    "price"
  ],
  "rows": [
    [
      "Pen",
      2
    ],
    [
      "Notebook",
      5
    ],
    [
      "Bag",
      20
    ]
  ]
}
```

Dataset `boundary` (hidden):

```sql
INSERT INTO PracticeProducts VALUES (4,'Pencil',1),(5,'Eraser',1),(6,'Ruler',3);
```

```json
{
  "columns": [
    "name",
    "price"
  ],
  "rows": [
    [
      "Eraser",
      1
    ],
    [
      "Pencil",
      1
    ],
    [
      "Ruler",
      3
    ]
  ]
}
```

Dataset `empty` (hidden):

```sql
-- Empty dataset: leave the records SQL field blank.
```

```json
{
  "columns": [
    "name",
    "price"
  ],
  "rows": []
}
```

## S01 - Food drive: verify confirmed donations (easy)

Fault type: `manual:v1`. Report style: `verdict`. Faulty component ID: `report`.

**Application complaint**

The campus food-drive coordinator's packing list contains pending pledges, so volunteers are preparing parcels that have not been confirmed.

**Required application behaviour / component purpose**

Show donation_id, donor and items for CONFIRMED donations only, ordered by donation_id. Pending pledges must not be packed.

**Schema SQL**

```sql
CREATE TABLE DriveCentres(centre_id INTEGER PRIMARY KEY, centre_name TEXT);
CREATE TABLE DriveDonations(donation_id INTEGER PRIMARY KEY, centre_id INTEGER REFERENCES DriveCentres(centre_id), donor TEXT, items INTEGER NOT NULL, status TEXT NOT NULL);
```

**Initial faulty SQL**

```sql
SELECT donation_id, donor, items FROM DriveDonations WHERE status='PENDING' ORDER BY donation_id;
```

**Reference repair SQL**

```sql
SELECT donation_id, donor, items FROM DriveDonations WHERE status='CONFIRMED' ORDER BY donation_id;
```

**Private fault cause / Complete explanation**

The WHERE condition selects PENDING pledges instead of CONFIRMED donations. Filter status='CONFIRMED' so the packing list contains only verified donations: Aisha, Ben, Devi, Eli and Farah in the visible records. Chen's pending pledge must be excluded.

**Checkpoint hints**

1. Compare the required records and counts with the displayed report.
2. Trace the join, grouping or NULL handling for a record that is missing or counted incorrectly.
3. The WHERE condition selects PENDING pledges instead of CONFIRMED donations. Filter status='CONFIRMED' so the packing list contains only verified donations: Aisha, Ben, Devi, Eli and Farah in the visible records. Chen's pending pledge must be excluded.

**Datasets and exact expected outputs**

Dataset `visible` (visible):

```sql
INSERT INTO DriveCentres VALUES (1, 'North'), (2, 'East'), (3, 'West'), (4, 'South');
INSERT INTO DriveDonations VALUES (1, 1, 'Aisha', 6, 'CONFIRMED'), (2, 1, 'Ben', 5, 'CONFIRMED'), (3, 2, 'Chen', 12, 'PENDING'), (4, 2, 'Devi', 4, 'CONFIRMED'), (5, 4, 'Eli', 12, 'CONFIRMED'), (6, 4, 'Farah', 2, 'CONFIRMED');
```

```json
{
  "columns": [
    "donation_id",
    "donor",
    "items"
  ],
  "rows": [
    [
      1,
      "Aisha",
      6
    ],
    [
      2,
      "Ben",
      5
    ],
    [
      4,
      "Devi",
      4
    ],
    [
      5,
      "Eli",
      12
    ],
    [
      6,
      "Farah",
      2
    ]
  ]
}
```

Dataset `threshold_and_names` (hidden):

```sql
INSERT INTO DriveCentres VALUES (9, 'Same'), (4, 'Same');
INSERT INTO DriveDonations VALUES (21, 4, 'Gita', 5, 'CONFIRMED'), (22, 4, 'Hari', 5, 'CONFIRMED'), (23, 9, 'Ivy', 9, 'CONFIRMED'), (24, 9, 'Jin', 20, 'PENDING');
```

```json
{
  "columns": [
    "donation_id",
    "donor",
    "items"
  ],
  "rows": [
    [
      21,
      "Gita",
      5
    ],
    [
      22,
      "Hari",
      5
    ],
    [
      23,
      "Ivy",
      9
    ]
  ]
}
```

Dataset `no_confirmed` (hidden):

```sql
INSERT INTO DriveCentres VALUES (7, 'Quiet');
INSERT INTO DriveDonations VALUES (31, 7, 'Kai', 100, 'PENDING');
```

```json
{
  "columns": [
    "donation_id",
    "donor",
    "items"
  ],
  "rows": []
}
```

Dataset `empty` (hidden):

```sql
-- Empty dataset: leave the records SQL field blank.
```

```json
{
  "columns": [
    "donation_id",
    "donor",
    "items"
  ],
  "rows": []
}
```

## S02 - Food drive: keep every collection centre (medium)

Fault type: `manual:v1`. Report style: `verdict`. Faulty component ID: `report`.

**Application complaint**

With the confirmed packing list fixed, the coordinator checks collection-centre coverage. West has disappeared because it has no confirmed donation yet.

**Required application behaviour / component purpose**

Show every collection centre with the number of CONFIRMED donations, including zero for centres with none. Keep separate centres even when their names match. Order by centre_id.

**Schema SQL**

```sql
CREATE TABLE DriveCentres(centre_id INTEGER PRIMARY KEY, centre_name TEXT);
CREATE TABLE DriveDonations(donation_id INTEGER PRIMARY KEY, centre_id INTEGER REFERENCES DriveCentres(centre_id), donor TEXT, items INTEGER NOT NULL, status TEXT NOT NULL);
```

**Initial faulty SQL**

```sql
SELECT c.centre_id, c.centre_name, COUNT(d.donation_id) AS confirmed_donations FROM DriveCentres c INNER JOIN DriveDonations d ON d.centre_id=c.centre_id AND d.status='CONFIRMED' GROUP BY c.centre_id, c.centre_name ORDER BY c.centre_id;
```

**Reference repair SQL**

```sql
SELECT c.centre_id, c.centre_name, COUNT(d.donation_id) AS confirmed_donations FROM DriveCentres c LEFT JOIN DriveDonations d ON d.centre_id=c.centre_id AND d.status='CONFIRMED' GROUP BY c.centre_id, c.centre_name ORDER BY c.centre_id;
```

**Private fault cause / Complete explanation**

The INNER JOIN removes centres without matching confirmed donations. Use LEFT JOIN and retain the status filter in ON to preserve every centre. COUNT(d.donation_id) counts matched donations without counting the NULL placeholder: West must appear with zero, while East has one confirmed donation and its pending pledge is ignored.

**Checkpoint hints**

1. Compare the required records and counts with the displayed report.
2. Trace the join, grouping or NULL handling for a record that is missing or counted incorrectly.
3. The INNER JOIN removes centres without matching confirmed donations. Use LEFT JOIN and retain the status filter in ON to preserve every centre. COUNT(d.donation_id) counts matched donations without counting the NULL placeholder: West must appear with zero, while East has one confirmed donation and its pending pledge is ignored.

**Datasets and exact expected outputs**

Dataset `visible` (visible):

```sql
INSERT INTO DriveCentres VALUES (1, 'North'), (2, 'East'), (3, 'West'), (4, 'South');
INSERT INTO DriveDonations VALUES (1, 1, 'Aisha', 6, 'CONFIRMED'), (2, 1, 'Ben', 5, 'CONFIRMED'), (3, 2, 'Chen', 12, 'PENDING'), (4, 2, 'Devi', 4, 'CONFIRMED'), (5, 4, 'Eli', 12, 'CONFIRMED'), (6, 4, 'Farah', 2, 'CONFIRMED');
```

```json
{
  "columns": [
    "centre_id",
    "centre_name",
    "confirmed_donations"
  ],
  "rows": [
    [
      1,
      "North",
      2
    ],
    [
      2,
      "East",
      1
    ],
    [
      3,
      "West",
      0
    ],
    [
      4,
      "South",
      2
    ]
  ]
}
```

Dataset `threshold_and_names` (hidden):

```sql
INSERT INTO DriveCentres VALUES (9, 'Same'), (4, 'Same');
INSERT INTO DriveDonations VALUES (21, 4, 'Gita', 5, 'CONFIRMED'), (22, 4, 'Hari', 5, 'CONFIRMED'), (23, 9, 'Ivy', 9, 'CONFIRMED'), (24, 9, 'Jin', 20, 'PENDING');
```

```json
{
  "columns": [
    "centre_id",
    "centre_name",
    "confirmed_donations"
  ],
  "rows": [
    [
      4,
      "Same",
      2
    ],
    [
      9,
      "Same",
      1
    ]
  ]
}
```

Dataset `no_confirmed` (hidden):

```sql
INSERT INTO DriveCentres VALUES (7, 'Quiet');
INSERT INTO DriveDonations VALUES (31, 7, 'Kai', 100, 'PENDING');
```

```json
{
  "columns": [
    "centre_id",
    "centre_name",
    "confirmed_donations"
  ],
  "rows": [
    [
      7,
      "Quiet",
      0
    ]
  ]
}
```

Dataset `empty` (hidden):

```sql
-- Empty dataset: leave the records SQL field blank.
```

```json
{
  "columns": [
    "centre_id",
    "centre_name",
    "confirmed_donations"
  ],
  "rows": []
}
```

## S03 - Food drive: schedule bulk pickups (medium)

Fault type: `manual:v1`. Report style: `verdict`. Faulty component ID: `report`.

**Application complaint**

Now every centre is visible, but the food-drive pickup report misses North even though its confirmed donations together reach the ten-item pickup threshold.

**Required application behaviour / component purpose**

Show centres whose combined CONFIRMED donation items total at least 10, with their complete total_items. Apply the threshold after adding all confirmed donations per centre; ignore pending pledges. Keep distinct centre IDs and order by centre_id.

**Schema SQL**

```sql
CREATE TABLE DriveCentres(centre_id INTEGER PRIMARY KEY, centre_name TEXT);
CREATE TABLE DriveDonations(donation_id INTEGER PRIMARY KEY, centre_id INTEGER REFERENCES DriveCentres(centre_id), donor TEXT, items INTEGER NOT NULL, status TEXT NOT NULL);
```

**Initial faulty SQL**

```sql
SELECT c.centre_id, c.centre_name, SUM(d.items) AS total_items FROM DriveCentres c JOIN DriveDonations d ON d.centre_id=c.centre_id WHERE d.status='CONFIRMED' AND d.items>=10 GROUP BY c.centre_id, c.centre_name ORDER BY c.centre_id;
```

**Reference repair SQL**

```sql
SELECT c.centre_id, c.centre_name, SUM(d.items) AS total_items FROM DriveCentres c JOIN DriveDonations d ON d.centre_id=c.centre_id WHERE d.status='CONFIRMED' GROUP BY c.centre_id, c.centre_name HAVING SUM(d.items)>=10 ORDER BY c.centre_id;
```

**Private fault cause / Complete explanation**

WHERE d.items>=10 filters individual donations before summing. Group all confirmed donations per centre, then use HAVING SUM(d.items)>=10 to apply the pickup threshold to the combined total. North's 6+5 qualifies with 11; South must total 12+2=14, not 12. A total of exactly 10 qualifies, and pending pledges never contribute.

**Checkpoint hints**

1. Compare the required records and counts with the displayed report.
2. Trace the join, grouping or NULL handling for a record that is missing or counted incorrectly.
3. WHERE d.items>=10 filters individual donations before summing. Group all confirmed donations per centre, then use HAVING SUM(d.items)>=10 to apply the pickup threshold to the combined total. North's 6+5 qualifies with 11; South must total 12+2=14, not 12. A total of exactly 10 qualifies, and pending pledges never contribute.

**Datasets and exact expected outputs**

Dataset `visible` (visible):

```sql
INSERT INTO DriveCentres VALUES (1, 'North'), (2, 'East'), (3, 'West'), (4, 'South');
INSERT INTO DriveDonations VALUES (1, 1, 'Aisha', 6, 'CONFIRMED'), (2, 1, 'Ben', 5, 'CONFIRMED'), (3, 2, 'Chen', 12, 'PENDING'), (4, 2, 'Devi', 4, 'CONFIRMED'), (5, 4, 'Eli', 12, 'CONFIRMED'), (6, 4, 'Farah', 2, 'CONFIRMED');
```

```json
{
  "columns": [
    "centre_id",
    "centre_name",
    "total_items"
  ],
  "rows": [
    [
      1,
      "North",
      11
    ],
    [
      4,
      "South",
      14
    ]
  ]
}
```

Dataset `threshold_and_names` (hidden):

```sql
INSERT INTO DriveCentres VALUES (9, 'Same'), (4, 'Same');
INSERT INTO DriveDonations VALUES (21, 4, 'Gita', 5, 'CONFIRMED'), (22, 4, 'Hari', 5, 'CONFIRMED'), (23, 9, 'Ivy', 9, 'CONFIRMED'), (24, 9, 'Jin', 20, 'PENDING');
```

```json
{
  "columns": [
    "centre_id",
    "centre_name",
    "total_items"
  ],
  "rows": [
    [
      4,
      "Same",
      10
    ]
  ]
}
```

Dataset `no_confirmed` (hidden):

```sql
INSERT INTO DriveCentres VALUES (7, 'Quiet');
INSERT INTO DriveDonations VALUES (31, 7, 'Kai', 100, 'PENDING');
```

```json
{
  "columns": [
    "centre_id",
    "centre_name",
    "total_items"
  ],
  "rows": []
}
```

Dataset `empty` (hidden):

```sql
-- Empty dataset: leave the records SQL field blank.
```

```json
{
  "columns": [
    "centre_id",
    "centre_name",
    "total_items"
  ],
  "rows": []
}
```

## Rebuild and check locally

```powershell
.\.venv\Scripts\python.exe backend\scripts\build_competition_dev_pack.py
.\.venv\Scripts\python.exe -m pytest backend/competition_tests/test_dev_competitions.py -q
```

Local tests validate every independently authored oracle, verify repairs and original faults, and exercise importing through the real staff/student APIs with mocked Azure grading. They do not write to Azure. Real grading still requires working Azure OpenAI settings on the deployed backend.
