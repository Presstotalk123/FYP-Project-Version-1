'use client';

import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge, Button, Card, Divider, FileInput, Group, Loader, Modal, MultiSelect, Select, Stack, Text, Textarea, TextInput, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconEdit, IconPaperclip, IconPlus, IconSearch } from '@tabler/icons-react';
import { DashboardLayout } from '@/components/common/DashboardLayout';
import { ProtectedRoute } from '@/components/common/ProtectedRoute';
import { useAuth } from '@/contexts/AuthContext';
import { CourseInstanceRole, UserRole } from '@/types/user.types';
import { fttTicketsService, fttTicketStatusLabel } from '@/services/ftt/tickets.service';
import type { FttTicket, FttTicketCategory, FttTicketPayload, FttTicketStatus } from '@/types/ftt/tickets.types';

const statuses: FttTicketStatus[] = ['open', 'in_progress', 'completed', 'closed'];
const priorities: FttTicketPayload['priority'][] = ['low', 'medium', 'high'];
const statusColor: Record<FttTicketStatus, string> = { open: 'blue', in_progress: 'yellow', completed: 'green', closed: 'gray' };
const priorityColor: Record<FttTicketPayload['priority'], string> = { low: 'green', medium: 'yellow', high: 'red' };
const categories: { value: FttTicketCategory; label: string }[] = [
  { value: 'assignment', label: 'Assignment' }, { value: 'exam', label: 'Exam' }, { value: 'project', label: 'Project' },
  { value: 'quiz', label: 'Quiz' }, { value: 'lab', label: 'Lab' }, { value: 'others', label: 'Others' },
];
const emptyForm = { title: '', description: '', due_date: '', category: 'others' as FttTicketCategory, priority: 'medium' as FttTicketPayload['priority'], assignee_staff_id: '', class_ids: [] as string[], student_ids: [] as string[] };

function errorMessage(error: unknown) {
  const detail = (error as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  return typeof detail === 'string' ? detail : 'The request could not be completed.';
}
function formatTime(value: string) {
  return new Date(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value) ? value : `${value}Z`).toLocaleString('en-GB', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
  });
}
function coordinatorLabel(id: number, coordinators: { id: number; name: string | null; email: string }[] | undefined) {
  const person = coordinators?.find((item) => item.id === id);
  return person?.name || person?.email || `Coordinator ${id}`;
}

export default function FttTicketsPage() {
  const { user, selectedCourseAssignment } = useAuth();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [grouping, setGrouping] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [comment, setComment] = useState('');
  const [attachment, setAttachment] = useState<File | null>(null);
  const [fileComment, setFileComment] = useState('');
  const [createAttachment, setCreateAttachment] = useState<File | null>(null);
  const [createFileComment, setCreateFileComment] = useState('');
  const [saving, setSaving] = useState(false);

  const allowedRole = selectedCourseAssignment?.course_role;
  const assignment = user?.role === UserRole.STAFF && [CourseInstanceRole.COURSE_COORDINATOR, CourseInstanceRole.TUTOR, CourseInstanceRole.TA, CourseInstanceRole.LAB_TECH].includes(allowedRole as CourseInstanceRole) ? selectedCourseAssignment : null;
  const isCoordinator = assignment?.course_role === CourseInstanceRole.COURSE_COORDINATOR;
  const canCreate = assignment?.course_role === CourseInstanceRole.TUTOR || assignment?.course_role === CourseInstanceRole.TA || assignment?.course_role === CourseInstanceRole.LAB_TECH;
  const instanceId = assignment?.course_instance_id ?? null;
  useEffect(() => { setGrouping('all'); }, [isCoordinator]);
  const ticketsQuery = useQuery({ queryKey: ['ftt', 'tickets', instanceId, search], queryFn: () => fttTicketsService.search(instanceId!, search.trim() || undefined), enabled: instanceId !== null });
  const coordinatorsQuery = useQuery({ queryKey: ['ftt', 'ticket-coordinators', instanceId], queryFn: () => fttTicketsService.coordinators(instanceId!), enabled: instanceId !== null });
  const staffQuery = useQuery({ queryKey: ['ftt', 'ticket-staff', instanceId], queryFn: () => fttTicketsService.staff(instanceId!), enabled: instanceId !== null && isCoordinator });
  const classesQuery = useQuery({ queryKey: ['ftt', 'ticket-classes', instanceId], queryFn: () => fttTicketsService.classes(instanceId!), enabled: instanceId !== null });
  const studentsQuery = useQuery({ queryKey: ['ftt', 'ticket-students', instanceId], queryFn: () => fttTicketsService.students(instanceId!), enabled: instanceId !== null });
  const filteredTickets = useMemo(() => (ticketsQuery.data ?? []).filter((ticket) =>
    (statusFilter === 'all' || ticket.status === statusFilter) && (priorityFilter === 'all' || ticket.priority === priorityFilter)), [ticketsQuery.data, statusFilter, priorityFilter]);
  const grouped = useMemo(() => {
    const buckets = new Map<string, FttTicket[]>();
    filteredTickets.forEach((ticket) => {
      const author = staffQuery.data?.find((item) => item.id === ticket.created_by_staff_id);
      const key = grouping === 'course_code' ? assignment?.course_code ?? 'Course'
        : grouping === 'coordinator' ? coordinatorLabel(ticket.assignee_staff_id, coordinatorsQuery.data)
          : grouping === 'tutor' || grouping === 'ta' ? author?.name || author?.email || `Staff ${ticket.created_by_staff_id}`
            : 'All tickets';
      if ((grouping === 'tutor' && author?.course_role !== 'tutor') || (grouping === 'ta' && author?.course_role !== 'ta')) return;
      buckets.set(key, [...(buckets.get(key) ?? []), ticket]);
    });
    return [...buckets.entries()];
  }, [filteredTickets, grouping, assignment?.course_code, coordinatorsQuery.data, staffQuery.data]);
  const selected = filteredTickets.find((ticket) => ticket.id === selectedId) ?? null;
  const commentsQuery = useQuery({ queryKey: ['ftt', 'ticket-comments', instanceId, selectedId], queryFn: () => fttTicketsService.comments(instanceId!, selectedId!), enabled: instanceId !== null && selectedId !== null });
  const filesQuery = useQuery({ queryKey: ['ftt', 'ticket-files', instanceId, selectedId], queryFn: () => fttTicketsService.files(instanceId!, selectedId!), enabled: instanceId !== null && selectedId !== null });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['ftt', 'tickets', instanceId] });
    if (selectedId) {
      await queryClient.invalidateQueries({ queryKey: ['ftt', 'ticket-comments', instanceId, selectedId] });
      await queryClient.invalidateQueries({ queryKey: ['ftt', 'ticket-files', instanceId, selectedId] });
    }
  };
  const openCreate = () => { setEditing(false); setForm(emptyForm); setFormOpen(true); };
  const openEdit = (ticket: FttTicket) => {
    setEditing(true); setForm({ title: ticket.title, description: ticket.description ?? '', due_date: ticket.due_date ?? '', category: ticket.category, priority: ticket.priority, assignee_staff_id: String(ticket.assignee_staff_id), class_ids: (ticket.class_ids ?? []).map(String), student_ids: (ticket.student_ids ?? []).map(String) }); setFormOpen(true);
  };
  const saveTicket = async () => {
    if (!instanceId || !form.title.trim()) return;
    if (createAttachment && !createFileComment.trim()) { notifications.show({ color: 'red', title: 'File comment required', message: 'Add a comment describing the attached file.' }); return; }
    if (createAttachment && createAttachment.size > 10 * 1024 * 1024) { notifications.show({ color: 'red', title: 'File too large', message: 'Attachments must be 10 MB or smaller.' }); return; }
    setSaving(true);
    try {
      if (editing && selected) {
        await fttTicketsService.update(instanceId, selected.id, { title: form.title.trim(), description: form.description.trim() || null, due_date: form.due_date || null, priority: form.priority, class_ids: form.class_ids.map(Number), student_ids: form.student_ids.map(Number) });
        notifications.show({ color: 'green', message: 'Ticket information updated.' });
      } else {
        if (!form.assignee_staff_id) { notifications.show({ color: 'red', message: 'Select a course coordinator.' }); return; }
        const created = await fttTicketsService.create(instanceId, { title: form.title.trim(), description: form.description.trim() || null, due_date: form.due_date || null, category: form.category, priority: form.priority, assignee_staff_id: Number(form.assignee_staff_id), student_ids: form.student_ids.map(Number), class_ids: form.class_ids.map(Number) });
        setSelectedId(created.id);
        if (createAttachment) {
          try { await fttTicketsService.uploadFile(instanceId, created.id, createAttachment, createFileComment.trim()); notifications.show({ color: 'green', message: 'Ticket created with file attachment.' }); }
          catch (error) { notifications.show({ color: 'yellow', title: 'Ticket created; file upload failed', message: errorMessage(error) }); }
        } else notifications.show({ color: 'green', message: 'Ticket created.' });
      }
      setFormOpen(false); setCreateAttachment(null); setCreateFileComment(''); await refresh();
    } catch (error) { notifications.show({ color: 'red', title: 'Could not save ticket', message: errorMessage(error) }); }
    finally { setSaving(false); }
  };
  const addComment = async () => {
    if (!instanceId || !selected || !comment.trim()) return;
    setSaving(true);
    try { await fttTicketsService.addComment(instanceId, selected.id, comment.trim()); setComment(''); await refresh(); notifications.show({ color: 'green', message: 'Comment added.' }); }
    catch (error) { notifications.show({ color: 'red', title: 'Could not add comment', message: errorMessage(error) }); }
    finally { setSaving(false); }
  };
  const uploadFile = async () => {
    if (!instanceId || !selected || !attachment || !fileComment.trim()) return;
    setSaving(true);
    try { await fttTicketsService.uploadFile(instanceId, selected.id, attachment, fileComment.trim()); setAttachment(null); setFileComment(''); await refresh(); notifications.show({ color: 'green', message: 'File uploaded.' }); }
    catch (error) { notifications.show({ color: 'red', title: 'Could not upload file', message: errorMessage(error) }); }
    finally { setSaving(false); }
  };
  const changeStatus = async (value: string | null) => {
    if (!instanceId || !selected || !value || !statuses.includes(value as FttTicketStatus)) return;
    setSaving(true);
    try { await fttTicketsService.updateStatus(instanceId, selected.id, value as FttTicketStatus); await refresh(); notifications.show({ color: 'green', message: 'Ticket status updated.' }); }
    catch (error) { notifications.show({ color: 'red', title: 'Could not update ticket status', message: errorMessage(error) }); }
    finally { setSaving(false); }
  };
  const downloadFile = async (id: number, name: string) => {
    if (!instanceId || !selected) return;
    try { const blob = await fttTicketsService.downloadFile(instanceId, selected.id, id); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = name; link.click(); URL.revokeObjectURL(url); }
    catch (error) { notifications.show({ color: 'red', title: 'Could not download file', message: errorMessage(error) }); }
  };

  return <ProtectedRoute requiredRole={UserRole.STAFF}><DashboardLayout><Stack gap="lg">
    <div><Title order={2}>FTT · Ticket Management</Title><Text c="dimmed" mt="xs">{isCoordinator ? 'Search and complete tickets assigned to you.' : 'Create and follow up on course tickets with your course coordinator.'}</Text></div>
    {!assignment ? <Alert color="red" title="FTT course role required">Select an assigned FTT course offering from the navigation bar to manage tickets.</Alert> : (
      <Group align="stretch" wrap="nowrap" style={{ minHeight: '70vh' }}>
        <Card withBorder radius="md" padding="md" style={{ width: 350, flexShrink: 0 }}><Stack>
          <TextInput aria-label="Search tickets" placeholder="Search tickets" leftSection={<IconSearch size={16} />} value={search} onChange={(event) => setSearch(event.currentTarget.value)} />
          <Select label="Grouping criteria" data={isCoordinator
            ? [{ value: 'all', label: 'All tickets' }, { value: 'course_code', label: 'Course Code' }, { value: 'tutor', label: 'Tutors' }, { value: 'ta', label: 'Teaching Assistants' }]
            : [{ value: 'all', label: 'All tickets' }, { value: 'course_code', label: 'Course Code' }, { value: 'coordinator', label: 'Course Coordinator' }]}
            value={grouping} onChange={(value) => setGrouping(value ?? (isCoordinator ? 'course_code' : 'all'))} allowDeselect={false} />
          <Select aria-label="Filter tickets by status" data={[{ value: 'all', label: 'All statuses' }, ...statuses.map((value) => ({ value, label: fttTicketStatusLabel[value] }))]} value={statusFilter} onChange={(value) => setStatusFilter(value ?? 'all')} allowDeselect={false} />
          <Select aria-label="Filter tickets by priority" data={[{ value: 'all', label: 'All priorities' }, ...priorities.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }))]} value={priorityFilter} onChange={(value) => setPriorityFilter(value ?? 'all')} allowDeselect={false} />
          {canCreate && <Button leftSection={<IconPlus size={16} />} onClick={openCreate}>Create new ticket</Button>}
          <Divider />
          {ticketsQuery.isLoading ? <Loader size="sm" /> : ticketsQuery.isError ? <Alert color="red">{errorMessage(ticketsQuery.error)}</Alert> : filteredTickets.length === 0 ? <Text c="dimmed" size="sm">No tickets match your search and filters.</Text> : grouped.map(([label, items]) => <Stack key={label} gap="xs">
            {grouping !== 'all' && <Text size="xs" fw={700} tt="uppercase" c="dimmed">{label}</Text>}
            {items.map((ticket) => <Card key={ticket.id} withBorder padding="sm" radius="sm" onClick={() => setSelectedId(ticket.id)} style={{ cursor: 'pointer', background: ticket.id === selectedId ? 'var(--mantine-color-blue-0)' : undefined }}>
              <Group justify="space-between" wrap="nowrap"><Text fw={600} size="sm" lineClamp={2}>{ticket.title}</Text><Stack gap={4}><Badge size="xs" variant="light" color={priorityColor[ticket.priority]}>{ticket.priority}</Badge><Badge size="xs" variant="light" color={statusColor[ticket.status]}>{fttTicketStatusLabel[ticket.status]}</Badge></Stack></Group>
              <Text size="xs" c="dimmed" mt={6}>{ticket.category} · {coordinatorLabel(ticket.assignee_staff_id, coordinatorsQuery.data)}</Text>
            </Card>)}
          </Stack>)}
        </Stack></Card>
        <Card withBorder radius="md" padding="lg" style={{ flex: 1, minWidth: 0 }}>
          {!selected ? <Stack align="center" justify="center" mih={320}><Title order={4}>Select a ticket</Title><Text c="dimmed">Ticket details, comments, and files will appear here.</Text></Stack> : <Stack gap="lg">
            <Group justify="space-between" align="center">
              <div>
                <Title order={4}>Ticket details: {selected.title}</Title>
                <Text c="dimmed" size="sm" mt={4}>{isCoordinator
                  ? `Created by ${staffQuery.data?.find((item) => item.id === selected.created_by_staff_id)?.name || staffQuery.data?.find((item) => item.id === selected.created_by_staff_id)?.email || 'Tutor / Teaching Assistant'}`
                  : `Assigned to ${coordinatorLabel(selected.assignee_staff_id, coordinatorsQuery.data)}`}</Text>
              </div>
              {canCreate && <Button variant="light" leftSection={<IconEdit size={16} />} onClick={() => openEdit(selected)}>Edit ticket</Button>}
            </Group>
            <Card withBorder padding={0} radius="md">
              <Stack gap={0}>
                <Group grow p="md" align="center">
                  <Text c="dimmed">Course</Text><Text>{assignment.course_code} · {assignment.academic_year} · {assignment.semester}</Text>
                  <Text c="dimmed">Category</Text><Text tt="capitalize">{selected.category}</Text>
                </Group>
                <Divider />
                <Group grow p="md" align="center">
                  <Text c="dimmed">Classes</Text><Text>{(selected.class_ids ?? []).map((id) => { const item = classesQuery.data?.find((candidate) => candidate.id === id); return item ? `${item.class_group} · ${item.class_type.toUpperCase()}` : `Class ${id}`; }).join(', ') || 'N/A'}</Text>
                  <Text c="dimmed">Priority</Text><Badge color={priorityColor[selected.priority]} variant="light" w="fit-content" tt="capitalize">{selected.priority}</Badge>
                </Group>
                <Divider />
                <Group grow p="md" align="center">
                  <Text c="dimmed">Student</Text>
                  <Text>{(selected.student_ids ?? []).map((studentId) => { const person = studentsQuery.data?.find((item) => item.enrolment_id === studentId); return person ? `${person.name || person.email} · ${person.email}` : `Enrolment ${studentId}`; }).join(', ') || 'N/A'}</Text>
                  <Text c="dimmed">Status</Text>
                  {isCoordinator
                    ? <Select aria-label="Update ticket status" data={statuses.map((value) => ({ value, label: fttTicketStatusLabel[value] }))} value={selected.status} onChange={(value) => void changeStatus(value)} disabled={saving} allowDeselect={false} />
                    : <Badge color={statusColor[selected.status]} variant="light" w="fit-content">{fttTicketStatusLabel[selected.status]}</Badge>}
                </Group>
                <Divider />
                <Stack p="md" gap={4}><Text c="dimmed">Description</Text><Text style={{ whiteSpace: 'pre-wrap' }}>{selected.description || 'No description provided.'}</Text></Stack>
              </Stack>
            </Card>
            <section><Title order={5} mb="sm">Comments</Title>{commentsQuery.isLoading ? <Loader size="xs" /> : commentsQuery.isError ? <Alert color="red">{errorMessage(commentsQuery.error)}</Alert> : commentsQuery.data?.length ? <Stack gap="sm">{commentsQuery.data.map((item) => <Card key={item.id} withBorder padding="sm"><Group gap="xs"><Text fw={600} size="sm">{item.author_email || 'Staff'}</Text><Text c="dimmed" size="xs">{formatTime(item.created_at_timestamp)}</Text></Group><Text mt={4} style={{ whiteSpace: 'pre-wrap' }}>{item.content}</Text></Card>)}</Stack> : <Text c="dimmed" size="sm">No comments yet.</Text>}<Textarea mt="md" label="Add a comment" placeholder="Write a comment…" minRows={3} value={comment} onChange={(event) => setComment(event.currentTarget.value)} /><Button mt="sm" loading={saving} disabled={!comment.trim()} onClick={() => void addComment()}>Add comment</Button></section>
            <section><Title order={5} mb="sm">Files</Title>{filesQuery.isLoading ? <Loader size="xs" /> : filesQuery.isError ? <Alert color="red">{errorMessage(filesQuery.error)}</Alert> : filesQuery.data?.length ? <Stack gap="xs">{filesQuery.data.map((file) => <Card key={file.id} withBorder padding="sm"><Group gap="xs"><IconPaperclip size={16} /><Button variant="subtle" size="compact-sm" onClick={() => void downloadFile(file.id, file.file_name)}>{file.file_name}</Button></Group><Text size="sm" mt={4}>{file.file_comment}</Text></Card>)}</Stack> : <Text c="dimmed" size="sm">No files attached.</Text>}<Group align="end" mt="md"><FileInput label="File (max 10 MB)" value={attachment} onChange={setAttachment} clearable style={{ flex: 1 }} /><Button loading={saving} disabled={!attachment || !fileComment.trim() || (attachment?.size ?? 0) > 10 * 1024 * 1024} onClick={() => void uploadFile()}>Upload file</Button></Group><Textarea label="File comment" placeholder="Describe this file" minRows={2} value={fileComment} onChange={(event) => setFileComment(event.currentTarget.value)} required /></section>
          </Stack>}
        </Card>
      </Group>
    )}
    <Modal opened={formOpen} onClose={() => setFormOpen(false)} title={editing ? 'Edit ticket information' : 'Create new ticket'} centered size="lg">
      <Stack gap="md">
        <TextInput label="Ticket title" placeholder="Enter ticket title" required value={form.title} onChange={(event) => {
          const title = event.currentTarget.value;
          setForm((current) => ({ ...current, title }));
        }} />
        <Textarea label="Description (optional)" placeholder="Add ticket details" minRows={3} value={form.description} onChange={(event) => {
          const description = event.currentTarget.value;
          setForm((current) => ({ ...current, description }));
        }} />
        <TextInput
          label="Due date (optional)"
          type="date"
          value={form.due_date}
          onChange={(event) => {
            const dueDate = event.currentTarget.value;
            setForm((current) => ({ ...current, due_date: dueDate }));
          }}
        />
        <Group grow>
          <Select label="Priority" required data={priorities.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }))} value={form.priority} onChange={(value) => { if (value) setForm((current) => ({ ...current, priority: value as FttTicketPayload['priority'] })); }} allowDeselect={false} />
          {!editing && <Select label="Category" required data={categories} value={form.category} onChange={(value) => { if (value) setForm((current) => ({ ...current, category: value as FttTicketCategory })); }} allowDeselect={false} />}
        </Group>
        {!editing && <Select label="Assign to course coordinator" placeholder="Select coordinator" required searchable data={(coordinatorsQuery.data ?? []).map((item) => ({ value: String(item.id), label: item.name || item.email }))} value={form.assignee_staff_id} onChange={(value) => setForm((current) => ({ ...current, assignee_staff_id: value ?? '' }))} />}
        <Group grow>
          <MultiSelect label="Classes (optional)" placeholder="Select classes" searchable clearable data={(classesQuery.data ?? []).filter((item) => item.is_deleted === 0).map((item) => ({ value: String(item.id), label: `${item.class_group} · ${item.class_type.toUpperCase()}` }))} value={form.class_ids} onChange={(value) => setForm((current) => ({ ...current, class_ids: value, student_ids: [] }))} />
          <MultiSelect label="Students (optional)" placeholder="Select students" searchable clearable data={(studentsQuery.data ?? []).filter((item) => !form.class_ids.length || form.class_ids.includes(String(item.class_id))).map((item) => ({ value: String(item.enrolment_id), label: `${item.name || item.email} · ${item.email}` }))} value={form.student_ids} onChange={(value) => setForm((current) => ({ ...current, student_ids: value }))} />
        </Group>
        {!editing && <>
          <FileInput label="Attach file (optional)" placeholder="Select a file (max 10 MB)" value={createAttachment} onChange={setCreateAttachment} clearable />
          {createAttachment && <Textarea label="File comment" placeholder="Add a comment describing this file" minRows={2} value={createFileComment} onChange={(event) => setCreateFileComment(event.currentTarget.value)} required />}
          {createAttachment && createAttachment.size > 10 * 1024 * 1024 && <Text c="red" size="xs">Files must be 10 MB or smaller.</Text>}
        </>}
        <Group justify="flex-end"><Button variant="default" onClick={() => setFormOpen(false)}>Cancel</Button><Button loading={saving} onClick={() => void saveTicket()}>{editing ? 'Save changes' : 'Create ticket'}</Button></Group>
      </Stack>
    </Modal>
  </Stack></DashboardLayout></ProtectedRoute>;
}
