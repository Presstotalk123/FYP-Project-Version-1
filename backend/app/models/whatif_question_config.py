from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.sql import func

from app.database import Base

from app.models import user as _user  # noqa: F401
from app.models import er_diagram_question as _question  # noqa: F401


class WhatIfQuestionConfig(Base):
    """Staff settings for What-If on one ER question.

    A question with no row uses the defaults below: enabled, no guidance,
    three guided steps, alternating change and dirty-data scenarios. The
    scenarios themselves are generated per student, so ``guidance_text`` is
    where staff steer them before use ("focus on time and history; do not
    introduce new entities beyond the brief's domain").
    """

    __tablename__ = "whatif_question_configs"

    er_diagram_question_id = Column(Integer, ForeignKey("er_diagram_questions.id"), primary_key=True)
    enabled = Column(Integer, nullable=False, default=1)
    guidance_text = Column(Text, nullable=True)
    max_steps = Column(Integer, nullable=False, default=3)
    # alternate | change_only | migration_only
    scenario_mix = Column(String(20), nullable=False, default="alternate")
    updated_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
