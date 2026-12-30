"""Original, ready-to-play practice content. Never rewrites staff edits."""
from sqlalchemy.exc import IntegrityError

from app.core.competition_executor import digest
from app.data.competition_practice import PRACTICE_DESCRIPTION, PRACTICE_TITLE, practice_documents
from app.models.competition import Competition, CompetitionIncident, CompetitionIncidentVersion
from app.models.user import User, UserRole
from app.services.incident_authoring import validate_document

PRACTICE_KEY = "database-rescue-practice-v1"


def latest_practice(db, *, published_only=False, include_deleted=False):
    rows = db.query(Competition)
    if not include_deleted:
        rows = rows.filter_by(is_deleted=0)
    if published_only:
        rows = rows.filter_by(published=1)
    return next((row for row in rows.order_by(Competition.id.desc()) if row.config.get("practice")), None)


def ensure_practice(db, user):
    existing = db.query(Competition).filter_by(origin_key=PRACTICE_KEY).first() or latest_practice(db, include_deleted=True)
    if existing:
        return existing
    # Validate before writing anything; the ordinary execution/oracle checks apply.
    documents = practice_documents()
    validations = [validate_document(doc) for doc in documents]
    if any(not validation["valid"] for validation in validations):
        raise RuntimeError("Packaged practice questions failed validation")
    author = db.query(User).filter(User.role.in_([UserRole.ADMIN, UserRole.STAFF])).order_by(User.id).first() or user
    try:
        versions = []
        for index, (doc, validation) in enumerate(zip(documents, validations)):
            incident = CompetitionIncident(origin_key=f"{PRACTICE_KEY}:{index}", title=doc["title"], document=doc,
                status="approved", validation=validation, validated_hash=validation["content_hash"], created_by=author.id)
            db.add(incident)
            db.flush()
            version = CompetitionIncidentVersion(incident_id=incident.id, document=doc,
                content_hash=digest({"document": doc, "source_hash": None, "parser_version": validation["parser_version"]}),
                parser_version=validation["parser_version"], approved_by=author.id)
            db.add(version)
            db.flush()
            versions.append(version)
        config = {"practice": True, "missions": [v.id for v in versions], "class_groups": [],
                  "leaderboard": False, "time_tiebreak": False, "points": {"easy": 10, "medium": 20, "hard": 30}}
        row = Competition(origin_key=PRACTICE_KEY, title=PRACTICE_TITLE, topic="sql-basics",
            description=PRACTICE_DESCRIPTION,
            config=config, published=1, created_by=author.id)
        row.content_hash = digest({"title": row.title, "topic": row.topic, "config": config,
                                   "versions": [v.content_hash for v in versions]})
        db.add(row)
        db.commit()
        return row
    except IntegrityError:
        # Another request completed the same bootstrap. Keep its definition/edits.
        db.rollback()
        existing = db.query(Competition).filter_by(origin_key=PRACTICE_KEY).first()
        if not existing:
            raise
        return existing
