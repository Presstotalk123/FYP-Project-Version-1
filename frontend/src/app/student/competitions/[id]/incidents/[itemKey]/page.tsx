'use client';

import { useParams, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { competitionService } from '@/services/competition.service';
import { queryKeys } from '@/services/query-keys';
import { CompetitionShell, ErrorNotice } from '@/components/competition/CompetitionUI';
import { CompetitionWorkspace } from '@/components/competition/CompetitionWorkspace';
import { getApiErrorMessage } from '@/utils/api-error';

export default function IncidentPage() {
  const params = useParams<{ id: string; itemKey: string }>();
  const id = Number(params.id);
  const itemKey = decodeURIComponent(params.itemKey);
  const { user } = useAuth();
  const router = useRouter();
  const competition = useQuery({ queryKey: queryKeys.competition(id, user?.id ?? 0), queryFn: () => competitionService.detail(id), enabled: !!user, staleTime: 0, refetchOnMount: true });
  const sessionId = competition.data?.participation?.id;
  const outdatedPractice = !!competition.data?.practice && !!sessionId && !competition.data.participation?.items.some(item => item.key === itemKey);
  const alreadySubmitted = !!competition.data?.participation?.items.find(item => item.key === itemKey)?.submitted;
  const query = useQuery({ queryKey: queryKeys.competitionItem(sessionId ?? 0, itemKey, user?.id ?? 0), queryFn: () => competitionService.incident(sessionId!, itemKey), enabled: !!sessionId && !alreadySubmitted && !outdatedPractice, staleTime: 0, refetchOnMount: true });
  const submitted = alreadySubmitted || !!query.data?.draft.submitted;
  useEffect(() => {
    if (submitted || outdatedPractice) router.replace(`/student/competitions/${id}?tab=dashboard`);
  }, [submitted, outdatedPractice, id, router]);
  const error = query.error || competition.error;
  return <CompetitionShell><ErrorNotice message={error ? getApiErrorMessage(error) : null} />{(query.isLoading || competition.isLoading) && <p role="status">Loading incident…</p>}{competition.data && !sessionId && <p>Join this competition from its overview before opening an incident.</p>}{query.data && sessionId && !submitted && competition.isFetchedAfterMount && query.isFetchedAfterMount && <CompetitionWorkspace key={`${sessionId}:${itemKey}`} competitionId={id} sessionId={sessionId} itemKey={itemKey} incident={query.data} />}</CompetitionShell>;
}
