'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Button,
  Card,
  Group,
  Loader,
  Modal,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { DashboardLayout } from '@/components/common/DashboardLayout';
import { ProtectedRoute } from '@/components/common/ProtectedRoute';
import api from '@/services/api.service';
import { API_ENDPOINTS } from '@/config/api.config';
import { queryKeys } from '@/services/query-keys';
import { UserRole } from '@/types/user.types';
import type {
  CourseCreate,
  CourseInstanceCreate,
  CourseInstanceOption,
  CourseRecord,
} from '@/types/course.types';

function getErrorMessage(error: unknown): string {
  const detail = (error as { response?: { data?: { detail?: unknown } } })
    ?.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail.map((item) =>
      item && typeof item === 'object' && 'msg' in item
        ? String((item as { msg: unknown }).msg)
        : String(item),
    ).join(', ');
  }
  return 'The request could not be completed.';
}

export default function CoursesAdminPage() {
  const queryClient = useQueryClient();
  const [courseCode, setCourseCode] = useState('');
  const [courseName, setCourseName] = useState('');
  const [instanceCourseId, setInstanceCourseId] = useState<string | null>(null);
  const [academicYear, setAcademicYear] = useState('');
  const [semester, setSemester] = useState('');
  const [savingCourse, setSavingCourse] = useState(false);
  const [savingInstance, setSavingInstance] = useState(false);
  const [editingCourse, setEditingCourse] = useState<CourseRecord | null>(null);
  const [editCourseCode, setEditCourseCode] = useState('');
  const [editCourseName, setEditCourseName] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editingInstance, setEditingInstance] = useState<CourseInstanceOption | null>(null);
  const [editInstanceCourseId, setEditInstanceCourseId] = useState<string | null>(null);
  const [editInstanceYear, setEditInstanceYear] = useState('');
  const [editInstanceSemester, setEditInstanceSemester] = useState('');
  const [editInstanceStatus, setEditInstanceStatus] = useState<string | null>('active');
  const [savingInstanceEdit, setSavingInstanceEdit] = useState(false);

  const coursesQuery = useQuery({
    queryKey: queryKeys.courses,
    queryFn: async () => (await api.get(API_ENDPOINTS.COURSES.BASE)).data as CourseRecord[],
  });
  const instancesQuery = useQuery({
    queryKey: queryKeys.courseInstances,
    queryFn: async () =>
      (await api.get(API_ENDPOINTS.COURSE_INSTANCES.BASE)).data as CourseInstanceOption[],
  });

  const courses = coursesQuery.data ?? [];
  const instances = instancesQuery.data ?? [];
  const courseOptions = courses.map((course) => ({
    value: String(course.id),
    label: `${course.course_code} — ${course.course_name}`,
  }));

  const createCourse = async () => {
    const payload: CourseCreate = {
      course_code: courseCode.trim(),
      course_name: courseName.trim(),
    };
    if (!payload.course_code || !payload.course_name) return;

    setSavingCourse(true);
    try {
      await api.post(API_ENDPOINTS.COURSES.BASE, payload);
      notifications.show({ color: 'green', message: 'Course created.' });
      setCourseCode('');
      setCourseName('');
      await queryClient.invalidateQueries({ queryKey: queryKeys.courses });
    } catch (error) {
      notifications.show({ color: 'red', message: getErrorMessage(error) });
    } finally {
      setSavingCourse(false);
    }
  };

  const createInstance = async () => {
    if (!instanceCourseId || !academicYear.trim() || !semester.trim()) return;
    const payload: CourseInstanceCreate = {
      course_id: Number(instanceCourseId),
      academic_year: academicYear.trim(),
      semester: semester.trim(),
    };

    setSavingInstance(true);
    try {
      await api.post(API_ENDPOINTS.COURSE_INSTANCES.BASE, payload);
      notifications.show({ color: 'green', message: 'Course instance created.' });
      setAcademicYear('');
      setSemester('');
      await queryClient.invalidateQueries({ queryKey: queryKeys.courseInstances });
    } catch (error) {
      notifications.show({ color: 'red', message: getErrorMessage(error) });
    } finally {
      setSavingInstance(false);
    }
  };

  const saveCourseEdit = async () => {
    if (!editingCourse || !editCourseCode.trim() || !editCourseName.trim()) return;
    setSavingEdit(true);
    try {
      await api.patch(`${API_ENDPOINTS.COURSES.BASE}/${editingCourse.id}`, {
        course_code: editCourseCode.trim(),
        course_name: editCourseName.trim(),
      });
      notifications.show({ color: 'green', message: 'Course information updated.' });
      setEditingCourse(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.courses }),
        queryClient.invalidateQueries({ queryKey: queryKeys.courseInstances }),
      ]);
    } catch (error) {
      notifications.show({ color: 'red', message: getErrorMessage(error) });
    } finally {
      setSavingEdit(false);
    }
  };

  const removeCourse = async (course: CourseRecord) => {
    if (!window.confirm(`Delete course ${course.course_code} — ${course.course_name}?`)) return;
    try {
      await api.delete(API_ENDPOINTS.COURSES.DETAIL(course.id));
      notifications.show({ color: 'green', message: 'Course deleted.' });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.courses }),
        queryClient.invalidateQueries({ queryKey: queryKeys.courseInstances }),
      ]);
    } catch (error) { notifications.show({ color: 'red', message: getErrorMessage(error) }); }
  };

  const saveInstanceEdit = async () => {
    if (!editingInstance || !editInstanceCourseId || !editInstanceYear.trim() || !editInstanceSemester.trim() || !editInstanceStatus) return;
    setSavingInstanceEdit(true);
    try {
      await api.patch(API_ENDPOINTS.COURSE_INSTANCES.DETAIL(editingInstance.id), {
        course_id: Number(editInstanceCourseId), academic_year: editInstanceYear.trim(),
        semester: editInstanceSemester.trim(), status: editInstanceStatus,
      });
      notifications.show({ color: 'green', message: 'Course instance updated.' });
      setEditingInstance(null);
      await queryClient.invalidateQueries({ queryKey: queryKeys.courseInstances });
    } catch (error) { notifications.show({ color: 'red', message: getErrorMessage(error) }); }
    finally { setSavingInstanceEdit(false); }
  };

  const removeInstance = async (instance: CourseInstanceOption) => {
    if (!window.confirm(`Delete ${instance.course_code} ${instance.academic_year} ${instance.semester}?`)) return;
    try {
      await api.delete(API_ENDPOINTS.COURSE_INSTANCES.DETAIL(instance.id));
      notifications.show({ color: 'green', message: 'Course instance deleted.' });
      await queryClient.invalidateQueries({ queryKey: queryKeys.courseInstances });
    } catch (error) { notifications.show({ color: 'red', message: getErrorMessage(error) }); }
  };

  return (
    <ProtectedRoute requiredRole={UserRole.ADMIN}>
      <DashboardLayout>
        <Stack gap="lg">
          <div>
            <Title order={2}>Course Management</Title>
            <Text c="dimmed" mt="xs">
              Create courses and their academic-year/semester instances.
            </Text>
          </div>

          <Card withBorder padding="lg" radius="md">
            <Stack>
              <Title order={4}>Create course</Title>
              <TextInput label="Course code" value={courseCode} onChange={(event) => setCourseCode(event.currentTarget.value)} maxLength={100} required />
              <TextInput label="Course name" value={courseName} onChange={(event) => setCourseName(event.currentTarget.value)} maxLength={255} required />
              <Group justify="flex-end">
                <Button loading={savingCourse} onClick={createCourse} disabled={!courseCode.trim() || !courseName.trim()}>
                  Create course
                </Button>
              </Group>
            </Stack>
          </Card>

          <Card withBorder padding="lg" radius="md">
            <Stack>
              <Title order={4}>Existing courses</Title>
              {coursesQuery.isLoading ? <Loader size="sm" /> : coursesQuery.isError ? (
                <Alert color="red" title="Could not load courses">{getErrorMessage(coursesQuery.error)}</Alert>
              ) : courses.length === 0 ? (
                <Text c="dimmed">No courses have been created.</Text>
              ) : (
                <Table striped highlightOnHover>
                  <Table.Thead><Table.Tr><Table.Th>Course code</Table.Th><Table.Th>Course name</Table.Th><Table.Th>Actions</Table.Th></Table.Tr></Table.Thead>
                  <Table.Tbody>{courses.map((course) => (
                    <Table.Tr key={course.id}>
                      <Table.Td>{course.course_code}</Table.Td>
                      <Table.Td>{course.course_name}</Table.Td>
                      <Table.Td><Group gap="xs"><Button variant="light" size="xs" onClick={() => {
                        setEditingCourse(course);
                        setEditCourseCode(course.course_code);
                        setEditCourseName(course.course_name);
                      }}>Edit</Button><Button color="red" variant="light" size="xs" onClick={() => void removeCourse(course)}>Delete</Button></Group></Table.Td>
                    </Table.Tr>
                  ))}</Table.Tbody>
                </Table>
              )}
            </Stack>
          </Card>

          <Card withBorder padding="lg" radius="md">
            <Stack>
              <Title order={4}>Create course instance</Title>
              {coursesQuery.isLoading ? <Loader size="sm" /> : coursesQuery.isError ? (
                <Alert color="red" title="Could not load courses">{getErrorMessage(coursesQuery.error)}</Alert>
              ) : courses.length === 0 ? (
                <Text c="dimmed">Create a course before adding an course instance.</Text>
              ) : (
                <>
                  <Select label="Course" placeholder="Select a course" searchable data={courseOptions} value={instanceCourseId} onChange={setInstanceCourseId} required />
                  <TextInput label="Academic year" placeholder="AY25/26" value={academicYear} onChange={(event) => setAcademicYear(event.currentTarget.value)} maxLength={20} required />
                  <TextInput label="Semester" placeholder="SEM 1" value={semester} onChange={(event) => setSemester(event.currentTarget.value)} maxLength={20} required />
                  <Group justify="flex-end">
                    <Button loading={savingInstance} onClick={createInstance} disabled={!instanceCourseId || !academicYear.trim() || !semester.trim()}>
                      Create instance
                    </Button>
                  </Group>
                </>
              )}
            </Stack>
          </Card>
          <Modal opened={editingCourse !== null} onClose={() => setEditingCourse(null)} title="Edit course information" centered>
            <Stack>
              <TextInput label="Course code" value={editCourseCode} onChange={(event) => setEditCourseCode(event.currentTarget.value)} maxLength={100} required />
              <TextInput label="Course name" value={editCourseName} onChange={(event) => setEditCourseName(event.currentTarget.value)} maxLength={255} required />
              <Group justify="flex-end">
                <Button variant="default" onClick={() => setEditingCourse(null)}>Cancel</Button>
                <Button loading={savingEdit} disabled={!editCourseCode.trim() || !editCourseName.trim()} onClick={() => void saveCourseEdit()}>Save changes</Button>
              </Group>
            </Stack>
          </Modal>
          <Modal opened={editingInstance !== null} onClose={() => setEditingInstance(null)} title="Edit course instance" centered>
            <Stack>
              <Select label="Course" data={courseOptions} value={editInstanceCourseId} onChange={setEditInstanceCourseId} searchable required />
              <TextInput label="Academic year" value={editInstanceYear} onChange={(event) => setEditInstanceYear(event.currentTarget.value)} maxLength={20} required />
              <TextInput label="Semester" value={editInstanceSemester} onChange={(event) => setEditInstanceSemester(event.currentTarget.value)} maxLength={20} required />
              <Select label="Status" data={[{ value: 'active', label: 'Active' }, { value: 'completed', label: 'Completed' }, { value: 'cancelled', label: 'Cancelled' }]} value={editInstanceStatus} onChange={setEditInstanceStatus} required />
              <Group justify="flex-end"><Button variant="default" onClick={() => setEditingInstance(null)}>Cancel</Button><Button loading={savingInstanceEdit} disabled={!editInstanceCourseId || !editInstanceYear.trim() || !editInstanceSemester.trim() || !editInstanceStatus} onClick={() => void saveInstanceEdit()}>Save changes</Button></Group>
            </Stack>
          </Modal>

          <Card withBorder padding="lg" radius="md">
            <Stack>
              <Title order={4}>Existing course instances</Title>
              {instancesQuery.isLoading ? <Loader size="sm" /> : instancesQuery.isError ? (
                <Alert color="red" title="Could not load course instances">{getErrorMessage(instancesQuery.error)}</Alert>
              ) : instances.length === 0 ? (
                <Text c="dimmed">No course instances have been created.</Text>
              ) : (
                <Table.ScrollContainer minWidth={600}>
                  <Table striped highlightOnHover>
                    <Table.Thead><Table.Tr><Table.Th>Course</Table.Th><Table.Th>Academic year</Table.Th><Table.Th>Semester</Table.Th><Table.Th>Status</Table.Th><Table.Th>Actions</Table.Th></Table.Tr></Table.Thead>
                    <Table.Tbody>
                      {instances.map((instance) => (
                        <Table.Tr key={instance.id}>
                          <Table.Td>{instance.course_code} — {instance.course_name}</Table.Td>
                          <Table.Td>{instance.academic_year}</Table.Td>
                          <Table.Td>{instance.semester}</Table.Td>
                          <Table.Td>{instance.status}</Table.Td>
                          <Table.Td><Group gap="xs"><Button size="xs" variant="light" onClick={() => {
                            setEditingInstance(instance); setEditInstanceCourseId(String(instance.course_id));
                            setEditInstanceYear(instance.academic_year); setEditInstanceSemester(instance.semester);
                            setEditInstanceStatus(instance.status);
                          }}>Edit</Button><Button size="xs" color="red" variant="light" onClick={() => void removeInstance(instance)}>Delete</Button></Group></Table.Td>
                        </Table.Tr>
                      ))}
                    </Table.Tbody>
                  </Table>
                </Table.ScrollContainer>
              )}
            </Stack>
          </Card>
        </Stack>
      </DashboardLayout>
    </ProtectedRoute>
  );
}
