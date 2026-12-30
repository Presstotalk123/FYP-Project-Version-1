'use client';

/**
 * The site the student's tables power (site.py): a small public website, one
 * page per thing the brief is about, filled with what the tables actually hold.
 *
 * Entries are drawn as real UI, not error text: a value the tables refused is
 * struck through, a fact with nowhere to go is a dashed gap, a row that should
 * not be there is tinted. Each state also carries its own icon and words. In an
 * audit season's Find step, entries are pickable: picking one picks its rows.
 */

import { useEffect, useMemo, useRef } from 'react';
import { Modal, Tooltip } from '@mantine/core';
import { IconAlertTriangle, IconArrowsMaximize, IconBan, IconCloudOff, IconCopy, IconCut } from '@tabler/icons-react';
import { usePrefersReducedMotion } from '@/components/home/Showcase';
import type { LiveSite as LiveSiteData, SiteEntry, SiteInstance, SitePage } from '@/types/whatif.types';
import s from './season.module.css';

export type SiteFocus = { type: string; key: string } | null;

const slugify = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

function pageOf(site: LiveSiteData, focus: SiteFocus): { page: SitePage | null; instance: SiteInstance | null } {
  const page =
    site.pages.find((p) => p.type === focus?.type) ?? site.pages.find((p) => p.open > 0) ?? site.pages[0] ?? null;
  if (!page) return { page: null, instance: null };
  const instance =
    page.instances.find((i) => i.key === focus?.key) ??
    page.instances.find((i) => i.open > 0) ??
    page.instances[0] ??
    null;
  return { page, instance };
}

function StateLine({ entry }: { entry: SiteEntry }) {
  if (entry.status === 'shown' || entry.status === 'pending' || !entry.label) return null;
  const Icon =
    entry.status === 'lost'
      ? IconCloudOff
      : entry.status === 'glitch'
        ? entry.kind === 'duplicate_entity'
          ? IconCopy
          : IconAlertTriangle
        : entry.status === 'partial'
          ? IconCut
          : IconBan;
  return (
    <div className={s.entryState}>
      <Icon size={14} stroke={2} aria-hidden />
      {entry.label}
    </div>
  );
}

function Entry({
  entry,
  focused,
  selectable,
  selected,
  onToggle,
}: {
  entry: SiteEntry;
  focused: boolean;
  selectable: boolean;
  selected: boolean;
  onToggle?: (entry: SiteEntry) => void;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const reduced = usePrefersReducedMotion();
  const previous = useRef(entry.status);

  // Land, glitch and heal: one short movement when an entry's state changes.
  useEffect(() => {
    const el = ref.current;
    const before = previous.current;
    previous.current = entry.status;
    if (!el || reduced || before === entry.status || typeof el.animate !== 'function') return;
    if (entry.status === 'shown') {
      el.animate(
        [
          { boxShadow: '0 0 0 3px color-mix(in srgb, var(--success) 35%, transparent)', transform: 'translateY(4px)', opacity: 0.6 },
          { boxShadow: '0 0 0 0 transparent', transform: 'none', opacity: 1 },
        ],
        { duration: 240, easing: 'ease-out' },
      );
    } else if (entry.status === 'missing' || entry.status === 'partial' || entry.status === 'lost') {
      el.animate(
        [{ transform: 'translateX(0)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(3px)' },
          { transform: 'translateX(-2px)' }, { transform: 'translateX(0)' }],
        { duration: 220, easing: 'ease-in-out' },
      );
    }
  }, [entry.status, reduced]);

  const body = (
    <>
      {entry.headline && <div className={s.entryHeadline}>{entry.headline}</div>}
      <StateLine entry={entry} />
      {entry.status === 'pending' ? (
        <>
          <div className={s.skeleton} style={{ width: '70%' }} />
          <div className={s.skeleton} style={{ width: '45%' }} />
        </>
      ) : (
        entry.chips.length > 0 && (
          <div className={s.chips}>
            {entry.chips.map((c) => (
              <span key={`${c.label}:${c.value}`} className={s.chip}>
                <span className={s.chipLabel}>{c.label}</span>
                <span className={s.chipValue}>{c.value}</span>
                {c.assumed && (
                  <Tooltip label="Akela assumed this value: no headline gave it" withArrow>
                    <span className={s.chipAssumed}>assumed</span>
                  </Tooltip>
                )}
              </span>
            ))}
          </div>
        )
      )}
      {entry.gaps.length > 0 && (
        <div className={s.gaps}>
          {entry.gaps.map((g) => (
            <span key={g} className={s.gapChip}>
              <IconCut size={12} aria-hidden /> {g}: nowhere to keep it
            </span>
          ))}
        </div>
      )}
    </>
  );

  const attrs = {
    className: s.entry,
    'data-status': entry.status,
    'data-focus': focused ? 'true' : undefined,
    'data-selected': selected ? 'true' : undefined,
  };
  if (selectable && entry.rows.length > 0) {
    return (
      <button type="button" {...attrs} ref={(el) => { ref.current = el; }} aria-pressed={selected}
        onClick={() => onToggle?.(entry)}>
        {body}
      </button>
    );
  }
  return (
    <div {...attrs} ref={(el) => { ref.current = el; }}>
      {body}
    </div>
  );
}

export interface LiveSiteProps {
  site: LiveSiteData;
  focus: SiteFocus;
  onFocus: (focus: SiteFocus) => void;
  /** The record an incident the student picked is about: its entries are ringed. */
  highlightRecord?: string | null;
  /** Find mode: entries can be picked. */
  selectable?: boolean;
  selected?: ReadonlySet<string>;
  onToggle?: (entry: SiteEntry) => void;
  /** Hide the "open the full site" button (inside the full view itself). */
  expanded?: boolean;
  onExpand?: () => void;
}

export function LiveSite({
  site,
  focus,
  onFocus,
  highlightRecord,
  selectable = false,
  selected,
  onToggle,
  expanded = false,
  onExpand,
}: LiveSiteProps) {
  const { page, instance } = useMemo(() => pageOf(site, focus), [site, focus]);
  const url = `${site.site.slug || 'site'}.akela.site/${page ? slugify(page.label) : ''}${
    instance ? `/${slugify(instance.title)}` : ''}`;

  return (
    <section className={s.site} style={{ ['--site-accent' as string]: site.site.accent }} aria-label={`${site.site.name}, the site your tables power`}>
      <div className={s.chrome}>
        <div className={s.dots} aria-hidden>
          <span />
          <span />
          <span />
        </div>
        <div className={s.url} title={url}>
          {url}
        </div>
        {!expanded && onExpand && (
          <Tooltip label="Open the full site" withArrow>
            <button type="button" className={s.navItem} onClick={onExpand} aria-label="Open the full site">
              <IconArrowsMaximize size={14} />
            </button>
          </Tooltip>
        )}
      </div>
      <div className={s.siteHead}>
        <span className={s.siteMark} aria-hidden />
        <div style={{ minWidth: 0 }}>
          <div className={s.siteName}>{site.site.name}</div>
          {site.site.tagline && <div className={s.siteTagline}>{site.site.tagline}</div>}
        </div>
      </div>
      <nav className={s.siteNav} aria-label="Site sections">
        {site.pages.map((p) => (
          <button key={p.type} type="button" className={s.navItem} data-active={p.type === page?.type}
            onClick={() => onFocus({ type: p.type, key: p.instances.find((i) => i.open > 0)?.key ?? p.instances[0]?.key ?? '' })}>
            {p.label}
            {p.open > 0 && <span className={s.openDot} aria-label={`${p.open} open`}>{p.open}</span>}
          </button>
        ))}
      </nav>
      {page && page.instances.length > 1 && (
        <div className={s.names} role="tablist" aria-label={page.label}>
          {page.instances.map((i) => (
            <button key={i.key} type="button" role="tab" aria-selected={i.key === instance?.key}
              className={s.namePill} data-active={i.key === instance?.key} data-open={i.open > 0}
              onClick={() => onFocus({ type: page.type, key: i.key })}>
              {i.title}
            </button>
          ))}
        </div>
      )}
      {instance ? (
        <div className={s.page} style={expanded ? undefined : { maxHeight: 420, overflowY: 'auto' }}>
          <div className={s.hero}>
            <div className={s.heroTitle}>{instance.title}</div>
            <div className={s.heroMeta}>
              {page?.type} · {instance.entries.length} {instance.entries.length === 1 ? 'entry' : 'entries'}
            </div>
          </div>
          {instance.entries.map((e) => (
            <Entry key={e.id} entry={e} focused={!!highlightRecord && e.record_id === highlightRecord}
              selectable={selectable} selected={!!selected?.has(e.id)} onToggle={onToggle} />
          ))}
        </div>
      ) : (
        <div className={s.emptyPage}>Nothing on the site yet.</div>
      )}
    </section>
  );
}

/** The same site, full size, over the workspace. */
export function LiveSiteModal({ opened, onClose, ...props }: LiveSiteProps & { opened: boolean; onClose: () => void }) {
  return (
    <Modal opened={opened} onClose={onClose} size={720} title={props.site.site.name} centered>
      <LiveSite {...props} expanded />
    </Modal>
  );
}
