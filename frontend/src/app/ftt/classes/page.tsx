'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ActionIcon, Alert, Badge, Button, Card, FileInput, Group, Loader, Modal, Select, Stack, Table, Text, TextInput, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconArrowsRightLeft, IconSearch, IconTrash, IconUserMinus, IconUserPlus } from '@tabler/icons-react';
import { DashboardLayout } from '@/components/common/DashboardLayout';
import { ProtectedRoute } from '@/components/common/ProtectedRoute';
import { useAuth } from '@/contexts/AuthContext';
import { CourseInstanceRole, UserRole } from '@/types/user.types';
import type { FttClass, FttClassType, FttRosterStudent, FttRosterUploadResult } from '@/types/ftt/classes.types';
import { fttClassesService } from '@/services/ftt/classes.service';

function errorMessage(error: unknown): string {
  const detail = (error as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  return typeof detail === 'string' ? detail : 'The request could not be completed.';
}

export default function FttClassesPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [classType, setClassType] = useState<FttClassType>('tut');
  const [classGroupFilter, setClassGroupFilter] = useState<string>('all');
  const [classTypeFilter, setClassTypeFilter] = useState<FttClassType | 'all'>('all');
  const [selectedInstanceId, setSelectedInstanceId] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadResult, setUploadResult] = useState<FttRosterUploadResult | null>(null);
  const [managedClass, setManagedClass] = useState<FttClass | null>(null);
  const [addStudentOpen, setAddStudentOpen] = useState(false);
  const [studentSearch, setStudentSearch] = useState('');
  const [movingStudent, setMovingStudent] = useState<FttRosterStudent | null>(null);
  const [moveTargetClassId, setMoveTargetClassId] = useState<string | null>(null);
  const coordinatorAssignments = user?.role === UserRole.STAFF
    ? user.course_assignments.filter((assignment) => assignment.course_role === CourseInstanceRole.COURSE_COORDINATOR)
    : [];
  const selectedAssignment = coordinatorAssignments.find((assignment) => String(assignment.course_instance_id) === selectedInstanceId) ?? null;
  const courseInstanceId = selectedAssignment?.course_instance_id;
  const coordinatorAccess = user?.role === UserRole.STAFF && coordinatorAssignments.length > 0;

  const classesQuery = useQuery({
    queryKey: ['ftt', 'classes', courseInstanceId],
    enabled: coordinatorAccess && !!courseInstanceId,
    queryFn: () => fttClassesService.getClasses(courseInstanceId!),
  });
  const rosterQuery = useQuery({
    queryKey: ['ftt', 'roster', courseInstanceId],
    enabled: coordinatorAccess && !!courseInstanceId,
    queryFn: async (): Promise<FttRosterStudent[]> => {
      const [tutorial, lab] = await Promise.all([
        fttClassesService.getRoster(courseInstanceId!, 'tut'),
        fttClassesService.getRoster(courseInstanceId!, 'lab'),
      ]);
      return [...tutorial, ...lab];
    },
  });
  const candidatesQuery = useQuery({
    queryKey: ['ftt', 'roster-candidates', courseInstanceId, studentSearch],
    enabled: addStudentOpen && !!courseInstanceId,
    queryFn: () => fttClassesService.searchStudents(courseInstanceId!, managedClass!.class_type, studentSearch),
  });

  const refreshRoster = async () => {
    if (!courseInstanceId) return;
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['ftt', 'classes', courseInstanceId] }),
      queryClient.invalidateQueries({ queryKey: ['ftt', 'roster', courseInstanceId] }),
    ]);
  };

  const addStudent = async (studentId: number) => {
    if (!courseInstanceId || !managedClass) return;
    try {
      await fttClassesService.addStudent(courseInstanceId, managedClass.id, studentId);
      notifications.show({ color: 'green', message: 'Student added to the class.' });
      setAddStudentOpen(false);
      setStudentSearch('');
      await refreshRoster();
    } catch (error) {
      notifications.show({ color: 'red', title: 'Could not add student', message: errorMessage(error) });
    }
  };

  const moveStudent = async () => {
    if (!courseInstanceId || !movingStudent || !moveTargetClassId) return;
    try {
      await fttClassesService.moveStudent(courseInstanceId, movingStudent.enrolment_id, Number(moveTargetClassId));
      notifications.show({ color: 'green', message: 'Student moved to the selected class.' });
      setMovingStudent(null);
      setMoveTargetClassId(null);
      await refreshRoster();
    } catch (error) {
      notifications.show({ color: 'red', title: 'Could not move student', message: errorMessage(error) });
    }
  };

  const removeStudent = async (student: FttRosterStudent) => {
    if (!courseInstanceId || !window.confirm(`Remove ${student.name || student.email} from this class? Their Akela account and other class assignment will not be deleted.`)) return;
    try {
      await fttClassesService.removeStudent(courseInstanceId, student.enrolment_id);
      notifications.show({ color: 'green', message: 'Student unassigned from this class.' });
      await refreshRoster();
    } catch (error) {
      notifications.show({ color: 'red', title: 'Could not remove student', message: errorMessage(error) });
    }
  };

  const upload = async () => {
    if (!file || !courseInstanceId) return;
    setUploading(true);
    setUploadResult(null);
    try {
      const result = await fttClassesService.uploadRoster(courseInstanceId, classType, file);
      setUploadResult(result);
      setFile(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['ftt', 'classes', courseInstanceId] }),
        queryClient.invalidateQueries({ queryKey: ['ftt', 'roster', courseInstanceId] }),
      ]);
      notifications.show({ color: 'green', message: `Assigned ${result.assigned} student(s) across ${result.class_groups.length} class group(s).` });
    } catch (error) {
      notifications.show({ color: 'red', title: 'Roster upload failed', message: errorMessage(error) });
    } finally {
      setUploading(false);
    }
  };

  const deleteClass = async (class_: FttClass) => {
    if (!courseInstanceId || !window.confirm(`Delete ${class_.class_type.toUpperCase()} ${class_.class_group}? Students assigned to it will become unassigned.`)) return;
    try {
      await fttClassesService.deleteClass(courseInstanceId, class_.id);
      setManagedClass(null);
      notifications.show({ color: 'green', message: 'Class group deleted.' });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['ftt', 'classes', courseInstanceId] }),
        queryClient.invalidateQueries({ queryKey: ['ftt', 'roster', courseInstanceId] }),
      ]);
    } catch (error) {
      notifications.show({ color: 'red', title: 'Could not delete class group', message: errorMessage(error) });
    }
  };

  const managedStudents = rosterQuery.data?.filter((student) => student.class_id === managedClass?.id) ?? [];
  const classGroupOptions = [
    { value: 'all', label: 'All class groups' },
    ...Array.from(new Set((classesQuery.data ?? []).map((class_) => class_.class_group)))
      .sort((a, b) => a.localeCompare(b))
      .map((group) => ({ value: group, label: group })),
  ];
  const filteredClasses = (classesQuery.data ?? []).filter((class_) =>
    (classGroupFilter === 'all' || class_.class_group === classGroupFilter) &&
    (classTypeFilter === 'all' || class_.class_type === classTypeFilter),
  );

  return (
    <ProtectedRoute requiredRole={UserRole.STAFF}>
      <DashboardLayout>
        <Stack gap="lg">
          <div>
            <Title order={2}>FTT · Class Management</Title>
            <Text c="dimmed" mt="xs">Upload a course roster to create class groups and assign each student to their group.</Text>
          </div>
          {!coordinatorAccess ? (
            <Alert color="red" title="Course coordinator access required">Class roster management is restricted to course coordinators. Select an assigned coordinator offering from the navigation bar.</Alert>
          ) : (
            <>
              <Card withBorder padding="lg" radius="md">
                <Stack>
                  <Title order={4}>Choose course instance</Title>
                  <Text size="sm" c="dimmed">Select the course instance this roster belongs to. Only course instances where you are a course coordinator are listed.</Text>
                  <Select
                    label="Course instance"
                    placeholder="Select a course instance"
                    searchable
                    clearable
                    data={coordinatorAssignments.map((assignment) => ({
                      value: String(assignment.course_instance_id),
                      label: `${assignment.course_code} · ${assignment.academic_year} · ${assignment.semester}`,
                    }))}
                    value={selectedInstanceId}
                    onChange={(value) => {
                      setSelectedInstanceId(value);
                      setFile(null);
                      setUploadResult(null);
                      setClassGroupFilter('all');
                      setClassTypeFilter('all');
                    }}
                  />
                </Stack>
              </Card>

              {selectedAssignment ? (
                <>
                  <Card withBorder padding="lg" radius="md">
                    <Stack>
                      <Title order={4}>Upload student roster</Title>
                      <Text size="sm" c="dimmed">Choose the class type and an Excel roster (.xls or .xlsx). The spreadsheet must include student names, usernames/emails, and class groups.</Text>
                      <Group align="end" grow>
                        <Select label="Class type" data={[{ value: 'tut', label: 'Tutorial (TUT)' }, { value: 'lab', label: 'Laboratory (LAB)' }]} value={classType} onChange={(value) => { if (value === 'tut' || value === 'lab') { setClassType(value); setUploadResult(null); } }} allowDeselect={false} />
                        <FileInput label="Excel roster" placeholder="Select .xls or .xlsx file" accept=".xls,.xlsx" value={file} onChange={setFile} clearable />
                        <Button loading={uploading} disabled={!file || !courseInstanceId} onClick={() => void upload()}>Upload and assign students</Button>
                      </Group>
                      <Text size="xs" c="dimmed">Import target: {selectedAssignment.course_code} · {selectedAssignment.academic_year} · {selectedAssignment.semester}. Students must already have Akela accounts.</Text>
                    </Stack>
                  </Card>

              {uploadResult && (
                <Alert color={uploadResult.not_found.length || uploadResult.duplicate_emails.length ? 'yellow' : 'green'} title="Roster import complete">
                  <Stack gap="xs">
                    <Text>Assigned {uploadResult.assigned} student(s). Class groups: {uploadResult.class_groups.join(', ')}.</Text>
                    {uploadResult.not_found.length > 0 && <Text size="sm">Skipped {uploadResult.not_found.length} row(s): {uploadResult.not_found.slice(0, 12).map((row) => `${row.email} (${row.reason})`).join('; ')}{uploadResult.not_found.length > 12 ? '…' : ''}</Text>}
                    {uploadResult.duplicate_emails.length > 0 && <Text size="sm">Duplicate email rows skipped: {uploadResult.duplicate_emails.join(', ')}</Text>}
                  </Stack>
                </Alert>
              )}

              <Card withBorder padding="lg" radius="md">
                <Stack>
                  <Group justify="space-between">
                    <Title order={4}>Class groups</Title>
                    <Text size="sm" c="dimmed">{selectedAssignment.course_code} · {selectedAssignment.academic_year} · {selectedAssignment.semester}</Text>
                  </Group>
                  <Group grow>
                    <Select
                      label="Filter by class group"
                      data={classGroupOptions}
                      value={classGroupFilter}
                      onChange={(value) => setClassGroupFilter(value ?? 'all')}
                      searchable
                    />
                    <Select
                      label="Filter by class type"
                      data={[
                        { value: 'all', label: 'All class types' },
                        { value: 'tut', label: 'Tutorial (TUT)' },
                        { value: 'lab', label: 'Laboratory (LAB)' },
                      ]}
                      value={classTypeFilter}
                      onChange={(value) => {
                        if (value === 'all' || value === 'tut' || value === 'lab') setClassTypeFilter(value);
                      }}
                      allowDeselect={false}
                    />
                  </Group>
                  {classesQuery.isLoading || rosterQuery.isLoading ? <Loader size="sm" /> : classesQuery.isError ? (
                    <Alert color="red" title="Could not load classes">{errorMessage(classesQuery.error)}</Alert>
                  ) : rosterQuery.isError ? (
                    <Alert color="red" title="Could not load student counts">{errorMessage(rosterQuery.error)}</Alert>
                  ) : (classesQuery.data ?? []).length === 0 ? (
                    <Text c="dimmed">No class groups have been imported for this course instance.</Text>
                  ) : filteredClasses.length === 0 ? (
                    <Text c="dimmed">No class groups match the selected filters.</Text>
                  ) : (
                    <Table.ScrollContainer minWidth={760}>
                      <Table striped highlightOnHover>
                        <Table.Thead><Table.Tr><Table.Th>Course Code</Table.Th><Table.Th>Class Group</Table.Th><Table.Th>Class Type</Table.Th><Table.Th>Student Count</Table.Th><Table.Th>Actions</Table.Th></Table.Tr></Table.Thead>
                        <Table.Tbody>{filteredClasses.map((class_) => {
                          const studentCount = (rosterQuery.data ?? []).filter((student) => student.class_id === class_.id).length;
                          return <Table.Tr key={class_.id}>
                            <Table.Td>{selectedAssignment.course_code}</Table.Td>
                            <Table.Td>{class_.class_group}</Table.Td>
                            <Table.Td><Badge variant="light" color={class_.class_type === 'tut' ? 'blue' : 'teal'}>{class_.class_type.toUpperCase()}</Badge></Table.Td>
                            <Table.Td>{studentCount}</Table.Td>
                            <Table.Td><Group gap="sm" wrap="nowrap">
                              <Button variant="subtle" size="sm" onClick={() => setManagedClass(class_)}>Manage Class</Button>
                              <ActionIcon variant="subtle" color="red" aria-label={`Delete ${class_.class_group} ${class_.class_type} class`} onClick={() => void deleteClass(class_)}><IconTrash size={18} /></ActionIcon>
                            </Group></Table.Td>
                          </Table.Tr>;
                        })}</Table.Tbody>
                      </Table>
                    </Table.ScrollContainer>
                  )}
                </Stack>
              </Card>
              <Modal opened={!!managedClass} onClose={() => setManagedClass(null)} title={managedClass ? `Manage ${managedClass.class_type.toUpperCase()} ${managedClass.class_group}` : 'Manage class'} size="lg" centered>
                <Stack>
                  <Group justify="space-between">
                    <Text c="dimmed">Students assigned to this class group</Text>
                    <Group>
                      <Badge variant="light">{managedStudents.length} students</Badge>
                      <Button leftSection={<IconUserPlus size={16} />} onClick={() => setAddStudentOpen(true)}>Add student</Button>
                    </Group>
                  </Group>
                  {managedStudents.length === 0 ? <Text c="dimmed">No students are currently assigned to this class group.</Text> : (
                      <Table.ScrollContainer minWidth={680} mah={420} type="native">
                      <Table striped highlightOnHover stickyHeader>
                        <Table.Thead><Table.Tr><Table.Th>Student</Table.Th><Table.Th>Email</Table.Th><Table.Th>Actions</Table.Th></Table.Tr></Table.Thead>
                        <Table.Tbody>{managedStudents.map((student) => <Table.Tr key={student.enrolment_id}><Table.Td>{student.name || '—'}</Table.Td><Table.Td>{student.email}</Table.Td><Table.Td><Group gap="xs" wrap="nowrap"><Button variant="light" size="xs" leftSection={<IconArrowsRightLeft size={14} />} onClick={() => { setMovingStudent(student); setMoveTargetClassId(null); }}>Move</Button><ActionIcon variant="subtle" color="red" aria-label={`Remove ${student.name || student.email} from class`} onClick={() => void removeStudent(student)}><IconUserMinus size={18} /></ActionIcon></Group></Table.Td></Table.Tr>)}</Table.Tbody>
                      </Table>
                    </Table.ScrollContainer>
                  )}
                </Stack>
              </Modal>
              <Modal opened={addStudentOpen} onClose={() => { setAddStudentOpen(false); setStudentSearch(''); }} title="Add student to class" centered>
                <Stack>
                  <TextInput label="Search students" placeholder="Name or email" leftSection={<IconSearch size={16} />} value={studentSearch} onChange={(event) => setStudentSearch(event.currentTarget.value)} />
                  {candidatesQuery.isLoading ? <Loader size="sm" /> : candidatesQuery.isError ? <Alert color="red">{errorMessage(candidatesQuery.error)}</Alert> : (candidatesQuery.data ?? []).length === 0 ? <Text c="dimmed">No FTT student profiles found.</Text> : (
                    <Table.ScrollContainer minWidth={440} mah={320} type="native"><Table highlightOnHover><Table.Thead><Table.Tr><Table.Th>Student</Table.Th><Table.Th>Email</Table.Th><Table.Th /></Table.Tr></Table.Thead><Table.Tbody>{candidatesQuery.data?.map((candidate) => <Table.Tr key={candidate.student_id}><Table.Td>{candidate.name || '—'}</Table.Td><Table.Td>{candidate.email}</Table.Td><Table.Td><Button size="xs" disabled={candidate.enrolled} onClick={() => void addStudent(candidate.student_id)}>{candidate.enrolled ? 'Enrolled' : 'Add'}</Button></Table.Td></Table.Tr>)}</Table.Tbody></Table></Table.ScrollContainer>
                  )}
                </Stack>
              </Modal>
              <Modal opened={!!movingStudent} onClose={() => setMovingStudent(null)} title="Move student" centered>
                <Stack>
                  <Text size="sm">Move {movingStudent?.name || movingStudent?.email} to another {managedClass?.class_type.toUpperCase()} class.</Text>
                  <Select label="Destination class" placeholder="Choose a class group" searchable data={(classesQuery.data ?? []).filter((class_) => class_.class_type === managedClass?.class_type && class_.id !== managedClass?.id).map((class_) => ({ value: String(class_.id), label: class_.class_group }))} value={moveTargetClassId} onChange={setMoveTargetClassId} />
                  <Group justify="flex-end"><Button variant="default" onClick={() => setMovingStudent(null)}>Cancel</Button><Button disabled={!moveTargetClassId} onClick={() => void moveStudent()}>Move student</Button></Group>
                </Stack>
              </Modal>
                </>
              ) : (
                <Alert color="blue" title="Select a course instance">Choose a course instance above to view its roster or upload a spreadsheet.</Alert>
              )}
            </>
          )}
        </Stack>
      </DashboardLayout>
    </ProtectedRoute>
  );
}
