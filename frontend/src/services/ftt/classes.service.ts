import api from '@/services/api.service';
import type { FttClass, FttClassType, FttRosterCandidate, FttRosterStudent, FttRosterUploadResult } from '@/types/ftt/classes.types';

export const fttClassesService = {
  async getClasses(courseInstanceId: number): Promise<FttClass[]> {
    const response = await api.get<FttClass[]>('/classes', { params: { course_instance_id: courseInstanceId } });
    return response.data;
  },

  async getRoster(courseInstanceId: number, classType: FttClassType): Promise<FttRosterStudent[]> {
    const response = await api.get<FttRosterStudent[]>('/classes/roster', {
      params: { course_instance_id: courseInstanceId, class_type: classType },
    });
    return response.data;
  },

  async searchStudents(courseInstanceId: number, classType: FttClassType, search: string): Promise<FttRosterCandidate[]> {
    const response = await api.get<FttRosterCandidate[]>('/classes/roster/students', {
      params: { course_instance_id: courseInstanceId, class_type: classType, search },
    });
    return response.data;
  },

  async addStudent(courseInstanceId: number, classId: number, studentId: number): Promise<void> {
    await api.post(`/classes/${classId}/students/${studentId}`, null, { params: { course_instance_id: courseInstanceId } });
  },

  async moveStudent(courseInstanceId: number, enrolmentId: number, targetClassId: number): Promise<void> {
    await api.patch(`/classes/roster/${enrolmentId}`, null, {
      params: { course_instance_id: courseInstanceId, target_class_id: targetClassId },
    });
  },

  async removeStudent(courseInstanceId: number, enrolmentId: number): Promise<void> {
    await api.delete(`/classes/roster/${enrolmentId}`, { params: { course_instance_id: courseInstanceId } });
  },

  async uploadRoster(courseInstanceId: number, classType: FttClassType, file: File): Promise<FttRosterUploadResult> {
    const form = new FormData();
    form.append('file', file);
    const response = await api.post<FttRosterUploadResult>('/classes/roster/upload', form, {
      params: { course_instance_id: courseInstanceId, class_type: classType },
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  },

  async deleteClass(courseInstanceId: number, classId: number): Promise<void> {
    await api.delete(`/classes/${classId}`, { params: { course_instance_id: courseInstanceId } });
  },
};
