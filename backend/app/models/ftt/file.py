from sqlalchemy import Column, Integer, String, DateTime, ForeignKey
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.database import Base

class File(Base):
    """ A file is an attachment of any file type that may be needed to support the task or ticket created."""
    __tablename__ = "files"

    id = Column(Integer, primary_key=True, index=True)
    url = Column(String, nullable=False)
    file_name = Column(String, nullable=False)
    file_comment = Column(String, nullable=False)
    task_id = Column(Integer, ForeignKey("tasks.id"), nullable=True)
    ticket_id = Column(Integer, ForeignKey("tickets.id"), nullable=True)

    # Relationships
    task = relationship("Task", back_populates="files")
    ticket = relationship("Ticket", back_populates="files")