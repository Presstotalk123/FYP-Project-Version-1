"""Bring the course, staff, user, and FTT tables up to the current ORM schema.

This is a model-driven migration for the SQLite or PostgreSQL database configured by
DATABASE_URL. 

It creates missing mapped tables/indexes and adds safe missing
nullable or server-defaulted columns. 

Changes to existing column definitions, constraints, and data that require 
backfilling must be handled through explicit, reviewed migrations.

Run from the backend directory:
    python run_ftt_model_migration.py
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

def _validate_models() -> None:
    missing_models = TARGET_TABLES - set(Base.metadata.tables)

    if missing_models:
        raise RuntimeError(
            f"Missing ORM models: {sorted(missing_models)}"
        )

def _ensure_safe_missing_columns(connection, table_names: set[str]) -> None:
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

        print(f"Database dialect: {engine.dialect.name}")
        print(
            f"Target database: "
            f"{engine.url.render_as_string(hide_password=True)}"
        )

        _validate_models()

        tables = [
            Base.metadata.tables[name]
            for name in sorted(TARGET_TABLES)
        ]

        with engine.begin() as connection:
            existing_tables= set(inspect(connection).get_table_names())

            missing_tables = TARGET_TABLES - existing_tables
            
            print(f"Missing tables: {sorted(missing_tables)}")

            # Creates any newly introduced tables in FK dependency order.
            Base.metadata.create_all(connection, tables=tables, checkfirst=True)
            _ensure_safe_missing_columns(connection, TARGET_TABLES)
            _ensure_indexes(connection, TARGET_TABLES)

        print("Migration completed successfully.")
        print("Existing legacy-only columns were retained.")
        
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
