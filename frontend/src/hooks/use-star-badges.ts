import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { pointsService } from '@/services/points.service';
import { queryKeys } from '@/services/query-keys';

export type StarItemKind = 'question' | 'er_question' | 'ra_question' | 'normalization_question' | 'lab' | 'quest';

export interface StarInfo {
  value: number;
  earned: boolean;
}

const VALUES_KEY: Record<StarItemKind, 'questions' | 'er_questions' | 'ra_questions' | 'normalization_questions' | 'labs' | 'quests'> = {
  question: 'questions',
  er_question: 'er_questions',
  ra_question: 'ra_questions',
  normalization_question: 'normalization_questions',
  lab: 'labs',
  quest: 'quests',
};

/**
 * Star values for the ⭐ badges on lists and workspaces. Students only (no request for
 * staff). `starsFor` returns null for anything that doesn't earn stars — including
 * assessment copies, which have their own ids and so are never in the server's list.
 * Refreshed alongside the nav count (see use-my-stars).
 */
export function useStarBadges() {
  const { isAuthenticated, isStaff, isAdmin } = useAuth();
  const enabled = isAuthenticated && !isStaff && !isAdmin;
  const query = useQuery({
    queryKey: queryKeys.myStarBadges,
    queryFn: () => pointsService.getMyBadges(),
    enabled,
  });
  const data = enabled ? query.data : undefined;

  const starsFor = (kind: StarItemKind, id: number | null | undefined): StarInfo | null => {
    if (!data || id == null) return null;
    const value = data[VALUES_KEY[kind]][String(id)];
    if (value === undefined) return null;
    return { value, earned: data.earned.includes(`${kind}:${id}`) };
  };

  const labTooltip = data
    ? `+${data.lab_task} per task + ${data.lab_complete_bonus} when every task is solved; `
      + `${['1', '2', '3'].map((p) => `+${data.lab_finish_rank[p]}`).join(' / ')} extra for finishing 1st / 2nd / 3rd`
    : undefined;

  return { starsFor, labTooltip };
}
