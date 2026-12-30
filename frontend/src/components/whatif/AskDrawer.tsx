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
import { useQuery } from '@tanstack/react-query';
import { ChatPanel, TUTOR_NAME, type ChatHistoryMessage } from '@/components/ChatPanel';
import { whatIfService } from '@/services/whatif.service';

export function AskDrawer({ stepId }: { stepId: number }) {
  const [open, setOpen] = useState(false);
  const { data: history } = useQuery({
    queryKey: ['whatifChat', stepId],
    queryFn: () => whatIfService.getChat(stepId),
    enabled: open,
  });
  const messages: ChatHistoryMessage[] | null = history
    ? history.map((m, i) => ({ id: `h${i}`, role: m.role, content: m.content }))
    : null;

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
          {messages !== null && (
            <ChatPanel
              historyMessages={messages}
              onSendMessage={(message, onToken) => whatIfService.askTutor(stepId, message, onToken)}
            />
          )}
        </div>
      </Drawer>
    </>
  );
}
