"""Reading a run's history off its rows: what each step started from, which records
exist so far, which rubric applies. Plus the background rubric patch."""

import json
import logging
from typing import Optional

from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models.er_diagram_question import ERDiagramQuestion
from app.models.whatif_sequence import WhatIfSequence
from app.models.whatif_step import WhatIfStep
from app.services.erd_whatif import persistence as store
from app.services.erd_whatif.rubric_delta import apply_deltas, extract_delta
from app.services.erd_whatif.steps import brief_with_changes

logger = logging.getLogger(__name__)

CLOSED = ("complete", "unresolved")


def steps_of(db: Session, seq: WhatIfSequence) -> list:
    return (db.query(WhatIfStep).filter(WhatIfStep.sequence_id == seq.id)
            .order_by(WhatIfStep.step_index).all())


def design_before(seq: WhatIfSequence, steps: list, step_index: int) -> dict:
    """The design a step starts from: the last submitted revision before it, or
    the run's starting point. {xml, canonical, schema_sql, state}."""
    for s in reversed([s for s in steps if s.step_index < step_index]):
        if s.submitted_xml:
            after = store.loads(s.replay_after_json) or {}
            return {"xml": s.submitted_xml, "canonical": store.loads(s.canonical_erd_json, {}),
                    "schema_sql": s.schema_after_sql or seq.schema_sql, "state": after.get("state")}
    baseline = store.loads(seq.baseline_result_json) or {}
    return {"xml": seq.base_xml, "canonical": store.loads(seq.base_canonical_json, {}),
            "schema_sql": seq.schema_sql, "state": baseline.get("state")}


def records_so_far(seq: WhatIfSequence, steps: list, upto: int) -> list:
    """The brief's records, then each step's, up to and including ``upto``."""
    out = list(store.loads(seq.baseline_records_json, []))
    for s in steps:
        if s.step_index <= upto:
            out.extend(store.loads(s.records_json, []))
    return out


def changes_so_far(steps: list, upto: int) -> list:
    return [(store.loads(s.scenario_json, {}) or {}).get("change", "") for s in steps if s.step_index <= upto]


def history_before(steps: list, step_index: int) -> list:
    return [{"title": (store.loads(s.scenario_json, {}) or {}).get("title"),
             "change": (store.loads(s.scenario_json, {}) or {}).get("change")}
            for s in steps if s.step_index < step_index]


def base_rubric(question: Optional[ERDiagramQuestion]) -> dict:
    try:
        value = json.loads(question.rubric_json) if question and question.rubric_json else {}
    except (TypeError, ValueError):
        value = {}
    return value if isinstance(value, dict) else {}


def deltas(steps: list, upto: int) -> list:
    return [d for s in steps if s.step_index <= upto
            for d in [store.loads(s.rubric_delta_json)] if d]


def rubric_for(question, steps: list, upto: int) -> dict:
    return apply_deltas(base_rubric(question), deltas(steps, upto))


def _instruction(scenario: dict) -> str:
    return (f"A requirement change has been added to this question: {scenario.get('change', '')} "
            f"{scenario.get('narrative', '')} Add the checks a correct design now needs because of "
            f"this change. Do not change, remove, renumber or reword any existing check.").strip()


async def prepare_rubric(step_id: int, *, generate=None) -> Optional[dict]:
    """Generate and save a step's rubric delta. Runs as a background task while
    the student predicts, or inline at submit if that has not finished.

    Opens its own sessions and holds none across the LLM call (up to
    ERD_RUBRIC_TIMEOUT_SECONDS). Never raises: a failure marks the step
    ``failed``, and the step is then judged by its records alone.
    """
    db = SessionLocal()
    try:
        step = db.query(WhatIfStep).filter(WhatIfStep.id == step_id).first()
        if step is None:
            return None
        seq = db.query(WhatIfSequence).filter(WhatIfSequence.id == step.sequence_id).first()
        question = db.query(ERDiagramQuestion).filter(ERDiagramQuestion.id == seq.er_diagram_question_id).first()
        steps = steps_of(db, seq)
        k = step.step_index
        previous = rubric_for(question, steps, k - 1)
        scenario = store.loads(step.scenario_json, {}) or {}
        problem = brief_with_changes(question.problem_statement if question else "", changes_so_far(steps, k))
        db.commit()
    finally:
        db.close()

    try:
        if generate is None:
            from app.services.erd_rubric import runner as rubric_runner
            generate = rubric_runner.generate_rubric
        out = await generate(mode="patch", notation="Chen", problem_statement=problem,
                             refinement_instruction=_instruction(scenario),
                             rubric_previous=previous, instruction_history=[])
        delta = extract_delta(previous, out.get("rubric_json") or {}, k)
        status = "ready"
    except Exception as exc:
        logger.warning("whatif rubric patch failed step_id=%s: %s", step_id, exc)
        delta, status = None, "failed"

    db = SessionLocal()
    try:
        step = db.query(WhatIfStep).filter(WhatIfStep.id == step_id).first()
        if step is not None:
            step.rubric_delta_json = store.dumps(delta)
            step.rubric_status = status
            db.commit()
    finally:
        db.close()
    return delta


# ---- a season's incidents

def incidents_of(step: WhatIfStep) -> dict:
    """What the season broke, and how much of it the student saw coming: a
    headline the tables refused counts as caught when it was called "breaks";
    an audit season's bad rows, when Find picked them out."""
    if step.kind == "migration":
        injections = store.loads(step.injections_json, [])
        find = store.loads(step.find_feedback_json)
        if find is None:
            return {"total": len(injections), "caught": len(injections) if step.status == "complete" else 0,
                    "predicted": False}
        found = set(find.get("found") or [])
        return {"total": len(injections), "caught": sum(1 for i in injections if i["id"] in found), "predicted": True}
    outcomes = (store.loads(step.replay_before_json) or {}).get("outcomes") or []
    calls = (store.loads(step.prediction_json) or {}).get("records") or {}
    broke = [o["record_id"] for o in outcomes if o.get("real")]
    if not calls:
        # A lab card is never predicted: what counts is whether it was fixed.
        return {"total": len(broke), "caught": len(broke) if step.status == "complete" else 0, "predicted": False}
    return {"total": len(broke), "caught": sum(1 for rid in broke if calls.get(rid) == "breaks"), "predicted": True}


def clues_of(step: WhatIfStep) -> int:
    return sum(int(v) for v in ((store.loads(step.prediction_feedback_json) or {}).get("clues") or {}).values())


# ---- the run's design review (advisory, in the report)

def _review_notes(checks: list) -> list:
    """What the student reads: the checks that did not pass, the run's own
    additions first. Passing checks are only counted."""
    out = []
    for c in checks or []:
        status = c.get("status")
        if status in ("pass", "not_applicable"):
            continue
        out.append({"id": str(c.get("id")), "status": status, "brief_reason": c.get("brief_reason") or "",
                    "added_by_run": str(c.get("id", "")).startswith("wi")})
    return sorted(out, key=lambda n: (not n["added_by_run"], n["id"]))


async def design_review(sequence_id: int, *, grade=None) -> Optional[dict]:
    """Grade the run's final diagram once, against the question's rubric plus
    every check the run's changes added, and save it on the report as advisory
    notes. Seasons were closed by running the records; this is the AI grader's
    view of the diagram, offered as feedback and never as a gate.

    Runs as a background task when the run finishes. Opens its own sessions and
    holds none across the grader. Never raises: a failure is saved as such.
    """
    db = SessionLocal()
    try:
        seq = db.query(WhatIfSequence).filter(WhatIfSequence.id == sequence_id).first()
        if seq is None:
            return None
        question = db.query(ERDiagramQuestion).filter(ERDiagramQuestion.id == seq.er_diagram_question_id).first()
        steps = steps_of(db, seq)
        guided = [s for s in steps if s.kind != "stress_test"]
        upto = guided[-1].step_index if guided else 0
        final = design_before(seq, steps, len(steps) + 1)
        rubric = rubric_for(question, steps, upto)
        problem = brief_with_changes(question.problem_statement if question else "", changes_so_far(guided, upto))
        question_id, difficulty = seq.er_diagram_question_id, (question.difficulty_label if question else "Medium")
        db.commit()
    finally:
        db.close()

    review = {"status": "skipped", "score": None, "notes": [], "passed": 0, "total": 0}
    if final.get("xml") and rubric.get("checks"):
        try:
            if grade is None:
                from app.api.v1.endpoints.er_diagram import _drain_erd_stream_for_done, _erd_grade_semaphore
                from app.services.erd_tutor import runner as erd_runner

                async def grade(**kw):
                    async with _erd_grade_semaphore():
                        return await _drain_erd_stream_for_done(erd_runner.stream_er_submission_grading(**kw))
            done = await grade(question_id=question_id, problem_statement=problem, difficulty_label=difficulty,
                               rubric_json=json.dumps(rubric), submission_xml_text=final["xml"],
                               submission_description="The final design of a What-If run.", charge_extras=False)
            structured = (done or {}).get("structured_output") or {}
            checks = structured.get("checks") or []
            if not done:
                raise RuntimeError("grading did not finish")
            review = {"status": "ready", "score": structured.get("score"), "notes": _review_notes(checks),
                      "passed": sum(1 for c in checks if c.get("status") in ("pass", "not_applicable")),
                      "total": len(checks)}
        except Exception as exc:
            logger.warning("whatif design review failed sequence_id=%s: %s", sequence_id, exc)
            review = {"status": "failed", "score": None, "notes": [], "passed": 0, "total": 0}

    db = SessionLocal()
    try:
        seq = db.query(WhatIfSequence).filter(WhatIfSequence.id == sequence_id).first()
        if seq is not None:
            report = store.loads(seq.report_json) or {}
            report["design_review"] = review
            seq.report_json = store.dumps(report)
            db.commit()
    finally:
        db.close()
    return review
