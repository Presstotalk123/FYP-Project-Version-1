'use client';

import { Fragment, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Group, Loader, Stack, Table, Text, TextInput } from '@mantine/core';
import { IconAlertCircle, IconArrowDown, IconArrowUp, IconArrowsSort, IconDownload, IconSearch } from '@tabler/icons-react';
import { attendanceService } from '@/services/attendance.service';
import { queryKeys } from '@/services/query-keys';
import { Pager, usePagedRows } from '@/components/common/Pager';
import { downloadCsv } from '@/components/common/csv';
import { apiErrorDetail } from '@/components/leaderboard/shared';
import { formatSessionDate } from './attendance-format';
import type { AttendanceTable } from '@/types/attendance.types';

/** One student, with a mark per week column: true/false, or null when their group hasn't published that week. */
interface Row {
  user_id: number;
  name: string | null;
  email: string;
  class_group: string;
  marks: (boolean | null)[];
  attended: number;
  total: number;
  percent: number;
}

/** 'student' | 'group' | 'attendance', or a week column as e.g. 'w3'. */
type SortKey = string;

// The value a column sorts by. null means "empty" and always sorts last.
const sortValue = (r: Row, key: SortKey, weeks: number[]): string | number | null => {
  if (key === 'student') return (r.name || r.email).toLowerCase();
  if (key === 'group') return r.class_group.toLowerCase();
  if (key === 'attendance') return r.percent;
  const mark = r.marks[weeks.indexOf(Number(key.slice(1)))];
  return mark == null ? null : mark ? 1 : 0;
};

/**
 * Published weeks, a ✓/✗ per student per week, and their percentage (as the Leaderboard
 * tables), for one group, or for every group when `classGroup` is '' ("All groups").
 * Search, sorting and the CSV export work as on an assessment's student list.
 */
export function AttendanceTableView({ classGroup }: { classGroup: string }) {
  const allGroups = classGroup === '';
  const tableQuery = useQuery<AttendanceTable[]>({
    queryKey: allGroups ? queryKeys.attendanceAllTables : queryKeys.attendanceTable(classGroup),
    queryFn: async () => (allGroups ? attendanceService.getAllTables() : [await attendanceService.getTable(classGroup)]),
    placeholderData: (prev) => prev,
  });
  const tables = tableQuery.data;

  // Groups publish weeks separately, so "All groups" shows every week any group has published.
  const { weeks, titles, rows } = useMemo(() => {
    const weekSet = new Set<number>();
    const titleByWeek = new Map<number, string>();
    for (const t of tables ?? []) {
      for (const s of t.sessions) {
        weekSet.add(s.week);
        if (!allGroups) titleByWeek.set(s.week, [s.title, formatSessionDate(s.session_date)].filter(Boolean).join(' · '));
      }
    }
    const weekList = Array.from(weekSet).sort((a, b) => a - b);
    const rowList: Row[] = (tables ?? []).flatMap((t) => {
      const index = new Map(t.sessions.map((s, i) => [s.week, i]));
      return t.rows.map((r) => ({
        user_id: r.user_id, name: r.name, email: r.email, class_group: t.class_group,
        marks: weekList.map((w) => (index.has(w) ? r.present[index.get(w)!] : null)),
        attended: r.attended, total: r.total, percent: r.percent,
      }));
    });
    return { weeks: weekList, titles: titleByWeek, rows: rowList };
  }, [tables, allGroups]);

  // Name/email (and group) search and column sort. sort: null = the table's default order.
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' } | null>(null);
  // Click cycle: first direction → opposite → back to the default order. Attendance
  // starts highest-first; every other column starts ascending.
  const toggleSort = (key: SortKey) =>
    setSort((s) => {
      const first = key === 'attendance' ? 'desc' : 'asc';
      if (!s || s.key !== key) return { key, dir: first };
      if (s.dir === first) return { key, dir: first === 'asc' ? 'desc' : 'asc' };
      return null;
    });

  const q = search.trim().toLowerCase();
  const filtered = q
    ? rows.filter((r) =>
        r.email.toLowerCase().includes(q) ||
        (r.name ?? '').toLowerCase().includes(q) ||
        (allGroups && r.class_group.toLowerCase().includes(q)))
    : rows;
  // Empty values always sort last, regardless of direction.
  const sorted =
    sort === null
      ? filtered
      : [...filtered].sort((a, b) => {
          const va = sortValue(a, sort.key, weeks);
          const vb = sortValue(b, sort.key, weeks);
          if (va == null && vb == null) return 0;
          if (va == null) return 1;
          if (vb == null) return -1;
          const cmp =
            typeof va === 'number' && typeof vb === 'number'
              ? va - vb
              : String(va).localeCompare(String(vb), undefined, { numeric: true });
          return sort.dir === 'desc' ? -cmp : cmp;
        });
  const paged = usePagedRows(sorted, `${classGroup}|${q}|${sort?.key ?? ''}|${sort?.dir ?? ''}`);

  const sortHeader = (key: SortKey, label: string, ta?: 'center' | 'right', title?: string) => (
    <Table.Th
      ta={ta}
      title={title}
      style={{ cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }}
      onClick={() => toggleSort(key)}
      aria-sort={sort?.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      <Group gap={4} wrap="nowrap" justify={ta === 'center' ? 'center' : ta === 'right' ? 'flex-end' : 'flex-start'}>
        {label}
        {sort?.key !== key ? (
          <IconArrowsSort size={14} style={{ opacity: 0.5 }} />
        ) : sort.dir === 'desc' ? (
          <IconArrowDown size={14} />
        ) : (
          <IconArrowUp size={14} />
        )}
      </Group>
    </Table.Th>
  );

  // Every matching row (not just this page), in the order shown.
  const exportCsv = () => downloadCsv(
    allGroups ? 'attendance-all-groups.csv' : `attendance-${classGroup}.csv`,
    ['Name', 'Email', 'Class group', ...weeks.map((w) => `W${w}`), 'Attended', 'Total', 'Attendance %'],
    sorted.map((r) => [
      r.name ?? '', r.email, r.class_group,
      ...r.marks.map((m) => (m == null ? '' : m ? 'Present' : 'Absent')),
      r.attended, r.total, r.percent,
    ]),
  );

  if (tableQuery.isLoading) return <Group justify="center" py="xl"><Loader /></Group>;
  if (tableQuery.error) {
    return (
      <Alert icon={<IconAlertCircle size={16} />} color="red" title="Failed to load attendance">
        {apiErrorDetail(tableQuery.error, 'Could not load the attendance table.')}
      </Alert>
    );
  }
  if (rows.length === 0) {
    return <Text c="dimmed" ta="center" py="xl">{allGroups ? 'No students in any group.' : `No students in ${classGroup}.`}</Text>;
  }

  return (
    <Stack gap="md">
      <Text c="dimmed" size="sm">
        {allGroups
          ? 'Published weeks only. Attendance = Weeks Present ÷ the weeks published for the student’s own group; — means their group has not published that week.'
          : `Published weeks only. Attendance = Weeks Present ÷ ${weeks.length} published ${weeks.length === 1 ? 'week' : 'weeks'} for ${classGroup}.`}
      </Text>
      <Group justify="space-between">
        <TextInput
          leftSection={<IconSearch size={14} />}
          placeholder={allGroups ? 'Search name, email or group…' : 'Search name or email…'}
          value={search}
          onChange={(e) => setSearch(e.currentTarget.value)}
          style={{ width: 250 }}
        />
        <Button variant="light" leftSection={<IconDownload size={16} />} disabled={sorted.length === 0} onClick={exportCsv}>
          Export CSV
        </Button>
      </Group>
      <Card withBorder padding="0" style={{ opacity: tableQuery.isFetching ? 0.6 : 1, overflowX: 'auto' }}>
        <Table striped highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              {sortHeader('student', 'Student')}
              {allGroups && sortHeader('group', 'Group')}
              {weeks.map((w) => (
                <Fragment key={w}>{sortHeader(`w${w}`, `W${w}`, 'center', titles.get(w))}</Fragment>
              ))}
              {sortHeader('attendance', 'Attendance', 'right')}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {paged.visible.length === 0 && (
              <Table.Tr>
                <Table.Td colSpan={weeks.length + (allGroups ? 3 : 2)}>
                  <Text c="dimmed" ta="center" size="sm">No students match &ldquo;{search.trim()}&rdquo;.</Text>
                </Table.Td>
              </Table.Tr>
            )}
            {paged.visible.map((r) => (
              <Table.Tr key={r.user_id}>
                <Table.Td>
                  <Text fw={600} size="sm">{r.name || r.email}</Text>
                  {r.name && <Text size="xs" c="dimmed">{r.email}</Text>}
                </Table.Td>
                {allGroups && <Table.Td>{r.class_group}</Table.Td>}
                {r.marks.map((p, i) => (
                  <Table.Td key={weeks[i]} ta="center">
                    {p == null ? <Text c="dimmed" span>—</Text>
                      : p ? <Text c="green" fw={700} span>✓</Text> : <Text c="red" span>✗</Text>}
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
