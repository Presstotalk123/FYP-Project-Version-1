'use client';
import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { CompetitionShell } from '@/components/competition/CompetitionUI';
import { CompetitionManager } from '@/components/competition/CompetitionManager';

function NewCompetitionForm() {
  const practice = useSearchParams().get('mode') === 'practice';
  return <CompetitionManager key={practice ? 'practice' : 'competition'} initialPractice={practice} />;
}

export default function NewCompetition() {
  return <CompetitionShell staff><Suspense fallback={<p role="status">Loading competition form...</p>}><NewCompetitionForm /></Suspense></CompetitionShell>;
}
