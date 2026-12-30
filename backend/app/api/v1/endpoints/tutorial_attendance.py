from datetime import date
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import get_current_user, require_staff_role
from app.models.user import User, UserRole
from app.schemas.tutorial_attendance import (
    AttendanceSetIn,
    AttendanceTable,
    MyAttendance,
    TutorialSessionDetail,
    TutorialSessionSummary,
    WooclapPreview,
)
from app.services import tutorial_attendance as attendance_service

router = APIRouter(prefix="/attendance", tags=["attendance"])


def require_student(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role != UserRole.STUDENT:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only students have attendance")
    return current_user


# --- Students ---------------------------------------------------------------------

@router.get("/me", response_model=MyAttendance)
def my_attendance(db: Session = Depends(get_db), current_user: User = Depends(require_student)):
    return attendance_service.my_attendance(db, current_user)


# --- Staff ------------------------------------------------------------------------

@router.post("/preview", response_model=WooclapPreview)
async def preview_file(file: UploadFile = File(...), db: Session = Depends(get_db),
                       current_user: User = Depends(require_staff_role)):
    """Read a Wooclap file without saving it, to pre-fill the upload form."""
    return attendance_service.preview(db, await file.read(), file.filename)


@router.get("/sessions", response_model=List[TutorialSessionSummary])
def list_sessions(class_group: Optional[str] = None, db: Session = Depends(get_db),
                  current_user: User = Depends(require_staff_role)):
    return attendance_service.list_sessions(db, class_group)


@router.post("/sessions", response_model=TutorialSessionDetail, status_code=status.HTTP_201_CREATED)
async def create_session(
    file: UploadFile = File(...),
    class_group: str = Form(...),
    week: int = Form(...),
    title: Optional[str] = Form(None),
    session_date: Optional[date] = Form(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_staff_role),
):
    """Save an uploaded Wooclap file as a draft session for one group and week."""
    return attendance_service.create_session(
        db, await file.read(), file.filename, class_group, week, title, session_date, current_user)


@router.get("/sessions/{session_id}", response_model=TutorialSessionDetail)
def get_session(session_id: int, db: Session = Depends(get_db), current_user: User = Depends(require_staff_role)):
    return attendance_service.session_detail(db, session_id)


@router.put("/sessions/{session_id}/students/{user_id}", response_model=TutorialSessionDetail)
def set_present(session_id: int, user_id: int, data: AttendanceSetIn, db: Session = Depends(get_db),
                current_user: User = Depends(require_staff_role)):
    return attendance_service.set_present(db, session_id, user_id, data.present, current_user)


@router.post("/sessions/{session_id}/publish", response_model=TutorialSessionDetail)
def publish_session(session_id: int, db: Session = Depends(get_db), current_user: User = Depends(require_staff_role)):
    return attendance_service.publish(db, session_id)


@router.delete("/sessions/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_session(session_id: int, db: Session = Depends(get_db), current_user: User = Depends(require_staff_role)):
    attendance_service.delete_session(db, session_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/table", response_model=AttendanceTable)
def group_table(class_group: str, db: Session = Depends(get_db), current_user: User = Depends(require_staff_role)):
    return attendance_service.group_table(db, class_group)


@router.get("/tables", response_model=List[AttendanceTable])
def all_group_tables(db: Session = Depends(get_db), current_user: User = Depends(require_staff_role)):
    return attendance_service.all_group_tables(db)
