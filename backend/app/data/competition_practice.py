"""Original synthetic practice questions shared by the starter and dev import pack."""

PRACTICE_TITLE = "Practice competition"
PRACTICE_DESCRIPTION = "Build confidence with three easy SQL repairs: filtering, duplicates and sorting. Practise as many times as you like."


def practice_documents():
    definitions = [
        {
            "title": "The wrong pass list",
            "complaint": "The pass list is showing students who scored below 50, while students who passed are missing.",
            "business_rules": "Show the name and score of every student with a score of at least 50. Include a score of exactly 50. Row order does not matter.",
            "schema_sql": "CREATE TABLE PracticeScores (id INTEGER PRIMARY KEY, name TEXT, score INTEGER);",
            "query": "SELECT name, score FROM PracticeScores WHERE score < 50",
            "reference": "SELECT name, score FROM PracticeScores WHERE score >= 50",
            "columns": ["name", "score"],
            "fixtures": [
                ("INSERT INTO PracticeScores VALUES (1,'Aisha',80),(2,'Ben',40),(3,'Chen',50);", [["Aisha", 80], ["Chen", 50]]),
                ("INSERT INTO PracticeScores VALUES (4,'Devi',49),(5,'Eli',50),(6,'Farah',51);", [["Eli", 50], ["Farah", 51]]),
                ("", []),
            ],
            "fault_cause": "The WHERE condition selects scores below 50. Using >= 50 includes passing students and the boundary score of exactly 50.",
            "checkpoints": ["Compare the scores in the table with the pass rule.", "Which comparison includes both 50 and scores above 50?"],
            "order_sensitive": False,
        },
        {
            "title": "Repeated workshop names",
            "complaint": "The workshop picker repeats SQL Basics because several students registered for the same workshop.",
            "business_rules": "Show each workshop name exactly once, even when multiple students have registered for it. Row order does not matter.",
            "schema_sql": "CREATE TABLE PracticeRegistrations (id INTEGER PRIMARY KEY, student TEXT, workshop TEXT NOT NULL);",
            "query": "SELECT workshop FROM PracticeRegistrations",
            "reference": "SELECT DISTINCT workshop FROM PracticeRegistrations",
            "columns": ["workshop"],
            "fixtures": [
                ("INSERT INTO PracticeRegistrations VALUES (1,'Aisha','SQL Basics'),(2,'Ben','SQL Basics'),(3,'Chen','Data Design');", [["SQL Basics"], ["Data Design"]]),
                ("INSERT INTO PracticeRegistrations VALUES (4,'Devi','Joins'),(5,'Eli','Joins'),(6,'Farah','Joins');", [["Joins"]]),
                ("", []),
            ],
            "fault_cause": "SELECT returns one workshop value per registration, causing duplicates. DISTINCT returns each workshop name only once.",
            "checkpoints": ["Look for repeated workshop values in different registration rows.", "Which SELECT keyword removes duplicate output rows?"],
            "order_sensitive": False,
        },
        {
            "title": "The backwards price list",
            "complaint": "The shop promises cheapest first, but its catalogue currently displays the most expensive item first.",
            "business_rules": "Show each product name and price in ascending price order, cheapest first. For equal prices, sort product names alphabetically in ascending order.",
            "schema_sql": "CREATE TABLE PracticeProducts (id INTEGER PRIMARY KEY, name TEXT NOT NULL, price INTEGER NOT NULL);",
            "query": "SELECT name, price FROM PracticeProducts ORDER BY price DESC, name ASC",
            "reference": "SELECT name, price FROM PracticeProducts ORDER BY price ASC, name ASC",
            "columns": ["name", "price"],
            "fixtures": [
                ("INSERT INTO PracticeProducts VALUES (1,'Notebook',5),(2,'Pen',2),(3,'Bag',20);", [["Pen", 2], ["Notebook", 5], ["Bag", 20]]),
                ("INSERT INTO PracticeProducts VALUES (4,'Pencil',1),(5,'Eraser',1),(6,'Ruler',3);", [["Eraser", 1], ["Pencil", 1], ["Ruler", 3]]),
                ("", []),
            ],
            "fault_cause": "ORDER BY price DESC puts the highest price first. ASC puts the cheapest first, while name ASC preserves the required order for price ties.",
            "checkpoints": ["Compare the first price in the output with the cheapest price in the table.", "ASC sorts upwards; DESC sorts downwards. Keep the name tie rule too."],
            "order_sensitive": True,
        },
    ]
    return [{
        "title": definition["title"], "topic": "sql-basics", "difficulty": "easy", "report_style": "verdict",
        "complaint": definition["complaint"], "business_rules": definition["business_rules"],
        "schema_sql": definition["schema_sql"],
        "components": [{"id": "report", "label": "Application query", "purpose": "Provides the records described in the complaint.",
                        "query": definition["query"], "reference_query": definition["reference"],
                        "order_sensitive": definition["order_sensitive"], "numeric_tolerance": 0}],
        "culprit_component": "report", "fault_template": "manual:v1", "fault_cause": definition["fault_cause"],
        "checkpoints": definition["checkpoints"], "oracle_confirmed": True, "alternative_repairs": [],
        "scenarios": [{"id": name, "label": label, "visible": index == 0, "seed_sql": seed,
                       "approved_outputs": {"report": {"columns": definition["columns"], "rows": rows}}}
                      for index, ((seed, rows), name, label) in enumerate(zip(
                          definition["fixtures"], ("visible", "boundary", "empty"),
                          ("Example records", "Boundary records", "Empty table")))],
    } for definition in definitions]

