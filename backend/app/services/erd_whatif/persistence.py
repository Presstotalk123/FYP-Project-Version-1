"""Database access for What-If runs: eligibility, config, and the JSON columns."""

import json
from dataclasses import dataclass
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.config import settings
from app.models.er_diagram_question import ERDiagramQuestion
from app.models.er_submission import ErSubmission
from app.models.user import User
from app.models.whatif_question_config import WhatIfQuestionConfig
from app.models.whatif_sequence import WhatIfSequence
from app.services import app_settings
from app.services.erd_whatif import structure

DEFAULT_MAX_STEPS = 3
MAX_STEPS_RANGE = (3, 5)


def loads(text: Optional[str], default: Any = None) -> Any:
    if not text:
        return default
    try:
        return json.loads(text)
    except (TypeError, ValueError):
        return default


def dumps(value: Any) -> Optional[str]:
    return None if value is None else json.dumps(value, ensure_ascii=False, default=str)


def feature_enabled(db: Session) -> bool:
    """Both switches (HANDOFF §5.1): the deployment flag and the staff toggle,
    on the engine whose grader and deployments What-If reuses."""
    return (bool(settings.ERD_WHATIF_ENABLED)
            and settings.ERD_TUTOR_ENGINE == "langgraph"
            and app_settings.get_bool(db, app_settings.ERD_WHATIF))


@dataclass
class QuestionConfig:
    enabled: bool = True
    guidance_text: str = ""
    max_steps: int = DEFAULT_MAX_STEPS
    scenario_mix: str = "alternate"


def question_config(db: Session, question_id: int) -> QuestionConfig:
    row = db.query(WhatIfQuestionConfig).filter(
        WhatIfQuestionConfig.er_diagram_question_id == question_id).first()
    if row is None:
        return QuestionConfig()
    lo, hi = MAX_STEPS_RANGE
    return QuestionConfig(enabled=bool(row.enabled), guidance_text=row.guidance_text or "",
                          max_steps=max(lo, min(hi, row.max_steps or DEFAULT_MAX_STEPS)),
                          scenario_mix=row.scenario_mix or "alternate")


def bank_question(db: Session, question_id: int) -> Optional[ERDiagramQuestion]:
    """A practice question: not deleted and not an assessment clone. What-If
    never runs inside an assessment (timers, auto-submit and scoring there
    assume one graded diagram per question)."""
    return (db.query(ERDiagramQuestion)
            .filter(ERDiagramQuestion.id == question_id,
                    ERDiagramQuestion.is_deleted == 0,
                    ERDiagramQuestion.owner_assessment_id.is_(None))
            .first())


def latest_drawn_submission(db: Session, *, user_id: int, question_id: int) -> Optional[ErSubmission]:
    """The student's most recent graded submission that came from the draw.io
    editor (an image upload has no structure to simulate on)."""
    return (db.query(ErSubmission)
            .filter(ErSubmission.user_id == user_id,
                    ErSubmission.er_diagram_question_id == question_id,
                    ErSubmission.submitted_xml.isnot(None),
                    ErSubmission.submitted_xml != "")
            .order_by(ErSubmission.created_at.desc(), ErSubmission.id.desc())
            .first())


def eligibility(db: Session, *, user: User, question_id: int) -> dict:
    """{eligible, reason, submission}. ``reason`` is shown to the student."""
    if not feature_enabled(db):
        return {"eligible": False, "reason": "disabled", "submission": None}
    if bank_question(db, question_id) is None:
        return {"eligible": False, "reason": "not_practice", "submission": None}
    if not question_config(db, question_id).enabled:
        return {"eligible": False, "reason": "disabled_for_question", "submission": None}
    sub = latest_drawn_submission(db, user_id=user.id, question_id=question_id)
    if sub is None:
        return {"eligible": False, "reason": "needs_drawn_submission", "submission": None}
    try:
        structure.from_xml(sub.submitted_xml)
    except ValueError:
        return {"eligible": False, "reason": "unreadable_diagram", "submission": None}
    return {"eligible": True, "reason": None, "submission": sub}


def sequences_for(db: Session, *, user_id: int, question_id: int) -> list:
    return (db.query(WhatIfSequence)
            .filter(WhatIfSequence.user_id == user_id, WhatIfSequence.er_diagram_question_id == question_id)
            .order_by(WhatIfSequence.created_at.desc(), WhatIfSequence.id.desc())
            .all())


def create_sequence(db: Session, *, user: User, question_id: int, submission: ErSubmission) -> WhatIfSequence:
    canonical = structure.from_xml(submission.submitted_xml)
    seq = WhatIfSequence(
        user_id=user.id,
        er_diagram_question_id=question_id,
        base_submission_id=submission.id,
        stage="implement",
        max_steps=question_config(db, question_id).max_steps,
        base_xml=submission.submitted_xml,
        base_canonical_json=dumps(canonical),
    )
    db.add(seq)
    db.commit()
    db.refresh(seq)
    return seq


def can_view(user: User, seq: WhatIfSequence) -> bool:
    """The student who owns the run; staff can open any (the audit view)."""
    return seq.user_id == user.id or user.role.value in ("staff", "admin")


def can_edit(user: User, seq: WhatIfSequence) -> bool:
    return seq.user_id == user.id
