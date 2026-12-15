"""Tutor and TA timesheet entry endpoints."""
from datetime import date
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import require_course_roles
from app.models.course_staff_assignment import CourseInstanceRole, CourseStaffAssignment, StaffAssignmentStatus
from app.models.ftt.timesheet import Timesheet, TimesheetStatus
from app.models.ftt.timesheet_entry import TimesheetEntry
from app.models.ftt.timesheet_log import TimesheetAction, TimesheetLog
from app.models.user import User

router = APIRouter(prefix="/timesheets", tags=["ftt-timesheets"])
ROLES = (CourseInstanceRole.TUTOR, CourseInstanceRole.TA, CourseInstanceRole.LAB_TECH)


def _assignment(db: Session, user: User, instance_id: int, assignment_id: int) -> CourseStaffAssignment:
    assignment = db.query(CourseStaffAssignment).filter(
        CourseStaffAssignment.id == assignment_id,
        CourseStaffAssignment.user_id == user.id,
        CourseStaffAssignment.course_instance_id == instance_id,
        CourseStaffAssignment.course_role.in_(ROLES),
        CourseStaffAssignment.status == StaffAssignmentStatus.ACTIVE,
        CourseStaffAssignment.is_deleted == 0,
    ).first()
    if assignment is None:
        raise HTTPException(status_code=403, detail="An active tutor or TA assignment is required.")
    return assignment


def _response(sheet: Timesheet) -> dict:
    return {
        "id": sheet.id, "created_by_staff_id": sheet.created_by_staff_id,
        "approver_staff_id": sheet.approver_staff_id, "status": sheet.status.value,
        "total_hours": float(sheet.total_hours), "rejection_reason": sheet.rejection_reason,
        "entries": [{"id": e.id, "date": e.date.isoformat(), "hours": float(e.hours),
                     "class_details": e.class_details, "week_number": e.week_number,
                     "description": e.description} for e in sheet.timesheet_entries],
        "logs": [{"id": log.id, "action": log.action.value, "details": log.details,
                  "action_timestamp": log.action_timestamp.isoformat()} for log in sheet.timesheet_logs],
    }


@router.get("/coordinator")
def coordinator_timesheets(course_instance_id: int = Query(..., gt=0), db: Session = Depends(get_db),
                          user: User = Depends(require_course_roles(CourseInstanceRole.COURSE_COORDINATOR))) -> list[dict]:
    coordinator = db.query(CourseStaffAssignment).filter(
        CourseStaffAssignment.user_id == user.id,
        CourseStaffAssignment.course_instance_id == course_instance_id,
        CourseStaffAssignment.course_role == CourseInstanceRole.COURSE_COORDINATOR,
        CourseStaffAssignment.is_deleted == 0,
    ).first()
    if coordinator is None:
        raise HTTPException(status_code=403, detail="An active course coordinator assignment is required.")
    rows = db.query(Timesheet, CourseStaffAssignment, User).join(
        CourseStaffAssignment, CourseStaffAssignment.id == Timesheet.created_by_staff_id,
    ).join(User, User.id == CourseStaffAssignment.user_id).filter(
        Timesheet.approver_staff_id == coordinator.id,
        Timesheet.status != TimesheetStatus.DRAFT,
    ).order_by(Timesheet.created_at.desc()).all()
    results = []
    for sheet, staff, author in rows:
        result = _response(sheet)
        result.update({"staff_name": author.name or author.email, "staff_email": author.email,
                       "staff_role": staff.course_role.value})
        results.append(result)
    return results


def _coordinator_sheet(db: Session, user: User, instance_id: int, sheet_id: int) -> tuple[Timesheet, CourseStaffAssignment]:
    coordinator = db.query(CourseStaffAssignment).filter(
        CourseStaffAssignment.user_id == user.id,
        CourseStaffAssignment.course_instance_id == instance_id,
        CourseStaffAssignment.course_role == CourseInstanceRole.COURSE_COORDINATOR,
        CourseStaffAssignment.is_deleted == 0,
    ).first()
    if coordinator is None:
        raise HTTPException(status_code=403, detail="An active course coordinator assignment is required.")
    sheet = db.query(Timesheet).filter(Timesheet.id == sheet_id, Timesheet.approver_staff_id == coordinator.id).first()
    if sheet is None:
        raise HTTPException(status_code=404, detail="Timesheet assigned to you was not found.")
    return sheet, coordinator


@router.post("/{sheet_id}/decision")
def coordinator_decision(sheet_id: int, payload: dict, course_instance_id: int = Query(..., gt=0),
                         db: Session = Depends(get_db), user: User = Depends(require_course_roles(CourseInstanceRole.COURSE_COORDINATOR))) -> dict:
    sheet, coordinator = _coordinator_sheet(db, user, course_instance_id, sheet_id)
    action = payload.get("action")
    reason = str(payload.get("reason") or "").strip()
    transitions = {
        "approve": (TimesheetStatus.SUBMITTED, TimesheetStatus.APPROVED, TimesheetAction.APPROVED),
        "reject": (TimesheetStatus.SUBMITTED, TimesheetStatus.REJECTED, TimesheetAction.REJECTED),
        "revoke": (TimesheetStatus.APPROVED, TimesheetStatus.SUBMITTED, TimesheetAction.REVOKE_APROVAL),
        "undo_rejection": (TimesheetStatus.REJECTED, TimesheetStatus.SUBMITTED, TimesheetAction.UNDO_REJECTION),
    }
    if action not in transitions:
        raise HTTPException(status_code=422, detail="Unknown timesheet decision.")
    old_status, new_status, log_action = transitions[action]
    if sheet.status != old_status:
        raise HTTPException(status_code=409, detail=f"Cannot {action} a timesheet in {sheet.status.value} status.")
    if action == "reject" and not reason:
        raise HTTPException(status_code=422, detail="A rejection reason is required.")
    sheet.status = new_status
    if action == "reject":
        sheet.rejection_reason = reason
    elif action in ("undo_rejection", "approve"):
        sheet.rejection_reason = None
    db.add(TimesheetLog(timesheet_id=sheet.id, actor_staff_id=coordinator.id,
                        action=log_action, details=reason or None))
    db.commit()
    db.refresh(sheet)
    return _response(sheet)


def _owned(db: Session, user: User, instance_id: int, assignment_id: int, sheet_id: int) -> Timesheet:
    assignment = _assignment(db, user, instance_id, assignment_id)
    sheet = db.query(Timesheet).filter(Timesheet.id == sheet_id,
        Timesheet.created_by_staff_id == assignment.id).first()
    if sheet is None:
        raise HTTPException(status_code=404, detail="Timesheet not found.")
    return sheet


@router.get("")
def list_timesheets(course_instance_id: int = Query(..., gt=0), db: Session = Depends(get_db),
                    staff_assignment_id: int = Query(..., gt=0),
                    user: User = Depends(require_course_roles(*ROLES))) -> list[dict]:
    assignment = _assignment(db, user, course_instance_id, staff_assignment_id)
    sheets = db.query(Timesheet).filter(Timesheet.created_by_staff_id == assignment.id).order_by(Timesheet.created_at.desc()).all()
    return [_response(sheet) for sheet in sheets]


@router.get("/approvers")
def list_approvers(course_instance_id: int = Query(..., gt=0), db: Session = Depends(get_db),
                   staff_assignment_id: int = Query(..., gt=0),
                   user: User = Depends(require_course_roles(*ROLES))) -> list[dict]:
    _assignment(db, user, course_instance_id, staff_assignment_id)
    rows = db.query(CourseStaffAssignment, User).join(User, User.id == CourseStaffAssignment.user_id).filter(
        CourseStaffAssignment.course_instance_id == course_instance_id,
        CourseStaffAssignment.course_role == CourseInstanceRole.COURSE_COORDINATOR,
        CourseStaffAssignment.is_deleted == 0,
    ).all()
    return [{"id": a.id, "name": u.name, "email": u.email} for a, u in rows]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_timesheet(course_instance_id: int = Query(..., gt=0), approver_staff_id: int = Query(..., gt=0),
                     staff_assignment_id: int = Query(..., gt=0),
                     db: Session = Depends(get_db), user: User = Depends(require_course_roles(*ROLES))) -> dict:
    assignment = _assignment(db, user, course_instance_id, staff_assignment_id)
    approver = db.query(CourseStaffAssignment).filter(CourseStaffAssignment.id == approver_staff_id,
        CourseStaffAssignment.course_instance_id == course_instance_id,
        CourseStaffAssignment.course_role == CourseInstanceRole.COURSE_COORDINATOR,
        CourseStaffAssignment.is_deleted == 0).first()
    if approver is None:
        raise HTTPException(status_code=422, detail="Select a coordinator assigned to this course.")
    sheet = Timesheet(created_by_staff_id=assignment.id, approver_staff_id=approver.id,
                      status=TimesheetStatus.DRAFT, total_hours=Decimal("0"))
    db.add(sheet)
    db.commit()
    db.refresh(sheet)
    return _response(sheet)


@router.post("/{sheet_id}/entries", status_code=status.HTTP_201_CREATED)
def add_entry(sheet_id: int, payload: dict, course_instance_id: int = Query(..., gt=0),
              staff_assignment_id: int = Query(..., gt=0),
              db: Session = Depends(get_db), user: User = Depends(require_course_roles(*ROLES))) -> dict:
    sheet = _owned(db, user, course_instance_id, staff_assignment_id, sheet_id)
    if sheet.status not in (TimesheetStatus.DRAFT, TimesheetStatus.REJECTED):
        raise HTTPException(status_code=409, detail="Only draft or rejected timesheets can be edited.")
    try:
        hours = Decimal(str(payload["hours"]))
        work_date = date.fromisoformat(payload["date"])
        week = int(payload["week_number"])
        details = str(payload["class_details"]).strip()
        if hours <= 0 or week < 1 or not details or len(details) > 20:
            raise ValueError()
    except (KeyError, ValueError, TypeError):
        raise HTTPException(status_code=422, detail="Provide a valid date, positive hours, class group, and academic week.")
    entry = TimesheetEntry(timesheet_id=sheet.id, date=work_date, hours=hours,
        class_details=details, week_number=week, description=payload.get("description"))
    db.add(entry)
    db.flush()
    sheet.total_hours = sum((Decimal(str(e.hours)) for e in sheet.timesheet_entries), Decimal("0"))
    db.commit()
    db.refresh(sheet)
    return _response(sheet)


@router.delete("/{sheet_id}/entries/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_entry(sheet_id: int, entry_id: int, course_instance_id: int = Query(..., gt=0),
                 staff_assignment_id: int = Query(..., gt=0),
                 db: Session = Depends(get_db), user: User = Depends(require_course_roles(*ROLES))) -> None:
    sheet = _owned(db, user, course_instance_id, staff_assignment_id, sheet_id)
    if sheet.status not in (TimesheetStatus.DRAFT, TimesheetStatus.REJECTED):
        raise HTTPException(status_code=409, detail="Only draft or rejected timesheets can be edited.")
    entry = db.query(TimesheetEntry).filter(TimesheetEntry.id == entry_id, TimesheetEntry.timesheet_id == sheet.id).first()
    if entry is None:
        raise HTTPException(status_code=404, detail="Timesheet entry not found.")
    db.delete(entry)
    db.flush()
    sheet.total_hours = sum((Decimal(str(e.hours)) for e in sheet.timesheet_entries if e.id != entry_id), Decimal("0"))
    db.commit()


@router.patch("/{sheet_id}/entries/{entry_id}")
def update_entry(sheet_id: int, entry_id: int, payload: dict, course_instance_id: int = Query(..., gt=0),
                 staff_assignment_id: int = Query(..., gt=0),
                 db: Session = Depends(get_db), user: User = Depends(require_course_roles(*ROLES))) -> dict:
    sheet = _owned(db, user, course_instance_id, staff_assignment_id, sheet_id)
    if sheet.status not in (TimesheetStatus.DRAFT, TimesheetStatus.REJECTED):
        raise HTTPException(status_code=409, detail="Only draft or rejected timesheets can be edited.")
    entry = db.query(TimesheetEntry).filter(TimesheetEntry.id == entry_id, TimesheetEntry.timesheet_id == sheet.id).first()
    if entry is None:
        raise HTTPException(status_code=404, detail="Timesheet entry not found.")
    try:
        hours = Decimal(str(payload["hours"]))
        work_date = date.fromisoformat(payload["date"])
        week = int(payload["week_number"])
        details = str(payload["class_details"]).strip()
        if hours <= 0 or week < 1 or not details or len(details) > 20:
            raise ValueError()
    except (KeyError, ValueError, TypeError):
        raise HTTPException(status_code=422, detail="Provide a valid date, positive hours, class group, and academic week.")
    entry.date, entry.hours, entry.week_number = work_date, hours, week
    entry.class_details, entry.description = details, payload.get("description")
    db.flush()
    sheet.total_hours = sum((Decimal(str(e.hours)) for e in sheet.timesheet_entries), Decimal("0"))
    db.commit()
    db.refresh(sheet)
    return _response(sheet)


@router.post("/{sheet_id}/submit")
def submit_timesheet(sheet_id: int, course_instance_id: int = Query(..., gt=0),
                     staff_assignment_id: int = Query(..., gt=0),
                     db: Session = Depends(get_db), user: User = Depends(require_course_roles(*ROLES))) -> dict:
    sheet = _owned(db, user, course_instance_id, staff_assignment_id, sheet_id)
    if sheet.status not in (TimesheetStatus.DRAFT, TimesheetStatus.REJECTED):
        raise HTTPException(status_code=409, detail="This timesheet cannot be submitted in its current status.")
    if not sheet.timesheet_entries:
        raise HTTPException(status_code=422, detail="Add at least one hours entry before submitting.")
    was_rejected = sheet.status == TimesheetStatus.REJECTED
    sheet.status = TimesheetStatus.SUBMITTED
    sheet.rejection_reason = None
    db.add(TimesheetLog(timesheet_id=sheet.id, actor_staff_id=sheet.created_by_staff_id,
        action=TimesheetAction.SUBMITTED, details="Resubmitted after rejection." if was_rejected else None))
    db.commit()
    db.refresh(sheet)
    return _response(sheet)


@router.patch("/{sheet_id}/approver")
def update_approver(sheet_id: int, approver_staff_id: int = Query(..., gt=0),
                    course_instance_id: int = Query(..., gt=0), db: Session = Depends(get_db),
                    staff_assignment_id: int = Query(..., gt=0),
                    user: User = Depends(require_course_roles(*ROLES))) -> dict:
    sheet = _owned(db, user, course_instance_id, staff_assignment_id, sheet_id)
    if sheet.status not in (TimesheetStatus.DRAFT, TimesheetStatus.REJECTED):
        raise HTTPException(status_code=409, detail="The approver can only be changed on draft or rejected timesheets.")
    approver = db.query(CourseStaffAssignment).filter(
        CourseStaffAssignment.id == approver_staff_id,
        CourseStaffAssignment.course_instance_id == course_instance_id,
        CourseStaffAssignment.course_role == CourseInstanceRole.COURSE_COORDINATOR,
        CourseStaffAssignment.is_deleted == 0,
    ).first()
    if approver is None:
        raise HTTPException(status_code=422, detail="Select a coordinator assigned to this course.")
    sheet.approver_staff_id = approver.id
    db.commit()
    db.refresh(sheet)
    return _response(sheet)
