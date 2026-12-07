"""Add only Database Rescue tables; never drop or reset application tables.

Called automatically during backend startup, or run manually from backend:
python run_competition_migration.py
Safe to repeat on both PostgreSQL and SQLite, including concurrent PostgreSQL
workers. Existing users must already exist.
Do NOT use the legacy destructive create_tables.py to upgrade a running database.
"""
from sqlalchemy import inspect, text
from app.database import Base, engine
from app.models import competition  # noqa: F401


_LOCK_KEY = 727_002  # Separate from the RA schema upgrade lock.


def migrate(bind=engine):
    tables = [t for t in Base.metadata.sorted_tables if t.name == "competitions" or t.name.startswith("competition_")]
    with bind.begin() as conn:
        if conn.dialect.name == "postgresql":
            # Lock before checking for tables so workers cannot race on CREATE TABLE.
            # The transaction releases the lock on both commit and rollback.
            conn.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": _LOCK_KEY})
        if not inspect(conn).has_table("users"):
            raise RuntimeError("Initialise the application users table before adding Competition tables.")
        # Avoid metadata-wide enum hooks belonging to unrelated application tables.
        for table in tables:
            table.create(bind=conn, checkfirst=True)
    return [t.name for t in tables]


if __name__ == "__main__":
    print("Competition tables ready: " + ", ".join(migrate()))
