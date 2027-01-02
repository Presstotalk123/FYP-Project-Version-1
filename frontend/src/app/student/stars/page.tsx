'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Table, Text } from '@mantine/core';
import { IconDiamond, IconFlame, IconSchool, IconTargetArrow, IconTrophy, type Icon } from '@tabler/icons-react';
import { ProtectedRoute } from '@/components/common/ProtectedRoute';
import { DashboardLayout } from '@/components/common/DashboardLayout';
import { Pager, usePagedRows } from '@/components/common/Pager';
import { UserRole } from '@/types/user.types';
import { pointsService } from '@/services/points.service';
import { queryKeys } from '@/services/query-keys';
import type { TierName } from '@/types/points.types';

const IconRefresh = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/>
    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
  </svg>
);

const TIER_ORDER: TierName[] = ['basic', 'intermediate', 'advanced', 'master'];
const TIER_LABEL: Record<TierName, string> = {
  basic: 'Basic', intermediate: 'Intermediate', advanced: 'Advanced', master: 'Master',
};
const TIER_CLASS: Record<TierName, string> = {
  basic: 'neutral', intermediate: 'badge-info', advanced: 'brand-badge', master: 'badge-success',
};

const BADGE_ICON: Record<string, Icon> = {
  first_attempt: IconTargetArrow,
  consecutive_30_days: IconFlame,
  semester: IconSchool,
  perfectionist: IconDiamond,
};

function BadgeArt({ badgeKey, earned }: { badgeKey: string; earned: boolean }) {
  const BadgeIcon = BADGE_ICON[badgeKey] ?? IconTrophy;
  return (
    <div
      aria-hidden="true"
      style={{
        width: 72,
        height: 72,
        borderRadius: '50%',
        display: 'grid',
        placeItems: 'center',
        background: 'var(--brand-alice)',
        color: 'var(--brand-lilac)',
        opacity: earned ? 1 : 0.35,
        filter: earned ? undefined : 'grayscale(1)',
      }}
    >
      <BadgeIcon size={40} stroke={1.5} />
    </div>
  );
}

function formatEarned(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

export default function StudentStarsPage() {
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);

  const historyQuery = useQuery({
    queryKey: queryKeys.myStarsHistory,
    queryFn: () => pointsService.getMyHistory(),
    // Reloads on open only once marked out of date (refreshStars, or a balance change).
    refetchOnMount: true,
  });
  const data = historyQuery.data;
  const paged = usePagedRows(data?.events ?? [], '');

  // Fetching the history also credits newly earned stars, so refresh the nav count too.
  const refresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.myStarsHistory }),
        queryClient.invalidateQueries({ queryKey: queryKeys.myStars }),
        queryClient.invalidateQueries({ queryKey: queryKeys.myStarBadges }),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  const error = historyQuery.error
    ? (historyQuery.error as { response?: { data?: { detail?: string } } }).response?.data?.detail
      ?? 'Could not load your stars.'
    : null;

  return (
    <ProtectedRoute requiredRole={UserRole.STUDENT}>
      <DashboardLayout>
        <div className="page-head">
          <div>
            <h2>My Stars</h2>
            <p>Stars and badges you&apos;ve earned for completing practice and quests, and how to earn more.</p>
          </div>
          <div className="button-row">
            <button className="btn btn-secondary" onClick={refresh} disabled={refreshing} title="Reload latest data from the server">
              <IconRefresh />
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        </div>

        {historyQuery.isLoading && (
          <div className="loading-center">
            <div className="spinner" />
            <span>Loading your stars…</span>
          </div>
        )}

        {error && (
          <div className="da-alert alert-error" role="alert">
            <strong>Error</strong>
            <span>{error}</span>
          </div>
        )}

        {!historyQuery.isLoading && !error && data && (
          <>
            {/* Earned never goes down; available is what's left after spending (quest hints). */}
            <div className="grid-2" style={{ marginBottom: 26, maxWidth: 736 }}>
              <article className="card metric">
                <div>
                  <span style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    Stars earned
                  </span>
                  <strong>⭐ {data.summary.lifetime}</strong>
                </div>
              </article>
              <article className="card metric">
                <div>
                  <span style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    Stars available
                  </span>
                  <strong>⭐ {data.summary.balance}</strong>
                </div>
              </article>
            </div>

            <h3 style={{ margin: '4px 0 12px' }}>Badges</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 14, marginBottom: 26 }}>
              {data.badges.map((b) => (
                <article key={b.key} className="card" style={{ display: 'grid', gap: 8, justifyItems: 'center', textAlign: 'center' }}>
                  <BadgeArt badgeKey={b.key} earned={!!b.earned_at} />
                  <strong>{b.name}</strong>
                  <Text size="sm" c="dimmed">{b.description}</Text>
                  {b.earned_at ? (
                    <span className="badge badge-success">✓ Earned {formatEarned(b.earned_at)} · ⭐ +{b.stars}</span>
                  ) : (
                    <span className="badge neutral" title={b.condition}>⭐ +{b.stars} · {b.condition}</span>
                  )}
                </article>
              ))}
            </div>

            {data.tiers && (
              <>
                <h3 style={{ margin: '4px 0 6px' }}>Topic badges</h3>
                <Text size="sm" c="dimmed" mb={12}>
                  {TIER_LABEL.basic} needs {data.tiers.thresholds.basic} completed quest or solved practice question in a
                  topic; {TIER_ORDER.slice(1).map((t) => `${TIER_LABEL[t]} (${data.tiers!.thresholds[t]})`).join(', ')} count
                  quests scored 80% or more and solved practice questions. At most {data.tiers.daily_limit} per topic count
                  each day.
                </Text>
                {data.tiers.topics.length === 0 ? (
                  <div className="da-alert alert-info" style={{ marginBottom: 26 }}>
                    <strong>No topics started yet</strong>
                    <span>Complete a quest or solve a practice question to earn Basic in its topic.</span>
                  </div>
                ) : (
                  <div className="card" style={{ marginBottom: 26, padding: 0, overflowX: 'auto' }}>
                    <Table striped>
                      <Table.Thead>
                        <Table.Tr>
                          <Table.Th>Topic</Table.Th>
                          <Table.Th>Tier</Table.Th>
                          <Table.Th>Progress</Table.Th>
                        </Table.Tr>
                      </Table.Thead>
                      <Table.Tbody>
                        {data.tiers.topics.map((t) => (
                          <Table.Tr key={t.topic}>
                            <Table.Td>{t.label}</Table.Td>
                            <Table.Td>
                              {t.tier
                                ? <span className={`badge ${TIER_CLASS[t.tier]}`}>{TIER_LABEL[t.tier]}</span>
                                : <Text c="dimmed" size="sm">—</Text>}
                            </Table.Td>
                            <Table.Td>
                              <Text size="sm">
                                {t.next_tier
                                  ? `${t.counted} of ${t.next_threshold} to ${TIER_LABEL[t.next_tier]}`
                                  : `${t.counted} counted · Master reached`}
                              </Text>
                            </Table.Td>
                          </Table.Tr>
                        ))}
                      </Table.Tbody>
                    </Table>
                  </div>
                )}
                {data.tiers.topics_not_started > 0 && (
                  <Text size="sm" c="dimmed" mt={-14} mb={26}>
                    {data.tiers.topics_not_started} more {data.tiers.topics_not_started === 1 ? 'topic' : 'topics'} not started yet.
                  </Text>
                )}
              </>
            )}

            <h3 style={{ margin: '4px 0 12px' }}>How to earn stars</h3>
            <div className="card" style={{ marginBottom: 26, padding: 0, overflowX: 'auto' }}>
              <Table striped>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Do this</Table.Th>
                    <Table.Th ta="right">Stars</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {data.rules.map((r) => (
                    <Table.Tr key={r.label}>
                      <Table.Td>{r.label}</Table.Td>
                      <Table.Td ta="right"><Text size="sm" fw={600}>{r.stars}</Text></Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </div>

            <h3 style={{ margin: '4px 0 12px' }}>History</h3>
            {data.events.length === 0 ? (
              <div className="da-alert alert-info">
                <strong>No stars yet</strong>
                <span>Solve a practice question, complete a lab or pass a quest to earn your first stars.</span>
              </div>
            ) : (
              <>
                <div className="card" style={{ padding: 0, overflowX: 'auto', opacity: historyQuery.isFetching ? 0.6 : 1 }}>
                  <Table striped highlightOnHover>
                    <Table.Thead>
                      <Table.Tr>
                        <Table.Th>Date</Table.Th>
                        <Table.Th>Reason</Table.Th>
                        <Table.Th>Item</Table.Th>
                        <Table.Th ta="right">Stars</Table.Th>
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                      {paged.visible.map((e) => (
                        <Table.Tr key={e.id}>
                          <Table.Td><Text size="sm">{formatEarned(e.earned_at)}</Text></Table.Td>
                          <Table.Td>{e.label}</Table.Td>
                          <Table.Td>{e.item_title || <Text c="dimmed" size="sm">—</Text>}</Table.Td>
                          <Table.Td ta="right">
                            <Text size="sm" fw={700} c={e.amount >= 0 ? 'green' : 'red'}>
                              {e.amount >= 0 ? `+${e.amount}` : e.amount}
                            </Text>
                          </Table.Td>
                        </Table.Tr>
                      ))}
                    </Table.Tbody>
                  </Table>
                </div>
                <div style={{ marginTop: 12 }}><Pager paged={paged} /></div>
              </>
            )}
          </>
        )}
      </DashboardLayout>
    </ProtectedRoute>
  );
}
