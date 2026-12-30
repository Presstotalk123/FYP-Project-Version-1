'use client';

/**
 * The season's headlines, one at a time. The student calls each one before it
 * lands ("Handles it" / "Breaks it"); the card then turns over to show what the
 * tables did. Calls are final (the server keeps the first), so the streak is
 * honest. When every headline is in, the card sums the season up.
 */

import { useEffect, useMemo, useState } from 'react';
import { Fraunces } from 'next/font/google';
import { Button } from '@mantine/core';
import { IconArrowRight, IconCheck, IconFlame, IconShieldCheck, IconBolt, IconX } from '@tabler/icons-react';
import type { TickerItem } from '@/types/whatif.types';
import s from './season.module.css';

const display = Fraunces({ subsets: ['latin'], weight: ['600'], variable: '--font-display' });

/** How long a result stays up before the next headline, unless the student moves on first. */
const RESULT_MS = 2600;

function streakOf(items: TickerItem[]): number {
  let n = 0;
  for (const it of items) {
    if (it.call === null) break;
    if (it.correct === null) continue;        // Akela could not place it: not counted either way
    n = it.correct ? n + 1 : 0;
  }
  return n;
}

export function SeasonTicker({
  items,
  label,
  final = false,
  closed = false,
  onCall,
}: {
  items: TickerItem[];
  /** "Season 2", "Final season". */
  label: string;
  final?: boolean;
  /** The season is closed: nothing left to fix. */
  closed?: boolean;
  /** Resolves false when the call did not go through (the card stays on the headline). */
  onCall: (recordId: string, call: 'fits' | 'breaks') => Promise<boolean>;
}) {
  const [showing, setShowing] = useState<string | null>(null);
  const [busy, setBusy] = useState<'fits' | 'breaks' | null>(null);
  const next = items.find((i) => i.call === null) ?? null;
  const shown = showing ? items.find((i) => i.record_id === showing && i.call !== null) ?? null : null;
  const called = items.filter((i) => i.call !== null).length;
  const streak = useMemo(() => streakOf(items), [items]);
  const right = items.filter((i) => i.correct === true).length;
  const judged = items.filter((i) => i.correct !== null).length;

  useEffect(() => {
    if (!showing || !next) return;
    const t = window.setTimeout(() => setShowing(null), RESULT_MS);
    return () => window.clearTimeout(t);
  }, [showing, next]);

  const call = async (choice: 'fits' | 'breaks') => {
    if (!next || busy) return;
    setBusy(choice);
    try {
      if (await onCall(next.record_id, choice)) setShowing(next.record_id);
    } finally {
      setBusy(null);
    }
  };

  const current = shown ?? next;
  const position = current ? items.findIndex((i) => i.record_id === current.record_id) + 1 : items.length;

  return (
    <section className={`${s.ticker} ${display.variable}`} aria-live="polite" aria-label="Headlines">
      <div className={s.tickerBody}>
        <div className={s.tickerKicker}>
          <span className={s.kicker}>
            {label} · {current ? `Headline ${position} of ${items.length}` : 'Played'}
          </span>
          {streak >= 2 && (
            <span className={s.streak} title="Calls right in a row">
              <IconFlame size={14} aria-hidden /> {streak}
            </span>
          )}
        </div>

        {shown ? (
          <>
            <div className={s.headline}>{shown.headline}</div>
            <div className={s.callResult}>
              {shown.correct === null ? (
                <IconShieldCheck size={20} color="var(--text-muted)" aria-hidden />
              ) : shown.correct ? (
                <IconCheck size={20} color="var(--success)" aria-hidden />
              ) : (
                <IconX size={20} color="var(--error)" aria-hidden />
              )}
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className={s.callVerdict}>
                  {shown.correct === null
                    ? 'Not counted'
                    : shown.correct
                      ? 'You called it'
                      : 'Not what happened'}
                </div>
                <div className={s.callDetail}>
                  {shown.actual === 'breaks' ? shown.label || 'Your tables could not take it.' : 'It landed on the site.'}
                </div>
              </div>
              <Button size="xs" variant="subtle" rightSection={<IconArrowRight size={14} />} onClick={() => setShowing(null)}>
                {next ? 'Next' : 'Season summary'}
              </Button>
            </div>
          </>
        ) : next ? (
          <>
            <div className={s.headline}>{next.headline}</div>
            <div className={s.calls}>
              <button type="button" className={s.callBtn} data-kind="fits" disabled={!!busy} onClick={() => call('fits')}>
                <IconShieldCheck size={16} aria-hidden /> {busy === 'fits' ? 'Landing…' : 'Handles it'}
              </button>
              <button type="button" className={s.callBtn} data-kind="breaks" disabled={!!busy} onClick={() => call('breaks')}>
                <IconBolt size={16} aria-hidden /> {busy === 'breaks' ? 'Landing…' : 'Breaks it'}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className={s.headline}>
              {judged ? `${right} of ${judged} called right` : 'Season played'}
            </div>
            <div className={s.callDetail}>
              {final
                ? 'That was the final season, on your own. Your report is ready.'
                : closed
                  ? 'Season closed. Your design holds every headline so far.'
                  : 'Fix what broke in your diagram and tables, then replay the season.'}
            </div>
          </>
        )}
      </div>
      <div className={s.progress} aria-hidden>
        <div className={s.progressFill} style={{ width: `${items.length ? (100 * called) / items.length : 0}%` }} />
      </div>
    </section>
  );
}
