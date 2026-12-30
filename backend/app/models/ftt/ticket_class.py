from sqlalchemy import Column, ForeignKey, Integer, UniqueConstraint
from sqlalchemy.orm import relationship

from app.database import Base


class TicketClass(Base):
    __tablename__ = "ticket_classes"
    __table_args__ = (UniqueConstraint("ticket_id", "class_id", name="uq_ticket_classes_ticket_class"),)

    id = Column(Integer, primary_key=True)
    ticket_id = Column(Integer, ForeignKey("tickets.id", ondelete="CASCADE"), nullable=False, index=True)
    class_id = Column(Integer, ForeignKey("classes.id", ondelete="CASCADE"), nullable=False, index=True)
    ticket = relationship("Ticket", back_populates="class_associations")
    class_ = relationship("Class")
