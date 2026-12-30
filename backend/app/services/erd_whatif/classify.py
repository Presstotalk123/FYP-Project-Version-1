"""Decide what a rejected (or accepted) record means. Pure: no LLM, no database.

THE PROBLEM
Two different things make an INSERT fail. The student's design can refuse a
fact the new requirement needs (the point of the exercise), or the mapper can
have put a fact in the wrong place (a bug of ours). Showing the second as the
first would teach the student something false about their own design, so every
failure is classified before it reaches them:

  UNIQUE / PRIMARY KEY constraint failed  -> key_collision   real
  CHECK constraint failed                 -> check           real
  NOT NULL constraint failed: T.c         -> not_null        real only if the scenario meant
                                                             to leave T.c empty (intended_nulls)
  FOREIGN KEY constraint failed           -> fk              real only if the scenario meant
                                                             to reference something absent
  no such table/column, value counts,     -> mapping_error   ours: the caller re-maps once,
  datatype mismatch, syntax, anything                        then shows the record as unmapped
  unrecognised
  stored, but facts had no column         -> unstorable      real ("nowhere to keep term")
  stored                                  -> stored

NOT NULL and FOREIGN KEY are the two a mapper causes by itself (a forgotten
column, parents inserted after children), so they need the scenario's stated
intent to count as real. The other constraint failures cannot be produced by a
mapping slip that the classifier would not also see as a missing table/column.

A datatype mismatch is the mapper's, never the design's. Measured on question 37:
the generator wrote player ids as "P1001", the student's player_id is an INTEGER
PRIMARY KEY (which SQLite only lets hold integers), and every record failed as
"your schema rejects data the brief allows". The brief does not fix what an id
looks like, so an integer key is a correct design; the value's format was a
choice the mapper made and can make again ("P1001" -> 1001).
"""

import re
from typing import Optional

from app.services.erd_whatif.sandbox import TIMEOUT_MESSAGE

REAL_OUTCOMES = {"key_collision", "check", "not_null", "fk", "unstorable"}

_UNIQUE = re.compile(r"UNIQUE constraint failed: (.+)$", re.I)
_PK_OLD = re.compile(r"PRIMARY KEY must be unique", re.I)
_NOT_NULL = re.compile(r"NOT NULL constraint failed: (.+)$", re.I)
_CHECK = re.compile(r"CHECK constraint failed(?::\s*(.+))?$", re.I)
_FK = re.compile(r"FOREIGN KEY constraint failed", re.I)


def _split_qualified(text: str) -> tuple:
    """'Enrols.student_id, Enrols.course_id' -> ('Enrols', ['student_id', 'course_id'])."""
    table, columns = None, []
    for part in (p.strip() for p in text.split(",")):
        if "." in part:
            t, c = part.rsplit(".", 1)
            table = table or t
            columns.append(c)
        elif part:
            columns.append(part)
    return table, columns


def _norm(value: str) -> str:
    return str(value or "").strip().lower()


def classify(result: dict, mapping: Optional[dict] = None) -> dict:
    """One record's outcome.

    ``result`` is a sandbox RecordResult as a dict. ``mapping`` is the mapper's
    entry for the same record: ``unstorable_facts``, ``intended_nulls``
    ("Table.column" strings) and ``intended_missing_refs`` (bool).
    """
    mapping = mapping or {}
    unstorable = list(mapping.get("unstorable_facts") or [])
    failed_row = result.get("failed_row") or {}
    out = {
        "record_id": result.get("record_id"),
        "outcome": "stored",
        "real": False,
        "table": failed_row.get("table"),
        "columns": [],
        "error_text": result.get("error"),
        "unstorable_facts": unstorable,
    }

    if result.get("stored"):
        if unstorable:
            out.update(outcome="unstorable", real=True)
        return out

    error = str(result.get("error") or "")
    if not error:
        # Nothing was inserted at all. If the facts had nowhere to go that is
        # the finding; otherwise the mapper produced no rows, which is ours.
        out.update(outcome="unstorable" if unstorable else "mapping_error", real=bool(unstorable))
        return out
    if error == TIMEOUT_MESSAGE:
        out.update(outcome="timeout")
        return out

    m = _UNIQUE.search(error)
    if m or _PK_OLD.search(error):
        table, columns = _split_qualified(m.group(1)) if m else (None, [])
        out.update(outcome="key_collision", real=True,
                   table=table or out["table"], columns=columns)
        return out

    m = _NOT_NULL.search(error)
    if m:
        table, columns = _split_qualified(m.group(1))
        table = table or out["table"]
        intended = {_norm(x) for x in mapping.get("intended_nulls") or []}
        real = any(_norm(f"{table}.{c}") in intended or _norm(c) in intended for c in columns)
        out.update(outcome="not_null" if real else "mapping_error", real=real,
                   table=table, columns=columns)
        return out

    if _FK.search(error):
        real = bool(mapping.get("intended_missing_refs"))
        out.update(outcome="fk" if real else "mapping_error", real=real)
        return out

    m = _CHECK.search(error)
    if m:
        out.update(outcome="check", real=True, columns=[m.group(1)] if m.group(1) else [])
        return out

    # A datatype mismatch falls through to mapping_error: see the docstring.
    out.update(outcome="mapping_error")
    return out


def needs_remap(outcomes: list) -> bool:
    """A failure the mapping caused, or a claim that a fact has nowhere to go.
    That claim is the mapper's own word and is shown to the student as their
    design's gap, so it is checked once more before it counts."""
    return any(o.get("outcome") in ("mapping_error", "unstorable") for o in outcomes)


def finalize(outcomes: list) -> list:
    """After the one re-map, a remaining mapping error is shown neutrally as
    "couldn't map" and kept out of every score."""
    return [{**o, "outcome": "unmapped"} if o.get("outcome") == "mapping_error" else o
            for o in outcomes]
