from datetime import datetime, timezone

from app.models.normalization import NormalizationQuestion, NormalizationReview, NormalizationSubmission
from app.models.user import User, UserRole


BASE = "/api/v1/normalization/analytics"


def test_class_analytics_summarizes_practice_and_limits_class(api):
    client, headers, sessions = api
    with sessions() as db:
        student_a = db.query(User).filter_by(email="student@normalization.test").one()
        student_b = db.query(User).filter_by(email="other@normalization.test").one()
        staff = db.query(User).filter_by(email="staff@normalization.test").one()
        student_a.name = "Ada Student"
        student_a.class_group = "A"
        student_b.class_group = "B"
        idle_student = User(
            email="idle@normalization.test", hashed_password="unused", role=UserRole.STUDENT,
            is_active=1, class_group="C",
        )
        db.add(idle_student)

        first = NormalizationQuestion(
            title="Course registration", difficulty="medium", scenario="Registration data.",
            relation_name="R", attributes=["A", "B"], statements=[{"id": "S1", "text": "A identifies B."}],
            sample_rows=[], target_normal_form="BCNF", approved_fds=[{"lhs": ["A"], "rhs": ["B"]}],
            created_by=staff.id, is_published=1,
        )
        second = NormalizationQuestion(
            title="Unused question", difficulty="easy", scenario="Unused data.", relation_name="R",
            attributes=["A"], statements=[{"id": "S1", "text": "A identifies itself."}], sample_rows=[],
            target_normal_form="3NF", approved_fds=[{"lhs": ["A"], "rhs": ["A"]}],
            created_by=staff.id, is_published=0,
        )
        db.add_all([first, second])
        db.flush()

        submitted_at = datetime(2026, 12, 1, tzinfo=timezone.utc)
        accepted = NormalizationSubmission(
            id="submission-a", request_key="request-a", question_id=first.id, user_id=student_a.id,
            question_version=1, snapshot={}, payload={}, status="completed", overall_percent=80,
            fd_percent=90, normalization_percent=70, decision="accepted", created_at=submitted_at,
        )
        pending = NormalizationSubmission(
            id="submission-b", request_key="request-b", question_id=first.id, user_id=student_b.id,
            question_version=1, snapshot={}, payload={}, status="completed", overall_percent=60,
            fd_percent=60, normalization_percent=60, decision="staff_review", created_at=submitted_at,
        )
        db.add_all([accepted, pending])
        db.flush()
        db.add(NormalizationReview(
            submission_id=pending.id, actor_id=student_b.id, decision="requested", reason="Please review.",
        ))
        db.commit()

    response = client.get(f"{BASE}/class", headers=headers["staff"])
    assert response.status_code == 200, response.text
    all_classes = response.json()
    assert all_classes["totals"] == {
        "submissions": 2,
        "students_engaged": 2,
        "registered_students": 3,
        "average_score": 70.0,
        "review_pending": 1,
        "questions": 2,
    }
    assert all_classes["questions"][0]["title"] == "Course registration"
    assert all_classes["questions"][0]["accepted"] == 1
    assert all_classes["questions"][1]["submissions"] == 0
    assert next(row for row in all_classes["students"] if row["user_id"] == student_a.id)["questions_accepted"] == 1
    assert all(row["email"] != idle_student.email for row in all_classes["students"])

    filtered = client.get(f"{BASE}/class", params={"class_group": "A"}, headers=headers["staff"])
    assert filtered.status_code == 200, filtered.text
    assert filtered.json()["totals"]["submissions"] == 1
    assert filtered.json()["totals"]["students_engaged"] == 1

    forbidden = client.get(f"{BASE}/class", headers=headers["student"])
    assert forbidden.status_code == 403
