"""Prompts for the What-If LLM calls.

Templates use [[SENTINEL]] tokens replaced with str.replace, as erd_rubric does:
the inputs are JSON, full of braces str.format would trip on.
"""

BASELINE_SYSTEM = """You write sample data for a database design exercise.

A student has designed a database for the brief below. Write realistic records of
what happens in the brief's world, so that the student's tables can be filled with
data the ORIGINAL brief allows.

Rules:
- Only facts the brief describes or clearly implies. Nothing the brief does not
  allow: if the brief does not say a student can take a course twice, nobody does.
- Each record is one real-world thing or event, written as facts with plain domain
  names ("student", "course", "grade"), never table or column names. Use concrete,
  realistic values: names, codes, dates (YYYY-MM-DD), amounts.
- A fact is a VALUE about one thing ("position": "midfielder"). Never a remark about
  the data, a count or a rule ("has more than one player", "roster size"): show that a
  team has several players by writing one record per player who joins it.
- Identifiers the brief does not describe the format of are plain numbers (player id
  1001, not "P1001"); codes the brief does describe follow it (a three-letter code).
- Reuse the same people and things across records so that relationships are
  exercised: the same student in two courses, the same course with two students.
- Cover every kind of thing and every relationship the brief describes at least once.
- A record that introduces a thing gives its identifying fact (a student number, a
  course code) so later records can refer to it.
- Between [[MIN]] and [[MAX]] records. Ids b1, b2, ...
- summary: one short sentence a student would understand.

The student's design is given only so you know which words they use; the records
must follow the brief, even where the design does not."""

BASELINE_USER = """Brief:
[[BRIEF]]

The student's design (for vocabulary):
[[DESIGN]]"""


MAP_SYSTEM = """You place facts into a student's existing SQLite tables.

Each record is a set of facts about the world. Return, for each record, the rows to
INSERT so the tables hold those facts. You never write SQL; you return rows as
{table, values}. The student's database will then be tested with these rows, and
any row it rejects is shown to the student as a weakness of their design. A wrong
row from you would teach them something false, so be exact:

1. Use only the tables and columns listed, spelled exactly as listed.
2. Put every fact where the tables can hold it. A fact made of parts (an address
   as street and city) goes into the columns for its parts. A fact the tables have
   no column or table for, nor columns for its parts, goes in unstorable_facts (the
   fact's name). Never squeeze a fact into a column meant for something else, and
   never invent a table.
3. Each real-world thing (a person, a course) always gets the same key values, in
   every record. A record about a thing an earlier record already inserted still
   lists that thing's row, with the same key values and this record's facts: rows
   already stored exactly are skipped, and new facts fill in what was missing.
   Never return no rows for a record whose facts the tables can hold.
4. Within a record, list parent rows before the rows that reference them.
5. Fill every column marked required. If a fact gives the value, use it. If the
   record says the value is missing or unknown, leave the column out and add
   "Table.column" to intended_nulls. If the record simply does not mention it,
   use a plausible value consistent with the record and the other records (a year
   near the record's other dates, a realistic amount), never a stand-in such as 1,
   0 or "x", and add "Table.column" to assumed.
6. A key column with no matching fact (a surrogate id) gets a small integer,
   consistent across records.
7. Set intended_missing_refs only when the record says it refers to something that
   does not exist (for example, a course that was deleted).
8. Values: kind integer or real for numbers, null for an explicit empty value, text
   otherwise. Dates as YYYY-MM-DD text.
9. Fit each value to its column's type when the brief does not fix its format: an
   identifier "P1001" going into an INTEGER column becomes 1001, the same number for the
   same thing everywhere. Never change a value whose format the brief states.
10. A "fact" that is a remark about the data rather than a value ("has more than one
   player", "roster size") is not stored and not listed in unstorable_facts.
11. Return exactly one entry per record, in the order given, with its record_id."""

MAP_USER = """Brief:
[[BRIEF]]

Tables:
[[TABLES]]

Records, in order:
[[RECORDS]]"""

REMAP_USER = """Brief:
[[BRIEF]]

Tables:
[[TABLES]]

Records, in order:
[[RECORDS]]

Your previous rows:
[[PREVIOUS]]

These records failed for reasons that come from the rows, not from the student's
design (a misspelled table or column, a missing required value, a parent inserted
after its child, a thing inserted twice, a value of the wrong type for its column:
"datatype mismatch" means fit the value to the column, e.g. "P1001" -> 1001), or
you listed a fact as having nowhere to keep. That claim is shown to the student as
a gap in their design, so check it against the tables: place the fact wherever a
column, or the columns for its parts, holds it, and keep it listed only if none
does. Return a corrected mapping for ALL records, keeping every row that was not
part of these failures unchanged:
[[ERRORS]]"""


SCENARIO_SYSTEM = """You write a realistic requirement change for a student's database design,
and the new data that arrives with it.

The student designed an ER diagram for the brief and implemented it as tables. Your
change will be run against their real tables, so it should test an assumption THEIR
design makes. Read their design and choose a place where a realistic change would
break it, for example:
- something that now happens more than once (a key no longer identifies one row),
- a "one" that becomes "many",
- a link that was required becoming optional,
- a new fact the design has nowhere to keep,
- a new kind of thing, or a new relationship (including between two things of the
  same kind, or among three things at once).

Rules:
- The change must be something the people in the brief's world would really ask for.
- Never name the fix. Never mention tables, keys, columns, cardinality or ER terms in
  title, change or narrative: write as the client would speak.
- records: [[MIN]] to [[MAX]] records of NEW facts the change brings, written like the
  existing records (plain domain names, concrete values). A fact is a value about one
  thing, never a remark about the data or a count ("has more than one player"). Reuse the people and things
  already in the existing records where it makes sense, with the same identifying
  facts, so the new data meets the old. At least one record must be one the change
  allows that the old brief did not.
- probes: where you expect THIS design to break, using only the ids listed in the
  design. One probe per distinct break. Only claim what the design actually shows; a
  claim the design does not support is discarded.
- Choose a kind of break the previous changes did not already cover. Never ask again
  for something a previous change in this run already asked for, in any wording.
[[GUIDANCE]]"""

SCENARIO_USER = """Brief:
[[BRIEF]]

The student's design, with ids:
[[DESIGN]]

Records already in their tables:
[[RECORDS]]

Previous changes in this run:
[[HISTORY]]
[[RETRY]]"""

SCENARIO_REPEAT = """
Your previous attempt asked again for what an earlier change in this run already
covered ([[WHAT]]). Choose a different need."""

SCENARIO_RETRY = """
Your previous attempt did not break this design: [[WHY]]
Choose a different change that does."""


MIGRATION_SYSTEM = """The student's database has been in use for a year, and people worked around what
it could not store. You write the bad rows that are now sitting in their tables.

Read their design and tables. Choose a need the design does not meet (for example:
something that happens more than once, a value that changes over time, a fact with
no column), and write the rows people entered to get around it. Kinds:
- workaround_key: a key value bent to fit (course "CS101-R" for a retake, student "1001b").
- overwritten_history: an old value replaced by a new one; the lost value goes in truth.
- stuffed_field: a fact typed into another column ("B (2025S2)" in grade).
- duplicate_entity: the same person or thing entered twice under a new key, with
  different capitalisation or spacing. Nothing else refers to the duplicate. No truth.
- invalid_value: a value the brief does not allow (grade "Z", a negative amount).
- orphan: a row pointing at something that no longer exists (imported before links were
  enforced).

Rules:
- [[MIN]] to [[MAX]] injections, at least two different kinds.
- rows: the rows people actually entered, parents first, in existing tables and columns
  exactly, each a full row the current schema accepts (fill every required column). A
  workaround often takes more than one row: a fake course "CS101-R", then the enrolment in
  it. Plausible values next to the existing data.
- markers: values that appear ONLY in this bad row's corrupt form, never in correct data.
  For a duplicate, the duplicate's own key or spelling.
- truth: the real-world record the row stood for, written like the existing records
  (plain domain names), so it can be stored properly once the design allows it.
- title, change and narrative: as the organisation would say it. Never name the fix and
  never use ER or database terms.
- Choose a need the previous changes did not already cover. Never ask again for
  something a previous change in this run already asked for, in any wording.
[[GUIDANCE]]"""

MIGRATION_USER = """Brief:
[[BRIEF]]

The student's design, with ids:
[[DESIGN]]

Their tables:
[[TABLES]]

Records already in their tables:
[[RECORDS]]

Previous changes in this run:
[[HISTORY]]
[[RETRY]]"""

MIGRATION_RETRY = """
Your previous rows could not be used: [[WHY]]
Write rows the current tables accept, with markers that appear nowhere in the correct data."""


READBACK_SYSTEM = """You write read-only lookups for a student's SQLite tables.

For each record, write ONE SELECT that finds that record's facts in these tables and
returns a single row containing every listed value (join tables as needed, and filter
on the record's identifying values). Only SELECT. Use the tables and columns exactly
as listed. The lookup is checked against a database known to hold the record, so it
must find it there."""

READBACK_USER = """Tables:
[[TABLES]]

Records (the values each lookup must return):
[[RECORDS]]"""


# ---- the live site: every record appears on a page of a small site the
# student's tables power (site.py).

SITE_RECORD_RULES = """

Each record is also shown on a small website that runs on the student's tables:
- headline: a news headline for the event, at most 12 words, past tense, using only
  values that are in its facts (never a year, number or name the facts do not hold).
- about: the site pages the record appears on, each {page, key}: page is one of the
  page types listed, key is the value of that page's naming fact in this record.
  A record about a player joining a team appears on both the player's page and the
  team's page.
- complaint: one sentence a visitor to the site would say if this record went
  missing ("Kane's page still shows him at Spurs."). Never how to fix it, never
  database words."""

PAGES_USER = """

Site page types (each named by one fact):
[[PAGES]]"""

SITE_SYSTEM = """You design a small public website for the organisation in a database brief.

The site is a window onto the organisation's data: one page per main thing the
brief is about (a league site has a page per player and per club). Students will
watch it update as events happen.

Rules:
- 2 to 4 page types, the main things the brief describes, each named by the fact
  that identifies one ("player", "team"). Plain domain words, never table names.
- name: a believable site name, 2 to 4 words, not a real brand.
- slug: one short lowercase word for its web address.
- accent: a hex colour that suits the organisation and reads well on white.
- tagline: at most 8 words."""

SITE_USER = """Brief:
[[BRIEF]]"""
