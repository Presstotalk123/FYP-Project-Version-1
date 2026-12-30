from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session
from app.config import settings
from app.database import get_db
from app.models.user import User
from app.models.whitelist import WhitelistEntry
from app.schemas.auth import GoogleAuthRequest, MicrosoftAuthRequest, Token
from app.schemas.user import UserResponse
from app.core.security import verify_google_token, verify_microsoft_token, create_access_token
from app.core.cache import cache_read, Ns
from app.dependencies import get_current_user
from app.services.login_activity import record_login_day
from app.services import platform_usage

from app.models.course import Course
from app.models.course_instance import CourseInstance
from app.models.course_staff_assignment import CourseStaffAssignment, StaffAssignmentStatus
from app.models.ftt.students import FTTStudent

router = APIRouter(prefix="/auth", tags=["authentication"])


def _issue_token_for_whitelisted_email(email: str, db: Session) -> dict:
    """Shared SSO login logic used by every identity provider.

    Given an authenticated email address, validates it against the whitelist,
    creates or updates the corresponding User (syncing role/name/class_group from
    the whitelist entry), and returns a signed JWT access-token response.

    Only the email is used to decide whether the user may log in. Raises 403 if the
    email is not whitelisted.
    """
    email = email.lower()

    def _lookup_whitelist_entry() -> dict | None:
        # Fully serialize while the session is open -- a cached payload must never
        # be a session-bound ORM row (see app.core.cache module docstring).
        entry = db.query(WhitelistEntry).filter(WhitelistEntry.email == email).first()
        if not entry:
            return None
        return {"role": entry.role, "name": entry.name, "class_group": entry.class_group}

    entry = cache_read(db, Ns.WHITELIST, key=("email", email), producer=_lookup_whitelist_entry)
    if not entry:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access not granted. Contact your administrator.",
        )

    user = db.query(User).filter(User.email == email).first()
    if user:
        if user.role != entry["role"]:
            user.role = entry["role"]
        # Sync profile info from whitelist
        user.name = entry["name"]
        user.class_group = entry["class_group"]
        user.is_active = 1
    else:
        user = User(
            email=email,
            hashed_password="",
            role=entry["role"],
            name=entry["name"],
            class_group=entry["class_group"],
            is_active=1,
        )
        db.add(user)
        db.flush()

    # Link a roster-provisioned FTT profile to this authenticated student
    # account by the email verified through the identity provider.
    if user.role.value == "student":
        ftt_student = db.query(FTTStudent).filter(
            FTTStudent.email == email,
        ).first()
        if ftt_student is not None:
            if ftt_student.user_id not in (None, user.id):
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="This FTT student profile is linked to a different Akela account.",
                )
            ftt_student.user_id = user.id
            if not ftt_student.name:
                ftt_student.name = user.name

    db.commit()
    db.refresh(user)

    # Record today's (SGT) login day for the streak/calendar feature. Students
    # only; at most one row per calendar day. Never blocks the login — the helper
    # swallows its own errors.
    record_login_day(db, user)

    # Open a platform-time session (students only) and embed its id as the ``sid``
    # claim so each authenticated action can advance its own session's
    # last_action_at. Returns None for staff/admin or on failure — login proceeds.
    sid = platform_usage.start_session(db, user)

    token_data = {"sub": user.email, "role": user.role.value}
    if sid is not None:
        token_data["sid"] = sid
    access_token = create_access_token(data=token_data)
    return {"access_token": access_token, "token_type": "bearer"}


@router.post("/google", response_model=Token)
def google_login(
    request: GoogleAuthRequest,
    db: Session = Depends(get_db),
):
    payload = verify_google_token(request.token)
    if not payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Google token",
        )

    email: str = payload.get("email", "")
    if not email:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google token missing email",
        )

    return _issue_token_for_whitelisted_email(email, db)


@router.post("/microsoft", response_model=Token)
def microsoft_login(
    request: MicrosoftAuthRequest,
    db: Session = Depends(get_db),
):
    payload = verify_microsoft_token(request.token)
    if not payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Microsoft token",
        )

    # The Azure App registration is configured to return the user's email. Fall back
    # to preferred_username (a UPN, which is email-shaped) only when it is a real email.
    email: str = payload.get("email") or payload.get("preferred_username") or ""
    if "@" not in email:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Microsoft token missing email",
        )

    return _issue_token_for_whitelisted_email(email, db)


# @router.get("/me", response_model=UserResponse)
# def get_current_user_info(current_user: User = Depends(get_current_user)):
#     return current_user

@router.get("/me", response_model=UserResponse)
def get_current_user_info(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Returns the signed-in user's profile and active visible course roles."""
    assignment_rows = (
        db.query(CourseStaffAssignment, CourseInstance, Course).join(
            CourseInstance, CourseInstance.id == CourseStaffAssignment.course_instance_id,
        ).join(
            Course, Course.id == CourseInstance.course_id
        ).filter(
            CourseStaffAssignment.user_id == current_user.id,
            CourseStaffAssignment.status == StaffAssignmentStatus.ACTIVE,
            CourseStaffAssignment.is_deleted == 0,
            CourseInstance.is_deleted == 0,
            Course.is_deleted == 0,
        ).order_by(
            CourseInstance.academic_year, 
            CourseInstance.semester, Course.course_code
        ).all()
    )

    return UserResponse(
        id=current_user.id,
        email=current_user.email,
        name=current_user.name,
        class_group=current_user.class_group,
        role=current_user.role,
        created_at=current_user.created_at,
        is_active=bool(current_user.is_active),
        course_assignments=[
            {
                "id": assignment.id,
                "course_id": course.id,
                "course_instance_id": instance.id,
                "course_code": course.course_code,
                "course_name": course.course_name,
                "academic_year": instance.academic_year, 
                "semester": instance.semester,
                "course_role": assignment.course_role,
            }
            for assignment, instance, course in assignment_rows
        ],
    )
