import datetime as _dt
from typing import Dict, List, Optional

from pydantic import BaseModel, Field


class PointsSummary(BaseModel):
    balance: int = Field(..., description="Sum of every ledger row (spendable stars)")
    lifetime: int = Field(..., description="Sum of the positive rows (stars ever earned)")


class PointRule(BaseModel):
    label: str
    stars: str


class PointEventRow(BaseModel):
    id: int
    reason: str = Field(..., description="sql_question | er_question | ra_question | normalization_question | "
                                         "lab_complete | lab_finish_rank | login_day | quest | topic_tier | badge | hint")
    label: str = Field(..., description="Human-readable reason, e.g. 'Completed lab'")
    item_title: Optional[str] = Field(None, description="The question or lab the stars were for")
    amount: int
    earned_at: _dt.datetime = Field(..., description="When the stars were actually earned")


class PointsBadges(BaseModel):
    questions: Dict[int, int] = Field(..., description="SQL question id -> stars")
    er_questions: Dict[int, int] = Field(..., description="ER question id -> stars")
    ra_questions: Dict[int, int] = Field(..., description="RA question id -> stars (empty while RA is off)")
    normalization_questions: Dict[int, int] = Field(..., description="Normalization question id -> stars")
    labs: Dict[int, int] = Field(..., description="Lab id -> stars for completing it (tasks x per-task + bonus)")
    quests: Dict[int, int] = Field(..., description="Published quest id -> stars for reaching the pass mark")
    lab_task: int
    lab_complete_bonus: int
    lab_finish_rank: Dict[int, int] = Field(..., description="Finish place -> extra stars")
    earned: List[str] = Field(..., description='Credited items, e.g. "question:12", "lab:3", "quest:4"; hidden items left out')


class TopicTierRow(BaseModel):
    """One topic in the "Topic badges" table."""
    topic: str = Field(..., description='Stable topic key, e.g. "sql:inner_join", "erd", "graph"')
    label: str
    tier: Optional[str] = Field(None, description="basic | intermediate | advanced | master; null before Basic")
    counted: int = Field(..., description="Items counted toward the next tier (daily limit applied): completed ones for Basic, qualifying ones after")
    next_tier: Optional[str] = Field(None, description="Null once Master is reached")
    next_threshold: Optional[int] = None


class TopicTiers(BaseModel):
    thresholds: Dict[str, int] = Field(..., description="Tier -> items needed")
    daily_limit: int = Field(..., description="Solves per topic per day that count toward tiers")
    topics: List[TopicTierRow] = Field(..., description="Topics the student has started")
    topics_not_started: int


class BadgeInfo(BaseModel):
    """One single-tier badge (ported from EduQuest) and whether the student has it."""
    key: str
    name: str
    description: str
    condition: str
    stars: int
    earned_at: Optional[_dt.datetime] = None


class PointsHistory(BaseModel):
    summary: PointsSummary
    rules: List[PointRule]
    events: List[PointEventRow]
    badges: List[BadgeInfo]
    tiers: Optional[TopicTiers] = Field(None, description="Null for the pilot's single-tier (control) group")
