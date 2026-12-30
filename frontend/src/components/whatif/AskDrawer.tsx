'use client';

/**
 * The tutor, kept to one side. Nothing in a What-If step needs it, so it opens
 * only when asked, and only after the student has predicted (before that it
 * would answer the prediction for them). Never in the final round.
 *
 * The backend gives the tutor what the student has already seen of the change,
 * and how far its hints may go at the current hint level; it never sees the
 * generator's explanations.
 */

import { useState } from 'react';
import { Button, Drawer, Text } from '@mantine/core';
import { IconMessageCircle } from '@tabler/icons-react';
import { TUTOR_NAME } from '@/components/ChatPanel';
import { BalooChat } from './BalooChat';

export function AskDrawer({ stepId }: { stepId: number }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button variant="light" leftSection={<IconMessageCircle size={16} />} onClick={() => setOpen(true)}>
        Ask {TUTOR_NAME}
      </Button>
      <Drawer opened={open} onClose={() => setOpen(false)} position="right" size="lg" title={`Ask ${TUTOR_NAME}`}>
        <Text size="sm" c="dimmed" mb="sm">
          {TUTOR_NAME} knows this change and what happened to your tables. It asks questions and gives hints; it will
          not write your design for you.
        </Text>
        <div style={{ height: 'calc(100vh - 150px)' }}>
          <BalooChat stepId={stepId} />
        </div>
      </Drawer>
    </>
  );
}
