from collections import defaultdict
from datetime import datetime, timezone
from typing import Optional

from fastapi import HTTPException, status
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import settings
from app.models.point_event import PointEvent
from app.models.quest import Quest, QuestAttempt, QuestQuestion, QuestTopic
from app.models.sql_concept import SqlConcept
from app.models.user import User

PASS_PERCENT = 80

QUEST_STARS = {"easy": 10, "medium": 20, "hard": 30}

# Stars a student spends to open a quest hint. Paid once per question: a bought hint
# stays unlocked on later attempts. Opening it still counts as using a hint on that
# attempt (no Perfectionist badge), and marks are not affected.
HINT_STARS = 3

# Non-SQL tier topics, in picker order. Keys match services/points.TOPIC_LABELS.
OTHER_TOPICS = [
    ("erd", "ER diagrams"),
    ("ra", "Relational algebra"),
    ("normalization", "Normalization"),
    ("graph", "Graph queries"),
]


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt.astimezone(timezone.utc) if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _not_found() -> HTTPException:
    return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quest not found")


# --- Topics -----------------------------------------------------------------------

def topic_options(db: Session) -> list[dict]:
    concepts = (
        db.query(SqlConcept.slug, SqlConcept.display_name, SqlConcept.category)
        .filter(SqlConcept.is_active == 1)
        .order_by(SqlConcept.category, SqlConcept.display_name)
        .all()
    )
    out = [
        {"key": f"sql:{slug}", "label": f"SQL · {name}", "category": f"SQL: {category.replace('_', ' ').title()}"}
        for slug, name, category in concepts
    ]
    out += [
        {"key": key, "label": label, "category": "Other topics"}
        for key, label in OTHER_TOPICS
        if key != "ra" or settings.RA_ENABLED
    ]
    return out


def _topic_lookup(db: Session) -> dict[str, dict]:
    return {t["key"]: t for t in topic_options(db)}


def _topic_out(key: str, lookup: dict[str, dict]) -> dict:
    return lookup.get(key) or {"key": key, "label": key, "category": "Other topics"}


# --- Staff ------------------------------------------------------------------------

def _get_quest(db: Session, quest_id: int) -> Quest:
    quest = db.query(Quest).filter(Quest.id == quest_id, Quest.is_deleted == 0).first()
    if quest is None:
        raise _not_found()
    return quest


def _has_attempts(db: Session, quest_id: int) -> bool:
    return db.query(QuestAttempt.id).filter(QuestAttempt.quest_id == quest_id).first() is not None


def _student_counts(db: Session, quest_ids: list[int]) -> dict[int, int]:
    if not quest_ids:
        return {}
    return dict(
        db.query(QuestAttempt.quest_id, func.count(func.distinct(QuestAttempt.user_id)))
        .filter(QuestAttempt.quest_id.in_(quest_ids), QuestAttempt.submitted_at.isnot(None))
        .group_by(QuestAttempt.quest_id)
        .all()
    )


def _staff_summary(quest: Quest, lookup: dict[str, dict], student_count: int) -> dict:
    return {
        "id": quest.id,
        "title": quest.title,
        "difficulty": quest.difficulty,
        "class_groups": list(quest.class_groups or []),
        "opens_at": _utc(quest.opens_at),
        "due_at": _utc(quest.due_at),
        "max_attempts": quest.max_attempts,
        "is_published": quest.is_published == 1,
        "source": quest.source,
        "topics": [_topic_out(t.topic, lookup) for t in quest.topics],
        "question_count": len(quest.questions),
        "student_count": student_count,
        "answers_released_at": _utc(quest.answers_released_at),
        "updated_at": _utc(quest.updated_at),
    }


def list_for_staff(db: Session) -> list[dict]:
    quests = db.query(Quest).filter(Quest.is_deleted == 0).order_by(Quest.created_at.desc(), Quest.id.desc()).all()
    lookup = _topic_lookup(db)
    counts = _student_counts(db, [q.id for q in quests])
    return [_staff_summary(q, lookup, counts.get(q.id, 0)) for q in quests]


def staff_detail(db: Session, quest_id: int) -> dict:
    quest = _get_quest(db, quest_id)
    lookup = _topic_lookup(db)
    return {
        **_staff_summary(quest, lookup, _student_counts(db, [quest.id]).get(quest.id, 0)),
        "description": quest.description,
        "questions": [
            {"id": q.id, "position": q.position, "text": q.text, "options": q.options,
             "explanation": q.explanation, "hint": q.hint}
            for q in quest.questions
        ],
        "locked": _has_attempts(db, quest.id),
        "in_progress_count": db.query(func.count(func.distinct(QuestAttempt.user_id)))
        .filter(QuestAttempt.quest_id == quest.id, QuestAttempt.submitted_at.is_(None))
        .scalar() or 0,
    }


def _check_topics(db: Session, topics: list[str]) -> None:
    unknown = [t for t in topics if t not in _topic_lookup(db)]
    if unknown:
        raise HTTPException(status_code=422,
                            detail=f"Unknown topic: {', '.join(unknown)}")


def _set_questions(quest: Quest, questions) -> None:
    quest.questions = [
        QuestQuestion(
            position=i,
            text=q.text.strip(),
            options=[{"text": o.text.strip(), "is_correct": o.is_correct, "reason": (o.reason or "").strip() or None}
                     for o in q.options],
            explanation=(q.explanation or "").strip() or None,
            hint=(q.hint or "").strip() or None,
        )
        for i, q in enumerate(questions)
    ]


def _apply_fields(quest: Quest, data) -> None:
    quest.title = data.title.strip()
    quest.description = (data.description or "").strip() or None
    quest.class_groups = data.class_groups
    quest.opens_at = _utc(data.opens_at)
    quest.due_at = _utc(data.due_at)
    quest.max_attempts = data.max_attempts


def create_quest(db: Session, data, user: User) -> dict:
    _check_topics(db, data.topics)
    quest = Quest(difficulty=data.difficulty, created_by=user.id,
                  source="generated" if data.generated else "staff", is_published=0, is_deleted=0)
    _apply_fields(quest, data)
    quest.topics = [QuestTopic(topic=t) for t in data.topics]
    _set_questions(quest, data.questions or [])
    db.add(quest)
    db.commit()
    return staff_detail(db, quest.id)


def update_quest(db: Session, quest_id: int, data) -> dict:
    quest = _get_quest(db, quest_id)
    current_topics = [t.topic for t in quest.topics]
    if _has_attempts(db, quest.id):
        if (data.questions is not None or set(data.topics) != set(current_topics)
                or data.difficulty != quest.difficulty):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Students have attempted this quest, so its questions, topics and difficulty can't change",
            )
    else:
        _check_topics(db, data.topics)
        quest.difficulty = data.difficulty
        if set(data.topics) != set(current_topics):
            quest.topics = [QuestTopic(topic=t) for t in data.topics]
        if data.questions is not None:
            _set_questions(quest, data.questions)
            if data.generated:
                quest.source = "generated" 
    _apply_fields(quest, data)
    if quest.is_published == 1:
        _check_publishable(quest)
    db.commit()
    return staff_detail(db, quest.id)


def _check_publishable(quest: Quest) -> None:
    if not quest.questions:
        raise HTTPException(status_code=422,
                            detail="Add at least one question before publishing")
    if not quest.topics:
        raise HTTPException(status_code=422,
                            detail="Tag at least one topic before publishing")


def set_published(db: Session, quest_id: int, published: bool) -> dict:
    quest = _get_quest(db, quest_id)
    if published:
        _check_publishable(quest)
    quest.is_published = 1 if published else 0
    db.commit()
    return staff_detail(db, quest.id)


def release_answers(db: Session, quest_id: int) -> dict:
    quest = _get_quest(db, quest_id)
    if quest.answers_released_at is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="The answers have already been released")
    if quest.is_published != 1:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Publish the quest before releasing its answers")
    quest.answers_released_at = _now()
    db.commit()
    return staff_detail(db, quest.id)


def delete_quest(db: Session, quest_id: int) -> None:
    quest = _get_quest(db, quest_id)
    quest.is_deleted = 1
    quest.is_published = 0
    db.commit()


def _best(attempts: list[QuestAttempt]) -> Optional[QuestAttempt]:
    submitted = [a for a in attempts if a.submitted_at is not None]
    if not submitted:
        return None
    return sorted(submitted, key=lambda a: (-(a.percent or 0), _utc(a.submitted_at), a.id))[0]


def _is_correct(question: QuestQuestion, answer) -> bool:
    if not isinstance(answer, int) or not 0 <= answer < len(question.options):
        return False
    return bool(question.options[answer].get("is_correct"))


def results(db: Session, quest_id: int) -> dict:
    quest = _get_quest(db, quest_id)
    attempts = db.query(QuestAttempt).filter(QuestAttempt.quest_id == quest.id).all()
    by_user: dict[int, list[QuestAttempt]] = defaultdict(list)
    for a in attempts:
        by_user[a.user_id].append(a)
    users = {u.id: u for u in db.query(User).filter(User.id.in_(by_user.keys())).all()} if by_user else {}

    rows = []
    best_attempts = []
    for uid, user_attempts in by_user.items():
        user = users.get(uid)
        if user is None:
            continue
        best = _best(user_attempts)
        submitted = [a for a in user_attempts if a.submitted_at is not None]
        if best is not None:
            best_attempts.append(best)
        rows.append({
            "student_id": uid,
            "name": user.name,
            "email": user.email,
            "class_group": user.class_group,
            "attempts": len(submitted),
            "best_score": best.score if best else None,
            "max_score": best.max_score if best else None,
            "best_percent": best.percent if best else None,
            "best_hints_used": len(best.hints_used or []) if best else 0,
            "best_time_seconds": int((_utc(best.submitted_at) - _utc(best.started_at)).total_seconds()) if best else None,
            "last_submitted_at": max((_utc(a.submitted_at) for a in submitted), default=None),
        })
    rows.sort(key=lambda r: (-(r["best_percent"] if r["best_percent"] is not None else -1),
                             (r["name"] or r["email"]).lower()))

    stats = []
    for q in quest.questions:
        right = sum(1 for a in best_attempts if _is_correct(q, (a.answers or {}).get(str(q.id))))
        stats.append({
            "question_id": q.id, "position": q.position, "text": q.text,
            "correct_percent": round(100 * right / len(best_attempts), 1) if best_attempts else None,
        })
    return {"quest_id": quest.id, "title": quest.title, "rows": rows, "questions": stats}


# --- Students ---------------------------------------------------------------------

def _visible_to(quest: Quest, user: User, now: datetime) -> bool:
    if quest.is_deleted != 0 or quest.is_published != 1:
        return False
    groups = quest.class_groups or []
    if groups and user.class_group not in groups:
        return False
    return quest.opens_at is None or _utc(quest.opens_at) <= now


def _student_quest(db: Session, quest_id: int, user: User) -> Quest:
    quest = db.query(Quest).filter(Quest.id == quest_id).first()
    if quest is None or not _visible_to(quest, user, _now()):
        raise _not_found()
    return quest


def _attempts_of(db: Session, quest_ids: list[int], user_id: int) -> dict[int, list[QuestAttempt]]:
    out: dict[int, list[QuestAttempt]] = defaultdict(list)
    if not quest_ids:
        return out
    for a in (db.query(QuestAttempt)
              .filter(QuestAttempt.quest_id.in_(quest_ids), QuestAttempt.user_id == user_id)
              .order_by(QuestAttempt.attempt_number)
              .all()):
        out[a.quest_id].append(a)
    return out


def _released(quest: Quest) -> bool:
    return quest.answers_released_at is not None


def _closed_reason(quest: Quest, now: datetime) -> Optional[str]:
    if _released(quest):
        return "The answers have been released, so this quest is closed."
    if quest.due_at is not None and now >= _utc(quest.due_at):
        return "This quest is past its due date."
    return None


def _closed(quest: Quest, now: datetime) -> bool:
    return _closed_reason(quest, now) is not None


def _in_progress(attempts: list[QuestAttempt]) -> Optional[QuestAttempt]:
    return next((a for a in attempts if a.submitted_at is None), None)



def _student_summary(quest: Quest, attempts: list[QuestAttempt], lookup: dict[str, dict], now: datetime) -> dict:
    best = _best(attempts)
    return {
        "id": quest.id,
        "title": quest.title,
        "description": quest.description,
        "difficulty": quest.difficulty,
        "topics": [_topic_out(t.topic, lookup) for t in quest.topics],
        "question_count": len(quest.questions),
        "opens_at": _utc(quest.opens_at),
        "due_at": _utc(quest.due_at),
        "max_attempts": quest.max_attempts,
        "attempts_used": len(attempts),
        "best_percent": best.percent if best else None,
        "in_progress": _in_progress(attempts) is not None,
        "closed": _closed(quest, now),
        "answers_released": _released(quest),
        "stars": QUEST_STARS.get(quest.difficulty, QUEST_STARS["medium"]),
    }


def list_for_student(db: Session, user: User) -> list[dict]:
    now = _now()
    quests = [
        q for q in db.query(Quest).filter(Quest.is_deleted == 0, Quest.is_published == 1).all()
        if _visible_to(q, user, now)
    ]
    attempts = _attempts_of(db, [q.id for q in quests], user.id)
    lookup = _topic_lookup(db)
    rows = [_student_summary(q, attempts[q.id], lookup, now) for q in quests]
    # Open quests first (soonest due first), then closed ones (most recent first).
    far = datetime.max.replace(tzinfo=timezone.utc)
    open_rows = sorted((r for r in rows if not r["closed"]), key=lambda r: (r["due_at"] or far, r["id"]))
    # A quest closed by release may have no due date; those sort first.
    closed_rows = sorted((r for r in rows if r["closed"]), key=lambda r: r["due_at"] or far, reverse=True)
    return open_rows + closed_rows


def _cannot_start(quest: Quest, attempts: list[QuestAttempt], now: datetime) -> Optional[str]:
    closed = _closed_reason(quest, now)
    if closed:
        return closed
    if _in_progress(attempts) is not None:
        return "You already have an attempt in progress."
    if len(attempts) >= quest.max_attempts:
        return "You have used all your attempts."
    if not quest.questions:
        return "This quest has no questions yet."
    return None


def student_detail(db: Session, quest_id: int, user: User) -> dict:
    now = _now()
    quest = _student_quest(db, quest_id, user)
    attempts = _attempts_of(db, [quest.id], user.id)[quest.id]
    revealed = _released(quest)
    current = _in_progress(attempts)
    best = _best(attempts)
    hints_shown = set(current.hints_used or []) if current else set()
    paid = _paid_hints(db, user.id, quest.id) if any(q.hint for q in quest.questions) else set()
    best_answers = (best.answers or {}) if (best and revealed) else {}

    questions = []
    for q in quest.questions:
        questions.append({
            "id": q.id,
            "position": q.position,
            "text": q.text,
            "options": [
                {"text": o["text"],
                 "is_correct": bool(o.get("is_correct")) if revealed else None,
                 "reason": o.get("reason") if revealed else None}
                for o in q.options
            ],
            "has_hint": bool(q.hint),
            "hint_unlocked": q.id in paid,
            "hint": q.hint if (revealed or q.id in hints_shown) else None,
            "explanation": q.explanation if revealed else None,
            "your_answer": best_answers.get(str(q.id)),
        })

    reason = _cannot_start(quest, attempts, now)
    return {
        **_student_summary(quest, attempts, _topic_lookup(db), now),
        "questions": questions,
        "attempts": [
            {"id": a.id, "attempt_number": a.attempt_number, "started_at": _utc(a.started_at),
             "submitted_at": _utc(a.submitted_at), "score": a.score, "max_score": a.max_score,
             "percent": a.percent, "hints_used": list(a.hints_used or [])}
            for a in attempts
        ],
        "current_attempt_id": current.id if current else None,
        "answers_revealed": revealed,
        "can_start": reason is None,
        "reason_cannot_start": reason,
        "pass_percent": PASS_PERCENT,
        "hint_cost": HINT_STARS,
    }


def start_attempt(db: Session, quest_id: int, user: User) -> dict:
    now = _now()
    quest = _student_quest(db, quest_id, user)
    attempts = _attempts_of(db, [quest.id], user.id)[quest.id]
    reason = _cannot_start(quest, attempts, now)
    if reason is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=reason)
    db.add(QuestAttempt(
        quest_id=quest.id, user_id=user.id, class_group=user.class_group,
        attempt_number=max((a.attempt_number for a in attempts), default=0) + 1,
        started_at=now, answers={}, hints_used=[],
    ))
    db.commit()
    return student_detail(db, quest.id, user)


def _current_attempt(db: Session, quest: Quest, attempt_id: int, user: User) -> QuestAttempt:
    attempt = db.query(QuestAttempt).filter(
        QuestAttempt.id == attempt_id, QuestAttempt.quest_id == quest.id, QuestAttempt.user_id == user.id,
    ).first()
    if attempt is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Attempt not found")
    if attempt.submitted_at is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This attempt has already been submitted")
    closed = _closed_reason(quest, _now())
    if closed:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=closed.rstrip("."))
    return attempt


def reveal_hint(db: Session, quest_id: int, attempt_id: int, question_id: int, user: User) -> dict:
    quest = _student_quest(db, quest_id, user)
    attempt = _current_attempt(db, quest, attempt_id, user)
    question = next((q for q in quest.questions if q.id == question_id), None)
    if question is None or not question.hint:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="This question has no hint")
    used = list(attempt.hints_used or [])
    if question.id in used:
        return {"question_id": question.id, "hint": question.hint, "stars_spent": 0}

    spent = 0
    if question.id not in _paid_hints(db, user.id, quest.id):
        # Imported here: services/points imports this module.
        from app.services import points as points_service
        points_service.sync_points(db, user)  # count stars earned but not yet credited
        # Lock the student's row (Postgres) so two hints opened at once can't both pass the check.
        db.query(User).filter(User.id == user.id).with_for_update().first()
        balance = points_service.summary(db, user.id)["balance"]
        if balance < HINT_STARS:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"You need {HINT_STARS} stars to open this hint (you have {balance}).",
            )
        db.add(PointEvent(user_id=user.id, reason="hint", source_key=_hint_key(quest.id, question.id),
                          amount=-HINT_STARS, earned_at=_now()))
        spent = HINT_STARS
    attempt.hints_used = used + [question.id]  # reassign so the JSON change is saved
    try:
        db.commit()
    except IntegrityError:
        # Another request paid for this hint first (the ledger's unique constraint); record it only.
        db.rollback()
        attempt = _current_attempt(db, quest, attempt_id, user)
        attempt.hints_used = list(attempt.hints_used or []) + [question.id]
        db.commit()
        spent = 0
    return {"question_id": question.id, "hint": question.hint, "stars_spent": spent}


def _hint_key(quest_id: int, question_id: int) -> str:
    return f"hint:{quest_id}:{question_id}"


def _paid_hints(db: Session, user_id: int, quest_id: int) -> set[int]:
    """Questions of this quest whose hint the student has paid for (on any attempt)."""
    prefix = f"hint:{quest_id}:"
    keys = db.query(PointEvent.source_key).filter(
        PointEvent.user_id == user_id, PointEvent.reason == "hint", PointEvent.source_key.like(prefix + "%"),
    )
    return {int(k[len(prefix):]) for (k,) in keys if k[len(prefix):].isdigit()}


def submit_attempt(db: Session, quest_id: int, attempt_id: int, answers: dict[int, int], user: User) -> dict:
    quest = _student_quest(db, quest_id, user)
    attempt = _current_attempt(db, quest, attempt_id, user)
    ids = {q.id for q in quest.questions}
    kept = {str(qid): idx for qid, idx in answers.items() if qid in ids}
    score = sum(1 for q in quest.questions if _is_correct(q, kept.get(str(q.id))))
    total = len(quest.questions)
    attempt.answers = kept
    attempt.score = score
    attempt.max_score = total
    attempt.percent = round(100 * score / total, 1) if total else 0.0
    attempt.submitted_at = _now()
    db.commit()
    return student_detail(db, quest.id, user)


# --- For services/points.py -------------------------------------------------------

def quest_progress(db: Session, user_id: int) -> list[dict]:
    rows = (
        db.query(Quest.id, Quest.title, Quest.difficulty, QuestAttempt.submitted_at, QuestAttempt.percent,
                 QuestAttempt.score, QuestAttempt.max_score, QuestAttempt.hints_used)
        .join(QuestAttempt, QuestAttempt.quest_id == Quest.id)
        .filter(QuestAttempt.user_id == user_id, QuestAttempt.submitted_at.isnot(None), Quest.is_deleted == 0)
        .all()
    )
    if not rows:
        return []
    progress: dict[int, dict] = {}
    for qid, title, difficulty, submitted_at, percent, score, max_score, hints_used in rows:
        when = _utc(submitted_at)
        p = progress.setdefault(qid, {
            "quest_id": qid, "title": title, "stars": QUEST_STARS.get(difficulty, QUEST_STARS["medium"]),
            "completed_at": when, "passed_at": None, "perfect_at": None, "topics": [],
        })
        p["completed_at"] = min(p["completed_at"], when)
        if (percent or 0) >= PASS_PERCENT and (p["passed_at"] is None or when < p["passed_at"]):
            p["passed_at"] = when
        # Full marks with no hints (the Perfectionist badge).
        if (max_score or 0) > 0 and score == max_score and not hints_used \
                and (p["perfect_at"] is None or when < p["perfect_at"]):
            p["perfect_at"] = when
    for qid, topic in db.query(QuestTopic.quest_id, QuestTopic.topic).filter(QuestTopic.quest_id.in_(progress.keys())):
        progress[qid]["topics"].append(topic)
    return list(progress.values())


def published_quest_stars(db: Session) -> dict[int, int]:
    return {
        qid: QUEST_STARS.get(difficulty, QUEST_STARS["medium"])
        for qid, difficulty in db.query(Quest.id, Quest.difficulty)
        .filter(Quest.is_published == 1, Quest.is_deleted == 0).all()
    }
