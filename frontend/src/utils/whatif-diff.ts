// What changed between two versions of a student's design, for the What-If
// diff overlay: added things glow green, changed ones blue.
//
// ERD elements are matched by canonical id first (draw.io keeps cell ids, and
// the parser numbers them by label, so an untouched element usually keeps its
// id), then by kind + label (a renumbering after a new element sorts in ahead
// of it). Tables by name, columns by name within their table.

import type { ErdView, ErdViewNode, Highlight, SchemaState, SchemaTable } from '@/types/whatif.types';

const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

function signature(n: ErdViewNode): string {
  return [n.kind, norm(n.label), n.weak ? 'w' : '', n.identifying ? 'i' : '', n.attribute_kind ?? ''].join('|');
}

export interface ErdDiff {
  highlights: Record<string, Highlight>;
  added: string[];
  changed: string[];
  removed: { label: string; kind: string }[];
}

export function diffErd(before: ErdView | null, after: ErdView | null): ErdDiff {
  const out: ErdDiff = { highlights: {}, added: [], changed: [], removed: [] };
  if (!after) return out;
  if (!before) return out;
  const beforeById = new Map(before.nodes.map((n) => [n.id, n]));
  const beforeByLabel = new Map(before.nodes.map((n) => [`${n.kind}|${norm(n.label)}`, n]));
  const matched = new Set<string>();
  for (const n of after.nodes) {
    const sameId = beforeById.get(n.id);
    const prev =
      sameId && sameId.kind === n.kind && norm(sameId.label) === norm(n.label)
        ? sameId
        : beforeByLabel.get(`${n.kind}|${norm(n.label)}`);
    if (!prev) {
      out.added.push(n.id);
      out.highlights[n.id] = 'new';
      continue;
    }
    matched.add(prev.id);
    if (signature(prev) !== signature(n)) {
      out.changed.push(n.id);
      out.highlights[n.id] = 'changed';
    }
  }
  for (const n of before.nodes) {
    if (!matched.has(n.id)) out.removed.push({ label: n.label, kind: n.kind });
  }
  return out;
}

export interface SchemaDiff {
  highlights: Record<string, Highlight>;
  addedTables: string[];
  addedColumns: string[];
  keyChanged: string[];
}

function keyOf(t: SchemaTable): string {
  return t.primary_key.map(norm).sort().join(',');
}

export function diffSchema(before: SchemaState | null, after: SchemaState | null): SchemaDiff {
  const out: SchemaDiff = { highlights: {}, addedTables: [], addedColumns: [], keyChanged: [] };
  if (!before || !after) return out;
  const prev = new Map(before.tables.map((t) => [norm(t.name), t]));
  for (const t of after.tables) {
    const old = prev.get(norm(t.name));
    if (!old) {
      out.addedTables.push(t.name);
      out.highlights[t.name] = 'new';
      continue;
    }
    const oldCols = new Set(old.columns.map((c) => norm(c.name)));
    for (const c of t.columns) {
      if (!oldCols.has(norm(c.name))) {
        out.addedColumns.push(`${t.name}.${c.name}`);
        out.highlights[`${t.name}.${c.name}`] = 'new';
      }
    }
    if (keyOf(old) !== keyOf(t)) {
      out.keyChanged.push(t.name);
      out.highlights[t.name] = 'changed';
      for (const c of t.primary_key) out.highlights[`${t.name}.${c}`] ??= 'changed';
    }
  }
  return out;
}
