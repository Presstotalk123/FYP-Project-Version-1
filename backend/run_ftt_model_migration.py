"""Bring the course, staff, user, and FTT tables up to the current ORM schema.

This is a model-driven migration for the SQLite database configured by
DATABASE_URL. It creates missing mapped tables/indexes and adds safe missing
nullable or server-defaulted columns. It deliberately refuses unsafe changes
to existing columns or data; those require an explicit data migration.

Run from the backend directory:
    python run_course_ftt_model_migration.py
"""
from sqlalchemy import create_engine, inspect
from sqlalchemy.schema import CreateColumn

from app.config import settings
from app.database import Base
import app.models  # noqa: F401 -- register every mapped model in Base.metadata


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


def _ensure_safe_missing_columns(connection, table_names: set[str]) -> None:
    inspector = inspect(connection)
    preparer = connection.dialect.identifier_preparer

    for table_name in sorted(table_names):
        if table_name not in inspector.get_table_names():
            continue
        existing = {column["name"] for column in inspector.get_columns(table_name)}
        table = Base.metadata.tables[table_name]
        for column in table.columns:
            if column.name in existing:
                continue
            if not column.nullable and column.server_default is None and not column.primary_key:
                raise RuntimeError(
                    f"Cannot safely add required column {table_name}.{column.name}: "
                    "it has no server default for existing rows. Add a reviewed data backfill first."
                )
            ddl = str(CreateColumn(column).compile(dialect=connection.dialect))
            connection.exec_driver_sql(
                f"ALTER TABLE {preparer.quote(table_name)} ADD COLUMN {ddl}"
            )
            print(f"Added {table_name}.{column.name}")


def _ensure_indexes(connection, table_names: set[str]) -> None:
    for table_name in sorted(table_names):
        table = Base.metadata.tables[table_name]
        for index in table.indexes:
            index.create(connection, checkfirst=True)


def main() -> None:
    engine = create_engine(settings.DATABASE_URL)
    try:
        if engine.dialect.name not in {"sqlite", "postgresql"}:
            raise RuntimeError(f"Unsupported database dialect: {engine.dialect.name}")

        tables = [Base.metadata.tables[name] for name in TARGET_TABLES if name in Base.metadata.tables]
        with engine.begin() as connection:
            # Creates any newly introduced tables in FK dependency order.
            Base.metadata.create_all(connection, tables=tables, checkfirst=True)
            _ensure_safe_missing_columns(connection, TARGET_TABLES)
            _ensure_indexes(connection, TARGET_TABLES)

        print(
            "Course, course-instance, staff, user, and FTT ORM schema migration "
            "completed. Existing legacy-only columns were retained."
        )
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
