'use client';

/**
 * One record: what happened in the world, as fact chips, and what the
 * student's database did with it. Everything a failure means is shown on the
 * card (the clashing row, the facts with nowhere to go) rather than explained
 * in a message.
 */

import { Badge, Group, Paper, Stack, Text, Tooltip, UnstyledButton } from '@mantine/core';
import type { OutcomeKind, RecordOutcome, ScenarioRecord } from '@/types/whatif.types';

const OUTCOME: Record<OutcomeKind, { label: string; color: string }> = {
  stored: { label: 'Stored', color: 'green' },
  key_collision: { label: 'Key clash', color: 'red' },
  not_null: { label: 'Missing value', color: 'red' },
  fk: { label: 'Broken link', color: 'red' },
  check: { label: 'Rule refused it', color: 'red' },
  type_mismatch: { label: 'Wrong type', color: 'red' },
  unstorable: { label: 'Nowhere to store', color: 'orange' },
  silent_accept: { label: 'Stored, but should it be?', color: 'yellow' },
  unmapped: { label: "Couldn't place", color: 'gray' },
  mapping_error: { label: "Couldn't place", color: 'gray' },
  timeout: { label: 'Timed out', color: 'gray' },
};

function valueList(values: Record<string, unknown>): string {
  return Object.entries(values)
    .map(([k, v]) => `${k} ${v === null || v === undefined ? 'NULL' : String(v)}`)
    .join(', ');
}

export interface RecordCardProps {
  record: ScenarioRecord;
  outcome?: RecordOutcome | null;
  /** Look up another record's summary, to name what a clash hit. */
  summaryOf?: (recordId: string) => string | undefined;
  active?: boolean;
  onFocus?: (outcome: RecordOutcome) => void;
}

export function RecordCard({ record, outcome, summaryOf, active, onFocus }: RecordCardProps) {
  const meta = outcome ? OUTCOME[outcome.outcome] : null;
  const clash = outcome?.conflicts_with;
  const clashWith = clash?.record_id ? summaryOf?.(clash.record_id) : undefined;
  const unstorable = new Set(outcome?.unstorable_facts ?? []);

  const body = (
    <Paper
      withBorder
      radius="md"
      p="sm"
      style={{
        borderColor: active ? 'var(--brand-lilac)' : meta?.color === 'red' ? 'var(--error)' : undefined,
        borderWidth: active || meta?.color === 'red' ? 2 : 1,
        background: 'var(--surface)',
      }}
    >
      <Stack gap={6}>
        <Group justify="space-between" align="flex-start" gap="xs" wrap="nowrap">
          <Text size="sm" fw={500} style={{ flex: 1 }}>
            {record.summary || record.id}
          </Text>
          {meta && (
            <Badge color={meta.color} variant="light" size="sm" style={{ flexShrink: 0 }}>
              {meta.label}
            </Badge>
          )}
        </Group>
        <Group gap={4}>
          {record.facts.map((f) => (
            <Badge
              key={f.name}
              variant={unstorable.has(f.name) ? 'outline' : 'default'}
              color={unstorable.has(f.name) ? 'orange' : 'gray'}
              radius="sm"
              size="sm"
              tt="none"
              style={{ fontWeight: 500 }}
            >
              <Text span size="xs" c="dimmed" mr={4}>
                {f.name}
              </Text>
              {f.value}
            </Badge>
          ))}
        </Group>
        {outcome?.outcome === 'key_collision' && clash && (
          <Text size="xs" c="red.8">
            Same {Object.keys(clash.match).join(' + ')} as{' '}
            {clashWith ? <>“{clashWith}”</> : 'a row already in'} {outcome.table}
            {clash.row ? ` (${valueList(clash.row)})` : ''}.
          </Text>
        )}
        {unstorable.size > 0 && (
          <Text size="xs" c="orange.8">
            Nowhere to store: {[...unstorable].join(', ')}
          </Text>
        )}
        {outcome && outcome.real && outcome.outcome !== 'key_collision' && outcome.outcome !== 'unstorable' && (
          <Tooltip label={outcome.error_text ?? ''} multiline w={280} withArrow disabled={!outcome.error_text}>
            <Text size="xs" c="red.8" style={{ fontFamily: 'var(--font-geist-mono)' }}>
              {outcome.table ? `${outcome.table}${outcome.columns.length ? `.${outcome.columns.join(', ')}` : ''}: ` : ''}
              {outcome.error_text}
            </Text>
          </Tooltip>
        )}
        {outcome && (outcome.outcome === 'unmapped' || outcome.outcome === 'timeout') && (
          <Text size="xs" c="dimmed">
            Akela could not place this record in your tables. It does not count against your design.
          </Text>
        )}
      </Stack>
    </Paper>
  );

  if (!outcome || !onFocus) return body;
  return (
    <UnstyledButton onClick={() => onFocus(outcome)} aria-label={`Show where “${record.summary}” went`}
      style={{ display: 'block', width: '100%' }}>
      {body}
    </UnstyledButton>
  );
}
