'use client';

/**
 * Predict before seeing anything: for each new record, will the tables take it?
 * And where will the design break? No AI output is on screen until this is
 * locked in.
 *
 * Records are cards dragged into a Fits or a Breaks lane (or switched with the
 * control on each card, for keyboard and touch). Places are marked by clicking
 * them in the student's own diagram or tables: a crack appears there.
 */

import { useState } from 'react';
import { Badge, Button, Group, Paper, SegmentedControl, SimpleGrid, Stack, Text, TextInput, Title } from '@mantine/core';
import { IconPlayerPlay } from '@tabler/icons-react';
import type { AnchorType, PredictionInput, WhatIfStep } from '@/types/whatif.types';
import { RecordCard } from './RecordCard';
import { TwinView } from './TwinView';

type Guess = 'fits' | 'breaks';

const LANES: { key: Guess; title: string; hint: string; color: string }[] = [
  { key: 'fits', title: 'Fits', hint: 'Your tables will store it', color: 'var(--success)' },
  { key: 'breaks', title: 'Breaks', hint: 'Your tables will refuse it, or have nowhere for part of it', color: 'var(--error)' },
];

export function PredictPanel({
  step,
  submitting,
  onSubmit,
}: {
  step: WhatIfStep;
  submitting: boolean;
  onSubmit: (prediction: PredictionInput) => void;
}) {
  const [guesses, setGuesses] = useState<Record<string, Guess>>({});
  const [marks, setMarks] = useState<Map<string, AnchorType>>(new Map());
  const [reason, setReason] = useState('');
  const [dragOver, setDragOver] = useState<Guess | null>(null);

  const toggle = (anchorType: AnchorType) => (id: string) =>
    setMarks((m) => {
      const next = new Map(m);
      if (next.has(id)) next.delete(id);
      else next.set(id, anchorType);
      return next;
    });

  const unplaced = step.records.filter((r) => !guesses[r.id]);
  const ready = unplaced.length === 0;
  const place = (id: string, g: Guess) => setGuesses((cur) => ({ ...cur, [id]: g }));

  const card = (recordId: string) => {
    const record = step.records.find((r) => r.id === recordId)!;
    return (
      <div
        key={recordId}
        draggable
        onDragStart={(e) => e.dataTransfer.setData('text/plain', recordId)}
        style={{ cursor: 'grab' }}
      >
        <Stack gap={4}>
          <RecordCard record={record} />
          <SegmentedControl
            size="xs"
            value={guesses[recordId] ?? ''}
            onChange={(v) => place(recordId, v as Guess)}
            data={[
              { value: 'fits', label: 'Fits' },
              { value: 'breaks', label: 'Breaks' },
            ]}
            aria-label={`Will “${record.summary}” fit?`}
          />
        </Stack>
      </div>
    );
  };

  return (
    <Stack gap="md">
      <Paper withBorder radius="md" p="md">
        <Title order={5}>1. Will each new record fit?</Title>
        <Text size="sm" c="dimmed" mb="sm">
          Drag each card into a lane, or use the switch under it.
        </Text>
        {unplaced.length > 0 && (
          <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="sm" mb="md">
            {unplaced.map((r) => card(r.id))}
          </SimpleGrid>
        )}
        <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
          {LANES.map((lane) => {
            const inLane = step.records.filter((r) => guesses[r.id] === lane.key);
            return (
              <div
                key={lane.key}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(lane.key);
                }}
                onDragLeave={() => setDragOver(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(null);
                  const id = e.dataTransfer.getData('text/plain');
                  if (id) place(id, lane.key);
                }}
                style={{
                  minHeight: 120,
                  padding: 12,
                  borderRadius: 'var(--radius-lg)',
                  border: `2px dashed ${dragOver === lane.key ? lane.color : 'var(--border-strong)'}`,
                  background: dragOver === lane.key ? 'var(--surface-brand)' : 'var(--surface-workspace)',
                  transition: 'border-color 120ms ease, background 120ms ease',
                }}
              >
                <Group gap="xs" mb={8}>
                  <Text fw={700} style={{ color: lane.color }}>
                    {lane.title}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {lane.hint}
                  </Text>
                </Group>
                <Stack gap="sm">{inLane.map((r) => card(r.id))}</Stack>
              </div>
            );
          })}
        </SimpleGrid>
      </Paper>

      <Paper withBorder radius="md" p="md">
        <Group justify="space-between" align="flex-start">
          <div>
            <Title order={5}>2. Where will it break?</Title>
            <Text size="sm" c="dimmed">
              Click the parts of your diagram or tables you think the change hurts. Click again to unmark.
            </Text>
          </div>
          <Badge variant="light" color={marks.size ? 'red' : 'gray'}>
            {marks.size} marked
          </Badge>
        </Group>
        <div style={{ marginTop: 12, minHeight: 320 }}>
          {step.before.erd && (
            <TwinView
              erd={step.before.erd}
              schema={step.before.state}
              showRows={3}
              selectable
              markers={new Set(marks.keys())}
              onSelectErd={toggle('erd')}
              onSelectTable={toggle('table')}
            />
          )}
        </div>
      </Paper>

      <Paper withBorder radius="md" p="md">
        <Group align="flex-end" gap="md" wrap="wrap">
          <TextInput
            label="Because… (optional)"
            placeholder="One line on why you think so"
            value={reason}
            maxLength={500}
            onChange={(e) => setReason(e.currentTarget.value)}
            style={{ flex: 1, minWidth: 240 }}
          />
          <Button
            size="md"
            leftSection={<IconPlayerPlay size={16} />}
            disabled={!ready}
            loading={submitting}
            onClick={() =>
              onSubmit({
                records: guesses,
                markers: [...marks.entries()].map(([anchor_id, anchor_type]) => ({ anchor_type, anchor_id })),
                reason,
              })
            }
          >
            Run it
          </Button>
        </Group>
        {!ready && (
          <Text size="xs" c="dimmed" mt={6}>
            Place every record first ({unplaced.length} left).
          </Text>
        )}
      </Paper>
    </Stack>
  );
}
