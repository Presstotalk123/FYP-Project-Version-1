export type FttClassType = 'tut' | 'lab';

export interface FttClass {
  id: number;
  course_instance_id: number;
  class_type: FttClassType;
  class_group: string;
  created_at: string;
  updated_at: string;
  is_deleted: number;
}

export interface FttClassPayload {
  course_instance_id: number;
  class_type: FttClassType;
  class_group: string;
}

export interface FttRosterStudent {
  enrolment_id: number;
  student_id: number;
  name: string | null;
  email: string;
  class_id: number;
  class_type: FttClassType;
  class_group: string;
}

export interface FttRosterCandidate {
  /** FTTStudent profile ID (not the linked Akela user ID). */
  student_id: number;
  name: string | null;
  email: string;
  enrolled: boolean;
}

export interface FttRosterUploadResult {
  assigned: number;
  class_groups: string[];
  not_found: Array<{ email: string; name: string; reason: string }>;
  duplicate_emails: string[];
}
