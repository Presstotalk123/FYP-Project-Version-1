import datetime as _dt
from typing import Dict, List, Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

Difficulty = Literal["easy", "medium", "hard"]


# --- Shared ---------------------------------------------------------------------

class QuestTopicOption(BaseModel):
    key: str = Field(..., description='Topic key, e.g. "sql:inner_join", "erd"')
    label: str
    category: str = Field(..., description="Group shown in the topic picker")


# --- Staff ----------------------------------------------------------------------

class QuestOptionIn(BaseModel):
    text: str = Field(..., min_length=1)
    is_correct: bool = False
    reason: Optional[str] = None


class QuestQuestionIn(BaseModel):
    text: str = Field(..., min_length=1)
    options: List[QuestOptionIn] = Field(..., min_length=2, max_length=6)
    explanation: Optional[str] = None
    hint: Optional[str] = None

    @model_validator(mode="after")
    def one_correct(self):
        if sum(1 for o in self.options if o.is_correct) != 1:
            raise ValueError("Each question needs exactly one correct option")
        return self


class QuestIn(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    description: Optional[str] = None
    difficulty: Difficulty = "medium"
    class_groups: List[str] = Field(default_factory=list, description="Empty = every class group")
    opens_at: Optional[_dt.datetime] = None
    due_at: Optional[_dt.datetime] = None
    max_attempts: int = Field(1, ge=1, le=20)
    topics: List[str] = Field(default_factory=list)
    questions: Optional[List[QuestQuestionIn]] = Field(
        None, description="Omit to keep the current questions (required once anyone has attempted)")
    generated: bool = Field(False, description="Some questions were drafted from slides (marks source 'generated')")

    @field_validator("class_groups", "topics")
    @classmethod
    def strip_unique(cls, values: List[str]) -> List[str]:
        out: List[str] = []
        for v in values:
            v = v.strip()
            if v and v not in out:
                out.append(v)
        return out

    @model_validator(mode="after")
    def window_order(self):
        if self.opens_at and self.due_at and self.due_at <= self.opens_at:
            raise ValueError("The due date must be after the open date")
        return self


class QuestGenerateResult(BaseModel):
    questions: List[QuestQuestionIn] = Field(..., description="Drafts for the quest form; nothing is saved")
    dropped: int = Field(0, description="Questions the AI returned that broke the quest rules")
    truncated: bool = Field(False, description="The file was too long, so only its start was used")


class QuestOptionOut(BaseModel):
    text: str
    is_correct: bool
    reason: Optional[str] = None


class QuestQuestionOut(BaseModel):
    id: int
    position: int
    text: str
    options: List[QuestOptionOut]
    explanation: Optional[str] = None
    hint: Optional[str] = None


class QuestStaffSummary(BaseModel):
    id: int
    title: str
    difficulty: str
    class_groups: List[str]
    opens_at: Optional[_dt.datetime] = None
    due_at: Optional[_dt.datetime] = None
    max_attempts: int
    is_published: bool
    source: str
    topics: List[QuestTopicOption]
    question_count: int
    student_count: int = Field(..., description="Students who submitted at least one attempt")
    answers_released_at: Optional[_dt.datetime] = Field(
        None, description="When staff released the answers (which closes the quest); null = not released")
    updated_at: Optional[_dt.datetime] = None


class QuestStaffDetail(QuestStaffSummary):
    description: Optional[str] = None
    questions: List[QuestQuestionOut]
    locked: bool = Field(..., description="Someone has attempted: questions, topics and difficulty can't change")
    in_progress_count: int = Field(..., description="Students with an attempt started but not submitted")


class QuestPublishIn(BaseModel):
    published: bool


class QuestResultRow(BaseModel):
    student_id: int
    name: Optional[str] = None
    email: str
    class_group: Optional[str] = None
    attempts: int
    best_score: Optional[int] = None
    max_score: Optional[int] = None
    best_percent: Optional[float] = None
    best_hints_used: int = 0
    best_time_seconds: Optional[int] = None
    last_submitted_at: Optional[_dt.datetime] = None


class QuestQuestionStat(BaseModel):
    question_id: int
    position: int
    text: str
    correct_percent: Optional[float] = Field(None, description="Share of students' best attempts that got it right")


class QuestResults(BaseModel):
    quest_id: int
    title: str
    rows: List[QuestResultRow]
    questions: List[QuestQuestionStat]


# --- Student --------------------------------------------------------------------

class StudentQuestSummary(BaseModel):
    id: int
    title: str
    description: Optional[str] = None
    difficulty: str
    topics: List[QuestTopicOption]
    question_count: int
    opens_at: Optional[_dt.datetime] = None
    due_at: Optional[_dt.datetime] = None
    max_attempts: int
    attempts_used: int
    best_percent: Optional[float] = None
    in_progress: bool
    closed: bool = Field(..., description="Past the due date, or answers released")
    answers_released: bool = Field(..., description="Staff have released the answers")
    stars: int = Field(..., description="Stars for reaching the pass mark")


class StudentQuestOption(BaseModel):
    text: str
    is_correct: Optional[bool] = Field(None, description="Only once answers are released")
    reason: Optional[str] = Field(None, description="Only once answers are released")


class StudentQuestQuestion(BaseModel):
    id: int
    position: int
    text: str
    options: List[StudentQuestOption]
    has_hint: bool
    hint_unlocked: bool = Field(False, description="The student has paid for this hint (on any attempt): opening it is free")
    hint: Optional[str] = Field(None, description="Only if opened in the current attempt, or once answers are released")
    explanation: Optional[str] = Field(None, description="Only once answers are released")
    your_answer: Optional[int] = Field(None, description="Chosen option on your best attempt, once answers are released")


class StudentAttemptOut(BaseModel):
    id: int
    attempt_number: int
    started_at: _dt.datetime
    submitted_at: Optional[_dt.datetime] = None
    score: Optional[int] = None
    max_score: Optional[int] = None
    percent: Optional[float] = None
    hints_used: List[int] = Field(default_factory=list)


class StudentQuestDetail(StudentQuestSummary):
    questions: List[StudentQuestQuestion]
    attempts: List[StudentAttemptOut]
    current_attempt_id: Optional[int] = None
    answers_revealed: bool
    can_start: bool
    reason_cannot_start: Optional[str] = None
    pass_percent: int
    hint_cost: int


class QuestHintIn(BaseModel):
    question_id: int


class QuestHintOut(BaseModel):
    question_id: int
    hint: str
    stars_spent: int = 0


class QuestSubmitIn(BaseModel):
    answers: Dict[int, int] = Field(..., description="Question id -> chosen option index")
