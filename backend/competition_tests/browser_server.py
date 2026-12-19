"""Disposable local browser-test server. Never imported by the production app.

Uses the real Competition router/services and signed JWT authentication. Its
database and fixtures are confined to a temporary directory, removed on exit.
"""
import json
import os
from pathlib import Path
import sys
import tempfile
from contextlib import asynccontextmanager

scratch = tempfile.TemporaryDirectory(prefix="rescue-browser-")
os.environ["DATABASE_URL"] = "sqlite:///" + str(Path(scratch.name) / "metadata.db")
os.environ["SECRET_KEY"] = "local-browser-tests-only-not-production"
os.environ["COMPETITIONS_ENABLED"] = "True"
os.environ["COMPETITION_DB_PATH"] = str(Path(scratch.name) / "fixtures")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi import Depends, FastAPI, Response
from fastapi.middleware.cors import CORSMiddleware
from app.api.v1.endpoints.competitions import router
from app.core.security import create_access_token
from app.database import Base, engine, SessionLocal
from app.dependencies import get_current_user
from app.models.user import User, UserRole
from app.schemas.points import PointsSummary
from app.models.competition import Competition, CompetitionIncident, CompetitionIncidentVersion
from app.core.competition_executor import digest
from app.services.incident_authoring import validate_document, PARSER_VERSION

# Only automated browser tests opt into a fake provider. Manual previews use
# normal Azure configuration and report missing credentials honestly.
if os.environ.get("RESCUE_TEST_MOCK_EXPLANATION_GRADING") == "1":
    from app.services import competition_explanation_grading

    def mock_grade(*_args):
        return ({"diagnosis_score": 4, "explanation_score": 5,
                 "diagnosis_feedback": "Identifies the SQL mechanism with a minor omission.",
                 "explanation_feedback": "Connects the fault to the affected records and corrected output."},
                "mock-azure-deployment", "mock-response")

    competition_explanation_grading._request_grade = mock_grade


@asynccontextmanager
async def lifespan(_app):
    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        db.add_all([User(id=1, email="staff@rescue.test", hashed_password="", role=UserRole.ADMIN),
                    User(id=2, email="student@rescue.test", hashed_password="", role=UserRole.STUDENT, class_group="G1")])
        db.commit()
        definitions = json.loads((Path(__file__).resolve().parents[1] / "app/data/database_rescue_slides.json").read_text(encoding="utf-8"))
        versions = []
        for definition in definitions:
            doc = definition["document"]
            doc["oracle_confirmed"] = True  # Synthetic rehearsal only; never updates the manifest.
            checked = validate_document(doc)
            if not checked["valid"]:
                raise RuntimeError(str(checked["errors"]))
            incident = CompetitionIncident(title=doc["title"], document=doc, created_by=1, status="approved")
            db.add(incident); db.flush()
            version = CompetitionIncidentVersion(incident_id=incident.id, document=doc, content_hash=digest(doc), parser_version=PARSER_VERSION, approved_by=1)
            db.add(version); db.flush(); versions.append(version.id)
        db.add(Competition(id=1, title="Database Rescue: Joins", description="Investigate the Easy and Medium incidents from the presentation. Restore the student directory (10 points) and support dashboard (20 points).", topic="joins", published=1, content_hash=digest(definitions), created_by=1,
                           config={"missions": versions, "class_groups": [], "leaderboard": True, "time_tiebreak": True, "points": {"easy": 10, "medium": 20, "hard": 30}}))
        db.commit()
        # The same private pack used for Azure imports is ready to play locally.
        # This bootstrap runs only in the disposable preview, never app.main.
        pack = json.loads((Path(__file__).resolve().parents[1] / "app/data/database_rescue_dev_competitions.json").read_text(encoding="utf-8"))
        dev_versions = {}
        for entry in pack["incidents"]:
            doc = entry["document"]
            checked = validate_document(doc)
            if not checked["valid"]:
                raise RuntimeError(f"{entry['key']}: {checked['errors']}")
            incident = CompetitionIncident(title=doc["title"], document=doc, created_by=1, status="approved",
                                           validation=checked, validated_hash=checked["content_hash"])
            db.add(incident); db.flush()
            version = CompetitionIncidentVersion(incident_id=incident.id, document=doc,
                content_hash=digest({"document": doc, "source_hash": None, "parser_version": checked["parser_version"]}),
                parser_version=checked["parser_version"], approved_by=1)
            db.add(version); db.flush()
            dev_versions[entry["key"]] = version
        for definition in pack["competitions"]:
            selected = [dev_versions[key] for key in definition["incident_keys"]]
            config = {**definition["config"], "missions": [version.id for version in selected]}
            db.add(Competition(title=definition["title"], description=definition["description"], topic=definition["topic"],
                config=config, opens_at=definition["opens_at"], closes_at=definition["closes_at"], published=1, created_by=1,
                content_hash=digest({"title": definition["title"], "topic": definition["topic"], "config": config,
                                     "versions": [version.content_hash for version in selected]})))
        db.commit()
    yield
    engine.dispose()
    scratch.cleanup()


app = FastAPI(lifespan=lifespan)
web_port = int(os.environ.get("RESCUE_TEST_WEB_PORT", "3017"))
app.add_middleware(CORSMiddleware, allow_origins=[f"http://127.0.0.1:{web_port}"], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])
app.include_router(router, prefix="/api/v1")


@app.get("/health")
def health():
    return {"ok": True}


@app.get("/test-token/{role}")
def token(role: str):
    email = "staff@rescue.test" if role == "staff" else "student@rescue.test"
    return {"token": create_access_token({"sub": email})}


@app.get("/api/v1/auth/me")
def me(user: User = Depends(get_current_user)):
    return {"id": user.id, "email": user.email, "role": user.role.value, "is_active": True, "created_at": user.created_at}


@app.post("/api/v1/login-activity/heartbeat", status_code=204)
@app.post("/api/v1/login-activity/leave", status_code=204)
def preview_presence(_user: User = Depends(get_current_user)):
    # The shared layout sends these even in the competition-only preview.
    # This disposable server does not track platform sessions or attendance.
    return Response(status_code=204)


@app.get("/api/v1/points/me", response_model=PointsSummary)
def preview_points(_user: User = Depends(get_current_user)):
    # Global stars are separate from competition answer points. No star ledger
    # is simulated here; the header gets an empty balance for the demo account.
    return PointsSummary(balance=0, lifetime=0)


@app.post("/api/v1/chatbot/course-chat")
def assistance():
    return {"ok": True}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("RESCUE_TEST_API_PORT", "8017")), log_level="warning")
