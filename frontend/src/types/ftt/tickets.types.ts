export type FttTicketStatus = 'open' | 'in_progress' | 'completed' | 'closed';
export type FttTicketPriority = 'low' | 'medium' | 'high';
export type FttTicketCategory = 'assignment' | 'exam' | 'project' | 'quiz' | 'lab' | 'others';

export interface FttTicket {
  id: number; title: string; description: string | null; due_date: string | null; category: FttTicketCategory;
  assignee_staff_id: number; student_ids: number[]; class_ids: number[];
  status: FttTicketStatus; priority: FttTicketPriority; created_by_staff_id: number;
  created_at: string; updated_at: string; last_follow_up_at: string | null; is_deleted: number;
}
export interface FttTicketPayload {
  title: string; description: string | null; due_date: string | null; category: FttTicketCategory;
  assignee_staff_id: number; student_ids: number[]; class_ids: number[];
  priority: FttTicketPriority;
}
export interface FttTicketComment {
  id: number; author_id: number; author_email: string | null; content: string; created_at_timestamp: string;
}
export interface FttTicketFile { id: number; url: string; file_name: string; file_comment: string }
export interface FttTicketCoordinator { id: number; user_id: number; name: string | null; email: string }
export interface FttTicketStaff extends FttTicketCoordinator { course_role: 'tutor' | 'ta' }
export interface FttTicketClass {
  id: number; course_instance_id: number; class_type: 'tut' | 'lab'; class_group: string; is_deleted: number;
}
export interface FttTicketStudent { enrolment_id: number; name: string | null; email: string; class_id: number }
