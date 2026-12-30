"""Create the What-If simulation tables.

Uses SQLAlchemy ``create_all`` on the three ORM models, so the DDL is generated
for whatever dialect ``DATABASE_URL`` points at (SQLite locally, PostgreSQL in
production) and re-running is a no-op. ``migrations/add_erd_whatif_tables.sql``
documents the equivalent PostgreSQL DDL for reference.

Run on Postgres before setting ERD_WHATIF_ENABLED=true. SQLite creates the
tables itself at startup (main.py).
"""
from sqlalchemy import create_engine

from app.config import settings
from app.database import Base
from app.models.whatif_sequence import WhatIfSequence
from app.models.whatif_step import WhatIfStep
from app.models.whatif_question_config import WhatIfQuestionConfig


def main():
    engine = create_engine(settings.DATABASE_URL)
    Base.metadata.create_all(
        engine,
        tables=[WhatIfSequence.__table__, WhatIfStep.__table__, WhatIfQuestionConfig.__table__],
    )
    print("erd_whatif migration applied to", settings.DATABASE_URL)


if __name__ == "__main__":
    main()
