"""Read and write admin-tunable settings.

Defaults live here, in code, so a missing row is a well-defined state rather
than a bug. Callers never see None.
"""

import json
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models.app_setting import AppSetting

#: Students may author their own ERD questions. Off unless staff turn it on.
ERD_STUDENT_AUTHORING = "erd.student_authoring_enabled"

#: Practice solves per topic needed for Basic / Intermediate / Advanced / Master.
TIER_THRESHOLDS = "tiers.thresholds"
#: Class groups in the single-tier (control) group of the tiered-badge pilot.
TIER_SINGLE_TIER_GROUPS = "tiers.single_tier_class_groups"
#: When the course ended (ISO datetime), for the Top Ranker badge. Unset = not ended.
COURSE_ENDED_AT = "tiers.course_ended_at"

DEFAULTS: dict[str, bool] = {
    ERD_STUDENT_AUTHORING: False,
}

JSON_DEFAULTS: dict[str, Any] = {
    TIER_THRESHOLDS: [1, 3, 5, 7],
    TIER_SINGLE_TIER_GROUPS: [],
    COURSE_ENDED_AT: None,
}

_TRUE = {"1", "true", "yes", "on"}


def get_bool(db: Session, key: str) -> bool:
    row = db.query(AppSetting).filter(AppSetting.key == key).first()
    if row is None:
        return DEFAULTS.get(key, False)
    return str(row.value).strip().lower() in _TRUE


def set_bool(db: Session, key: str, value: bool, *, updated_by: Optional[int] = None) -> bool:
    row = db.query(AppSetting).filter(AppSetting.key == key).first()
    if row is None:
        row = AppSetting(key=key, value="true" if value else "false", updated_by=updated_by)
        db.add(row)
    else:
        row.value = "true" if value else "false"
        row.updated_by = updated_by
    db.commit()
    return value


def get_json(db: Session, key: str) -> Any:
    """A JSON-valued setting (a list, a string, ...). An unreadable row falls back
    to the default, like a missing one."""
    row = db.query(AppSetting).filter(AppSetting.key == key).first()
    if row is None:
        return JSON_DEFAULTS.get(key)
    try:
        return json.loads(row.value)
    except (TypeError, ValueError):
        return JSON_DEFAULTS.get(key)


def set_json(db: Session, key: str, value: Any, *, updated_by: Optional[int] = None) -> Any:
    """Store a JSON-valued setting. Does not commit, so several can be saved together."""
    row = db.query(AppSetting).filter(AppSetting.key == key).first()
    if row is None:
        db.add(AppSetting(key=key, value=json.dumps(value), updated_by=updated_by))
    else:
        row.value = json.dumps(value)
        row.updated_by = updated_by
    return value
