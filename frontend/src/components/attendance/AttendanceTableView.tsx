'use client';

import { useQuery } from '@tanstack/react-query';
import { Alert, Card, Group, Loader, Stack, Table, Text } from '@mantine/core';
import { IconAlertCircle } from '@tabler/icons-react';
import { attendanceService } from '@/services/attendance.service';
import { queryKeys } from '@/services/query-keys';
import { Pager, usePagedRows } from '@/components/common/Pager';
import { apiErrorDetail } from '@/components/leaderboard/shared';
import { formatSessionDate } from './attendance-format';

/** One group's published weeks, a ✓/✗ per student per week, and their percentage (as the Leaderboard tables). */
export function AttendanceTableView({ classGroup }: { classGroup: string }) {
  const tableQuery = useQuery({
    queryKey: queryKeys.attendanceTable(classGroup),
    queryFn: () => attendanceService.getTable(classGroup),
    placeholderData: (prev) => prev,
  });
  const table = tableQuery.data;
  const rows = table?.rows ?? [];
  const paged = usePagedRows(rows, classGroup);

  if (tableQuery.isLoading) return <Group justify="center" py="xl"><Loader /></Group>;
  if (tableQuery.error) {
    return (
      <Alert icon={<IconAlertCircle size={16} />} color="red" title="Failed to load attendance">
        {apiErrorDetail(tableQuery.error, 'Could not load the attendance table.')}
      </Alert>
    );
  }
  if (!table || table.rows.length === 0) return <Text c="dimmed" ta="center" py="xl">No students in {classGroup}.</Text>;

  return (
    <Stack gap="md">
      <Text c="dimmed" size="sm">
        Published weeks only. Attendance = weeks present ÷ {table.sessions.length} published {table.sessions.length === 1 ? 'week' : 'weeks'} for {classGroup}.
      </Text>
      <Card withBorder padding="0" style={{ opacity: tableQuery.isFetching ? 0.6 : 1, overflowX: 'auto' }}>
        <Table striped highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Student</Table.Th>
              {table.sessions.map((s) => (
                <Table.Th key={s.id} ta="center" title={[s.title, formatSessionDate(s.session_date)].filter(Boolean).join(' · ')}>
                  W{s.week}
                </Table.Th>
              ))}
              <Table.Th ta="right">Attendance</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {paged.visible.map((r) => (
              <Table.Tr key={r.user_id}>
                <Table.Td>
                  <Text fw={600} size="sm">{r.name || r.email}</Text>
                  {r.name && <Text size="xs" c="dimmed">{r.email}</Text>}
                </Table.Td>
                {r.present.map((p, i) => (
                  <Table.Td key={table.sessions[i].id} ta="center">
                    {p ? <Text c="green" fw={700} span>✓</Text> : <Text c="red" span>✗</Text>}
                  </Table.Td>
                ))}
                <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                  <Text fw={700} size="sm" span>{r.attended}/{r.total}</Text>
                  <Text c="dimmed" size="sm" span> ({r.percent}%)</Text>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Card>
      <Pager paged={paged} />
    </Stack>
  );
}
