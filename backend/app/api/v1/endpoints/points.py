from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import get_current_user
from app.models.user import User, UserRole
from app.schemas.points import PointsBadges, PointsHistory, PointsSummary
from app.services import points as points_service

router = APIRouter(prefix="/points", tags=["points"])


def require_student(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role != UserRole.STUDENT:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Stars are only for students")
    return current_user


@router.get("/me", response_model=PointsSummary)
def get_my_points(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_student),
):
    points_service.sync_points(db, current_user)
    return points_service.summary(db, current_user.id)


@router.get("/me/badges", response_model=PointsBadges)
def get_my_badges(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_student),
):
    points_service.sync_points(db, current_user)
    return points_service.badges(db, current_user.id)


@router.get("/me/history", response_model=PointsHistory)
def get_my_points_history(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_student),
):
    points_service.sync_points(db, current_user)
    tiers_on = points_service.tiers_enabled(db, current_user)
    return PointsHistory(
        summary=points_service.summary(db, current_user.id),
        rules=points_service.rules(tiers_on),
        events=points_service.history(db, current_user.id),
        badges=points_service.badge_catalogue(db, current_user.id),
        tiers=points_service.topic_tiers(db, current_user) if tiers_on else None,
    )
