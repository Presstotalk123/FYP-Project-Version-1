from datetime import datetime, timezone
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from app.config import settings
from app.core.security import decode_token
from app.database import engine, Base
from app.api.v1.endpoints import auth, questions, execute, attempts, chatbot, er_diagram, er_analytics, sql_analytics, lab_analytics, labs, users, whitelist, assessments, student_assessments, erd_prompts, app_settings, course_info, login_activity, student_report, lad, research_export, course_staff_assignments, course_instances, courses
from app.api.v1.endpoints.ftt import classes as ftt_classes, tasks as ftt_tasks, tickets as ftt_tickets, timesheets as ftt_timesheets
# Import models to register them with SQLAlchemy
from app.models.user import User
from app.models.whitelist import WhitelistEntry
from app.models.question import Question
from app.models.er_diagram_question import ERDiagramQuestion
from app.models.attempt import Attempt
from app.models.progress import UserProgress
from app.models.lab import Lab
from app.models.lab_session import LabSession
from app.models.lab_attempt import LabAttempt
from app.models.lab_task import LabTask
from app.models.lab_task_submission import LabTaskSubmission
from app.models.assessment import Assessment
from app.models.assessment_item import AssessmentItem
from app.models.assessment_session import AssessmentSession
from app.models.assessment_item_visit import AssessmentItemVisit
from app.models.assessment_class_window import AssessmentClassWindow
from app.models.app_setting import AppSetting
from app.models.course_info import CourseInfo
from app.models.login_activity import LoginActivity
from app.models.platform_session import PlatformSession
from app.models.assessment_analytics import AssessmentAnalytics
# Akela multi-agent / learning-analytics models (register for SQLite auto-create)
from app.models.sql_concept import SqlConcept
from app.models.sql_concept_prerequisite import SqlConceptPrerequisite
from app.models.question_concept import QuestionConcept
from app.models.learning_event import LearningEvent
from app.models.concept_mastery import ConceptMastery
from app.models.solo_classification import SoloClassification
from app.models.sql_tutor_conversation import SqlTutorConversation
from app.models.sql_tutor_message import SqlTutorMessage
from app.models.er_diagram_draft import ErDiagramDraft
from app.models.er_diagram_image_draft import ErDiagramImageDraft
from app.api.v1.endpoints import competitions
from app.models import competition as _competition_models  # noqa: F401

from app.models.course import Course
from app.models.course_instance import CourseInstance
from app.models.course_staff_assignment import CourseStaffAssignment
from app.models.ftt.course_student_enrolment import CourseStudentEnrolment
from app.models.ftt.students import FTTStudent  # noqa: F401 -- register FTT student profiles

# Drop the broken non-partial unique index if it exists so create_all recreates it
# correctly as a partial index (WHERE is_active = 1). This fixes SQLite ignoring
# postgresql_where, which caused IntegrityError when creating a second session.
with engine.connect() as _conn:
    _conn.execute(text("DROP INDEX IF EXISTS uq_active_session_per_user_lab"))
    _conn.commit()

# Auto-create the full schema only for local SQLite. PostgreSQL feature tables
# are provisioned separately with locking to avoid races between server workers.
if "sqlite" in settings.DATABASE_URL:
    Base.metadata.create_all(bind=engine)

# Create missing Competition tables before serving requests on either backend.
# The migration serializes PostgreSQL workers and preserves existing tables/data.
from run_competition_migration import migrate as _migrate_competition_tables
_migrate_competition_tables(engine)

# Create missing FTT tables and apply safe schema changes.
# The migration serializes concurrent PostgreSQL workers and preserves existing application records
from run_ftt_models_migration import migrate as _migrate_ftt_tables
_migrate_ftt_tables(engine)

# Add lab_type column if it doesn't exist (handles existing local SQLite databases)
with engine.connect() as _conn:
    try:
        _conn.execute(text("ALTER TABLE labs ADD COLUMN lab_type VARCHAR(10) NOT NULL DEFAULT 'sql'"))
        _conn.commit()
    except Exception:
        pass  # Column already exists

# Add read_only column to labs if it doesn't exist
with engine.connect() as _conn:
    try:
        _conn.execute(text("ALTER TABLE labs ADD COLUMN read_only INTEGER NOT NULL DEFAULT 0"))
        _conn.commit()
    except Exception:
        pass  # Column already exists

# Add password column to assessments if it doesn't exist
with engine.connect() as _conn:
    try:
        _conn.execute(text("ALTER TABLE assessments ADD COLUMN password VARCHAR(255)"))
        _conn.commit()
    except Exception:
        pass  # Column already exists

# Add configurable-timer columns if they don't exist
with engine.connect() as _conn:
    try:
        _conn.execute(text("ALTER TABLE assessments ADD COLUMN time_limit_minutes INTEGER"))
        _conn.commit()
    except Exception:
        pass  # Column already exists

with engine.connect() as _conn:
    try:
        _conn.execute(text("ALTER TABLE assessment_sessions ADD COLUMN end_time TIMESTAMP"))
        _conn.commit()
    except Exception:
        pass  # Column already exists

# Timing Gateway columns (existing local SQLite databases). The
# assessment_class_windows table itself is created by create_all above.
with engine.connect() as _conn:
    try:
        _conn.execute(text("ALTER TABLE assessments ADD COLUMN gateway_enabled INTEGER DEFAULT 0 NOT NULL"))
        _conn.commit()
    except Exception:
        pass  # Column already exists

with engine.connect() as _conn:
    try:
        _conn.execute(text("ALTER TABLE assessment_sessions ADD COLUMN hard_deadline TIMESTAMP"))
        _conn.commit()
    except Exception:
        pass  # Column already exists

# Column additions to tables that may already exist in a local SQLite database
# (create_all only creates missing tables, not missing columns on existing ones).
for _stmt in (
    "ALTER TABLE er_submissions ADD COLUMN original_grade_json TEXT",
    "ALTER TABLE er_submissions ADD COLUMN override_reason TEXT",
    "ALTER TABLE er_submissions ADD COLUMN overridden_by INTEGER",
    "ALTER TABLE er_submissions ADD COLUMN overridden_at TIMESTAMP",
    "ALTER TABLE er_submissions ADD COLUMN added_by_staff_id INTEGER",
    "ALTER TABLE er_submissions ADD COLUMN added_reason TEXT",
    "ALTER TABLE er_submissions ADD COLUMN regraded_at TIMESTAMP",
    "ALTER TABLE er_submissions ADD COLUMN deductions_json TEXT",
    "ALTER TABLE platform_sessions ADD COLUMN left_at TIMESTAMP",
    "ALTER TABLE quests ADD COLUMN answers_released_at TIMESTAMP",
    "ALTER TABLE concept_mastery ADD COLUMN scaffolding_level VARCHAR(20)",
    "ALTER TABLE assessments ADD COLUMN anti_cheat_enabled INTEGER DEFAULT 1 NOT NULL",
):
    with engine.connect() as _conn:
        try:
            _conn.execute(text(_stmt))
            _conn.commit()
        except Exception:
            pass  # Column already exists

# Index additions for tables that may already exist in a local SQLite database
# (create_all does not add new indexes to a table it already sees). Speeds up the
# presence queries' last_action_at filter; see app/models/platform_session.py.
with engine.connect() as _conn:
    try:
        _conn.execute(text(
            "CREATE INDEX IF NOT EXISTS ix_platform_sessions_last_action_at "
            "ON platform_sessions (last_action_at)"
        ))
        _conn.commit()
    except Exception:
        pass  # Index already exists

print(f"Connected to database: {settings.DATABASE_URL[:30]}...")

# Provision the backend read-cache: create/seed the cache_versions table (idempotent,
# both backends) and install the after_flush auto-invalidation listener. Must run after
# the schema DDL above so the version table is ready before the first request.
from app.core import cache as _cache
_cache.bootstrap(engine)

# Create FastAPI application
app = FastAPI(
    title="SQL Learning Platform API",
    description="Backend API for SQL learning and practice platform",
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc"
)

# Configure CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def _raise_threadpool_limit():
    """Raise the cap on concurrent sync endpoint handlers.

    Every endpoint here is a synchronous `def`, so FastAPI runs it in AnyIO's
    threadpool, which defaults to only 40 threads. Under a burst of student
    submissions the 41st+ request would queue behind that cap even though the
    DB pool has room. Lift it to settings.THREADPOOL_MAX_THREADS so throughput
    is bounded by the connection pool (which fails fast) rather than by an
    invisible thread limit (which just hangs)."""
    import anyio
    anyio.to_thread.current_default_thread_limiter().total_tokens = (
        settings.THREADPOOL_MAX_THREADS
    )


@app.middleware("http")
async def stamp_received_at(request: Request, call_next):
    """Record when the request entered the app, before it waits for a threadpool worker.

    Sync endpoints run in a threadpool, so under load a request can queue here before its
    handler starts. Assessment-timer endpoints use this timestamp (rather than one taken
    inside the handler) as the query start, so the queue wait is credited back to the
    student's deadline instead of being silently lost."""
    request.state.received_at = datetime.now(timezone.utc)
    return await call_next(request)


@app.middleware("http")
async def restrict_limited_users(request: Request, call_next):
    """Confine specific accounts (see config.RESTRICTED_USER_EMAILS) to a
    fixed set of feature endpoints, regardless of their DB role."""
    auth_header = request.headers.get("authorization", "")
    if auth_header.lower().startswith("bearer "):
        payload = decode_token(auth_header[7:])
        email = (payload or {}).get("sub", "").lower()
        if email in settings.RESTRICTED_USER_EMAILS:
            path = request.url.path
            if request.method != "OPTIONS" and not any(
                path.startswith(p) for p in settings.RESTRICTED_USER_ALLOWED_PATH_PREFIXES
            ):
                return JSONResponse(
                    status_code=403,
                    content={"detail": "This account is restricted to SQL Questions and SQL Lab."},
                )
    return await call_next(request)

# Include routers
from app.api.v1.endpoints import normalization
app.include_router(normalization.router, prefix="/api/v1")
app.include_router(auth.router, prefix="/api/v1")
app.include_router(competitions.router, prefix="/api/v1")
app.include_router(questions.router, prefix="/api/v1")
app.include_router(execute.router, prefix="/api/v1")
app.include_router(attempts.router, prefix="/api/v1")
app.include_router(chatbot.router, prefix="/api/v1")
app.include_router(er_diagram.router, prefix="/api/v1")
app.include_router(er_analytics.router, prefix="/api/v1")
app.include_router(sql_analytics.router, prefix="/api/v1")
app.include_router(lab_analytics.router, prefix="/api/v1")
app.include_router(erd_prompts.router, prefix="/api/v1")
app.include_router(app_settings.router, prefix="/api/v1")
app.include_router(course_info.router, prefix="/api/v1")
app.include_router(labs.router, prefix="/api/v1")
app.include_router(users.router, prefix="/api/v1")
app.include_router(whitelist.router, prefix="/api/v1")
app.include_router(assessments.router, prefix="/api/v1")
app.include_router(student_assessments.router, prefix="/api/v1")
app.include_router(student_report.router, prefix="/api/v1")
app.include_router(login_activity.router, prefix="/api/v1")
app.include_router(lad.router, prefix="/api/v1")
app.include_router(research_export.router, prefix="/api/v1")

# Leaderboard (per-lab and overall).
from app.api.v1.endpoints import leaderboard  # noqa: E402
app.include_router(leaderboard.router, prefix="/api/v1")

# Stars (points ledger)
from app.api.v1.endpoints import points  # noqa: E402
app.include_router(points.router, prefix="/api/v1")

# Quests (staff-made multiple-choice quizzes)
from app.api.v1.endpoints import quests  # noqa: E402
app.include_router(quests.router, prefix="/api/v1")

# Tutorial attendance (Wooclap results uploaded by staff)
from app.api.v1.endpoints import tutorial_attendance  # noqa: E402
app.include_router(tutorial_attendance.router, prefix="/api/v1")

# Relational Algebra (FYP): switched off (404) unless RA_ENABLED=true. Imported on its
# own line, not added to the long import above, to keep merges with main conflict-free.
from app.api.v1.endpoints import ra  # noqa: E402
from app.services.ra.local_schema import add_missing_columns as _ra_add_missing_columns  # noqa: E402
app.include_router(ra.router, prefix="/api/v1")
_ra_add_missing_columns(engine)
app.include_router(course_staff_assignments.router, prefix="/api/v1")
app.include_router(course_instances.router, prefix="/api/v1")
app.include_router(courses.router, prefix="/api/v1")
app.include_router(ftt_classes.router, prefix="/api/v1")
app.include_router(ftt_tasks.router, prefix="/api/v1")
app.include_router(ftt_tickets.router, prefix="/api/v1")
app.include_router(ftt_timesheets.router, prefix="/api/v1")


@app.get("/")
def read_root():
    """Root endpoint"""
    return {"message": "SQL Learning Platform API", "version": "1.0.0"}


@app.get("/health")
def health_check():
    """Health check endpoint"""
    return {"status": "healthy"}

# AskNarelle management uses Akela authentication and staff permissions.
from app.api.v1.endpoints import chatbot_management  # noqa: E402
app.include_router(chatbot_management.router, prefix="/api/v1")
