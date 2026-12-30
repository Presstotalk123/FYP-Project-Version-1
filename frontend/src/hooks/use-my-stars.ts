import { useEffect, useRef } from 'react';
import { QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { pointsService } from '@/services/points.service';
import { queryKeys } from '@/services/query-keys';

/**
 * Call after an answer is graded correct. Stars are credited when they are fetched and
 * the app cache never refetches on its own, so this reloads the nav count and the ⭐
 * badges now (two small requests), and marks the Stars history page out of date so it
 * reloads the next time it is opened (it uses refetchOnMount: true).
 */
export function refreshStars(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: queryKeys.myStars });
  void queryClient.invalidateQueries({ queryKey: queryKeys.myStarBadges });
  void queryClient.invalidateQueries({ queryKey: queryKeys.myStarsHistory });
}

/**
 * A student's star balance for the nav. Stars are credited server-side when this is
 * fetched, and the app cache never refetches on its own, so it is refreshed on every
 * page change (`pathname`) — e.g. "Save and Exit" on a completed lab lands on another
 * page and the new total appears — and by refreshStars after a correct answer.
 * Disabled (no request) for staff and visitors.
 */
export function useMyStars(enabled: boolean, pathname: string) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.myStars,
    queryFn: () => pointsService.getMyPoints(),
    enabled,
  });

  // Skip the first render: the query above already fetches on mount.
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    if (enabled) {
      queryClient.invalidateQueries({ queryKey: queryKeys.myStars });
      // The ⭐ badges' "earned" state changes on the same events.
      queryClient.invalidateQueries({ queryKey: queryKeys.myStarBadges });
    }
  }, [enabled, pathname, queryClient]);

  // Whenever the balance changes (a correct answer, a daily check-in, a quest), the
  // Stars history is out of date too: mark it, so it reloads only when next opened.
  const balance = query.data?.balance;
  const lastBalance = useRef(balance);
  useEffect(() => {
    if (balance === undefined || lastBalance.current === balance) return;
    const changed = lastBalance.current !== undefined;
    lastBalance.current = balance;
    if (changed) queryClient.invalidateQueries({ queryKey: queryKeys.myStarsHistory });
  }, [balance, queryClient]);

  return { balance: balance ?? null };
}
