"""Bring the course, staff, user, and FTT tables up to the current ORM schema.

Called automatically during backend startup, or run manually from backend:
    python run_ftt_models_migration.py

Supports SQLite and PostgreSQL, including concurrent PostgreSQL workers. 

It creates missing mapped tables and indexes, and adds safe missing
nullable or server-defaulted columns. 

Changes to existing column definitions, constraints, and data that require 
backfilling must be handled through explicit, reviewed migrations.

Existing Akela data and legacy-only columns are retained. 
"""
from sqlalchemy import inspect, text
from sqlalchemy.schema import CreateColumn

from app.config import settings
from app.database import Base, engine
import app.models  # noqa: F401 -- register every mapped model in Base.metadata

_LOCK_KEY = 727_003 # Separate lock from other Akela feature migrations.

ROOT_TABLES = {
    "users",
    "courses",
    "course_instances",
    "course_staff_assignments",
}

FTT_TABLES = {
    "classes",
    "course_student_enrolments",
    "ftt_students",
    "tasks",
    "task_classes",
    "task_students",
    "tickets",
    "ticket_classes",
    "ticket_students",
    "files",
    "comments",
    "timesheets",
    "timesheet_entries",
    "timesheet_logs",
}

TARGET_TABLES = ROOT_TABLES | FTT_TABLES

def _validate_models() -> None:
    """Ensure all tareget tables have registered ORM models."""
    missing_models = TARGET_TABLES - set(Base.metadata.tables)

    if missing_models:
        raise RuntimeError(
            f"Missing ORM models: {sorted(missing_models)}"
        )

def _ensure_safe_missing_columns(connection, table_names: set[str]) -> None:
    """Add missing coumns that can safely be introduced."""
    inspector = inspect(connection)
    preparer = connection.dialect.identifier_preparer

    existing_tables = set(inspector.get_table_names())

    for table_name in sorted(table_names):
        if table_name not in existing_tables:
            raise RuntimeError(
                f"Expected table {table_name} does not exist."
            )

        existing_columns = {column["name"] for column in inspector.get_columns(table_name)}

        table = Base.metadata.tables[table_name]

        for column in table.columns:
            if column.name in existing_columns:
                continue
            if column.primary_key:
                raise RuntimeError(
                    f"Cannot automatically add primary key column "
                    f"{table_name}.{column.name}. "
                    "An explicit migraaation is required."
                )
            
            if column.foreign_keys:
                raise RuntimeError(
                    f"Cannot automatically add foreign key column "
                    f"{table.name}.{column.name} "
                    "An explicit constraint migration is required."
                )
            
            if column.unique:
                raise RuntimeError(
                    f"Cannot automaatically add unique column "
                    f"{table.name}.{column.name}."
                    "An explicit constraint migration is required."
                )

            if not column.nullable and column.server_default is None:
                raise RuntimeError(
                    f"Cannot safely add required column {table_name}.{column.name}: "
                    "it has no server default for existing rows. Add a reviewed data backfill first."
                )

            ddl = str(CreateColumn(column).compile(dialect=connection.dialect))
    
            connection.exec_driver_sql(
                f"ALTER TABLE {preparer.quote(table_name)} ADD COLUMN {ddl}"
            )

            print(f"[FTT Migration] Added {table_name}.{column.name}")


def _ensure_indexes(connection, table_names: set[str]) -> None:
    """Create missing indexes defined by the ORM models."""
    for table_name in sorted(table_names):
        table = Base.metadata.tables[table_name]

        for index in table.indexes:
            index.create(connection, checkfirst=True)

def migrate(bind=engine) -> list[str]:
    """Migrate the Akela RBAC and FTT database schema."""
    if bind.dialect.name not in {"sqlite", "postgresql"}:
        raise RuntimeError(
            f"Unsupported database dialect: {bind.dialect.name}"
        )
    
    print(f"[FTT Migration] Database dialect: {bind.dialect.name}")

    _validate_models()

    # Only target RBAC and FTT tables, in foreign key dependency order
    tables = [
        table 
        for table in Base.metadata.sorted_tables 
        if table.name in TARGET_TABLES
    ]

    with bind.begin() as connection:
        # Prevent concurrent PostgreSQL workers from running the FTT migration simultaneously
        if connection.dialect.name == "postgresql":
            connection.execute(
                text("SELECT pg_advisory_xact_lock(:key)"),
                {"key": _LOCK_KEY},
            )
        # Ensure that the existing Akela database is initialised
        if not inspect(connection).has_tables("users"):
            raise RuntimeError("Initialise the Akela users table before running the FTT migration.")
        
        existing_tables = set(inspect(connection.get_table_names()))

        missing_tables = TARGET_TABLES - existing_tables

        print(
            f"[FTT Migration] Missing tables: "
            f"{sorted(missing_tables)}"
        )

        # Create missing tables in foreign key dependency order. Avoid metadata-wide creation hooks for unrelated tables.
        for table in tables:
            table.create(bind=connection, checkfirst=True,)

        # Safely introduce missing columns
        _ensure_safe_missing_columns(connection, TARGET_TABLES,)

        # Create missing tables
        _ensure_indexes(connection, TARGET_TABLES,)

        print("[FTT Migration] Migration completed successfully.")
        print("[FTT Migration] Existing legacy-only columns were retained.")

        return [table.name for table in tables]

if __name__ == "__main__":
    print("FTT tables ready: " + ", ".join(migrate()))