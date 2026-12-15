export enum UserRole {
  STUDENT = 'student',
  STAFF = 'staff',
  ADMIN = 'admin',
}

export interface User {
  id: number;
  email: string;
  role: UserRole;
  created_at: string;
  is_active: boolean;
  course_assignments: StaffCourseAssignment[];
}

export enum CourseInstanceRole {
  COURSE_COORDINATOR = 'course_coordinator',
  TUTOR = 'tutor',
  TA = 'ta',
  LAB_TECH = 'lab_tech',
}

export interface StaffCourseAssignment {
  id: number;
  course_id: number;
  course_instance_id: number;
  course_code: string;
  course_name: string;
  academic_year: string;
  semester: string;
  course_role: CourseInstanceRole;
}
