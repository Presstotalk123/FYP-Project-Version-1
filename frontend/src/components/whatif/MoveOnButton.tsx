'use client';

/**
 * Leave a change unresolved after enough tries (run_policy.MOVE_ON_AFTER). It is
 * recorded as such in the report, and no answer is shown: the point is to keep
 * going, not to be told.
 */

import { useState } from 'react';
import { Button, Group, Modal, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconPlayerSkipForward } from '@tabler/icons-react';
import { whatIfService } from '@/services/whatif.service';
import { getApiErrorMessage } from '@/utils/api-error';

export function MoveOnButton({ stepId, onMovedOn }: { stepId: number; onMovedOn: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    setBusy(true);
    try {
      await whatIfService.moveOn(stepId);
      setOpen(false);
      onMovedOn();
    } catch (err) {
      notifications.show({ color: 'red', title: 'Could not move on', message: getApiErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button variant="subtle" color="gray" leftSection={<IconPlayerSkipForward size={16} />} onClick={() => setOpen(true)}>
        Move on, unresolved
      </Button>
      <Modal opened={open} onClose={() => setOpen(false)} title="Move on from this change?" centered>
        <Text size="sm">
          It stays in your report as not handled, and its requirement still counts in later changes. You will not be
          shown an answer.
        </Text>
        <Group justify="flex-end" mt="md">
          <Button variant="default" onClick={() => setOpen(false)}>
            Keep working
          </Button>
          <Button color="orange" loading={busy} onClick={confirm}>
            Move on
          </Button>
        </Group>
      </Modal>
    </>
  );
}
