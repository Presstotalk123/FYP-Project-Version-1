import api from './api.service';
import { API_ENDPOINTS } from '@/config/api.config';
import {
  AttendanceTable,
  CreateTutorialSessionIn,
  MyAttendance,
  TutorialSessionDetail,
  TutorialSessionSummary,
  WooclapPreview,
} from '@/types/attendance.types';

const A = API_ENDPOINTS.ATTENDANCE;

export const attendanceService = {
  // --- Students ---
  async getMine(): Promise<MyAttendance> {
    return (await api.get<MyAttendance>(A.ME)).data;
  },

  // --- Staff ---
  /** Read a Wooclap file without saving it, to pre-fill the upload form. */
  async preview(file: File): Promise<WooclapPreview> {
    const body = new FormData();
    body.append('file', file);
    return (await api.post<WooclapPreview>(A.PREVIEW, body)).data;
  },

  async listSessions(): Promise<TutorialSessionSummary[]> {
    return (await api.get<TutorialSessionSummary[]>(A.SESSIONS)).data;
  },

  async createSession(data: CreateTutorialSessionIn): Promise<TutorialSessionDetail> {
    const body = new FormData();
    body.append('file', data.file);
    body.append('class_group', data.class_group);
    body.append('week', String(data.week));
    if (data.title) body.append('title', data.title);
    if (data.session_date) body.append('session_date', data.session_date);
    return (await api.post<TutorialSessionDetail>(A.SESSIONS, body)).data;
  },

  async getSession(id: number): Promise<TutorialSessionDetail> {
    return (await api.get<TutorialSessionDetail>(A.SESSION(id))).data;
  },

  async setPresent(id: number, userId: number, present: boolean): Promise<TutorialSessionDetail> {
    return (await api.put<TutorialSessionDetail>(A.STUDENT(id, userId), { present })).data;
  },

  async publish(id: number): Promise<TutorialSessionDetail> {
    return (await api.post<TutorialSessionDetail>(A.PUBLISH(id))).data;
  },

  async remove(id: number): Promise<void> {
    await api.delete(A.SESSION(id));
  },

  async getTable(classGroup: string): Promise<AttendanceTable> {
    return (await api.get<AttendanceTable>(A.TABLE, { params: { class_group: classGroup } })).data;
  },
  /** Every group's table in one request, for "All groups". */
  async getAllTables(): Promise<AttendanceTable[]> {
    return (await api.get<AttendanceTable[]>(A.TABLES)).data;
  },
};
