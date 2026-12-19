import api from '@/services/api.service';
import type { FttTicket, FttTicketClass, FttTicketComment, FttTicketCoordinator, FttTicketFile, FttTicketPayload, FttTicketStaff, FttTicketStatus, FttTicketStudent } from '@/types/ftt/tickets.types';

export const fttTicketsService = {
  async search(courseInstanceId: number, query?: string): Promise<FttTicket[]> {
    const response = await api.get<FttTicket[]>('/tickets', { params: { course_instance_id: courseInstanceId, q: query || undefined, limit: 100 } });
    return response.data;
  },
  async create(courseInstanceId: number, payload: FttTicketPayload): Promise<FttTicket> {
    return (await api.post<FttTicket>('/tickets', { ...payload, status: 'open' }, { params: { course_instance_id: courseInstanceId } })).data;
  },
  async update(courseInstanceId: number, ticketId: number, payload: Partial<FttTicketPayload>): Promise<FttTicket> {
    return (await api.patch<FttTicket>(`/tickets/${ticketId}`, payload, { params: { course_instance_id: courseInstanceId } })).data;
  },
  async updateStatus(courseInstanceId: number, ticketId: number, ticketStatus: FttTicketStatus): Promise<FttTicket> {
    return (await api.patch<FttTicket>(`/tickets/${ticketId}/status`, { status: ticketStatus }, { params: { course_instance_id: courseInstanceId } })).data;
  },
  async coordinators(courseInstanceId: number) {
    return (await api.get<FttTicketCoordinator[]>('/tickets/coordinators', { params: { course_instance_id: courseInstanceId } })).data;
  },
  async staff(courseInstanceId: number) {
    return (await api.get<FttTicketStaff[]>('/tickets/staff', { params: { course_instance_id: courseInstanceId } })).data;
  },
  async classes(courseInstanceId: number) {
    return (await api.get<FttTicketClass[]>('/tickets/classes', { params: { course_instance_id: courseInstanceId } })).data;
  },
  async students(courseInstanceId: number) {
    return (await api.get<FttTicketStudent[]>('/tickets/students', { params: { course_instance_id: courseInstanceId } })).data;
  },
  async comments(courseInstanceId: number, ticketId: number) {
    return (await api.get<FttTicketComment[]>(`/tickets/${ticketId}/comments`, { params: { course_instance_id: courseInstanceId } })).data;
  },
  async addComment(courseInstanceId: number, ticketId: number, content: string) {
    return (await api.post<FttTicketComment>(`/tickets/${ticketId}/comments`, { content }, { params: { course_instance_id: courseInstanceId } })).data;
  },
  async files(courseInstanceId: number, ticketId: number) {
    return (await api.get<FttTicketFile[]>(`/tickets/${ticketId}/files`, { params: { course_instance_id: courseInstanceId } })).data;
  },
  async uploadFile(courseInstanceId: number, ticketId: number, file: File, fileComment: string) {
    const form = new FormData(); form.append('file', file); form.append('file_comment', fileComment);
    return (await api.post<FttTicketFile>(`/tickets/${ticketId}/files`, form, { params: { course_instance_id: courseInstanceId }, headers: { 'Content-Type': 'multipart/form-data' } })).data;
  },
  async downloadFile(courseInstanceId: number, ticketId: number, fileId: number): Promise<Blob> {
    return (await api.get<Blob>(`/tickets/${ticketId}/files/${fileId}/download`, { params: { course_instance_id: courseInstanceId }, responseType: 'blob' })).data;
  },
};

export const fttTicketStatusLabel: Record<import('@/types/ftt/tickets.types').FttTicketStatus, string> = {
  open: 'Open', in_progress: 'In Progress', completed: 'Completed', closed: 'Closed',
};
