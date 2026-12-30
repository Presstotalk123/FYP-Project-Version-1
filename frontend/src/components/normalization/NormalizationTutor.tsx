'use client';

import { useEffect, useRef, useState } from 'react';
import { ActionIcon, Button, Loader, Textarea, Tooltip } from '@mantine/core';
import { IconArrowUp, IconArrowsSplit, IconChevronRight, IconKey, IconRefresh } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { AiTutorAvatar } from '@/components/workspace/AiTutorAvatar';
import { normalizationService, normalizationError } from '@/services/normalization.service';
import type { NormalizationFD, NormalizationQuestion, NormalizationStep, NormalizationTutorTurn } from '@/types/normalization.types';
import styles from './NormalizationWorkspace.module.css';

export function NormalizationTutor({ question, userId, fds, rootKey, steps, active }: {
  question: NormalizationQuestion; userId: number; fds: NormalizationFD[]; rootKey: string[]; steps: NormalizationStep[]; active: boolean;
}) {
  const [turns, setTurns] = useState<NormalizationTutorTurn[]>([]);
  const [message, setMessage] = useState('');
  const [pendingMessage, setPendingMessage] = useState('');
  const [error, setError] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const scrollArea = useRef<HTMLDivElement>(null);
  const sending = !!pendingMessage;
  const availability = useQuery({
    queryKey: ['normalization', 'tutor', userId, question.id, question.version],
    queryFn: () => normalizationService.tutorAvailability(question.id),
    retry: false,
  });

  useEffect(() => {
    const area = scrollArea.current;
    if (active && area) area.scrollTop = area.scrollHeight;
  }, [active, turns, pendingMessage]);

  async function send() {
    const content = message.trim();
    if (!content || sending || !availability.data?.available) return;
    setPendingMessage(content);
    setError('');
    try {
      const { reply } = await normalizationService.askTutor(question.id, {
        question_version: Number(question.version), message: content, conversation: turns.slice(-10),
        functional_dependencies: fds, root_key: rootKey, steps,
      });
      setTurns([...turns, { role: 'user', content }, { role: 'assistant', content: reply }]);
      setMessage('');
    } catch (error) {
      setError(normalizationError(error));
    } finally {
      setPendingMessage('');
    }
  }

  const ready = !!availability.data?.available && !availability.isError;
  const starters = [
    {
      icon: IconKey,
      label: fds.length ? 'Reason through an FD' : 'Start from a business rule',
      prompt: fds.length ? 'What should I check in the FDs I have written?' : 'How do I identify a determinant from a business rule?',
    },
    {
      icon: IconArrowsSplit,
      label: steps.length ? 'Review a split' : 'Plan a split',
      prompt: steps.length ? 'What should I look at to decide whether my latest split is lossless?' : 'What should I look for when choosing the first split?',
    },
  ];
  return <div className={styles.chatLayout}>
    <div className={styles.chatScroll} ref={scrollArea}>
      {!ready ? <div className={styles.chatWelcome}>
        <div className={styles.chatPortrait}><AiTutorAvatar size={64} alt="" /></div>
        {availability.isPending
          ? <Loader size="sm" aria-label="Checking tutor availability" />
          : <>
            <h3>Tutor unavailable</h3>
            <p>{availability.data?.reason ?? normalizationError(availability.error)}</p>
            <Button size="compact-sm" variant="subtle" leftSection={<IconRefresh size={14} />}
              onClick={() => void availability.refetch()} loading={availability.isFetching}>Check again</Button>
          </>}
      </div> : !turns.length && !sending ? <div className={styles.chatWelcome}>
        <div className={styles.chatPortrait}><AiTutorAvatar size={64} alt="" /></div>
        <h3>Where are you stuck?</h3>
        <p>Ask for a hint about a business rule, an FD, or your next split.</p>
        <div className={styles.chatStarters}>
          {starters.map(({ icon: Icon, label, prompt }) => <button key={label} type="button" disabled={!!message.trim()}
            onClick={() => { setMessage(prompt); input.current?.focus(); }}>
            <Icon size={18} aria-hidden /><span>{label}</span><IconChevronRight size={16} aria-hidden />
          </button>)}
        </div>
      </div> : <div className={styles.chatTranscript} role="log" aria-label="Bagheera conversation">
        {[...turns, ...(pendingMessage ? [{ role: 'user', content: pendingMessage }] : [])].map((turn, index) =>
          <div key={index} className={turn.role === 'user' ? styles.chatUser : styles.chatAssistant}>
            <div className={styles.chatByline}>
              {turn.role === 'assistant' && <AiTutorAvatar size={21} alt="" />}
              {turn.role === 'user' ? 'You' : 'Bagheera'}
            </div>
            <p>{turn.content}</p>
          </div>)}
        {sending && <div className={styles.chatByline} role="status">
          <AiTutorAvatar size={21} alt="" /> Bagheera is thinking…
        </div>}
      </div>}
    </div>
    <form className={styles.chatCompose} onSubmit={event => { event.preventDefault(); void send(); }}>
      {error && <p className={styles.chatError} role="alert">{error}</p>}
      <div className={styles.chatInputRow}>
        <Textarea ref={input} aria-label="Message to Bagheera" placeholder="Ask Bagheera…" value={message}
          onChange={event => { setMessage(event.currentTarget.value); if (error) setError(''); }}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void send();
            }
          }}
          maxLength={2000} autosize minRows={1} maxRows={4} disabled={!ready} readOnly={sending} />
        <Tooltip label={error ? 'Retry message' : 'Send message'}>
          <ActionIcon type="submit" size={36} radius="md" variant="filled" className={styles.chatSend}
            aria-label={error ? 'Retry message' : 'Send message'} loading={sending} disabled={!ready || !message.trim()}>
            <IconArrowUp size={19} aria-hidden />
          </ActionIcon>
        </Tooltip>
      </div>
    </form>
  </div>;
}
