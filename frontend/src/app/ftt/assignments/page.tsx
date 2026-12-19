'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Badge, Card, Loader, Modal, Select, Stack, Table, Text, TextInput, Title } from '@mantine/core';
import { IconUsers } from '@tabler/icons-react';
import { DashboardLayout } from '@/components/common/DashboardLayout';
import { ProtectedRoute } from '@/components/common/ProtectedRoute';
import { useAuth } from '@/contexts/AuthContext';
import { CourseInstanceRole, UserRole } from '@/types/user.types';
import api from '@/services/api.service';

type AssignedClass = {
  id: number;
  class_type: 'tut' | 'lab';
  class_group: string;
  students: Array<{ student_id: number; name: string | null; email: string }>;
};

export default function FttAssignmentsPage() {
  const { user, selectedCourseAssignment } = useAuth();
  const assignment = user?.role === UserRole.STAFF &&
    [CourseInstanceRole.TUTOR, CourseInstanceRole.TA, CourseInstanceRole.LAB_TECH].includes(selectedCourseAssignment?.course_role as CourseInstanceRole)
    ? selectedCourseAssignment : null;
  const instanceId = assignment?.course_instance_id;
  const [courseFilter, setCourseFilter] = useState<string | null>('all');
  const [typeFilter, setTypeFilter] = useState<string | null>('all');
  const [studentSearch, setStudentSearch] = useState('');
  const [selectedClass, setSelectedClass] = useState<AssignedClass | null>(null);

  const classesQuery = useQuery({
    queryKey: ['ftt', 'assigned-classes', instanceId],
    enabled: !!instanceId,
    queryFn: async () => (await api.get<AssignedClass[]>('/classes/assigned', { params: { course_instance_id: instanceId } })).data,
  });
  const classes = classesQuery.data ?? [];
  const courseOptions = [...new Set(classes.map(item => item.class_group))].sort();
  const visibleClasses = classes.filter(item =>
    (courseFilter === 'all' || item.class_group === courseFilter) &&
    (typeFilter === 'all' || item.class_type === typeFilter),
  );
  const visibleStudents = useMemo(() => (selectedClass?.students ?? []).filter(student => {
    const term = studentSearch.trim().toLowerCase();
    return !term || `${student.name ?? ''} ${student.email}`.toLowerCase().includes(term);
  }), [selectedClass, studentSearch]);

  return <ProtectedRoute requiredRole={UserRole.STAFF}><DashboardLayout><Stack gap="lg">
    <div><Title order={2}>Class Assignment</Title><Text c="dimmed" mt="xs">View the classes assigned to you and their student rosters.</Text></div>
    {!assignment ? <Alert color="red" title="Tutor or TA course role required">Select an assigned tutor or TA course offering from the navigation bar.</Alert> : <>
      <Card withBorder><Stack><Text fw={600}>Filter Classes</Text><Select label="Course Code" data={[{value:'all',label:'All course codes'}, ...courseOptions.map(value => ({value,label:value}))]} value={courseFilter} onChange={value => setCourseFilter(value ?? 'all')}/><Select label="Class Type" data={[{value:'all',label:'All class types'},{value:'tut',label:'Tutorial'},{value:'lab',label:'Lab'}]} value={typeFilter} onChange={value => setTypeFilter(value ?? 'all')}/></Stack></Card>
      {classesQuery.isLoading ? <Loader /> : classesQuery.isError ? <Alert color="red">Could not load your class assignments.</Alert> : visibleClasses.length === 0 ? <Card withBorder><Text c="dimmed">No assigned classes found for this course offering.</Text></Card> : <Card withBorder padding={0}>
        <Table.ScrollContainer minWidth={700}><Table striped highlightOnHover><Table.Thead><Table.Tr><Table.Th>Course Code</Table.Th><Table.Th>Class Group</Table.Th><Table.Th>Class Type</Table.Th><Table.Th>Student Count</Table.Th><Table.Th>Actions</Table.Th></Table.Tr></Table.Thead><Table.Tbody>
          {visibleClasses.map(item => <Table.Tr key={item.id}><Table.Td>{assignment.course_code}</Table.Td><Table.Td>{item.class_group}</Table.Td><Table.Td><Badge variant="light">{item.class_type.toUpperCase()}</Badge></Table.Td><Table.Td>{item.students.length}</Table.Td><Table.Td><Text component="button" c="blue" style={{ border: 0, background: 'none', padding: 0, cursor: 'pointer', font: 'inherit', color: 'var(--mantine-color-blue-6)' }} onClick={() => {setSelectedClass(item);setStudentSearch('');}}>View Students</Text></Table.Td></Table.Tr>)}
        </Table.Tbody></Table></Table.ScrollContainer>
      </Card>}
    </>}
    <Modal opened={selectedClass !== null} onClose={() => setSelectedClass(null)} title={`Student Roster: ${assignment?.course_code ?? ''} - ${selectedClass?.class_group ?? ''}`} size="lg">
      {selectedClass && <Stack><TextInput placeholder="Search students in this class" leftSection={<IconUsers size={16}/>} value={studentSearch} onChange={event => setStudentSearch(event.currentTarget.value)}/>
        {visibleStudents.length === 0 ? <Text c="dimmed">No matching students found.</Text> : visibleStudents.map(student => <Text key={student.student_id} py="sm" style={{ borderBottom: '1px solid var(--mantine-color-gray-3)' }}>{student.name ? `${student.name} (${student.email})` : student.email}</Text>)}
      </Stack>}
    </Modal>
  </Stack></DashboardLayout></ProtectedRoute>;
}
