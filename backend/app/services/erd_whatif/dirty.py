"""Dirty-data steps: a database that has been in use, with bad rows already in it. Pure.

The story: the design went live, and people worked around what it could not
store. A retake went in as course "CS101-R"; a term was typed into the grade
("B (2025S2)"); the same student was entered twice. Those rows are in the
student's own tables, because their own schema accepted them. The student has to
find them, clean them without losing the real facts they carry, change the
design, and load those facts properly.

INJECTIONS
Each injection is {kind, rows, markers, truth}:
  kind     workaround_key | overwritten_history | stuffed_field | duplicate_entity |
           invalid_value | orphan
  rows     the row(s) exactly as they sit in the current schema; a workaround often
           takes several (a fake course "CS101-R", then the enrolment in it)
  markers  values only the corrupt form contains ("CS101-R", "B (2025S2)"): while any
           of them is still somewhere in the database, the row has not been cleaned
  truth    the real-world record the row stood for (domain facts), or none

An injection is kept only if the current schema really accepts it (it is
inserted, under the normal constraints; an orphan, which stands for a legacy
import made before foreign keys existed, with them off) and its markers appear
nowhere in the clean data. So every bad row the student sees is one their design
allowed, and "cleaned" can be decided by looking for the markers.

ROW IDENTITY
Rows are told apart by SQLite's rowid (exposed as __rowid__). A table declared
WITHOUT ROWID has none; its rows are keyed by their full contents instead.
"""

import json
import random
import sqlite3
from typing import Optional

from app.services.erd_whatif.sandbox import RecordResult, Sandbox, quote_ident, render_insert

INJECTION_KINDS = ("workaround_key", "overwritten_history", "stuffed_field", "duplicate_entity",
                   "invalid_value", "orphan")
ROWID = "__rowid__"
LIVE_ROW_LIMIT = 200


def _has_rowid(sb: Sandbox, table: str) -> bool:
    try:
        sb.conn.execute(f"SELECT rowid FROM {quote_ident(table)} LIMIT 0")
        return True
    except sqlite3.Error:
        return False


def _tables(sb: Sandbox) -> list:
    return [r[0] for r in sb.conn.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]


def _row_key(row: dict) -> str:
    if ROWID in row:
        return str(row[ROWID])
    return json.dumps({k: row[k] for k in sorted(row)}, default=str, sort_keys=True)


def table_rows(sb: Sandbox, table: str, limit: Optional[int] = None) -> list:
    rid = _has_rowid(sb, table)
    sql = (f"SELECT rowid AS {ROWID}, * FROM {quote_ident(table)} ORDER BY rowid" if rid
           else f"SELECT * FROM {quote_ident(table)}")
    if limit:
        sql += f" LIMIT {int(limit)}"
    cur = sb.conn.execute(sql)
    cols = [d[0] for d in cur.description]
    return [dict(zip(cols, r)) for r in cur.fetchall()]


def snapshot(sb: Sandbox) -> dict:
    """{table: {row_key: row}} for every table."""
    return {t: {_row_key(r): r for r in table_rows(sb, t)} for t in _tables(sb)}


def live_view(sb: Sandbox, limit: int = LIVE_ROW_LIMIT) -> dict:
    """The tables as the student browses them: columns and rows, injected rows unmarked."""
    out = []
    for t in _tables(sb):
        rows = table_rows(sb, t, limit)
        cols = [c[1] for c in sb.conn.execute("SELECT * FROM pragma_table_info(?)", (t,)).fetchall()]
        out.append({"name": t, "columns": cols, "rows": rows,
                    "row_count": sb.conn.execute(f"SELECT COUNT(*) FROM {quote_ident(t)}").fetchone()[0]})
    return {"tables": out}


def _shares(a: dict, b: dict) -> int:
    va = {str(v).lower() for k, v in a.items() if k != ROWID and v not in (None, "")}
    vb = {str(v).lower() for k, v in b.items() if k != ROWID and v not in (None, "")}
    return len(va & vb)


def row_diff(before: dict, after: dict) -> dict:
    """What a script did to the rows, for the animation.

    Per table: deleted / updated ({key, changed: {col: [old, new]}}) / added /
    kept counts; dropped and created tables; and ``moved``: rows that left one
    table (deleted, or with their table dropped) and reappear in another sharing
    at least two values, the shape of INSERT INTO new SELECT ... FROM old.
    """
    tables, gone, arrived = {}, [], []
    for t in sorted(set(before) | set(after)):
        b, a = before.get(t), after.get(t)
        if a is None:
            tables[t] = {"status": "dropped", "deleted": list(b), "updated": [], "added": [], "kept": 0}
            gone.extend((t, k, r) for k, r in b.items())
            continue
        if b is None:
            tables[t] = {"status": "created", "deleted": [], "updated": [], "added": list(a), "kept": 0}
            arrived.extend((t, k, r) for k, r in a.items())
            continue
        deleted = [k for k in b if k not in a]
        added = [k for k in a if k not in b]
        updated = []
        for k in b:
            if k in a:
                changed = {c: [b[k].get(c), a[k].get(c)] for c in set(b[k]) | set(a[k])
                           if c != ROWID and b[k].get(c) != a[k].get(c)}
                if changed:
                    updated.append({"key": k, "changed": changed})
        kept = len([k for k in b if k in a]) - len(updated)
        tables[t] = {"status": "kept", "deleted": deleted, "updated": updated, "added": added, "kept": kept}
        gone.extend((t, k, b[k]) for k in deleted)
        arrived.extend((t, k, a[k]) for k in added)
    moved = []
    for t2, k2, r2 in arrived:
        src = max(((t1, k1, _shares(r1, r2)) for t1, k1, r1 in gone if t1 != t2), key=lambda x: x[2], default=None)
        if src and src[2] >= 2:
            moved.append({"from": {"table": src[0], "key": src[1]}, "to": {"table": t2, "key": k2}})
    return {"tables": tables, "moved": moved}


def marker_hits(sb: Sandbox, markers: list) -> list:
    """Where each marker value still appears: [{marker, table, column}].
    Exact match on the value as text, in any column of any table, so a marker
    is found even after a table is renamed or a column moved."""
    hits = []
    wanted = [str(m) for m in markers if str(m).strip()]
    if not wanted:
        return hits
    for t in _tables(sb):
        for c in [c[1] for c in sb.conn.execute("SELECT * FROM pragma_table_info(?)", (t,)).fetchall()]:
            for m in wanted:
                if sb.conn.execute(f"SELECT 1 FROM {quote_ident(t)} WHERE CAST({quote_ident(c)} AS TEXT) = ? LIMIT 1",
                                   (m,)).fetchone():
                    hits.append({"marker": m, "table": t, "column": c})
    return hits


def final_ddl(sb: Sandbox) -> str:
    """The schema a migration produced, as a script that rebuilds it: every
    table, then every index, in creation order. Later replays rebuild from this."""
    rows = sb.conn.execute(
        "SELECT type, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' "
        "AND type IN ('table', 'index', 'trigger', 'view') ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END, rowid"
    ).fetchall()
    return ";\n\n".join(sql.strip().rstrip(";") for _, sql in rows) + (";\n" if rows else "")


def _norm(v) -> str:
    s = str(v).strip().lower()
    try:
        f = float(s)
        return str(int(f)) if f.is_integer() else str(f)
    except ValueError:
        return s


def readback_finds(sb: Sandbox, sql: str, expected: list) -> bool:
    """Does the read-only ``sql`` return a row holding every expected value?"""
    want = {_norm(v) for v in expected if str(v).strip()}
    if not want:
        return False
    try:
        _cols, rows = sb.query(sql)
    except sqlite3.Error:
        return False
    return any(want <= {_norm(v) for v in row if v is not None} for row in rows)


# ---- building the live database

def insert_record_rows(sb: Sandbox, record_id: str, rows: list):
    """A record's rows, skipping any already there exactly: the mapper restates a
    record's parents (Alice in every enrolment), and the same fact twice is not a
    clash (replay.py makes the same call)."""
    fresh = [r for r in rows if sb.find_row(r["table"], r["values"]) is None]
    return sb.insert_record(record_id, fresh) if fresh else None


def interleave(records: list, injections: list, seed: int) -> list:
    """Records in order with the injections scattered among them, not at the end
    (a bad row must not be findable by position).

    Each injection's position depends only on the step and its own id, never on
    the other injections: dropping one at verification must not move the rest,
    or a row that went in after its parent once could land before it the next
    time, and row keys would differ between the builds the student compares.
    Positions fall in the second half of the records, after most parents exist.
    """
    n = len(records)
    slots = {}
    for inj in injections:
        pos = random.Random(f"{seed}:{inj.get('id')}").randint(n // 2, n)
        slots.setdefault(pos, []).append(inj)
    order = []
    for i in range(n + 1):
        for inj in sorted(slots.get(i, []), key=lambda x: str(x.get("id"))):
            order.append(("injection", inj))
        if i < n:
            order.append(("record", records[i]))
    return order


def build_live(schema_sql: str, records: list, mapping: dict, injections: list, seed: int) -> tuple:
    """Schema, then records and injections interleaved. Returns (sandbox, placed),
    where ``placed`` is each kept injection with its row key, or a rejection
    reason. The caller closes the sandbox."""
    sb = Sandbox()
    sb.run_script(schema_sql)
    placed, deferred = [], []
    for kind, item in interleave(records, injections, seed):
        if kind == "record":
            insert_record_rows(sb, item["id"], (mapping.get(item["id"]) or {}).get("rows") or [])
            continue
        rows = [r for r in item.get("rows") or [] if r.get("table") and r.get("values")]
        if not rows:
            placed.append({**item, "rejected": "no rows"})
            continue
        res, keys = _insert_tracked(sb, item.get("id", "inj"), rows, foreign_keys=item.get("kind") != "orphan")
        if res.stored:
            placed.append({**item, "row_keys": keys})
        elif "FOREIGN KEY" in (res.error or ""):
            deferred.append((item, rows))    # its parent comes later: try again at the end
        else:
            placed.append({**item, "rejected": res.error or "not stored"})
    for item, rows in deferred:
        res, keys = _insert_tracked(sb, item.get("id", "inj"), rows, foreign_keys=True)
        placed.append({**item, "row_keys": keys} if res.stored else {**item, "rejected": res.error or "not stored"})
    return sb, placed


def _insert_tracked(sb: Sandbox, record_id: str, rows: list, *, foreign_keys: bool) -> tuple:
    """Insert an injection's rows atomically, noting each row's key as it lands."""
    if not foreign_keys:
        if sb.conn.in_transaction:
            sb.conn.execute("COMMIT")
        sb.conn.execute("PRAGMA foreign_keys = OFF")
    keys = []
    try:
        sb.conn.execute("SAVEPOINT whatif_injection")
        for row in rows:
            try:
                sql, params = render_insert(row)
                sb._run_guarded(sql, params)
            except (sqlite3.Error, ValueError) as exc:
                sb.conn.execute("ROLLBACK TO whatif_injection")
                sb.conn.execute("RELEASE whatif_injection")
                return RecordResult(record_id, stored=False, error=str(exc), failed_row=row), []
            key = (str(sb.conn.execute("SELECT last_insert_rowid()").fetchone()[0])
                   if _has_rowid(sb, row["table"]) else _row_key(row["values"]))
            keys.append({"table": row["table"], "key": key})
        sb.conn.execute("RELEASE whatif_injection")
        return RecordResult(record_id, stored=True), keys
    finally:
        if not foreign_keys:
            sb.conn.execute("PRAGMA foreign_keys = ON")


def verify_injections(schema_sql: str, records: list, mapping: dict, injections: list, seed: int) -> tuple:
    """(kept, rejected). Kept injections are accepted by the current schema and
    their markers are absent from the clean data."""
    with Sandbox() as clean:
        clean.run_script(schema_sql)
        for r in records:
            insert_record_rows(clean, r["id"], (mapping.get(r["id"]) or {}).get("rows") or [])
        kept, rejected = [], []
        candidates = []
        for inj in injections:
            if inj.get("kind") not in INJECTION_KINDS:
                rejected.append({**inj, "reason": "unknown kind"})
            elif not inj.get("markers"):
                rejected.append({**inj, "reason": "no markers"})
            elif marker_hits(clean, inj["markers"]):
                rejected.append({**inj, "reason": "marker appears in clean data"})
            else:
                candidates.append(inj)
    sb, placed = build_live(schema_sql, records, mapping, candidates, seed)
    sb.close()
    outcome = {p["id"]: p for p in placed}
    for inj in candidates:                       # the generator's order, not placement order
        p = outcome[inj["id"]]
        if "rejected" in p:
            rejected.append({**inj, "reason": p["rejected"]})
        else:
            kept.append(inj)
    return kept, rejected


# ---- the student's SQL on the live database

def run_scripts(sb: Sandbox, clean_sql: str, migrate_sql: str) -> dict:
    """Clean, then migrate, each stopping at its first error, as a migration
    tool would. Migration does not run if cleaning failed."""
    out = {"clean": sb.run_script(clean_sql or "", stop_on_error=True) if (clean_sql or "").strip() else [],
           "migrate": []}
    if all(s.ok for s in out["clean"]) and (migrate_sql or "").strip():
        out["migrate"] = sb.run_script(migrate_sql, stop_on_error=True)
    return out


def scripts_ok(scripts: dict) -> bool:
    return all(s.ok for s in scripts["clean"]) and all(s.ok for s in scripts["migrate"])


def corruption_left(sb: Sandbox, injections: list) -> list:
    """The injections still present: a marker still appears, or (an orphan) a
    foreign key still points nowhere."""
    left = []
    violations = sb.foreign_key_violations()
    for inj in injections:
        hits = marker_hits(sb, inj.get("markers") or [])
        if hits or (inj.get("kind") == "orphan" and violations):
            left.append({"id": inj.get("id"), "kind": inj.get("kind"), "where": hits})
    return left


def find_score(selected: list, injections: list) -> dict:
    """The Find lane: which injected rows the student picked out.

    ``selected``: [{table, row_key, tag?}]. Any one row of an injection finds it.
    A tag is optional; a right row with the wrong tag still counts as found, and
    the tag is reported separately.
    """
    by_key = {(rk["table"].lower(), str(rk["key"])): i for i in injections for rk in i.get("row_keys") or []}
    found, false_positive, tags_right = [], [], 0
    for s in selected or []:
        inj = by_key.get((str(s.get("table", "")).lower(), str(s.get("row_key"))))
        if inj is None:
            false_positive.append({"table": s.get("table"), "row_key": s.get("row_key")})
            continue
        if inj["id"] in found:
            continue
        found.append(inj["id"])
        tags_right += int(s.get("tag") == inj["kind"])
    missed = [i["id"] for i in injections if i["id"] not in found]
    return {"found": found, "missed": missed, "false_positive": false_positive,
            "tags_right": tags_right, "total": len(injections)}
