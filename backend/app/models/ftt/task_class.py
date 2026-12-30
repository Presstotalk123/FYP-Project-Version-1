from sqlalchemy import Column, ForeignKey, Integer, UniqueConstraint
from sqlalchemy.orm import relationship

from app.database import Base


class TaskClass(Base):
    __tablename__ = "task_classes"
    __table_args__ = (UniqueConstraint("task_id", "class_id", name="uq_task_classes_task_class"),)

    id = Column(Integer, primary_key=True)
    task_id = Column(Integer, ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False, index=True)
    class_id = Column(Integer, ForeignKey("classes.id", ondelete="CASCADE"), nullable=False, index=True)
    
    # Relationships
    task = relationship("Task", back_populates="class_associations")
    class_ = relationship("Class")
