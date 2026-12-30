"""Records (domain facts) -> rows for the student's tables. One LLM call, verified by execution.

Records are stored as facts, independent of any schema ("Alice, CS101, 2025S2,
B"), because the schema changes as the student revises it and the facts do not.
For each schema version the mapper decides where each fact goes. Its output is
rows, never SQL (sandbox.render_insert builds the INSERTs), and it is checked by
running it: classify.py separates the failures that are the design's from the
ones that are the mapping's, and the latter get one re-map with the errors
attached (the chatbot counterexample endpoint's verify-by-execution pattern).

A mapping is cached under the schema's digest (schema_key), not its text, so
reformatting a script does not cost another call.
"""

import hashlib
import json
import re
from typing import Optional

from app.services.erd_whatif import prompts
from app.services.erd_whatif import ai
from app.services.erd_whatif.schemas import Mapping


def _required(table: dict, col: dict) -> bool:
    """A value must be supplied: NOT NULL, no default, and not the rowid alias
    (a lone INTEGER PRIMARY KEY, which SQLite fills in itself)."""
    rowid_alias = (col.get("pk") and len(table.get("primary_key") or []) == 1
                   and (col.get("type") or "").strip().upper() == "INTEGER")
    return bool(col.get("notnull")) and col.get("default_value") is None and not rowid_alias


def schema_digest(state: dict) -> list:
    """What the mapper needs to know about the tables, and nothing else."""
    out = []
    for t in (state or {}).get("tables") or []:
        out.append({
            "table": t["name"],
            "columns": [{"name": c["name"], "type": c.get("type") or "",
                         **({"required": True} if _required(t, c) else {})} for c in t.get("columns") or []],
            "primary_key": t.get("primary_key") or [],
            "foreign_keys": [{"columns": fk["columns"], "references": f"{fk['ref_table']}({', '.join(fk['ref_columns'])})"}
                             for fk in t.get("foreign_keys") or []],
            **({"unique": t["unique"]} if t.get("unique") else {}),
        })
    return out


def schema_key(state: dict) -> str:
    return hashlib.sha256(json.dumps(schema_digest(state), sort_keys=True).encode()).hexdigest()[:24]


def _typed(v: dict):
    kind, raw = v.get("kind"), v.get("value")
    if kind == "null":
        return None
    if kind == "integer":
        try:
            return int(str(raw).strip())
        except (TypeError, ValueError):
            return raw
    if kind == "real":
        try:
            return float(str(raw).strip())
        except (TypeError, ValueError):
            return raw
    return "" if raw is None else str(raw)


def to_entries(mapping: dict) -> dict:
    """LLM output -> {record_id: {rows, unstorable_facts, intended_nulls, intended_missing_refs, assumed}}."""
    out = {}
    for rec in (mapping or {}).get("records") or []:
        rid = str(rec.get("record_id") or "")
        if not rid or rid in out:
            continue
        rows = []
        for row in rec.get("rows") or []:
            values = {}
            for v in row.get("values") or []:
                if v.get("column"):
                    values[v["column"]] = _typed(v)
            if row.get("table") and values:
                rows.append({"table": row["table"], "values": values})
        out[rid] = {
            "rows": rows,
            "unstorable_facts": [str(x) for x in rec.get("unstorable_facts") or []],
            "intended_nulls": [str(x) for x in rec.get("intended_nulls") or []],
            "intended_missing_refs": bool(rec.get("intended_missing_refs")),
            "assumed": [str(x) for x in rec.get("assumed") or []],
        }
    return out


def _records_for_prompt(records: list) -> list:
    return [{"record_id": r["id"], "summary": r.get("summary", ""),
             "facts": {f["name"]: f["value"] for f in r.get("facts") or []}} for r in records]


async def map_records(*, brief: str, state: dict, records: list, llm=None,
                      previous: Optional[dict] = None, errors: Optional[list] = None) -> dict:
    """Map ``records`` into the tables in ``state``. With ``previous`` and
    ``errors``, a corrected re-map. Returns to_entries' shape."""
    llm = llm or ai.default_llm("whatif_map")
    tables = json.dumps(schema_digest(state), ensure_ascii=False, indent=1)
    recs = json.dumps(_records_for_prompt(records), ensure_ascii=False, indent=1)
    if previous is not None and errors:
        user = (prompts.REMAP_USER.replace("[[BRIEF]]", brief or "").replace("[[TABLES]]", tables)
                .replace("[[RECORDS]]", recs)
                .replace("[[PREVIOUS]]", json.dumps(previous, ensure_ascii=False, default=str))
                .replace("[[ERRORS]]", json.dumps(errors, ensure_ascii=False, default=str)))
    else:
        user = prompts.MAP_USER.replace("[[BRIEF]]", brief or "").replace("[[TABLES]]", tables) \
            .replace("[[RECORDS]]", recs)
    result = await ai.structured(llm, Mapping, prompts.MAP_SYSTEM, user)
    return to_entries(result.model_dump() if hasattr(result, "model_dump") else result)


_DIGITS = re.compile(r"\d+")


def _integer_columns(state: dict) -> dict:
    """{table (lower): {column (lower)}} for columns with INTEGER affinity."""
    out = {}
    for t in (state or {}).get("tables") or []:
        out[t["name"].lower()] = {c["name"].lower() for c in t.get("columns") or []
                                  if "INT" in (c.get("type") or "").upper()}
    return out


def fit_to_schema(entries: dict, state: dict) -> dict:
    """Fit identifier values to INTEGER columns, deterministically: "P1001" -> 1001.

    The mapper is told to do this, and this makes sure. An id whose format the
    brief does not fix is a value Akela chose, so a text id in an integer key is
    Akela's mistake, not the student's (classify.py). The same text always gives
    the same number, so a foreign key still meets the row it refers to. A value
    with no digits, or with more than one run of them ("2025S2"), is left alone:
    that is not an identifier, and the database's own answer stands.
    """
    ints = _integer_columns(state)
    out = {}
    for rid, entry in (entries or {}).items():
        rows = []
        for row in entry.get("rows") or []:
            cols = ints.get(str(row.get("table", "")).lower(), set())
            values = {}
            for k, v in (row.get("values") or {}).items():
                if k.lower() in cols and isinstance(v, str) and not v.strip().lstrip("-").isdigit():
                    runs = _DIGITS.findall(v)
                    if len(runs) == 1:
                        v = int(runs[0])
                values[k] = v
            rows.append({**row, "values": values})
        out[rid] = {**entry, "rows": rows}
    return out


def _key(text) -> str:
    return re.sub(r"[^a-z0-9]+", "", str(text or "").lower())


def _cell(v) -> str:
    return str(v).strip().lower()


def _held(value, rows: list) -> bool:
    """The record's rows hold ``value``: as one cell, or every comma-separated
    part in a cell of its own ("14 Willow Street, Portland" as street and city).
    A number is never judged this way: 1 is in almost every row as some id."""
    text = _cell(value)
    if not text or re.fullmatch(r"-?[\d.]+", text):
        return False
    cells = {_cell(v) for r in rows or [] for v in (r.get("values") or {}).values() if v is not None}
    parts = [p.strip() for p in text.split(",") if p.strip()]
    return text in cells or (len(parts) > 1 and all(p in cells for p in parts))


def scrub(entries: dict, records: list) -> dict:
    """Keep only the unstorable facts the record has and its rows do not hold.

    unstorable_facts is the mapper's claim that the student's tables have
    nowhere for a fact, and it is shown to the student as their design's gap.
    A claim that names no fact of the record is the mapper's invention.
    Measured on question 37: "Country Spain is home to Diego Marín and Ana
    Torres" was listed for Ana Torres, whose facts are player, name, position,
    country and team, and her record was shown as "nowhere to store".

    A claim about a fact the record's own rows hold is checked against those
    rows, not taken on the mapper's word: the tables do keep it.
    """
    facts = {r["id"]: {_key(f["name"]): f for f in r.get("facts") or []} for r in records or []}
    out = {}
    for rid, entry in (entries or {}).items():
        named = facts.get(rid, {})
        rows = entry.get("rows") or []
        kept = list(dict.fromkeys(named[_key(x)]["name"] for x in entry.get("unstorable_facts") or []
                                  if _key(x) in named and not _held(named[_key(x)].get("value"), rows)))
        out[rid] = {**entry, "unstorable_facts": kept}
    return out


def remap_errors(outcomes: list, entries: dict) -> list:
    """The failures attributed to the mapping, and the claims of nowhere to
    keep a fact, as the re-map prompt shows them."""
    out = []
    for o in outcomes:
        if o.get("outcome") == "mapping_error":
            error = o.get("error_text") or "no rows were produced for this record"
        elif o.get("outcome") == "unstorable":
            error = "listed as having nowhere to keep: " + ", ".join(o.get("unstorable_facts") or [])
        else:
            continue
        out.append({"record_id": o.get("record_id"),
                    "error": error,
                    "rows": (entries.get(o.get("record_id")) or {}).get("rows") or []})
    return out
