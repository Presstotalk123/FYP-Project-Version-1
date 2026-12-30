'use client';

/**
 * How much of what has happened so far the site shows correctly: an arc and a
 * number, coloured by state (and labelled, so the colour is never alone).
 */

import { usePrefersReducedMotion } from '@/components/home/Showcase';

export function stabilityTone(value: number): { color: string; label: string } {
  if (value >= 90) return { color: 'var(--success)', label: 'Stable' };
  if (value >= 60) return { color: 'var(--warning)', label: 'Shaky' };
  return { color: 'var(--error)', label: 'Failing' };
}

export function StabilityMeter({ value, size = 36 }: { value: number; size?: number }) {
  const reduced = usePrefersReducedMotion();
  const stroke = 4;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, value));
  const tone = stabilityTone(clamped);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img"
      aria-label={`Site stability ${clamped}%: ${tone.label}`} style={{ flexShrink: 0 }}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--border)" strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={tone.color}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - clamped / 100)}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: reduced ? 'none' : 'stroke-dashoffset 400ms ease, stroke 200ms ease' }}
      />
    </svg>
  );
}
