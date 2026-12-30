from collections import Counter
from datetime import date, datetime, timezone
from typing import Optional

from fastapi import HTTPException, status
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.tutorial_attendance import TutorialAttendance, TutorialSession
from app.models.user import User, UserRole
from app.services.wooclap_parser import WooclapFormatError, WooclapResults, parse_wooclap_results

MAX_FILE_BYTES = 5 * 1024 * 1024


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _percent(attended: int, total: int) -> int:
    return int(round(attended / total * 100)) if total else 0


def _is_present(row: Optional[TutorialAttendance]) -> bool:
    if row is None:
        return False
    if row.present_override is not None:
        return bool(row.present_override)
    return bool(row.in_file)


def _parse(file_bytes: bytes, filename: Optional[str]) -> WooclapResults:
    if not (filename or "").lower().endswith(".xlsx"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                            detail="Upload the .xlsx file Wooclap exports.")
    if len(file_bytes) > MAX_FILE_BYTES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="The file is larger than 5 MB.")
    try:
        results = parse_wooclap_results(file_bytes)
    except WooclapFormatError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    if not results.participants:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                            detail="The file lists no participants with an email.")
    return results


def _students_by_email(db: Session, emails) -> dict[str, User]:
    emails = {e.lower() for e in emails}
    if not emails:
        return {}
    users = (
        db.query(User)
        .filter(User.role == UserRole.STUDENT, func.lower(User.email).in_(emails))
        .all()
    )
    return {u.email.lower(): u for u in users}


def _roster(db: Session, class_group: str) -> list[User]:
    """Active students of a tutorial group, by name then email."""
    users = (
        db.query(User)
        .filter(User.role == UserRole.STUDENT, User.is_active == 1, User.class_group == class_group)
        .all()
    )
    return sorted(users, key=lambda u: ((u.name or u.email).lower(), u.email.lower()))


def _get_session(db: Session, session_id: int) -> TutorialSession:
    session = db.query(TutorialSession).filter(TutorialSession.id == session_id).first()
    if session is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")
    return session


def _week_taken(class_group: str, week: int, existing: TutorialSession) -> HTTPException:
    state = "published" if existing.status == "published" else "draft"
    return HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail=f"W{week} for {class_group} already exists ({state}). Delete it first to upload this week again.",
    )


# --- Staff: upload -------------------------------------------------------------------

def preview(db: Session, file_bytes: bytes, filename: Optional[str]) -> dict:
    results = _parse(file_bytes, filename)
    students = _students_by_email(db, (p.email for p in results.participants))
    groups = Counter(u.class_group for u in students.values() if u.class_group)
    return {
        "participant_count": len(results.participants),
        "matched_count": len(students),
        "question_count": len(results.questions),
        "suggested_class_group": groups.most_common(1)[0][0] if groups else None,
        "rows_without_email": results.rows_without_email,
        "duplicate_emails": results.duplicate_emails,
    }


def create_session(db: Session, file_bytes: bytes, filename: Optional[str], class_group: str, week: int,
                   title: Optional[str], session_date: Optional[date], staff: User) -> dict:
    class_group = (class_group or "").strip()
    if not class_group:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Choose a tutorial group.")
    if week < 1 or week > 52:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Week must be between 1 and 52.")
    existing = (
        db.query(TutorialSession)
        .filter(TutorialSession.class_group == class_group, TutorialSession.week == week)
        .first()
    )
    if existing is not None:
        raise _week_taken(class_group, week, existing)

    results = _parse(file_bytes, filename)
    session = TutorialSession(
        class_group=class_group, week=week, title=(title or "").strip() or None, session_date=session_date,
        status="draft", source_filename=filename, questions=[q.to_dict() for q in results.questions],
        created_by=staff.id,
    )
    db.add(session)
    try:
        db.flush()
    except IntegrityError:
        # Another upload for the same group and week landed first.
        db.rollback()
        existing = (
            db.query(TutorialSession)
            .filter(TutorialSession.class_group == class_group, TutorialSession.week == week)
            .first()
        )
        if existing is not None:
            raise _week_taken(class_group, week, existing)
        raise
    for p in results.participants:
        db.add(TutorialAttendance(
            session_id=session.id, email=p.email, wooclap_name=p.name or None, in_file=1,
            score=p.score, max_score=p.max_score, answers=p.answers,
        ))
    db.commit()
    return session_detail(db, session.id)


# --- Staff: review ---------------------------------------------------------------------

def _rows_by_session(db: Session, session_ids: list[int]) -> dict[int, list[TutorialAttendance]]:
    out: dict[int, list[TutorialAttendance]] = {sid: [] for sid in session_ids}
    if session_ids:
        for row in db.query(TutorialAttendance).filter(TutorialAttendance.session_id.in_(session_ids)).all():
            out[row.session_id].append(row)
    return out


def _summary(session: TutorialSession, rows: list[TutorialAttendance], roster: list[User]) -> dict:
    roster_emails = {u.email.lower() for u in roster}
    return {
        "id": session.id,
        "class_group": session.class_group,
        "week": session.week,
        "title": session.title,
        "session_date": session.session_date,
        "status": session.status,
        "source_filename": session.source_filename,
        "created_at": session.created_at,
        "published_at": session.published_at,
        "in_file_count": sum(1 for r in rows if r.in_file),
        "present_count": sum(1 for r in rows if r.email in roster_emails and _is_present(r)),
        "roster_count": len(roster),
    }


def list_sessions(db: Session, class_group: Optional[str]) -> list[dict]:
    query = db.query(TutorialSession)
    if class_group:
        query = query.filter(TutorialSession.class_group == class_group)
    sessions = query.order_by(TutorialSession.class_group, TutorialSession.week).all()
    rows = _rows_by_session(db, [s.id for s in sessions])
    rosters: dict[str, list[User]] = {}
    out = []
    for s in sessions:
        if s.class_group not in rosters:
            rosters[s.class_group] = _roster(db, s.class_group)
        out.append(_summary(s, rows[s.id], rosters[s.class_group]))
    return out


def session_detail(db: Session, session_id: int) -> dict:
    session = _get_session(db, session_id)
    rows = _rows_by_session(db, [session.id])[session.id]
    roster = _roster(db, session.class_group)
    students = _students_by_email(db, (r.email for r in rows))
    question_count = len(session.questions or [])

    def answered(row: Optional[TutorialAttendance]) -> int:
        if row is None:
            return 0
        return sum(1 for v in (row.answers or {}).values() if v and v != "/")

    def out_row(kind: str, row: Optional[TutorialAttendance], user: Optional[User], email: str) -> dict:
        return {
            "kind": kind,
            "email": email,
            "user_id": user.id if user else None,
            "name": (user.name if user and user.name else None) or (row.wooclap_name if row else None),
            "wooclap_name": row.wooclap_name if row else None,
            "student_class_group": user.class_group if user else None,
            "in_file": bool(row and row.in_file),
            "present": _is_present(row),
            "overridden": bool(row and row.present_override is not None),
            "score": row.score if row else None,
            "max_score": row.max_score if row else None,
            "answered": answered(row),
            "question_count": question_count,
        }

    by_email = {r.email: r for r in rows}
    result_rows = []
    roster_emails = set()
    for user in roster:
        email = user.email.lower()
        roster_emails.add(email)
        row = by_email.get(email)
        kind = "matched" if row is not None and row.in_file else "missing"
        result_rows.append(out_row(kind, row, user, email))
    for row in sorted(rows, key=lambda r: ((r.wooclap_name or r.email).lower(), r.email)):
        if row.email in roster_emails or not row.in_file:
            continue
        user = students.get(row.email)
        result_rows.append(out_row("other_group" if user else "unknown", row, user, row.email))

    return {**_summary(session, rows, roster), "rows": result_rows}


def set_present(db: Session, session_id: int, user_id: int, present: bool, staff: User) -> dict:
    """Correct one student of the session's group. Setting it back to what the file
    says removes the correction."""
    session = _get_session(db, session_id)
    user = db.query(User).filter(User.id == user_id, User.role == UserRole.STUDENT).first()
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student not found")
    if user.class_group != session.class_group:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                            detail=f"Only students of {session.class_group} can be marked for this session.")
    email = user.email.lower()
    row = (
        db.query(TutorialAttendance)
        .filter(TutorialAttendance.session_id == session.id, TutorialAttendance.email == email)
        .first()
    )
    if row is None:
        if present:
            db.add(TutorialAttendance(session_id=session.id, email=email, in_file=0, answers={},
                                      present_override=1, updated_by=staff.id, updated_at=_now()))
    elif present == bool(row.in_file):
        if row.in_file:
            row.present_override = None
            row.updated_by, row.updated_at = staff.id, _now()
        else:
            db.delete(row)  # was only here because staff marked them present
    else:
        row.present_override = 1 if present else 0
        row.updated_by, row.updated_at = staff.id, _now()
    db.commit()
    return session_detail(db, session.id)


def publish(db: Session, session_id: int) -> dict:
    session = _get_session(db, session_id)
    if session.status != "published":
        session.status = "published"
        session.published_at = _now()
        db.commit()
    return session_detail(db, session.id)


def delete_session(db: Session, session_id: int) -> None:
    session = _get_session(db, session_id)
    db.query(TutorialAttendance).filter(TutorialAttendance.session_id == session.id).delete(
        synchronize_session=False)
    db.delete(session)
    db.commit()


# --- Group table and student view ------------------------------------------------------

def _published(db: Session, class_group: str) -> list[TutorialSession]:
    return (
        db.query(TutorialSession)
        .filter(TutorialSession.class_group == class_group, TutorialSession.status == "published")
        .order_by(TutorialSession.week)
        .all()
    )


def _session_out(s: TutorialSession) -> dict:
    return {"id": s.id, "week": s.week, "title": s.title, "session_date": s.session_date}


def group_table(db: Session, class_group: str) -> dict:
    sessions = _published(db, class_group)
    rows = _rows_by_session(db, [s.id for s in sessions])
    present = {(sid, r.email) for sid, rs in rows.items() for r in rs if _is_present(r)}
    total = len(sessions)
    out_rows = []
    for user in _roster(db, class_group):
        email = user.email.lower()
        marks = [(s.id, email) in present for s in sessions]
        attended = sum(marks)
        out_rows.append({
            "user_id": user.id, "name": user.name, "email": user.email, "present": marks,
            "attended": attended, "total": total, "percent": _percent(attended, total),
        })
    return {"class_group": class_group, "sessions": [_session_out(s) for s in sessions], "rows": out_rows}


def all_group_tables(db: Session) -> list[dict]:
    groups = (
        db.query(User.class_group)
        .filter(User.role == UserRole.STUDENT, User.is_active == 1, User.class_group.isnot(None))
        .distinct()
        .all()
    )
    return [group_table(db, g) for g in sorted(g for (g,) in groups if g)]


def my_attendance(db: Session, student: User) -> dict:
    if not student.class_group:
        return {"class_group": None, "sessions": [], "attended": 0, "total": 0, "percent": 0}
    sessions = _published(db, student.class_group)
    email = student.email.lower()
    mine = {}
    if sessions:
        mine = {
            r.session_id: r
            for r in db.query(TutorialAttendance).filter(
                TutorialAttendance.session_id.in_([s.id for s in sessions]),
                TutorialAttendance.email == email,
            )
        }
    out = [{**_session_out(s), "present": _is_present(mine.get(s.id))} for s in sessions]
    attended = sum(1 for s in out if s["present"])
    return {
        "class_group": student.class_group, "sessions": out, "attended": attended,
        "total": len(out), "percent": _percent(attended, len(out)),
    }
