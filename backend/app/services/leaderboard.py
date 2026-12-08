"""Student leaderboards: per-lab ranking and an overall practice-completion ranking.

Both builders return *unmasked* payloads (full names, emails, student ids) so they
can be cached once and shared by every viewer; ``apply_viewer`` then strips or masks
identity for student viewers. Masking happens here on the server so other students'
real names and emails never reach a student's browser.

Completion semantics deliberately mirror the existing code so the leaderboard never
disagrees with other screens:
  - a lab task is solved once the student has any correct submission for it, and a
    lab is complete when every non-deleted task is solved (``lab_analytics`` /
    ``student_report.labs_completed_by_type``);
  - SQL/ER counts follow ``student_report.sql_questions_completed`` /
    ``erd_questions_completed``, batched across all students;
  - an RA question is solved when every part is (``services/ra/questions.py``), and a
    normalization question is completed once a submission is accepted.
The overall counts additionally leave out items that hide correctness from students.
"""
import copy
import json
import logging
from collections import defaultdict
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.models.er_diagram_question import ERDiagramQuestion
from app.models.er_submission import ErSubmission
from app.models.erd_tutor_conversation import ErdTutorConversation
from app.models.lab import Lab
from app.models.lab_task import LabTask
from app.models.lab_task_submission import LabTaskSubmission
from app.models.normalization import NormalizationQuestion, NormalizationSubmission
from app.models.progress import UserProgress
from app.models.question import Question
from app.models.ra_attempt import RAAttempt
from app.models.ra_question import RAQuestion
from app.models.ra_question_part import RAQuestionPart
from app.models.user import User, UserRole

logger = logging.getLogger(__name__)

# An RA attempt counts as correct when staff overrode it to correct, or the grader
# said so and nobody overrode it (same rule as services/ra/assessment.py).
RA_EFFECTIVE_CORRECT = func.coalesce(RAAttempt.override_is_correct, RAAttempt.is_correct)

TASK_SOLVED = "solved"
TASK_ATTEMPTED = "attempted"
TASK_NOT_ATTEMPTED = "not_attempted"


def mask_name(name: Optional[str]) -> str:
    if not name or not name.strip():
        return "Student"
    return " ".join(w[:2] + "*" * max(len(w) - 2, 0) for w in name.split())


def _display_name(name: Optional[str], email: str) -> str:
    return name.strip() if name and name.strip() else email


def class_groups(db: Session) -> list[str]:
    rows = (
        db.query(User.class_group)
        .filter(
            User.role == UserRole.STUDENT,
            User.is_active == 1,
            User.class_group.isnot(None),
        )
        .distinct()
        .all()
    )
    return sorted(g for (g,) in rows if g)


def _assign_ranks(rows: list[dict], key) -> None:
    prev = None
    for idx, row in enumerate(rows):
        k = key(row)
        if k != prev:
            row["rank"] = idx + 1
            prev = k
        else:
            row["rank"] = rows[idx - 1]["rank"]


def lab_leaderboard(db: Session, lab_id: int, class_group: Optional[str] = None) -> Optional[dict]:
    """Rank the students who have submitted to one practice lab.

    Ordered by tasks solved (desc), ties broken by ``finished_at`` (asc): the time the
    student reached their current score, i.e. the latest of their first-correct
    submissions. Students with no submission to the lab are not listed. Returns
    ``None`` if the lab doesn't exist or is an assessment-owned clone.
    """
    lab = (
        db.query(Lab)
        .filter(Lab.id == lab_id, Lab.is_deleted == 0, Lab.owner_assessment_id.is_(None))
        .first()
    )
    if lab is None:
        return None

    tasks = (
        db.query(LabTask)
        .filter(LabTask.lab_id == lab_id, LabTask.is_deleted == 0)
        .order_by(LabTask.order_index.asc())
        .all()
    )
    task_ids = [t.id for t in tasks]
    task_id_set = set(task_ids)

    sub_q = (
        db.query(
            LabTaskSubmission.user_id,
            LabTaskSubmission.task_id,
            LabTaskSubmission.is_correct,
            LabTaskSubmission.submitted_at,
        )
        .join(User, User.id == LabTaskSubmission.user_id)
        .filter(
            LabTaskSubmission.lab_id == lab_id,
            User.role == UserRole.STUDENT,
            User.is_active == 1,
        )
    )
    if class_group is not None:
        sub_q = sub_q.filter(User.class_group == class_group)
    submissions = sub_q.order_by(
        LabTaskSubmission.submitted_at.asc(), LabTaskSubmission.id.asc()
    ).all()

    # Per student: submission count, tasks touched, and first-correct time per task.
    sub_count: dict[int, int] = defaultdict(int)
    attempted: dict[int, set] = defaultdict(set)
    first_correct: dict[int, dict[int, datetime]] = defaultdict(dict)
    for user_id, task_id, is_correct, submitted_at in submissions:
        if task_id not in task_id_set:
            continue  # submission to a since-deleted task
        sub_count[user_id] += 1
        attempted[user_id].add(task_id)
        if is_correct == 1 and task_id not in first_correct[user_id]:
            first_correct[user_id][task_id] = submitted_at

    user_ids = list(sub_count.keys())
    user_meta = {
        uid: (name, email, group)
        for uid, name, email, group in (
            db.query(User.id, User.name, User.email, User.class_group)
            .filter(User.id.in_(user_ids))
            .all()
        )
    } if user_ids else {}

    rows = []
    for uid in user_ids:
        name, email, group = user_meta[uid]
        solved = first_correct.get(uid, {})
        finished_at = max(solved.values()) if solved else None
        rows.append({
            "rank": 0,
            "student_id": uid,
            "display_name": _display_name(name, email),
            "name": name,
            "email": email,
            "class_group": group,
            "tasks_correct": len(solved),
            "total_tasks": len(tasks),
            "task_status": [
                TASK_SOLVED if tid in solved
                else TASK_ATTEMPTED if tid in attempted[uid]
                else TASK_NOT_ATTEMPTED
                for tid in task_ids
            ],
            "submissions": sub_count[uid],
            "finished_at": finished_at,
            "completed": len(tasks) > 0 and len(solved) == len(tasks),
            "is_me": False,
        })

    # Students with nothing solved have no finished_at; they sort after everyone
    # with the same (zero) score that does — i.e. among themselves, by name.
    rows.sort(key=lambda r: (
        -r["tasks_correct"],
        r["finished_at"] is None,
        r["finished_at"] or datetime.min,
        r["display_name"].lower(),
    ))
    _assign_ranks(rows, key=lambda r: (r["tasks_correct"], r["finished_at"]))

    return {
        "lab_id": lab.id,
        "title": lab.title,
        "lab_type": lab.lab_type,
        "tasks": [
            {"task_id": t.id, "title": t.title, "order_index": t.order_index}
            for t in tasks
        ],
        "rows": rows,
        "class_groups": class_groups(db),
        "my_rank": None,
        "correctness_hidden": False,
    }


# --- Overall: what each student has completed, and when -------------------------
#
# Each helper returns {user_id: {item_id: completed_at}} for practice items only.
# Items that hide correctness from students are left out: counting them would let
# a student see a submission was right. The completion time lets the Top Ranker
# badge (services/points.py) rank only work done before the course ended.

def _utc(dt: Optional[datetime]) -> Optional[datetime]:
    """Comparable timestamps: naive values (SQLite) are already UTC."""
    if dt is None:
        return None
    return dt.astimezone(timezone.utc) if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _sql_completions(db: Session) -> dict[int, dict[int, datetime]]:
    rows = (
        db.query(UserProgress.user_id, UserProgress.question_id,
                 UserProgress.first_completed_at, UserProgress.last_attempted_at)
        .join(Question, UserProgress.question_id == Question.id)
        .filter(
            UserProgress.completed == 1,
            Question.is_deleted == 0,
            Question.owner_assessment_id.is_(None),
            Question.hide_correctness == 0,
        )
        .all()
    )
    out: dict[int, dict[int, datetime]] = defaultdict(dict)
    for uid, qid, first, last in rows:
        out[uid][qid] = _utc(first or last)
    return out


def _erd_completions(db: Session) -> dict[int, dict[int, datetime]]:
    rows = (
        db.query(ErdTutorConversation.user_id, ErdTutorConversation.er_diagram_question_id,
                 ErdTutorConversation.last_submit_score, ErdTutorConversation.updated_at)
        .join(
            ERDiagramQuestion,
            ERDiagramQuestion.id == ErdTutorConversation.er_diagram_question_id,
        )
        .filter(
            ErdTutorConversation.context_type == "standalone",
            ErdTutorConversation.er_diagram_question_id.isnot(None),
            ErdTutorConversation.last_submit_score.isnot(None),
            ERDiagramQuestion.is_deleted == 0,
            ERDiagramQuestion.owner_assessment_id.is_(None),
        )
        .all()
    )
    passed: dict[int, dict[int, datetime]] = defaultdict(dict)
    for user_id, qid, raw_score, updated_at in rows:
        try:
            data = json.loads(raw_score)
        except (TypeError, ValueError):
            logger.warning("Unreadable last_submit_score for user %s", user_id)
            continue
        if isinstance(data, dict) and data.get("label") == "pass":
            passed[user_id][qid] = _utc(updated_at)
    if not passed:
        return passed

    first_pass = (
        db.query(ErSubmission.user_id, ErSubmission.er_diagram_question_id, func.min(ErSubmission.created_at))
        .filter(ErSubmission.score_label == "pass")
        .group_by(ErSubmission.user_id, ErSubmission.er_diagram_question_id)
        .all()
    )
    for user_id, qid, first in first_pass:
        if first is not None and qid in passed.get(user_id, {}):
            passed[user_id][qid] = _utc(first)
    return passed


def _lab_completions(db: Session) -> dict[int, dict[int, datetime]]:
    lab_task_counts = dict(
        db.query(LabTask.lab_id, func.count(LabTask.id))
        .join(Lab, Lab.id == LabTask.lab_id)
        .filter(
            Lab.is_published == 1,
            Lab.is_deleted == 0,
            Lab.owner_assessment_id.is_(None),
            func.coalesce(Lab.hide_correctness, 0) == 0,
            LabTask.is_deleted == 0,
        )
        .group_by(LabTask.lab_id)
        .all()
    )
    if not lab_task_counts:
        return {}

    first_correct = (
        db.query(
            LabTaskSubmission.user_id,
            LabTaskSubmission.lab_id,
            LabTaskSubmission.task_id,
            func.min(LabTaskSubmission.submitted_at),
        )
        .join(LabTask, LabTask.id == LabTaskSubmission.task_id)
        .filter(
            LabTaskSubmission.lab_id.in_(lab_task_counts.keys()),
            LabTaskSubmission.is_correct == 1,
            LabTask.is_deleted == 0,
        )
        .group_by(LabTaskSubmission.user_id, LabTaskSubmission.lab_id, LabTaskSubmission.task_id)
        .all()
    )
    solved: dict[tuple[int, int], list[datetime]] = defaultdict(list)
    for user_id, lab_id, _task_id, first in first_correct:
        solved[(user_id, lab_id)].append(_utc(first))
    out: dict[int, dict[int, datetime]] = defaultdict(dict)
    for (user_id, lab_id), times in solved.items():
        if len(times) >= lab_task_counts[lab_id]:
            out[user_id][lab_id] = max(times)
    return out


def ra_completions(db: Session, user_id: Optional[int] = None) -> dict[int, dict[int, datetime]]:
    """Solved RA practice questions (every part correct, the rule the RA list
    uses), dated at the latest part's first correct attempt. Empty while RA is off.
    ``user_id`` limits it to one student (stars, services/points.py)."""
    if not settings.RA_ENABLED:
        return {}
    part_question = dict(
        db.query(RAQuestionPart.id, RAQuestionPart.question_id)
        .join(RAQuestion, RAQuestion.id == RAQuestionPart.question_id)
        .filter(
            RAQuestionPart.is_deleted == 0,
            RAQuestion.is_deleted == 0,
            RAQuestion.owner_assessment_id.is_(None),
            RAQuestion.hide_correctness == 0,
        )
        .all()
    )
    if not part_question:
        return {}
    parts_per_question: dict[int, int] = defaultdict(int)
    for qid in part_question.values():
        parts_per_question[qid] += 1

    attempts_q = (
        db.query(RAAttempt.user_id, RAAttempt.part_id, func.min(RAAttempt.created_at))
        .filter(RAAttempt.part_id.in_(part_question.keys()), RA_EFFECTIVE_CORRECT == 1)
    )
    if user_id is not None:
        attempts_q = attempts_q.filter(RAAttempt.user_id == user_id)
    first_correct = attempts_q.group_by(RAAttempt.user_id, RAAttempt.part_id).all()
    solved: dict[tuple[int, int], list[datetime]] = defaultdict(list)
    for user_id, part_id, first in first_correct:
        solved[(user_id, part_question[part_id])].append(_utc(first))
    out: dict[int, dict[int, datetime]] = defaultdict(dict)
    for (user_id, qid), times in solved.items():
        if len(times) == parts_per_question[qid]:
            out[user_id][qid] = max(times)
    return out


def normalization_completions(db: Session, user_id: Optional[int] = None) -> dict[int, dict[int, datetime]]:
    """Normalization practice questions with an accepted submission (the
    Questions page's "Completed"), dated at the first accepted one. ``user_id``
    limits it to one student (stars, services/points.py)."""
    rows_q = (
        db.query(NormalizationSubmission.user_id, NormalizationSubmission.question_id,
                 func.min(NormalizationSubmission.created_at))
        .join(NormalizationQuestion, NormalizationQuestion.id == NormalizationSubmission.question_id)
        .filter(
            NormalizationSubmission.decision == "accepted",
            NormalizationQuestion.is_deleted == 0,
            NormalizationQuestion.owner_assessment_id.is_(None),
            NormalizationQuestion.hide_correctness == 0,
        )
    )
    if user_id is not None:
        rows_q = rows_q.filter(NormalizationSubmission.user_id == user_id)
    rows = rows_q.group_by(NormalizationSubmission.user_id, NormalizationSubmission.question_id).all()
    out: dict[int, dict[int, datetime]] = defaultdict(dict)
    for user_id, qid, first in rows:
        out[user_id][qid] = _utc(first)
    return out


def overall_leaderboard(db: Session, class_group: Optional[str] = None,
                        before: Optional[datetime] = None) -> dict:
    """Rank every active student by SQL + ER + labs + RA + normalization completed
    (ties share a rank). With ``before``, only completions earlier than it count."""
    student_q = db.query(User.id, User.name, User.email, User.class_group).filter(
        User.role == UserRole.STUDENT,
        User.is_active == 1,
    )
    if class_group is not None:
        student_q = student_q.filter(User.class_group == class_group)
    students = student_q.all()

    cutoff = _utc(before)

    def counts(completions: dict[int, dict[int, datetime]]) -> dict[int, int]:
        return {
            uid: sum(1 for t in items.values() if cutoff is None or (t is not None and t < cutoff))
            for uid, items in completions.items()
        }

    sql = counts(_sql_completions(db))
    erd = counts(_erd_completions(db))
    labs = counts(_lab_completions(db))
    ra = counts(ra_completions(db))
    norm = counts(normalization_completions(db))

    rows = []
    for uid, name, email, group in students:
        s, e, l = sql.get(uid, 0), erd.get(uid, 0), labs.get(uid, 0)
        r, n = ra.get(uid, 0), norm.get(uid, 0)
        rows.append({
            "rank": 0,
            "student_id": uid,
            "display_name": _display_name(name, email),
            "name": name,
            "email": email,
            "class_group": group,
            "sql_completed": s,
            "erd_completed": e,
            "labs_completed": l,
            "ra_completed": r,
            "normalization_completed": n,
            "total": s + e + l + r + n,
            "is_me": False,
        })

    rows.sort(key=lambda r: (-r["total"], r["display_name"].lower()))
    _assign_ranks(rows, key=lambda r: r["total"])

    return {
        "rows": rows,
        "class_groups": class_groups(db),
        "my_rank": None,
        "ra_enabled": bool(settings.RA_ENABLED),
    }


def apply_viewer(payload: dict, viewer: User) -> dict:
    if viewer.role != UserRole.STUDENT:
        return payload

    out = copy.deepcopy(payload)
    for row in out["rows"]:
        if row["student_id"] == viewer.id:
            row["is_me"] = True
            out["my_rank"] = row["rank"]
        else:
            row["display_name"] = mask_name(row["name"])
        row["student_id"] = None
        row["email"] = None
        row.pop("name", None)
    return out
