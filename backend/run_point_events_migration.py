"""One-off migration: create the point_events table (Stars) on Postgres.

SQLite creates it automatically at startup (main.py create_all), so this is
only needed against Postgres, once, before deploying the Stars feature:

    python run_point_events_migration.py

Safe to re-run: create_all only ever emits CREATE TABLE for a table that is
missing, and the table's constraints (primary key, the five foreign keys, the
unique (user_id, reason, source_key) rule) are baked into that CREATE, so there
is nothing to repair afterwards. Mirrors run_user_preferences_migration.py.
"""
from sqlalchemy import inspect as sa_inspect
from sqlalchemy.engine import Engine

from app.database import Base, engine
from app.models.point_event import PointEvent


def ensure_schema(target_engine: Engine) -> str:
    """Create point_events if missing. Returns what actually happened, so
    a deploy log distinguishes "just created" from "nothing to do"."""
    table_name = PointEvent.__table__.name
    if sa_inspect(target_engine).has_table(table_name):
        return "point_events ready (table already present)"

    Base.metadata.create_all(bind=target_engine, tables=[PointEvent.__table__])
    return "point_events created"


def main() -> None:
    print(ensure_schema(engine))


if __name__ == "__main__":
    main()
