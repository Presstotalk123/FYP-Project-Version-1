from sqlalchemy import JSON, Column, DateTime, Float, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.database import Base

# Import FK-target models so their tables are registered on Base.metadata
from app.models import user as _user  # noqa: F401


class Quest(Base):
    __tablename__ = "quests"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    difficulty = Column(String(10), nullable=False, default="medium") 
    class_groups = Column(JSON, nullable=False, default=list)
    opens_at = Column(DateTime(timezone=True), nullable=True)  # NULL = open once published
    due_at = Column(DateTime(timezone=True), nullable=True)  # NULL = no due date
    max_attempts = Column(Integer, nullable=False, default=1)
    is_published = Column(Integer, nullable=False, default=0)
    answers_released_at = Column(DateTime(timezone=True), nullable=True)
    source = Column(String(20), nullable=False, default="staff")  # staff | generated
    created_by = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    is_deleted = Column(Integer, nullable=False, default=0)

    topics = relationship("QuestTopic", cascade="all, delete-orphan", order_by="QuestTopic.id")
    questions = relationship("QuestQuestion", cascade="all, delete-orphan", order_by="QuestQuestion.position")


class QuestTopic(Base):
    __tablename__ = "quest_topics"
    __table_args__ = (
        UniqueConstraint("quest_id", "topic", name="uq_quest_topics_quest_topic"),
    )

    id = Column(Integer, primary_key=True, index=True)
    quest_id = Column(Integer, ForeignKey("quests.id"), nullable=False, index=True)
    topic = Column(String(120), nullable=False)


class QuestQuestion(Base):
    __tablename__ = "quest_questions"

    id = Column(Integer, primary_key=True, index=True)
    quest_id = Column(Integer, ForeignKey("quests.id"), nullable=False, index=True)
    position = Column(Integer, nullable=False, default=0)
    text = Column(Text, nullable=False)
    options = Column(JSON, nullable=False)
    explanation = Column(Text, nullable=True)
    hint = Column(Text, nullable=True)


class QuestAttempt(Base):
    __tablename__ = "quest_attempts"
    __table_args__ = (
        UniqueConstraint("quest_id", "user_id", "attempt_number", name="uq_quest_attempts_number"),
        Index("ix_quest_attempts_user_quest", "user_id", "quest_id"),
    )

    id = Column(Integer, primary_key=True, index=True)
    quest_id = Column(Integer, ForeignKey("quests.id"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    class_group = Column(String(100), nullable=True)
    attempt_number = Column(Integer, nullable=False)
    started_at = Column(DateTime(timezone=True), nullable=False)
    submitted_at = Column(DateTime(timezone=True), nullable=True)
    answers = Column(JSON, nullable=False, default=dict)
    hints_used = Column(JSON, nullable=False, default=list)
    score = Column(Integer, nullable=True)
    max_score = Column(Integer, nullable=True)
    percent = Column(Float, nullable=True)
