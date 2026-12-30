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


def resolution(test_result: dict, checks: Optional[list], delta_ids: list) -> dict:
    """Does the submitted revision meet the change?

    The records decide what the database can hold; the step's own rubric checks
    (added for this change by rubric_delta) decide whether the diagram shows it,
    including when the student restructured past what a probe can follow. With
    no delta checks (the rubric patch failed), the records decide alone.
    """
    by_id = {str(c.get("id")): c for c in checks or []}
    delta = [{"id": cid, "status": (by_id.get(cid) or {}).get("status", "fail"),
              "brief_reason": (by_id.get(cid) or {}).get("brief_reason", "")} for cid in delta_ids]
    delta_passed = all(d["status"] in DELTA_OK for d in delta)
    records_fit = bool(test_result.get("records_fit"))
    return {
        "records_fit": records_fit,
        "delta_checks": delta,
        "delta_passed": delta_passed,
        "probe_status": test_result.get("probe_status") or {},
        "resolved": records_fit and delta_passed,
    }
