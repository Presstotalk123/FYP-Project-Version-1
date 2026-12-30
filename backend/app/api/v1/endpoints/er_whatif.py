"""What-If simulation: a student implements their ERD in SQL, then requirement
changes are run against it (services/erd_whatif/).

Dark by default: every route but /status answers 404 unless ERD_WHATIF_ENABLED
is set, the staff toggle is on and the LangGraph ERD engine is selected
(persistence.feature_enabled). Practice questions only: an assessment clone is
never eligible.

Nothing here writes to er_submissions or erd_tutor_conversations; see the
WhatIfSequence docstring for why.
"""

import asyncio
import json
import logging
from datetime import datetime, timezone
from typing import List, Literal, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.v1.endpoints.er_diagram import (
    MAX_ER_XML_CHARS, _drain_erd_stream_for_done, _erd_grade_semaphore, _require_er_question_access,
)
from app.database import SessionLocal, get_db
from app.dependencies import get_current_user, require_staff_role
from app.models.er_diagram_question import ERDiagramQuestion
from app.models.user import User
from app.models.whatif_question_config import WhatIfQuestionConfig
from app.models.whatif_sequence import WhatIfSequence
from app.models.whatif_step import WhatIfStep
from app.services.erd_whatif import dirty, erd_view, generator, implement, migration, prediction, run_policy, runs
from app.services.erd_whatif import steps as step_logic
from app.services.erd_whatif import persistence as store
from app.services.erd_whatif import site as live_site
from app.services.erd_whatif.consistency import check as consistency_check
from app.services.erd_whatif.mapper import schema_key
from app.services.erd_whatif.rubric_delta import delta_check_ids
from app.services.erd_whatif.sandbox import MAX_SCRIPT_CHARS, SandboxError

router = APIRouter(prefix="/er-diagram/whatif", tags=["er-diagram-whatif"])
logger = logging.getLogger(__name__)

# Shown to the student when they cannot start a run.
_REASONS = {
    "disabled": "What-If is not available right now.",
    "not_practice": "What-If runs on practice questions only.",
    "disabled_for_question": "Your instructor has not turned on What-If for this question.",
    "needs_drawn_submission": "Submit a diagram drawn in the editor first. What-If starts from your graded design.",
    "unreadable_diagram": "Your latest drawn submission could not be read as an ER diagram. Submit it again from the editor.",
}


class StartBody(BaseModel):
    question_id: int


class SchemaBody(BaseModel):
    schema_sql: str = Field(default="", max_length=MAX_SCRIPT_CHARS)


def _require_enabled(db: Session) -> None:
    if not store.feature_enabled(db):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")


def _load(db: Session, sequence_id: int, user: User, *, edit: bool = False) -> WhatIfSequence:
    _require_enabled(db)
    seq = db.query(WhatIfSequence).filter(WhatIfSequence.id == sequence_id).first()
    if seq is None or not store.can_view(user, seq) or (edit and not store.can_edit(user, seq)):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    return seq


def _brief(seq: WhatIfSequence) -> dict:
    return {"id": seq.id, "stage": seq.stage, "outcome": seq.outcome,
            "created_at": seq.created_at, "updated_at": seq.updated_at}


def _baseline_payload(seq: WhatIfSequence) -> Optional[dict]:
    result = store.loads(seq.baseline_result_json)
    if result is None:
        return None
    return {**result, "records": store.loads(seq.baseline_records_json, [])}


def _payload(db: Session, seq: WhatIfSequence) -> dict:
    question = db.query(ERDiagramQuestion).filter(ERDiagramQuestion.id == seq.er_diagram_question_id).first()
    canonical = store.loads(seq.base_canonical_json, {})
    try:
        erd = erd_view.build(seq.base_xml or "", canonical)
    except ValueError:
        erd = None
    return {
        **_brief(seq),
        "max_steps": seq.max_steps,
        "question": {
            "id": question.id if question else seq.er_diagram_question_id,
            "title": question.title if question else "",
            "problem_statement": question.problem_statement if question else "",
            "difficulty_label": question.difficulty_label if question else None,
        },
        "erd": erd,
        "schema_sql": seq.schema_sql,
        "schema_draft_sql": seq.schema_draft_sql,
        "build": store.loads(seq.build_result_json),
        "baseline": _baseline_payload(seq),
        "steps": [_step_brief(st) for st in runs.steps_of(db, seq)],
        "ready_for_final": seq.stage == "whatif" and run_policy.ready_for_final(_views(db, seq), seq.max_steps),
        "robust": run_policy.is_robust(_views(db, seq)),
    }


@router.get("/status")
def whatif_status(
    question_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Whether to offer What-If on this question, and the student's runs. Never
    404s on the flag, so the workspace can ask without a failed request."""
    if not store.feature_enabled(db):
        return {"enabled": False, "eligible": False, "reason": "disabled", "message": None, "sequences": []}
    _require_er_question_access(db, question_id=question_id, current_user=current_user)
    e = store.eligibility(db, user=current_user, question_id=question_id)
    return {
        "enabled": True,
        "eligible": e["eligible"],
        "reason": e["reason"],
        "message": _REASONS.get(e["reason"]) if e["reason"] else None,
        "sequences": [_brief(s) for s in store.sequences_for(db, user_id=current_user.id, question_id=question_id)],
    }


@router.post("/sequences", status_code=status.HTTP_201_CREATED)
def start_sequence(
    body: StartBody,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_enabled(db)
    _require_er_question_access(db, question_id=body.question_id, current_user=current_user)
    e = store.eligibility(db, user=current_user, question_id=body.question_id)
    if not e["eligible"]:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT,
                            detail=_REASONS.get(e["reason"], "What-If cannot start yet."))
    seq = store.create_sequence(db, user=current_user, question_id=body.question_id, submission=e["submission"])
    return _payload(db, seq)


@router.get("/sequences/{sequence_id}")
def get_sequence(
    sequence_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return _payload(db, _load(db, sequence_id, current_user))


@router.put("/sequences/{sequence_id}/schema-draft")
def save_schema_draft(
    sequence_id: int,
    body: SchemaBody,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    seq = _load(db, sequence_id, current_user, edit=True)
    seq.schema_draft_sql = body.schema_sql
    db.commit()
    return {"saved": True}


@router.post("/sequences/{sequence_id}/build")
async def build_schema(
    sequence_id: int,
    body: SchemaBody,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Build the student's script in a fresh sandbox. No LLM: milliseconds."""
    seq = _load(db, sequence_id, current_user, edit=True)
    if seq.stage != "implement":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT,
                            detail="The schema is now changed inside each What-If step.")
    try:
        result = await implement.build(body.schema_sql, store.loads(seq.base_canonical_json, {}))
    except SandboxError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    if body.schema_sql != (seq.schema_sql or ""):
        # New tables have not held the brief's data yet.
        seq.baseline_result_json = None
    seq.schema_sql = body.schema_sql
    seq.schema_draft_sql = body.schema_sql
    seq.build_result_json = store.dumps(result)
    db.commit()
    return result


@router.post("/sequences/{sequence_id}/baseline")
async def load_baseline(
    sequence_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Fill the built schema with records the original brief allows."""
    seq = _load(db, sequence_id, current_user, edit=True)
    if seq.stage != "implement":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="The brief's data is already loaded.")
    build = store.loads(seq.build_result_json) or {}
    if not seq.schema_sql or not build.get("schema_ok"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Build your schema without errors first.")
    spec = await _ensure_site(db, seq)
    seq = _load(db, sequence_id, current_user, edit=True)
    question = db.query(ERDiagramQuestion).filter(ERDiagramQuestion.id == seq.er_diagram_question_id).first()
    inputs = {
        "brief": question.problem_statement if question else "",
        "schema_sql": seq.schema_sql,
        "canonical": store.loads(seq.base_canonical_json, {}),
        "records": store.loads(seq.baseline_records_json),
        "cache": store.loads(seq.mapping_cache_json, {}),
        "site": spec,
    }
    # Release the pooled connection before the LLM calls (up to two, tens of
    # seconds): the same rule the ERD grader follows (HANDOFF §6.3.4).
    db.commit()
    try:
        out = await implement.load_baseline(**inputs)
    except SandboxError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    except Exception as exc:
        logger.warning("whatif baseline failed sequence_id=%s: %s", sequence_id, exc)
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY,
                            detail="Akela could not prepare the brief's data just now. Try again.")

    seq = _load(db, sequence_id, current_user, edit=True)
    if seq.schema_sql != inputs["schema_sql"]:
        # The schema was rebuilt while this ran: the result describes old tables.
        raise HTTPException(status_code=status.HTTP_409_CONFLICT,
                            detail="Your schema changed while the data loaded. Load it again.")
    seq.baseline_records_json = store.dumps(out["records"])
    seq.mapping_cache_json = store.dumps(out["cache"])
    seq.baseline_result_json = store.dumps(out["result"])
    db.commit()
    return _baseline_payload(seq)


# ---------------------------------------------------------------------------
# Steps: one requirement change each
# ---------------------------------------------------------------------------

MAX_RATIONALE_CHARS = 2_000


class PredictionMarker(BaseModel):
    anchor_type: Literal["erd", "table", "column", "record"]
    anchor_id: str = Field(max_length=200)


class PredictionBody(BaseModel):
    records: dict[str, Literal["fits", "breaks"]] = Field(default_factory=dict)
    markers: List[PredictionMarker] = Field(default_factory=list, max_length=40)
    reason: str = Field(default="", max_length=500)


class RevisionBody(BaseModel):
    xml: str = Field(default="", max_length=MAX_ER_XML_CHARS)
    schema_sql: str = Field(default="", max_length=MAX_SCRIPT_CHARS)


class SubmissionBody(RevisionBody):
    rationale: str = Field(min_length=1, max_length=MAX_RATIONALE_CHARS)


def _step_brief(step: WhatIfStep) -> dict:
    scenario = store.loads(step.scenario_json, {}) or {}
    return {"id": step.id, "step_index": step.step_index, "kind": step.kind, "status": step.status,
            "title": scenario.get("title", "")}


def _load_step(db: Session, step_id: int, user: User, *, edit: bool = False) -> tuple:
    _require_enabled(db)
    step = db.query(WhatIfStep).filter(WhatIfStep.id == step_id).first()
    if step is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    seq = _load(db, step.sequence_id, user, edit=edit)
    return seq, step


def _strip_hidden(result: Optional[dict]) -> Optional[dict]:
    """A test or submit result as the student may see it (no canonical dump)."""
    if not result:
        return result
    return {k: v for k, v in result.items() if k != "canonical"}


def _step_payload(db: Session, seq: WhatIfSequence, step: WhatIfStep) -> dict:
    """What the student may see of a step. Before they predict: the change and
    its records, and their design as it stood. Never the probes, the rejected
    probes or the hidden replay: those say where it breaks."""
    all_steps = runs.steps_of(db, seq)
    before = runs.design_before(seq, all_steps, step.step_index)
    try:
        erd_before = erd_view.build(before["xml"] or "", before["canonical"])
    except ValueError:
        erd_before = None
    predicted = step.status != "predict"
    if step.kind == "migration":
        return _migration_payload(seq, step, before, erd_before, all_steps)
    replay = store.loads(step.replay_before_json) or {}
    feedback = store.loads(step.prediction_feedback_json) or {}
    return {
        **_step_brief(step),
        "scenario": store.loads(step.scenario_json, {}),
        "records": store.loads(step.records_json, []),
        # Every record already in the tables before this change (the brief's and
        # earlier changes'), so a replay can name them, not just number them.
        "earlier_records": runs.records_so_far(seq, all_steps, step.step_index - 1),
        "rubric_status": step.rubric_status,
        "test_attempts": step.test_attempts,
        "can_move_on": run_policy.can_move_on(_policy_view(step)),
        "before": {"erd": erd_before, "schema_sql": before["schema_sql"], "xml": before["xml"],
                   "state": before["state"] or {"tables": []}},
        "hint_level": seq.hint_level,
        "prediction": store.loads(step.prediction_json) if predicted else None,
        "revealed": {
            "outcomes": replay.get("outcomes") or [],
            "state": replay.get("state"),
            "consistency": feedback.get("consistency"),
            "breaks": feedback.get("breaks") or [],
            "scorecard": feedback.get("scorecard"),
            "pins": feedback.get("pins") or [],
        } if predicted else None,
        "draft": {"xml": step.erd_draft_xml or before["xml"],
                  "schema_sql": step.schema_after_sql or before["schema_sql"]},
        "submission": {
            "score": store.loads(step.score_json),
            "checks": store.loads(step.checks_json),
            "resolution": store.loads(step.resolution_json),
            "replay": _strip_hidden(store.loads(step.replay_after_json)),
            "rationale": step.rationale_text,
        } if step.submitted_xml else None,
    }


def _public_injections(step: WhatIfStep) -> list:
    """Which rows were bad, and how: never the generator's explanation."""
    return [{"id": i["id"], "kind": i["kind"], "row_keys": i.get("row_keys") or [], "markers": i.get("markers") or []}
            for i in store.loads(step.injections_json, [])]


def _migration_payload(seq: WhatIfSequence, step: WhatIfStep, before: dict, erd_before, all_steps: list) -> dict:
    found = step.status != "predict"
    meta = store.loads(step.replay_before_json) or {}
    runs_ = store.loads(step.migration_result_json) or {}
    return {
        **_step_brief(step),
        "scenario": store.loads(step.scenario_json, {}),
        # The true records say what each bad row stood for: shown once found.
        "records": store.loads(step.records_json, []) if found else [],
        "earlier_records": runs.records_so_far(seq, all_steps, step.step_index - 1),
        "rubric_status": step.rubric_status,
        "test_attempts": step.test_attempts,
        "can_move_on": run_policy.can_move_on(_policy_view(step)),
        "before": {"erd": erd_before, "schema_sql": before["schema_sql"], "xml": before["xml"],
                   "state": meta.get("state") or before["state"] or {"tables": []}},
        "hint_level": seq.hint_level,
        "live": meta.get("live"),
        "find": {"selected": store.loads(step.find_prediction_json, []),
                 "score": store.loads(step.find_feedback_json),
                 "injections": _public_injections(step)} if found else None,
        "clean_sql": step.clean_sql or "",
        "migrate_sql": step.migrate_sql or "",
        "clean_run": _strip_hidden(runs_.get("clean")),
        "migrate_run": _strip_hidden(runs_.get("migrate")),
        "prediction": None,
        "revealed": None,
        "draft": {"xml": step.erd_draft_xml or before["xml"], "schema_sql": before["schema_sql"]},
        "submission": {
            "score": store.loads(step.score_json),
            "checks": store.loads(step.checks_json),
            "resolution": store.loads(step.resolution_json),
            "replay": None,
            "rationale": step.rationale_text,
        } if step.submitted_xml else None,
    }


def _kind_for(mix: str, step_index: int) -> str:
    """Which kind of scenario step ``step_index`` is. Dirty data needs a design
    that has been "in use", so a run never opens with it."""
    if mix == "change_only" or step_index == 1:
        return "change"
    if mix == "migration_only":
        return "migration"
    return "migration" if step_index % 2 == 0 else "change"


@router.post("/sequences/{sequence_id}/steps", status_code=status.HTTP_201_CREATED)
async def create_step(
    sequence_id: int,
    background: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """The next requirement change, written for this student's current design."""
    seq = _load(db, sequence_id, current_user, edit=True)
    all_steps = runs.steps_of(db, seq)
    if seq.stage == "implement":
        if not (store.loads(seq.baseline_result_json) or {}).get("passed"):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT,
                                detail="Your tables must hold the brief's data first.")
    elif seq.stage != "whatif":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This run is finished.")
    if all_steps and all_steps[-1].status not in runs.CLOSED:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Finish the current change first.")
    views = [_policy_view(s) for s in all_steps]
    if len(all_steps) >= seq.max_steps or run_policy.is_robust(views):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Time for the final round.")

    k = len(all_steps) + 1
    spec = await _ensure_site(db, seq)
    seq = _load(db, sequence_id, current_user, edit=True)
    all_steps = runs.steps_of(db, seq)
    question = db.query(ERDiagramQuestion).filter(ERDiagramQuestion.id == seq.er_diagram_question_id).first()
    before = runs.design_before(seq, all_steps, k)
    inputs = {
        "brief": question.problem_statement if question else "",
        "canonical": before["canonical"],
        "schema_sql": before["schema_sql"] or "",
        "prior_records": runs.records_so_far(seq, all_steps, k - 1),
        "history": runs.history_before(all_steps, k),
        "step_index": k,
        "guidance": "\n".join(x for x in (
            store.question_config(db, seq.er_diagram_question_id).guidance_text,
            run_policy.target_guidance(run_policy.next_targets(views, _earlier_blind_spots(db, seq)))) if x),
        "cache": store.loads(seq.mapping_cache_json, {}),
        "site": spec,
        "earlier_probes": [p for st in all_steps for p in store.loads(st.probes_json, [])],
    }
    kind = _kind_for(store.question_config(db, seq.er_diagram_question_id).scenario_mix, k)
    built = await implement.build(inputs["schema_sql"], inputs["canonical"])
    if not built["schema_ok"]:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Your current schema does not build.")
    db.commit()   # no pooled connection held across the LLM calls (HANDOFF §6.3.4)
    if kind == "migration":
        dirty_out = None
        try:
            dirty_out = await migration.generate_migration(state=built["state"], **inputs)
        except Exception as exc:
            logger.warning("whatif dirty-data generation failed sequence_id=%s: %s", sequence_id, exc)
        # Not enough bad rows the schema really accepts: an ordinary change instead.
        if dirty_out is not None:
            return _save_migration_step(db, background, sequence_id, current_user, k, dirty_out)
    try:
        out = await generator.generate_change(state=built["state"], **inputs)
    except SandboxError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    except Exception as exc:
        logger.warning("whatif step generation failed sequence_id=%s: %s", sequence_id, exc)
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY,
                            detail="Akela could not write a change just now. Try again.")

    seq = _load(db, sequence_id, current_user, edit=True)
    if len(runs.steps_of(db, seq)) != k - 1:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A change was already added.")
    step = WhatIfStep(
        sequence_id=seq.id, step_index=k, kind="change", status="predict",
        scenario_json=store.dumps(out["scenario"]),
        records_json=store.dumps(out["records"]),
        probes_json=store.dumps(out["probes"]),
        rejected_probes_json=store.dumps(out["rejected_probes"]),
        generation_meta_json=store.dumps({"attempts": out["attempts"], "handles_it": out["handles_it"],
                                          "repeated": out.get("repeated", False)}),
        replay_before_json=store.dumps({"outcomes": out["outcomes"], "all_outcomes": out["all_outcomes"],
                                        "state": out["state"]}),
        rubric_status="pending",
    )
    seq.stage = "whatif"
    seq.hint_level = 1
    seq.mapping_cache_json = store.dumps(out["cache"])
    db.add(step)
    db.commit()
    db.refresh(step)
    background.add_task(runs.prepare_rubric, step.id)
    return _step_payload(db, seq, step)


def _save_migration_step(db: Session, background: BackgroundTasks, sequence_id: int, user: User, k: int,
                         out: dict) -> dict:
    seq = _load(db, sequence_id, user, edit=True)
    if len(runs.steps_of(db, seq)) != k - 1:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A change was already added.")
    step = WhatIfStep(
        sequence_id=seq.id, step_index=k, kind="migration", status="predict",
        scenario_json=store.dumps(out["scenario"]),
        records_json=store.dumps(out["truths"]),
        injections_json=store.dumps(out["injections"]),
        rejected_injections_json=store.dumps(out["rejected_injections"]),
        generation_meta_json=store.dumps({"attempts": out["attempts"]}),
        replay_before_json=store.dumps({"live": out["live"], "state": out["state"]}),
        rubric_status="pending",
    )
    seq.stage = "whatif"
    seq.hint_level = 1
    seq.mapping_cache_json = store.dumps(out["cache"])
    db.add(step)
    db.commit()
    db.refresh(step)
    background.add_task(runs.prepare_rubric, step.id)
    return _step_payload(db, seq, step)


@router.get("/steps/{step_id}")
def get_step(step_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    seq, step = _load_step(db, step_id, current_user)
    return _step_payload(db, seq, step)


def _feedback(seq: WhatIfSequence, step: WhatIfStep, prediction_body: dict, all_steps: list) -> dict:
    replay = store.loads(step.replay_before_json) or {}
    before = runs.design_before(seq, all_steps, step.step_index)
    consistency = consistency_check(before["canonical"], replay.get("state") or {"tables": []})
    found = prediction.breaks(replay.get("outcomes") or [], store.loads(step.probes_json, []), consistency)
    card = prediction.score(prediction_body, replay.get("outcomes") or [], found)
    final = step.kind == "stress_test"
    return {
        "breaks": prediction.public(found),
        "scorecard": card,
        # The final round is on the student's own: no pins, no hints.
        "pins": [] if final else prediction.pins(found, card["missed"], level=seq.hint_level,
                                                 design=before["canonical"]),
        "consistency": consistency,
    }


@router.post("/steps/{step_id}/prediction")
def submit_prediction(
    step_id: int,
    body: PredictionBody,
    background: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Lock in the prediction, then reveal what the change actually did."""
    seq, step = _load_step(db, step_id, current_user, edit=True)
    if step.kind == "migration":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This step starts with finding the bad rows.")
    if step.status != "predict":
        return _step_payload(db, seq, step)        # already revealed: idempotent
    pred = body.model_dump()
    step.prediction_json = store.dumps(pred)
    step.prediction_feedback_json = store.dumps(_feedback(seq, step, pred, runs.steps_of(db, seq)))
    if step.kind == "stress_test":
        step.status = "complete"
        step.completed_at = datetime.now(timezone.utc)
        db.commit()
        _finish(db, seq, background)
    else:
        step.status = "revise"
        db.commit()
    return _step_payload(db, seq, step)


@router.post("/steps/{step_id}/hint")
def bigger_hint(step_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """The same pins, worded more specifically (hint levels 1-3)."""
    seq, step = _load_step(db, step_id, current_user, edit=True)
    if step.status == "predict":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Predict first.")
    if step.kind == "stress_test":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="The final round has no hints.")
    seq.hint_level = min(prediction.MAX_LEVEL, (seq.hint_level or 1) + 1)
    pred = store.loads(step.prediction_json, {}) or {}
    step.prediction_feedback_json = store.dumps(_feedback(seq, step, pred, runs.steps_of(db, seq)))
    db.commit()
    return _step_payload(db, seq, step)


@router.put("/steps/{step_id}/draft")
def save_step_draft(
    step_id: int,
    body: RevisionBody,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    seq, step = _load_step(db, step_id, current_user, edit=True)
    if body.xml:
        step.erd_draft_xml = body.xml
        step.erd_draft_revision = (step.erd_draft_revision or 0) + 1
    if body.schema_sql:
        step.schema_after_sql = body.schema_sql
    db.commit()
    return {"saved": True, "revision": step.erd_draft_revision}


def _try_inputs(db: Session, seq: WhatIfSequence, step: WhatIfStep, body: RevisionBody) -> dict:
    all_steps = runs.steps_of(db, seq)
    question = db.query(ERDiagramQuestion).filter(ERDiagramQuestion.id == seq.er_diagram_question_id).first()
    before = runs.design_before(seq, all_steps, step.step_index)
    return {
        "brief": question.problem_statement if question else "",
        "schema_sql": body.schema_sql,
        "xml": body.xml or None,
        "fallback_canonical": before["canonical"],
        "records": runs.records_so_far(seq, all_steps, step.step_index),
        "step_record_ids": {r["id"] for r in store.loads(step.records_json, [])},
        "probes": store.loads(step.probes_json, []),
        "cache": store.loads(seq.mapping_cache_json, {}),
        "step_index": step.step_index,
    }


@router.post("/steps/{step_id}/test")
async def test_step(
    step_id: int,
    body: RevisionBody,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Replay every record so far against a revision. As often as the student likes."""
    seq, step = _load_step(db, step_id, current_user, edit=True)
    if step.status == "predict":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Predict first.")
    spec = await _ensure_site(db, seq)
    seq, step = _load_step(db, step_id, current_user, edit=True)
    inputs = _try_inputs(db, seq, step, body)
    before = _before_consistency(seq, step, runs.steps_of(db, seq))
    db.commit()
    try:
        out = await step_logic.try_revision(**inputs)
    except SandboxError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    except Exception as exc:
        logger.warning("whatif test failed step_id=%s: %s", step_id, exc)
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY,
                            detail="Akela could not run the test. Try again.")
    seq, step = _load_step(db, step_id, current_user, edit=True)
    seq.mapping_cache_json = store.dumps(out["cache"])
    step.test_attempts = (step.test_attempts or 0) + 1
    if body.xml:
        step.erd_draft_xml = body.xml
    step.schema_after_sql = body.schema_sql
    result = out["result"]
    if result.get("schema_ok") and step.status not in runs.CLOSED:
        step.replay_after_json = store.dumps(_strip_hidden(result))
    db.commit()
    return {**_strip_hidden(result), "test_attempts": step.test_attempts,
            "resolution": step_logic.resolution(result, before_consistency=before),
            "site": _site_view(seq, step, runs.steps_of(db, seq), spec, result=result)}


def _sse(event: str, payload: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(payload, ensure_ascii=False, default=str)}\n\n"


def _save_submission(step_id: int, *, body: SubmissionBody, result: dict, structured: dict,
                     resolution: dict, cache: dict) -> None:
    """Persist a graded revision on a fresh session (the request's may be gone)."""
    db = SessionLocal()
    try:
        step = db.query(WhatIfStep).filter(WhatIfStep.id == step_id).first()
        seq = db.query(WhatIfSequence).filter(WhatIfSequence.id == step.sequence_id).first()
        step.submitted_xml = body.xml
        step.erd_draft_xml = body.xml
        step.schema_after_sql = body.schema_sql
        step.rationale_text = body.rationale.strip()
        step.score_json = store.dumps(structured.get("score"))
        step.checks_json = store.dumps(structured.get("checks"))
        step.canonical_erd_json = store.dumps(result.get("canonical"))
        step.replay_after_json = store.dumps({k: v for k, v in result.items() if k != "canonical"})
        step.consistency_json = store.dumps(result.get("consistency"))
        step.resolution_json = store.dumps(resolution)
        if resolution.get("resolved"):
            step.status = "complete"
            step.completed_at = datetime.now(timezone.utc)
        seq.mapping_cache_json = store.dumps(cache)
        db.commit()
    finally:
        db.close()


@router.post("/steps/{step_id}/submission")
async def submit_step(
    step_id: int,
    body: SubmissionBody,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Grade a revision: the tables (every record so far) and the diagram (the
    full grader, against the base rubric plus this run's additions, extras not
    charged). Streams progress, then a ``result`` event.

    Like the ERD submit, nothing holds a pooled connection while the LLM works:
    every read happens before the stream starts, and the write after grading
    opens its own short session.
    """
    seq, step = _load_step(db, step_id, current_user, edit=True)
    if step.status in ("predict", "complete", "unresolved"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT,
                            detail="Predict first." if step.status == "predict" else "This change is closed.")
    if not body.xml.strip():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Submit your diagram from the editor.")
    question = db.query(ERDiagramQuestion).filter(ERDiagramQuestion.id == seq.er_diagram_question_id).first()
    k, step_pk, seq_pk, rubric_ready = step.step_index, step.id, seq.id, step.rubric_status == "ready"
    question_id = seq.er_diagram_question_id
    all_steps = runs.steps_of(db, seq)
    problem = step_logic.brief_with_changes(question.problem_statement if question else "",
                                            runs.changes_so_far(all_steps, k))
    difficulty = question.difficulty_label if question else "Medium"
    inputs = _try_inputs(db, seq, step, body)
    before = _before_consistency(seq, step, all_steps)
    db.commit()

    async def gen():
        yield _sse("status", {"phase": "testing", "message": "Replaying every record against your tables"})
        try:
            tried = await step_logic.try_revision(**inputs)
        except Exception as exc:
            logger.warning("whatif submit test failed step_id=%s: %s", step_pk, exc)
            yield _sse("error", {"detail": "Akela could not test your tables. Try again."})
            return
        result = tried["result"]
        if not result.get("schema_ok") or result.get("xml_error"):
            yield _sse("error", {"detail": "Your schema does not build." if not result.get("schema_ok")
                                 else "Your diagram could not be read. Export it again from the editor."})
            return

        if not rubric_ready:
            yield _sse("status", {"phase": "rubric", "message": "Preparing the checks for this change"})
            await runs.prepare_rubric(step_pk)

        rdb = SessionLocal()
        try:
            fresh = runs.steps_of(rdb, rdb.query(WhatIfSequence).filter(WhatIfSequence.id == seq_pk).first())
            q = rdb.query(ERDiagramQuestion).filter(ERDiagramQuestion.id == question_id).first()
            rubric = runs.rubric_for(q, fresh, k)
            delta_ids = delta_check_ids(runs.deltas(fresh, k), k)
        finally:
            rdb.close()

        yield _sse("status", {"phase": "grading", "message": "Grading your diagram"})
        from app.services.erd_tutor import runner as erd_runner
        try:
            async with _erd_grade_semaphore():
                done = await _drain_erd_stream_for_done(erd_runner.stream_er_submission_grading(
                    question_id=question_id, problem_statement=problem,
                    difficulty_label=difficulty, rubric_json=json.dumps(rubric),
                    submission_xml_text=body.xml, submission_description=body.rationale,
                    charge_extras=False))
        except Exception as exc:
            logger.warning("whatif grading failed step_id=%s: %s", step_pk, exc)
            done = None
        if not done:
            yield _sse("error", {"detail": "Grading did not finish. Your work is saved; submit again."})
            return
        structured = done.get("structured_output") or {}
        resolution = step_logic.resolution(result, before_consistency=before)
        resolution["advisory"] = step_logic.advisory(structured.get("checks"), delta_ids)
        await asyncio.to_thread(_save_submission, step_pk, body=body, result=result, structured=structured,
                                resolution=resolution, cache=tried["cache"])
        yield _sse("result", {"score": structured.get("score"), "checks": structured.get("checks"),
                              "student_message": structured.get("student_message"),
                              "resolution": resolution, "replay": _strip_hidden(result)})
        yield _sse("done", {"resolved": resolution["resolved"]})

    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


# ---------------------------------------------------------------------------
# Dirty-data steps: find -> clean -> redesign -> load
# ---------------------------------------------------------------------------

class FoundRow(BaseModel):
    table: str = Field(max_length=200)
    row_key: str = Field(max_length=500)
    tag: Optional[str] = Field(default=None, max_length=40)


class FindBody(BaseModel):
    rows: List[FoundRow] = Field(default_factory=list, max_length=60)


class CleanBody(BaseModel):
    clean_sql: str = Field(default="", max_length=MAX_SCRIPT_CHARS)


class MigrateBody(CleanBody):
    migrate_sql: str = Field(default="", max_length=MAX_SCRIPT_CHARS)
    xml: str = Field(default="", max_length=MAX_ER_XML_CHARS)


class MigrationSubmissionBody(MigrateBody):
    rationale: str = Field(min_length=1, max_length=MAX_RATIONALE_CHARS)


def _migration_step(db: Session, step_id: int, user: User) -> tuple:
    seq, step = _load_step(db, step_id, user, edit=True)
    if step.kind != "migration":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Not a dirty-data step.")
    return seq, step


@router.post("/steps/{step_id}/find")
def find_bad_rows(step_id: int, body: FindBody, db: Session = Depends(get_db),
                  current_user: User = Depends(get_current_user)):
    """Lock in which rows look wrong, then show which really were."""
    seq, step = _migration_step(db, step_id, current_user)
    if step.status == "predict":
        selected = [r.model_dump() for r in body.rows]
        step.find_prediction_json = store.dumps(selected)
        step.find_feedback_json = store.dumps(dirty.find_score(selected, store.loads(step.injections_json, [])))
        step.status = "revise"
        db.commit()
    return _step_payload(db, seq, step)


def _dry_inputs(db: Session, seq: WhatIfSequence, step: WhatIfStep) -> dict:
    all_steps = runs.steps_of(db, seq)
    question = db.query(ERDiagramQuestion).filter(ERDiagramQuestion.id == seq.er_diagram_question_id).first()
    before = runs.design_before(seq, all_steps, step.step_index)
    return {
        "brief": question.problem_statement if question else "",
        "schema_sql": before["schema_sql"] or "",
        "prior_records": runs.records_so_far(seq, all_steps, step.step_index - 1),
        "injections": store.loads(step.injections_json, []),
        "step_index": step.step_index,
        "fallback_canonical": before["canonical"],
        "cache": store.loads(seq.mapping_cache_json, {}),
    }


async def _dry(db: Session, step_id: int, user: User, *, stage: str, clean_sql: str, migrate_sql: str = "",
               xml: str = "") -> dict:
    seq, step = _migration_step(db, step_id, user)
    if step.status == "predict":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Find the bad rows first.")
    inputs = _dry_inputs(db, seq, step)
    db.commit()
    try:
        out = await migration.dry_run(stage=stage, clean_sql=clean_sql, migrate_sql=migrate_sql, xml=xml or None,
                                      **inputs)
    except SandboxError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    except Exception as exc:
        logger.warning("whatif dry run failed step_id=%s: %s", step_id, exc)
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail="Akela could not run it. Try again.")
    seq, step = _migration_step(db, step_id, user)
    seq.mapping_cache_json = store.dumps(out["cache"])
    results = store.loads(step.migration_result_json, {}) or {}
    results[stage] = {k: v for k, v in out["result"].items() if k != "canonical"}
    step.migration_result_json = store.dumps(results)
    step.clean_sql = clean_sql
    if stage == "migrate":
        step.migrate_sql = migrate_sql
        step.test_attempts = (step.test_attempts or 0) + 1
        if xml:
            step.erd_draft_xml = xml
    db.commit()
    return _strip_hidden(out["result"])


@router.post("/steps/{step_id}/clean-dry-run")
async def clean_dry_run(step_id: int, body: CleanBody, db: Session = Depends(get_db),
                        current_user: User = Depends(get_current_user)):
    return await _dry(db, step_id, current_user, stage="clean", clean_sql=body.clean_sql)


@router.post("/steps/{step_id}/migrate-dry-run")
async def migrate_dry_run(step_id: int, body: MigrateBody, db: Session = Depends(get_db),
                          current_user: User = Depends(get_current_user)):
    return await _dry(db, step_id, current_user, stage="migrate", clean_sql=body.clean_sql,
                      migrate_sql=body.migrate_sql, xml=body.xml)


def _save_migration_submission(step_id: int, *, body: MigrationSubmissionBody, result: dict, structured: dict,
                               resolution: dict, cache: dict) -> None:
    db = SessionLocal()
    try:
        step = db.query(WhatIfStep).filter(WhatIfStep.id == step_id).first()
        seq = db.query(WhatIfSequence).filter(WhatIfSequence.id == step.sequence_id).first()
        step.submitted_xml = body.xml
        step.erd_draft_xml = body.xml
        step.clean_sql = body.clean_sql
        step.migrate_sql = body.migrate_sql
        # Later steps rebuild from the schema the migration produced.
        step.schema_after_sql = result.get("ddl")
        step.rationale_text = body.rationale.strip()
        step.score_json = store.dumps(structured.get("score"))
        step.checks_json = store.dumps(structured.get("checks"))
        step.canonical_erd_json = store.dumps(result.get("canonical"))
        step.replay_after_json = store.dumps({"state": result.get("state"), "consistency": result.get("consistency")})
        step.consistency_json = store.dumps(result.get("consistency"))
        step.resolution_json = store.dumps(resolution)
        results = store.loads(step.migration_result_json, {}) or {}
        results["migrate"] = {k: v for k, v in result.items() if k != "canonical"}
        step.migration_result_json = store.dumps(results)
        if resolution.get("resolved"):
            step.status = "complete"
            step.completed_at = datetime.now(timezone.utc)
        seq.mapping_cache_json = store.dumps(cache)
        db.commit()
    finally:
        db.close()


@router.post("/steps/{step_id}/migration-submission")
async def submit_migration_step(step_id: int, body: MigrationSubmissionBody, db: Session = Depends(get_db),
                                current_user: User = Depends(get_current_user)):
    """Grade a dirty-data step: the clean-up and migration on a fresh live build
    (all four checks), and the revised diagram with the full grader. Streams
    progress, then ``result``."""
    seq, step = _migration_step(db, step_id, current_user)
    if step.status != "revise":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT,
                            detail="Find the bad rows first." if step.status == "predict" else "This step is closed.")
    if not body.xml.strip():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Submit your diagram from the editor.")
    question = db.query(ERDiagramQuestion).filter(ERDiagramQuestion.id == seq.er_diagram_question_id).first()
    k, step_pk, seq_pk, rubric_ready = step.step_index, step.id, seq.id, step.rubric_status == "ready"
    question_id = seq.er_diagram_question_id
    problem = step_logic.brief_with_changes(question.problem_statement if question else "",
                                            runs.changes_so_far(runs.steps_of(db, seq), k))
    difficulty = question.difficulty_label if question else "Medium"
    inputs = _dry_inputs(db, seq, step)
    before = _before_consistency(seq, step, runs.steps_of(db, seq))
    db.commit()

    async def gen():
        yield _sse("status", {"phase": "testing", "message": "Running your clean-up and migration on the live data"})
        try:
            out = await migration.dry_run(stage="migrate", clean_sql=body.clean_sql, migrate_sql=body.migrate_sql,
                                          xml=body.xml, **inputs)
        except Exception as exc:
            logger.warning("whatif migration submit failed step_id=%s: %s", step_pk, exc)
            yield _sse("error", {"detail": "Akela could not run your scripts. Try again."})
            return
        result = out["result"]
        if not result.get("scripts_ok") or result.get("xml_error"):
            yield _sse("error", {"detail": "Your scripts stop with an error." if not result.get("scripts_ok")
                                 else "Your diagram could not be read. Export it again from the editor."})
            return
        if not rubric_ready:
            yield _sse("status", {"phase": "rubric", "message": "Preparing the checks for this change"})
            await runs.prepare_rubric(step_pk)
        rdb = SessionLocal()
        try:
            fresh = runs.steps_of(rdb, rdb.query(WhatIfSequence).filter(WhatIfSequence.id == seq_pk).first())
            q = rdb.query(ERDiagramQuestion).filter(ERDiagramQuestion.id == question_id).first()
            rubric = runs.rubric_for(q, fresh, k)
            delta_ids = delta_check_ids(runs.deltas(fresh, k), k)
        finally:
            rdb.close()
        yield _sse("status", {"phase": "grading", "message": "Grading your diagram"})
        from app.services.erd_tutor import runner as erd_runner
        try:
            async with _erd_grade_semaphore():
                done = await _drain_erd_stream_for_done(erd_runner.stream_er_submission_grading(
                    question_id=question_id, problem_statement=problem, difficulty_label=difficulty,
                    rubric_json=json.dumps(rubric), submission_xml_text=body.xml,
                    submission_description=body.rationale, charge_extras=False))
        except Exception as exc:
            logger.warning("whatif migration grading failed step_id=%s: %s", step_pk, exc)
            done = None
        if not done:
            yield _sse("error", {"detail": "Grading did not finish. Your work is saved; submit again."})
            return
        structured = done.get("structured_output") or {}
        resolution = step_logic.resolution({"records_fit": True, "consistency": result.get("consistency")},
                                           before_consistency=before, migration_checks=result.get("checks"))
        resolution["advisory"] = step_logic.advisory(structured.get("checks"), delta_ids)
        await asyncio.to_thread(_save_migration_submission, step_pk, body=body, result=result,
                                structured=structured, resolution=resolution, cache=out["cache"])
        yield _sse("result", {"score": structured.get("score"), "checks": structured.get("checks"),
                              "resolution": resolution,
                              "migration": {k: v for k, v in result.items() if k != "canonical"}})
        yield _sse("done", {"resolved": resolution["resolved"]})

    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


# ---------------------------------------------------------------------------
# The live site: a season's headlines, played onto the site the tables power
# ---------------------------------------------------------------------------

class CallBody(BaseModel):
    record_id: str = Field(max_length=40)
    call: Literal["fits", "breaks"]


class ClueBody(BaseModel):
    record_id: str = Field(max_length=60)


class FixBody(RevisionBody):
    rationale: str = Field(min_length=1, max_length=MAX_RATIONALE_CHARS)


class MigrationFixBody(MigrateBody):
    rationale: str = Field(min_length=1, max_length=MAX_RATIONALE_CHARS)


async def _ensure_site(db: Session, seq: WhatIfSequence) -> dict:
    """The run's site spec, generated on first need: a run started before the
    site existed gets one the first time it is opened."""
    spec = store.loads(seq.site_json)
    if spec:
        return spec
    question = db.query(ERDiagramQuestion).filter(ERDiagramQuestion.id == seq.er_diagram_question_id).first()
    brief = question.problem_statement if question else ""
    records = store.loads(seq.baseline_records_json, [])
    seq_id = seq.id
    db.commit()       # no pooled connection held across the LLM call (HANDOFF §6.3.4)
    spec = await live_site.generate_site(brief=brief, records=records)
    fresh = db.query(WhatIfSequence).filter(WhatIfSequence.id == seq_id).first()
    if not fresh.site_json:
        fresh.site_json = store.dumps(spec)
        db.commit()
    return store.loads(fresh.site_json)


def _mapping_entries(seq: WhatIfSequence, state: Optional[dict], purpose: str) -> dict:
    cache = store.loads(seq.mapping_cache_json, {}) or {}
    return ((cache.get(schema_key(state or {})) or {}).get(purpose)) or {}


def _calls(step: WhatIfStep) -> dict:
    return dict((store.loads(step.prediction_json) or {}).get("records") or {})


def _ticker(step: WhatIfStep) -> list:
    """The season's headlines in order, each with the student's call and, once
    called, what the tables did with it."""
    if step.kind == "migration":
        return []
    by_id = {o["record_id"]: o for o in (store.loads(step.replay_before_json) or {}).get("outcomes") or []}
    calls = _calls(step)
    out = []
    for r in store.loads(step.records_json, []):
        call = calls.get(r["id"])
        o = by_id.get(r["id"]) if call else None
        actual = None if o is None or o.get("outcome") in live_site.SKIPPED else ("breaks" if o.get("real") else "fits")
        out.append({"record_id": r["id"], "headline": live_site.headline_of(r), "call": call, "actual": actual,
                    "correct": None if actual is None else call == actual,
                    "label": live_site.status_of(o)[2] if o else ""})
    return out


def _before_consistency(seq: WhatIfSequence, step: WhatIfStep, all_steps: list) -> dict:
    """How the diagram and the tables disagreed when the season began."""
    before = runs.design_before(seq, all_steps, step.step_index)
    meta = store.loads(step.replay_before_json) or {}
    state = (meta.get("state") if step.kind == "migration" else before["state"] or meta.get("state")) or {"tables": []}
    return consistency_check(before["canonical"], state)


def _site_view(seq: WhatIfSequence, step: WhatIfStep, all_steps: list, spec: dict, *,
               result: Optional[dict] = None) -> dict:
    """The step's site: from ``result`` (a replay just run), else the latest one
    stored, else the season as generated."""
    if step.kind == "migration":
        return {**_audit_site(seq, step, all_steps, spec), "ticker": []}
    k = step.step_index
    replay = store.loads(step.replay_before_json) or {}
    latest = result or (store.loads(step.replay_after_json) if step.status != "predict" else None)
    source = latest if latest and latest.get("schema_ok", True) and latest.get("outcomes") else None
    outcomes = (source or {}).get("outcomes") or replay.get("all_outcomes") or []
    state = (source or {}).get("state") or replay.get("state") or {}
    canonical = (source or {}).get("canonical") or runs.design_before(seq, all_steps, k)["canonical"]
    links = ((source or {}).get("consistency") or consistency_check(canonical, state)).get("links")
    view = live_site.render(spec, runs.records_so_far(seq, all_steps, k), outcomes,
                            season_ids={r["id"] for r in store.loads(step.records_json, [])},
                            revealed=set(_calls(step)) if step.status == "predict" else None,
                            mapping=_mapping_entries(seq, state, f"upto{k}"), links=links)
    return {**view, "ticker": _ticker(step)}


def _audit_site(seq: WhatIfSequence, step: WhatIfStep, all_steps: list, spec: dict) -> dict:
    """An audit season's site. Before Find, the bad rows look like any other
    entry (no headlines, no order to give them away); after it, they are glitches
    until a clean-up removes them; after a migration, every fact is shown as its
    verified readback finds it."""
    k = step.step_index
    meta = store.loads(step.replay_before_json) or {}
    results = store.loads(step.migration_result_json, {}) or {}
    injections = store.loads(step.injections_json, [])
    prior = runs.records_so_far(seq, all_steps, k - 1)
    state = meta.get("state") or {}
    mapping = _mapping_entries(seq, state, f"upto{k - 1}")
    outcomes = [{"record_id": r["id"], "outcome": "stored", "real": False, "unstorable_facts": [],
                 "rows": (mapping.get(r["id"]) or {}).get("rows") or []} for r in prior]
    found_stage = step.status != "predict"
    migrate, clean = results.get("migrate") or {}, results.get("clean") or {}
    records, extra = prior, {}
    every = {i["id"] for i in injections}
    if found_stage and migrate.get("scripts_ok") and migrate.get("found") is not None:
        records = prior + store.loads(step.records_json, [])
        extra["found"] = migrate["found"]
        left = set(migrate.get("left_ids") or [])
    elif found_stage and clean.get("scripts_ok") and "left_ids" in clean:
        left = set(clean["left_ids"])
    else:
        left = every
    links = consistency_check(runs.design_before(seq, all_steps, k)["canonical"], state).get("links")
    return live_site.render(spec, records, outcomes, injections=injections, reveal_injections=found_stage,
                            cleaned=every - left, live=meta.get("live"), mapping=mapping, links=links,
                            show_headlines=found_stage, **extra)


@router.get("/steps/{step_id}/site")
async def get_site(step_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    seq, step = _load_step(db, step_id, current_user)
    spec = await _ensure_site(db, seq)
    seq, step = _load_step(db, step_id, current_user)
    return _site_view(seq, step, runs.steps_of(db, seq), spec)


@router.post("/steps/{step_id}/call")
async def make_call(step_id: int, body: CallBody, background: BackgroundTasks, db: Session = Depends(get_db),
                    current_user: User = Depends(get_current_user)):
    """One headline: the student calls it (handles it / breaks it), then sees
    what the tables did. Once every headline is called, the season's incidents
    open. A call already made is never changed."""
    seq, step = _load_step(db, step_id, current_user, edit=True)
    if step.kind == "migration":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This season starts with finding the bad data.")
    ids = [r["id"] for r in store.loads(step.records_json, [])]
    if body.record_id not in ids:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No such headline.")
    pred = store.loads(step.prediction_json) or {}
    calls = dict(pred.get("records") or {})
    if step.status == "predict" and body.record_id not in calls:
        calls[body.record_id] = body.call
        pred = {"records": calls, "markers": pred.get("markers") or [], "reason": pred.get("reason") or ""}
        step.prediction_json = store.dumps(pred)
        if all(i in calls for i in ids):
            step.prediction_feedback_json = store.dumps(_feedback(seq, step, pred, runs.steps_of(db, seq)))
            if step.kind == "stress_test":
                step.status = "complete"
                step.completed_at = datetime.now(timezone.utc)
                db.commit()
                _finish(db, seq, background)
            else:
                step.status = "revise"
        db.commit()
    spec = await _ensure_site(db, seq)
    seq, step = _load_step(db, step_id, current_user)
    view = _site_view(seq, step, runs.steps_of(db, seq), spec)
    return {"call": next(t for t in view["ticker"] if t["record_id"] == body.record_id),
            "site": view, "step": _step_payload(db, seq, step)}


def _break_for(seq: WhatIfSequence, step: WhatIfStep, all_steps: list, record_id: str, design: dict) -> Optional[dict]:
    """The break a record belongs to: the season's own (prediction.breaks), or,
    for an earlier record a revision broke, one built from the latest replay."""
    replay = store.loads(step.replay_before_json) or {}
    consistency = consistency_check(design, replay.get("state") or {"tables": []})
    found = prediction.breaks(replay.get("outcomes") or [], store.loads(step.probes_json, []), consistency)
    hit = next((b for b in found if record_id in b["record_ids"]), None)
    if hit:
        return hit
    latest = store.loads(step.replay_after_json) or {}
    o = next((x for x in latest.get("outcomes") or [] if x.get("record_id") == record_id and x.get("real")), None)
    if o is None:
        return None
    table = o.get("table") or next((r.get("table") for r in reversed(o.get("rows") or []) if r.get("table")), None)
    return {"kind": o["outcome"], "erd_ids": [], "tables": [table] if table else [],
            "columns": [f"{table}.{c}" for c in o.get("columns") or []] if table else [],
            "record_ids": [record_id], "probe": None, "outcome": o}


@router.post("/steps/{step_id}/clue")
def give_clue(step_id: int, body: ClueBody, db: Session = Depends(get_db),
              current_user: User = Depends(get_current_user)):
    """A clue for one incident, one level more specific each time (1-3). The
    text is a template (prediction._text): it can point, never state the fix."""
    seq, step = _load_step(db, step_id, current_user, edit=True)
    if step.kind == "stress_test":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="The final season has no clues.")
    if step.kind == "migration":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Clues are for headline incidents.")
    if step.status == "predict":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Call every headline first.")
    all_steps = runs.steps_of(db, seq)
    design = runs.design_before(seq, all_steps, step.step_index)["canonical"]
    b = _break_for(seq, step, all_steps, body.record_id, design)
    if b is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Nothing broke there.")
    feedback = store.loads(step.prediction_feedback_json) or {}
    clues = dict(feedback.get("clues") or {})
    level = min(prediction.MAX_LEVEL, int(clues.get(body.record_id, 0)) + 1)
    clues[body.record_id] = level
    feedback["clues"] = clues
    step.prediction_feedback_json = store.dumps(feedback)
    seq.hint_level = max(seq.hint_level or 1, level)
    db.commit()
    return {"record_id": body.record_id, "level": level, "max_level": prediction.MAX_LEVEL,
            "text": prediction._text(b, level, design)}


@router.post("/steps/{step_id}/fix")
async def fix_step(step_id: int, body: FixBody, db: Session = Depends(get_db),
                   current_user: User = Depends(get_current_user)):
    """Replay the season against a revision and, when it holds, close it.

    Decided by execution alone (steps.resolution): every record so far is
    stored, and the revision added no ERD/SQL disagreement. No model grades the
    diagram here; the AI rubric's notes come in the run's report. Every attempt
    is saved as the step's latest revision, so a season left unresolved still
    hands its latest design to the next one.
    """
    seq, step = _load_step(db, step_id, current_user, edit=True)
    if step.kind == "migration":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Finish an audit season with its migration.")
    if step.status == "predict":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Call every headline first.")
    if step.status in runs.CLOSED:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This season is closed.")
    spec = await _ensure_site(db, seq)
    seq, step = _load_step(db, step_id, current_user, edit=True)
    all_steps = runs.steps_of(db, seq)
    xml = body.xml if body.xml.strip() else (step.erd_draft_xml or runs.design_before(
        seq, all_steps, step.step_index)["xml"] or "")
    inputs = _try_inputs(db, seq, step, RevisionBody(xml=xml, schema_sql=body.schema_sql))
    before = _before_consistency(seq, step, all_steps)
    db.commit()
    try:
        out = await step_logic.try_revision(**inputs)
    except SandboxError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    except Exception as exc:
        logger.warning("whatif fix failed step_id=%s: %s", step_id, exc)
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail="Akela could not replay the season. Try again.")
    result = out["result"]
    if not result.get("schema_ok"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Your schema does not build.")
    if result.get("xml_error"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                            detail="Your diagram could not be read. Export it again from the editor.")
    res = step_logic.resolution(result, before_consistency=before)

    seq, step = _load_step(db, step_id, current_user, edit=True)
    seq.mapping_cache_json = store.dumps(out["cache"])
    step.test_attempts = (step.test_attempts or 0) + 1
    step.erd_draft_xml = xml
    step.submitted_xml = xml
    step.schema_after_sql = body.schema_sql
    step.rationale_text = body.rationale.strip()
    step.canonical_erd_json = store.dumps(result.get("canonical"))
    step.replay_after_json = store.dumps(_strip_hidden(result))
    step.consistency_json = store.dumps(result.get("consistency"))
    step.resolution_json = store.dumps(res)
    if res["resolved"]:
        step.status = "complete"
        step.completed_at = datetime.now(timezone.utc)
    db.commit()
    all_steps = runs.steps_of(db, seq)
    return {"resolution": res, "replay": _strip_hidden(result),
            "site": _site_view(seq, step, all_steps, spec, result=result), "step": _step_payload(db, seq, step)}


@router.post("/steps/{step_id}/migration-fix")
async def fix_migration_step(step_id: int, body: MigrationFixBody, db: Session = Depends(get_db),
                             current_user: User = Depends(get_current_user)):
    """Close an audit season: the clean-up and migration on a fresh live build,
    judged by its four checks and the ERD/SQL agreement. No model grades it."""
    seq, step = _migration_step(db, step_id, current_user)
    if step.status != "revise":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT,
                            detail="Find the bad data first." if step.status == "predict" else "This season is closed.")
    spec = await _ensure_site(db, seq)
    seq, step = _migration_step(db, step_id, current_user)
    all_steps = runs.steps_of(db, seq)
    xml = body.xml if body.xml.strip() else (step.erd_draft_xml or runs.design_before(
        seq, all_steps, step.step_index)["xml"] or "")
    inputs = _dry_inputs(db, seq, step)
    before = _before_consistency(seq, step, all_steps)
    step_pk = step.id
    db.commit()
    try:
        out = await migration.dry_run(stage="migrate", clean_sql=body.clean_sql, migrate_sql=body.migrate_sql,
                                      xml=xml or None, **inputs)
    except SandboxError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    except Exception as exc:
        logger.warning("whatif migration fix failed step_id=%s: %s", step_id, exc)
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail="Akela could not run it. Try again.")
    result = out["result"]
    if not result.get("scripts_ok"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Your scripts stop with an error.")
    if result.get("xml_error"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                            detail="Your diagram could not be read. Export it again from the editor.")
    res = step_logic.resolution({"records_fit": True, "consistency": result.get("consistency")},
                                before_consistency=before, migration_checks=result.get("checks"))
    await asyncio.to_thread(_save_migration_submission, step_pk, body=body.model_copy(update={"xml": xml}),
                            result=result, structured={}, resolution=res, cache=out["cache"])
    seq, step = _migration_step(db, step_id, current_user)
    return {"resolution": res, "migration": _strip_hidden(result),
            "site": _site_view(seq, step, runs.steps_of(db, seq), spec), "step": _step_payload(db, seq, step)}


# ---------------------------------------------------------------------------
# Ending a run: move on, the final round, the report
# ---------------------------------------------------------------------------

def _policy_view(step: WhatIfStep) -> dict:
    """A step as run_policy reads it."""
    feedback = store.loads(step.prediction_feedback_json) or {}
    meta = store.loads(step.generation_meta_json) or {}
    return {
        "id": step.id, "kind": step.kind, "status": step.status, "test_attempts": step.test_attempts or 0,
        "handles_it": bool(meta.get("handles_it")),
        "breaks": feedback.get("breaks") or [],
        "scorecard": feedback.get("scorecard"),
        "injections": [{"id": i["id"], "kind": i["kind"]} for i in store.loads(step.injections_json, [])],
        "find_score": store.loads(step.find_feedback_json),
    }


def _views(db: Session, seq: WhatIfSequence) -> list:
    return [_policy_view(s) for s in runs.steps_of(db, seq)]


def _earlier_blind_spots(db: Session, seq: WhatIfSequence) -> list:
    """Categories this student missed most in earlier runs on this question."""
    out = []
    for other in store.sequences_for(db, user_id=seq.user_id, question_id=seq.er_diagram_question_id):
        if other.id != seq.id:
            out += [b["category"] for b in store.loads(other.blind_spots_json, []) if b.get("missed")]
    return list(dict.fromkeys(out))


@router.post("/steps/{step_id}/move-on")
def move_on(step_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Leave a change unresolved after enough tries. No answer is shown."""
    seq, step = _load_step(db, step_id, current_user, edit=True)
    if not run_policy.can_move_on(_policy_view(step)):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT,
                            detail=f"Test your revision at least {run_policy.MOVE_ON_AFTER} times first.")
    step.status = "unresolved"
    step.completed_at = datetime.now(timezone.utc)
    db.commit()
    return _step_payload(db, seq, step)


FINAL_GUIDANCE = (
    "FINAL ROUND. Write 4 to 6 records: some the design should already handle after this run's changes, and "
    "two or three that test a weakness not yet covered. The student predicts every record with no help, so the "
    "records must be clear on their own.")


@router.post("/sequences/{sequence_id}/stress-test", status_code=status.HTTP_201_CREATED)
async def start_final_round(
    sequence_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """The final round: one combined batch against the final design, predicted
    with no hints and no tutor, then run."""
    seq = _load(db, sequence_id, current_user, edit=True)
    views = _views(db, seq)
    if seq.stage != "whatif" or not run_policy.ready_for_final(views, seq.max_steps):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Finish the guided changes first.")
    all_steps = runs.steps_of(db, seq)
    k = len(all_steps) + 1
    question = db.query(ERDiagramQuestion).filter(ERDiagramQuestion.id == seq.er_diagram_question_id).first()
    before = runs.design_before(seq, all_steps, k)
    config = store.question_config(db, seq.er_diagram_question_id)
    targets = run_policy.next_targets(views, _earlier_blind_spots(db, seq))
    spec = await _ensure_site(db, seq)
    seq = _load(db, sequence_id, current_user, edit=True)
    inputs = {
        "brief": question.problem_statement if question else "",
        "canonical": before["canonical"],
        "schema_sql": before["schema_sql"] or "",
        "prior_records": runs.records_so_far(seq, all_steps, k - 1),
        "history": runs.history_before(all_steps, k),
        "step_index": k,
        "guidance": "\n".join(x for x in (config.guidance_text, FINAL_GUIDANCE,
                                           run_policy.target_guidance(targets)) if x),
        "cache": store.loads(seq.mapping_cache_json, {}),
        "site": spec,
        "earlier_probes": [p for st in all_steps for p in store.loads(st.probes_json, [])],
    }
    built = await implement.build(inputs["schema_sql"], inputs["canonical"])
    if not built["schema_ok"]:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Your current schema does not build.")
    db.commit()
    try:
        out = await generator.generate_change(state=built["state"], min_records=4, max_records=6, **inputs)
    except Exception as exc:
        logger.warning("whatif final round generation failed sequence_id=%s: %s", sequence_id, exc)
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY,
                            detail="Akela could not write the final round just now. Try again.")
    seq = _load(db, sequence_id, current_user, edit=True)
    if any(s.kind == "stress_test" for s in runs.steps_of(db, seq)):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="The final round already started.")
    step = WhatIfStep(
        sequence_id=seq.id, step_index=k, kind="stress_test", status="predict",
        scenario_json=store.dumps({**out["scenario"], "title": out["scenario"]["title"] or "Final round"}),
        records_json=store.dumps(out["records"]),
        probes_json=store.dumps(out["probes"]),
        rejected_probes_json=store.dumps(out["rejected_probes"]),
        generation_meta_json=store.dumps({"attempts": out["attempts"], "handles_it": out["handles_it"],
                                          "targets": targets[:3]}),
        replay_before_json=store.dumps({"outcomes": out["outcomes"], "all_outcomes": out["all_outcomes"],
                                        "state": out["state"]}),
        rubric_status="failed",       # graded on its prediction, not on a revision
    )
    seq.mapping_cache_json = store.dumps(out["cache"])
    db.add(step)
    db.commit()
    db.refresh(step)
    return _step_payload(db, seq, step)


def _finish(db: Session, seq: WhatIfSequence, background: Optional[BackgroundTasks] = None) -> None:
    """End the run and freeze its report. The AI grader's review of the final
    diagram (advisory notes, runs.design_review) is added to it afterwards, in
    the background: the student sees the report at once, and the notes when
    they arrive."""
    views = _views(db, seq)
    seq.stage = "completed"
    seq.outcome = run_policy.outcome(views)
    seq.blind_spots_json = store.dumps(run_policy.blind_spots(views))
    seq.completed_at = datetime.now(timezone.utc)
    report = _report(db, seq)
    report["design_review"] = {"status": "pending" if background is not None else "skipped"}
    seq.report_json = store.dumps(report)
    db.commit()
    if background is not None:
        background.add_task(runs.design_review, seq.id)


def _version(label: str, xml: Optional[str], canonical: dict, state: Optional[dict], **extra) -> dict:
    try:
        erd = erd_view.build(xml or "", canonical or {})
    except ValueError:
        erd = None
    return {"label": label, "erd": erd, "state": state or {"tables": []}, **extra}


def _season_label(step: WhatIfStep) -> str:
    if step.kind == "stress_test":
        return "Final season"
    return f"Season {step.step_index}" + (" · Audit" if step.kind == "migration" else "")


_incidents = runs.incidents_of
_clues = runs.clues_of


def _report(db: Session, seq: WhatIfSequence) -> dict:
    all_steps = runs.steps_of(db, seq)
    views = {v["id"]: v for v in _views(db, seq)}
    baseline = store.loads(seq.baseline_result_json) or {}
    versions = [_version("Your first design", seq.base_xml, store.loads(seq.base_canonical_json, {}),
                         baseline.get("state"), step_index=0, schema_sql=seq.schema_sql)]
    steps, series = [], []
    for s in all_steps:
        view = views[s.id]
        scenario = store.loads(s.scenario_json, {}) or {}
        acc = run_policy.accuracy(view)
        label = _season_label(s)
        steps.append({"step_index": s.step_index, "kind": s.kind, "status": s.status, "label": label,
                      "title": scenario.get("title"), "change": scenario.get("change"),
                      "categories": sorted(run_policy.step_categories(view)),
                      "accuracy": acc, "rationale": s.rationale_text,
                      "resolution": store.loads(s.resolution_json),
                      "incidents": _incidents(s), "clues": _clues(s), "replays": s.test_attempts or 0})
        if acc:
            series.append({"label": label, "records": acc["records"], "breaks": acc["breaks"],
                           "final": s.kind == "stress_test"})
        if s.submitted_xml:
            after = store.loads(s.replay_after_json) or {}
            versions.append(_version(f"After {label.lower().replace(' · audit', ' (audit)')}", s.submitted_xml,
                                     store.loads(s.canonical_erd_json, {}), after.get("state"),
                                     step_index=s.step_index, title=scenario.get("title"),
                                     rationale=s.rationale_text, schema_sql=s.schema_after_sql))
    guided = [x for x in steps if x["kind"] != "stress_test"]
    caught = sum(x["incidents"]["caught"] for x in steps)
    total = sum(x["incidents"]["total"] for x in steps)
    return {
        "outcome": seq.outcome or run_policy.outcome(list(views.values())),
        "max_steps": seq.max_steps,
        "site": {k: (store.loads(seq.site_json) or {}).get(k) for k in ("name", "accent")},
        "seasons": {"played": len(guided), "closed": sum(1 for x in guided if x["status"] == "complete"),
                    "unresolved": sum(1 for x in guided if x["status"] == "unresolved")},
        "incidents": {"total": total, "caught": caught},
        "steps": steps,
        "anticipation": series,
        "blind_spots": run_policy.blind_spots(list(views.values())),
        "versions": versions,
        "completed_at": seq.completed_at,
    }


@router.get("/sequences/{sequence_id}/report")
def get_report(sequence_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    seq = _load(db, sequence_id, current_user)
    stored = store.loads(seq.report_json) if seq.stage == "completed" else None
    if stored and "seasons" not in stored:
        # Frozen before the report had seasons: rebuild it, keeping the review.
        stored = {**_report(db, seq), "design_review": stored.get("design_review") or {"status": "skipped"}}
    return stored or {**_report(db, seq), "design_review": {"status": "not_yet"}}


# ---------------------------------------------------------------------------
# The tutor, with the run's context
# ---------------------------------------------------------------------------

class QueryBody(BaseModel):
    message: str = Field(min_length=1, max_length=2_000)


_HINT_RULES = {
    1: "Hint level 1: ask questions only. Do not name the table, element or column involved.",
    2: "Hint level 2: you may name the table or ER element involved, but not what is wrong with it.",
    3: "Hint level 3: you may name the kind of weakness (for example 'what identifies a row'), never the fix.",
}


def _tutor_context(seq: WhatIfSequence, step: WhatIfStep, all_steps: list) -> str:
    """What the tutor may know about this step: only what the student has
    already seen, and never the generator's explanations or the fix."""
    scenario = store.loads(step.scenario_json, {}) or {}
    before = runs.design_before(seq, all_steps, step.step_index)
    lines = [
        "WHAT-IF SIMULATION. The student implemented their ER design as SQL tables, and a requirement change",
        "has been run against those tables. Help them reason about it. Never give them a corrected diagram, SQL,",
        "key or table design, and never write SQL for them.",
        f"The change: {scenario.get('change', '')}",
    ]
    if step.kind == "migration":
        find = store.loads(step.find_feedback_json) or {}
        lines.append("This is a dirty-data step: bad rows were already in their tables. They must find them, clean "
                     "them without losing the real facts in them, redesign, and load those facts properly.")
        lines.append(f"Bad rows found: {len(find.get('found') or [])} of {find.get('total', 0)}.")
        if step.clean_sql:
            lines.append(f"Their clean-up SQL so far:\n{step.clean_sql}")
        if step.migrate_sql:
            lines.append(f"Their migration SQL so far:\n{step.migrate_sql}")
    else:
        replay = store.loads(step.replay_before_json) or {}
        summaries = {r["id"]: r.get("summary", "") for r in store.loads(step.records_json, [])}
        lines.append("What happened when the new records were stored (the student has seen this):")
        for o in replay.get("outcomes") or []:
            where = f" in {o['table']}" if o.get("table") else ""
            lines.append(f"- {summaries.get(o['record_id'], o['record_id'])}: {o['outcome']}{where}")
        pred = store.loads(step.prediction_json) or {}
        if pred.get("records"):
            lines.append(f"Their prediction: {json.dumps(pred['records'])}")
    lines.append(f"Their current SQL:\n{step.schema_after_sql or before['schema_sql'] or ''}")
    lines.append(_HINT_RULES.get(seq.hint_level or 1, _HINT_RULES[1]))
    return "\n".join(lines)


def _save_turn(step_id: int, *, message: str, reply: str, state_update: dict) -> None:
    db = SessionLocal()
    try:
        step = db.query(WhatIfStep).filter(WhatIfStep.id == step_id).first()
        seq = db.query(WhatIfSequence).filter(WhatIfSequence.id == step.sequence_id).first()
        chat = store.loads(step.chat_json, []) or []
        chat += [{"role": "user", "content": message}, {"role": "assistant", "content": reply}]
        step.chat_json = store.dumps(chat[-60:])
        if state_update.get("next_ibl_stage"):
            seq.ibl_stage = state_update["next_ibl_stage"]
        if isinstance(state_update.get("misconceptions"), list):
            seq.misconceptions = store.dumps(state_update["misconceptions"])
        db.commit()
    finally:
        db.close()


@router.get("/steps/{step_id}/chat")
def get_chat(step_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _seq, step = _load_step(db, step_id, current_user)
    return {"messages": store.loads(step.chat_json, []) or []}


@router.post("/steps/{step_id}/query")
async def ask_tutor(step_id: int, body: QueryBody, db: Session = Depends(get_db),
                    current_user: User = Depends(get_current_user)):
    """The ERD tutor, streamed, with this step's context. Not before the student
    has predicted (it would answer the prediction for them), and never in the
    final round."""
    seq, step = _load_step(db, step_id, current_user, edit=True)
    if step.status == "predict" or step.kind == "stress_test":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT,
                            detail="The tutor opens after you predict, and not in the final round.")
    all_steps = runs.steps_of(db, seq)
    question = db.query(ERDiagramQuestion).filter(ERDiagramQuestion.id == seq.er_diagram_question_id).first()
    before = runs.design_before(seq, all_steps, step.step_index)
    inputs = {
        "question_id": seq.er_diagram_question_id,
        "problem_statement": step_logic.brief_with_changes(question.problem_statement if question else "",
                                                          runs.changes_so_far(all_steps, step.step_index)),
        "difficulty_label": question.difficulty_label if question else "Medium",
        "rubric_json": json.dumps(runs.rubric_for(question, all_steps, step.step_index)),
        "student_query": body.message,
        "ibl_stage": seq.ibl_stage or "investigation",
        "hint_level": seq.hint_level or 1,
        "current_erd_model": before["canonical"],
        "whatif_context": _tutor_context(seq, step, all_steps),
    }
    step_pk = step.id
    db.commit()

    async def gen():
        from app.services.erd_tutor import runner as erd_runner
        reply, update = "", {}
        async for chunk in erd_runner.stream_er_query(**inputs):
            yield chunk
            if chunk.startswith("event: done"):
                try:
                    payload = json.loads(chunk.split("data: ", 1)[1])
                    reply = payload.get("text") or ""
                    update = (payload.get("structured_output") or {}).get("state_update") or {}
                except (IndexError, ValueError):
                    pass
        if reply:
            await asyncio.to_thread(_save_turn, step_pk, message=body.message, reply=reply, state_update=update)

    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


# ---------------------------------------------------------------------------
# Staff: per-question settings, and the audit of generated scenarios
# ---------------------------------------------------------------------------

class ConfigBody(BaseModel):
    enabled: bool = True
    guidance_text: str = Field(default="", max_length=4_000)
    max_steps: int = Field(default=store.DEFAULT_MAX_STEPS, ge=store.MAX_STEPS_RANGE[0], le=store.MAX_STEPS_RANGE[1])
    scenario_mix: Literal["alternate", "change_only", "migration_only"] = "alternate"


class FlagBody(BaseModel):
    flagged: bool
    note: str = Field(default="", max_length=2_000)


def _config_payload(db: Session, question_id: int) -> dict:
    c = store.question_config(db, question_id)
    return {"enabled": c.enabled, "guidance_text": c.guidance_text, "max_steps": c.max_steps,
            "scenario_mix": c.scenario_mix, "feature_enabled": store.feature_enabled(db)}


@router.get("/questions/{question_id}/config")
def get_question_config(question_id: int, db: Session = Depends(get_db), _: User = Depends(require_staff_role)):
    return _config_payload(db, question_id)


@router.put("/questions/{question_id}/config")
def put_question_config(question_id: int, body: ConfigBody, db: Session = Depends(get_db),
                        current_user: User = Depends(require_staff_role)):
    if db.query(ERDiagramQuestion.id).filter(ERDiagramQuestion.id == question_id).first() is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not found")
    row = db.query(WhatIfQuestionConfig).filter(WhatIfQuestionConfig.er_diagram_question_id == question_id).first()
    if row is None:
        row = WhatIfQuestionConfig(er_diagram_question_id=question_id)
        db.add(row)
    row.enabled = int(body.enabled)
    row.guidance_text = body.guidance_text.strip() or None
    row.max_steps = body.max_steps
    row.scenario_mix = body.scenario_mix
    row.updated_by = current_user.id
    db.commit()
    return _config_payload(db, question_id)


def _audit_step(step: WhatIfStep) -> dict:
    """Everything a step was generated with, explanations included (staff only)."""
    view = _policy_view(step)
    return {
        "id": step.id, "step_index": step.step_index, "kind": step.kind, "status": step.status,
        "scenario": store.loads(step.scenario_json, {}),
        "records": store.loads(step.records_json, []),
        "probes": store.loads(step.probes_json, []),
        "rejected_probes": store.loads(step.rejected_probes_json, []),
        "injections": store.loads(step.injections_json, []),
        "rejected_injections": store.loads(step.rejected_injections_json, []),
        "generation": store.loads(step.generation_meta_json, {}),
        "accuracy": run_policy.accuracy(view),
        "test_attempts": step.test_attempts or 0,
        "resolution": store.loads(step.resolution_json),
        "incidents": _incidents(step),
        "clues": _clues(step),
        "rationale": step.rationale_text,
        "staff_flag": bool(step.staff_flag), "staff_note": step.staff_note,
        "created_at": step.created_at,
    }


@router.get("/questions/{question_id}/runs")
def list_question_runs(question_id: int, db: Session = Depends(get_db), _: User = Depends(require_staff_role)):
    """Every student's runs on this question, with what Akela generated for them."""
    seqs = (db.query(WhatIfSequence, User)
            .join(User, User.id == WhatIfSequence.user_id)
            .filter(WhatIfSequence.er_diagram_question_id == question_id)
            .order_by(WhatIfSequence.created_at.desc()).all())
    out = []
    for seq, user in seqs:
        out.append({
            "id": seq.id, "stage": seq.stage, "outcome": seq.outcome, "created_at": seq.created_at,
            "site": store.loads(seq.site_json),
            "design_review": (store.loads(seq.report_json) or {}).get("design_review"),
            "student": {"id": user.id, "email": user.email, "name": getattr(user, "name", None),
                        "class_group": user.class_group},
            "steps": [_audit_step(s) for s in runs.steps_of(db, seq)],
        })
    return {"runs": out}


@router.put("/steps/{step_id}/flag")
def flag_step(step_id: int, body: FlagBody, db: Session = Depends(get_db),
              current_user: User = Depends(require_staff_role)):
    """Mark a generated scenario as wrong or unsuitable, with a note."""
    step = db.query(WhatIfStep).filter(WhatIfStep.id == step_id).first()
    if step is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    step.staff_flag = int(body.flagged)
    step.staff_note = body.note.strip() or None
    step.flagged_by = current_user.id if body.flagged else None
    db.commit()
    return _audit_step(step)
