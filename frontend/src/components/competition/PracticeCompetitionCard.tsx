'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { IconArrowRight, IconRefresh } from '@tabler/icons-react';
import { useAuth } from '@/contexts/AuthContext';
import { competitionService } from '@/services/competition.service';
import { queryKeys } from '@/services/query-keys';
import type { CompetitionSummary } from '@/types/competition.types';
import styles from './Competition.module.css';

export function PracticeCompetitionCard({ competition }: { competition: CompetitionSummary }) {
  return <article className={styles.practiceCard} aria-label="Practice competition">
    <div>
      <span className={styles.eyebrow}>Start here · 3 Easy questions · Unlimited attempts</span>
      <h2>{competition.title}</h2>
      <p>{competition.description}</p>
      <p className={styles.muted}><IconRefresh size={16} aria-hidden="true" /> Open to everyone. Practise at your own pace and start fresh whenever you like.</p>
    </div>
    <Link className="btn btn-brand" href={`/student/competitions/${competition.id}`}>Enter practice <IconArrowRight size={16} aria-hidden="true" /></Link>
  </article>;
}

export function StudentPracticeCompetition() {
  const { user } = useAuth();
  const capability = useQuery({ queryKey: queryKeys.competitionCapabilities(user?.id ?? 0), queryFn: competitionService.capabilities, enabled: !!user });
  const practice = useQuery({ queryKey: ['practiceCompetition', user?.id], queryFn: competitionService.practice, enabled: !!user && !!capability.data?.enabled, staleTime: 0, refetchOnMount: true });
  return practice.data ? <PracticeCompetitionCard competition={practice.data} /> : null;
}
