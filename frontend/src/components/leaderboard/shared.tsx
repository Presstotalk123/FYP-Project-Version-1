'use client';

import type { CSSProperties } from 'react';
import { Anchor, Badge, Center, Select, Text } from '@mantine/core';

export const ROW_ME_STYLE: CSSProperties = {
  backgroundColor: 'rgba(132, 88, 179, 0.12)',
};

const MEDAL_COLORS: Record<number, string> = { 1: 'yellow', 2: 'gray', 3: 'orange' };

const RANK_CELL_WIDTH = 26;

export function RankBadge({ rank }: { rank: number }) {
  const color = MEDAL_COLORS[rank];
  return (
    <Center w={RANK_CELL_WIDTH}>
      {color ? (
        <Badge color={color} variant="filled" circle size="lg">{rank}</Badge>
      ) : (
        <Text size="sm" fw={600}>{rank}</Text>
      )}
    </Center>
  );
}

export function ClassGroupSelect({ groups, value, onChange }: {
  groups: string[];
  value: string | null;
  onChange: (v: string | null) => void;
}) {
  return (
    <Select
      label="Class group"
      data={[{ value: '', label: 'All class groups' }, ...groups.map((g) => ({ value: g, label: g }))]}
      value={value ?? ''}
      onChange={(v) => onChange(v ? v : null)}
      allowDeselect={false}
      w={200}
    />
  );
}

export function MyRankText({ myRank, total, onJump }: {
  myRank: number | null;
  total: number;
  onJump?: () => void;
}) {
  if (myRank === null) return null;
  const rank = <Text span c="var(--brand-lilac)" fw={800}>#{myRank}</Text>;
  return (
    <Text fw={600}>
      Your rank:{' '}
      {onJump ? (
        <Anchor component="button" type="button" onClick={onJump} title="Go to your row">{rank}</Anchor>
      ) : rank}
      {' '}of {total}
    </Text>
  );
}

export function apiErrorDetail(error: unknown, fallback: string): string {
  return (error as { response?: { data?: { detail?: string } } }).response?.data?.detail ?? fallback;
}
