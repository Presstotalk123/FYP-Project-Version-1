'use client';

import { useParams } from 'next/navigation';
import { ProtectedRoute } from '@/components/common/ProtectedRoute';
import { WhatIfWorkspace } from '@/components/whatif/WhatIfWorkspace';

/** One What-If run on an ER practice question. The backend decides who may see
 *  it (the student who owns it, or staff); any signed-in user may ask. */
export default function WhatIfPage() {
  const params = useParams<{ sequenceId: string }>();
  const sequenceId = Number(params?.sequenceId ?? 0);
  return (
    <ProtectedRoute>
      <WhatIfWorkspace sequenceId={sequenceId} />
    </ProtectedRoute>
  );
}
