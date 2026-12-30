export type FttTaskStatus = 'open' | 'in_progress' | 'completed' | 'closed';
export type FttTaskPriority = 'low' | 'medium' | 'high';

export interface FttTask {
  id: number;
  title: string;
  description: string | null;
  due_date: string | null;
  assignee_staff_id: number;
  student_ids: number[];
  student_names: string[];
  class_ids: number[];
  status: FttTaskStatus;
  priority: FttTaskPriority;
  created_by_staff_id: number;
  created_at: string;
  updated_at: string;
  last_follow_up_at: string | null;
  is_deleted: number;
}

export interface FttTaskComment {
  id: number;
  author_id: number;
  author_email: string | null;
  content: string;
  created_at_timestamp: string;
}

export interface FttTaskFile {
  id: number;
  url: string;
  file_name: string;
  file_comment: string;
}

export interface FttTaskPayload {
  title: string;
  description: string | null;
  due_date: string | null;
  priority: FttTaskPriority;
  assignee_staff_id: number;
  class_ids: number[];
  student_ids: number[];
}
