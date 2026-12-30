"""The ERD rubric for What-If step k: the base rubric plus each step's additions. Pure.

Each requirement change gets its checks from the existing rubric generator in
patch mode (erd_rubric/runner.generate_rubric), asked to add checks for the new
requirement and change nothing else. Patch mode is an LLM rewriting the whole
rubric, so "change nothing else" is enforced here rather than trusted:

  * only checks whose id is new count as the step's delta; a rewritten base
    check is ignored, so the base checks stay byte for byte what the
    instructor's rubric says;
  * new ids are prefixed wi{k}_ so steps never collide with each other or with
    the base;
  * new canonical_targets (entities, relationships, cardinalities, keys) are
    carried too. extras.unaccounted_elements reads them, and without them the
    ATTEMPT entity a student adds for retakes would be priced as an extra.

A step stores only its delta. rubric_k is rebuilt as base + deltas 1..k, so a
later step never depends on an earlier patch call's view of the whole rubric.
"""

import copy

from app.services.erd_tutor.name_matching import normalize_label

_TARGET_LISTS = ("entities", "relationships")
_TARGET_RECORDS = {"cardinalities": "relationship", "keys_constraints": "entity"}


def _checks(rubric: dict) -> list:
    return list((rubric or {}).get("checks") or [])


def _targets(rubric: dict) -> dict:
    return (rubric or {}).get("canonical_targets") or {}


def extract_delta(previous: dict, patched: dict, step_index: int) -> dict:
    """What ``patched`` adds to ``previous``, renamed for step ``step_index``."""
    prefix = f"wi{step_index}_"
    seen = {str(c.get("id")) for c in _checks(previous)}
    checks = []
    for check in _checks(patched):
        cid = str(check.get("id") or "")
        if not cid or cid in seen:
            continue
        seen.add(cid)
        new_id = cid if cid.startswith(prefix) else prefix + cid
        checks.append({**copy.deepcopy(check), "id": new_id})

    before, after = _targets(previous), _targets(patched)
    targets = {}
    for key in _TARGET_LISTS:
        known = {normalize_label(x) for x in before.get(key) or []}
        added = [x for x in after.get(key) or [] if normalize_label(x) not in known]
        if added:
            targets[key] = added
    for key, field in _TARGET_RECORDS.items():
        known = {normalize_label((x or {}).get(field)) for x in before.get(key) or []}
        added = [copy.deepcopy(x) for x in after.get(key) or []
                 if normalize_label((x or {}).get(field)) not in known]
        if added:
            targets[key] = added
    return {"step_index": step_index, "checks": checks, "canonical_targets": targets}


def apply_deltas(base: dict, deltas: list) -> dict:
    """base + deltas in step order. The base is never modified."""
    rubric = copy.deepcopy(base or {})
    rubric.setdefault("checks", [])
    targets = rubric.setdefault("canonical_targets", {})
    ids = {str(c.get("id")) for c in rubric["checks"]}
    for delta in sorted(deltas or [], key=lambda d: d.get("step_index", 0)):
        for check in delta.get("checks") or []:
            if str(check.get("id")) not in ids:
                ids.add(str(check.get("id")))
                rubric["checks"].append(copy.deepcopy(check))
        for key, items in (delta.get("canonical_targets") or {}).items():
            existing = targets.setdefault(key, [])
            if key in _TARGET_LISTS:
                known = {normalize_label(x) for x in existing}
                existing.extend(x for x in items if normalize_label(x) not in known)
            else:
                field = _TARGET_RECORDS.get(key)
                known = {normalize_label((x or {}).get(field)) for x in existing}
                existing.extend(copy.deepcopy(x) for x in items
                                if normalize_label((x or {}).get(field)) not in known)
    return rubric


def delta_check_ids(deltas: list, step_index: int) -> list:
    """The check ids one step added: these decide whether that step's
    requirement is met when the ERD is restructured past what probes can see."""
    return [c.get("id") for d in deltas or [] if d.get("step_index") == step_index
            for c in d.get("checks") or []]
