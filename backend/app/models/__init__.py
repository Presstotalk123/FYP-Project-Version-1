from app.models.user import User, UserRole
from app.models.question import Question, Difficulty
from app.models.er_diagram_question import ERDiagramQuestion
from app.models.attempt import Attempt
from app.models.progress import UserProgress
from app.models.lab import Lab
from app.models.lab_session import LabSession
from app.models.lab_attempt import LabAttempt
from app.models.lab_task import LabTask
from app.models.lab_task_submission import LabTaskSubmission
from app.models.assessment import Assessment
from app.models.assessment_item import AssessmentItem
from app.models.assessment_class_window import AssessmentClassWindow
from app.models.assessment_analytics import AssessmentAnalytics
from app.models.erd_tutor_conversation import ErdTutorConversation
from app.models.erd_tutor_message import ErdTutorMessage
from app.models.erd_prompt_version import ErdPromptVersion
from app.models.er_submission import ErSubmission  # noqa: F401
from app.models.tutor_chat_conversation import TutorChatConversation
from app.models.tutor_chat_message import TutorChatMessage
from app.models.query_review import QueryReview
from app.models.login_activity import LoginActivity

# Akela multi-agent / learning-analytics models
from app.models.sql_concept import SqlConcept
from app.models.sql_concept_prerequisite import SqlConceptPrerequisite
from app.models.question_concept import QuestionConcept
from app.models.learning_event import LearningEvent
from app.models.concept_mastery import ConceptMastery
from app.models.solo_classification import SoloClassification
from app.models.sql_tutor_conversation import SqlTutorConversation
from app.models.sql_tutor_message import SqlTutorMessage
from app.models.user_preference import UserPreference
from app.models.assessment_student_flag import AssessmentStudentFlag

# Relational Algebra (FYP). Imported here so create_all makes the tables; kept out of
# __all__ below so the long line there never needs editing.
from app.models.ra_question import RAQuestion  # noqa: F401
from app.models.ra_attempt import RAAttempt  # noqa: F401
from app.models.ra_question_part import RAQuestionPart  # noqa: F401
from app.models.ra_bagheera_message import RABagheeraMessage  # noqa: F401
from app.models import competition  # noqa: F401 -- register the Rescue tables

from app.models.course import Course
from app.models.course_instance import CourseInstance, CourseInstanceStatus
from app.models.course_staff_assignment import CourseStaffAssignment, CourseInstanceRole, StaffAssignmentStatus
from app.models.ftt.course_student_enrolment import CourseStudentEnrolment, StudentEnrolmentStatus
from app.models.ftt.class_ import Class, ClassType
from app.models.ftt.task import Task
from app.models.ftt.ticket import Ticket
from app.models.ftt.task_student import TaskStudent
from app.models.ftt.ticket_student import TicketStudent
from app.models.ftt.task_class import TaskClass
from app.models.ftt.ticket_class import TicketClass
from app.models.ftt.comment import Comment
from app.models.ftt.file import File
from app.models.ftt.timesheet import Timesheet, TimesheetStatus
from app.models.ftt.timesheet_entry import TimesheetEntry
from app.models.ftt.timesheet_log import TimesheetLog
from app.models.ftt.students import FTTStudent

# Stars (points)
from app.models.point_event import PointEvent  # noqa: F401

# Quests
from app.models.quest import Quest, QuestTopic, QuestQuestion, QuestAttempt  # noqa: F401

# Tutorial attendance (Wooclap imports)
from app.models.tutorial_attendance import TutorialSession, TutorialAttendance  # noqa: F401

__all__ = [
    "User",
    "UserRole",
    "Question",
    "Difficulty",
    "ERDiagramQuestion",
    "Attempt",
    "UserProgress",
    "Lab",
    "LabSession",
    "LabAttempt",
    "LabTask",
    "LabTaskSubmission",
    "Assessment",
    "AssessmentItem",
    "AssessmentClassWindow",
    "ErdTutorConversation",
    "ErdTutorMessage",
    "ErdPromptVersion",
    "TutorChatConversation",
    "TutorChatMessage",
    "QueryReview",
    "LoginActivity",
    "SqlConcept",
    "SqlConceptPrerequisite",
    "QuestionConcept",
    "LearningEvent",
    "ConceptMastery",
    "SoloClassification",
    "SqlTutorConversation",
    "SqlTutorMessage",
    "UserPreference",
    "AssessmentStudentFlag",
]

from app.models.normalization import (
    NormalizationQuestion,
    NormalizationSubmission,
    NormalizationReview,
)  # noqa: F401
