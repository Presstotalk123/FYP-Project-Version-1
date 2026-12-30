"""Create the What-If simulation tables, and add columns added since.

Uses SQLAlchemy ``create_all`` on the three ORM models, so the DDL is generated
for whatever dialect ``DATABASE_URL`` points at (SQLite locally, PostgreSQL in
production) and re-running is a no-op. ``create_all`` never adds a column to a
table that already exists, so later columns are added one by one, each skipped
when it is already there. ``migrations/add_erd_whatif_tables.sql`` documents the
equivalent PostgreSQL DDL for reference.

Run on Postgres before setting ERD_WHATIF_ENABLED=true. SQLite creates the
tables itself at startup (main.py).
"""
from sqlalchemy import create_engine, inspect, text

from app.config import settings
from app.database import Base
from app.models.whatif_sequence import WhatIfSequence
from app.models.whatif_step import WhatIfStep
from app.models.whatif_question_config import WhatIfQuestionConfig

# (table, column, type): columns added after the tables first shipped.
LATER_COLUMNS = [
    ("whatif_sequences", "site_json", "TEXT"),
    ("whatif_sequences", "live_json", "TEXT"),
]


def main():
    engine = create_engine(settings.DATABASE_URL)
    Base.metadata.create_all(
        engine,
        tables=[WhatIfSequence.__table__, WhatIfStep.__table__, WhatIfQuestionConfig.__table__],
    )
    existing = {t: {c["name"] for c in inspect(engine).get_columns(t)} for t, _, _ in LATER_COLUMNS}
    with engine.begin() as conn:
        for table, column, kind in LATER_COLUMNS:
            if column not in existing[table]:
                conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {kind}"))
                print(f"added {table}.{column}")
    # The dialect only: the URL carries credentials.
    print("erd_whatif migration applied (", engine.dialect.name, ")")


if __name__ == "__main__":
    main()
