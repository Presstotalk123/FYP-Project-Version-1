from sqlalchemy import Column, Integer, Numeric, String, DateTime, Date, ForeignKey
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.database import Base

class TimesheetEntry(Base):
    """ A timesheet entry stores the individual work records of a TUTOR or TA."""
    __tablename__ = "timesheet_entries"

    id = Column(Integer, primary_key=True, index=True)
    timesheet_id = Column(Integer, ForeignKey("timesheets.id"), nullable=False)
    date = Column(Date, nullable=False)
    hours = Column(Numeric(10, 2), nullable=False)
    class_details = Column(String(20), nullable=False)
    week_number = Column(Integer, nullable=False)
    description = Column(String, nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    # Relationships
    timesheet = relationship("Timesheet", back_populates="timesheet_entries")