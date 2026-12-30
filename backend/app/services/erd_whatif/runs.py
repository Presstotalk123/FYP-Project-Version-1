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
