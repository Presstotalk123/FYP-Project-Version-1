"""One-off migration: create the quest tables (quests, quest_topics,
quest_questions, quest_attempts) on Postgres.

SQLite creates them automatically at startup (main.py create_all, plus the
answers_released_at column added to an existing local quests table), so this is
only needed against Postgres, once, before deploying the Quests feature. The
tables are created with every column, answers_released_at included:

    python run_quests_migration.py

Safe to re-run: create_all only emits CREATE TABLE for tables that are missing,
and each table's keys and unique rules are part of that CREATE. Mirrors
run_point_events_migration.py.
"""
from sqlalchemy import inspect as sa_inspect
from sqlalchemy.engine import Engine

from app.database import Base, engine
from app.models.quest import Quest, QuestAttempt, QuestQuestion, QuestTopic

# Parents before children, so foreign keys resolve.
TABLES = [Quest.__table__, QuestTopic.__table__, QuestQuestion.__table__, QuestAttempt.__table__]


def ensure_schema(target_engine: Engine) -> list[str]:
    """Create any missing quest table. Returns what happened to each one."""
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
