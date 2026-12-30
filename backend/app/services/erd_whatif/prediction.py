"""Score a student's prediction and point at what they missed. Pure: no LLM.

A BREAK is one place the change hurts the design. It comes from two sources
that describe the same thing from two sides, so they are merged:

  a confirmed probe      the ERD's view (erd_ids)
  a real replay failure  the database's view (table, columns)

joined through the ERD↔SQL links (consistency.check), so a key collision in the
Enrols table and a key_collision probe on the Enrols diamond are one break, not
two. A failure with no probe (the SQL refuses what the ERD allows) and a probe
with no failure (the SQL silently accepts what the ERD cannot hold) are breaks
on their own.

The student predicts per record (fits / breaks) and marks places (ERD elements,
tables, columns). Each mark is a hit when it lands on a break; each break no mark
reached is missed. Pins go on the missed breaks, worst first, as questions whose
wording gets more specific with the hint level. Their text is a template, never
generated: it must never state the fix, and a template is the only text that
provably cannot.
"""

from typing import Optional

SEVERITY = ["key_collision", "cardinality_overflow", "unstorable", "missing_attribute", "missing_entity",
            "missing_relationship", "not_null", "participation_violation", "fk", "check", "type_mismatch",
            "silent_accept"]
MAX_PINS = 3
MAX_LEVEL = 3


def _links(consistency: Optional[dict]) -> tuple:
    erd_to_table, table_to_erd = {}, {}
    for link in (consistency or {}).get("links") or []:
        if link.get("table"):
            erd_to_table[link["erd_id"]] = link["table"]
            table_to_erd.setdefault(link["table"].lower(), []).append(link["erd_id"])
    return erd_to_table, table_to_erd


def breaks(outcomes: list, probes: list, consistency: Optional[dict]) -> list:
    """The step's breaks, each {id, kind, erd_ids, tables, columns, record_ids, probe, outcome}."""
    erd_to_table, table_to_erd = _links(consistency)
    out = []
    for p in probes or []:
        erd_ids = list(p.get("erd_ids") or [])
        out.append({"id": f"b{len(out) + 1}", "kind": p["kind"], "erd_ids": erd_ids,
                    "tables": sorted({erd_to_table[e] for e in erd_ids if e in erd_to_table}),
                    "columns": [], "record_ids": [], "probe": p, "outcome": None})
    for o in outcomes or []:
        if not o.get("real"):
            continue
        # A record that was stored but had a fact with nowhere to go carries no
        # failing table; the table its rows went into is where the gap shows.
        table = o.get("table") or next((r.get("table") for r in reversed(o.get("rows") or [])
                                        if r.get("table")), None)
        cols = [f"{table}.{c}" for c in o.get("columns") or []] if table else []
        linked = table_to_erd.get((table or "").lower(), [])
        # Same place as a probe: one break seen from both sides.
        home = next((b for b in out if b["probe"] is not None and
                     ((table and table in b["tables"]) or set(linked) & set(b["erd_ids"]))), None)
        if home is None:
            home = next((b for b in out if b["probe"] is None and b["kind"] == o["outcome"]
                         and table and table in b["tables"]), None)
        if home is None:
            home = {"id": f"b{len(out) + 1}", "kind": o["outcome"], "erd_ids": list(linked),
                    "tables": [table] if table else [], "columns": [], "record_ids": [],
                    "probe": None, "outcome": o}
            out.append(home)
        if table and table not in home["tables"]:
            home["tables"].append(table)
        home["columns"] = sorted(set(home["columns"]) | set(cols))
        home["record_ids"].append(o["record_id"])
        if home["outcome"] is None:
            home["outcome"] = o
    # A confirmed probe the database did not refuse: it took data the ERD cannot hold.
    for b in out:
        if b["probe"] is not None and b["outcome"] is None:
            b["silent"] = True
    return out


def _hits(mark: dict, b: dict) -> bool:
    kind, anchor = mark.get("anchor_type"), str(mark.get("anchor_id") or "")
    if kind == "erd":
        return anchor in b["erd_ids"]
    if kind == "table":
        return anchor.lower() in {t.lower() for t in b["tables"]}
    if kind == "column":
        return anchor.lower() in {c.lower() for c in b["columns"]} or \
            anchor.split(".", 1)[0].lower() in {t.lower() for t in b["tables"]}
    if kind == "record":
        return anchor in b["record_ids"]
    return False


def score(prediction: dict, outcomes: list, found: list) -> dict:
    """{records, markers, missed, accuracy}. ``found`` is breaks()."""
    pred = (prediction or {}).get("records") or {}
    records = []
    for o in outcomes or []:
        if o.get("outcome") in ("unmapped", "timeout"):
            continue          # Akela's, not a fact about the design: not scored
        actual = "breaks" if o.get("real") else "fits"
        guess = pred.get(o["record_id"])
        records.append({"record_id": o["record_id"], "predicted": guess, "actual": actual,
                        "correct": guess == actual})

    markers, reached = [], set()
    for mark in (prediction or {}).get("markers") or []:
        hit = [b["id"] for b in found if _hits(mark, b)]
        reached.update(hit)
        markers.append({**mark, "result": "hit" if hit else "false_alarm", "break_ids": hit})
    missed = [b["id"] for b in found if b["id"] not in reached]

    n = len(records)
    return {
        "records": records,
        "markers": markers,
        "missed": missed,
        "accuracy": {
            "records_correct": sum(r["correct"] for r in records),
            "records_total": n,
            "breaks_found": len(found) - len(missed),
            "breaks_total": len(found),
            "false_alarms": sum(1 for m in markers if m["result"] == "false_alarm"),
        },
    }


# ---- pins

def _name(design: dict, element_id: Optional[str]) -> str:
    for group in ("entities", "relationships", "attributes"):
        for item in (design or {}).get(group) or []:
            if item.get("id") == element_id:
                return item.get("raw_name") or item.get("normalized_name") or element_id
    return element_id or "it"


def _text(b: dict, level: int, design: dict) -> str:
    p = b.get("probe") or {}
    o = b.get("outcome") or {}
    table = (b.get("tables") or [None])[0] or "this table"
    target = _name(design, p.get("target_id") or p.get("relationship_id") or p.get("owner_id")) \
        if p else table
    entity = _name(design, p.get("entity_id")) if p.get("entity_id") else target
    fact = p.get("distinguishing") or p.get("name") or ", ".join(o.get("unstorable_facts") or []) or "this"
    cols = ", ".join(c.split(".", 1)[1] for c in b.get("columns") or []) or "its key"
    kind = b["kind"]
    # A clash the database found with no probe behind it does not know which
    # fact varies: say what the table allows instead of naming "this".
    varies = p.get("distinguishing") or p.get("name")
    templates = {
        "key_collision": (
            f"What makes two {target} entries different from each other?",
            f"Two records here agree on {cols} but differ in {fact}. Can {table} keep both?",
            f"What identifies one {target} entry does not include {fact}.") if varies else (
            f"What makes two {target} entries different from each other?",
            f"These records need two {table} rows with the same {cols}. Can {table} hold both?",
            f"{table} allows one row per {cols}, but these records need more than one."),
        "cardinality_overflow": (
            f"Can one {entity} now be part of {target} more than once?",
            f"Your design lets each {entity} take part in {target} only once. Is that still true?",
            f"The new records link one {entity} through {target} more than once."),
        "participation_violation": (
            f"Must every {entity} take part in {target}?",
            f"Your design requires every {entity} to take part in {target}. One of these records does not.",
            f"A {entity} without {target} is now allowed, and your design forbids it."),
        "missing_attribute": (
            f"Where would you keep {fact}?",
            f"Nothing in {target} holds {fact}.",
            f"{fact} has to be recorded, and your design has no place for it."),
        "missing_entity": (
            f"Is {fact} something your design knows about?",
            f"These records talk about {fact}. Which part of your design records it?",
            f"Your design has nothing that represents {fact}."),
        "missing_relationship": (
            "How would you record how these things are connected?",
            "These records connect things your design never connects.",
            "Your design needs a way to connect these together."),
        "unstorable": (
            f"Where would you keep {fact}?",
            f"Your tables have nowhere for {fact}.",
            f"{fact} cannot be stored anywhere in your tables yet."),
        "not_null": (
            "Must every one of these have a value?",
            f"{table} requires {cols}, and this record has none.",
            f"{table}.{cols} cannot be left empty, but the new requirement says it can be."),
        "fk": (
            "Does everything this record refers to exist?",
            f"{table} refers to a row that is not there.",
            f"{table} only accepts references to rows that exist."),
        "check": (
            "Is this value allowed by your tables?",
            f"A rule on {table} refuses this value.",
            f"A rule on {table} needs to allow this value now."),
        "type_mismatch": (
            "Can this column hold this kind of value?",
            f"{table}.{cols} expects a different kind of value.",
            f"The type of {table}.{cols} does not fit the new data."),
        "silent_accept": (
            "Your tables stored this. Should they have?",
            f"{table} accepted this, but your diagram cannot represent it.",
            f"Your tables and your diagram disagree about whether {fact} varies."),
    }
    options = templates.get(kind) or ("What does this record need that your design does not give it?",) * 3
    return options[max(1, min(level, MAX_LEVEL)) - 1]


def pins(found: list, missed: list, *, level: int, design: dict) -> list:
    """Up to MAX_PINS pins on missed breaks, worst first. Anchored to an ERD
    element where the break has one, else its table."""
    rank = {k: i for i, k in enumerate(SEVERITY)}
    chosen = sorted((b for b in found if b["id"] in set(missed)),
                    key=lambda b: rank.get("silent_accept" if b.get("silent") else b["kind"], len(SEVERITY)))
    out = []
    for b in chosen[:MAX_PINS]:
        if b["erd_ids"]:
            anchor_type, anchor_id = "erd", b["erd_ids"][0]
        elif b["tables"]:
            anchor_type, anchor_id = "table", b["tables"][0]
        else:
            continue
        kind_b = {**b, "kind": "silent_accept"} if b.get("silent") else b
        out.append({"anchor_type": anchor_type, "anchor_id": anchor_id, "level": level,
                    "text": _text(kind_b, level, design), "break_id": b["id"]})
    return out


def public(found: list) -> list:
    """Breaks as the student may see them after predicting: where, not why.
    (A probe's ``explanation`` can describe the fix; it stays server-side.)"""
    return [{"id": b["id"], "kind": "silent_accept" if b.get("silent") else b["kind"], "erd_ids": b["erd_ids"],
             "tables": b["tables"], "columns": b["columns"], "record_ids": b["record_ids"]} for b in found]
