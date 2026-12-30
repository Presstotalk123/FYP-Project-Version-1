"""Admin-tunable application settings.

Reads are open to any authenticated user, because the UI has to know whether to
offer an action before the user attempts it. Writes are staff/admin only.
"""

from typing import Optional

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import get_current_user, require_staff_role
from app.models.user import User
from app.services import app_settings as settings_service

router = APIRouter(prefix="/settings", tags=["settings"])


class ErdSettings(BaseModel):
    student_authoring_enabled: bool
    whatif_enabled: bool = False


class ErdSettingsUpdate(BaseModel):
    """Each toggle is saved on its own, so a field left out keeps its value
    rather than being reset to a default by a client that predates it."""
    student_authoring_enabled: Optional[bool] = None
    whatif_enabled: Optional[bool] = None


def _read(db: Session) -> ErdSettings:
    return ErdSettings(
        student_authoring_enabled=settings_service.get_bool(db, settings_service.ERD_STUDENT_AUTHORING),
        whatif_enabled=settings_service.get_bool(db, settings_service.ERD_WHATIF),
    )


@router.get("/erd", response_model=ErdSettings)
def get_erd_settings(
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    return _read(db)


@router.put("/erd", response_model=ErdSettings)
def update_erd_settings(
    body: ErdSettingsUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_staff_role),
):
    if body.student_authoring_enabled is not None:
        settings_service.set_bool(db, settings_service.ERD_STUDENT_AUTHORING,
                                  body.student_authoring_enabled, updated_by=current_user.id)
    if body.whatif_enabled is not None:
        settings_service.set_bool(db, settings_service.ERD_WHATIF,
                                  body.whatif_enabled, updated_by=current_user.id)
    return _read(db)
