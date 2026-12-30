"""Build private, synthetic competition content and exact answer cases, including practice and multi-stage stories.

Run from the repository root. This writes local files only; it never connects to
an application database, calls Azure, approves incidents or publishes anything.
Expected outputs below are authored independently of the reference queries.
"""
from __future__ import annotations

import json
from pathlib import Path
import sys


ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
from app.data.competition_practice import PRACTICE_DESCRIPTION, PRACTICE_TITLE, practice_documents

PACK_PATH = ROOT / "backend/app/data/database_rescue_dev_competitions.json"
GUIDE_PATH = ROOT / "COMPETITION_DEV_TEST_CASES.md"


def sql_value(value):
    if value is None:
        return "NULL"
    if isinstance(value, str):
        return "'" + value.replace("'", "''") + "'"
    return str(value)


def seed_sql(tables):
    return "\n".join(
        f"INSERT INTO {name} VALUES " + ", ".join(
            "(" + ", ".join(sql_value(value) for value in row) + ")" for row in rows
        ) + ";" for name, rows in tables.items() if rows
    )


def incident(key, difficulty, title, complaint, rules, schema, faulty, reference, cause, columns, fixtures, template="manual"):
    document = {
        "title": f"{key} - {title}", "topic": "joins", "difficulty": difficulty,
        "report_style": "verdict", "complaint": complaint, "business_rules": rules,
        "schema_sql": schema,
        "components": [{"id": "report", "label": "Application report", "purpose": rules,
                        "query": faulty, "reference_query": reference, "order_sensitive": True,
                        "numeric_tolerance": 0}],
        "culprit_component": "report", "fault_template": template + ":v1", "fault_cause": cause,
        "checkpoints": ["Compare the required records and counts with the displayed report.",
                        "Trace the join, grouping or NULL handling for a record that is missing or counted incorrectly.", cause],
        "scenarios": [{"id": name, "label": name.replace("_", " ").title(), "visible": index == 0,
                       "seed_sql": seed_sql(tables), "approved_outputs": {"report": {"columns": columns, "rows": rows}}}
                      for index, (name, tables, rows) in enumerate(fixtures)],
        "oracle_confirmed": True, "alternative_repairs": [],
    }
    return {"key": key, "document": document, "sample_answers": verdict_samples(faulty, reference, cause)}


def verdict_samples(faulty, reference, cause):
    return [
        {"label": "Correct repair and complete explanation", "report": {"verdict": "incorrect", "component_id": "report", "repair_sql": reference, "explanation": cause},
         "expected": {"sql_restored": True, "diagnosis_score_band": [4, 5], "explanation_score_band": [4, 5]}},
        {"label": "Correct repair but no understanding", "report": {"verdict": "incorrect", "component_id": "report", "repair_sql": reference, "explanation": "im not too sure"},
         "expected": {"sql_restored": True, "diagnosis_score_band": [0, 0], "explanation_score_band": [0, 0]}},
        {"label": "Unrepaired SQL and no understanding", "report": {"verdict": "incorrect", "component_id": "report", "repair_sql": faulty, "explanation": "im not too sure"},
         "expected": {"sql_restored": False, "diagnosis_score_band": [0, 0], "explanation_score_band": [0, 0]}},
    ]


def practice_incidents():
    cases = []
    for index, document in enumerate(practice_documents(), 1):
        component = document["components"][0]
        cases.append({"key": f"P{index:02}", "document": document,
                      "sample_answers": verdict_samples(component["query"], component["reference_query"], document["fault_cause"])})
    return cases


def staged_incidents():
    """One campus food-drive story, shared tables and three SQL concepts."""
    schema = (
        "CREATE TABLE DriveCentres(centre_id INTEGER PRIMARY KEY, centre_name TEXT);\n"
        "CREATE TABLE DriveDonations(donation_id INTEGER PRIMARY KEY, centre_id INTEGER REFERENCES DriveCentres(centre_id), donor TEXT, items INTEGER NOT NULL, status TEXT NOT NULL);"
    )
    datasets = [
        ("visible", {"DriveCentres": [(1, "North"), (2, "East"), (3, "West"), (4, "South")],
                     "DriveDonations": [(1, 1, "Aisha", 6, "CONFIRMED"), (2, 1, "Ben", 5, "CONFIRMED"),
                                        (3, 2, "Chen", 12, "PENDING"), (4, 2, "Devi", 4, "CONFIRMED"),
                                        (5, 4, "Eli", 12, "CONFIRMED"), (6, 4, "Farah", 2, "CONFIRMED")]}),
        ("threshold_and_names", {"DriveCentres": [(9, "Same"), (4, "Same")],
                                 "DriveDonations": [(21, 4, "Gita", 5, "CONFIRMED"), (22, 4, "Hari", 5, "CONFIRMED"),
                                                    (23, 9, "Ivy", 9, "CONFIRMED"), (24, 9, "Jin", 20, "PENDING")]}),
        ("no_confirmed", {"DriveCentres": [(7, "Quiet")], "DriveDonations": [(31, 7, "Kai", 100, "PENDING")]}),
        ("empty", {}),
    ]
    expected = [
        [[[1, "Aisha", 6], [2, "Ben", 5], [4, "Devi", 4], [5, "Eli", 12], [6, "Farah", 2]],
         [[21, "Gita", 5], [22, "Hari", 5], [23, "Ivy", 9]], [], []],
        [[[1, "North", 2], [2, "East", 1], [3, "West", 0], [4, "South", 2]],
         [[4, "Same", 2], [9, "Same", 1]], [[7, "Quiet", 0]], []],
        [[[1, "North", 11], [4, "South", 14]], [[4, "Same", 10]], [], []],
    ]
    definitions = [
        ("easy", "Food drive: verify confirmed donations",
         "The campus food-drive coordinator's packing list contains pending pledges, so volunteers are preparing parcels that have not been confirmed.",
         "Show donation_id, donor and items for CONFIRMED donations only, ordered by donation_id. Pending pledges must not be packed.",
         "SELECT donation_id, donor, items FROM DriveDonations WHERE status='PENDING' ORDER BY donation_id;",
         "SELECT donation_id, donor, items FROM DriveDonations WHERE status='CONFIRMED' ORDER BY donation_id;",
         "The WHERE condition selects PENDING pledges instead of CONFIRMED donations. Filter status='CONFIRMED' so the packing list contains only verified donations: Aisha, Ben, Devi, Eli and Farah in the visible records. Chen's pending pledge must be excluded.",
         ["donation_id", "donor", "items"]),
        ("medium", "Food drive: keep every collection centre",
         "With the confirmed packing list fixed, the coordinator checks collection-centre coverage. West has disappeared because it has no confirmed donation yet.",
         "Show every collection centre with the number of CONFIRMED donations, including zero for centres with none. Keep separate centres even when their names match. Order by centre_id.",
         "SELECT c.centre_id, c.centre_name, COUNT(d.donation_id) AS confirmed_donations FROM DriveCentres c INNER JOIN DriveDonations d ON d.centre_id=c.centre_id AND d.status='CONFIRMED' GROUP BY c.centre_id, c.centre_name ORDER BY c.centre_id;",
         "SELECT c.centre_id, c.centre_name, COUNT(d.donation_id) AS confirmed_donations FROM DriveCentres c LEFT JOIN DriveDonations d ON d.centre_id=c.centre_id AND d.status='CONFIRMED' GROUP BY c.centre_id, c.centre_name ORDER BY c.centre_id;",
         "The INNER JOIN removes centres without matching confirmed donations. Use LEFT JOIN and retain the status filter in ON to preserve every centre. COUNT(d.donation_id) counts matched donations without counting the NULL placeholder: West must appear with zero, while East has one confirmed donation and its pending pledge is ignored.",
         ["centre_id", "centre_name", "confirmed_donations"]),
        ("medium", "Food drive: schedule bulk pickups",
         "Now every centre is visible, but the food-drive pickup report misses North even though its confirmed donations together reach the ten-item pickup threshold.",
         "Show centres whose combined CONFIRMED donation items total at least 10, with their complete total_items. Apply the threshold after adding all confirmed donations per centre; ignore pending pledges. Keep distinct centre IDs and order by centre_id.",
         "SELECT c.centre_id, c.centre_name, SUM(d.items) AS total_items FROM DriveCentres c JOIN DriveDonations d ON d.centre_id=c.centre_id WHERE d.status='CONFIRMED' AND d.items>=10 GROUP BY c.centre_id, c.centre_name ORDER BY c.centre_id;",
         "SELECT c.centre_id, c.centre_name, SUM(d.items) AS total_items FROM DriveCentres c JOIN DriveDonations d ON d.centre_id=c.centre_id WHERE d.status='CONFIRMED' GROUP BY c.centre_id, c.centre_name HAVING SUM(d.items)>=10 ORDER BY c.centre_id;",
         "WHERE d.items>=10 filters individual donations before summing. Group all confirmed donations per centre, then use HAVING SUM(d.items)>=10 to apply the pickup threshold to the combined total. North's 6+5 qualifies with 11; South must total 12+2=14, not 12. A total of exactly 10 qualifies, and pending pledges never contribute.",
         ["centre_id", "centre_name", "total_items"]),
    ]
    return [incident(f"S{index + 1:02}", difficulty, title, complaint, rules, schema, faulty, reference, cause, columns,
                     [(name, tables, rows) for (name, tables), rows in zip(datasets, expected[index])])
            for index, (difficulty, title, complaint, rules, faulty, reference, cause, columns) in enumerate(definitions)]


def investigation_incident():
    reference = (
        "SELECT r.reader_id, r.reader_name, l.city FROM I01Readers r "
        "LEFT JOIN I01Locations l ON l.reader_id=r.reader_id ORDER BY r.reader_id, l.location_id;"
    )
    faulty = reference.replace("LEFT JOIN", "INNER JOIN")
    cause = (
        "The INNER JOIN keeps only readers with a matching location, so Ari disappears from the directory "
        "even though the healthy reader summary correctly counts two registered readers. A LEFT JOIN "
        "from Readers preserves readers without a location and supplies NULL for their city. The repair "
        "must show Ari with NULL and Bo with East, retain one row per saved location, and keep distinct "
        "readers with the same name. The summary already counts Readers directly and needs no repair."
    )
    entry = incident("I01", "medium", "Reader directory omits readers without locations",
        "The reader summary shows two registered readers, but the directory displays only Bo. Ari has no saved location.",
        "The directory must show every reader with their ID, name and city, including NULL city for readers "
        "without a location. Show one row per saved location, ordered by reader_id then location_id. "
        "The reader summary must count all registered readers once, independently of their locations.",
        "CREATE TABLE I01Readers(reader_id INTEGER PRIMARY KEY, reader_name TEXT);\n"
        "CREATE TABLE I01Locations(location_id INTEGER PRIMARY KEY, reader_id INTEGER REFERENCES I01Readers(reader_id), city TEXT);",
        faulty, reference, cause, ["reader_id", "reader_name", "city"], [
            ("visible", {"I01Readers": [(1, "Ari"), (2, "Bo")], "I01Locations": [(10, 2, "East")]},
             [[1, "Ari", None], [2, "Bo", "East"]]),
            ("shared_names_and_locations", {"I01Readers": [(9, "Same"), (4, "Same"), (12, "No location")],
                                            "I01Locations": [(20, 4, "North"), (21, 4, "South"), (22, 9, "West")]},
             [[4, "Same", "North"], [4, "Same", "South"], [9, "Same", "West"], [12, "No location", None]]),
            ("no_locations", {"I01Readers": [(8, "Dee"), (7, "Dee")]}, [[7, "Dee", None], [8, "Dee", None]]),
            ("empty", {}, []),
        ], "left_to_inner")
    document = entry["document"]
    document["report_style"] = "investigation"
    document["culprit_component"] = "directory"
    document["components"][0].update(id="directory", label="Reader directory",
                                      purpose="Lists every reader and their saved locations, preserving readers without locations.")
    summary = "SELECT COUNT(*) AS readers FROM I01Readers;"
    document["components"].append({"id": "summary", "label": "Reader summary", "purpose": "Counts all registered readers.",
                                    "query": summary, "reference_query": summary, "order_sensitive": True, "numeric_tolerance": 0})
    for scenario, count in zip(document["scenarios"], (2, 3, 2, 0)):
        scenario["approved_outputs"] = {"directory": scenario["approved_outputs"]["report"],
                                        "summary": {"columns": ["readers"], "rows": [[count]]}}
    investigation = (
        "SELECT r.reader_id, r.reader_name FROM I01Readers r LEFT JOIN I01Locations l "
        "ON l.reader_id=r.reader_id WHERE l.location_id IS NULL ORDER BY r.reader_id;"
    )
    entry["sample_answers"] = [
        {"label": "Correct component, repair and complete investigation report", "report": {
            "investigation_sql": investigation, "component_id": "directory",
            "evidence": "The summary counts 2 readers, but the original directory shows only Bo. The investigation returns Ari (reader_id 1) with no matching location.",
            "diagnosis": "The directory uses an INNER JOIN, which removes readers without matching locations. The summary counts Readers directly and is already correct.",
            "repair_sql": reference, "explanation": cause},
         "expected": {"sql_restored": True, "diagnosis_score_band": [4, 5], "explanation_score_band": [4, 5]}},
        {"label": "Correct repair but no understanding", "report": {
            "investigation_sql": investigation, "component_id": "directory", "evidence": "im not too sure",
            "diagnosis": "im not too sure", "repair_sql": reference, "explanation": "im not too sure"},
         "expected": {"sql_restored": True, "diagnosis_score_band": [0, 0], "explanation_score_band": [0, 0]}},
        {"label": "Unrepaired SQL and no understanding", "report": {
            "investigation_sql": investigation, "component_id": "directory", "evidence": "im not too sure",
            "diagnosis": "im not too sure", "repair_sql": faulty, "explanation": "im not too sure"},
         "expected": {"sql_restored": False, "diagnosis_score_band": [0, 0], "explanation_score_band": [0, 0]}},
    ]
    return entry


def build_pack():
    cases = []
    add = cases.append
    add(incident("E01", "easy", "Student departments are mismatched",
        "The student directory shows the wrong department or loses registered students.",
        "Show each student with their department name, ordered by student_id. A student's department_id identifies their department.",
        "CREATE TABLE E01Departments(department_id INTEGER PRIMARY KEY, department_name TEXT);\nCREATE TABLE E01Students(student_id INTEGER PRIMARY KEY, student_name TEXT, department_id INTEGER REFERENCES E01Departments(department_id));",
        "SELECT s.student_id, s.student_name, d.department_name FROM E01Students s JOIN E01Departments d ON s.student_id=d.department_id ORDER BY s.student_id;",
        "SELECT s.student_id, s.student_name, d.department_name FROM E01Students s JOIN E01Departments d ON s.department_id=d.department_id ORDER BY s.student_id;",
        "Student IDs and department IDs identify different entities. Comparing s.student_id with d.department_id loses students when those IDs do not overlap and assigns the wrong department when they happen to overlap. Match s.department_id to d.department_id instead. In the visible records Alice belongs to Business and Ben to Engineering; both students must appear once in student_id order.",
        ["student_id", "student_name", "department_name"], [
            ("visible", {"E01Departments": [(10, "Engineering"), (20, "Business")], "E01Students": [(1, "Alice", 20), (2, "Ben", 10)]}, [[1, "Alice", "Business"], [2, "Ben", "Engineering"]]),
            ("overlapping_ids", {"E01Departments": [(1, "Arts"), (2, "Science")], "E01Students": [(1, "Dana", 2), (2, "Eli", 1)]}, [[1, "Dana", "Science"], [2, "Eli", "Arts"]]),
            ("shared_department", {"E01Departments": [(9, "Law")], "E01Students": [(30, "Same", 9), (10, "Same", 9)]}, [[10, "Same", "Law"], [30, "Same", "Law"]]),
            ("empty", {"E01Departments": [(5, "Unused")]}, []),
        ], "wrong_join_key"))
    add(incident("E02", "easy", "Library members disappear",
        "Members with no current loan are missing from the library member report.",
        "Show every member, one row per loan and a NULL loan_id when there is no loan. Order by member_id then loan_id.",
        "CREATE TABLE E02Members(member_id INTEGER PRIMARY KEY, member_name TEXT);\nCREATE TABLE E02Loans(loan_id INTEGER PRIMARY KEY, member_id INTEGER REFERENCES E02Members(member_id));",
        "SELECT m.member_id, m.member_name, l.loan_id FROM E02Members m INNER JOIN E02Loans l ON l.member_id=m.member_id ORDER BY m.member_id, l.loan_id;",
        "SELECT m.member_id, m.member_name, l.loan_id FROM E02Members m LEFT JOIN E02Loans l ON l.member_id=m.member_id ORDER BY m.member_id, l.loan_id;",
        "The INNER JOIN retains only members with a matching loan, so a member without a loan disappears. A LEFT JOIN from Members to Loans preserves every member and supplies NULL for an unmatched loan_id. Ava's two loans must produce two rows, while Ben must still appear once with a NULL loan_id; DISTINCT would wrongly hide valid loan rows.",
        ["member_id", "member_name", "loan_id"], [
            ("visible", {"E02Members": [(1, "Ava"), (2, "Ben")], "E02Loans": [(101, 1), (102, 1)]}, [[1, "Ava", 101], [1, "Ava", 102], [2, "Ben", None]]),
            ("no_loans", {"E02Members": [(9, "Same"), (4, "Same")]}, [[4, "Same", None], [9, "Same", None]]),
            ("all_matched", {"E02Members": [(3, "Cara")], "E02Loans": [(40, 3)]}, [[3, "Cara", 40]]),
            ("empty", {}, []),
        ], "left_to_inner"))
    add(incident("E03", "easy", "Outreach targets existing buyers",
        "The outreach list includes customers who already ordered and omits customers who never ordered.",
        "List the customer_id and customer_name of customers with no orders, ordered by customer_id. Customers are identified by ID.",
        "CREATE TABLE E03Customers(customer_id INTEGER PRIMARY KEY, customer_name TEXT);\nCREATE TABLE E03Orders(order_id INTEGER PRIMARY KEY, customer_id INTEGER REFERENCES E03Customers(customer_id));",
        "SELECT c.customer_id, c.customer_name FROM E03Customers c WHERE EXISTS (SELECT 1 FROM E03Orders o WHERE o.customer_id=c.customer_id) ORDER BY c.customer_id;",
        "SELECT c.customer_id, c.customer_name FROM E03Customers c WHERE NOT EXISTS (SELECT 1 FROM E03Orders o WHERE o.customer_id=c.customer_id) ORDER BY c.customer_id;",
        "EXISTS selects customers who have an order, which reverses the outreach requirement. Correlated NOT EXISTS selects a customer only when no order belongs to that customer's ID. In the visible data Ava has two orders and must be excluded, while Ben has none and must be included once. Repeated names do not make different customers the same person.",
        ["customer_id", "customer_name"], [
            ("visible", {"E03Customers": [(1, "Ava"), (2, "Ben")], "E03Orders": [(10, 1), (11, 1)]}, [[2, "Ben"]]),
            ("same_name", {"E03Customers": [(7, "Same"), (8, "Same")], "E03Orders": [(90, 8)]}, [[7, "Same"]]),
            ("no_orders", {"E03Customers": [(20, "Dee"), (10, "Eli")]}, [[10, "Eli"], [20, "Dee"]]),
            ("empty", {}, []),
        ], "invert_exists"))
    add(incident("E04", "easy", "Club roster repeats members",
        "A club member is listed several times when they attend more than one event.",
        "List each member who has attended at least one event exactly once, including their ID, ordered by member_id.",
        "CREATE TABLE E04Members(member_id INTEGER PRIMARY KEY, member_name TEXT);\nCREATE TABLE E04Attendance(attendance_id INTEGER PRIMARY KEY, member_id INTEGER REFERENCES E04Members(member_id), event_name TEXT);",
        "SELECT m.member_id, m.member_name FROM E04Members m JOIN E04Attendance a ON a.member_id=m.member_id ORDER BY m.member_id;",
        "SELECT DISTINCT m.member_id, m.member_name FROM E04Members m JOIN E04Attendance a ON a.member_id=m.member_id ORDER BY m.member_id;",
        "The one-to-many join produces one row per attendance record, so a member attending several events is repeated. DISTINCT on both member_id and member_name reduces those rows to one per member without merging different people who share a name. Ava's two attendances should yield one roster row, Ben's single attendance one row, and Cara with no attendance no row.",
        ["member_id", "member_name"], [
            ("visible", {"E04Members": [(1, "Ava"), (2, "Ben"), (3, "Cara")], "E04Attendance": [(10, 1, "Talk"), (11, 1, "Trip"), (12, 2, "Talk")]}, [[1, "Ava"], [2, "Ben"]]),
            ("shared_names", {"E04Members": [(8, "Same"), (4, "Same")], "E04Attendance": [(1, 8, "A"), (2, 4, "B"), (3, 4, "B")]}, [[4, "Same"], [8, "Same"]]),
            ("no_attendance", {"E04Members": [(20, "Dee")]}, []),
            ("empty", {}, []),
        ], "remove_distinct"))
    add(incident("E05", "easy", "Salary alerts select the wrong staff",
        "Payroll alerts identify employees earning less than their manager instead of more.",
        "Show employees whose salary is strictly greater than their own manager's salary, ordered by employee_id. Equal salaries and employees without a manager must be excluded.",
        "CREATE TABLE E05Employees(employee_id INTEGER PRIMARY KEY, employee_name TEXT, salary INTEGER, manager_id INTEGER REFERENCES E05Employees(employee_id));",
        "SELECT e.employee_id, e.employee_name FROM E05Employees e JOIN E05Employees m ON e.manager_id=m.employee_id WHERE e.salary<m.salary ORDER BY e.employee_id;",
        "SELECT e.employee_id, e.employee_name FROM E05Employees e JOIN E05Employees m ON e.manager_id=m.employee_id WHERE e.salary>m.salary ORDER BY e.employee_id;",
        "The self join correctly finds each employee's own manager, but the less-than comparison reverses the salary rule. Use e.salary > m.salary, excluding equal salaries. The manager without a manager has no matching self-join row and must not be reported. In the visible records only Ava earns more than Lead; Ben earns less and Peer earns the same.",
        ["employee_id", "employee_name"], [
            ("visible", {"E05Employees": [(1, "Lead", 100, None), (2, "Ava", 120, 1), (3, "Ben", 80, 1), (4, "Peer", 100, 1)]}, [[2, "Ava"]]),
            ("own_manager", {"E05Employees": [(10, "Low lead", 50, None), (20, "High lead", 200, None), (30, "Same", 100, 10), (40, "Same", 100, 20)]}, [[30, "Same"]]),
            ("equal_and_unmanaged", {"E05Employees": [(8, "Lead", 90, None), (9, "Equal", 90, 8), (7, "Solo", 999, None)]}, []),
            ("empty", {}, []),
        ], "reverse_comparison"))
    add(incident("M01", "medium", "Residents with no open ticket vanish",
        "The support dashboard drops residents who have no open ticket instead of showing zero.",
        "Show every resident and their number of OPEN tickets, including zero, ordered by resident_id. Ignore CLOSED and NULL statuses.",
        "CREATE TABLE M01Residents(resident_id INTEGER PRIMARY KEY, resident_name TEXT);\nCREATE TABLE M01Tickets(ticket_id INTEGER PRIMARY KEY, resident_id INTEGER REFERENCES M01Residents(resident_id), status TEXT);",
        "SELECT r.resident_id, r.resident_name, COUNT(t.ticket_id) AS open_tickets FROM M01Residents r LEFT JOIN M01Tickets t ON t.resident_id=r.resident_id WHERE t.status='OPEN' GROUP BY r.resident_id, r.resident_name ORDER BY r.resident_id;",
        "SELECT r.resident_id, r.resident_name, COUNT(t.ticket_id) AS open_tickets FROM M01Residents r LEFT JOIN M01Tickets t ON t.resident_id=r.resident_id AND t.status='OPEN' GROUP BY r.resident_id, r.resident_name ORDER BY r.resident_id;",
        "WHERE t.status='OPEN' filters after the LEFT JOIN, removing unmatched NULL rows and residents whose only tickets are closed. Put the status predicate in ON so only open tickets match while every resident remains. COUNT(t.ticket_id) ignores the unmatched NULL and gives zero. Ava has one open ticket; Ben has none and Cara has only a closed ticket, so both Ben and Cara must appear with zero.",
        ["resident_id", "resident_name", "open_tickets"], [
            ("visible", {"M01Residents": [(1, "Ava"), (2, "Ben"), (3, "Cara")], "M01Tickets": [(10, 1, "OPEN"), (11, 1, "CLOSED"), (12, 3, "CLOSED")]}, [[1, "Ava", 1], [2, "Ben", 0], [3, "Cara", 0]]),
            ("multiple_and_null", {"M01Residents": [(9, "Same"), (4, "Same")], "M01Tickets": [(20, 4, "OPEN"), (21, 4, "OPEN"), (22, 9, None)]}, [[4, "Same", 2], [9, "Same", 0]]),
            ("no_tickets", {"M01Residents": [(7, "Dee")]}, [[7, "Dee", 0]]),
            ("empty", {}, []),
        ], "left_join_where"))
    add(incident("M02", "medium", "Empty projects report one worker",
        "Projects with no assignments incorrectly show one assigned employee.",
        "Show every project with the count of assignment records, including zero, ordered by project_id.",
        "CREATE TABLE M02Projects(project_id INTEGER PRIMARY KEY, project_name TEXT);\nCREATE TABLE M02Assignments(assignment_id INTEGER PRIMARY KEY, project_id INTEGER REFERENCES M02Projects(project_id), employee_id INTEGER);",
        "SELECT p.project_id, p.project_name, COUNT(*) AS assigned_workers FROM M02Projects p LEFT JOIN M02Assignments a ON a.project_id=p.project_id GROUP BY p.project_id, p.project_name ORDER BY p.project_id;",
        "SELECT p.project_id, p.project_name, COUNT(a.assignment_id) AS assigned_workers FROM M02Projects p LEFT JOIN M02Assignments a ON a.project_id=p.project_id GROUP BY p.project_id, p.project_name ORDER BY p.project_id;",
        "A LEFT JOIN produces one NULL-extended row for a project with no assignments. COUNT(*) counts that placeholder and incorrectly returns one. COUNT(a.assignment_id) counts only real assignment records because the assignment primary key cannot be NULL. Thus Build has two workers while Empty must show zero; preserving the LEFT JOIN also keeps projects without any assignment.",
        ["project_id", "project_name", "assigned_workers"], [
            ("visible", {"M02Projects": [(1, "Build"), (2, "Empty")], "M02Assignments": [(10, 1, 100), (11, 1, 200)]}, [[1, "Build", 2], [2, "Empty", 0]]),
            ("shared_names", {"M02Projects": [(9, "Same"), (4, "Same")], "M02Assignments": [(20, 9, 300)]}, [[4, "Same", 0], [9, "Same", 1]]),
            ("no_assignments", {"M02Projects": [(8, "Solo")]}, [[8, "Solo", 0]]),
            ("empty", {}, []),
        ], "count_all"))
    add(incident("M03", "medium", "Payment joins inflate order totals",
        "Orders with several payment records show an inflated total value of their line items.",
        "Show each order and the sum of its line-item quantity times unit_price, including zero for an order with no items. Payment records must not multiply item totals. Order by order_id.",
        "CREATE TABLE M03Orders(order_id INTEGER PRIMARY KEY);\nCREATE TABLE M03Items(item_id INTEGER PRIMARY KEY, order_id INTEGER REFERENCES M03Orders(order_id), quantity INTEGER, unit_price INTEGER);\nCREATE TABLE M03Payments(payment_id INTEGER PRIMARY KEY, order_id INTEGER REFERENCES M03Orders(order_id), amount INTEGER);",
        "SELECT o.order_id, COALESCE(SUM(i.quantity*i.unit_price),0) AS item_total FROM M03Orders o LEFT JOIN M03Items i ON i.order_id=o.order_id LEFT JOIN M03Payments p ON p.order_id=o.order_id GROUP BY o.order_id ORDER BY o.order_id;",
        "SELECT o.order_id, COALESCE(SUM(i.quantity*i.unit_price),0) AS item_total FROM M03Orders o LEFT JOIN M03Items i ON i.order_id=o.order_id GROUP BY o.order_id ORDER BY o.order_id;",
        "Joining both Items and Payments by order creates one joined row for every item/payment combination. SUM therefore counts each item's value once per payment. Payments are not needed for the required item total; remove that join or aggregate each child before joining. Order 1 has item values 20 and 20, so its total must be 40 rather than 80 despite two payments. Order 2 has no items and must remain with zero. SUM(DISTINCT item value) is invalid because different items can legitimately have equal values.",
        ["order_id", "item_total"], [
            ("visible", {"M03Orders": [(1,), (2,)], "M03Items": [(10, 1, 2, 10), (11, 1, 1, 20)], "M03Payments": [(100, 1, 20), (101, 1, 20)]}, [[1, 40], [2, 0]]),
            ("equal_item_values", {"M03Orders": [(7,)], "M03Items": [(20, 7, 1, 15), (21, 7, 3, 5)], "M03Payments": [(1, 7, 10), (2, 7, 10), (3, 7, 10)]}, [[7, 30]]),
            ("no_payments", {"M03Orders": [(8,), (9,)], "M03Items": [(30, 8, 2, 7)]}, [[8, 14], [9, 0]]),
            ("empty", {}, []),
        ]))
    add(incident("M04", "medium", "Same-name departments share payroll",
        "Separate departments that share a name are merged into one payroll total.",
        "Show every department's ID, name and total employee salary, including zero if unstaffed. Group departments by identity, not just their display name, and order by department_id.",
        "CREATE TABLE M04Departments(department_id INTEGER PRIMARY KEY, department_name TEXT);\nCREATE TABLE M04Employees(employee_id INTEGER PRIMARY KEY, department_id INTEGER REFERENCES M04Departments(department_id), salary INTEGER);",
        "SELECT d.department_id, d.department_name, COALESCE(SUM(e.salary),0) AS payroll FROM M04Departments d LEFT JOIN M04Employees e ON e.department_id=d.department_id GROUP BY d.department_name ORDER BY d.department_id;",
        "SELECT d.department_id, d.department_name, COALESCE(SUM(e.salary),0) AS payroll FROM M04Departments d LEFT JOIN M04Employees e ON e.department_id=d.department_id GROUP BY d.department_id, d.department_name ORDER BY d.department_id;",
        "GROUP BY department_name merges distinct departments with the same display name and sums their employees together. Group by department_id and department_name so each department retains its own payroll. Departments 1 and 2 are both called Support but must have separate totals 100 and 250, while the unstaffed Lab stays at zero through LEFT JOIN and COALESCE. SQLite permits the faulty non-grouped ID selection, so the query executes while giving semantically wrong groups.",
        ["department_id", "department_name", "payroll"], [
            ("visible", {"M04Departments": [(1, "Support"), (2, "Support"), (3, "Lab")], "M04Employees": [(10, 1, 100), (11, 2, 200), (12, 2, 50)]}, [[1, "Support", 100], [2, "Support", 250], [3, "Lab", 0]]),
            ("empty_same_names", {"M04Departments": [(8, "Same"), (4, "Same")]}, [[4, "Same", 0], [8, "Same", 0]]),
            ("unique_names", {"M04Departments": [(9, "Arts")], "M04Employees": [(20, 9, 30), (21, 9, 40)]}, [[9, "Arts", 70]]),
            ("empty", {}, []),
        ]))
    add(incident("M05", "medium", "Course rosters mix academic terms",
        "A student's enrolment is repeated against course offerings from other academic terms.",
        "Show each enrolment with the instructor of that exact course_id and term. Both columns identify an offering. Order by enrolment_id.",
        "CREATE TABLE M05Offerings(course_id INTEGER, term TEXT, instructor TEXT, PRIMARY KEY(course_id,term));\nCREATE TABLE M05Enrolments(enrolment_id INTEGER PRIMARY KEY, student_name TEXT, course_id INTEGER, term TEXT, FOREIGN KEY(course_id,term) REFERENCES M05Offerings(course_id,term));",
        "SELECT e.enrolment_id, e.student_name, e.course_id, e.term, o.instructor FROM M05Enrolments e JOIN M05Offerings o ON o.course_id=e.course_id ORDER BY e.enrolment_id;",
        "SELECT e.enrolment_id, e.student_name, e.course_id, e.term, o.instructor FROM M05Enrolments e JOIN M05Offerings o ON o.course_id=e.course_id AND o.term=e.term ORDER BY e.enrolment_id;",
        "Course ID alone does not identify an offering because the same course runs in multiple terms. Joining only course_id combines each enrolment with instructors from other terms and duplicates rows. Add o.term=e.term to the join so the composite key matches exactly. Ava's 2026-T1 enrolment must list Dr Tan once and Ben's 2026-T2 enrolment Dr Lim once, without cross-term instructors.",
        ["enrolment_id", "student_name", "course_id", "term", "instructor"], [
            ("visible", {"M05Offerings": [(101, "2026-T1", "Dr Tan"), (101, "2026-T2", "Dr Lim")], "M05Enrolments": [(1, "Ava", 101, "2026-T1"), (2, "Ben", 101, "2026-T2")]}, [[1, "Ava", 101, "2026-T1", "Dr Tan"], [2, "Ben", 101, "2026-T2", "Dr Lim"]]),
            ("same_term_many_courses", {"M05Offerings": [(7, "T1", "A"), (8, "T1", "B"), (7, "T2", "C")], "M05Enrolments": [(9, "Same", 8, "T1"), (4, "Same", 7, "T2")]}, [[4, "Same", 7, "T2", "C"], [9, "Same", 8, "T1", "B"]]),
            ("unselected_offering", {"M05Offerings": [(6, "T3", "Unused")]}, []),
            ("empty", {}, []),
        ], "wrong_join_key"))
    add(incident("M06", "medium", "Unpaid-customer list becomes empty",
        "Adding a paid invoice without an assigned customer makes the unpaid-customer report unexpectedly empty.",
        "Show customers with no PAID invoice, ordered by customer_id. Ignore unpaid invoices and invoices whose customer_id is NULL.",
        "CREATE TABLE M06Customers(customer_id INTEGER PRIMARY KEY, customer_name TEXT);\nCREATE TABLE M06Invoices(invoice_id INTEGER PRIMARY KEY, customer_id INTEGER REFERENCES M06Customers(customer_id), status TEXT);",
        "SELECT c.customer_id, c.customer_name FROM M06Customers c WHERE c.customer_id NOT IN (SELECT i.customer_id FROM M06Invoices i WHERE i.status='PAID') ORDER BY c.customer_id;",
        "SELECT c.customer_id, c.customer_name FROM M06Customers c WHERE NOT EXISTS (SELECT 1 FROM M06Invoices i WHERE i.customer_id=c.customer_id AND i.status='PAID') ORDER BY c.customer_id;",
        "The NOT IN subquery includes a NULL customer_id from the unassigned paid invoice. SQL comparisons against NULL are unknown, so NOT IN does not evaluate to true for the other customers and wrongly removes them. Correlated NOT EXISTS checks only paid invoices belonging to each customer's ID and safely ignores NULL customer IDs. Ava has a paid invoice and must be excluded; Ben has only an unpaid invoice and Cara has none, so both must be listed.",
        ["customer_id", "customer_name"], [
            ("visible", {"M06Customers": [(1, "Ava"), (2, "Ben"), (3, "Cara")], "M06Invoices": [(10, 1, "PAID"), (11, 2, "UNPAID"), (12, None, "PAID")]}, [[2, "Ben"], [3, "Cara"]]),
            ("null_invoice_only", {"M06Customers": [(9, "Same"), (4, "Same")], "M06Invoices": [(20, None, "PAID")]}, [[4, "Same"], [9, "Same"]]),
            ("no_invoices", {"M06Customers": [(7, "Dee")]}, [[7, "Dee"]]),
            ("empty", {}, []),
        ]))
    add(incident("M07", "medium", "Unreserved stock shows no availability",
        "Products without reservation records show NULL available stock instead of their full on-hand quantity.",
        "For every product show on_hand minus the total reserved quantity, using zero reservations when none exist. Order by product_id.",
        "CREATE TABLE M07Stock(product_id INTEGER PRIMARY KEY, product_name TEXT, on_hand INTEGER);\nCREATE TABLE M07Reservations(reservation_id INTEGER PRIMARY KEY, product_id INTEGER REFERENCES M07Stock(product_id), quantity INTEGER NOT NULL);",
        "SELECT s.product_id, s.product_name, s.on_hand-SUM(r.quantity) AS available FROM M07Stock s LEFT JOIN M07Reservations r ON r.product_id=s.product_id GROUP BY s.product_id, s.product_name, s.on_hand ORDER BY s.product_id;",
        "SELECT s.product_id, s.product_name, s.on_hand-COALESCE(SUM(r.quantity),0) AS available FROM M07Stock s LEFT JOIN M07Reservations r ON r.product_id=s.product_id GROUP BY s.product_id, s.product_name, s.on_hand ORDER BY s.product_id;",
        "For a product with no matching reservations, SUM(r.quantity) is NULL and subtracting NULL from on_hand also yields NULL. Replace only the missing reservation sum with zero using COALESCE(SUM(r.quantity),0), then subtract it from stock. The visible Pen has 10 minus 5 reserved, leaving 5; the Book has no reservations, so it must retain all 8 units. COALESCE(on_hand-SUM(...),0) would incorrectly turn Book's availability into zero.",
        ["product_id", "product_name", "available"], [
            ("visible", {"M07Stock": [(1, "Pen", 10), (2, "Book", 8)], "M07Reservations": [(10, 1, 2), (11, 1, 3)]}, [[1, "Pen", 5], [2, "Book", 8]]),
            ("zero_and_full", {"M07Stock": [(9, "Same", 0), (4, "Same", 6)], "M07Reservations": [(20, 4, 6)]}, [[4, "Same", 0], [9, "Same", 0]]),
            ("no_reservations", {"M07Stock": [(7, "Lamp", 13)]}, [[7, "Lamp", 13]]),
            ("empty", {}, []),
        ]))
    add(incident("M08", "medium", "Latest readings omit quieter devices",
        "The device dashboard keeps readings only from devices updated at the latest time across the entire fleet.",
        "Show every device with its latest reading by recorded_at, keeping every reading tied at that device's latest timestamp. Devices with no readings appear once with NULL reading fields. Order by device_id then reading_id.",
        "CREATE TABLE M08Devices(device_id INTEGER PRIMARY KEY, device_name TEXT);\nCREATE TABLE M08Readings(reading_id INTEGER PRIMARY KEY, device_id INTEGER REFERENCES M08Devices(device_id), recorded_at INTEGER, value INTEGER);",
        "SELECT d.device_id, d.device_name, r.reading_id, r.value FROM M08Devices d LEFT JOIN M08Readings r ON r.device_id=d.device_id WHERE r.recorded_at=(SELECT MAX(recorded_at) FROM M08Readings) ORDER BY d.device_id, r.reading_id;",
        "SELECT d.device_id, d.device_name, r.reading_id, r.value FROM M08Devices d LEFT JOIN M08Readings r ON r.device_id=d.device_id AND r.recorded_at=(SELECT MAX(x.recorded_at) FROM M08Readings x WHERE x.device_id=d.device_id) ORDER BY d.device_id, r.reading_id;",
        "The uncorrelated MAX uses the newest timestamp for the entire fleet, so a device whose own latest reading is older disappears. The WHERE predicate also removes devices with no readings. Correlate MAX by device_id and place the timestamp condition in the LEFT JOIN's ON clause. Alpha must show its reading at time 20, Beta its own latest at time 15, and Silent a NULL reading. If a device has several readings at its maximum timestamp, retain all of them rather than choosing an arbitrary one.",
        ["device_id", "device_name", "reading_id", "value"], [
            ("visible", {"M08Devices": [(1, "Alpha"), (2, "Beta"), (3, "Silent")], "M08Readings": [(10, 1, 10, 40), (11, 1, 20, 42), (12, 2, 15, 30)]}, [[1, "Alpha", 11, 42], [2, "Beta", 12, 30], [3, "Silent", None, None]]),
            ("tied_latest", {"M08Devices": [(9, "Same"), (4, "Same")], "M08Readings": [(20, 4, 5, 1), (21, 4, 8, 2), (22, 4, 8, 3), (23, 9, 7, 4)]}, [[4, "Same", 21, 2], [4, "Same", 22, 3], [9, "Same", 23, 4]]),
            ("no_readings", {"M08Devices": [(7, "Unused")]}, [[7, "Unused", None, None]]),
            ("empty", {}, []),
        ]))
    add(incident("M09", "medium", "Course completion accepts repeated passes",
        "Students passing one required course several times are marked complete while students passing all distinct required courses can be missed.",
        "List students who passed every distinct required course, ordered by student_id. Repeated passes count once per required course; optional courses do not count. If no courses are required, every student qualifies.",
        "CREATE TABLE M09Students(student_id INTEGER PRIMARY KEY, student_name TEXT);\nCREATE TABLE M09RequiredCourses(course_id INTEGER PRIMARY KEY);\nCREATE TABLE M09Passes(pass_id INTEGER PRIMARY KEY, student_id INTEGER REFERENCES M09Students(student_id), course_id INTEGER);",
        "SELECT s.student_id, s.student_name FROM M09Students s WHERE (SELECT COUNT(*) FROM M09Passes p JOIN M09RequiredCourses r ON r.course_id=p.course_id WHERE p.student_id=s.student_id)=(SELECT COUNT(*) FROM M09RequiredCourses) ORDER BY s.student_id;",
        "SELECT s.student_id, s.student_name FROM M09Students s WHERE NOT EXISTS (SELECT 1 FROM M09RequiredCourses r WHERE NOT EXISTS (SELECT 1 FROM M09Passes p WHERE p.student_id=s.student_id AND p.course_id=r.course_id)) ORDER BY s.student_id;",
        "COUNT(*) counts pass records rather than coverage of distinct required courses, so two passes for course 101 can incorrectly stand in for courses 101 and 102. Extra repeat passes can also make a fully qualified student's count too large. The double NOT EXISTS checks that no required course lacks a pass for this student; COUNT(DISTINCT required course) is another valid approach. Ava passed both required courses and qualifies, Ben passed only 101 twice and does not, and Cara's repeat pass must not disqualify her. Optional courses never replace a required course; with no required courses all students satisfy the rule.",
        ["student_id", "student_name"], [
            ("visible", {"M09Students": [(1, "Ava"), (2, "Ben"), (3, "Cara")], "M09RequiredCourses": [(101,), (102,)], "M09Passes": [(10, 1, 101), (11, 1, 102), (12, 2, 101), (13, 2, 101), (14, 3, 101), (15, 3, 102), (16, 3, 102)]}, [[1, "Ava"], [3, "Cara"]]),
            ("optional_courses", {"M09Students": [(9, "Same"), (4, "Same")], "M09RequiredCourses": [(7,)], "M09Passes": [(20, 4, 8), (21, 9, 7), (22, 9, 8)]}, [[9, "Same"]]),
            ("no_requirements", {"M09Students": [(8, "Dee"), (3, "Eli")], "M09Passes": [(30, 8, 999)]}, [[3, "Eli"], [8, "Dee"]]),
            ("empty", {}, []),
        ]))
    add(incident("M10", "medium", "Loyalty totals ignore small payments",
        "Customers whose combined payments reach the loyalty threshold are omitted when no single payment reaches it.",
        "Show customers whose total completed-payment amount is at least 100, including that full total, ordered by customer_id. Amounts are nonnegative and stored as integer units.",
        "CREATE TABLE M10Customers(customer_id INTEGER PRIMARY KEY, customer_name TEXT);\nCREATE TABLE M10Payments(payment_id INTEGER PRIMARY KEY, customer_id INTEGER REFERENCES M10Customers(customer_id), amount INTEGER NOT NULL);",
        "SELECT c.customer_id, c.customer_name, SUM(p.amount) AS total_paid FROM M10Customers c JOIN M10Payments p ON p.customer_id=c.customer_id WHERE p.amount>=100 GROUP BY c.customer_id, c.customer_name ORDER BY c.customer_id;",
        "SELECT c.customer_id, c.customer_name, SUM(p.amount) AS total_paid FROM M10Customers c JOIN M10Payments p ON p.customer_id=c.customer_id GROUP BY c.customer_id, c.customer_name HAVING SUM(p.amount)>=100 ORDER BY c.customer_id;",
        "WHERE p.amount>=100 filters individual payment rows before aggregation, omitting customers who qualify through several smaller payments and undercounting a qualifying customer with mixed payment sizes. Group every payment by customer first, then apply HAVING SUM(p.amount)>=100. Ava's payments 60 and 60 sum to 120 and must qualify; Ben's 120 and 20 must total 140 rather than 120. Cara's total 90 is below the threshold and must be absent. A total exactly 100 qualifies.",
        ["customer_id", "customer_name", "total_paid"], [
            ("visible", {"M10Customers": [(1, "Ava"), (2, "Ben"), (3, "Cara"), (4, "Dee")], "M10Payments": [(10, 1, 60), (11, 1, 60), (12, 2, 120), (13, 2, 20), (14, 3, 90)]}, [[1, "Ava", 120], [2, "Ben", 140]]),
            ("threshold_and_names", {"M10Customers": [(9, "Same"), (4, "Same")], "M10Payments": [(20, 4, 40), (21, 4, 60), (22, 9, 99)]}, [[4, "Same", 100]]),
            ("no_payments", {"M10Customers": [(7, "Unused")]}, []),
            ("empty", {}, []),
        ]))
    competitions = [{"key": difficulty, "title": f"DEV - Database Rescue - {difficulty.title()}",
                     "description": f"Development test competition: {count} {difficulty} SQL incidents. Judge the query, repair it and explain its effect. Submission is final. Answer points are 75% SQL and 25% explanation.",
                     "topic": "joins", "incident_keys": [row["key"] for row in cases if row["document"]["difficulty"] == difficulty],
                     "config": {"class_groups": [], "leaderboard": True, "points": {"easy": 10, "medium": 20, "hard": 30}, "time_tiebreak": True},
                     "opens_at": None, "closes_at": None}
                    for difficulty, count in (("easy", 5), ("medium", 10))]
    cases.append(investigation_incident())
    competitions.append({"key": "investigation", "title": "DEV - Database Rescue - Investigation",
                         "description": "Development test competition: one medium investigation incident with two application queries. Run an investigation, identify the faulty query, record evidence, diagnose, repair and explain its effect. Submission is final. Answer points are 75% SQL and 25% explanation.",
                         "topic": "joins", "incident_keys": ["I01"],
                         "config": {"class_groups": [], "leaderboard": True, "points": {"easy": 10, "medium": 20, "hard": 30}, "time_tiebreak": True},
                         "opens_at": None, "closes_at": None})
    practice = practice_incidents()
    cases.extend(practice)
    competitions.append({"key": "practice", "title": PRACTICE_TITLE,
                         "description": PRACTICE_DESCRIPTION, "topic": "sql-basics",
                         "incident_keys": [entry["key"] for entry in practice],
                         "config": {"practice": True, "class_groups": [], "leaderboard": False,
                                    "points": {"easy": 10, "medium": 20, "hard": 30}, "time_tiebreak": False},
                         "opens_at": None, "closes_at": None})
    stages = staged_incidents()
    cases.extend(stages)
    competitions.append({"key": "multi-stage", "title": "DEV - Database Rescue - Campus Food Drive",
                         "description": "The campus food drive needs reliable reports before pickup day. Help its coordinator verify confirmed donations, restore the collection-centre overview, and schedule bulk pickups. The stages share the same centres and donations but test filtering, LEFT JOIN, and GROUP BY with HAVING. Solve each stage to unlock the next.",
                         "topic": "joins", "incident_keys": [entry["key"] for entry in stages],
                         "config": {"multi_stage": True, "class_groups": [], "leaderboard": True,
                                    "points": {"easy": 10, "medium": 20, "hard": 30}, "time_tiebreak": True},
                         "opens_at": None, "closes_at": None})
    return {
        "version": "rescue-dev-competitions-v1", "origin": "Original synthetic teaching and development fixtures; no external question-bank content.",
        "notes": "Private instructor material. Expected SQL outputs are exact. LLM score bands are proposed calibration labels, not measured scores or guarantees. All incidents deliberately contain an incorrect query.",
        "incidents": cases,
        "competitions": competitions,
    }


def guide(pack):
    lines = ["# Azure development competition test cases", "",
             "Private instructor material: this file contains repairs, hidden datasets and answer keys. Do not put it in frontend/public or show it to students.", "",
             "The pack creates **DEV - Database Rescue - Easy** (5 verdict incidents, 50 maximum points), **DEV - Database Rescue - Medium** (10 verdict incidents, 200 maximum points), **DEV - Database Rescue - Investigation** (1 medium investigation incident with two queries, 20 maximum points), **Practice competition** (3 easy verdict incidents, 30 maximum points), and **DEV - Database Rescue - Campus Food Drive** (3 related stages, 50 maximum points). The four DEV competitions use the joins topic; Practice uses sql-basics. Each incident contains exactly one incorrect query; I01 also includes a healthy reader summary. Practice covers filtering (P01), DISTINCT (P02), and sorting (P03), and allows unlimited retries.", "",
             "## Run these locally", "",
             "The disposable local preview automatically includes all five competitions, already approved and published, alongside the original presentation competition. Start or restart it from the repository root with `.\\.venv\\Scripts\\python.exe backend\\competition_tests\\browser_server.py`, then open http://127.0.0.1:3017/student/competitions using the local student login described in COMPETITION_README.md. Staff can see all 22 imported incidents under Incident Management. No browser importer is needed locally. Restarting this preview restores the original examples and resets its temporary student work; the full application and Azure databases are unaffected.", "",
             "## Add these to the deployed development site", "",
             "The deployment workflow watches `developer`; deploying code does not insert competition data. Deploy the practice and multi-stage competition features before importing this updated pack: the backend must accept config.practice and config.multi_stage, support repeatable practice sessions, and enforce stage prerequisites. The importer uses the staff API to load data; it does not deploy code.", "",
             "1. Sign in as an admin/staff at https://proud-stone-0ec93a000.2.azurestaticapps.net/ and open Competition management.",
             "2. Open `backend/scripts/import_competition_dev_pack.js`, copy its complete contents and run it in the browser developer console on that site. A small import panel appears at the top right of the webpage. Click its Choose File control and select `backend/app/data/database_rescue_dev_competitions.json`. `Promise <pending>` is normal while the script waits for your file. Closing the file picker keeps the panel open so you can retry; Cancel import closes it without making requests. The script uses your existing access token locally; do not paste your token or password into this chat.",
             "3. The script creates/validates/approves the 22 incidents and creates all five competitions as **drafts**. It never publishes, changes existing definitions or creates student submissions. Re-running reuses identical content, including the original Easy/Medium competitions if already imported; conflicting titles stop with an error. A failed run may leave reusable drafts; fix the cause and rerun.",
             "4. In Competition management, open each new competition. For the four DEV competitions, choose the intended test class groups and participation window, save, then Publish. For Practice competition, keep practice mode, all class groups, no dates and no leaderboard; publish it to show the prominent practice card. Empty class groups mean every student can see a published competition. If the student Competition tab is hidden, configure `COMPETITIONS_ENABLED=True` on the Azure backend and restart it.",
             "5. Use a student in an allowed class group. Easy should have 5 missions and 50 maximum points; Medium should have 10 missions and 200 maximum points; Investigation should have 1 mission and 20 maximum points. Campus Food Drive should have three stages and 50 maximum points, with stages 2 and 3 initially locked. A failed submission must leave later stages locked; use Retry stage to submit a new repair. Only a successful submitted repair unlocks the next stage; merely checking a repair or receiving explanation points cannot unlock it. Practice should have 3 Easy missions and 30 maximum points. A submitted answer is final within its session; students can start Practice again without limit. Each restart clears the current answers and points without displaying an attempt number.", "",
             "The script is restricted to the supplied development site's origin and its deployed backend, https://aidb-backend.azurewebsites.net/api/v1. It does not rely on Azure management credentials or direct database access. Once the feature is deployed, no additional commits or pushes are needed to import this data.", "",
             "## Exact student test inputs", "",
             "For E01-E05, M01-M10, P01-P03 and S01-S03 select **Incorrect**. Paste **Reference repair SQL** below into the SQL editor and **Complete explanation** into Short explanation. Preview and check the repair before submitting. I01 uses the investigation report workflow described below, without a Correct / Incorrect choice.", "",
             "- Complete explanation: proposed diagnosis 4-5/5 and effect 4-5/5; SQL passes all fixtures (three for practice, four for the other incidents). Easy answer points should be 9.5-10/10, Medium 19-20/20 if both criteria fall in those bands. LLM marks can vary; these bands are calibration expectations.",
             "- Correct repair + exact explanation `im not too sure`: expected explanation 0/10; Easy 7.5/10 or Medium 15/20. SQL correctness must not earn explanation marks.",
             "- Original faulty SQL + exact explanation `im not too sure`: SQL must fail at least the visible fixture; expected explanation 0/10 and answer points 0.",
             "- Correct repair + blank explanation: submission must be rejected and the mission must remain editable.",
             "- Correct verdict + correct repair pasted: the original faulty SQL is judged, so SQL points must be 0; the declared verdict contradicts the fault. Use the Incorrect verdict for valid repairs.",
             "- After an accepted submission: return to that competition's Dashboard; show the points and grade; remove the mission edit/review link. Opening its old URL returns to Dashboard. API draft edits/new submissions must return 409 until an unsolved story stage is explicitly retried. Solved story stages stay complete. Other available, unsubmitted missions remain editable.",
             "- For independent competitions, after all required answers, including incorrect ones: participation is Complete and optional feedback appears. No additional completion points are awarded. The Medium and Campus Food Drive competitions can earn the topic badge: Easy has no Medium/Hard incident, and Investigation has only one mission whereas the badge requires two restorations. Campus Food Drive includes medium stages and completes only after all three stages are solved.",
             "- Grading failure: retain the final answer and any 75% SQL points; explanation is pending, not a fabricated zero. Retry explanation grading from Dashboard without creating another submission.", "",
             "For the food-drive story, use Retry stage after an unsuccessful submission; a solved stage stays complete, and all three stages must be solved to complete participation. For Practice, use Start new attempt to start a fresh session and test another answer variant; earlier submissions remain available to staff. For the independent DEV competitions, use another test student or create a separate competition with the same approved incidents to test another answer variant. Do not try to overwrite the first submission.", "",
             "## Exact incident authoring fields and datasets", "",
             "The importer fills these automatically. For manual entry choose Create Incident > Create from scratch. In Overview use topic `joins` for E/M/I/S incidents and `sql-basics` for P01-P03, with the stated difficulty. For E01-E05 and M01-M10 use Student response format `Single-query verdict`; in SQL & fault keep one query, name it `Application report`, and select it as faulty. For S01-S03 use `Single-query verdict` with one faulty query named `Application report`. The three stages deliberately share one schema; create a Multi-stage competition, write its shared story, and order the stages S01, S02, S03. You can reorder a published story and Save changes before any student joins. Once students join, use Create editable copy to prepare a changed order in a new draft without changing their progress. For P01-P03 use `Single-query verdict` with one faulty query named `Application query`. For I01 use `Investigation report`, retain two queries named `Reader directory` and `Reader summary`, and designate only Reader directory as faulty. Component IDs such as `report`, `directory` and `summary` are internal JSON identifiers; retain the IDs assigned by the manual form. Fill the complaint, required behaviour, schema, initial SQL, reference SQL and private cause below. In Result comparison settings enable `Require rows in the expected order` for E/M/I/S incidents and P03, leave it disabled for P01/P02, and use numeric tolerance `0`. In Datasets add the listed datasets (three for practice, four for the others) with exact expected outputs for every component, marking only `visible` as visible. Use the listed fault type, validate, approve, then select the approved versions when creating each competition. JSON null below means a database NULL cell.", ""]
    for entry in pack["incidents"]:
        d = entry["document"]
        culprit = next(c for c in d["components"] if c["id"] == d["culprit_component"])
        lines.extend([f"## {d['title']} ({d['difficulty']})", "", f"Fault type: `{d['fault_template']}`. Report style: `{d['report_style']}`. Faulty component ID: `{d['culprit_component']}`.", "",
                      "**Application complaint**", "", d["complaint"], "", "**Required application behaviour / component purpose**", "", d["business_rules"], "",
                      "**Schema SQL**", "", "```sql", d["schema_sql"], "```", "", "**Initial faulty SQL**", "", "```sql", culprit["query"], "```", "",
                      "**Reference repair SQL**", "", "```sql", culprit["reference_query"], "```", "",
                      "**Private fault cause / Complete explanation**", "", d["fault_cause"], "", "**Checkpoint hints**", ""])
        lines.extend(f"{i}. {hint}" for i, hint in enumerate(d["checkpoints"], 1))
        if d["report_style"] == "investigation":
            for component in d["components"]:
                if component["id"] != d["culprit_component"]:
                    lines.extend(["", f"**Healthy query: {component['label']} (`{component['id']}`)**", "",
                                  component["purpose"], "", "```sql", component["query"], "```", "",
                                  "Use the same SQL for its initial and reference query; it must remain correct in every dataset."])
            sample = entry["sample_answers"][0]["report"]
            lines.extend(["", "**Exact student investigation steps**", "",
                          "1. Open I01 under DEV - Database Rescue - Investigation and inspect both application query outputs.",
                          "2. Paste this SQL in Investigate and click Run investigation. It returns Ari (reader_id 1), who has no location:",
                          "", "```sql", sample["investigation_sql"], "```", "",
                          "3. In Evidence gathered enter:", "", sample["evidence"], "",
                          "4. Select Reader directory as the suspected query component. In Semantic cause enter:", "", sample["diagnosis"], "",
                          "5. Paste Reference repair SQL into the repair editor. Leave the healthy Reader summary unchanged. Preview and check the repair; all 8 checks (2 queries x 4 datasets) should pass.",
                          "6. Paste Complete explanation into Effect on application outputs, then Submit incident report. Expected SQL points: 15/20; explanation contributes up to 5/20. Proposed total with the complete explanation: 19-20/20.",
                          "7. Confirm participation completes and the answer is locked. A blank evidence/diagnosis/repair/explanation or a missing investigation run must reject submission. Selecting Reader summary cannot repair the still-faulty directory.",
                          "", "For the no-understanding variants, fill Evidence gathered, Semantic cause and Effect on application outputs with `im not too sure`; keep a real investigation run. With the correct repair expect 15/20 SQL points and proposed explanation 0/10; with the original faulty SQL expect 0 points.",
                          "For direct API tests, run investigation SQL through the mission's /runs endpoint and put its returned run_id in the report before saving and submitting. The JSON sample reports omit run_id because it is allocated at runtime."])
        lines.extend(["", "**Datasets and exact expected outputs**", ""])
        for s in d["scenarios"]:
            outputs = s["approved_outputs"]["report"] if d["report_style"] == "verdict" else s["approved_outputs"]
            lines.extend([f"Dataset `{s['id']}` ({'visible' if s['visible'] else 'hidden'}):", "", "```sql", s["seed_sql"] or "-- Empty dataset: leave the records SQL field blank.", "```", "", "```json", json.dumps(outputs, indent=2), "```", ""])
    lines.extend(["## Rebuild and check locally", "", "```powershell", ".\\.venv\\Scripts\\python.exe backend\\scripts\\build_competition_dev_pack.py", ".\\.venv\\Scripts\\python.exe -m pytest backend/competition_tests/test_dev_competitions.py -q", "```", "",
                  "Local tests validate every independently authored oracle, verify repairs and original faults, and exercise importing through the real staff/student APIs with mocked Azure grading. They do not write to Azure. Real grading still requires working Azure OpenAI settings on the deployed backend.", ""])
    return "\n".join(lines)


def main():
    pack = build_pack()
    PACK_PATH.write_text(json.dumps(pack, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    GUIDE_PATH.write_text(guide(pack), encoding="utf-8")
    print(f"Prepared {len(pack['incidents'])} incidents and {len(pack['competitions'])} competition definitions.")
    print(PACK_PATH)
    print(GUIDE_PATH)


if __name__ == "__main__":
    main()
