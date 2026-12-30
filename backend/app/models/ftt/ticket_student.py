from sqlalchemy import Column, ForeignKey, Integer, UniqueConstraint
from sqlalchemy.orm import relationship

from app.database import Base


class TicketStudent(Base):
    __tablename__ = "ticket_students"
    __table_args__ = (UniqueConstraint("ticket_id", "student_id", name="uq_ticket_students_ticket_student"),)

    id = Column(Integer, primary_key=True)
    ticket_id = Column(Integer, ForeignKey("tickets.id", ondelete="CASCADE"), nullable=False, index=True)
    student_id = Column(Integer, ForeignKey("course_student_enrolments.id", ondelete="CASCADE"), nullable=False, index=True)
    
    # Relationships
    ticket = relationship("Ticket", back_populates="student_associations")
    enrolment = relationship("CourseStudentEnrolment")
