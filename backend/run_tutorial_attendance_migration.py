"""One-off migration: create the tutorial attendance tables (tutorial_sessions,
tutorial_attendance) on Postgres.

SQLite creates them automatically at startup (main.py create_all), so this is only
needed against Postgres, once, before deploying the Attendance feature:

    python run_tutorial_attendance_migration.py

Safe to re-run: create_all only emits CREATE TABLE for tables that are missing, and
each table's keys and unique rules are part of that CREATE. Mirrors
run_quests_migration.py.
"""
from sqlalchemy import inspect as sa_inspect
from sqlalchemy.engine import Engine

from app.database import Base, engine
from app.models.tutorial_attendance import TutorialAttendance, TutorialSession

# Parents before children, so foreign keys resolve.
TABLES = [TutorialSession.__table__, TutorialAttendance.__table__]


def ensure_schema(target_engine: Engine) -> list[str]:
    """Create any missing attendance table. Returns what happened to each one."""
    existing = set(sa_inspect(target_engine).get_table_names())
    missing = [t for t in TABLES if t.name not in existing]
    if missing:
        Base.metadata.create_all(bind=target_engine, tables=missing)
    return [f"{t.name} {'created' if t in missing else 'ready (table already present)'}" for t in TABLES]


def main() -> None:
    for line in ensure_schema(engine):
        print(line)


if __name__ == "__main__":
    main()
