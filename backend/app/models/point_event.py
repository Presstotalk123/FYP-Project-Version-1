from sqlalchemy import Column, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint
from sqlalchemy.sql import func

from app.database import Base

# Import FK-target models so their tables are registered on Base.metadata
# (required for create_all / FK resolution when this model is imported directly,
# as run_point_events_migration.py does).
from app.models import user as _user  # noqa: F401
from app.models import question as _question  # noqa: F401
from app.models import er_diagram_question as _er_diagram_question  # noqa: F401
from app.models import lab as _lab  # noqa: F401
from app.models import ra_question as _ra_question  # noqa: F401


class PointEvent(Base):
    """One star award (positive ``amount``) or, later, one store purchase (negative).

    A student's balance is the SUM of their rows; lifetime stars is the SUM of the
    positive ones. Rows are written by ``services/points.sync_points``, which credits
    anything the student has earned but not yet been credited for, dated when it was
    actually earned (``earned_at``).

    What the row is for is recorded twice on purpose:
      * one nullable FK column per kind of item (like ``learning_events``), so every
        row points at a real question/lab and FK-following cleanups find it;
      * ``source_key`` (e.g. ``"question:12"``), NOT NULL, so the unique constraint
        can stop double awards — a unique constraint over the nullable FK columns
        would not, because SQLite and Postgres treat every NULL as distinct.
    """
    __tablename__ = "point_events"
    __table_args__ = (
        UniqueConstraint("user_id", "reason", "source_key", name="uq_point_events_user_reason_source"),
        Index("ix_point_events_user_earned", "user_id", "earned_at"),
    )

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    question_id = Column(Integer, ForeignKey("questions.id"), nullable=True)
    er_diagram_question_id = Column(Integer, ForeignKey("er_diagram_questions.id"), nullable=True)
    lab_id = Column(Integer, ForeignKey("labs.id"), nullable=True)
    ra_question_id = Column(Integer, ForeignKey("ra_questions.id"), nullable=True)
    reason = Column(String(40), nullable=False)
    source_key = Column(String(60), nullable=False)
    amount = Column(Integer, nullable=False)
    earned_at = Column(DateTime(timezone=True), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
