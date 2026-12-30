"""Class-wide staff analytics for normalization questions."""
from collections import defaultdict

from sqlalchemy.orm import Session

from app.models.normalization import NormalizationQuestion, NormalizationReview, NormalizationSubmission
from app.models.user import User, UserRole


def class_groups(db: Session) -> list[str]:
    rows = (
        db.query(User.class_group)
        .filter(User.class_group.isnot(None), User.class_group != "")
        .distinct()
        .order_by(User.class_group.asc())
        .all()
    )
    return [row[0] for row in rows]


def _iso(value) -> str | None:
    return value.isoformat() if value else None


def _review_pending(row, latest_review: dict) -> bool:
    latest = latest_review.get(row.id)
    return row.decision == "staff_review" or (
        latest is not None and latest.decision == "requested"
    )


def class_analytics(db: Session, class_group: str | None = None) -> dict:
    students_query = db.query(User).filter(User.role == UserRole.STUDENT)
    if class_group:
        students_query = students_query.filter(User.class_group == class_group)
    students = students_query.order_by(User.name, User.email).all()
    student_by_id = {student.id: student for student in students}

    questions = (
        db.query(NormalizationQuestion)
        .filter(
            NormalizationQuestion.is_deleted == 0,
            NormalizationQuestion.owner_assessment_id.is_(None),
        )
        .order_by(NormalizationQuestion.title, NormalizationQuestion.id)
        .all()
    )
    question_by_id = {question.id: question for question in questions}
    if not questions:
        return {
            "totals": {
                "submissions": 0,
                "students_engaged": 0,
                "registered_students": len(students),
                "average_score": None,
                "review_pending": 0,
                "questions": len(questions),
            },
            "questions": [],
            "students": [],
        }

    submissions = (
        db.query(
            NormalizationSubmission.id,
            NormalizationSubmission.user_id,
            NormalizationSubmission.question_id,
            NormalizationSubmission.created_at,
            NormalizationSubmission.overall_percent,
            NormalizationSubmission.decision,
        )
        .filter(
            NormalizationSubmission.user_id.in_(list(student_by_id)),
            NormalizationSubmission.question_id.in_(list(question_by_id)),
        )
        .order_by(NormalizationSubmission.created_at, NormalizationSubmission.id)
        .all()
    )
    reviews = (
        db.query(
            NormalizationReview.submission_id,
            NormalizationReview.decision,
            NormalizationReview.created_at,
            NormalizationReview.id,
        )
        .filter(NormalizationReview.submission_id.in_([row.id for row in submissions]))
        .order_by(NormalizationReview.created_at, NormalizationReview.id)
        .all()
    ) if submissions else []
    latest_review = {review.submission_id: review for review in reviews}

    by_student: dict[int, list] = defaultdict(list)
    by_question: dict[int, list] = defaultdict(list)
    pending_by_student: dict[int, int] = defaultdict(int)
    all_scores: list[int] = []
    pending_total = 0
    for row in submissions:
        by_student[row.user_id].append(row)
        by_question[row.question_id].append(row)
        if row.overall_percent is not None:
            all_scores.append(row.overall_percent)
        if _review_pending(row, latest_review):
            pending_total += 1
            pending_by_student[row.user_id] += 1

    question_rows = []
    for question in questions:
        rows = by_question[question.id]
        scores = [row.overall_percent for row in rows if row.overall_percent is not None]
        question_rows.append({
            "question_id": question.id,
            "title": question.title,
            "is_published": bool(question.is_published),
            "submissions": len(rows),
            "students_engaged": len({row.user_id for row in rows}),
            "accepted": sum(row.decision == "accepted" for row in rows),
            "average_score": round(sum(scores) / len(scores), 1) if scores else None,
            "review_pending": sum(_review_pending(row, latest_review) for row in rows),
        })

    student_rows = []
    for student in students:
        rows = by_student[student.id]
        if not rows:
            continue
        scores = [row.overall_percent for row in rows if row.overall_percent is not None]
        accepted_questions = {row.question_id for row in rows if row.decision == "accepted"}
        student_rows.append({
            "user_id": student.id,
            "email": student.email or "",
            "name": student.name,
            "class_group": student.class_group,
            "submissions": len(rows),
            "questions_tried": len({row.question_id for row in rows}),
            "questions_accepted": len(accepted_questions),
            "average_score": round(sum(scores) / len(scores), 1) if scores else None,
            "best_score": max(scores) if scores else None,
            "review_pending": pending_by_student[student.id],
            "first_activity_at": _iso(rows[0].created_at) if rows else None,
            "last_activity_at": _iso(rows[-1].created_at) if rows else None,
        })

    return {
        "totals": {
            "submissions": len(submissions),
            "students_engaged": sum(bool(rows) for rows in by_student.values()),
            "registered_students": len(students),
            "average_score": round(sum(all_scores) / len(all_scores), 1) if all_scores else None,
            "review_pending": pending_total,
            "questions": len(questions),
        },
        "questions": question_rows,
        "students": student_rows,
    }
