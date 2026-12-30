'use client';

/**
 * "What if the requirements change?" on an ER practice question.
 *
 * Renders nothing unless What-If is switched on. Disabled, with the reason, until
 * the student has a graded diagram drawn in the editor. Re-asks after each grade
 * (``gradeKey`` changes), since a grade is what makes a student eligible.
 */

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Menu, Tooltip } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconChevronDown, IconFlask } from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/services/query-keys';
import { whatIfService } from '@/services/whatif.service';
import { getApiErrorMessage } from '@/utils/api-error';

const LABEL = 'What if the requirements change?';

export function WhatIfEntry({ questionId, gradeKey }: { questionId: number; gradeKey?: unknown }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [starting, setStarting] = useState(false);
  const key = queryKeys.whatifStatus(questionId);
  const { data } = useQuery({ queryKey: key, queryFn: () => whatIfService.getStatus(questionId) });

  useEffect(() => {
    if (gradeKey) queryClient.invalidateQueries({ queryKey: key });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gradeKey]);

  if (!data?.enabled) return null;

  const start = async () => {
    setStarting(true);
    try {
      const seq = await whatIfService.start(questionId);
      queryClient.setQueryData(queryKeys.whatifSequence(seq.id), seq);
      await queryClient.invalidateQueries({ queryKey: key });
      router.push(`/er-diagram/${questionId}/what-if/${seq.id}`);
    } catch (err) {
      notifications.show({ color: 'red', title: 'Could not start', message: getApiErrorMessage(err) });
      setStarting(false);
    }
  };

  if (!data.eligible) {
    return (
      <Tooltip label={data.message ?? ''} multiline w={260} withArrow disabled={!data.message}>
        <span style={{ flexShrink: 0 }}>
          <Button variant="light" leftSection={<IconFlask size={16} />} disabled>
            {LABEL}
          </Button>
        </span>
      </Tooltip>
    );
  }

  const current = data.sequences.find((s) => s.stage === 'implement' || s.stage === 'whatif');
  if (!current) {
    return (
      <Button variant="light" leftSection={<IconFlask size={16} />} loading={starting} onClick={start}
        style={{ flexShrink: 0 }}>
        {LABEL}
      </Button>
    );
  }
  return (
    <Menu position="bottom-end" withinPortal>
      <Menu.Target>
        <Button variant="light" leftSection={<IconFlask size={16} />} rightSection={<IconChevronDown size={14} />}
          loading={starting} style={{ flexShrink: 0 }}>
          {LABEL}
        </Button>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item onClick={() => router.push(`/er-diagram/${questionId}/what-if/${current.id}`)}>
          Continue your run
        </Menu.Item>
        <Menu.Item onClick={start}>Start a new run from your latest diagram</Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
