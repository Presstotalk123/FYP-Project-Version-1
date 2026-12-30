// What-If simulation payloads. Mirrors backend/app/services/erd_whatif/
// (erd_view.build, sandbox.introspect, consistency.check). No codegen: keep in
// step by hand (HANDOFF §14).

// ---- the student's own diagram (erd_view.build)

export type ErdNodeKind = 'entity' | 'relationship' | 'attribute' | 'isa';

export interface ErdViewNode {
  id: string; // canonical id: E1, R1, A1, S1
  kind: ErdNodeKind;
  label: string;
  // null when the element was described in words but never drawn
  x: number | null;
  y: number | null;
  w: number | null;
  h: number | null;
  weak?: boolean;
  identifying?: boolean;
  attribute_kind?: 'normal' | 'key' | 'multivalued' | 'derived' | 'composite_part' | 'unknown';
  owner_id?: string | null;
  drawn?: boolean;
}

export interface ErdViewEdge {
  id: string;
  from: string;
  to: string;
  kind: 'participant' | 'attribute' | 'isa' | 'bare' | 'other';
  relationship_id?: string;
  entity_id?: string;
  cardinality?: string | null;
  participation?: 'total' | 'partial' | null;
}

export interface ErdView {
  nodes: ErdViewNode[];
  edges: ErdViewEdge[];
  bounds: { x: number; y: number; w: number; h: number };
}

// ---- the student's database (sandbox.introspect)

export interface SchemaColumn {
  name: string;
  type: string;
  notnull: boolean;
  default_value: string | null;
  pk: boolean;
  pk_position: number;
}

export interface SchemaForeignKey {
  columns: string[];
  ref_table: string;
  ref_columns: string[];
  on_update: string;
  on_delete: string;
}

export interface SchemaTable {
  name: string;
  create_sql: string;
  columns: SchemaColumn[];
  primary_key: string[];
  foreign_keys: SchemaForeignKey[];
  unique: string[][];
  row_count: number;
  sample_data: { columns: string[]; rows: Record<string, unknown>[] };
}

export interface SchemaState {
  tables: SchemaTable[];
}

// ---- ERD <-> SQL (consistency.check)

export interface ConsistencyLink {
  erd_id: string;
  table: string | null;
}

export interface ConsistencyHint {
  kind: string;
  erd_ids: string[];
  table: string | null;
  column: string | null;
  message: string;
}

export interface ConsistencyResult {
  links: ConsistencyLink[];
  hints: ConsistencyHint[];
}

// ---- what the views paint

/** How an element is emphasised. One per element; the strongest wins. */
export type Highlight =
  | 'focus' // hovered, or linked to what is hovered
  | 'break' // a real failure lands here
  | 'mismatch' // ERD and SQL disagree here
  | 'new' // added since the previous version
  | 'changed'
  | 'hit' // the student predicted a break here, and there was one
  | 'missed' // a break the student did not predict
  | 'false_alarm'; // predicted, but nothing broke

/** Anchors: ERD elements by canonical id, tables by name, columns as "Table.column". */
export type AnchorType = 'erd' | 'table' | 'column' | 'record';

export interface Pin {
  anchor_type: AnchorType;
  anchor_id: string;
  level: number;
  text: string;
}

// ---- runs (endpoints/er_whatif.py)

export type WhatIfStage = 'implement' | 'whatif' | 'completed' | 'abandoned';

export interface WhatIfRunBrief {
  id: number;
  stage: WhatIfStage;
  outcome: string | null;
  created_at: string;
  updated_at: string;
}

/** GET /status: whether to offer What-If on a question, and why not. */
export interface WhatIfStatus {
  enabled: boolean;
  eligible: boolean;
  reason: string | null;
  message: string | null;
  sequences: WhatIfRunBrief[];
}

export interface StatementResult {
  index: number;
  sql: string;
  ok: boolean;
  error: string | null;
  /** The SQLite rewrite that ran in place of a MySQL-flavoured original. */
  ran_as: string | null;
  skipped: boolean;
}

export interface BuildResult {
  statements: StatementResult[];
  schema_ok: boolean;
  state: SchemaState;
  consistency: ConsistencyResult;
}

export interface RecordFact {
  name: string;
  value: string;
}

/** A record as domain facts: the same whatever the student's schema looks like. */
export interface ScenarioRecord {
  id: string;
  summary: string;
  facts: RecordFact[];
  /** How the season's ticker announces it (records written before the site have none). */
  headline?: string;
  /** The site pages it appears on. */
  about?: { page: string; key: string }[];
  /** What a site visitor would say if it went missing. */
  complaint?: string;
}

/** classify.py's outcomes. `real` ones are the design's; the others are Akela's. */
export type OutcomeKind =
  | 'stored'
  | 'key_collision'
  | 'not_null'
  | 'fk'
  | 'check'
  | 'type_mismatch'
  | 'unstorable'
  | 'silent_accept'
  | 'unmapped'
  | 'mapping_error'
  | 'timeout';

export interface InsertRow {
  table: string;
  values: Record<string, unknown>;
}

export interface RecordOutcome {
  record_id: string;
  outcome: OutcomeKind;
  real: boolean;
  table: string | null;
  columns: string[];
  error_text: string | null;
  unstorable_facts: string[];
  rows: InsertRow[];
  failed_row: InsertRow | null;
  conflicts_with?: {
    record_id: string | null;
    row: Record<string, unknown> | null;
    match: Record<string, unknown>;
  };
}

export interface OutcomeCounts {
  stored: number;
  real: number;
  unmapped: number;
  total: number;
}

export interface BaselineResult {
  schema_ok: boolean;
  statements: StatementResult[];
  state: SchemaState;
  consistency: ConsistencyResult;
  outcomes: RecordOutcome[];
  counts: OutcomeCounts;
  /** Every record the brief allows fits: What-If can begin. */
  passed: boolean;
  records: ScenarioRecord[];
}

export interface WhatIfSequence extends WhatIfRunBrief {
  max_steps: number;
  question: {
    id: number;
    title: string;
    problem_statement: string;
    difficulty_label: string | null;
  };
  erd: ErdView | null;
  schema_sql: string | null;
  schema_draft_sql: string | null;
  build: BuildResult | null;
  baseline: BaselineResult | null;
  steps: WhatIfStepBrief[];
  /** Every guided change is closed (or the design proved robust): the final round is next. */
  ready_for_final: boolean;
  robust: boolean;
}

// ---- steps (one requirement change each)

export type StepStatus = 'predict' | 'revise' | 'complete' | 'unresolved';

export interface WhatIfStepBrief {
  id: number;
  step_index: number;
  kind: 'change' | 'migration' | 'stress_test';
  status: StepStatus;
  title: string;
}

export interface Scenario {
  title: string;
  change: string;
  narrative: string;
  /** Akela found nothing this change breaks: "does your design already handle it?" */
  handles_it: boolean;
}

export interface PredictionInput {
  records: Record<string, 'fits' | 'breaks'>;
  markers: { anchor_type: AnchorType; anchor_id: string }[];
  reason?: string;
}

/** Where a change hurt the design (prediction.public): where, never why. */
export interface BreakView {
  id: string;
  kind: string;
  erd_ids: string[];
  tables: string[];
  columns: string[];
  record_ids: string[];
}

export interface Scorecard {
  records: { record_id: string; predicted: 'fits' | 'breaks' | null; actual: 'fits' | 'breaks'; correct: boolean }[];
  markers: { anchor_type: AnchorType; anchor_id: string; result: 'hit' | 'false_alarm'; break_ids: string[] }[];
  missed: string[];
  accuracy: {
    records_correct: number;
    records_total: number;
    breaks_found: number;
    breaks_total: number;
    false_alarms: number;
  };
}

export interface TestResult {
  statements: StatementResult[];
  schema_ok: boolean;
  erd: ErdView | null;
  xml_error: string | null;
  state: SchemaState;
  consistency: ConsistencyResult;
  outcomes: (RecordOutcome & { this_step?: boolean })[];
  counts: OutcomeCounts;
  probe_status: Record<string, 'resolved' | 'still_broken' | 'restructured'>;
  records_fit: boolean;
  test_attempts?: number;
  /** What closing the season with this revision would say. */
  resolution?: Resolution;
  site?: LiveSite;
}

export interface GradedCheck {
  id: string;
  status: 'pass' | 'fail' | 'partial' | 'not_applicable';
  brief_reason?: string;
  points?: number;
  dimension?: string;
  requirement_level?: string;
}

/** Whether a revision closes its season, decided by execution alone
 *  (steps.resolution): the records fit, the diagram still agrees with the
 *  tables, and an audit season's four checks pass. */
export interface Resolution {
  records_fit: boolean;
  agrees: boolean;
  /** ERD/SQL disagreements the revision introduced; each holds the season open. */
  blocking: ConsistencyHint[];
  migration_checks: { cleaned: boolean; preserved: boolean; reentered: boolean; links: boolean } | null;
  migration_ok: boolean;
  probe_status: Record<string, string>;
  resolved: boolean;
  /** The AI rubric's checks for the change: notes only, never gating. */
  advisory?: { id: string; status: GradedCheck['status']; brief_reason: string }[];
}

export interface StepSubmission {
  score: { percent?: number; earned_points?: number; total_points?: number } | null;
  checks: GradedCheck[] | null;
  resolution: Resolution | null;
  replay: TestResult | null;
  rationale: string | null;
}

export interface WhatIfStep extends WhatIfStepBrief {
  scenario: Scenario;
  records: ScenarioRecord[];
  /** Records already in the tables before this change. */
  earlier_records: ScenarioRecord[];
  rubric_status: 'pending' | 'ready' | 'failed';
  test_attempts: number;
  /** Enough tests to leave this change unresolved (run_policy.MOVE_ON_AFTER). */
  can_move_on: boolean;
  before: { erd: ErdView | null; schema_sql: string | null; xml: string | null; state: SchemaState };
  hint_level: number;
  prediction: PredictionInput | null;
  revealed: {
    outcomes: RecordOutcome[];
    state: SchemaState | null;
    consistency: ConsistencyResult | null;
    breaks: BreakView[];
    scorecard: Scorecard | null;
    pins: (Pin & { break_id?: string })[];
  } | null;
  draft: { xml: string | null; schema_sql: string | null };
  submission: StepSubmission | null;
  // dirty-data steps only
  live?: LiveView | null;
  find?: { selected: FoundRowInput[]; score: FindScore | null; injections: PublicInjection[] } | null;
  clean_sql?: string;
  migrate_sql?: string;
  clean_run?: DryRunResult | null;
  migrate_run?: DryRunResult | null;
}

export type SubmitEvent =
  | { event: 'status'; data: { phase: string; message: string } }
  | { event: 'result'; data: StepSubmission & { student_message?: string; migration?: DryRunResult } }
  | { event: 'done'; data: { resolved: boolean } }
  | { event: 'error'; data: { detail: string } };

// ---- dirty-data steps (find -> clean -> redesign -> load)

export const ROWID = '__rowid__';

export interface LiveTable {
  name: string;
  columns: string[];
  rows: Record<string, unknown>[];
  row_count: number;
}

export interface LiveView {
  tables: LiveTable[];
}

export type InjectionKind =
  | 'workaround_key'
  | 'overwritten_history'
  | 'stuffed_field'
  | 'duplicate_entity'
  | 'invalid_value'
  | 'orphan';

export interface FoundRowInput {
  table: string;
  row_key: string;
  tag?: InjectionKind | null;
}

export interface FindScore {
  found: string[];
  missed: string[];
  false_positive: { table: string; row_key: string }[];
  tags_right: number;
  total: number;
}

export interface PublicInjection {
  id: string;
  kind: InjectionKind;
  row_keys: { table: string; key: string }[];
  markers: string[];
}

export interface RowDiff {
  tables: Record<
    string,
    {
      status: 'kept' | 'dropped' | 'created';
      deleted: string[];
      updated: { key: string; changed: Record<string, [unknown, unknown]> }[];
      added: string[];
      kept: number;
    }
  >;
  moved: { from: { table: string; key: string }; to: { table: string; key: string } }[];
}

export interface DryRunResult {
  stage: 'clean' | 'migrate';
  scripts: { clean: StatementResult[]; migrate: StatementResult[] };
  scripts_ok: boolean;
  diff: RowDiff;
  live: LiveView;
  cleaned: boolean;
  left: { kind: InjectionKind; where: { marker: string; table: string; column: string }[] }[];
  real_deleted: Record<string, number>;
  tray: ScenarioRecord[];
  // migrate stage only
  ddl?: string;
  state?: SchemaState;
  consistency?: ConsistencyResult;
  xml_error?: string | null;
  reentry?: RecordOutcome[];
  lost?: string[];
  truth_missing?: string[];
  unstorable?: { record_id: string; facts: string[] }[];
  unjudged?: number;
  checks?: { cleaned: boolean; preserved: boolean; reentered: boolean; links: boolean };
  passed?: boolean;
  left_ids?: string[];
  found?: Record<string, boolean>;
}

// ---- the end of a run (run_policy, GET /report)

export type RunOutcome = 'completed' | 'completed_with_unresolved' | 'robust';

export interface ReportStep {
  step_index: number;
  kind: WhatIfStepBrief['kind'];
  status: StepStatus;
  label: string;
  title: string | null;
  change: string | null;
  categories: string[];
  accuracy: { records: number | null; breaks: number | null; false_alarms: number } | null;
  rationale: string | null;
  resolution: Resolution | null;
  /** What the season broke, and how much of it the student saw coming. */
  incidents?: { total: number; caught: number; predicted?: boolean };
  clues?: number;
  replays?: number;
}

export interface ReportVersion {
  label: string;
  step_index: number;
  erd: ErdView | null;
  state: SchemaState;
  title?: string | null;
  rationale?: string | null;
  schema_sql?: string | null;
}

export interface WhatIfReport {
  outcome: RunOutcome;
  max_steps: number;
  steps: ReportStep[];
  anticipation: { label: string; records: number | null; breaks: number | null; final: boolean }[];
  blind_spots: { category: string; label: string; caught: number; missed: number }[];
  versions: ReportVersion[];
  completed_at: string | null;
  site?: { name: string | null; accent: string | null };
  seasons?: { played: number; closed: number; unresolved: number };
  incidents?: { total: number; caught: number; predicted?: boolean };
  /** The AI grader's view of the final diagram: advisory notes, never a gate. */
  design_review?: DesignReview;
}

export interface DesignReview {
  status: 'pending' | 'ready' | 'failed' | 'skipped' | 'not_yet';
  score?: { percent?: number } | null;
  passed?: number;
  total?: number;
  notes?: { id: string; status: GradedCheck['status']; brief_reason: string; added_by_run: boolean }[];
}

// ---- staff: per-question settings and the audit

export interface WhatIfQuestionConfig {
  enabled: boolean;
  guidance_text: string;
  max_steps: number;
  scenario_mix: 'alternate' | 'change_only' | 'migration_only';
  /** Both deployment flag and staff toggle are on. */
  feature_enabled?: boolean;
}

export interface AuditStep {
  id: number;
  step_index: number;
  kind: WhatIfStepBrief['kind'];
  status: StepStatus;
  scenario: Scenario;
  records: ScenarioRecord[];
  probes: (Record<string, unknown> & { kind: string; explanation?: string })[];
  rejected_probes: (Record<string, unknown> & { kind: string; reason?: string; explanation?: string })[];
  injections: (Record<string, unknown> & { kind: string; explanation?: string; markers?: string[] })[];
  rejected_injections: (Record<string, unknown> & { kind: string; reason?: string })[];
  generation: Record<string, unknown>;
  accuracy: ReportStep['accuracy'];
  test_attempts: number;
  resolution: Resolution | null;
  incidents?: { total: number; caught: number; predicted?: boolean };
  clues?: number;
  rationale: string | null;
  staff_flag: boolean;
  staff_note: string | null;
  created_at: string;
}

export interface AuditRun {
  id: number;
  stage: WhatIfStage;
  outcome: string | null;
  created_at: string;
  student: { id: number; email: string; name: string | null; class_group: string | null };
  steps: AuditStep[];
  site?: { name: string; tagline: string; accent: string; slug: string; pages: { type: string; label: string }[] } | null;
  design_review?: DesignReview | null;
}

// ---- the live site (site.py, GET /steps/{id}/site)

export type SiteEntryStatus = 'shown' | 'partial' | 'missing' | 'lost' | 'pending' | 'skipped' | 'glitch';

export interface SiteChip {
  label: string;
  value: string;
  /** A value Akela had to assume: no fact gave it. */
  assumed: boolean;
}

export interface SiteEntry {
  id: string;
  /** null for a bad row of an audit season. */
  record_id: string | null;
  headline: string;
  status: SiteEntryStatus;
  kind: string | null;
  label: string;
  chips: SiteChip[];
  /** Facts the tables had nowhere to keep. */
  gaps: string[];
  season: boolean;
  /** The live rows this entry shows: picking the entry picks these. */
  rows: { table: string; row_key: string }[];
  injection_id?: string | null;
}

export interface SiteInstance {
  key: string;
  title: string;
  entries: SiteEntry[];
  open: number;
}

export interface SitePage {
  type: string;
  label: string;
  instances: SiteInstance[];
  open: number;
}

export interface SiteIncident {
  id: string;
  record_id: string | null;
  headline: string;
  complaint: string;
  kind: string | null;
  label: string;
  season: boolean;
  pages: { type: string; key: string }[];
  anchors: { table: string | null; columns: string[]; erd_ids: string[]; facts: string[] };
  conflicts_with: string | null;
}

export interface TickerItem {
  record_id: string;
  headline: string;
  call: 'fits' | 'breaks' | null;
  actual: 'fits' | 'breaks' | null;
  correct: boolean | null;
  label: string;
}

export interface LiveSite {
  site: { name: string; tagline: string; accent: string; slug: string };
  pages: SitePage[];
  incidents: SiteIncident[];
  /** Percent of the facts played so far that the site shows correctly. */
  stability: number;
  counts: { shown: number; open: number; pending: number };
  ticker: TickerItem[];
}

export interface CallResponse {
  call: TickerItem;
  site: LiveSite;
  step: WhatIfStep;
}

export interface ClueResponse {
  record_id: string;
  level: number;
  max_level: number;
  text: string;
}

export interface FixResponse {
  resolution: Resolution;
  replay: TestResult;
  site: LiveSite;
  step: WhatIfStep;
}

export interface MigrationFixResponse {
  resolution: Resolution;
  migration: DryRunResult;
  site: LiveSite;
  step: WhatIfStep;
}

// ---- the lab (endpoints/er_whatif.py, /sequences/{id}/lab): SQL Labs with event cards

export type LabCardKind = 'brief' | 'change' | 'migration';
export type LabCardStatus = 'new' | StepStatus;

export interface LabCardOutcome {
  record_id: string;
  outcome: OutcomeKind;
  real: boolean;
  table: string | null;
  columns: string[];
  error_text: string | null;
  unstorable_facts: string[];
}

export interface LabCard {
  id: string;
  /** null for the brief's card. */
  step_id: number | null;
  kind: LabCardKind;
  index: number;
  title: string;
  change: string;
  narrative: string;
  status: LabCardStatus;
  records: { id: string; headline: string; summary: string; facts: RecordFact[] }[];
  outcomes: LabCardOutcome[];
  resolution: Resolution | null;
  /** An audit card: how much bad data arrived and of what kinds, never which rows. */
  corruption: { arrived: number; kinds: InjectionKind[]; left: number } | null;
  test_attempts: number;
  can_move_on: boolean;
  created_at?: string;
}

export interface WhatIfLab extends WhatIfSequence {
  /** The live database, as SQL Labs' Database tab draws it. */
  state: SchemaState;
  xml: string;
  can_reset: boolean;
  /** What the student ran, oldest first; kept through a reset. */
  history: LabHistoryEntry[];
  cards: LabCard[];
  can_next: boolean;
  can_finish: boolean;
}

export interface LabHistoryEntry {
  sql: string;
  ok: boolean;
  error: string | null;
  statements: number;
  /** Rows the last query returned; null when nothing was queried. */
  rows: number | null;
  at: string;
}

export interface LabRunStatement {
  index: number;
  sql: string;
  ok: boolean;
  error: string | null;
  ran_as: string | null;
  skipped: boolean;
  rows?: number;
}

export interface LabRunResult {
  statements: LabRunStatement[];
  result: { columns: string[]; rows: unknown[][]; row_count: number; statement: number } | null;
  state: SchemaState;
  can_reset: boolean;
  history: LabHistoryEntry[];
}
