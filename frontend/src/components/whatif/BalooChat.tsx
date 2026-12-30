'use client';

/**
 * Baloo for one event card. The same chat can be open in several places (the
 * card's drawer, the lab's Ask Baloo tab, beside the diagram editor), and the
 * chat panel reads its transcript once, when it mounts. So each one loads the
 * transcript fresh when it mounts, and every reply is added to the shared copy
 * for the next one to open.
 */

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChatPanel, type ChatHistoryMessage } from '@/components/ChatPanel';
import { whatIfService } from '@/services/whatif.service';

type Turn = { role: 'user' | 'assistant'; content: string };

const chatKey = (stepId: number) => ['whatifChat', stepId] as const;

export function BalooChat({ stepId }: { stepId: number }) {
  const queryClient = useQueryClient();
  const { data, isFetchedAfterMount, error } = useQuery({
    queryKey: chatKey(stepId),
    queryFn: () => whatIfService.getChat(stepId),
    refetchOnMount: 'always',
  });

  if (error) {
    return <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>Baloo could not be reached just now.</p>;
  }
  if (!isFetchedAfterMount || !data) {
    return <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>Loading the conversation…</p>;
  }
  const messages: ChatHistoryMessage[] = data.map((m, i) => ({ id: `h${i}`, role: m.role, content: m.content }));
  return (
    <ChatPanel
      historyMessages={messages}
      onSendMessage={async (message, onToken) => {
        const reply = await whatIfService.askTutor(stepId, message, onToken);
        queryClient.setQueryData<Turn[]>(chatKey(stepId), (old) =>
          [...(old ?? []), { role: 'user', content: message }, { role: 'assistant', content: reply }]);
        return reply;
      }}
    />
  );
}
