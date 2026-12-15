import api from '@/services/api.service';
import type { FttTask, FttTaskComment, FttTaskFile, FttTaskPayload, FttTaskStatus } from '@/types/ftt/tasks.types';

export const fttTasksService = {
  async search(courseInstanceId: number, query?: string): Promise<FttTask[]> {
    const response = await api.get<FttTask[]>('/tasks', {
      params: { course_instance_id: courseInstanceId, q: query || undefined, limit: 100 },
    });
    return response.data;
  },
  async create(courseInstanceId: number, payload: FttTaskPayload): Promise<FttTask> {
    const response = await api.post<FttTask>('/tasks', payload, { params: { course_instance_id: courseInstanceId } });
    return response.data;
  },
  async update(courseInstanceId: number, taskId: number, payload: FttTaskPayload): Promise<FttTask> {
    const response = await api.patch<FttTask>(`/tasks/${taskId}`, payload, { params: { course_instance_id: courseInstanceId } });
    return response.data;
  },
  async close(courseInstanceId: number, taskId: number): Promise<FttTask> {
    const response = await api.post<FttTask>(`/tasks/${taskId}/close`, null, { params: { course_instance_id: courseInstanceId } });
    return response.data;
  },
  async updateStatus(courseInstanceId: number, taskId: number, taskStatus: FttTaskStatus): Promise<FttTask> {
    const response = await api.patch<FttTask>(`/tasks/${taskId}/status`, { status: taskStatus }, { params: { course_instance_id: courseInstanceId } });
    return response.data;
  },
  async comments(courseInstanceId: number, taskId: number): Promise<FttTaskComment[]> {
    const response = await api.get<FttTaskComment[]>(`/tasks/${taskId}/comments`, { params: { course_instance_id: courseInstanceId } });
    return response.data;
  },
  async addComment(courseInstanceId: number, taskId: number, content: string): Promise<FttTaskComment> {
    const response = await api.post<FttTaskComment>(`/tasks/${taskId}/comments`, { content }, { params: { course_instance_id: courseInstanceId } });
    return response.data;
  },
  async files(courseInstanceId: number, taskId: number): Promise<FttTaskFile[]> {
    const response = await api.get<FttTaskFile[]>(`/tasks/${taskId}/files`, { params: { course_instance_id: courseInstanceId } });
    return response.data;
  },
  async addFile(courseInstanceId: number, taskId: number, file: Omit<FttTaskFile, 'id'>): Promise<FttTaskFile> {
    const response = await api.post<FttTaskFile>(`/tasks/${taskId}/files`, file, { params: { course_instance_id: courseInstanceId } });
    return response.data;
  },
  async uploadFile(courseInstanceId: number, taskId: number, file: File, fileComment: string): Promise<FttTaskFile> {
    const form = new FormData();
    form.append('file', file);
    form.append('file_comment', fileComment);
    const response = await api.post<FttTaskFile>(`/tasks/${taskId}/files`, form, {
      params: { course_instance_id: courseInstanceId },
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  },
  async downloadFile(courseInstanceId: number, taskId: number, fileId: number): Promise<Blob> {
    const response = await api.get<Blob>(`/tasks/${taskId}/files/${fileId}/download`, {
      params: { course_instance_id: courseInstanceId },
      responseType: 'blob',
    });
    return response.data;
  },
};

export const fttTaskStatusLabel: Record<FttTaskStatus, string> = {
  open: 'Open',
  in_progress: 'In Progress',
  completed: 'Completed',
  closed: 'Closed',
};
