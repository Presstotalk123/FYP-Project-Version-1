"""Admin-tunable application settings.

Reads are open to any authenticated user, because the UI has to know whether to
offer an action before the user attempts it. Writes are staff/admin only.
The tiered-badge settings are the exception: students never need them (their own
tiers come with /points/me/history), so reads are staff-only and writes admin-only.
"""
from datetime import datetime
from typing import List, Optional

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import get_current_user, require_admin_role, require_staff_role
from app.models.user import User
from app.services import app_settings as settings_service
from app.services import leaderboard as leaderboard_service
from app.services import points as points_service

router = APIRouter(prefix="/settings", tags=["settings"])


class ErdSettings(BaseModel):
    student_authoring_enabled: bool


@router.get("/erd", response_model=ErdSettings)
def get_erd_settings(
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    return ErdSettings(
        student_authoring_enabled=settings_service.get_bool(
            db, settings_service.ERD_STUDENT_AUTHORING
        )
    )


@router.put("/erd", response_model=ErdSettings)
def update_erd_settings(
    body: ErdSettings,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_staff_role),
):
    settings_service.set_bool(
        db,
        settings_service.ERD_STUDENT_AUTHORING,
        body.student_authoring_enabled,
        updated_by=current_user.id,
    )
    return body


class TierSettingsUpdate(BaseModel):
    thresholds: List[int] = Field(..., description="Solves for Basic, Intermediate, Advanced, Master")
    single_tier_class_groups: List[str] = Field(..., description="The pilot's control group: no tiers shown")
    course_ended_at: Optional[datetime] = Field(None, description="When the course ended (Top Ranker badge)")

    @field_validator("thresholds")
    @classmethod
    def strictly_increasing(cls, value: List[int]) -> List[int]:
        if len(value) != len(points_service.TIERS) or any(v < 1 for v in value) \
                or any(a >= b for a, b in zip(value, value[1:])):
            raise ValueError("Give four whole numbers of at least 1, each larger than the one before")
        return value


class TierSettings(TierSettingsUpdate):
    class_groups: List[str] = Field(..., description="Class groups of active students, to choose from")


def _tier_settings(db: Session) -> TierSettings:
    thresholds = points_service.tier_thresholds(db)
    return TierSettings(
        thresholds=[thresholds[t] for t in points_service.TIERS],
        single_tier_class_groups=settings_service.get_json(db, settings_service.TIER_SINGLE_TIER_GROUPS) or [],
        course_ended_at=points_service.course_ended_at(db),
        class_groups=leaderboard_service.class_groups(db),
    )


@router.get("/tiers", response_model=TierSettings)
def get_tier_settings(
    db: Session = Depends(get_db),
    _: User = Depends(require_staff_role),
):
    return _tier_settings(db)


@router.put("/tiers", response_model=TierSettings)
def update_tier_settings(
    body: TierSettingsUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin_role),
):
    """Changing thresholds only affects tiers credited afterwards; earned tiers stay."""
    settings_service.set_json(db, settings_service.TIER_THRESHOLDS, body.thresholds, updated_by=current_user.id)
    settings_service.set_json(db, settings_service.TIER_SINGLE_TIER_GROUPS,
                              sorted(set(body.single_tier_class_groups)), updated_by=current_user.id)
    settings_service.set_json(db, settings_service.COURSE_ENDED_AT,
                              body.course_ended_at.isoformat() if body.course_ended_at else None,
                              updated_by=current_user.id)
    db.commit()
    return _tier_settings(db)
