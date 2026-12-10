import datetime as _dt
from typing import List, Literal, Optional

from pydantic import BaseModel

SessionStatus = Literal["draft", "published"]
# matched: a student of the session's group; other_group: an Akela student of another
# group (flagged, never counted); unknown: email is not an Akela student; missing: a
# student of the group who is not in the file.
RowKind = Literal["matched", "other_group", "unknown", "missing"]


class WooclapPreview(BaseModel):
    participant_count: int
    matched_count: int
    question_count: int
    suggested_class_group: Optional[str]
    rows_without_email: int
    duplicate_emails: int


class TutorialSessionSummary(BaseModel):
    id: int
    class_group: str
    week: int
    title: Optional[str]
    session_date: Optional[_dt.date]
    status: SessionStatus
    source_filename: Optional[str]
    created_at: Optional[_dt.datetime]
    published_at: Optional[_dt.datetime]
    in_file_count: int
    present_count: int  # students of the group counted present
    roster_count: int  # students in the group


class AttendanceRow(BaseModel):
    kind: RowKind
    email: str
    user_id: Optional[int]
    name: Optional[str]  # Akela name when matched, else the name in Wooclap
    wooclap_name: Optional[str]
    student_class_group: Optional[str]
    in_file: bool
    present: bool
    overridden: bool
    score: Optional[float]
    max_score: Optional[float]
    answered: int
    question_count: int


class TutorialSessionDetail(TutorialSessionSummary):
    rows: List[AttendanceRow]


class AttendanceSetIn(BaseModel):
    present: bool


class AttendanceTableSession(BaseModel):
    id: int
    week: int
    title: Optional[str]
    session_date: Optional[_dt.date]


class AttendanceTableRow(BaseModel):
    user_id: int
    name: Optional[str]
    email: str
    present: List[bool]  # one per session, in session order
    attended: int
    total: int
    percent: int


class AttendanceTable(BaseModel):
    class_group: str
    sessions: List[AttendanceTableSession]
    rows: List[AttendanceTableRow]


class MyAttendanceSession(BaseModel):
    id: int
    week: int
    title: Optional[str]
    session_date: Optional[_dt.date]
    present: bool


class MyAttendance(BaseModel):
    class_group: Optional[str]
    sessions: List[MyAttendanceSession]
    attended: int
    total: int
    percent: int
