'use client';

/**
 * The student's tables as they are after a year in use: every row, as a grid.
 *
 * In the Find lane rows are clickable and tagged with what looks wrong. After a
 * dry run the same grid shows what the student's SQL did: deleted rows struck
 * through, changed cells as old → new, added rows highlighted. Row identity is
 * SQLite's rowid (the backend's __rowid__), shown as the first column.
 */

import { Badge, Group, Paper, ScrollArea, SimpleGrid, Table, Text } from '@mantine/core';
import { ROWID, type InjectionKind, type LiveView, type RowDiff } from '@/types/whatif.types';
import styles from './whatif.module.css';

export const KIND_LABEL: Record<InjectionKind, string> = {
  workaround_key: '🔑 Workaround key',
  overwritten_history: '🕘 Overwritten',
  stuffed_field: '🧩 Stuffed field',
  duplicate_entity: '👥 Duplicate',
  invalid_value: '⛔ Invalid value',
  orphan: '🔗 Orphan',
};

export type RowState = 'selected' | 'found' | 'missed' | 'false_positive' | 'deleted' | 'updated' | 'added';

export const rowId = (table: string, key: string) => `${table}|${key}`;

function keyOf(row: Record<string, unknown>): string {
  if (ROWID in row) return String(row[ROWID]);
  const sorted = Object.keys(row).sort();
  return JSON.stringify(Object.fromEntries(sorted.map((k) => [k, row[k]])));
}

function cell(v: unknown): string {
  return v === null || v === undefined ? 'NULL' : String(v);
}

export interface LiveTableGridProps {
  live: LiveView;
  /** Rows added by a dry run, from the live view after it ran. */
  after?: LiveView | null;
  diff?: RowDiff | null;
  rowStates?: Record<string, RowState>;
  tags?: Record<string, InjectionKind | null | undefined>;
  selectable?: boolean;
  onToggle?: (table: string, key: string) => void;
}

export function LiveTableGrid({ live, after, diff, rowStates, tags, selectable, onToggle }: LiveTableGridProps) {
  const afterByName = new Map((after?.tables ?? []).map((t) => [t.name, t]));
  const names = [...new Set([...live.tables.map((t) => t.name), ...(after?.tables ?? []).map((t) => t.name)])];

  return (
    <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
      {names.map((name) => {
        const before = live.tables.find((t) => t.name === name);
        const now = afterByName.get(name);
        const d = diff?.tables[name];
        const updated = new Map((d?.updated ?? []).map((u) => [u.key, u.changed]));
        const deleted = new Set(d?.deleted ?? []);
        const columns = (now ?? before)!.columns;
        const baseRows = d?.status === 'created' ? [] : before?.rows ?? [];
        const addedRows = (now?.rows ?? []).filter((r) => (d?.added ?? []).includes(keyOf(r)));
        const status = d?.status;
        return (
          <Paper key={name} withBorder radius="md" p="xs" style={status === 'dropped' ? { opacity: 0.55 } : undefined}>
            <Group justify="space-between" mb={6} px={4}>
              <Group gap={6}>
                <Text fw={600} size="sm" td={status === 'dropped' ? 'line-through' : undefined}>
                  {name}
                </Text>
                {status === 'created' && <Badge size="xs" color="green" variant="light">new table</Badge>}
                {status === 'dropped' && <Badge size="xs" color="red" variant="light">dropped</Badge>}
              </Group>
              <Text size="xs" c="dimmed">
                {(now ?? before)?.row_count ?? 0} rows
              </Text>
            </Group>
            <ScrollArea type="auto" offsetScrollbars>
              <Table className={styles.grid} withRowBorders striped={false} highlightOnHover={!!selectable}>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>#</Table.Th>
                    {columns.map((c) => (
                      <Table.Th key={c}>{c}</Table.Th>
                    ))}
                    {tags && <Table.Th />}
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {[...baseRows, ...addedRows].map((row) => {
                    const key = keyOf(row);
                    const id = rowId(name, key);
                    const isAdded = addedRows.includes(row);
                    const state: RowState | undefined =
                      rowStates?.[id] ?? (deleted.has(key) ? 'deleted' : isAdded ? 'added' : updated.has(key) ? 'updated' : undefined);
                    const changed = updated.get(key);
                    const tag = tags?.[id];
                    return (
                      <Table.Tr
                        key={`${isAdded ? 'a' : 'b'}-${key}`}
                        data-state={state}
                        className={styles.gridRow}
                        onClick={selectable ? () => onToggle?.(name, key) : undefined}
                        style={selectable ? { cursor: 'pointer' } : undefined}
                        aria-selected={selectable ? state === 'selected' : undefined}
                      >
                        <Table.Td c="dimmed">{ROWID in row ? String(row[ROWID]) : '·'}</Table.Td>
                        {columns.map((c) => (
                          <Table.Td key={c} data-changed={changed && c in changed ? '' : undefined}>
                            {changed && c in changed ? (
                              <>
                                <s>{cell(changed[c][0])}</s> → {cell(changed[c][1])}
                              </>
                            ) : (
                              cell(row[c])
                            )}
                          </Table.Td>
                        ))}
                        {tags && <Table.Td>{tag ? <Badge size="xs" variant="light" color="violet">{KIND_LABEL[tag]}</Badge> : null}</Table.Td>}
                      </Table.Tr>
                    );
                  })}
                </Table.Tbody>
              </Table>
            </ScrollArea>
          </Paper>
        );
      })}
    </SimpleGrid>
  );
}
