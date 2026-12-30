"""A What-If step's revision: test it, and decide whether it resolves the change.

No app database here (the router loads and saves). A test replays EVERY record
so far, the brief's and each change's, against the revised schema: a revision
that fits the new records by breaking old ones has not adapted the design, it
has traded one requirement for another, and the replay shows it.
"""

from typing import Optional

from app.services.erd_whatif import erd_view, implement, structure
from app.services.erd_whatif.consistency import check as consistency_check
from app.services.erd_whatif.replay import counts
from app.services.erd_whatif.simulate import recheck

DELTA_OK = {"pass", "not_applicable"}

# ERD/SQL disagreements that hold a season open. Each is decided by comparing
# the diagram's structure with the built tables, never by a model, so a design
# that works is never failed by an opinion of it. The other hint kinds
# (a multivalued attribute in one column, a 1:1 without UNIQUE) are advice.
BLOCKING = {"missing_table", "missing_column", "missing_link", "no_primary_key", "key_not_identifying",
            "junction_key", "junction_too_strict", "mn_as_fk", "fk_wrong_side", "weak_key", "not_in_diagram"}


def brief_with_changes(brief: str, changes: list) -> str:
    """The question as it now stands, for the grader and the rubric patch: the
    original brief, then each change in order."""
    lines = [c.strip() for c in changes if c and c.strip()]
    if not lines:
        return brief or ""
    return (brief or "").rstrip() + "\n\nThe requirements have since changed:\n" + "\n".join(
        f"{i}. {line}" for i, line in enumerate(lines, 1))


async def try_revision(*, brief: str, schema_sql: str, xml: Optional[str], fallback_canonical: dict,
                        records: list, step_record_ids: set, probes: list, cache: Optional[dict],
                        step_index: int, llm_map=None) -> dict:
    """Replay all ``records`` against ``schema_sql``, read the revised design
    from ``xml`` (or keep ``fallback_canonical``), and report.

    Returns {result, cache}; ``result`` is what the UI shows.
    """
    canonical, erd, xml_error = fallback_canonical, None, None
    if xml and xml.strip():
        try:
            canonical = structure.from_xml(xml)
            erd = erd_view.build(xml, canonical)
        except ValueError as exc:
            xml_error = str(exc)

    built = await implement.build(schema_sql, canonical)
    base = {"statements": built["statements"], "schema_ok": built["schema_ok"], "erd": erd,
            "canonical": canonical, "xml_error": xml_error}
    if not built["schema_ok"]:
        return {"result": {**base, "state": built["state"], "consistency": built["consistency"],
                           "outcomes": [], "counts": counts([]), "probe_status": {}, "records_fit": False},
                "cache": cache}

    placed = await implement.place(brief=brief, schema_sql=schema_sql, state=built["state"], records=records,
                                   cache=cache, purpose=f"upto{step_index}", llm_map=llm_map)
    outcomes = [{**o, "this_step": o["record_id"] in step_record_ids} for o in placed["outcomes"]]
    tally = counts(outcomes)
    state = placed["run"]["state"]
    return {
        "result": {
            **base,
            "state": state,
            "consistency": consistency_check(canonical, state),
            "outcomes": outcomes,
            "counts": tally,
            "probe_status": recheck(probes, canonical),
            "records_fit": tally["real"] == 0 and tally["stored"] > 0,
        },
        "cache": placed["cache"],
    }


def _hint_key(h: dict) -> tuple:
    return h.get("kind"), h.get("message")


def blocking_hints(before: Optional[dict], after: Optional[dict]) -> list:
    """The blocking disagreements the revision introduced. One the design
    already had when the season began is not this season's to fix (and may be
    a name the matcher cannot follow), so it does not hold the season open."""
    old = {_hint_key(h) for h in (before or {}).get("hints") or []}
    return [h for h in (after or {}).get("hints") or [] if h.get("kind") in BLOCKING and _hint_key(h) not in old]


def advisory(checks: Optional[list], delta_ids: list) -> list:
    """The AI rubric's checks for this change, as notes: shown, never gating."""
    by_id = {str(c.get("id")): c for c in checks or []}
    return [{"id": cid, "status": (by_id.get(cid) or {}).get("status", "fail"),
             "brief_reason": (by_id.get(cid) or {}).get("brief_reason", "")} for cid in delta_ids]


def resolution(test_result: dict, *, before_consistency: Optional[dict] = None,
               migration_checks: Optional[dict] = None) -> dict:
    """Does the revision meet the change? Decided by execution alone:

      records_fit   every record so far, replayed into the revised tables, is stored
      agrees        the revision added no blocking ERD/SQL disagreement, so the
                    diagram was changed along with the tables
      migration     an audit season's four checks (cleaned, preserved, re-entered,
                    links), when given
    """
    records_fit = bool(test_result.get("records_fit"))
    blocking = blocking_hints(before_consistency, test_result.get("consistency"))
    migration_ok = all((migration_checks or {}).values()) if migration_checks is not None else True
    return {
        "records_fit": records_fit,
        "agrees": not blocking,
        "blocking": blocking,
        "migration_checks": migration_checks,
        "migration_ok": migration_ok,
        "probe_status": test_result.get("probe_status") or {},
        "resolved": records_fit and not blocking and migration_ok,
    }
