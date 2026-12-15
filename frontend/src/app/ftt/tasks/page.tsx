'use client';

import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Badge, Button, Card, Divider, FileInput, Group, Loader, Modal, MultiSelect, Select,
  Stack, Text, Textarea, TextInput, Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconEdit, IconPaperclip, IconPlus, IconSearch } from '@tabler/icons-react';
import { DashboardLayout } from '@/components/common/DashboardLayout';
import { ProtectedRoute } from '@/components/common/ProtectedRoute';
import { useAuth } from '@/contexts/AuthContext';
import { CourseInstanceRole, UserRole } from '@/types/user.types';
import { fttClassesService } from '@/services/ftt/classes.service';
import { fttTasksService, fttTaskStatusLabel } from '@/services/ftt/tasks.service';
import type { FttTask, FttTaskPayload, FttTaskStatus } from '@/types/ftt/tasks.types';
import api from '@/services/api.service';

type TaskAssignee = { id: number; user_id: number; email: string; name: string | null; course_role: CourseInstanceRole };
type TaskCoordinator = { id: number; user_id: number; email: string; name: string | null };
type TaskStudent = { enrolment_id: number; name: string | null; email: string; class_id: number };
type TaskFormFields = { title: string; description: string; due_date: string; priority: FttTaskPayload['priority']; assignee_staff_id: string; class_ids: string[]; student_ids: string[] };
const emptyTaskForm: TaskFormFields = { title: '', description: '', due_date: '', priority: 'medium', assignee_staff_id: '', class_ids: [], student_ids: [] };

const statusColors: Record<FttTaskStatus, string> = {
  open: 'blue', in_progress: 'yellow', completed: 'green', closed: 'gray',
};
const priorityColors: Record<FttTaskPayload['priority'], string> = {
  low: 'green', medium: 'yellow', high: 'red',
};

function getErrorMessage(error: unknown): string {
  const detail = (error as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  return typeof detail === 'string' ? detail : 'The request could not be completed.';
}

function formatLocalTimestamp(timestamp: string): string {
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(timestamp);
  const date = new Date(hasTimezone ? timestamp : `${timestamp}Z`);
  return Number.isNaN(date.getTime())
    ? timestamp
    : date.toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
}

function formatTaskDate(dateValue: string | null): string {
  if (!dateValue) return 'No due date';
  const [year, month, day] = dateValue.split('-').map(Number);
  if (!year || !month || !day) return dateValue;
  return new Date(year, month - 1, day).toLocaleDateString('en-GB', {
    day: '2-digit', month: '2-digit', year: 'numeric',
  });
}

function isTaskOverdue(task: FttTask): boolean {
  if (!task.due_date) return false;
  if (task.status === 'completed' || task.status === 'closed') return false;
  const [year, month, day] = task.due_date.split('-').map(Number);
  if (!year || !month || !day) return false;
  const dueDate = new Date(year, month - 1, day);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return dueDate < today;
}

function assigneeGroupLabel(staffId: number, assignees: TaskAssignee[] | undefined): string {
  const assignee = assignees?.find((item) => item.id === staffId);
  return assignee?.name || assignee?.email || `Staff assignment ${staffId}`;
}

export default function FttTasksPage() {
  const { user, selectedCourseAssignment } = useAuth();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [groupingCriteria, setGroupingCriteria] = useState<string>('all');
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [taskForm, setTaskForm] = useState<TaskFormFields>(emptyTaskForm);
  const [formErrors, setFormErrors] = useState<Partial<Record<keyof TaskFormFields, string>>>({});
  const [createAttachment, setCreateAttachment] = useState<File | null>(null);
  const [createFileComment, setCreateFileComment] = useState('');
  const [comment, setComment] = useState('');
  const [attachment, setAttachment] = useState<File | null>(null);
  const [fileComment, setFileComment] = useState('');
  const [saving, setSaving] = useState(false);

  const selectedFttAssignment = user?.role === UserRole.STAFF &&
    [CourseInstanceRole.COURSE_COORDINATOR, CourseInstanceRole.TUTOR, CourseInstanceRole.TA, CourseInstanceRole.LAB_TECH].includes(selectedCourseAssignment?.course_role as CourseInstanceRole)
    ? selectedCourseAssignment
    : null;
  const coordinatorAssignment = selectedFttAssignment?.course_role === CourseInstanceRole.COURSE_COORDINATOR ? selectedFttAssignment : null;
  const isCoordinator = coordinatorAssignment !== null;
  const courseInstanceId = selectedFttAssignment?.course_instance_id ?? null;

  const tasksQuery = useQuery({
    queryKey: ['ftt', 'tasks', courseInstanceId, search],
    queryFn: () => fttTasksService.search(courseInstanceId!, search.trim() || undefined),
    enabled: courseInstanceId !== null,
  });
  const staffQuery = useQuery({
    queryKey: ['ftt', 'task-staff', courseInstanceId],
    queryFn: async () => (await api.get<TaskAssignee[]>('/tasks/assignees', { params: { course_instance_id: courseInstanceId } })).data,
    enabled: coordinatorAssignment !== null,
  });
  const coordinatorsQuery = useQuery({
    queryKey: ['ftt', 'task-coordinators', courseInstanceId],
    queryFn: async () => (await api.get<TaskCoordinator[]>('/tasks/coordinators', { params: { course_instance_id: courseInstanceId } })).data,
    enabled: courseInstanceId !== null && !isCoordinator,
  });
  const classesQuery = useQuery({
    queryKey: ['ftt', 'classes', courseInstanceId],
    queryFn: () => fttClassesService.getClasses(courseInstanceId!),
    enabled: courseInstanceId !== null,
  });
  const studentsQuery = useQuery({
    queryKey: ['ftt', 'task-roster', courseInstanceId],
    queryFn: async (): Promise<TaskStudent[]> => {
      const [tutorial, lab] = await Promise.all([
        fttClassesService.getRoster(courseInstanceId!, 'tut'),
        fttClassesService.getRoster(courseInstanceId!, 'lab'),
      ]);
      return [...tutorial, ...lab];
    },
    enabled: coordinatorAssignment !== null,
  });

  const tasks = useMemo(() => (tasksQuery.data ?? []).filter((task) =>
    (statusFilter === 'all' || task.status === statusFilter) &&
    (priorityFilter === 'all' || task.priority === priorityFilter)), [tasksQuery.data, statusFilter, priorityFilter]);
  const groupedTasks = useMemo(() => {
    const groups = new Map<string, FttTask[]>();
    const tasksForGrouping = groupingCriteria === 'ta' || groupingCriteria === 'tutor'
      ? tasks.filter((task) => staffQuery.data?.find((item) => item.id === task.assignee_staff_id)?.course_role === (groupingCriteria === 'ta' ? CourseInstanceRole.TA : CourseInstanceRole.TUTOR))
      : tasks;
    for (const task of tasksForGrouping) {
      const group = groupingCriteria === 'course_code'
        ? selectedFttAssignment?.course_code ?? 'Course'
        : groupingCriteria === 'coordinator'
          ? (() => {
            const coordinator = coordinatorsQuery.data?.find((item) => item.id === task.created_by_staff_id);
            return coordinator?.name || coordinator?.email || `Coordinator ${task.created_by_staff_id}`;
          })()
        : groupingCriteria === 'ta' || groupingCriteria === 'tutor'
          ? assigneeGroupLabel(task.assignee_staff_id, staffQuery.data)
          : 'All tasks';
      groups.set(group, [...(groups.get(group) ?? []), task]);
    }
    return Array.from(groups.entries());
  }, [tasks, groupingCriteria, selectedFttAssignment?.course_code, staffQuery.data, coordinatorsQuery.data]);
  const selectedTask = groupedTasks.flatMap(([, grouped]) => grouped).find((task) => task.id === selectedTaskId) ?? null;
  const commentsQuery = useQuery({
    queryKey: ['ftt', 'task-comments', courseInstanceId, selectedTaskId],
    queryFn: () => fttTasksService.comments(courseInstanceId!, selectedTaskId!),
    enabled: courseInstanceId !== null && selectedTaskId !== null,
  });
  const filesQuery = useQuery({
    queryKey: ['ftt', 'task-files', courseInstanceId, selectedTaskId],
    queryFn: () => fttTasksService.files(courseInstanceId!, selectedTaskId!),
    enabled: courseInstanceId !== null && selectedTaskId !== null,
  });

  const updateTaskForm = <K extends keyof TaskFormFields>(key: K, value: TaskFormFields[K]) => {
    setTaskForm((current) => ({ ...current, [key]: value }));
    setFormErrors((current) => ({ ...current, [key]: undefined }));
  };

  const invalidateTasks = async () => {
    await queryClient.invalidateQueries({ queryKey: ['ftt', 'tasks', courseInstanceId] });
  };
  const openEditTask = (task: FttTask) => {
    setTaskForm({
      title: task.title,
      description: task.description ?? '',
        due_date: task.due_date ?? '',
      priority: task.priority,
      assignee_staff_id: String(task.assignee_staff_id),
      class_ids: (task.class_ids ?? []).map(String),
      student_ids: (task.student_ids ?? []).map(String),
    });
    setFormErrors({});
    setEditOpen(true);
  };
  const saveTaskEdit = async () => {
    if (!courseInstanceId || !selectedTask) return;
    const errors: typeof formErrors = {};
    if (!taskForm.title.trim()) errors.title = 'Enter a task title.';
    if (!taskForm.assignee_staff_id) errors.assignee_staff_id = 'Choose a tutor or TA.';
    setFormErrors(errors);
    if (Object.keys(errors).length) return;
    setSaving(true);
    try {
      await fttTasksService.update(courseInstanceId, selectedTask.id, {
        title: taskForm.title.trim(),
        description: taskForm.description.trim() || null,
        due_date: taskForm.due_date || null,
        priority: taskForm.priority,
        assignee_staff_id: Number(taskForm.assignee_staff_id),
        class_ids: taskForm.class_ids.map(Number),
        student_ids: taskForm.student_ids.map(Number),
      });
      setEditOpen(false);
      notifications.show({ color: 'green', message: 'Task details updated.' });
      await invalidateTasks();
    } catch (error) {
      notifications.show({ color: 'red', title: 'Could not update task', message: getErrorMessage(error) });
    } finally {
      setSaving(false);
    }
  };
  const createTask = async () => {
    if (!courseInstanceId) return;
    const errors: typeof formErrors = {};
    if (!taskForm.title.trim()) errors.title = 'Enter a task title.';
    if (!taskForm.assignee_staff_id) errors.assignee_staff_id = 'Choose a tutor or TA.';
    setFormErrors(errors);
    if (Object.keys(errors).length) return;
    if (createAttachment && !createFileComment.trim()) {
      notifications.show({ color: 'red', title: 'File comment required', message: 'Add a comment describing the attached file.' });
      return;
    }
    if (createAttachment && createAttachment.size > 10 * 1024 * 1024) {
      notifications.show({ color: 'red', title: 'File too large', message: 'Attachments must be 10 MB or smaller.' });
      return;
    }
    setSaving(true);
    try {
      const payload: FttTaskPayload = {
        title: taskForm.title.trim(), description: taskForm.description.trim() || null,
        due_date: taskForm.due_date || null, priority: taskForm.priority,
        assignee_staff_id: Number(taskForm.assignee_staff_id),
        class_ids: taskForm.class_ids.map(Number),
        student_ids: taskForm.student_ids.map(Number),
      };
      const created = await fttTasksService.create(courseInstanceId, payload);
      if (createAttachment) {
        try {
          await fttTasksService.uploadFile(courseInstanceId, created.id, createAttachment, createFileComment.trim());
          notifications.show({ color: 'green', message: 'Task created with file attachment.' });
        } catch (error) {
          notifications.show({ color: 'yellow', title: 'Task created; file upload failed', message: getErrorMessage(error) });
        }
      } else {
        notifications.show({ color: 'green', message: 'Task created.' });
      }
      setCreateOpen(false);
      setTaskForm(emptyTaskForm);
      setFormErrors({});
      setCreateAttachment(null);
      setCreateFileComment('');
      await invalidateTasks();
      setSelectedTaskId(created.id);
    } catch (error) {
      notifications.show({ color: 'red', title: 'Could not create task', message: getErrorMessage(error) });
    } finally {
      setSaving(false);
    }
  };
  const closeTask = async (task: FttTask) => {
    if (!courseInstanceId || !window.confirm(`Close “${task.title}”?`)) return;
    try {
      await fttTasksService.close(courseInstanceId, task.id);
      notifications.show({ color: 'green', message: 'Task closed.' });
      await invalidateTasks();
    } catch (error) {
      notifications.show({ color: 'red', title: 'Could not close task', message: getErrorMessage(error) });
    }
  };
  const changeTaskStatus = async (task: FttTask, nextStatus: string | null) => {
    if (!courseInstanceId || !nextStatus || nextStatus === 'closed' || !['open', 'in_progress', 'completed'].includes(nextStatus)) return;
    setSaving(true);
    try {
      await fttTasksService.updateStatus(courseInstanceId, task.id, nextStatus as FttTaskStatus);
      notifications.show({ color: 'green', message: 'Task status updated.' });
      await invalidateTasks();
    } catch (error) {
      notifications.show({ color: 'red', title: 'Could not update task status', message: getErrorMessage(error) });
    } finally {
      setSaving(false);
    }
  };
  const addComment = async () => {
    if (!courseInstanceId || !selectedTask || !comment.trim()) return;
    setSaving(true);
    try {
      await fttTasksService.addComment(courseInstanceId, selectedTask.id, comment.trim());
      setComment('');
      await queryClient.invalidateQueries({ queryKey: ['ftt', 'task-comments', courseInstanceId, selectedTask.id] });
      notifications.show({ color: 'green', message: 'Comment added.' });
    } catch (error) {
      notifications.show({ color: 'red', title: 'Could not add comment', message: getErrorMessage(error) });
    } finally { setSaving(false); }
  };
  const addFile = async () => {
    if (!courseInstanceId || !selectedTask || !attachment || !fileComment.trim()) return;
    setSaving(true);
    try {
      await fttTasksService.uploadFile(courseInstanceId, selectedTask.id, attachment, fileComment.trim());
      setAttachment(null); setFileComment('');
      await queryClient.invalidateQueries({ queryKey: ['ftt', 'task-files', courseInstanceId, selectedTask.id] });
      notifications.show({ color: 'green', message: 'File uploaded and attached.' });
    } catch (error) {
      notifications.show({ color: 'red', title: 'Could not attach file', message: getErrorMessage(error) });
    } finally { setSaving(false); }
  };
  const downloadAttachment = async (fileId: number, name: string) => {
    if (!courseInstanceId || !selectedTask) return;
    try {
      const blob = await fttTasksService.downloadFile(courseInstanceId, selectedTask.id, fileId);
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = name;
      link.click();
      URL.revokeObjectURL(objectUrl);
    } catch (error) {
      notifications.show({ color: 'red', title: 'Could not download file', message: getErrorMessage(error) });
    }
  };

  const assigneeName = (staffId: number) => {
    const assignment = staffQuery.data?.find((item) => item.id === staffId);
    return assignment?.name || assignment?.email || `Staff assignment ${staffId}`;
  };
  const coordinatorName = (staffId: number) => {
    const coordinator = coordinatorsQuery.data?.find((item) => item.id === staffId);
    return coordinator?.name || coordinator?.email || 'Course Coordinator';
  };
  const studentName = (studentIds: number[] | null | undefined, studentNames: string[] | null | undefined) => {
    if (studentNames?.length) return studentNames.join(', ');
    const ids = studentIds ?? [];
    if (!ids.length) return 'N/A';
    return ids.map((studentId) => {
      const student = studentsQuery.data?.find((item) => item.enrolment_id === studentId);
      return student ? `${student.name || student.email} · ${student.email}` : `Enrolment ${studentId}`;
    }).join(', ');
  };

  return (
    <ProtectedRoute requiredRole={UserRole.STAFF}>
      <DashboardLayout>
        <Stack gap="lg">
          <div>
            <Title order={2}>FTT · Task Management</Title>
            <Text c="dimmed" mt="xs">{isCoordinator ? 'Create and track tasks for tutors and teaching assistants.' : 'Search and complete tasks assigned to you.'}</Text>
          </div>
          {!selectedFttAssignment ? (
            <Alert color="red" title="FTT course role required">Select an assigned FTT course offering from the navigation bar to manage tasks.</Alert>
          ) : (
            <Group align="stretch" wrap="nowrap" style={{ minHeight: '70vh' }}>
              <Card withBorder radius="md" padding="md" style={{ width: 340, flexShrink: 0 }}>
                <Stack>
                  <TextInput aria-label="Search tasks" placeholder="Search tasks" leftSection={<IconSearch size={16} />} value={search} onChange={(event) => setSearch(event.currentTarget.value)} />
                  {isCoordinator && <>
                    <Select label="Grouping criteria" data={[{ value: 'all', label: 'All tasks' }, { value: 'course_code', label: 'Course Code' }, { value: 'tutor', label: 'Tutor' }, { value: 'ta', label: 'Teaching Assistant' }]} value={groupingCriteria} onChange={(value) => setGroupingCriteria(value ?? 'all')} allowDeselect={false} />
                    <Select aria-label="Filter task status" data={[{ value: 'all', label: 'All statuses' }, ...Object.entries(fttTaskStatusLabel).map(([value, label]) => ({ value, label }))]} value={statusFilter} onChange={(value) => setStatusFilter(value ?? 'all')} allowDeselect={false} />
                    <Select aria-label="Filter tasks by priority" data={[{ value: 'all', label: 'All priorities' }, { value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }]} value={priorityFilter} onChange={(value) => setPriorityFilter(value ?? 'all')} allowDeselect={false} />
                    <Button leftSection={<IconPlus size={16} />} onClick={() => { setTaskForm(emptyTaskForm); setCreateOpen(true); }}>Create new task</Button>
                  </>}
                  {!isCoordinator && <>
                    <Select label="Grouping criteria" data={[{ value: 'all', label: 'All tasks' }, { value: 'course_code', label: 'Course Code' }, { value: 'coordinator', label: 'Course Coordinator' }]} value={groupingCriteria} onChange={(value) => setGroupingCriteria(value ?? 'all')} allowDeselect={false} />
                    <Select aria-label="Filter task status" data={[{ value: 'all', label: 'All statuses' }, ...Object.entries(fttTaskStatusLabel).map(([value, label]) => ({ value, label }))]} value={statusFilter} onChange={(value) => setStatusFilter(value ?? 'all')} allowDeselect={false} />
                    <Select aria-label="Filter tasks by priority" data={[{ value: 'all', label: 'All priorities' }, { value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }]} value={priorityFilter} onChange={(value) => setPriorityFilter(value ?? 'all')} allowDeselect={false} />
                  </>}
                  <Divider />
                  {tasksQuery.isLoading ? <Loader size="sm" /> : tasksQuery.isError ? <Alert color="red">{getErrorMessage(tasksQuery.error)}</Alert> : groupedTasks.flatMap(([, grouped]) => grouped).length === 0 ? <Text c="dimmed" size="sm">No assigned tasks match your search.</Text> : (
                    <Stack gap="md">
                      {groupedTasks.map(([groupLabel, grouped]) => <Stack key={groupLabel} gap="xs">
                        {groupingCriteria !== 'all' && <Text size="xs" fw={700} tt="uppercase" c="dimmed">{groupLabel}</Text>}
                        {grouped.map((task) => (
                          <Card key={task.id} withBorder={task.id !== selectedTaskId} padding="sm" radius="sm" onClick={() => setSelectedTaskId(task.id)} style={{ cursor: 'pointer', background: task.id === selectedTaskId ? 'var(--mantine-color-blue-0)' : undefined }}>
                            <Group justify="space-between" wrap="nowrap" align="flex-start">
                              <Text fw={600} size="sm" lineClamp={2}>{task.title}</Text>
                              <Group gap={4} wrap="nowrap">
                                <Badge size="xs" variant="light" color={priorityColors[task.priority]}>{task.priority}</Badge>
                                <Badge size="xs" variant="light" color={statusColors[task.status]}>{fttTaskStatusLabel[task.status]}</Badge>
                                {isTaskOverdue(task) && <Badge size="xs" color="red">Overdue</Badge>}
                              </Group>
                            </Group>
                            <Text size="xs" c="dimmed" mt={6}>{task.due_date ? `Due ${formatTaskDate(task.due_date)}` : 'No due date'}{isCoordinator ? ` · ${assigneeName(task.assignee_staff_id)}` : ` · Assigned by ${coordinatorName(task.created_by_staff_id)}`}</Text>
                          </Card>
                        ))}
                      </Stack>)}
                    </Stack>
                  )}
                </Stack>
              </Card>

              <Card withBorder radius="md" padding="lg" style={{ flex: 1, minWidth: 0 }}>
                {!selectedTask ? (
                  <Stack align="center" justify="center" mih={320}><Title order={4}>Select a task</Title><Text c="dimmed">Task details, comments, and files will appear here.</Text></Stack>
                ) : (
                  <Stack gap="lg">
                    <Group justify="space-between" align="center">
                      <div><Title order={4}>Task details: {selectedTask.title}</Title>{isCoordinator ? <Text c="dimmed" size="sm" mt={4}>Assigned to {assigneeName(selectedTask.assignee_staff_id)}</Text> : <Text c="dimmed" size="sm" mt={4}>Assigned by {coordinatorName(selectedTask.created_by_staff_id)}</Text>}</div>
                      <Group>
                        {isCoordinator && <Button variant="light" leftSection={<IconEdit size={16} />} onClick={() => openEditTask(selectedTask)}>Edit task</Button>}
                        {isCoordinator && selectedTask.status !== 'closed' && <Button color="red" variant="light" onClick={() => void closeTask(selectedTask)}>Close task</Button>}
                      </Group>
                    </Group>
                    <Card withBorder padding={0} radius="md">
                      <Stack gap={0}>
                        <Group grow p="sm"><Text c="dimmed" size="sm">Course</Text><Text>{selectedFttAssignment.course_code} · {selectedFttAssignment.academic_year} · {selectedFttAssignment.semester}</Text><Text c="dimmed" size="sm">Due date</Text><Group gap="xs"><Text>{formatTaskDate(selectedTask.due_date)}</Text>{isTaskOverdue(selectedTask) && <Badge size="sm" color="red">Overdue</Badge>}</Group></Group><Divider />
                        <Group grow p="sm"><Text c="dimmed" size="sm">Classes</Text><Text>{(selectedTask.class_ids ?? []).map((id) => { const item = classesQuery.data?.find((candidate) => candidate.id === id); return item ? `${item.class_group} · ${item.class_type.toUpperCase()}` : `Class ${id}`; }).join(', ') || 'N/A'}</Text><Text c="dimmed" size="sm">Priority</Text><Badge variant="light" color={priorityColors[selectedTask.priority]} w="fit-content" tt="capitalize">{selectedTask.priority}</Badge></Group><Divider />
                        <Group grow p="sm"><Text c="dimmed" size="sm">Students</Text><Text>{studentName(selectedTask.student_ids, selectedTask.student_names)}</Text><Text c="dimmed" size="sm">Status</Text>{isCoordinator ? <Badge variant="light" color={statusColors[selectedTask.status]} w="fit-content">{fttTaskStatusLabel[selectedTask.status]}</Badge> : selectedTask.status === 'closed' ? <Badge variant="light" color={statusColors.closed} w="fit-content">Closed</Badge> : <Select aria-label="Update task status" data={[{ value: 'open', label: 'Open' }, { value: 'in_progress', label: 'In Progress' }, { value: 'completed', label: 'Completed' }]} value={selectedTask.status} onChange={(value) => void changeTaskStatus(selectedTask, value)} disabled={saving} allowDeselect={false} />}</Group><Divider />
                        <Stack p="sm" gap={4}><Text c="dimmed" size="sm">Description</Text><Text>{selectedTask.description || 'No description provided.'}</Text></Stack>
                      </Stack>
                    </Card>
                    <Divider />
                    <section>
                      <Title order={5} mb="sm">Comments</Title>
                      {commentsQuery.isLoading ? <Loader size="xs" /> : commentsQuery.isError ? <Alert color="red">{getErrorMessage(commentsQuery.error)}</Alert> : commentsQuery.data?.length ? <Stack gap="sm">{commentsQuery.data.map((item) => <Card key={item.id} withBorder padding="sm"><Group gap="xs"><Text fw={600} size="sm">{item.author_email || 'Staff'}</Text><Text c="dimmed" size="xs">{formatLocalTimestamp(item.created_at_timestamp)}</Text></Group><Text mt={4} style={{ whiteSpace: 'pre-wrap' }}>{item.content}</Text></Card>)}</Stack> : <Text c="dimmed" size="sm">No comments yet.</Text>}
                      <Textarea mt="md" label="Add a comment" placeholder="Write a comment…" minRows={3} value={comment} onChange={(event) => setComment(event.currentTarget.value)} />
                      <Button mt="sm" loading={saving} disabled={!comment.trim()} onClick={() => void addComment()}>Add comment</Button>
                    </section>
                    <Divider />
                    <section>
                      <Title order={5} mb="sm">Files</Title>
                      {filesQuery.isLoading ? <Loader size="xs" /> : filesQuery.isError ? <Alert color="red">{getErrorMessage(filesQuery.error)}</Alert> : filesQuery.data?.length ? <Stack gap="xs">{filesQuery.data.map((file) => <Card key={file.id} withBorder padding="sm"><Group gap="xs"><IconPaperclip size={16} /><Button variant="subtle" size="compact-sm" onClick={() => void downloadAttachment(file.id, file.file_name)}>{file.file_name}</Button></Group><Text size="sm" mt={4}>{file.file_comment}</Text></Card>)}</Stack> : <Text c="dimmed" size="sm">No files attached.</Text>}
                      <Group align="end" mt="md"><FileInput label="File" placeholder="Choose a file (max 10 MB)" value={attachment} onChange={setAttachment} clearable style={{ flex: 1 }} /><Button loading={saving} disabled={!attachment || !fileComment.trim() || (attachment?.size ?? 0) > 10 * 1024 * 1024} onClick={() => void addFile()}>Upload file</Button></Group>
                      <Textarea label="File comment" placeholder="Add a comment describing this file" minRows={2} value={fileComment} onChange={(event) => setFileComment(event.currentTarget.value)} required />
                      {attachment && attachment.size > 10 * 1024 * 1024 && <Text c="red" size="xs">Files must be 10 MB or smaller.</Text>}
                    </section>
                  </Stack>
                )}
              </Card>
            </Group>
          )}
        </Stack>

        {isCoordinator && <Modal opened={createOpen} onClose={() => setCreateOpen(false)} title="Create new task" centered size="lg">
          <form onSubmit={(event) => { event.preventDefault(); void createTask(); }}>
            <Stack>
              <TextInput label="Task title" placeholder="Enter task title" required value={taskForm.title} onChange={(event) => updateTaskForm('title', event.currentTarget.value)} error={formErrors.title} />
              <Textarea label="Description (optional)" placeholder="Add task details" minRows={3} value={taskForm.description} onChange={(event) => updateTaskForm('description', event.currentTarget.value)} />
              <Group grow>
                <TextInput label="Due date (optional)" type="date" value={taskForm.due_date} onChange={(event) => updateTaskForm('due_date', event.currentTarget.value)} error={formErrors.due_date} />
                <Select label="Priority" required data={[{ value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }]} allowDeselect={false} value={taskForm.priority} onChange={(value) => { if (value === 'low' || value === 'medium' || value === 'high') updateTaskForm('priority', value); }} />
              </Group>
              <Select label="Assign to tutor, TA, or lab tech" placeholder="Select staff member" required searchable data={(staffQuery.data ?? []).map((assignment) => ({ value: String(assignment.id), label: `${assignment.name || assignment.email} · ${assignment.course_role === CourseInstanceRole.TA ? 'TA' : assignment.course_role === CourseInstanceRole.LAB_TECH ? 'Lab Tech' : 'Tutor'}` }))} value={taskForm.assignee_staff_id} onChange={(value) => updateTaskForm('assignee_staff_id', value ?? '')} error={formErrors.assignee_staff_id} />
              <Group grow>
                <MultiSelect label="Classes (optional)" placeholder="Select classes" searchable clearable data={(classesQuery.data ?? []).filter((item) => item.is_deleted === 0).map((item) => ({ value: String(item.id), label: `${item.class_group} · ${item.class_type.toUpperCase()}` }))} value={taskForm.class_ids} onChange={(value) => setTaskForm((current) => ({ ...current, class_ids: value, student_ids: [] }))} />
                <MultiSelect label="Students (optional)" placeholder="Select students" searchable clearable data={(studentsQuery.data ?? []).filter((item) => !taskForm.class_ids.length || taskForm.class_ids.includes(String(item.class_id))).map((item) => ({ value: String(item.enrolment_id), label: `${item.name || item.email} · ${item.email}` }))} value={taskForm.student_ids} onChange={(value) => updateTaskForm('student_ids', value)} />
              </Group>
              <FileInput label="Attach file (optional)" placeholder="Select a file (max 10 MB)" value={createAttachment} onChange={setCreateAttachment} clearable />
              {createAttachment && <Textarea label="File comment" placeholder="Add a comment describing this file" minRows={2} value={createFileComment} onChange={(event) => setCreateFileComment(event.currentTarget.value)} required />}
              {createAttachment && createAttachment.size > 10 * 1024 * 1024 && <Text c="red" size="xs">Files must be 10 MB or smaller.</Text>}
              <Group justify="flex-end"><Button variant="default" onClick={() => setCreateOpen(false)}>Cancel</Button><Button type="submit" loading={saving}>Create task</Button></Group>
            </Stack>
          </form>
        </Modal>}
        {isCoordinator && <Modal opened={editOpen} onClose={() => setEditOpen(false)} title="Edit task details" centered size="lg">
          <form onSubmit={(event) => { event.preventDefault(); void saveTaskEdit(); }}>
            <Stack>
              <TextInput label="Task title" placeholder="Enter task title" required value={taskForm.title} onChange={(event) => updateTaskForm('title', event.currentTarget.value)} error={formErrors.title} />
              <Textarea label="Description (optional)" placeholder="Add task details" minRows={3} value={taskForm.description} onChange={(event) => updateTaskForm('description', event.currentTarget.value)} />
              <Group grow>
                <TextInput label="Due date (optional)" type="date" value={taskForm.due_date} onChange={(event) => updateTaskForm('due_date', event.currentTarget.value)} error={formErrors.due_date} />
                <Select label="Priority" required data={[{ value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }]} allowDeselect={false} value={taskForm.priority} onChange={(value) => { if (value === 'low' || value === 'medium' || value === 'high') updateTaskForm('priority', value); }} />
              </Group>
              <Select label="Assign to tutor, TA, or lab tech" placeholder="Select staff member" required searchable data={(staffQuery.data ?? []).map((assignment) => ({ value: String(assignment.id), label: `${assignment.name || assignment.email} · ${assignment.course_role === CourseInstanceRole.TA ? 'TA' : assignment.course_role === CourseInstanceRole.LAB_TECH ? 'Lab Tech' : 'Tutor'}` }))} value={taskForm.assignee_staff_id} onChange={(value) => updateTaskForm('assignee_staff_id', value ?? '')} error={formErrors.assignee_staff_id} />
              <Group grow>
                <MultiSelect label="Classes (optional)" placeholder="Select classes" searchable clearable data={(classesQuery.data ?? []).filter((item) => item.is_deleted === 0).map((item) => ({ value: String(item.id), label: `${item.class_group} · ${item.class_type.toUpperCase()}` }))} value={taskForm.class_ids} onChange={(value) => setTaskForm((current) => ({ ...current, class_ids: value, student_ids: [] }))} />
                <MultiSelect label="Students (optional)" placeholder="Select students" searchable clearable data={(studentsQuery.data ?? []).filter((item) => !taskForm.class_ids.length || taskForm.class_ids.includes(String(item.class_id))).map((item) => ({ value: String(item.enrolment_id), label: `${item.name || item.email} · ${item.email}` }))} value={taskForm.student_ids} onChange={(value) => updateTaskForm('student_ids', value)} />
              </Group>
              <Group justify="flex-end"><Button variant="default" onClick={() => setEditOpen(false)}>Cancel</Button><Button type="submit" loading={saving}>Save changes</Button></Group>
            </Stack>
          </form>
        </Modal>}
      </DashboardLayout>
    </ProtectedRoute>
  );
}
