from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.sql import func

from app.database import Base

from app.models import whatif_sequence as _sequence  # noqa: F401
from app.models import user as _user  # noqa: F401


class WhatIfStep(Base):
    """One scenario in a What-If run.

    kind:
      change       new records arrive and are replayed against the design
      migration    dirty rows are already in the database (clean -> redesign -> load)
      stress_test  the final round: a combined batch, no hints

    Columns ending in _json hold JSON. Some are never sent to the student:
    probes_json, injections_json and the rejected_* lists say where the design
    breaks before the student has predicted it. The router decides what each
    response may include.
    """

    __tablename__ = "whatif_steps"
    __table_args__ = (
        UniqueConstraint("sequence_id", "step_index", name="uq_whatif_step_sequence_index"),
    )

    id = Column(Integer, primary_key=True, index=True)
    sequence_id = Column(Integer, ForeignKey("whatif_sequences.id"), nullable=False, index=True)
    step_index = Column(Integer, nullable=False)
    kind = Column(String(20), nullable=False, default="change")
    # predict -> run -> revise -> complete | unresolved
    status = Column(String(20), nullable=False, default="predict")

    # What the student sees: the change and its records (domain facts).
    scenario_json = Column(Text, nullable=True)
    records_json = Column(Text, nullable=True)
    # Hidden: verified and rejected probes, and how the scenario was generated.
    probes_json = Column(Text, nullable=True)
    rejected_probes_json = Column(Text, nullable=True)
    generation_meta_json = Column(Text, nullable=True)

    replay_before_json = Column(Text, nullable=True)
    prediction_json = Column(Text, nullable=True)
    prediction_feedback_json = Column(Text, nullable=True)

    # The step's additions to the ERD rubric (rubric_delta.extract_delta),
    # generated in the background while the student predicts.
    rubric_delta_json = Column(Text, nullable=True)
    rubric_status = Column(String(20), nullable=False, default="pending")

    # The revision in progress.
    erd_draft_xml = Column(Text, nullable=True)
    erd_draft_revision = Column(Integer, nullable=False, default=0)
    schema_after_sql = Column(Text, nullable=True)
    test_attempts = Column(Integer, nullable=False, default=0)

    # The submitted revision and what it achieved.
    submitted_xml = Column(Text, nullable=True)
    submitted_image_key = Column(String(255), nullable=True)
    score_json = Column(Text, nullable=True)
    checks_json = Column(Text, nullable=True)
    canonical_erd_json = Column(Text, nullable=True)
    replay_after_json = Column(Text, nullable=True)
    consistency_json = Column(Text, nullable=True)
    resolution_json = Column(Text, nullable=True)
    rationale_text = Column(Text, nullable=True)

    # Dirty-data steps.
    injections_json = Column(Text, nullable=True)
    rejected_injections_json = Column(Text, nullable=True)
    find_prediction_json = Column(Text, nullable=True)
    find_feedback_json = Column(Text, nullable=True)
    clean_sql = Column(Text, nullable=True)
    migrate_sql = Column(Text, nullable=True)
    migration_result_json = Column(Text, nullable=True)
    readbacks_json = Column(Text, nullable=True)

    # The tutor transcript for this step ([{role, content}]).
    chat_json = Column(Text, nullable=True)

    # Staff audit (scenarios are AI-generated per student).
    staff_flag = Column(Integer, nullable=False, default=0)
    staff_note = Column(Text, nullable=True)
    flagged_by = Column(Integer, ForeignKey("users.id"), nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    completed_at = Column(DateTime(timezone=True), nullable=True)
