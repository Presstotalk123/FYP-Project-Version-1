export type TutorialSessionStatus = 'draft' | 'published';

/**
 * matched: a student of the session's group who is in the file.
 * missing: a student of the group who is not in the file.
 * other_group: an Akela student of another group (flagged, never counted).
 * unknown: the email is not an Akela student.
 */
export type AttendanceRowKind = 'matched' | 'missing' | 'other_group' | 'unknown';

export interface WooclapPreview {
  participant_count: number;
  matched_count: number;
  question_count: number;
  suggested_class_group: string | null;
  rows_without_email: number;
  duplicate_emails: number;
}

export interface TutorialSessionSummary {
  id: number;
  class_group: string;
  week: number;
  title: string | null;
  session_date: string | null;
  status: TutorialSessionStatus;
  source_filename: string | null;
  created_at: string | null;
  published_at: string | null;
  in_file_count: number;
  present_count: number;
  roster_count: number;
}

export interface AttendanceRow {
  kind: AttendanceRowKind;
  email: string;
  user_id: number | null;
  name: string | null;
  wooclap_name: string | null;
  student_class_group: string | null;
  in_file: boolean;
  present: boolean;
  overridden: boolean;
  score: number | null;
  max_score: number | null;
  answered: number;
  question_count: number;
}

export interface TutorialSessionDetail extends TutorialSessionSummary {
  rows: AttendanceRow[];
}

export interface CreateTutorialSessionIn {
  file: File;
  class_group: string;
  week: number;
  title?: string;
  session_date?: string;
}

export interface AttendanceTableSession {
  id: number;
  week: number;
  title: string | null;
  session_date: string | null;
}

export interface AttendanceTableRow {
  user_id: number;
  name: string | null;
  email: string;
  present: boolean[];
  attended: number;
  total: number;
  percent: number;
}

export interface AttendanceTable {
  class_group: string;
  sessions: AttendanceTableSession[];
  rows: AttendanceTableRow[];
}

export interface MyAttendanceSession extends AttendanceTableSession {
  present: boolean;
}

export interface MyAttendance {
  class_group: string | null;
  sessions: MyAttendanceSession[];
  attended: number;
  total: number;
  percent: number;
}
