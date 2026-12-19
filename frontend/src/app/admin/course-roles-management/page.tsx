'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Badge,
  Button,
  Card,
  Group,
  Loader,
  Select,
  Stack,
  Table,
  Text,
  Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { DashboardLayout } from '@/components/common/DashboardLayout';
import { ProtectedRoute } from '@/components/common/ProtectedRoute';
import api from '@/services/api.service';
import { queryKeys } from '@/services/query-keys';
import { CourseInstanceRole, UserRole } from '@/types/user.types';
import { API_ENDPOINTS } from '@/config/api.config';
import type { CourseInstanceOption } from '@/types/course.types';

type AssignmentStatus = 'active' | 'completed' | 'revoked';

type StaffUser = {
  id: number;
  email: string;
  role: UserRole;
  is_active: boolean | number;
};

type CourseStaffAssignment = {
  id: number;
  user_id: number;
  course_instance_id: number;
  course_role: CourseInstanceRole;
  status: AssignmentStatus;
  is_deleted: number;
  created_at: string;
  updated_at: string;
};

const COURSE_ROLE_OPTIONS = [
  { value: CourseInstanceRole.COURSE_COORDINATOR, label: 'Course Coordinator' },
  { value: CourseInstanceRole.TUTOR, label: 'Tutor' },
  { value: CourseInstanceRole.TA, label: 'Teaching Assistant (TA)' },
  { value: CourseInstanceRole.LAB_TECH, label: 'Lab Technician' },
];

const STATUS_OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'completed', label: 'Completed' },
  { value: 'revoked', label: 'Revoked' },
];

function getErrorMessage(error: unknown): string {
  const detail = (error as {
    response?: { data?: { detail?: unknown } };
  })?.response?.data?.detail;

  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item) =>
        item && typeof item === 'object' && 'msg' in item
          ? String((item as { msg: unknown }).msg)
          : String(item),
      )
      .join(', ');
  }
  return 'The request could not be completed.';
}

export default function CourseInstanceRolesManagementPage() {
  const queryClient = useQueryClient();
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [selectedAcademicYear, setSelectedAcademicYear] = useState<string | null>(null);
  const [selectedSemester, setSelectedSemester] = useState<string | null>(null);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [selectedRole, setSelectedRole] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const courseInstancesQuery = useQuery({
    queryKey: queryKeys.courseInstances,
    queryFn: async () =>
      (await api.get(API_ENDPOINTS.COURSE_INSTANCES.BASE)).data as CourseInstanceOption[],
  });

  const courseInstances = courseInstancesQuery.data ?? [];
  const courseOptions = Array.from(
    new Map(
      courseInstances.map((instance) => [
        String(instance.course_id),
        {
          value: String(instance.course_id),
          label: `${instance.course_code} — ${instance.course_name}`,
        },
      ]),
    ).values(),
  );

  const academicYearOptions = Array.from(
    new Set(
      courseInstances
        .filter((instance) => String(instance.course_id) === selectedCourseId)
        .map((instance) => instance.academic_year),
    ),
  ).map((year) => ({ value: year, label: year }));

  const semesterOptions = Array.from(
    new Set(
      courseInstances
        .filter(
          (instance) =>
            String(instance.course_id) === selectedCourseId &&
            instance.academic_year === selectedAcademicYear,
        )
        .map((instance) => instance.semester),
    ),
  ).map((semester) => ({ value: semester, label: semester }));

  const selectedInstance = courseInstances.find(
    (instance) =>
      String(instance.course_id) === selectedCourseId &&
      instance.academic_year === selectedAcademicYear &&
      instance.semester === selectedSemester,
  );
  const courseInstanceId = selectedInstance?.id ?? null;

  const staffQuery = useQuery({
    queryKey: queryKeys.users,
    queryFn: async () => (await api.get('/users')).data as StaffUser[],
  });

  const staffOptions = (staffQuery.data ?? [])
    .filter((person) => person.role === UserRole.STAFF && Boolean(person.is_active))
    .map((person) => ({ value: String(person.id), label: person.email }));

  const staffById = new Map((staffQuery.data ?? []).map((person) => [person.id, person]));

  const assignmentQuery = useQuery({
    queryKey: queryKeys.courseStaffAssignments(courseInstanceId),
    queryFn: async () => {
      const response = await api.get(API_ENDPOINTS.COURSE_STAFF_ASSIGNMENTS.BASE, {
        params: { course_instance_id: courseInstanceId, include_deleted: true },
      });
      return response.data as CourseStaffAssignment[];
    },
    enabled: courseInstanceId !== null,
  });

  const refreshAssignments = async () => {
    await queryClient.invalidateQueries({
      queryKey: queryKeys.courseStaffAssignments(courseInstanceId),
    });
    await queryClient.invalidateQueries({ queryKey: queryKeys.users });
  };

  const handleCreate = async () => {
    if (!courseInstanceId || !selectedUserId || !selectedRole) {
      notifications.show({
        color: 'red',
        message: 'Select a course instance, staff member, and course role.',
      });
      return;
    }

    setSaving(true);
    
    try {
      await api.post(API_ENDPOINTS.COURSE_STAFF_ASSIGNMENTS.BASE, {
        user_id: Number(selectedUserId),
        course_instance_id: courseInstanceId,
        course_role: selectedRole,
      });
      notifications.show({ color: 'green', message: 'Course role assigned.' });
      setSelectedUserId(null);
      await refreshAssignments();
    } catch (error) {
      notifications.show({ color: 'red', message: getErrorMessage(error) });
    } finally {
      setSaving(false);
    }
  };

  const handlePatch = async (
    assignment: CourseStaffAssignment,
    patch: Partial<Pick<CourseStaffAssignment, 'course_role' | 'status' | 'is_deleted'>>,
  ) => {
    try {
      await api.patch(API_ENDPOINTS.COURSE_STAFF_ASSIGNMENTS.DETAIL(assignment.id), patch);
      notifications.show({
        color: 'green',
        message: patch.course_role ? 'Course role changed. A fresh assignment was created.' : 'Assignment updated.',
      });
      await refreshAssignments();
    } catch (error) {
      notifications.show({ color: 'red', message: getErrorMessage(error) });
    }
  };

  const visibleAssignments = (assignmentQuery.data ?? []).filter(
    (assignment) => assignment.is_deleted === 0,
  );
  const deletedAssignments = (assignmentQuery.data ?? []).filter(
    (assignment) => assignment.is_deleted === 1,
  );

  return (
    <ProtectedRoute requiredRole={UserRole.ADMIN}>
      <DashboardLayout>
        <Stack gap="lg">
          <div>
            <Title order={2}>Course Instance Role Management</Title>
            <Text c="dimmed" mt="xs">
              Assign and manage course instance roles for global STAFF users.
            </Text>
          </div>

          <Card withBorder padding="lg" radius="md">
            <Stack>
              <Title order={4}>Select a course instance</Title>
              {courseInstancesQuery.isLoading ? (
                <Loader size="sm" />
              ) : courseInstancesQuery.isError ? (
                <Alert color="red" title="Could not load course instances">
                  {getErrorMessage(courseInstancesQuery.error)}
                </Alert>
              ) : courseInstances.length === 0 ? (
                <Text c="dimmed">No active course instances are available.</Text>
              ) : (
                <>
                  <Select
                    label="Course"
                    placeholder="Choose a course"
                    searchable
                    data={courseOptions}
                    value={selectedCourseId}
                    onChange={(value) => {
                      setSelectedCourseId(value);
                      setSelectedAcademicYear(null);
                      setSelectedSemester(null);
                    }}
                  />
                  <Select
                    label="Academic year"
                    placeholder="Choose an academic year"
                    data={academicYearOptions}
                    value={selectedAcademicYear}
                    disabled={!selectedCourseId}
                    onChange={(value) => {
                      setSelectedAcademicYear(value);
                      setSelectedSemester(null);
                    }}
                  />
                  <Select
                    label="Semester"
                    placeholder="Choose a semester"
                    data={semesterOptions}
                    value={selectedSemester}
                    disabled={!selectedAcademicYear}
                    onChange={setSelectedSemester}
                  />
                  {selectedCourseId && selectedAcademicYear && selectedSemester && !selectedInstance && (
                    <Alert color="yellow" title="Course instance not found">
                      The selected course, academic year, and semester do not match an active instance.
                    </Alert>
                  )}
                </>
              )}
            </Stack>
          </Card>

          {courseInstanceId !== null && (
            <>
              <Card withBorder padding="lg" radius="md">
                <Stack>
                  <Title order={4}>Assign a staff member</Title>
                  {staffQuery.isLoading ? (
                    <Loader size="sm" />
                  ) : staffQuery.isError ? (
                    <Alert color="red" title="Could not load staff">
                      {getErrorMessage(staffQuery.error)}
                    </Alert>
                  ) : (
                    <>
                      <Select
                        label="Staff member"
                        placeholder="Choose a global STAFF user"
                        searchable
                        data={staffOptions}
                        value={selectedUserId}
                        onChange={setSelectedUserId}
                        nothingFoundMessage="No active STAFF users found"
                      />
                      <Select
                        label="Course instance role"
                        placeholder="Choose a course instance role"
                        data={COURSE_ROLE_OPTIONS}
                        value={selectedRole}
                        onChange={setSelectedRole}
                        required
                      />
                      <Group justify="flex-end">
                        <Button loading={saving} onClick={handleCreate}>
                          Assign course instance role
                        </Button>
                      </Group>
                    </>
                  )}
                </Stack>
              </Card>

              <Card withBorder padding="lg" radius="md">
                <Stack>
                  <Group justify="space-between">
                    <Title order={4}>Assignments</Title>
                    {assignmentQuery.isFetching && <Loader size="xs" />}
                  </Group>

                  {assignmentQuery.isError ? (
                    <Alert color="red" title="Could not load assignments">
                      {getErrorMessage(assignmentQuery.error)}
                    </Alert>
                  ) : assignmentQuery.isLoading ? (
                    <Loader size="sm" />
                  ) : visibleAssignments.length === 0 ? (
                    <Text c="dimmed">No assignments found for this course instance.</Text>
                  ) : (
                    <Table.ScrollContainer minWidth={850}>
                      <Table striped highlightOnHover>
                        <Table.Thead>
                          <Table.Tr>
                            <Table.Th>Staff member</Table.Th>
                            <Table.Th>Course instance role</Table.Th>
                            <Table.Th>Status</Table.Th>
                            <Table.Th>Created</Table.Th>
                            <Table.Th>Actions</Table.Th>
                          </Table.Tr>
                        </Table.Thead>
                        <Table.Tbody>
                          {visibleAssignments.map((assignment) => {
                            const staff = staffById.get(assignment.user_id);
                            return (
                              <Table.Tr key={assignment.id}>
                                <Table.Td>{staff?.email ?? `User #${assignment.user_id}`}</Table.Td>
                                <Table.Td>
                                  <Select
                                    aria-label="Change course role"
                                    data={COURSE_ROLE_OPTIONS}
                                    value={assignment.course_role}
                                    onChange={(value) => {
                                      if (value) {
                                        void handlePatch(assignment, {
                                          course_role: value as CourseInstanceRole,
                                        });
                                      }
                                    }}
                                  />
                                </Table.Td>
                                <Table.Td>
                                  <Group gap="xs" wrap="nowrap">
                                    <Badge
                                      color={assignment.status === 'active' ? 'green' : 'gray'}
                                    >
                                      {assignment.status}
                                    </Badge>
                                    <Select
                                      aria-label="Change assignment status"
                                      data={STATUS_OPTIONS}
                                      value={assignment.status}
                                      onChange={(value) => {
                                        if (value) {
                                          void handlePatch(assignment, {
                                            status: value as AssignmentStatus,
                                          });
                                        }
                                      }}
                                    />
                                  </Group>
                                </Table.Td>
                                <Table.Td>
                                  {new Date(assignment.created_at).toLocaleDateString()}
                                </Table.Td>
                                <Table.Td>
                                  <Button
                                    color="red"
                                    variant="light"
                                    size="xs"
                                    onClick={() =>
                                      void handlePatch(assignment, { is_deleted: 1 })
                                    }
                                  >
                                    Delete assignment
                                  </Button>
                                </Table.Td>
                              </Table.Tr>
                            );
                          })}
                        </Table.Tbody>
                      </Table>
                    </Table.ScrollContainer>
                  )}
                </Stack>
              </Card>

              <Card withBorder padding="lg" radius="md">
                <Stack>
                  <Group justify="space-between">
                    <Title order={4}>Deleted assignments</Title>
                    {assignmentQuery.isFetching && <Loader size="xs" />}
                  </Group>
                  {deletedAssignments.length === 0 ? (
                    <Text c="dimmed">No deleted assignments for this course instance.</Text>
                  ) : (
                    <Table.ScrollContainer minWidth={650}>
                      <Table striped highlightOnHover>
                        <Table.Thead>
                          <Table.Tr>
                            <Table.Th>Staff member</Table.Th>
                            <Table.Th>Course role</Table.Th>
                            <Table.Th>Status</Table.Th>
                            <Table.Th>Action</Table.Th>
                          </Table.Tr>
                        </Table.Thead>
                        <Table.Tbody>
                          {deletedAssignments.map((assignment) => (
                            <Table.Tr key={assignment.id}>
                              <Table.Td>
                                {staffById.get(assignment.user_id)?.email ?? `User #${assignment.user_id}`}
                              </Table.Td>
                              <Table.Td>{assignment.course_role}</Table.Td>
                              <Table.Td>{assignment.status}</Table.Td>
                              <Table.Td>
                                <Button
                                  size="xs"
                                  variant="light"
                                  loading={saving}
                                  onClick={() => void handlePatch(assignment, { is_deleted: 0 })}
                                >
                                  Restore
                                </Button>
                              </Table.Td>
                            </Table.Tr>
                          ))}
                        </Table.Tbody>
                      </Table>
                    </Table.ScrollContainer>
                  )}
                </Stack>
              </Card>
            </>
          )}
        </Stack>
      </DashboardLayout>
    </ProtectedRoute>
  );
}
