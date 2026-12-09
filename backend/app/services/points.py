"""Stars: a student's points, kept as a ledger in ``point_events``.

Awards are not written by the submit/grading endpoints. Instead ``sync_points``
compares what the student has earned with what they've been credited for and
adds a row for each missing award, dated when it was actually earned. That keeps
the SQL / lab / ER / RA grading code untouched (ER alone sets a pass from three
places), credits existing progress automatically, and can't double-award thanks
to the unique (user_id, reason, source_key) constraint.

Rules shared by every award:
  * practice only — assessment-owned clones (``owner_assessment_id``) never earn;
  * nothing is credited while the item hides correctness from students, or a jump
    in stars would reveal the answer was right; once unhidden it arrives back-dated;
  * awards are never taken back (a later fail/override doesn't remove stars);
  * changing a value in POINT_RULES only affects awards credited afterwards.

Completion semantics mirror the leaderboard / Report page (services/leaderboard.py,
services/student_report.py) so stars never disagree with what those pages show.

Quests (services/quests.py) earn stars too, once, the first time an attempt
reaches the pass mark.

Two kinds of badge are credited here too, as ledger rows:
  * tiered topic badges (EduQuest 4th Gen): Basic / Intermediate / Advanced / Master
    per topic, from quests and practice solves (see ``_tier_events``);
  * EduQuest's single-tier badges that Akela has the data for (``BADGES``).
Students in the pilot's single-tier (control) class groups don't see tiers; theirs
are still recorded so both groups' progress can be compared. Tiers pay no stars, so
both groups earn stars by the same rules and badges are the only difference.
"""
import json
import logging
from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
from typing import Optional

from sqlalchemy import case, func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import settings
from app.core.time import SGT
from app.models.attempt import Attempt
from app.models.er_diagram_question import ERDiagramQuestion
from app.models.er_submission import ErSubmission
from app.models.erd_tutor_conversation import ErdTutorConversation
from app.models.lab import Lab
from app.models.lab_task import LabTask
from app.models.lab_task_submission import LabTaskSubmission
from app.models.login_activity import LoginActivity
from app.models.normalization import NormalizationQuestion, NormalizationSubmission
from app.models.point_event import PointEvent
from app.models.progress import UserProgress
from app.models.quest import Quest
from app.models.question import Question
from app.models.question_concept import QuestionConcept
from app.models.ra_attempt import RAAttempt
from app.models.ra_question import RAQuestion
from app.models.sql_concept import SqlConcept
from app.models.user import User, UserRole
from app.services import app_settings as settings_service
from app.services import leaderboard as leaderboard_service
from app.services import quests as quest_service

logger = logging.getLogger(__name__)

BY_DIFFICULTY = {"easy": 5, "medium": 10, "hard": 15}

# Every value lives here. Changing one affects only stars credited afterwards.
POINT_RULES = {
    "sql_question": BY_DIFFICULTY,
    "er_question": BY_DIFFICULTY,
    "ra_question": BY_DIFFICULTY,
    "normalization_question": BY_DIFFICULTY,
    "lab_task": 5,              # per task, credited only when the whole lab is complete
    "lab_complete_bonus": 10,
    "lab_finish_rank": {1: 15, 2: 10, 3: 5},
    "login_day": 3,             # daily check-in: first login of each SGT calendar day
    "quest": quest_service.QUEST_STARS,  # by quest difficulty, at the first attempt >= PASS_PERCENT
    # 0 so both pilot groups earn stars by the same rules (only the tiered group sees tiers)
    "topic_tier": {"basic": 0, "intermediate": 0, "advanced": 0, "master": 0},
}

REASON_LABELS = {
    "sql_question": "Solved SQL question",
    "er_question": "Passed ER question",
    "ra_question": "Solved RA question",
    "normalization_question": "Completed normalization question",
    "lab_complete": "Completed lab",
    "lab_finish_rank": "Top-3 finisher on a lab",
    "login_day": "Daily check-in",
    "quest": "Passed a quest",
    "topic_tier": "Reached a topic tier",
    "badge": "Earned a badge",
}

# --- Tiered topic badges ---------------------------------------------------------

TIERS = ("basic", "intermediate", "advanced", "master")
TIER_LABELS = {"basic": "Basic", "intermediate": "Intermediate", "advanced": "Advanced", "master": "Master"}

# At most this many qualifying solves per topic count toward tiers each SGT day
TIER_DAILY_LIMIT = 2

# Topics are keyed by a stable string so a future topics table can adopt the same
# keys without touching tiers already earned. SQL topics are "sql:<concept slug>".
TOPIC_LABELS = {
    "erd": "ER diagrams",
    "ra": "Relational algebra",
    "normalization": "Normalization",
    "graph": "Graph queries",
}

# A normalization submission counts toward tiers at this overall score or above.
NORMALIZATION_TIER_PERCENT = 80

# --- Single-tier badges (ported from EduQuest) ------------------------------------

BADGES = {
    "first_attempt": {
        "name": "First Attempt",
        "description": "Awarded upon submitting any practice question for the first time.",
        "condition": "Submit an answer to any practice question or lab task",
        "stars": 10,
    },
    "consecutive_30_days": {
        "name": "Consecutive 30 Days",
        "description": "Awarded for logging in 30 days in a row.",
        "condition": "Have a 30-day login streak",
        "stars": 30,
    },
    "semester": {
        "name": "Semester",
        "description": "Awarded for logging in 84 days in a row.",
        "condition": "Have an 84-day login streak",
        "stars": 50,
    },
    "top_ranker": {
        "name": "Top Ranker",
        "description": "Awarded for ranking first in your class group on the Overall leaderboard when the course ends.",
        "condition": "Be rank 1 in your class group when the course has ended",
        "stars": 50,
    },
}

STREAK_BADGES = {"consecutive_30_days": 30, "semester": 84}

# {(class_group, course_ended_at iso): winner user ids}. The ranking only counts work done before the course ended, so it is computed once per process.
_TOP_RANKER_WINNERS: dict[tuple[str, str], set[int]] = {}


def _difficulty_points(difficulty) -> int:
    value = getattr(difficulty, "value", difficulty) or ""
    return BY_DIFFICULTY.get(str(value).lower(), BY_DIFFICULTY["medium"])


def _utc(dt: Optional[datetime]) -> datetime:
    if dt is None:
        return datetime.now(timezone.utc)
    return dt.astimezone(timezone.utc) if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


# --- Tier settings ----------------------------------------------------------------

def tier_thresholds(db: Session) -> dict[str, int]:
    """{tier: solves needed}, from the admin setting; the defaults if it's malformed."""
    value = settings_service.get_json(db, settings_service.TIER_THRESHOLDS)
    default = settings_service.JSON_DEFAULTS[settings_service.TIER_THRESHOLDS]
    if (not isinstance(value, list) or len(value) != len(TIERS)
            or not all(isinstance(v, int) and v > 0 for v in value)
            or any(a >= b for a, b in zip(value, value[1:]))):
        value = default
    return dict(zip(TIERS, value))


def tiers_enabled(db: Session, user: User) -> bool:
    groups = settings_service.get_json(db, settings_service.TIER_SINGLE_TIER_GROUPS) or []
    return not (user.class_group and user.class_group in groups)


def course_ended_at(db: Session) -> Optional[datetime]:
    value = settings_service.get_json(db, settings_service.COURSE_ENDED_AT)
    if not value:
        return None
    try:
        return _utc(datetime.fromisoformat(value))
    except (TypeError, ValueError):
        return None


def rules(tiers_on: bool = True) -> list[dict]:
    by_diff = "+{easy} Easy / +{medium} Medium / +{hard} Hard".format(**BY_DIFFICULTY)
    ranks = POINT_RULES["lab_finish_rank"]
    out = [
        {"label": "Solve a SQL practice question", "stars": by_diff},
        {"label": "Pass an ER practice question", "stars": by_diff},
    ]
    if settings.RA_ENABLED:
        out.append({"label": "Solve an RA practice question", "stars": by_diff})
    out += [
        {"label": "Complete a normalization practice question", "stars": by_diff},
        {"label": "Complete a lab (every task solved)",
         "stars": f"+{POINT_RULES['lab_task']} per task + {POINT_RULES['lab_complete_bonus']} bonus"},
        {"label": "Be the 1st / 2nd / 3rd student to complete a lab",
         "stars": f"+{ranks[1]} / +{ranks[2]} / +{ranks[3]}"},
        {"label": "Log in (once per day)", "stars": f"+{POINT_RULES['login_day']}"},
        {"label": f"Score {quest_service.PASS_PERCENT}% or more on a quest (once per quest)",
         "stars": "+{easy} Easy / +{medium} Medium / +{hard} Hard".format(**POINT_RULES["quest"])},
    ]
    tier_stars = POINT_RULES["topic_tier"]
    if tiers_on and any(tier_stars.values()):
        out.append({"label": "Reach Basic / Intermediate / Advanced / Master in a topic",
                    "stars": " / ".join(f"+{tier_stars[t]}" for t in TIERS)})
    badge_stars = sorted({b["stars"] for b in BADGES.values()})
    out.append({"label": "Earn a badge (see Badges)", "stars": f"+{badge_stars[0]} to +{badge_stars[-1]}"})
    return out


# --- What the student has earned ------------------------------------------------

def _earned_sql(db: Session, user_id: int) -> list[dict]:
    rows = (
        db.query(Question.id, Question.difficulty, UserProgress.first_completed_at, UserProgress.last_attempted_at)
        .join(UserProgress, UserProgress.question_id == Question.id)
        .filter(
            UserProgress.user_id == user_id,
            UserProgress.completed == 1,
            Question.is_deleted == 0,
            Question.owner_assessment_id.is_(None),
            Question.hide_correctness == 0,
        )
        .all()
    )
    return [
        {"reason": "sql_question", "source_key": f"question:{qid}", "question_id": qid,
         "amount": _difficulty_points(diff), "earned_at": first or last}
        for qid, diff, first, last in rows
    ]


def _earned_er(db: Session, user_id: int) -> list[dict]:
    """Passed = the conversation's last grade says "pass" (student_report's rule)."""
    rows = (
        db.query(ERDiagramQuestion.id, ERDiagramQuestion.difficulty_label,
                 ErdTutorConversation.last_submit_score, ErdTutorConversation.updated_at)
        .join(ErdTutorConversation, ErdTutorConversation.er_diagram_question_id == ERDiagramQuestion.id)
        .filter(
            ErdTutorConversation.user_id == user_id,
            ErdTutorConversation.context_type == "standalone",
            ErdTutorConversation.last_submit_score.isnot(None),
            ERDiagramQuestion.is_deleted == 0,
            ERDiagramQuestion.owner_assessment_id.is_(None),
        )
        .all()
    )
    passed = {}
    for qid, diff, raw_score, updated_at in rows:
        try:
            data = json.loads(raw_score)
        except (TypeError, ValueError):
            logger.warning("Unreadable last_submit_score for user %s", user_id)
            continue
        if isinstance(data, dict) and data.get("label") == "pass":
            passed[qid] = (diff, updated_at)
    if not passed:
        return []

    # Date each pass at the student's first passing submission, when one is recorded.
    first_pass = dict(
        db.query(ErSubmission.er_diagram_question_id, func.min(ErSubmission.created_at))
        .filter(
            ErSubmission.user_id == user_id,
            ErSubmission.er_diagram_question_id.in_(passed.keys()),
            ErSubmission.score_label == "pass",
        )
        .group_by(ErSubmission.er_diagram_question_id)
        .all()
    )
    return [
        {"reason": "er_question", "source_key": f"er_question:{qid}", "er_diagram_question_id": qid,
         "amount": _difficulty_points(diff), "earned_at": first_pass.get(qid) or updated_at}
        for qid, (diff, updated_at) in passed.items()
    ]


def _earned_ra(db: Session, user_id: int) -> list[dict]:
    """Solved = every part correct, as on the RA list (services/leaderboard.ra_completions)."""
    solved = leaderboard_service.ra_completions(db, user_id).get(user_id, {})
    if not solved:
        return []
    difficulty = dict(db.query(RAQuestion.id, RAQuestion.difficulty).filter(RAQuestion.id.in_(solved.keys())).all())
    return [
        {"reason": "ra_question", "source_key": f"ra_question:{qid}", "ra_question_id": qid,
         "amount": _difficulty_points(difficulty.get(qid)), "earned_at": solved_at}
        for qid, solved_at in solved.items()
    ]


def _earned_normalization(db: Session, user_id: int) -> list[dict]:
    """Completed = a submission was accepted (the Questions page's "Completed").
    There is no FK column for these, so the question is identified by ``source_key``."""
    completed = leaderboard_service.normalization_completions(db, user_id).get(user_id, {})
    if not completed:
        return []
    difficulty = dict(
        db.query(NormalizationQuestion.id, NormalizationQuestion.difficulty)
        .filter(NormalizationQuestion.id.in_(completed.keys())).all()
    )
    return [
        {"reason": "normalization_question", "source_key": f"normalization_question:{qid}",
         "amount": _difficulty_points(difficulty.get(qid)), "earned_at": completed_at}
        for qid, completed_at in completed.items()
    ]


def _completion_times(db: Session, lab_id: int, task_ids: list[int]) -> dict[int, datetime]:
    rows = (
        db.query(LabTaskSubmission.user_id, LabTaskSubmission.task_id, func.min(LabTaskSubmission.submitted_at))
        .join(User, User.id == LabTaskSubmission.user_id)
        .filter(
            LabTaskSubmission.lab_id == lab_id,
            LabTaskSubmission.task_id.in_(task_ids),
            LabTaskSubmission.is_correct == 1,
            User.role == UserRole.STUDENT,
            User.is_active == 1,
        )
        .group_by(LabTaskSubmission.user_id, LabTaskSubmission.task_id)
        .all()
    )
    firsts: dict[int, list[datetime]] = defaultdict(list)
    for uid, _tid, first in rows:
        firsts[uid].append(_utc(first))
    return {uid: max(times) for uid, times in firsts.items() if len(times) == len(task_ids)}


def _earned_labs(db: Session, user_id: int) -> list[dict]:
    solved_labs = [
        lab_id for (lab_id,) in
        db.query(LabTaskSubmission.lab_id)
        .filter(LabTaskSubmission.user_id == user_id, LabTaskSubmission.is_correct == 1)
        .distinct()
        .all()
    ]
    if not solved_labs:
        return []
    labs = (
        db.query(Lab.id)
        .filter(
            Lab.id.in_(solved_labs),
            Lab.is_published == 1,
            Lab.is_deleted == 0,
            Lab.owner_assessment_id.is_(None),
            func.coalesce(Lab.hide_correctness, 0) == 0,
        )
        .all()
    )

    earned = []
    for (lab_id,) in labs:
        task_ids = [
            tid for (tid,) in
            db.query(LabTask.id).filter(LabTask.lab_id == lab_id, LabTask.is_deleted == 0).all()
        ]
        if not task_ids:
            continue
        completions = _completion_times(db, lab_id, task_ids)
        if user_id not in completions:
            continue
        finished_at = completions[user_id]
        earned.append({
            "reason": "lab_complete", "source_key": f"lab:{lab_id}", "lab_id": lab_id,
            "amount": POINT_RULES["lab_task"] * len(task_ids) + POINT_RULES["lab_complete_bonus"],
            "earned_at": finished_at,
        })
        order = sorted(completions.items(), key=lambda kv: (kv[1], kv[0]))
        rank = next(i for i, (uid, _t) in enumerate(order, start=1) if uid == user_id)
        bonus = POINT_RULES["lab_finish_rank"].get(rank)
        if bonus:
            earned.append({
                "reason": "lab_finish_rank", "source_key": f"lab:{lab_id}", "lab_id": lab_id,
                "amount": bonus, "earned_at": finished_at,
            })
    return earned


def _earned_quests(quests: list[dict]) -> list[dict]:
    return [
        {"reason": "quest", "source_key": f"quest:{q['quest_id']}", "amount": q["stars"], "earned_at": q["passed_at"]}
        for q in quests if q["passed_at"] is not None
    ]


def _login_time(login_date: date, created_at: Optional[datetime]) -> datetime:
    if created_at is not None and _utc(created_at).astimezone(SGT).date() == login_date:
        return _utc(created_at)
    return datetime.combine(login_date, time.min, tzinfo=SGT)


def _login_days(db: Session, user_id: int) -> dict[date, datetime]:
    """{SGT login date: when} for every day in ``login_activities`` (one row per
    student per SGT calendar day, written at login)."""
    rows = db.query(LoginActivity.login_date, LoginActivity.created_at).filter(LoginActivity.user_id == user_id).all()
    return {login_date: _login_time(login_date, created_at) for login_date, created_at in rows}


def _earned_logins(days: dict[date, datetime]) -> list[dict]:
    return [
        {"reason": "login_day", "source_key": f"login_day:{login_date.isoformat()}",
         "amount": POINT_RULES["login_day"], "earned_at": when}
        for login_date, when in days.items()
    ]


def _login_day_title(source_key: str) -> str:
    d = date.fromisoformat(source_key.split(":", 1)[1])
    return f"{d.day} {d:%b %Y}"


# --- Tiered topic badges -----------------------------------------------------------

def _tier_events(db: Session, user_id: int, sql: list[dict], er: list[dict], ra: list[dict],
                 quests: list[dict]) -> tuple[dict[str, list[datetime]], dict[str, list[datetime]]]:
    topics: dict[str, list[datetime]] = defaultdict(list)

    sql_times = {e["question_id"]: _utc(e["earned_at"]) for e in sql}
    if sql_times:
        tags = (
            db.query(QuestionConcept.question_id, SqlConcept.slug)
            .join(SqlConcept, SqlConcept.id == QuestionConcept.concept_id)
            .filter(QuestionConcept.question_id.in_(sql_times.keys()), SqlConcept.is_active == 1)
            .all()
        )
        for qid, slug in tags:
            topics[f"sql:{slug}"].append(sql_times[qid])

    for e in er:
        topics["erd"].append(_utc(e["earned_at"]))
    for e in ra:
        topics["ra"].append(_utc(e["earned_at"]))

    normalization = (
        db.query(func.min(NormalizationSubmission.created_at))
        .join(NormalizationQuestion, NormalizationQuestion.id == NormalizationSubmission.question_id)
        .filter(
            NormalizationSubmission.user_id == user_id,
            NormalizationSubmission.overall_percent >= NORMALIZATION_TIER_PERCENT,
            NormalizationQuestion.is_deleted == 0,
            NormalizationQuestion.owner_assessment_id.is_(None),
            NormalizationQuestion.hide_correctness == 0,
        )
        .group_by(NormalizationSubmission.question_id)
        .all()
    )
    topics["normalization"].extend(_utc(first) for (first,) in normalization)

    graph_tasks = (
        db.query(func.min(LabTaskSubmission.submitted_at))
        .join(LabTask, LabTask.id == LabTaskSubmission.task_id)
        .join(Lab, Lab.id == LabTaskSubmission.lab_id)
        .filter(
            LabTaskSubmission.user_id == user_id,
            LabTaskSubmission.is_correct == 1,
            LabTask.is_deleted == 0,
            Lab.lab_type == "graph",
            Lab.is_published == 1,
            Lab.is_deleted == 0,
            Lab.owner_assessment_id.is_(None),
            func.coalesce(Lab.hide_correctness, 0) == 0,
        )
        .group_by(LabTaskSubmission.task_id)
        .all()
    )
    topics["graph"].extend(_utc(first) for (first,) in graph_tasks)

    completed = defaultdict(list, {topic: list(times) for topic, times in topics.items()})
    qualifying = defaultdict(list, {topic: list(times) for topic, times in topics.items()})
    for q in quests:
        for topic in q["topics"]:
            completed[topic].append(_utc(q["completed_at"]))
            if q["passed_at"] is not None:
                qualifying[topic].append(_utc(q["passed_at"]))
    return ({topic: times for topic, times in completed.items() if times},
            {topic: times for topic, times in qualifying.items() if times})


def _counted(times: list[datetime]) -> list[datetime]:
    per_day: dict[date, int] = defaultdict(int)
    out = []
    for t in sorted(times):
        day = t.astimezone(SGT).date()
        if per_day[day] < TIER_DAILY_LIMIT:
            per_day[day] += 1
            out.append(t)
    return out


def _earned_tiers(events: tuple[dict[str, list[datetime]], dict[str, list[datetime]]],
                  thresholds: dict[str, int], tiers_on: bool) -> list[dict]:
    completed, qualifying = events
    earned = []
    for topic in set(completed) | set(qualifying):
        counted_completed = _counted(completed.get(topic, []))
        counted_qualifying = _counted(qualifying.get(topic, []))
        for tier in TIERS:
            needed = thresholds[tier]
            counted = counted_completed if tier == "basic" else counted_qualifying
            if len(counted) < needed:
                break
            earned.append({
                "reason": "topic_tier", "source_key": f"tier:{topic}:{tier}",
                "amount": POINT_RULES["topic_tier"][tier] if tiers_on else 0,
                "earned_at": counted[needed - 1],
            })
    return earned


# --- Single-tier badges --------------------------------------------------------------

def _badge(key: str, earned_at: datetime) -> dict:
    return {"reason": "badge", "source_key": f"badge:{key}", "amount": BADGES[key]["stars"], "earned_at": earned_at}


def _first_submission(db: Session, user_id: int) -> Optional[datetime]:
    candidates = [
        db.query(func.min(Attempt.submitted_at)).join(Question, Question.id == Attempt.question_id)
        .filter(Attempt.user_id == user_id, Question.owner_assessment_id.is_(None)).scalar(),
        db.query(func.min(LabTaskSubmission.submitted_at)).join(Lab, Lab.id == LabTaskSubmission.lab_id)
        .filter(LabTaskSubmission.user_id == user_id, Lab.owner_assessment_id.is_(None)).scalar(),
        db.query(func.min(ErSubmission.created_at))
        .join(ERDiagramQuestion, ERDiagramQuestion.id == ErSubmission.er_diagram_question_id)
        .filter(ErSubmission.user_id == user_id, ERDiagramQuestion.owner_assessment_id.is_(None)).scalar(),
        db.query(func.min(RAAttempt.created_at)).join(RAQuestion, RAQuestion.id == RAAttempt.question_id)
        .filter(RAAttempt.user_id == user_id, RAQuestion.owner_assessment_id.is_(None)).scalar(),
        db.query(func.min(NormalizationSubmission.created_at))
        .join(NormalizationQuestion, NormalizationQuestion.id == NormalizationSubmission.question_id)
        .filter(NormalizationSubmission.user_id == user_id, NormalizationQuestion.owner_assessment_id.is_(None))
        .scalar(),
    ]
    times = [_utc(t) for t in candidates if t is not None]
    return min(times) if times else None


def _streak_reached(days: dict[date, datetime], length: int) -> Optional[datetime]:
    run, previous = 0, None
    for day in sorted(days):
        run = run + 1 if previous is not None and day == previous + timedelta(days=1) else 1
        previous = day
        if run == length:
            return days[day]
    return None


def _top_ranker_winners(db: Session, class_group: str, ended_at: datetime) -> set[int]:
    key = (class_group, ended_at.isoformat())
    if key not in _TOP_RANKER_WINNERS:
        board = leaderboard_service.overall_leaderboard(db, class_group=class_group, before=ended_at)
        _TOP_RANKER_WINNERS[key] = {
            row["student_id"] for row in board["rows"] if row["rank"] == 1 and row["total"] > 0
        }
    return _TOP_RANKER_WINNERS[key]


def _earned_badges(db: Session, user: User, days: dict[date, datetime]) -> list[dict]:
    earned = []
    first = _first_submission(db, user.id)
    if first is not None:
        earned.append(_badge("first_attempt", first))
    for key, length in STREAK_BADGES.items():
        reached = _streak_reached(days, length)
        if reached is not None:
            earned.append(_badge(key, reached))
    ended_at = course_ended_at(db)
    if ended_at is not None and user.class_group and datetime.now(timezone.utc) >= ended_at:
        if user.id in _top_ranker_winners(db, user.class_group, ended_at):
            earned.append(_badge("top_ranker", ended_at))
    return earned


# --- Ledger ---------------------------------------------------------------------

def sync_points(db: Session, user: User) -> int:
    """Credit anything this student has earned but not been credited for. Returns
    the number of new rows. Safe to call on every read and concurrently."""
    credited = {
        (reason, key) for reason, key in
        db.query(PointEvent.reason, PointEvent.source_key).filter(PointEvent.user_id == user.id).all()
    }
    sql = _earned_sql(db, user.id)
    er = _earned_er(db, user.id)
    ra = _earned_ra(db, user.id)
    quests = quest_service.quest_progress(db, user.id)
    days = _login_days(db, user.id)
    tiers = _earned_tiers(_tier_events(db, user.id, sql, er, ra, quests), tier_thresholds(db),
                          tiers_enabled(db, user))
    earned = (sql + er + ra + _earned_normalization(db, user.id) + _earned_labs(db, user.id)
              + _earned_quests(quests) + _earned_logins(days) + tiers + _earned_badges(db, user, days))
    new_rows = [
        PointEvent(user_id=user.id, **{**e, "earned_at": _utc(e["earned_at"])})
        for e in earned if (e["reason"], e["source_key"]) not in credited
    ]
    if not new_rows:
        return 0
    db.add_all(new_rows)
    try:
        db.commit()
    except IntegrityError:
        # A concurrent request credited the same award first; the unique constraint
        # stopped the duplicate, so the ledger is already right.
        db.rollback()
        return 0
    return len(new_rows)


def badges(db: Session, user_id: int) -> dict:
    questions = {
        qid: _difficulty_points(diff) for qid, diff in
        db.query(Question.id, Question.difficulty).filter(
            Question.is_published == 1, Question.is_deleted == 0, Question.owner_assessment_id.is_(None),
        ).all()
    }
    er_questions = {
        qid: _difficulty_points(diff) for qid, diff in
        db.query(ERDiagramQuestion.id, ERDiagramQuestion.difficulty_label).filter(
            ERDiagramQuestion.is_published == 1, ERDiagramQuestion.is_deleted == 0,
            ERDiagramQuestion.owner_assessment_id.is_(None),
        ).all()
    }
    ra_questions = {
        qid: _difficulty_points(diff) for qid, diff in
        db.query(RAQuestion.id, RAQuestion.difficulty).filter(
            RAQuestion.is_published == 1, RAQuestion.is_deleted == 0, RAQuestion.owner_assessment_id.is_(None),
        ).all()
    } if settings.RA_ENABLED else {}
    normalization_questions = {
        qid: _difficulty_points(diff) for qid, diff in
        db.query(NormalizationQuestion.id, NormalizationQuestion.difficulty).filter(
            NormalizationQuestion.is_published == 1, NormalizationQuestion.is_deleted == 0,
            NormalizationQuestion.owner_assessment_id.is_(None),
        ).all()
    }
    labs = {
        lab_id: POINT_RULES["lab_task"] * n_tasks + POINT_RULES["lab_complete_bonus"]
        for lab_id, n_tasks in
        db.query(Lab.id, func.count(LabTask.id))
        .join(LabTask, LabTask.lab_id == Lab.id)
        .filter(
            Lab.is_published == 1, Lab.is_deleted == 0, Lab.owner_assessment_id.is_(None),
            LabTask.is_deleted == 0,
        )
        .group_by(Lab.id)
        .all()
    }

    hidden = (
        {f"question:{i}" for (i,) in db.query(Question.id).filter(Question.hide_correctness == 1)}
        | {f"lab:{i}" for (i,) in db.query(Lab.id).filter(Lab.hide_correctness == 1)}
        | {f"ra_question:{i}" for (i,) in db.query(RAQuestion.id).filter(RAQuestion.hide_correctness == 1)}
        | {f"normalization_question:{i}" for (i,) in
           db.query(NormalizationQuestion.id).filter(NormalizationQuestion.hide_correctness == 1)}
    )
    earned = {
        key for (key,) in
        db.query(PointEvent.source_key).filter(
            PointEvent.user_id == user_id,
            PointEvent.reason.in_(("sql_question", "er_question", "ra_question",
                                   "normalization_question", "lab_complete", "quest")),
        ).all()
    } - hidden

    return {
        "questions": questions,
        "er_questions": er_questions,
        "ra_questions": ra_questions,
        "normalization_questions": normalization_questions,
        "labs": labs,
        "quests": quest_service.published_quest_stars(db),
        "lab_task": POINT_RULES["lab_task"],
        "lab_complete_bonus": POINT_RULES["lab_complete_bonus"],
        "lab_finish_rank": POINT_RULES["lab_finish_rank"],
        "earned": sorted(earned),
    }


def summary(db: Session, user_id: int) -> dict:
    balance, lifetime = (
        db.query(
            func.coalesce(func.sum(PointEvent.amount), 0),
            func.coalesce(func.sum(case((PointEvent.amount > 0, PointEvent.amount), else_=0)), 0),
        )
        .filter(PointEvent.user_id == user_id)
        .one()
    )
    return {"balance": int(balance), "lifetime": int(lifetime)}


def _topic_labels(db: Session, topics) -> dict[str, str]:
    slugs = [t.split(":", 1)[1] for t in topics if t.startswith("sql:")]
    names = dict(db.query(SqlConcept.slug, SqlConcept.display_name).filter(SqlConcept.slug.in_(slugs)).all()) \
        if slugs else {}
    return {
        t: (f"SQL · {names.get(t.split(':', 1)[1], t.split(':', 1)[1])}" if t.startswith("sql:")
            else TOPIC_LABELS.get(t, t))
        for t in topics
    }


def history(db: Session, user_id: int) -> list[dict]:
    events = (
        db.query(PointEvent)
        .filter(PointEvent.user_id == user_id)
        .filter(~((PointEvent.reason == "topic_tier") & (PointEvent.amount == 0)))
        .order_by(PointEvent.earned_at.desc(), PointEvent.id.desc())
        .all()
    )

    def titles(model, ids):
        ids = {i for i in ids if i is not None}
        return dict(db.query(model.id, model.title).filter(model.id.in_(ids)).all()) if ids else {}

    def key_id(source_key: str) -> Optional[int]:
        try:
            return int(source_key.split(":", 1)[1])
        except (IndexError, ValueError):
            return None

    q_titles = titles(Question, (e.question_id for e in events))
    er_titles = titles(ERDiagramQuestion, (e.er_diagram_question_id for e in events))
    lab_titles = titles(Lab, (e.lab_id for e in events))
    ra_titles = titles(RAQuestion, (e.ra_question_id for e in events))
    norm_titles = titles(NormalizationQuestion,
                         (key_id(e.source_key) for e in events if e.reason == "normalization_question"))
    quest_titles = titles(Quest, (key_id(e.source_key) for e in events if e.reason == "quest"))
    # "tier:sql:inner_join:advanced" -> topic "sql:inner_join", tier "advanced"
    tier_parts = {e.id: e.source_key.split(":", 1)[1].rsplit(":", 1) for e in events if e.reason == "topic_tier"}
    topic_labels = _topic_labels(db, {topic for topic, _tier in tier_parts.values()})

    def item_title(e: PointEvent) -> Optional[str]:
        if e.reason == "login_day":
            return _login_day_title(e.source_key)
        if e.reason == "topic_tier":
            topic, tier = tier_parts[e.id]
            return f"{TIER_LABELS.get(tier, tier)} · {topic_labels.get(topic, topic)}"
        if e.reason == "badge":
            badge = BADGES.get(e.source_key.split(":", 1)[1])
            return badge["name"] if badge else None
        if e.reason == "normalization_question":
            return norm_titles.get(key_id(e.source_key))
        if e.reason == "quest":
            return quest_titles.get(key_id(e.source_key))
        return (q_titles.get(e.question_id) or er_titles.get(e.er_diagram_question_id)
                or lab_titles.get(e.lab_id) or ra_titles.get(e.ra_question_id))

    return [
        {
            "id": e.id,
            "reason": e.reason,
            "label": REASON_LABELS.get(e.reason, e.reason),
            "item_title": item_title(e),
            "amount": e.amount,
            "earned_at": e.earned_at,
        }
        for e in events
    ]


def topic_tiers(db: Session, user: User) -> dict:
    thresholds = tier_thresholds(db)
    sql = _earned_sql(db, user.id)
    er = _earned_er(db, user.id)
    ra = _earned_ra(db, user.id)
    completed, qualifying = _tier_events(db, user.id, sql, er, ra, quest_service.quest_progress(db, user.id))
    counted_completed = {topic: len(_counted(times)) for topic, times in completed.items()}
    counted_qualifying = {topic: len(_counted(times)) for topic, times in qualifying.items()}

    reached: dict[str, int] = {}
    for (source_key,) in db.query(PointEvent.source_key).filter(
            PointEvent.user_id == user.id, PointEvent.reason == "topic_tier"):
        topic, tier = source_key.split(":", 1)[1].rsplit(":", 1)
        if tier in TIERS:
            reached[topic] = max(reached.get(topic, -1), TIERS.index(tier))

    topics = set(counted_completed) | set(counted_qualifying) | set(reached)
    labels = _topic_labels(db, topics)
    rows = []
    for topic in topics:
        level = reached.get(topic, -1)
        next_tier = TIERS[level + 1] if level + 1 < len(TIERS) else None
        # Progress toward the next tier: completed items for Basic, qualifying ones after.
        counted = counted_completed if next_tier == "basic" else counted_qualifying
        rows.append({
            "topic": topic,
            "label": labels[topic],
            "tier": TIERS[level] if level >= 0 else None,
            "counted": counted.get(topic, 0),
            "next_tier": next_tier,
            "next_threshold": thresholds[next_tier] if next_tier else None,
        })
    rows.sort(key=lambda r: (-(TIERS.index(r["tier"]) if r["tier"] else -1), -r["counted"], r["label"].lower()))

    total_topics = (
        db.query(func.count(SqlConcept.id)).filter(SqlConcept.is_active == 1).scalar()
        + len(TOPIC_LABELS) - (0 if settings.RA_ENABLED else 1)
    )
    return {
        "thresholds": thresholds,
        "daily_limit": TIER_DAILY_LIMIT,
        "topics": rows,
        "topics_not_started": max(total_topics - len(rows), 0),
    }


def badge_catalogue(db: Session, user_id: int) -> list[dict]:
    earned = dict(
        db.query(PointEvent.source_key, PointEvent.earned_at)
        .filter(PointEvent.user_id == user_id, PointEvent.reason == "badge").all()
    )
    return [
        {"key": key, **{k: badge[k] for k in ("name", "description", "condition", "stars")},
         "earned_at": earned.get(f"badge:{key}")}
        for key, badge in BADGES.items()
    ]
