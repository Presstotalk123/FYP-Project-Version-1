'use client';

/**
 * What the season broke, one card per record the site cannot show: the
 * headline, what went wrong in plain words, a visitor's complaint, and the
 * page it is on. Picking a card shows that page and marks the table and the
 * diagram element behind it in the workspace. A clue is a question that gets
 * more specific each time (template text: it points, never fixes).
 */

import { Button, Tooltip } from '@mantine/core';
import { IconAlertTriangle, IconBan, IconBulb, IconCircleCheck, IconCloudOff, IconCopy, IconCut } from '@tabler/icons-react';
import type { ClueResponse, LiveSite, SiteIncident } from '@/types/whatif.types';
import { StabilityMeter, stabilityTone } from './StabilityMeter';
import s from './season.module.css';

function KindIcon({ kind }: { kind: string | null }) {
  const props = { size: 14, stroke: 2, 'aria-hidden': true } as const;
  if (kind === 'lost') return <IconCloudOff {...props} />;
  if (kind === 'unstorable') return <IconCut {...props} />;
  if (kind === 'duplicate_entity') return <IconCopy {...props} />;
  if (kind && ['workaround_key', 'stuffed_field', 'invalid_value', 'orphan', 'overwritten_history'].includes(kind)) {
    return <IconAlertTriangle {...props} />;
  }
  return <IconBan {...props} />;
}

export function IncidentBoard({
  site,
  activeId,
  onSelect,
  clues,
  onClue,
  cluesOff = false,
  headlineOf,
}: {
  site: LiveSite;
  activeId: string | null;
  onSelect: (incident: SiteIncident) => void;
  clues: Record<string, ClueResponse>;
  onClue?: (incident: SiteIncident) => Promise<void>;
  /** The final season: on your own. */
  cluesOff?: boolean;
  headlineOf: (recordId: string) => string | undefined;
}) {
  const open = site.incidents.length;
  const tone = stabilityTone(site.stability);
  return (
    <section className={s.board} aria-label="Incidents">
      <div className={`${s.panel} ${s.meterRow}`}>
        <StabilityMeter value={site.stability} />
        <div style={{ minWidth: 0 }}>
          <div className={s.meterValue}>
            {site.stability}% <span style={{ fontWeight: 500, fontSize: 12.5, color: 'var(--text-muted)' }}>{tone.label}</span>
          </div>
          <div className={s.meterLabel}>
            {open === 0
              ? site.counts.pending > 0
                ? `${site.counts.pending} headline${site.counts.pending === 1 ? '' : 's'} still to come`
                : 'Everything played so far shows correctly'
              : `${open} incident${open === 1 ? '' : 's'} open`}
          </div>
        </div>
      </div>

      {open === 0 && site.counts.pending === 0 && (
        <div className={`${s.panel} ${s.allClear}`}>
          <IconCircleCheck size={18} aria-hidden /> All clear. The site shows every fact it has been given.
        </div>
      )}

      {site.incidents.map((inc) => {
        const clue = inc.record_id ? clues[inc.record_id] : undefined;
        const level = clue?.level ?? 0;
        const max = clue?.max_level ?? 3;
        const conflict = inc.conflicts_with ? headlineOf(inc.conflicts_with) : undefined;
        return (
          <div key={inc.id}>
            <button type="button" className={s.incident} data-active={inc.id === activeId} data-kind={inc.kind ?? undefined}
              onClick={() => onSelect(inc)} aria-pressed={inc.id === activeId}>
              <div className={s.incidentTitle}>{inc.headline}</div>
              <div className={s.incidentLabel}>
                <KindIcon kind={inc.kind} /> {inc.label}
              </div>
              {conflict && <div className={s.pageRef} style={{ marginTop: 2 }}>Clashes with: {conflict}</div>}
              {inc.complaint && <div className={s.complaint}>&ldquo;{inc.complaint}&rdquo;</div>}
              <div className={s.incidentFoot}>
                <span className={s.pageRef}>
                  {inc.pages.map((p) => `${p.type}: ${p.key}`).join(' · ') || 'Not on a page yet'}
                  {!inc.season && ' · from an earlier season'}
                </span>
              </div>
            </button>
            {inc.record_id && !cluesOff && onClue && (
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 4 }}>
                <Tooltip label={level >= max ? 'That is the most specific clue' : 'Each clue is more specific'} withArrow>
                  <Button size="compact-xs" variant="subtle" color="grape" leftSection={<IconBulb size={13} />}
                    disabled={level >= max} onClick={() => onClue(inc)}>
                    {level === 0 ? 'Clue' : 'Sharper clue'}
                    <span className={s.levelDots} aria-label={`Clue level ${level} of ${max}`}>
                      {Array.from({ length: max }, (_, i) => <span key={i} data-on={i < level} />)}
                    </span>
                  </Button>
                </Tooltip>
              </div>
            )}
            {clue && <div className={s.clue}>{clue.text}</div>}
          </div>
        );
      })}
    </section>
  );
}
