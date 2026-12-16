"""Upgrade Database Rescue tables while preserving application records.

Called automatically during backend startup, or run manually from backend:
python run_competition_migration.py
Safe to repeat on both PostgreSQL and SQLite, including concurrent PostgreSQL
workers. Existing users must already exist.
Do NOT use the legacy destructive create_tables.py to upgrade a running database.
"""
from sqlalchemy import inspect, select, text
from sqlalchemy.schema import CreateTable
from app.database import Base, engine
from app.models import competition  # noqa: F401


_LOCK_KEY = 727_002  # Separate from the RA schema upgrade lock.


def remove_practice_counter(conn):
    name = "competition_practice_attempts"
    if "number" not in {c["name"] for c in inspect(conn).get_columns(name)}:
        return
    if conn.dialect.name == "postgresql":
        # PostgreSQL also removes the unique constraint involving this column.
        conn.execute(text(f"ALTER TABLE {name} DROP COLUMN number"))
        clear_counter_events(conn)
        return
    # SQLite cannot drop a column that belongs to a UNIQUE constraint. Copy the
    # retained sessions, including their IDs, inside a savepoint before swapping
    # the table. No other table references this table through a foreign key.
    table = competition.CompetitionPracticeAttempt.__table__
    replacement = name + "_counter_upgrade"
    ddl = str(CreateTable(table).compile(dialect=conn.dialect)).replace(
        f"CREATE TABLE {name}", f"CREATE TABLE {replacement}", 1)
    columns = ", ".join(column.name for column in table.columns)
    with conn.begin_nested():
        conn.execute(text(ddl))
        conn.execute(text(f"INSERT INTO {replacement} ({columns}) SELECT {columns} FROM {name}"))
        conn.execute(text(f"DROP TABLE {name}"))
        conn.execute(text(f"ALTER TABLE {replacement} RENAME TO {name}"))
        for index in table.indexes:
            index.create(conn)
        clear_counter_events(conn)


def clear_counter_events(conn):
    events = competition.CompetitionEvent.__table__
    for row in conn.execute(select(events.c.id, events.c.payload).where(events.c.event_type == "practice_attempt_started")).all():
        if "number" in row.payload:
            conn.execute(events.update().where(events.c.id == row.id).values(
                payload={key: value for key, value in row.payload.items() if key != "number"}))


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
        if "origin_key" not in {c["name"] for c in inspect(conn).get_columns("competitions")}:
            conn.execute(text("ALTER TABLE competitions ADD COLUMN origin_key VARCHAR(100)"))
        conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS ix_competitions_origin_key ON competitions (origin_key)"))
        # Retain historical snapshots and participation when staff remove items.
        for table, column, default in (
            ("competitions", "is_deleted", 0),
            ("competition_incidents", "is_deleted", 0),
            ("competition_incident_versions", "is_approved", 1),
        ):
            if column not in {c["name"] for c in inspect(conn).get_columns(table)}:
                conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} INTEGER NOT NULL DEFAULT {default}"))
        if "explanation_grade" not in {c["name"] for c in inspect(conn).get_columns("competition_submissions")}:
            conn.execute(text("ALTER TABLE competition_submissions ADD COLUMN explanation_grade JSON"))
        remove_practice_counter(conn)
    return [t.name for t in tables]


if __name__ == "__main__":
    print("Competition tables ready: " + ", ".join(migrate()))
