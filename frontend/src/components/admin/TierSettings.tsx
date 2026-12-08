'use client';

import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Group,
  Loader,
  MultiSelect,
  NumberInput,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconAlertCircle } from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { settingsService } from '@/services/settings.service';
import { queryKeys } from '@/services/query-keys';
import { getApiErrorMessage } from '@/utils/api-error';

const TIER_NAMES = ['Basic', 'Intermediate', 'Advanced', 'Master'];

/** ISO datetime -> the "YYYY-MM-DDTHH:mm" a datetime-local input shows (local time). */
function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function TierSettings() {
  const queryClient = useQueryClient();
  const { isAdmin } = useAuth();
  const settingsQuery = useQuery({
    queryKey: queryKeys.tierSettings,
    queryFn: () => settingsService.getTierSettings(),
  });

  const [thresholds, setThresholds] = useState<(number | string)[]>([1, 3, 5, 7]);
  const [controlGroups, setControlGroups] = useState<string[]>([]);
  const [endedAt, setEndedAt] = useState('');
  const [saving, setSaving] = useState(false);

  // Seed the form once data arrives (and after a save replaces the query data).
  const loaded = settingsQuery.data;
  useEffect(() => {
    if (!loaded) return;
    setThresholds(loaded.thresholds);
    setControlGroups(loaded.single_tier_class_groups);
    setEndedAt(toLocalInput(loaded.course_ended_at));
  }, [loaded]);

  const numbers = thresholds.map((t) => Number(t));
  const valid = numbers.every((n) => Number.isInteger(n) && n >= 1)
    && numbers.every((n, i) => i === 0 || n > numbers[i - 1]);

  const handleSave = async () => {
    if (!valid || saving) return;
    setSaving(true);
    try {
      const updated = await settingsService.updateTierSettings({
        thresholds: numbers,
        single_tier_class_groups: controlGroups,
        course_ended_at: endedAt ? new Date(endedAt).toISOString() : null,
      });
      queryClient.setQueryData(queryKeys.tierSettings, updated);
      notifications.show({
        color: 'green',
        title: 'Tiered badge settings saved',
        message: 'Students see the change the next time their stars load.',
      });
    } catch (err) {
      notifications.show({ color: 'red', title: 'Save failed', message: getApiErrorMessage(err) });
    } finally {
      setSaving(false);
    }
  };

  if (settingsQuery.isLoading) return <Loader />;
  if (settingsQuery.error) {
    return (
      <Alert icon={<IconAlertCircle size={16} />} color="red" title="Failed to load tiered badge settings">
        {getApiErrorMessage(settingsQuery.error)}
      </Alert>
    );
  }

  return (
    <Card withBorder>
      <Stack gap="md">
        <div>
          <Text fw={700}>Tiered Badges</Text>
          <Text c="dimmed" size="sm">
            Students earn Basic, Intermediate, Advanced and Master in each topic from solved practice
            questions (at most 2 per topic per day count). Changing a threshold only affects tiers earned
            afterwards; earned tiers are never removed.
            {!isAdmin && ' Only admins can change these settings.'}
          </Text>
        </div>

        <div>
          <Text fw={600} size="sm" mb={6}>Solves needed per tier</Text>
          <Group gap="sm" align="flex-end">
            {TIER_NAMES.map((name, i) => (
              <NumberInput
                key={name}
                label={name}
                min={1}
                allowDecimal={false}
                value={thresholds[i]}
                onChange={(v) => setThresholds((prev) => prev.map((t, j) => (j === i ? v : t)))}
                disabled={!isAdmin}
                w={130}
              />
            ))}
          </Group>
          {!valid && (
            <Text c="red" size="xs" mt={6}>Each tier needs a whole number of at least 1, larger than the tier before.</Text>
          )}
        </div>

        <MultiSelect
          label="Single-tier (control) class groups"
          description="Students in these class groups don't see topic tiers or earn tier stars. Their tiers are still recorded for comparison. Avoid changing this during the pilot."
          data={settingsQuery.data?.class_groups ?? []}
          value={controlGroups}
          onChange={setControlGroups}
          placeholder={controlGroups.length ? undefined : 'None — every student sees tiers'}
          disabled={!isAdmin}
          clearable
          searchable
        />

        <TextInput
          type="datetime-local"
          label="Course ended at"
          description="Leave empty while the course is running. Once this time passes, the top student in each class group on the Overall leaderboard (work done before this time) earns the Top Ranker badge."
          value={endedAt}
          onChange={(e) => setEndedAt(e.currentTarget.value)}
          disabled={!isAdmin}
          w={320}
        />

        {isAdmin && (
          <Group justify="flex-end">
            <Button onClick={handleSave} loading={saving} disabled={!valid}>
              Save
            </Button>
          </Group>
        )}
      </Stack>
    </Card>
  );
}
