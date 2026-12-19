export interface CourseInfo {
  // The syllabus as Markdown. Rendered on the student page; edited by staff.
  content: string;
}

export interface CourseInfoUpdate {
  content: string;
}

export interface CourseRecord {
  id: number;
  course_code: string;
  course_name: string;
  created_at: string;
  updated_at: string;
  is_deleted: number;
}

export interface CourseCreate {
  course_code: string;
  course_name: string;
}

export type CourseInstanceStatus = 'active' | 'completed' | 'cancelled';

export interface CourseInstanceRecord {
  id: number;
  course_id: number;
  academic_year: string;
  semester: string;
  status: CourseInstanceStatus;
  created_at: string;
  updated_at: string;
  is_deleted: number;
}

export interface CourseInstanceCreate {
  course_id: number;
  academic_year: string;
  semester: string;
  status?: CourseInstanceStatus;
}

export interface CourseInstanceOption extends CourseInstanceRecord {
  course_code: string;
  course_name: string;
}
