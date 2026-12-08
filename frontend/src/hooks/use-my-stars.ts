import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { pointsService } from '@/services/points.service';
import { queryKeys } from '@/services/query-keys';

/**
 * A student's star balance for the nav. Stars are credited server-side when this is
 * fetched, and the app cache never refetches on its own, so it is refreshed on every
 * page change (`pathname`) — e.g. "Save and Exit" on a completed lab lands on another
 * page and the new total appears. Disabled (no request) for staff and visitors.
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

  return { balance: query.data?.balance ?? null };
}
