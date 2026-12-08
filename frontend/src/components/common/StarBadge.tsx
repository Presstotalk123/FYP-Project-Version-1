import type { StarInfo } from '@/hooks/use-star-badges';

export function StarBadge({ stars, title, mergedIntoCompleted = false }: {
  stars: StarInfo | null;
  title?: string;
  mergedIntoCompleted?: boolean;
}) {
  if (!stars) return null;
  if (stars.earned && mergedIntoCompleted) return null;
  return stars.earned ? (
    <span className="badge badge-success" title={title ?? 'Stars earned'}>⭐ +{stars.value} earned</span>
  ) : (
    <span className="badge neutral" title={title ?? 'Stars for completing this'}>⭐ +{stars.value}</span>
  );
}

export function starsSuffix(stars: StarInfo | null): string {
  return stars?.earned ? ` · ⭐ +${stars.value}` : '';
}
