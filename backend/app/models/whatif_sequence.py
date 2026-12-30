from sqlalchemy import Column, DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.sql import func

from app.database import Base

# Import FK-target models so their tables are registered on Base.metadata
# (required for create_all / FK resolution when this model is imported directly,
# as the migration script does).
from app.models import user as _user  # noqa: F401
from app.models import er_diagram_question as _question  # noqa: F401
from app.models import er_submission as _submission  # noqa: F401


class WhatIfSequence(Base):
    """One What-If run: a student's design taken through a series of changes.

    It starts from one graded draw.io submission (base_submission_id) and owns
    everything the run produces. Nothing here is written back to er_submissions
    or erd_tutor_conversations: those feed assessment scoring, analytics,
    regrades and the roster, and a What-If grade is made against a different
    rubric (services/erd_whatif/rubric_delta.py). Its own tutor state lives on
    this row for the same reason.

    No ORM relationships (codebase convention: explicit joins).
    """

    __tablename__ = "whatif_sequences"
    __table_args__ = (
        Index("ix_whatif_sequences_user_question", "user_id", "er_diagram_question_id"),
    )

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    er_diagram_question_id = Column(Integer, ForeignKey("er_diagram_questions.id"), nullable=False)
    base_submission_id = Column(Integer, ForeignKey("er_submissions.id"), nullable=True)
    # implement -> whatif -> completed (or abandoned)
    stage = Column(String(20), nullable=False, default="implement")
    max_steps = Column(Integer, nullable=False, default=3)

    # The design the run started from: the submission's XML and the structure
    # read from it (structure.from_xml). Revisions live on the steps.
    base_xml = Column(Text, nullable=True)
    base_canonical_json = Column(Text, nullable=True)

    # The SQL implementation. schema_sql is the last script that was built;
    # schema_draft_sql is what the editor holds.
    schema_sql = Column(Text, nullable=True)
    schema_draft_sql = Column(Text, nullable=True)
    build_result_json = Column(Text, nullable=True)

    # Records the original brief allows (domain facts, schema-independent) and
    # the last time they were loaded into the student's tables.
    baseline_records_json = Column(Text, nullable=True)
    baseline_result_json = Column(Text, nullable=True)
    # {schema_hash: {purpose: mapping}}: placing the same facts into the same
    # schema is never paid for twice.
    mapping_cache_json = Column(Text, nullable=True)
    # The live site the tables power (site.py): name, accent and page types,
    # from the brief alone. Generated once, on first need.
    site_json = Column(Text, nullable=True)
    # The lab's live database (live.py): the log of what changed it, the
    # checkpoint Reset returns to, and the diagram the student is drawing.
    live_json = Column(Text, nullable=True)

    # Tutor state for this run only.
    ibl_stage = Column(String(40), nullable=False, default="investigation")
    hint_level = Column(Integer, nullable=False, default=1)
    misconceptions = Column(Text, nullable=True)

    # Run ending (run_policy.py).
    outcome = Column(String(40), nullable=True)
    stress_test_json = Column(Text, nullable=True)
    blind_spots_json = Column(Text, nullable=True)
    report_json = Column(Text, nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
