"""Replay records against a student's schema. Pure (no LLM, no app database).

A replay is: build the schema in a fresh sandbox, insert every record's rows in
order (baseline first, then each step's), and classify what happened to each.
The result is ordered for the UI's animation: one outcome per record, with the
rows it tried, and for a key collision the existing row it collided with and
the record that put it there.

TWO GUARDS AGAINST A FALSE FAILURE
The mapper is told to insert each real-world thing once, but if it inserts
Alice again in a later record, the duplicate key would look exactly like a
design flaw. A row identical in every value to one already inserted is the same
fact stated twice, so it is skipped rather than inserted. A row that shares a
key but differs in some value is not skipped: that is a real collision.

The other way round, a record about something earlier records already
inserted ("Real Madrid was founded in 1902", after a player record put Real
Madrid in) can come back with no rows at all. When every one of its values is
already in a stored row, its facts are held, so it is stored, not "couldn't
place". Measured on question 37: three such records were shown as Akela's
failures although the tables held every fact.
"""

from dataclasses import asdict

from app.services.erd_whatif.classify import REAL_OUTCOMES, classify
from app.services.erd_whatif.sandbox import Sandbox, results_as_dicts, schema_ok


def _same(a, b) -> bool:
    return a == b or str(a) == str(b)


def _identical(row: dict, other: dict) -> bool:
    if row["table"].lower() != other["table"].lower() or set(row["values"]) != set(other["values"]):
        return False
    return all(_same(row["values"][k], other["values"][k]) for k in row["values"])


def _who_inserted(inserted: list, table: str, match: dict):
    for record_id, row in inserted:
        if row["table"].lower() == (table or "").lower() and all(
                k in row["values"] and _same(row["values"][k], v) for k, v in match.items()):
            return record_id
    return None


def _norm_value(v) -> str:
    return str(v).strip().lower()


def already_held(record: dict, inserted: list) -> bool:
    """Every non-empty value of the record appears in some stored row."""
    values = [f["value"] for f in record.get("facts") or [] if str(f.get("value") or "").strip()]
    if not values:
        return False
    held = {_norm_value(v) for _, row in inserted for v in row["values"].values() if v is not None}
    return all(_norm_value(v) in held for v in values)


def replay(schema_sql: str, batches: list, *, sample_rows: int = 50) -> dict:
    """``batches``: [{"records": [{id, summary, facts}], "mapping": {record_id: entry}}].

    Returns {schema_ok, statements, outcomes, state}. When the schema itself
    does not build, no record is attempted.
    """
    with Sandbox() as sb:
        statements = sb.run_script(schema_sql or "")
        if not schema_ok(statements):
            return {"schema_ok": False, "statements": results_as_dicts(statements),
                    "outcomes": [], "state": sb.introspect(sample_rows)}

        inserted, outcomes = [], []
        for batch in batches:
            mapping = batch.get("mapping") or {}
            for record in batch.get("records") or []:
                rid = record["id"]
                entry = mapping.get(rid) or {}
                rows = entry.get("rows") or []
                fresh = [r for r in rows if not any(_identical(r, prev) for _, prev in inserted)]
                if (rows and not fresh) or (not rows and not entry.get("unstorable_facts")
                                            and already_held(record, inserted)):
                    # Every row is already there: the record's facts are stored.
                    result = {"record_id": rid, "stored": True, "error": None, "failed_row": None}
                else:
                    result = asdict(sb.insert_record(rid, fresh))
                outcome = classify(result, entry)
                outcome["rows"] = rows
                outcome["failed_row"] = result.get("failed_row")
                if result.get("stored"):
                    inserted.extend((rid, r) for r in fresh)
                if outcome["outcome"] == "key_collision" and result.get("failed_row"):
                    values = result["failed_row"].get("values") or {}
                    match = {c: values[c] for c in outcome.get("columns") or [] if c in values}
                    if match:
                        outcome["conflicts_with"] = {
                            "record_id": _who_inserted(inserted, outcome.get("table"), match),
                            "row": sb.find_row(outcome["table"], match),
                            "match": match,
                        }
                outcomes.append(outcome)

        return {"schema_ok": True, "statements": results_as_dicts(statements),
                "outcomes": outcomes, "state": sb.introspect(sample_rows)}


def counts(outcomes: list) -> dict:
    """{stored, real, unmapped, total}; 'real' are the design's own failures."""
    total = len(outcomes)
    real = sum(1 for o in outcomes if o.get("outcome") in REAL_OUTCOMES)
    unmapped = sum(1 for o in outcomes if o.get("outcome") in ("unmapped", "mapping_error", "timeout"))
    return {"stored": total - real - unmapped, "real": real, "unmapped": unmapped, "total": total}
