"""Submit StateGraph for the ERD tutor engine (Task 5.3).

Wires the four submit stages in order:

    START -> observe -> normalize -> grade -> score -> END

``observe_node`` / ``normalize_node`` / ``grade_node`` and ``compute_grade``
are imported at *module scope* so tests can monkeypatch them by attribute
(``monkeypatch.setattr(submit_graph, "observe_node", ...)`` etc.) and have the
compiled graph pick up the patched callables.
"""

from langgraph.graph import StateGraph, START, END
from app.services.erd_tutor.state import GraphState
from app.services.erd_tutor.nodes import observe_node, normalize_node, grade_node
from app.services.erd_tutor.scoring import compute_grade
from app.services.erd_tutor.deterministic_checks import apply_deterministic_overrides
from app.services.erd_tutor.integrity_checks import apply_integrity_overrides
from app.services.erd_tutor.name_matching import apply_naming_overrides
from app.services.erd_tutor.structural_checks import apply_structural_overrides


def _score_node(state: dict) -> dict:
    rubric = _as_dict(state["rubric_json"])
    canonical = state.get("canonical_erd") or {}
    # Cardinality checks whose rubric target names two explicit endpoints are
    # decided by comparing those values against the canonical model in Python.
    # Measured: the judge repeatedly failed endpoint-for-endpoint matches as
    # "unclear or unknown" (45 of 51 lost points in one run) and separately
    # passed a definite mismatch. Comparing two small JSON fragments is not a
    # judgment call. Everything the comparison cannot decide mechanically —
    # equivalences, unlocatable structure, unparseable values — keeps the
    # judge's verdict untouched.
    judge = apply_deterministic_overrides(state["judge"], rubric, canonical)
    # Integrity constraints are the mark a line carries where it meets an entity
    # (plain, pointed arrow, rounded arrow). The parser reads that mark exactly,
    # so it is compared with the rubric's here. It needs the OBSERVATION: the
    # canonical model keeps derived (min,max) values, not the mark itself.
    judge = apply_integrity_overrides(judge, rubric, canonical, state.get("observation") or {})
    # And to how a thing is drawn. Whether an entity is weak, a relationship
    # identifying, or two entities joined by an ISA hierarchy is a field lookup
    # in the canonical model. Measured: the judge failed a drawn hierarchy as
    # "unclear or unknown" in 2 of 9 gradings while the model held it each time.
    judge = apply_structural_overrides(judge, rubric, canonical)
    # The same argument applied to names. A rubric that requires the attribute
    # "name" and a box labelled "Names" differ in one letter of inflection, not
    # in meaning, and the judge decided those cases from prose rules alone.
    # Only exact-after-normalization matches are decided here; a true synonym
    # ("client" for "customer") keeps the judge's verdict.
    judge = apply_naming_overrides(judge, rubric, canonical)
    return {"result": compute_grade(judge, rubric, state.get("last_submit_report", {}),
                                    canonical=canonical,
                                    charge_extras=state.get("charge_extras", True))}


def _as_dict(rubric_json):
    import json
    if isinstance(rubric_json, dict): return rubric_json
    try: return json.loads(rubric_json or "{}")
    except Exception: return {}


def build_submit_graph():
    g = StateGraph(GraphState)
    g.add_node("observe", observe_node)
    g.add_node("normalize", normalize_node)
    g.add_node("grade", grade_node)
    g.add_node("score", _score_node)
    g.add_edge(START, "observe")
    g.add_edge("observe", "normalize")
    g.add_edge("normalize", "grade")
    g.add_edge("grade", "score")
    g.add_edge("score", END)
    return g.compile()
