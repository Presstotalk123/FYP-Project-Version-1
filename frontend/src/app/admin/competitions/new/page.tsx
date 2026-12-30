'use client';
import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { CompetitionShell } from '@/components/competition/CompetitionUI';
import { CompetitionManager } from '@/components/competition/CompetitionManager';

function NewCompetitionForm() {
  const mode = useSearchParams().get('mode');
  return <CompetitionManager key={mode ?? 'competition'} initialPractice={mode === 'practice'} initialMultiStage={mode === 'multi-stage'} />;
}

export default function NewCompetition() {
  return <CompetitionShell staff><Suspense fallback={<p role="status">Loading competition form...</p>}><NewCompetitionForm /></Suspense></CompetitionShell>;
}
