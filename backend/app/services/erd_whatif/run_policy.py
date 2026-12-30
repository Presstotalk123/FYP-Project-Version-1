"""How a What-If run moves on and how it ends. Pure: plain dicts in, plain dicts out.

A run is a fixed number of guided changes (staff set 3-5) and then one final
round with no hints. It aims to cover different weaknesses, never to drill one,
and it ends with a report of what the student learned to anticipate.

  categories     every break is filed under one of a few kinds of design
                 weakness (CATEGORY); a resolved category is not targeted again
  move on        after MOVE_ON_AFTER tests a student may leave a change
                 unresolved; it is recorded as such and no answer is shown
  early finish   two generated changes in a row that the design already
                 handles: the design is robust, go straight to the final round
  outcome        completed | completed_with_unresolved | robust
  blind spots    per category, the breaks the student caught and missed
"""

from typing import Optional

MOVE_ON_AFTER = 3

# A break's kind -> the weakness it reveals.
CATEGORY = {
    "key_collision": "identity",
    "workaround_key": "identity",
    "duplicate_entity": "identity",
    "cardinality_overflow": "one_to_many",
    "participation_violation": "optionality",
    "not_null": "optionality",
    "missing_attribute": "missing_fact",
    "unstorable": "missing_fact",
    "stuffed_field": "missing_fact",
    "missing_entity": "missing_thing",
    "missing_relationship": "missing_link",
    "overwritten_history": "history",
    "fk": "integrity",
    "orphan": "integrity",
    "check": "rules",
    "invalid_value": "rules",
    "type_mismatch": "rules",
    "silent_accept": "identity",
}

LABEL = {
    "identity": "Telling things apart",
    "one_to_many": "One becoming many",
    "optionality": "Optional links and values",
    "missing_fact": "Facts with nowhere to go",
    "missing_thing": "New kinds of things",
    "missing_link": "New connections",
    "history": "Keeping history",
    "integrity": "Broken references",
    "rules": "Allowed values",
}

# What the generator is pointed at, in the words its prompt uses.
TARGET_TEXT = {
    "identity": "something that now happens more than once, so a key no longer identifies one row",
    "one_to_many": "a 'one' that becomes 'many'",
    "optionality": "a link or value that was required becoming optional",
    "missing_fact": "a new fact the design has nowhere to keep",
    "missing_thing": "a new kind of thing",
    "missing_link": "a new relationship, including between two things of the same kind",
    "history": "a value that changes over time and must be kept",
    "integrity": "things that are removed while others still refer to them",
    "rules": "values the organisation now restricts",
}


def category(kind: Optional[str]) -> Optional[str]:
    return CATEGORY.get(kind or "")


def step_categories(step: dict) -> set:
    """Categories a step exercised: its breaks (change steps) or its bad rows (dirty data)."""
    out = set()
    for b in step.get("breaks") or []:
        if category(b.get("kind")):
            out.add(category(b["kind"]))
    for i in step.get("injections") or []:
        if category(i.get("kind")):
            out.add(category(i["kind"]))
    return out


def resolved_categories(steps: list) -> set:
    out = set()
    for s in steps:
        if s.get("status") == "complete":
            out |= step_categories(s)
    return out


def next_targets(steps: list, blind_spots: Optional[list] = None) -> list:
    """Categories the next change may aim at, best first: blind spots from an
    earlier run lead, anything this run already resolved is left out."""
    done = resolved_categories(steps)
    order = list(dict.fromkeys([*(blind_spots or []), *TARGET_TEXT]))
    return [c for c in order if c in TARGET_TEXT and c not in done]


def target_guidance(targets: list, limit: int = 3) -> str:
    if not targets:
        return ""
    return ("Aim at one of these weaknesses, which this run has not covered yet: "
            + "; ".join(TARGET_TEXT[t] for t in targets[:limit]) + ".")


def can_move_on(step: dict) -> bool:
    return step.get("status") == "revise" and (step.get("test_attempts") or 0) >= MOVE_ON_AFTER \
        and step.get("kind") != "stress_test"


def is_robust(steps: list) -> bool:
    """Two generated changes in a row that broke nothing."""
    guided = [s for s in steps if s.get("kind") != "stress_test"]
    return len(guided) >= 2 and all(s.get("handles_it") for s in guided[-2:])


def ready_for_final(steps: list, max_steps: int) -> bool:
    guided = [s for s in steps if s.get("kind") != "stress_test"]
    if any(s.get("kind") == "stress_test" for s in steps):
        return False
    if guided and guided[-1].get("status") not in ("complete", "unresolved"):
        return False
    return len(guided) >= max_steps or is_robust(steps)


def outcome(steps: list) -> str:
    guided = [s for s in steps if s.get("kind") != "stress_test"]
    if is_robust(steps):
        return "robust"
    if any(s.get("status") == "unresolved" for s in guided):
        return "completed_with_unresolved"
    return "completed"


def accuracy(step: dict) -> Optional[dict]:
    """How well the student anticipated this step, as fractions."""
    card = step.get("scorecard")
    if card:
        a = card.get("accuracy") or {}
        rt, bt = a.get("records_total") or 0, a.get("breaks_total") or 0
        return {"records": (a.get("records_correct", 0) / rt) if rt else None,
                "breaks": (a.get("breaks_found", 0) / bt) if bt else None,
                "false_alarms": a.get("false_alarms", 0)}
    find = step.get("find_score")
    if find:
        total = find.get("total") or 0
        return {"records": None, "breaks": (len(find.get("found") or []) / total) if total else None,
                "false_alarms": len(find.get("false_positive") or [])}
    return None


def blind_spots(steps: list) -> list:
    """Per category: breaks caught and missed across the run, worst first."""
    tally = {}
    for s in steps:
        # A lab card is never predicted: a break the student fixed counts as
        # caught, one they moved on from as missed, one still open not yet.
        if s.get("scorecard"):
            missed_ids = set((s["scorecard"].get("missed")) or [])
        elif s.get("status") == "unresolved":
            missed_ids = {b.get("id") for b in s.get("breaks") or []}
        elif s.get("status") == "complete":
            missed_ids = set()
        else:
            continue
        for b in s.get("breaks") or []:
            c = category(b.get("kind"))
            if c:
                t = tally.setdefault(c, {"caught": 0, "missed": 0})
                t["missed" if b.get("id") in missed_ids else "caught"] += 1
        find = s.get("find_score")
        found = set((find or {}).get("found") or []) if find else (
            {i.get("id") for i in s.get("injections") or []} if s.get("status") == "complete" else set())
        for i in s.get("injections") or []:
            c = category(i.get("kind"))
            if c:
                t = tally.setdefault(c, {"caught": 0, "missed": 0})
                t["caught" if i.get("id") in found else "missed"] += 1
    out = [{"category": c, "label": LABEL[c], **t} for c, t in tally.items()]
    return sorted(out, key=lambda x: (-x["missed"], x["caught"], x["label"]))
