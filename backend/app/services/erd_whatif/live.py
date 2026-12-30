"""The student's live database: SQL Labs for What-If.

The student works in one database that keeps its state, as in SQL Labs: they
run CREATE, ALTER, INSERT, UPDATE, DELETE and SELECT, and every change stays.
Events (requirement changes, corrupt data) arrive as cards that write their
rows straight into it.

It is kept as a LOG, not a file: the statements the student ran that changed
something, and the rows Akela delivered, in order. Every request rebuilds an
in-memory SQLite database from the log (milliseconds), runs, and appends what
changed. The same rules as every other What-If sandbox apply (a time budget,
no ATTACH or PRAGMA, foreign keys on), no database file is held per student,
and a rebuild is the same database every time.

  log entry  {"t": "sql", "sql": ...}              a statement the student ran
             {"t": "rows", "id", "rows", "fk"}     rows Akela delivered (fk False:
                                                   a legacy import, for orphans)
  checkpoint the log length when the current card arrived; Reset goes back there
  history    what the student ran, newest last, for the History tab: every run,
             queries and failures too, and kept through a Reset (capped)

A card's records are checked against the database as it is. Akela places each
into the current tables (the mapper, cached per schema, verified by inserting):
a record whose rows are already there exactly is held; the others are inserted
and the database answers. Only when the mapper gives a record no rows at all
does "every value is in some row" (replay.already_held) count as held: values
merely present apart (a player, a club, and no link between them) are not the
fact, so that test is never the first one.
"""

import re
from dataclasses import asdict
from datetime import datetime, timezone
from typing import Optional

from app.services.erd_whatif import dirty
from app.services.erd_whatif.classify import classify, finalize, needs_remap
from app.services.erd_whatif.implement import _remember
from app.services.erd_whatif.mapper import fit_to_schema, map_records, remap_errors, schema_key, scrub
from app.services.erd_whatif.replay import already_held
from app.services.erd_whatif.sandbox import Sandbox, SandboxError, results_as_dicts, split_statements

MAX_LOG_ENTRIES = 3_000
MAX_LOG_CHARS = 600_000
MAX_RESULT_ROWS = 200
MAX_HISTORY = 50
MAX_HISTORY_SQL = 4_000
_READ_ONLY = re.compile(r"^\s*(select|with|values|explain)\b", re.I)


def empty() -> dict:
    return {"log": [], "checkpoint": 0, "xml": None}


def _size(live: dict) -> int:
    return sum(len(e.get("sql") or "") + len(str(e.get("rows") or "")) for e in live.get("log") or [])


def _append(live: dict, entry: dict) -> dict:
    log = list(live.get("log") or []) + [entry]
    out = {**live, "log": log}
    if len(log) > MAX_LOG_ENTRIES or _size(out) > MAX_LOG_CHARS:
        raise SandboxError("This database has grown too large to keep. Reset it to the card's start.")
    return out


def build(live: Optional[dict]) -> Sandbox:
    """The database the log describes. The caller closes it."""
    sb = Sandbox()
    for entry in (live or {}).get("log") or []:
        if entry.get("t") == "sql":
            sb.run_script(entry["sql"])
        elif entry.get("t") == "rows":
            sb.insert_record(entry.get("id") or "x", entry.get("rows") or [], foreign_keys=entry.get("fk", True))
    return sb


def ddl(sb: Sandbox) -> str:
    return dirty.final_ddl(sb)


def state(sb: Sandbox) -> dict:
    return sb.introspect()


def _remember_run(live: dict, sql: str, results: list, last: Optional[dict]) -> dict:
    failed = [r for r in results if not r["ok"]]
    entry = {
        "sql": sql[:MAX_HISTORY_SQL],
        "ok": not failed,
        "error": failed[0]["error"] if failed else None,
        "statements": len(results),
        "rows": last["row_count"] if last else None,
        "at": datetime.now(timezone.utc).isoformat(),
    }
    return {**live, "history": (list(live.get("history") or []) + [entry])[-MAX_HISTORY:]}


def history(live: Optional[dict]) -> list:
    return list((live or {}).get("history") or [])


def run(live: dict, sql: str) -> tuple:
    """Run the student's SQL on their live database. Returns (live, result).

    Every statement runs in order, as in SQL Labs; one that fails reports its
    error and leaves the database as it was. A statement that changes something
    is added to the log; a query only answers. The result is the last query's
    rows (capped), the statement results, and the tables as they now are.
    """
    statements = split_statements(sql or "")
    results, last = [], None
    with build(live) as sb:
        for i, stmt in enumerate(statements):
            if _READ_ONLY.match(stmt):
                try:
                    columns, rows = sb.query(stmt)
                    last = {"columns": columns, "rows": [list(r) for r in rows[:MAX_RESULT_ROWS]],
                            "row_count": len(rows), "statement": i}
                    results.append({"index": i, "sql": stmt, "ok": True, "error": None, "ran_as": None,
                                    "skipped": False, "rows": len(rows)})
                except Exception as exc:          # sqlite3.Error, or the read-only authorizer
                    results.append({"index": i, "sql": stmt, "ok": False, "error": str(exc), "ran_as": None,
                                    "skipped": False})
                continue
            res = sb._run_statement(i, stmt)
            results.append({**results_as_dicts([res])[0], "changes": sb.conn.total_changes})
            if res.ok:
                live = _append(live, {"t": "sql", "sql": res.ran_as or stmt})
        if statements:
            live = _remember_run(live, sql, results, last)
        return live, {"statements": results, "result": last, "state": state(sb), "history": history(live)}


def checkpoint(live: dict) -> dict:
    return {**live, "checkpoint": len(live.get("log") or [])}


def reset(live: dict) -> dict:
    """Back to how the database was when the current card arrived."""
    return {**live, "log": list((live.get("log") or [])[: live.get("checkpoint") or 0])}


def _values_in(sb: Sandbox) -> list:
    """Every stored row, as replay.already_held reads them."""
    snap = dirty.snapshot(sb)
    return [(t, {"table": t, "values": {k: v for k, v in r.items() if k != dirty.ROWID}})
            for t, rows in snap.items() for r in rows.values()]


def _try(sb: Sandbox, records: list, mapping: dict) -> list:
    """Each record: held already, or placed now. Returns (outcome, stored rows) per record."""
    out = []
    for record in records:
        rid = record["id"]
        entry = mapping.get(rid) or {}
        rows = entry.get("rows") or []
        fresh = [r for r in rows if sb.find_row(r["table"], r["values"]) is None]
        if (rows and not fresh) or (not rows and not entry.get("unstorable_facts")
                                    and already_held(record, _values_in(sb))):
            result = {"record_id": rid, "stored": True, "error": None, "failed_row": None}
        else:
            result = asdict(sb.insert_record(rid, fresh))
        outcome = classify(result, entry)
        outcome["rows"] = rows
        out.append((outcome, fresh if result.get("stored") else []))
    return out


async def place(*, brief: str, live: dict, records: list, cache: Optional[dict], purpose: str,
                llm_map=None) -> dict:
    """Try ``records`` on the live database and keep what it stores.

    Records are mapped into the current tables (cached per schema and
    purpose); rows already there are left alone, the rest inserted and classified; a failure the mapping
    caused gets one re-map, then shows as "couldn't place". Stored rows join the
    log. Returns {live, outcomes, cache, state}.
    """
    with build(live) as sb:
        st = state(sb)
    key = schema_key(st)
    mapping = ((cache or {}).get(key) or {}).get(purpose)
    if mapping is None:
        mapping = await map_records(brief=brief, state=st, records=records, llm=llm_map) if records else {}
    mapping = scrub(fit_to_schema(mapping, st), records)
    with build(live) as sb:
        tried = _try(sb, records, mapping)
    if needs_remap([o for o, _ in tried]):
        errors = remap_errors([o for o, _ in tried], mapping)
        mapping = await map_records(brief=brief, state=st, records=records, llm=llm_map, previous=mapping,
                                    errors=errors)
        mapping = scrub(fit_to_schema(mapping, st), records)
        with build(live) as sb:
            tried = _try(sb, records, mapping)
    for outcome, stored in tried:
        if stored:
            live = _append(live, {"t": "rows", "id": outcome["record_id"], "rows": stored, "fk": True})
    with build(live) as sb:
        st = state(sb)
    return {"live": live, "outcomes": finalize([o for o, _ in tried]), "state": st,
            "cache": _remember(cache, key, purpose, mapping)}


def deliver(live: dict, injections: list) -> tuple:
    """Write an audit card's bad rows into the live database. A bad row the
    database, as the student has it now, will not take is dropped (it could not
    have got in). Returns (live, kept)."""
    kept = []
    for inj in injections:
        rows = [r for r in inj.get("rows") or [] if r.get("table") and r.get("values")]
        if not rows:
            continue
        fk = inj.get("kind") != "orphan"
        with build(live) as sb:
            res = sb.insert_record(inj.get("id") or "inj", rows, foreign_keys=fk)
        if res.stored:
            live = _append(live, {"t": "rows", "id": inj.get("id") or "inj", "rows": rows, "fk": fk})
            kept.append(inj)
    return live, kept


def corruption(live: dict, injections: list) -> dict:
    """What is left of an audit card's bad rows: markers still in the data, and
    foreign keys that point nowhere."""
    with build(live) as sb:
        left = dirty.corruption_left(sb, injections)
        fk = sb.foreign_key_violations()
    return {"left": [{"id": x["id"], "kind": x["kind"], "where": x["where"]} for x in left], "fk": fk}
