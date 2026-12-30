'use client';

/**
 * One season, laid out for a laptop screen: the student's diagram and tables in
 * the centre (SeasonWorkspace, or the audit lanes of MigrationStep), and the
 * live panel on the right: the headlines, what broke, and the site the tables
 * power. Renders two grid cells of the run's shell (WhatIfWorkspace).
 */

import { useMemo, useState } from 'react';
import { ActionIcon, Badge, Group, Loader, Text, Tooltip } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconLayoutSidebarRightCollapse, IconLayoutSidebarRightExpand, IconLockAccess } from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/services/query-keys';
import { whatIfService } from '@/services/whatif.service';
import { getApiErrorMessage } from '@/utils/api-error';
import type {
  ClueResponse, InjectionKind, LiveSite as LiveSiteData, SiteEntry, SiteIncident, StepStatus, WhatIfStep,
} from '@/types/whatif.types';
import { AskDrawer } from './AskDrawer';
import { IncidentBoard } from './IncidentBoard';
import { LiveSite, LiveSiteModal, type SiteFocus } from './LiveSite';
import { rowId } from './LiveTableGrid';
import { MigrationStep } from './MigrationStep';
import { SeasonTicker } from './SeasonTicker';
import { SeasonWorkspace, type WorkspaceMark } from './SeasonWorkspace';
import { StabilityMeter } from './StabilityMeter';
import s from './season.module.css';

const STATUS: Record<StepStatus, { label: string; color: string }> = {
  predict: { label: 'Playing', color: 'violet' },
  revise: { label: 'Incidents open', color: 'yellow' },
  complete: { label: 'Closed', color: 'green' },
  unresolved: { label: 'Moved on', color: 'orange' },
};

export function seasonLabel(step: { kind: string; step_index: number }): string {
  if (step.kind === 'stress_test') return 'Final season';
  return step.kind === 'migration' ? `Season ${step.step_index} · Audit` : `Season ${step.step_index}`;
}

function SeasonHead({ step }: { step: WhatIfStep }) {
  const status = step.kind === 'migration' && step.status === 'predict'
    ? { label: 'Find the bad data', color: 'violet' }
    : STATUS[step.status];
  const final = step.kind === 'stress_test';
  return (
    <div className={`${s.panel} ${s.seasonHead}`}>
      <span className={s.kicker}>{seasonLabel(step)}</span>
      <Tooltip label={step.scenario.narrative || step.scenario.change} multiline w={360} withArrow
        disabled={!step.scenario.narrative}>
        <span className={s.seasonTitle}>{step.scenario.title}</span>
      </Tooltip>
      <span className={s.seasonChange} title={step.scenario.change}>
        {step.scenario.change}
      </span>
      <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
        {final && (
          <Badge color="grape" variant="light" leftSection={<IconLockAccess size={12} />}>
            On your own
          </Badge>
        )}
        <Badge color={status.color} variant="light">
          {status.label}
        </Badge>
        {!final && step.status !== 'predict' && step.status !== 'complete' && <AskDrawer stepId={step.id} />}
      </span>
    </div>
  );
}

export function SeasonStep({
  stepId,
  liveCollapsed,
  onToggleLive,
  onRunChanged,
}: {
  stepId: number;
  liveCollapsed: boolean;
  onToggleLive: () => void;
  /** The run moved on: a season closed, the final season ended. */
  onRunChanged: () => void;
}) {
  const queryClient = useQueryClient();
  const stepKey = queryKeys.whatifStep(stepId);
  const siteKey = queryKeys.whatifSite(stepId);
  const { data: step } = useQuery({ queryKey: stepKey, queryFn: () => whatIfService.getStep(stepId) });
  const { data: site, error: siteError } = useQuery({ queryKey: siteKey, queryFn: () => whatIfService.getSite(stepId) });
  const [focus, setFocus] = useState<SiteFocus>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [clues, setClues] = useState<Record<string, ClueResponse>>({});
  const [expanded, setExpanded] = useState(false);
  // An audit season's Find: one selection whether picked on the site or in the tables.
  const [findPicks, setFindPicks] = useState<Map<string, InjectionKind | null>>(() => new Map());
  const [findTag, setFindTag] = useState<InjectionKind>('workaround_key');

  const records = useMemo(() => [...(step?.earlier_records ?? []), ...(step?.records ?? [])], [step]);
  const headlineOf = (id: string) => {
    const r = records.find((x) => x.id === id);
    return r?.headline || r?.summary;
  };
  const active = site?.incidents.find((i) => i.id === activeId) ?? null;
  const mark: WorkspaceMark | null = active
    ? { table: active.anchors.table, erdIds: active.anchors.erd_ids, label: active.label }
    : null;

  if (!step) {
    return (
      <main className={s.main} style={{ gridColumn: '2 / -1', placeItems: 'center' }}>
        <Loader />
      </main>
    );
  }

  const final = step.kind === 'stress_test';
  const audit = step.kind === 'migration';
  const putSite = (next: LiveSiteData) => queryClient.setQueryData(siteKey, next);

  const call = async (recordId: string, choice: 'fits' | 'breaks'): Promise<boolean> => {
    try {
      const out = await whatIfService.call(step.id, recordId, choice);
      putSite(out.site);
      queryClient.setQueryData(stepKey, out.step);
      if (out.step.status !== step.status) onRunChanged();
      return true;
    } catch (err) {
      notifications.show({ color: 'red', title: 'The headline did not land', message: getApiErrorMessage(err) });
      return false;
    }
  };

  const clue = async (incident: SiteIncident) => {
    if (!incident.record_id) return;
    try {
      const out = await whatIfService.clue(step.id, incident.record_id);
      setClues((c) => ({ ...c, [out.record_id]: out }));
    } catch (err) {
      notifications.show({ color: 'red', title: 'No clue just now', message: getApiErrorMessage(err) });
    }
  };

  const select = (incident: SiteIncident) => {
    setActiveId((id) => (id === incident.id ? null : incident.id));
    if (incident.pages[0]) setFocus(incident.pages[0]);
  };

  const refreshStep = () => queryClient.invalidateQueries({ queryKey: stepKey });

  const finding = audit && step.status === 'predict';
  const entryRows = (entry: SiteEntry) => entry.rows.map((r) => rowId(r.table, r.row_key));
  const pickedEntries = new Set<string>();
  if (finding && site) {
    for (const page of site.pages) {
      for (const inst of page.instances) {
        for (const e of inst.entries) {
          const ids = entryRows(e);
          if (ids.length && ids.every((id) => findPicks.has(id))) pickedEntries.add(e.id);
        }
      }
    }
  }
  const toggleEntry = (entry: SiteEntry) =>
    setFindPicks((m) => {
      const next = new Map(m);
      const ids = entryRows(entry);
      if (ids.every((id) => next.has(id))) ids.forEach((id) => next.delete(id));
      else ids.forEach((id) => next.set(id, findTag));
      return next;
    });

  const siteProps = site
    ? {
        site,
        focus,
        onFocus: setFocus,
        highlightRecord: active?.record_id ?? null,
        onExpand: () => setExpanded(true),
        selectable: finding,
        selected: pickedEntries,
        onToggle: toggleEntry,
      }
    : null;

  return (
    <>
      {audit ? (
        <main className={s.mainScroll}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 1200, margin: '0 auto' }}>
            <SeasonHead step={step} />
            <MigrationStep
              step={step}
              onResolved={onRunChanged}
              onMovedOn={async () => {
                await refreshStep();
                onRunChanged();
              }}
              onChanged={() => queryClient.invalidateQueries({ queryKey: siteKey })}
              selected={findPicks}
              setSelected={setFindPicks}
              tag={findTag}
              setTag={setFindTag}
            />
          </div>
        </main>
      ) : (
        <main className={s.main}>
          <SeasonHead step={step} />
          <SeasonWorkspace
            key={step.id}
            step={step}
            mark={mark}
            onClearMark={() => setActiveId(null)}
            canReplay={step.status !== 'predict'}
            onReplayed={(result) => {
              if (result.site) putSite(result.site);
              refreshStep();
            }}
            onFixed={(out) => {
              putSite(out.site);
              queryClient.setQueryData(stepKey, out.step);
              if (out.resolution.resolved) {
                setActiveId(null);
                onRunChanged();
              }
            }}
            onMovedOn={async () => {
              await refreshStep();
              onRunChanged();
            }}
          />
        </main>
      )}

      {liveCollapsed ? (
        <aside className={s.liveStrip} aria-label="Live panel (collapsed)">
          <Tooltip label="Show the live panel" position="left" withArrow>
            <ActionIcon variant="subtle" color="gray" onClick={onToggleLive} aria-label="Show the live panel">
              <IconLayoutSidebarRightExpand size={18} />
            </ActionIcon>
          </Tooltip>
          {site && (
            <>
              <StabilityMeter value={site.stability} size={30} />
              <Tooltip label={`${site.incidents.length} open`} position="left" withArrow>
                <span className={s.openDot}>{site.incidents.length}</span>
              </Tooltip>
            </>
          )}
        </aside>
      ) : (
        <aside className={s.live} aria-label="Live panel">
          <div className={s.liveHead}>
            <span className={s.sectionLabel}>Live</span>
            <Tooltip label="Hide the live panel" position="left" withArrow>
              <ActionIcon variant="subtle" color="gray" size="sm" onClick={onToggleLive} aria-label="Hide the live panel">
                <IconLayoutSidebarRightCollapse size={16} />
              </ActionIcon>
            </Tooltip>
          </div>
          {siteError && !site && (
            <Text size="sm" c="red.8">
              The site could not load: {getApiErrorMessage(siteError)}
            </Text>
          )}
          {!site && !siteError && (
            <Group justify="center" py="xl">
              <Loader size="sm" />
            </Group>
          )}
          {site && siteProps && (
            <>
              {!audit && site.ticker.length > 0 && (
                <SeasonTicker items={site.ticker} label={seasonLabel(step)} final={final}
                  closed={step.status === 'complete' || step.status === 'unresolved'} onCall={call} />
              )}
              {(step.status !== 'predict' || site.incidents.length > 0) && (
                <IncidentBoard site={site} activeId={activeId} onSelect={select} clues={clues}
                  onClue={audit ? undefined : clue} cluesOff={final} headlineOf={headlineOf} />
              )}
              {finding && (
                <Text size="xs" c="dimmed">
                  Something on the site look wrong? Click it to mark it, the same as its row in the tables.
                </Text>
              )}
              <LiveSite {...siteProps} />
              <LiveSiteModal {...siteProps} opened={expanded} onClose={() => setExpanded(false)} />
            </>
          )}
        </aside>
      )}
    </>
  );
}

