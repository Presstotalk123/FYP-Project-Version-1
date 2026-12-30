'use client';

/**
 * One event in the lab's Events tab: the brief's data, a new requirement, or
 * corrupt data that has arrived in the student's database. Each card shows
 * what it brought and what the database did with it, and is checked again
 * whenever the student thinks their design now handles it.
 *
 * Styled with SQL Labs' own classes (card, badge, btn) so the lab reads as
 * SQL Labs with events added, not a separate product.
 */

import { useState } from 'react';
import type { ClueResponse, InjectionKind, LabCard, LabCardOutcome } from '@/types/whatif.types';
import { AskDrawer } from './AskDrawer';
import { MoveOnButton } from './MoveOnButton';

const CORRUPT_KIND: Record<InjectionKind, string> = {
  workaround_key: 'entries bent to fit',
  overwritten_history: 'overwritten values',
  stuffed_field: 'two facts in one value',
  duplicate_entity: 'duplicates',
  invalid_value: 'impossible values',
  orphan: 'links to things that are gone',
};

function outcomeText(o: LabCardOutcome): { ok: boolean | null; text: string } {
  switch (o.outcome) {
    case 'stored':
      return { ok: true, text: 'Stored' };
    case 'key_collision':
      return { ok: false, text: `Refused: clashes with an entry already in ${o.table ?? 'a table'}` };
    case 'not_null':
      return { ok: false, text: `Refused: ${o.table ?? ''}${o.columns.length ? `.${o.columns.join(', ')}` : ''} cannot be empty` };
    case 'fk':
      return { ok: false, text: 'Refused: it refers to something that is not there' };
    case 'check':
      return { ok: false, text: `Refused by a rule on ${o.table ?? 'a table'}` };
    case 'unstorable':
      return { ok: false, text: `Stored, but nowhere to keep: ${o.unstorable_facts.join(', ')}` };
    default:
      return { ok: null, text: "Akela couldn't place this one. It does not count against you." };
  }
}

const STATUS: Record<LabCard['status'], { label: string; cls: string }> = {
  new: { label: 'New', cls: 'badge-info' },
  predict: { label: 'New', cls: 'badge-info' },
  revise: { label: 'Needs work', cls: 'badge-warn' },
  complete: { label: 'Done', cls: 'badge-success' },
  unresolved: { label: 'Moved on', cls: 'neutral' },
};

export function EventCard({
  card,
  current,
  busy,
  onCheck,
  onLoadBrief,
  onClue,
  clues,
  onMovedOn,
}: {
  card: LabCard;
  /** The card the student is working on (open by default). */
  current: boolean;
  busy: boolean;
  onCheck: (card: LabCard) => void;
  onLoadBrief: () => void;
  onClue: (card: LabCard, recordId: string) => void;
  clues: Record<string, ClueResponse>;
  onMovedOn: () => void;
}) {
  const [open, setOpen] = useState(current);
  const [more, setMore] = useState(false);
  const status = STATUS[card.status];
  const outcome = (id: string) => card.outcomes.find((o) => o.record_id === id);
  const res = card.resolution;
  const kindLabel = card.kind === 'brief' ? 'The brief' : card.kind === 'migration' ? 'Corrupt data' : 'New requirement';
  const accent = card.kind === 'migration' ? '#b45309' : card.kind === 'brief' ? 'var(--brand-lilac)' : 'var(--info)';
  const closed = card.status === 'complete' || card.status === 'unresolved';

  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden', borderLeft: `3px solid ${accent}` }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        style={{
          width: '100%', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8,
          padding: '10px 12px', background: 'transparent', border: 0, textAlign: 'left', cursor: 'pointer',
          font: 'inherit', color: 'inherit',
        }}
      >
        <span style={{ minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: 11, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase',
            color: 'var(--text-muted)' }}>
            {kindLabel}{card.index > 0 ? ` · Card ${card.index}` : ''}
          </span>
          <span style={{ display: 'block', fontSize: 14, fontWeight: 650, marginTop: 2 }}>{card.title}</span>
        </span>
        <span className={`badge ${status.cls}`} style={{ flexShrink: 0 }}>{status.label}</span>
      </button>

      {open && (
        <div style={{ padding: '0 12px 12px', display: 'grid', gap: 10 }}>
          <p style={{ margin: 0, fontSize: 13 }}>{card.change}</p>
          {card.narrative && (
            <div>
              <button type="button" className="btn btn-ghost" onClick={() => setMore((m) => !m)}
                style={{ minHeight: 24, padding: '0 6px', fontSize: 12 }}>
                {more ? 'Less' : 'More context'}
              </button>
              {more && <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--text-muted)' }}>{card.narrative}</p>}
            </div>
          )}

          {card.corruption && (
            <div className="da-alert alert-warn" role="status" style={{ fontSize: 12.5, display: 'grid', gap: 4 }}>
              <strong>
                {card.corruption.arrived} bad {card.corruption.arrived === 1 ? 'entry has' : 'entries have'} arrived in your
                tables
              </strong>
              <span>
                Kinds: {card.corruption.kinds.map((k) => CORRUPT_KIND[k] ?? k).join(', ')}. Find them with SELECT, clean
                them up, and make sure the real facts below are stored properly.
                {card.status === 'revise' && card.test_attempts > 0 && ` ${card.corruption.left} still in your data.`}
              </span>
            </div>
          )}

          {card.records.length > 0 && (
            <div style={{ display: 'grid', gap: 6 }}>
              <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase',
                color: 'var(--text-muted)' }}>
                {card.kind === 'migration' ? 'The real facts behind the bad data' : `Records (${card.records.length})`}
              </span>
              {card.records.map((r) => {
                const o = outcome(r.id);
                const view = o ? outcomeText(o) : { ok: null, text: card.kind === 'brief' ? 'Not loaded yet' : 'Not tried yet' };
                const clue = clues[r.id];
                return (
                  <div key={r.id} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '7px 9px',
                    background: view.ok === false ? '#fffbeb' : 'var(--surface)' }}>
                    <div style={{ fontSize: 13 }}>{r.headline || r.summary}</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 10px', marginTop: 4 }}>
                      {r.facts.map((f) => (
                        <span key={`${f.name}:${f.value}`} style={{ fontSize: 12 }}>
                          <span style={{ color: 'var(--text-muted)' }}>{f.name}</span>{' '}
                          <span style={{ fontWeight: 600 }}>{f.value}</span>
                        </span>
                      ))}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 6 }}>
                      <span style={{ fontSize: 12, fontWeight: 600,
                        color: view.ok === true ? 'var(--success)' : view.ok === false ? '#8a6100' : 'var(--text-muted)' }}>
                        {view.ok === true ? '✓ ' : view.ok === false ? '✗ ' : ''}{view.text}
                      </span>
                      {view.ok === false && card.kind === 'change' && card.step_id && !closed && (
                        <button type="button" className="btn btn-ghost" style={{ minHeight: 24, padding: '0 8px', fontSize: 12 }}
                          onClick={() => onClue(card, r.id)} disabled={(clue?.level ?? 0) >= (clue?.max_level ?? 3)}>
                          {clue ? 'Sharper clue' : 'Clue'}
                        </button>
                      )}
                    </div>
                    {clue && (
                      <div style={{ marginTop: 6, fontSize: 12.5, background: 'var(--surface-brand)', borderRadius: 6,
                        padding: '6px 8px' }}>
                        {clue.text}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {res && card.kind !== 'brief' && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <span className={`badge ${res.records_fit ? 'badge-success' : 'badge-danger'}`}>
                {res.records_fit ? '✓' : '✗'} Records stored
              </span>
              {res.migration_checks && (
                <>
                  <span className={`badge ${res.migration_checks.cleaned ? 'badge-success' : 'badge-danger'}`}>
                    {res.migration_checks.cleaned ? '✓' : '✗'} Bad data gone
                  </span>
                  <span className={`badge ${res.migration_checks.links ? 'badge-success' : 'badge-danger'}`}>
                    {res.migration_checks.links ? '✓' : '✗'} No broken links
                  </span>
                </>
              )}
              <span className={`badge ${res.agrees ? 'badge-success' : 'badge-danger'}`}>
                {res.agrees ? '✓' : '✗'} Diagram matches tables
              </span>
            </div>
          )}
          {res && !res.agrees && res.blocking.length > 0 && (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: 'var(--text-muted)' }}>
              {res.blocking.map((h) => <li key={`${h.kind}:${h.message}`}>{h.message}</li>)}
            </ul>
          )}

          {!closed && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {card.kind === 'brief' ? (
                <button type="button" className="btn btn-brand" style={{ minHeight: 32, fontSize: 13 }} disabled={busy}
                  onClick={onLoadBrief}>
                  {busy ? 'Loading…' : card.status === 'new' ? "Load the brief's data" : 'Load again'}
                </button>
              ) : (
                <button type="button" className="btn btn-brand" style={{ minHeight: 32, fontSize: 13 }} disabled={busy}
                  onClick={() => onCheck(card)}>
                  {busy ? 'Checking…' : 'Check'}
                </button>
              )}
              {card.step_id && card.kind !== 'brief' && <AskDrawer stepId={card.step_id} />}
              {card.step_id && card.can_move_on && <MoveOnButton stepId={card.step_id} onMovedOn={onMovedOn} />}
            </div>
          )}
          {card.status === 'complete' && card.kind !== 'brief' && card.test_attempts === 0 && (
            <span style={{ fontSize: 12.5, color: 'var(--success)' }}>Your design already handled this one.</span>
          )}
        </div>
      )}
    </div>
  );
}
