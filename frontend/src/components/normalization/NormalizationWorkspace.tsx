'use client';

import { Fragment, useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ActionIcon, Alert, Badge, Button, Checkbox, Group, Loader, Modal, MultiSelect, Stack, Tabs, Text, Textarea, Tooltip } from '@mantine/core';
import { useElementSize } from '@mantine/hooks';
import { IconAlertTriangle, IconArrowBackUp, IconArrowForwardUp, IconArrowRight, IconArrowsSplit2, IconCheck, IconChevronDown, IconChevronRight, IconClipboardCheck, IconHistory, IconKey, IconLayoutDistributeVertical, IconPlus, IconTable, IconTrash, IconX } from '@tabler/icons-react';
import { ReactFlow, Background, BaseEdge, Controls, EdgeLabelRenderer, Handle, Position, MarkerType, type Edge, type EdgeProps, type Node, type NodeProps, type ReactFlowInstance } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useAuth } from '@/contexts/AuthContext';
import { useAssessmentTimer } from '@/contexts/AssessmentTimerContext';
import { useNormalizationDraft, type NormalizationDraft } from '@/hooks/use-normalization-draft';
import { useWarnBeforeUnload } from '@/hooks/use-warn-before-unload';
import { refreshStars } from '@/hooks/use-my-stars';
import { DescriptionMarkdown } from '@/components/common/DescriptionMarkdown';
import { normalizationService, normalizationError } from '@/services/normalization.service';
import { queryKeys } from '@/services/query-keys';
import type { NormalizationAttempt, NormalizationFD, NormalizationQuestion, NormalizationRelation, NormalizationStep } from '@/types/normalization.types';
import { NormalizationTutor } from './NormalizationTutor';
import styles from './NormalizationWorkspace.module.css';

const emptyFD = (): NormalizationFD => ({ lhs: [], rhs: [] });
const initialPaneWidths = { left: 352, right: 360 };
const cardWidth = 204;
const draftColumns = (width: number) => Math.max(1, Math.floor((width + 26) / 220));
const fdText = (fd: NormalizationFD) => `${fd.lhs.join(', ')} → ${fd.rhs.join(', ')}`;
const relation = (node_id: string, name = ''): NormalizationRelation => ({ node_id, name, attributes: [], primary_key: [] });

type HighlightRange = [start: number, end: number];

function addHighlight(ranges: HighlightRange[], selection: HighlightRange): HighlightRange[] {
  const highlights: HighlightRange[] = [];
  for (const [start, end] of [...ranges, selection].sort(([a], [b]) => a - b)) {
    const previous = highlights.at(-1);
    if (previous && start <= previous[1]) previous[1] = Math.max(previous[1], end);
    else highlights.push([start, end]);
  }
  return highlights;
}

function layoutPositions(relations: NormalizationRelation[], steps: NormalizationStep[],
  measurements: Record<string, { height: number }>) {
  const depth = new Map<string, number>([['root', 0]]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const step of steps) {
      const parentDepth = depth.get(step.parent_node_id);
      if (parentDepth === undefined) continue;
      for (const child of step.children) if (!depth.has(child.node_id)) {
        depth.set(child.node_id, parentDepth + 1); changed = true;
      }
    }
  }
  const groups = new Map<number, NormalizationRelation[]>();
  for (const r of relations) {
    const level = depth.get(r.node_id) ?? (r.node_id === 'root' ? 0 : 1);
    groups.set(level, [...(groups.get(level) ?? []), r]);
  }
  let y = 45;
  return Array.from(groups).sort(([left], [right]) => left - right).flatMap(([, group]) => {
    const positions = group.map((r, index) => ({
      node_id: r.node_id, x: 420 + (index - (group.length - 1) / 2) * 250, y,
    }));
    y += Math.max(...group.map(r => measurements[r.node_id]?.height ?? 44 + r.attributes.length * 31)) + 72;
    return positions;
  });
}

function DecompositionEdge({ id, sourceX, sourceY, targetX, targetY, markerEnd, style, label }: EdgeProps) {
  const branchY = sourceY + Math.max(0, Math.min(36, (targetY - sourceY) / 2));
  return <><BaseEdge id={id} path={`M ${sourceX},${sourceY} L ${sourceX},${branchY} L ${targetX},${branchY} L ${targetX},${targetY}`} markerEnd={markerEnd} style={style} />
    {label && <EdgeLabelRenderer><div className={`${styles.edgeLabel} nodrag nopan`} style={{ transform: `translate(-50%, -50%) translate(${sourceX}px, ${branchY}px)` }}>{String(label)}</div></EdgeLabelRenderer>}</>;
}
const edgeTypes = { decomposition: DecompositionEdge };

type RelationData = Record<string, unknown> & {
  relation: NormalizationRelation; leaf: boolean; editing: boolean; onKeyChange: (key: string[]) => void;
  onDecompose: () => void;
};
type DraftRelationData = Record<string, unknown> & {
  relation: NormalizationRelation;
  attributes: string[];
  onChange: (changes: Partial<Pick<NormalizationRelation, 'name' | 'attributes'>>) => void;
  onRemove?: () => void;
  label: string;
};
type RelationNode = Node<RelationData, 'relation'>;
type DraftRelationNode = Node<DraftRelationData, 'draftRelation'>;
type CanvasNode = RelationNode | DraftRelationNode;

function RelationCard({ data, selected }: NodeProps<RelationNode>) {
  const { relation: table, leaf, editing, onKeyChange, onDecompose } = data;
  return <div className={`${styles.relation} ${selected ? styles.selected : ''} ${!data.leaf ? styles.intermediate : ''}`}>
    <Handle type="target" position={Position.Top} />
    <div className={styles.relationHeader}><IconTable size={15} aria-hidden /><strong title={table.name}>{table.name}</strong></div>
    <div className={styles.attributes}>{table.attributes.map(attribute => {
      const isKey = table.primary_key.includes(attribute);
      const content = <><span title={attribute}>{attribute}</span>{isKey && <IconKey size={14} aria-hidden />}</>;
      const className = `${styles.attributeRow} ${isKey ? styles.key : ''}`;
      return leaf && !editing ? <Tooltip key={attribute} label={isKey ? 'Remove from proposed key' : 'Add to proposed key'} openDelay={500}>
        <button type="button" className={`${className} ${styles.attributeButton} nodrag nopan`}
          aria-label={`Propose ${attribute} as key`} aria-pressed={isKey} onClick={() => onKeyChange(isKey
            ? table.primary_key.filter(key => key !== attribute) : [...table.primary_key, attribute])}>{content}</button>
      </Tooltip> : <div key={attribute} className={className}>{content}</div>;
    })}</div>
    {leaf && selected && !editing && <button type="button" className={`${styles.splitTrigger} nodrag nopan`}
      aria-label={`Decompose ${table.name}`} onClick={event => { event.stopPropagation(); onDecompose(); }}>
      <IconArrowsSplit2 size={14} aria-hidden /><span>Decompose</span>
    </button>}
    <Handle type="source" position={Position.Bottom} />
  </div>;
}

function DraftRelationCard({ data }: NodeProps<DraftRelationNode>) {
  const { relation: child, attributes, label, onChange, onRemove } = data;
  return <div className={`${styles.relation} ${styles.draftRelation} nodrag nopan`} role="group" aria-label={label}>
    <Handle type="target" position={Position.Top} />
    <div className={styles.relationHeader}>
      <IconTable size={15} aria-hidden />
      <input className={styles.draftName} aria-label={`${label} name`} value={child.name} maxLength={100}
        onChange={event => onChange({ name: event.currentTarget.value })} />
      {onRemove && <ActionIcon variant="subtle" size="sm" className={styles.removeDraft} aria-label={`Remove ${label.toLowerCase()}`} onClick={onRemove}><IconX size={15} /></ActionIcon>}
    </div>
    <MultiSelect className={styles.draftAttributes} classNames={{ input: styles.attributePicker, pill: styles.attributePill,
      dropdown: styles.attributeMenu, option: styles.attributeOption }} size="xs" searchable hidePickedOptions
      aria-label={`${label} attributes`} placeholder={child.attributes.length ? 'Add attribute' : 'Choose attributes'}
      data={attributes} value={child.attributes} onChange={picked => onChange({ attributes: attributes.filter(name => picked.includes(name)) })}
      nothingFoundMessage="No matching attributes" maxDropdownHeight={220}
      comboboxProps={{ withinPortal: true, position: 'bottom-start', zIndex: 1200 }} />
  </div>;
}
const nodeTypes = { relation: RelationCard, draftRelation: DraftRelationCard };

function feedbackCheck(label: string, passed: boolean | null, detail?: string) {
  const status = passed === null ? 'Not applicable' : passed ? 'Met' : 'Not met';
  return <div className={styles.check} aria-label={`${label}: ${status}`}>
    {passed === null ? <IconAlertTriangle size={17} color="#868e96" /> : passed ? <IconCheck size={17} color="#2b8a3e" /> : <IconX size={17} color="#c92a2a" />}
    <span><strong>{label}</strong>{detail && <small>{detail}</small>}</span>
    <em>{status}</em>
  </div>;
}

function sampleRowText(values?: Record<string, unknown>) {
  if (!values) return 'row details unavailable';
  return Object.entries(values).map(([attribute, value]) => `${attribute}=${String(value)}`).join(' · ');
}

function FeedbackSection({ title, score, compact, children }: {
  title: string; score: number; compact: boolean; children: ReactNode;
}) {
  if (compact) return <details className={styles.resultSection} open={score < 100}>
    <summary>
      <span>{title}</span>
      <strong>{score}%</strong>
      <IconChevronDown size={17} aria-hidden />
    </summary>
    <div className={styles.resultDetails}>{children}</div>
  </details>;
  return <section className={styles.feedbackSection} aria-label={title}>
    <div className={styles.feedbackSectionHeader}><h3>{title}</h3><strong>{score}%</strong></div>
    {children}
  </section>;
}

export function NormalizationFeedback({ attempt, compact = false }: { attempt: NormalizationAttempt; compact?: boolean }) {
  if (attempt.feedback_hidden) return <Alert color="blue">Submitted successfully. Feedback is hidden for this question.</Alert>;
  if (!attempt.result) return <Alert color={attempt.status === 'failed' ? 'red' : 'blue'}>
    {attempt.status === 'failed' ? 'Grading did not finish. Your submitted work is preserved. Contact staff or submit a new attempt.' : 'Your submission is saved. Grading is in progress.'}</Alert>;
  const { result } = attempt;
  const formal = result.normalization_evaluation;
  const normalizationStarted = formal.normalization_status === 'decomposed' || formal.normalization_status === 'no_decomposition_required';
  const evidence = result.fd_evaluation.formal_evidence;
  const fdRejected = result.fd_evaluation.decision === 'rejected';
  const hasSampleRows = evidence.sample_row_count === undefined ? undefined : evidence.sample_row_count > 0;
  const scoringPolicy = result.score.scoring_policy === 'partial_fd_v1' ? 'Partial FD scoring' : 'Legacy binary FD scoring';
  return <Stack gap={compact ? 8 : 'sm'} className={compact ? styles.compactFeedback : undefined}>
    <div className={`${styles.evaluationHero} ${result.decision === 'accepted' ? styles.acceptedHero : styles.revisionHero}`}>
      {result.decision === 'accepted' ? <IconCheck size={21} aria-hidden /> : <IconAlertTriangle size={21} aria-hidden />}
      <div><strong>{result.decision === 'accepted' ? 'Complete solution accepted' : result.decision === 'staff_review' ? 'Review required' : 'Revision needed'}</strong>
        <p>{result.decision === 'staff_review' ? 'Provisional overall score' : 'Overall score'}</p>
      </div>
      <strong className={styles.overallScore} aria-label={`Overall score: ${result.score.overall_percent}%`}>{result.score.overall_percent}%</strong>
    </div>
    <FeedbackSection title="Functional dependencies" score={result.score.fd_percent} compact={compact}>
      {result.fd_evaluation.feedback && <Text size="sm">{result.fd_evaluation.feedback}</Text>}
      <div className={styles.scoreGrid}>
        <div><span>Reference coverage</span><strong>{Math.round(evidence.reference_coverage * 100)}%</strong><small>{evidence.reference_matched}/{evidence.reference_total} approved dependencies covered</small></div>
        <div><span>Submission soundness</span><strong>{Math.round(evidence.submission_soundness * 100)}%</strong><small>{evidence.submission_matched}/{evidence.submission_total} scored dependencies supported</small></div>
      </div>
      {!compact && <p className={styles.feedbackHint}>{scoringPolicy}. Equivalent sets receive 100%. Other valid comparisons receive balanced partial credit.</p>}
      <div className={styles.checks}>
        {feedbackCheck('Logical equivalence', evidence.logically_equivalent, 'The submitted and approved FD sets imply each other.')}
        {hasSampleRows !== false && feedbackCheck('Sample consistency', hasSampleRows ? evidence.sample_contradictions.length === 0 : null, hasSampleRows === undefined ? 'No sample-row count was recorded.' : hasSampleRows ? (evidence.sample_contradictions.length ? 'See the conflicting rows below.' : 'No submitted FD contradicts the sample rows.') : 'This exercise has no sample rows.')}
      </div>
      {evidence.sample_contradictions.map((c, i) => <div className={styles.contradiction} key={i}><strong>{fdText(c)} contradicts sample rows {c.first_row} and {c.second_row}.</strong><small>Row {c.first_row}: {sampleRowText(c.first_values)}</small><small>Row {c.second_row}: {sampleRowText(c.second_values)}</small></div>)}
    </FeedbackSection>
    <FeedbackSection title="Normalization" score={result.score.normalization_percent} compact={compact}>
      {fdRejected && normalizationStarted && <Text size="sm">This score checks your design against the FDs you submitted. Revise the FD answer to complete the question.</Text>}
      {formal.normalization_status === 'not_started' && <Alert color="yellow">Decompose the original table, or choose to keep it at submission.</Alert>}
      {formal.normalization_status === 'invalid' && <Alert color="red">The decomposition has no valid steps yet.</Alert>}
      {(!compact || normalizationStarted) && <div className={styles.checks}>
        {feedbackCheck('Attribute coverage', normalizationStarted ? formal.attribute_coverage : null, 'Every original attribute appears in a final relation.')}
        {feedbackCheck('Lossless join', normalizationStarted ? formal.lossless_join : null, 'Joining the final tables recovers the original table.')}
        {feedbackCheck('Target normal form', normalizationStarted ? formal.relations_satisfy_target : null, `Every final relation satisfies the assigned ${attempt.payload.target_normal_form} target.`)}
        {feedbackCheck('Proposed keys', normalizationStarted ? formal.proposed_keys_correct : null, 'Keys selected on final relation cards are checked here.')}
        {feedbackCheck('Dependency preservation', normalizationStarted ? formal.dependency_preservation : null, formal.dependency_preservation_required ? 'The dependencies must remain enforceable.' : 'Informational for this target normal form.')}
        {feedbackCheck('Decomposition process', normalizationStarted ? formal.process_evaluation.valid : null, 'Each step replaces its parent with a lossless set of tables.')}
      </div>}
      {formal.process_evaluation.errors.map((error, i) => <Text c="red" key={i}>{error}</Text>)}
      {normalizationStarted && !!formal.unpreserved_dependencies.length && <Text size="sm">Dependencies lost: {formal.unpreserved_dependencies.join('; ')}</Text>}
      {!!(formal.process_evaluation.step_results.length || formal.relation_results.length) &&
        <details className={styles.attemptFeedback}><summary>Detailed normalization feedback</summary>{formal.process_evaluation.step_results.map((s, i) => <Text size="sm" key={i}>Step {i + 1}: {s.feedback}</Text>)}
          {formal.relation_results.map((r, i) => <Text size="sm" key={i}>{r.name}: candidate keys {r.candidate_keys.map(k => k.join(', ')).join(' / ')}{r.violations.length ? `; ${r.violations.join('; ')}` : ''}</Text>)}</details>}
    </FeedbackSection>
    {attempt.reviews.map(review => <Text size="sm" key={review.id}>{review.decision === 'requested' ? 'Review requested' : `Staff decision: ${review.decision}`} — {review.reason}</Text>)}
  </Stack>;
}

export function NormalizationWorkspace({ questionId, preview = false, assessmentId }: { questionId: number; preview?: boolean; assessmentId?: number }) {
  const { user } = useAuth();
  const question = useQuery({ queryKey: queryKeys.normalizationQuestion(questionId, user?.id ?? 0), queryFn: () => normalizationService.question(questionId), enabled: questionId > 0, refetchOnMount: true });
  const model = useQuery({
    queryKey: ['normalization', 'model-preview', user?.id, questionId, question.data?.version],
    queryFn: () => normalizationService.modelPreview(questionId),
    enabled: preview && !!question.data,
    retry: false,
  });
  if (question.isLoading) return <Loader aria-label="Loading normalization question" />;
  if (question.error) return <Alert color="red">{normalizationError(question.error)}</Alert>;
  if (!question.data) return <Alert color="red">Question not found.</Alert>;
  if (preview && model.isPending) return <Loader aria-label="Building model decomposition" />;
  if (preview && model.error) return <Alert color="red">{normalizationError(model.error)}</Alert>;
  return <Workspace key={`${questionId}:${question.data.version}:${user?.id}:${assessmentId ?? 'practice'}:${preview}`} question={question.data} preview={preview} assessmentId={assessmentId} model={preview ? model.data : undefined} />;
}

function Workspace({ question, preview, assessmentId, model }: {
  question: NormalizationQuestion; preview: boolean; assessmentId?: number;
  model?: Awaited<ReturnType<typeof normalizationService.modelPreview>>;
}) {
  const { user } = useAuth();
  const cache = useQueryClient();
  const timer = useAssessmentTimer();
  const initial: NormalizationDraft = model ? {
    fds: model.payload.functional_dependencies, assumption: '', root: model.payload.process.root,
    steps: model.payload.process.steps, positions: layoutPositions(
      [model.payload.process.root, ...model.payload.process.steps.flatMap(step => step.children)], model.payload.process.steps, {}),
  } : {
    fds: [emptyFD()], assumption: '', root: { ...relation('root', question.relation_name), attributes: question.attributes }, steps: [], positions: [],
  };
  const storageKey = `normalization:v1:${user?.id}:${question.id}:${question.version}:${assessmentId ?? 'practice'}`;
  const state = useNormalizationDraft(storageKey, initial, !preview);
  const { draft, change } = state;
  const [selected, setSelected] = useState<string | null>('root');
  const [stepDraft, setStepDraft] = useState<{ parentId: string; children: NormalizationRelation[] } | null>(null);
  const [stepError, setStepError] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [keepOriginal, setKeepOriginal] = useState(false);
  const [selectedAttempt, setAttempt] = useState<NormalizationAttempt | null>(null);
  const [inspectorTab, setInspectorTab] = useState<string | null>('results');
  const [reopening, setReopening] = useState<NormalizationAttempt | null>(null);
  const [reviewReason, setReviewReason] = useState('');
  const [reviewError, setReviewError] = useState('');
  const [requestingReview, setRequestingReview] = useState(false);
  const [paneWidths, setPaneWidths] = useState(initialPaneWidths);
  const [questionShare, setQuestionShare] = useState<number>();
  const [marks, setMarks] = useState(() => new Map<string, HighlightRange[]>());
  const [passage, setPassage] = useState<{ id: string; range: HighlightRange } | null>(null);
  const contextPane = useRef<HTMLElement>(null);
  function readRuleSelection() {
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) {
      setPassage(null);
      return;
    }
    const range = selection.getRangeAt(0);
    const rule = range.startContainer.parentElement?.closest<HTMLElement>('li[data-rule]');
    if (!rule?.dataset.rule || !rule.contains(range.endContainer)) {
      setPassage(null);
      return;
    }
    const prefix = document.createRange();
    prefix.selectNodeContents(rule);
    prefix.setEnd(range.startContainer, range.startOffset);
    const start = prefix.toString().length;
    setPassage({ id: rule.dataset.rule, range: [start, start + range.toString().length] });
  }
  const [measurements, setMeasurements] = useState<Record<string, { width: number; height: number }>>({});
  const grid = useRef<HTMLDivElement>(null);
  const resizing = useRef<{ side: 'left' | 'right'; start: number; width: number } | null>(null);
  const request = useRef<{ signature: string; key: string } | null>(null);
  const flow = useRef<ReactFlowInstance<CanvasNode> | null>(null);
  const { ref: canvas, width: canvasWidth, height: canvasHeight } = useElementSize<HTMLDivElement>();
  useWarnBeforeUnload(!preview);
  const history = useQuery({ queryKey: queryKeys.normalizationHistory(question.id, user?.id ?? 0), queryFn: () => normalizationService.history(question.id), enabled: !preview, refetchOnMount: true });
  const attempt = selectedAttempt ?? history.data?.[0] ?? null;
  const pending = useQuery({ queryKey: ['normalizationPending', attempt?.id, user?.id], queryFn: () => normalizationService.attempt(attempt!.id),
    enabled: !!attempt && attempt.status === 'processing', refetchInterval: 2000 });
  // Stars are for practice only, and the server decides whether a graded attempt earned
  // any, so refresh them whenever grading finishes outside an assessment or a preview.
  const earnsStars = !preview && !timer.isAssessment;
  const graded = (a: NormalizationAttempt) => { if (a.status === 'completed' && earnsStars) refreshStars(cache); };
  useEffect(() => {
    if (pending.data && pending.data.id === attempt?.id && pending.data.status !== 'processing') {
      setAttempt(pending.data);
      void cache.invalidateQueries({ queryKey: ['normalization'] });
      if (pending.data.status === 'completed' && earnsStars) refreshStars(cache);
    }
  }, [pending.data, attempt?.id, cache, earnsStars]);
  const parents = new Set(draft.steps.map(s => s.parent_node_id));
  const relations = [draft.root, ...draft.steps.flatMap(s => s.children)];
  const leaves = relations.filter(r => !parents.has(r.node_id));
  const selectedLeaf = leaves.find(r => r.node_id === selected);
  const selectedSplitId = stepDraft ? undefined : selectedLeaf?.node_id;
  const editedParent = leaves.find(r => r.node_id === stepDraft?.parentId);
  const maxChildren = Math.min(99 - relations.length, 51 - leaves.length);
  const completeFDs = draft.fds.filter(fd => fd.lhs.length && fd.rhs.length);
  const canUseTutor = !preview && !assessmentId && !question.hide_correctness && user?.role === 'student';
  const activeTab = inspectorTab === 'chat' && !canUseTutor ? 'results' : inspectorTab;

  const columns = Math.min(stepDraft?.children.length ?? 1, draftColumns(canvasWidth));
  const editedNodes = stepDraft ? [stepDraft.parentId, ...stepDraft.children.slice(0, columns).map(child => child.node_id)].join(' ') : '';
  useEffect(() => {
    const viewport = flow.current;
    const frame = canvas.current;
    if (!selectedSplitId || !viewport?.viewportInitialized || !frame || !canvasWidth || !canvasHeight) return;
    const trigger = frame.querySelector(`.${styles.splitTrigger}`);
    if (!trigger) return;

    // The split button sits outside the table's measured bounds.
    const bounds = frame.getBoundingClientRect();
    const action = trigger.getBoundingClientRect();
    const inset = 12;
    const dx = Math.max(0, bounds.left + inset - action.left) - Math.max(0, action.right - bounds.right + inset);
    const dy = Math.max(0, bounds.top + inset - action.top) - Math.max(0, action.bottom - bounds.bottom + inset);
    if (dx || dy) {
      const { x, y, zoom } = viewport.getViewport();
      void viewport.setViewport({ x: x + dx, y: y + dy, zoom });
    }
  }, [canvas, canvasWidth, canvasHeight, selectedSplitId]);
  useEffect(() => {
    // Frame the edit area at a readable scale. Additional rows stay pannable.
    if (editedNodes) void flow.current?.fitView({ nodes: editedNodes.split(' ').map(id => ({ id })),
      padding: 0.14, minZoom: 0.7, maxZoom: 1.1, duration: 200 });
  }, [editedNodes]);

  function showResult(result: NormalizationAttempt) {
    setAttempt(result);
    setReviewReason('');
    setReviewError('');
    setInspectorTab('results');
  }

  function resizePane(side: 'left' | 'right', width: number) {
    setPaneWidths(current => {
      const otherWidth = window.matchMedia('(max-width: 1150px)').matches ? 0 : current[side === 'left' ? 'right' : 'left'];
      return { ...current, [side]: Math.max(side === 'left' ? 280 : 240, Math.min(width, 620, (grid.current?.clientWidth ?? 1300) - otherWidth - 336)) };
    });
  }

  function divider(side: 'left' | 'right') {
    const onMove = (event: PointerEvent<HTMLDivElement>) => {
      if (!resizing.current || resizing.current.side !== side) return;
      resizePane(side, resizing.current.width + (event.clientX - resizing.current.start) * (side === 'left' ? 1 : -1));
    };
    return <div className={styles.divider} role="separator" tabIndex={0} aria-orientation="vertical"
      aria-label={`Resize ${side === 'left' ? 'problem' : 'workspace tools'} panel`} aria-valuenow={Math.round(paneWidths[side])} aria-valuemin={side === 'left' ? 280 : 240} aria-valuemax={620}
      onPointerDown={event => { resizing.current = { side, start: event.clientX, width: paneWidths[side] }; event.currentTarget.setPointerCapture(event.pointerId); }}
      onPointerMove={onMove} onPointerUp={() => { resizing.current = null; }} onPointerCancel={() => { resizing.current = null; }}
      onLostPointerCapture={() => { resizing.current = null; }} onDoubleClick={() => resizePane(side, initialPaneWidths[side])}
      onKeyDown={event => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); resizePane(side, paneWidths[side] + (event.key === 'ArrowRight' ? 20 : -20) * (side === 'left' ? 1 : -1)); } }} />;
  }

  function nextChild(children: NormalizationRelation[]) {
    const names = new Set([...relations, ...children].map(r => r.name));
    let index = 1;
    while (names.has(`R${index}`)) index++;
    return relation(crypto.randomUUID(), `R${index}`);
  }

  function startStep(parent: NormalizationRelation) {
    if (maxChildren < 2 || draft.steps.length >= 49) {
      setError('This decomposition has reached the table or step limit.');
      return;
    }
    setStepError('');
    setError('');
    const first = nextChild([]);
    setStepDraft({ parentId: parent.node_id, children: [first, nextChild([first])] });
  }

  function positionOf(id: string, index: number) {
    return draft.positions.find(p => p.node_id === id) ?? {
      node_id: id, x: 310 + (index % 2) * 250, y: 56 + Math.ceil(index / 2) * 260,
    };
  }

  function positionChildren(parent: NormalizationRelation, children: NormalizationRelation[], saved = false) {
    const parentPosition = positionOf(parent.node_id, relations.indexOf(parent));
    const parentHeight = measurements[parent.node_id]?.height ?? 44 + parent.attributes.length * 31;
    let rowY = parentPosition.y + parentHeight + 65;
    const positions: NormalizationDraft['positions'] = [];
    for (let start = 0; start < children.length; start += columns) {
      const row = children.slice(start, start + columns);
      row.forEach((child, index) => positions.push({ node_id: child.node_id,
        x: parentPosition.x + (index - (row.length - 1) / 2) * (cardWidth + 26), y: rowY,
      }));
      rowY += 55 + Math.max(...row.map(child => saved ? 54 + child.attributes.length * 31
        : measurements[child.node_id]?.height ?? 138));
    }
    return positions;
  }

  const childPositions = editedParent && stepDraft ? positionChildren(editedParent, stepDraft.children) : [];

  function addStep() {
    if (!stepDraft || !editedParent) return;
    if (stepDraft.children.some(c => !c.name.trim() || !c.attributes.length)) {
      setStepError('Choose at least one attribute and enter a name for each table.');
      return;
    }
    const id = crypto.randomUUID();
    const added = stepDraft.children.map(c => ({ ...c, name: c.name.trim() }));
    const parentPosition = positionOf(editedParent.node_id, relations.indexOf(editedParent));
    change({ ...draft, steps: [...draft.steps, { step_id: id, parent_node_id: editedParent.node_id, children: added }],
      positions: [...draft.positions.filter(p => p.node_id !== editedParent.node_id), parentPosition,
        ...positionChildren(editedParent, added, true)] });
    setSelected(added[0].node_id); setStepDraft(null); setError(''); setKeepOriginal(false);
    setTimeout(() => flow.current?.fitView({ padding: 0.22, duration: 300 }), 140);
  }

  const nodes: CanvasNode[] = relations.map((r, i) => {
    return { id: r.node_id, type: 'relation', selected: selected === r.node_id, measured: measurements[r.node_id], position: positionOf(r.node_id, i),
      selectable: !stepDraft, draggable: !stepDraft,
      data: { relation: r, leaf: !parents.has(r.node_id),
        editing: !!stepDraft,
        onDecompose: () => startStep(r),
        onKeyChange: primary_key => change(d => r.node_id === 'root' ? { ...d, root: { ...d.root, primary_key } }
          : { ...d, steps: d.steps.map(s => ({ ...s, children: s.children.map(c => c.node_id === r.node_id ? { ...c, primary_key } : c) })) }),
      } };
  });
  const edges: Edge[] = draft.steps.flatMap((step, index) => step.children.map((child, i) => ({ id: `${step.step_id}:${child.node_id}`, source: step.parent_node_id, target: child.node_id,
    type: 'decomposition', markerEnd: { type: MarkerType.ArrowClosed, color: '#75549c' }, label: i === 0 ? (step.selected_fd ? fdText(step.selected_fd) : `Step ${index + 1}`) : undefined,
    style: { stroke: '#75549c', strokeWidth: 1.7 } })));

  if (stepDraft && editedParent) {
    stepDraft.children.forEach((child, index) => {
      const { x, y } = childPositions[index];
      nodes.push({ id: child.node_id, type: 'draftRelation', position: { x, y }, measured: measurements[child.node_id],
        selectable: false, draggable: false, ariaLabel: `Draft table ${index + 1}`, zIndex: 10,
        data: { relation: child, label: `Table ${index + 1}`, attributes: editedParent.attributes,
          onChange: changes => setStepDraft({ ...stepDraft, children: stepDraft.children.map(c =>
            c.node_id === child.node_id ? { ...c, ...changes } : c) }),
          onRemove: stepDraft.children.length > 2 ? () => setStepDraft({ ...stepDraft,
            children: stepDraft.children.filter(c => c.node_id !== child.node_id) }) : undefined,
        },
      });
      edges.push({ id: `draft:${child.node_id}`, source: editedParent.node_id, target: child.node_id,
        type: 'decomposition', selectable: false, focusable: false,
        style: { stroke: '#8458b3', strokeWidth: 1.7, strokeDasharray: '5 4' } });
    });
  }

  function autoLayout() {
    change({ ...draft, positions: layoutPositions(relations, draft.steps, measurements) });
    setTimeout(() => flow.current?.fitView({ padding: 0.2, duration: 300 }), 20);
  }

  function removeSplit() {
    if (!stepDraft && selected && selected !== 'root') {
      const step = draft.steps.find(s => s.children.some(c => c.node_id === selected));
      if (!step) return;
      const removed = new Set(step.children.map(c => c.node_id));
      draft.steps.forEach(s => { if (removed.has(s.parent_node_id)) s.children.forEach(c => removed.add(c.node_id)); });
      change({ ...draft, steps: draft.steps.filter(s => s !== step && !removed.has(s.parent_node_id)), positions: draft.positions.filter(p => !removed.has(p.node_id)) });
      setSelected(step.parent_node_id);
    }
  }

  async function submit() {
    if (!completeFDs.length || completeFDs.length !== draft.fds.length) { setError('Complete both sides of each FD before submitting.'); return; }
    setSubmitting(true); setError(''); timer.pause();
    const body = { exercise_id: String(question.id), exercise_version: question.version, target_normal_form: question.target_normal_form,
      functional_dependencies: draft.fds, assumption: question.semantic_judge_enabled ? draft.assumption : '', relations: leaves.map(r => ({ name: r.name, attributes: r.attributes, primary_key: r.primary_key })),
      process: { workflow: 'recursive_decomposition' as const, root: draft.root, steps: draft.steps,
        keep_original: !draft.steps.length && keepOriginal }, canvas_positions: draft.positions };
    const signature = JSON.stringify(body);
    if (request.current?.signature !== signature) request.current = { signature, key: crypto.randomUUID() };
    try {
      const result = await normalizationService.submit(question.id, { ...body, request_key: request.current.key }, preview);
      showResult(result); setConfirmSubmit(false); request.current = null; graded(result);
      await cache.invalidateQueries({ queryKey: ['normalization'] });
      await cache.invalidateQueries({ queryKey: queryKeys.assessmentAnalyticsSummary });
    } catch (e) { setError(normalizationError(e)); } finally { setSubmitting(false); timer.resume(); }
  }

  function reopen(item: NormalizationAttempt) {
    change({ fds: item.payload.functional_dependencies, assumption: item.payload.assumption, root: item.payload.process.root,
      steps: item.payload.process.steps, positions: item.payload.canvas_positions });
    setAttempt(null); setReopening(null); setStepDraft(null); setSelected('root');
    setKeepOriginal(Boolean(item.payload.process.keep_original)); request.current = null;
  }

  if (!state.ready) return <Loader />;
  return <div className={`${styles.workspace} ${!assessmentId && !preview ? styles.practice : ''}`}>
    {error && <Alert color="red" role="alert">{error}</Alert>}
    {state.storageError && <Alert color="orange">{state.storageError}</Alert>}
    <div className={styles.columns} ref={grid} style={{ '--left-pane': `${paneWidths.left}px`, '--right-pane': `${paneWidths.right}px` } as CSSProperties}>
      <aside ref={contextPane} className={styles.contextPane} aria-label="Problem and functional dependencies"
        style={{ '--question-share': questionShare === undefined ? 'minmax(0, max-content)' : `${questionShare}%` } as CSSProperties}>
        <section className={styles.problem}>
          <div className={styles.questionTitle}>
            <h1>{question.title}</h1>
            {' '}<Badge component="span" className={styles.target} size="sm" variant="light">{question.target_normal_form}</Badge>
          </div>
          <div className={styles.panelBody}>
            <div className={styles.scenario}><DescriptionMarkdown content={question.scenario} fontSize={14} /></div>
            <div className={styles.schema}>
              <div className={styles.schemaName}><IconTable size={16} aria-hidden /><strong>{question.relation_name}</strong></div>
              <code className={styles.schemaAttributes}>{question.attributes.map((attribute, index) => <span key={attribute}>
                {index === 0 ? '(' : ''}{attribute}{index === question.attributes.length - 1 ? ')' : ', '}
              </span>)}</code>
            </div>
            <div className={styles.ruleHeading}><h2>Business rules</h2>
              {passage && <button type="button" className={styles.ruleAction} onClick={() => {
                setMarks(current => new Map(current).set(passage.id, addHighlight(current.get(passage.id) ?? [], passage.range)));
                setPassage(null);
                window.getSelection()?.removeAllRanges();
              }}>Highlight selection</button>}
              {marks.size > 0 && <button type="button" className={styles.ruleAction} onClick={() => setMarks(new Map())}>Clear highlights</button>}
            </div>
            <ol className={styles.rules} onMouseUp={readRuleSelection} onKeyUp={readRuleSelection}>{question.statements.map(s => {
              const highlights = marks.get(s.id) ?? [];
              return <li key={s.id} data-rule={s.id}>
                {highlights.map(([start, end], index) => <Fragment key={start}>
                  {s.text.slice(highlights[index - 1]?.[1] ?? 0, start)}<mark>{s.text.slice(start, end)}</mark>
                </Fragment>)}
                {s.text.slice(highlights.at(-1)?.[1] ?? 0)}
              </li>;
            })}</ol>
            {!!question.sample_rows.length && <details className={styles.sampleData}>
              <summary>Sample data used in grading</summary>
              <div className={styles.sampleScroll}><table>
                <thead><tr><th scope="col">Row</th>{question.attributes.map(attribute => <th key={attribute} scope="col">{attribute}</th>)}</tr></thead>
                <tbody>{question.sample_rows.map((row, index) => <tr key={index}><th scope="row">{index + 1}</th>
                  {question.attributes.map(attribute => <td key={attribute}>{row[attribute]}</td>)}</tr>)}</tbody>
              </table></div>
            </details>}
          </div>
        </section>
        <div className={styles.stackDivider} role="separator" tabIndex={0} aria-label="Resize question and FD sections"
          aria-orientation="horizontal" aria-valuemin={25} aria-valuemax={70} aria-valuenow={questionShare ?? 48}
          onDoubleClick={() => setQuestionShare(undefined)}
          onKeyDown={event => {
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault();
              setQuestionShare(Math.min(70, Math.max(25, (questionShare ?? 48) + (event.key === 'ArrowUp' ? -5 : 5))));
            } else if (event.key === 'Home') setQuestionShare(undefined);
          }}
          onPointerDown={event => event.currentTarget.setPointerCapture(event.pointerId)}
          onPointerMove={event => {
            const bounds = contextPane.current?.getBoundingClientRect();
            if (bounds && event.currentTarget.hasPointerCapture(event.pointerId))
              setQuestionShare(Math.min(70, Math.max(25, (event.clientY - bounds.top) / bounds.height * 100)));
          }} />
        <section className={styles.fdPanel}>
          <h2 className={styles.fdHeading}>Functional dependencies</h2>
          <div className={styles.panelBody}><div className={styles.fdLabels} aria-hidden="true"><span>Determinant</span><span>Dependent</span></div>
          <div className={styles.fdRows}>
          {draft.fds.map((fd, i) => <div className={styles.fd} key={i}>
            <MultiSelect size="xs" rightSectionWidth={18} placeholder={fd.lhs.length ? undefined : 'Select'} aria-label={`FD ${i + 1} determinant`}
              classNames={fd.lhs.length ? { input: styles.filledFD } : undefined}
              data={question.attributes} value={fd.lhs} onChange={lhs => change({ ...draft, fds: draft.fds.map((f, j) => i === j ? { ...f, lhs } : f) })} />
            <IconArrowRight className={styles.fdArrow} size={16} aria-hidden />
            <MultiSelect size="xs" rightSectionWidth={18} placeholder={fd.rhs.length ? undefined : 'Select'} aria-label={`FD ${i + 1} dependent`}
              classNames={fd.rhs.length ? { input: styles.filledFD } : undefined}
              data={question.attributes} value={fd.rhs} onChange={rhs => change({ ...draft, fds: draft.fds.map((f, j) => i === j ? { ...f, rhs } : f) })} />
            <ActionIcon className={styles.removeFD} variant="subtle" color="gray" size={28} aria-label={`Remove FD ${i + 1}`}
              onClick={() => change({ ...draft, fds: draft.fds.length === 1 ? [emptyFD()] : draft.fds.filter((_, j) => i !== j) })}><IconX size={15} aria-hidden /></ActionIcon>
          </div>)}
          </div>
          <Button className={styles.addFD} variant="subtle" size="xs" leftSection={<IconPlus size={15} />} disabled={draft.fds.length >= 64}
            onClick={() => change({ ...draft, fds: [...draft.fds, emptyFD()] })}>Add functional dependency</Button>
        </div></section>
      </aside>
      {divider('left')}
      <section className={styles.canvasPane} aria-label="Normalization canvas">
        <div className={styles.canvasBar}><h2 title={editedParent?.name}>{editedParent ? `Decompose ${editedParent.name}` : 'Normalization'}</h2>
        {stepDraft && editedParent ? <div className={styles.toolbar} role="toolbar" aria-label="Decomposition tools">
          <Button size="xs" variant="subtle" onClick={() => { setStepDraft(null); setStepError(''); }}>Cancel</Button>
          <Button size="xs" variant="light" disabled={stepDraft.children.length >= maxChildren}
            leftSection={<IconPlus size={13} />}
            onClick={() => setStepDraft({ ...stepDraft, children: [...stepDraft.children, nextChild(stepDraft.children)] })}>Add table</Button>
          <Button size="xs" onClick={addStep}>Save step</Button>
        </div> : <div className={styles.toolbar} role="toolbar" aria-label="Canvas tools">
          <Tooltip label="Undo"><ActionIcon aria-label="Undo" variant="subtle" disabled={!state.canUndo} onClick={state.undo}><IconArrowBackUp size={18} /></ActionIcon></Tooltip>
          <Tooltip label="Redo"><ActionIcon aria-label="Redo" variant="subtle" disabled={!state.canRedo} onClick={state.redo}><IconArrowForwardUp size={18} /></ActionIcon></Tooltip>
          <Tooltip label="Arrange"><ActionIcon aria-label="Auto-layout" variant="subtle" onClick={autoLayout}><IconLayoutDistributeVertical size={18} /></ActionIcon></Tooltip>
          <Tooltip label="Remove selected split"><ActionIcon aria-label="Remove split" variant="subtle" color="red" disabled={!selected || selected === 'root'} onClick={removeSplit}><IconTrash size={18} /></ActionIcon></Tooltip>
          <Tooltip label={selectedLeaf ? `Decompose ${selectedLeaf.name}` : 'Select a final table to decompose'}>
            <Button size="xs" variant="light" leftSection={<IconArrowsSplit2 size={14} />} disabled={!selectedLeaf}
              onClick={() => selectedLeaf && startStep(selectedLeaf)}>Decompose</Button>
          </Tooltip>
          {preview && <Badge size="xs" color="yellow">Preview</Badge>}
          <Button size="xs" onClick={() => setConfirmSubmit(true)}>Submit</Button>
        </div>}</div>
        <div className={styles.canvas} ref={canvas}>
          {stepDraft && stepError && <div className={styles.canvasError}><Alert color="red" role="alert" p={8}>{stepError}</Alert></div>}
          <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} fitView fitViewOptions={{ padding: 0.25, maxZoom: 1.12 }} minZoom={0.35} maxZoom={1.7} onInit={instance => { flow.current = instance; }}
          onNodesChange={changes => {
            for (const change of changes) if (!stepDraft && change.type === 'select' && change.selected) setSelected(change.id);
            const dimensions = changes.filter(change => change.type === 'dimensions' && change.dimensions);
            if (dimensions.length) setMeasurements(current => {
              const next = { ...current };
              for (const change of dimensions) if (change.type === 'dimensions' && change.dimensions) next[change.id] = change.dimensions;
              return next;
            });
          }}
          onNodeClick={(_, node) => { if (!stepDraft) setSelected(node.id); }} onNodeDragStart={() => change(d => d)}
          onPaneClick={() => { if (!stepDraft) setSelected(null); }}
          onNodeDrag={(_, node) => state.move(node.id, node.position)} onNodeDragStop={(_, node) => state.move(node.id, node.position)}
          nodesConnectable={false} deleteKeyCode={null}><Background gap={22} size={1.1} color="#d9d2e5" /><Controls showInteractive={false} fitViewOptions={{ padding: 0.25, maxZoom: 1.12 }} /></ReactFlow></div>
      </section>
      {divider('right')}
      <aside className={styles.inspectorPane} aria-label="Workspace tools">
        {preview ? <div className={styles.inspectorBody}><Text size="sm" c="dimmed">{model?.already_normalized
          ? 'The original relation already meets the assigned target.'
          : model?.valid
          ? 'Model decomposition built from the approved dependencies.'
          : model?.payload.process.steps.length ? 'This example did not pass all decomposition checks. Review the approved dependencies and assigned target.'
          : 'No split was generated. Check whether the original relation already meets the assigned target.'}</Text></div> :
        <Tabs unstyled value={activeTab} onChange={setInspectorTab} className={styles.inspectorTabs}>
          <Tabs.List className={`tabs ${styles.toolTabs}`} aria-label="Workspace tools">
            <Tabs.Tab value="results" className={`tab${activeTab === 'results' ? ' active' : ''}`}>Results</Tabs.Tab>
            <Tabs.Tab value="history" className={`tab${activeTab === 'history' ? ' active' : ''}`}>History</Tabs.Tab>
            {canUseTutor && <Tabs.Tab value="chat" className={`tab${activeTab === 'chat' ? ' active' : ''}`}>Ask Bagheera</Tabs.Tab>}
          </Tabs.List>
          <Tabs.Panel value="results" className={styles.inspectorBody}>
            {attempt ? <Stack gap="sm" key={attempt.id}>
              <NormalizationFeedback attempt={attempt} compact />
              {attempt.result && !attempt.feedback_hidden && <details className={styles.attemptFeedback}>
                <summary>Request staff review</summary>
                <Stack mt="sm">
                  <Textarea label="Request staff review of FD interpretation" value={reviewReason}
                    onChange={event => setReviewReason(event.currentTarget.value)} maxLength={2000} />
                  {reviewError && <Alert color="red" role="alert">{reviewError}</Alert>}
                  <Button variant="light" loading={requestingReview} disabled={!reviewReason.trim()} onClick={async () => {
                    setRequestingReview(true);
                    setReviewError('');
                    try {
                      const updated = await normalizationService.requestReview(attempt.id, reviewReason);
                      setAttempt(current => current?.id === updated.id ? updated : current);
                      setReviewReason('');
                      await history.refetch();
                    } catch (error) {
                      setReviewError(normalizationError(error));
                    } finally {
                      setRequestingReview(false);
                    }
                  }}>Request review</Button>
                </Stack>
              </details>}
            </Stack> : <div className={styles.emptyPanel}>
              <IconClipboardCheck size={26} aria-hidden />
              <strong>No result yet</strong>
              <p>Submit your FDs and decomposition to see your score and feedback.</p>
            </div>}
          </Tabs.Panel>
          <Tabs.Panel value="history" className={styles.inspectorBody}>
            {history.isLoading && <Loader size="sm" />}{history.error && <Alert color="red">{normalizationError(history.error)}</Alert>}
            {(history.data ?? []).map((item, i) => <article className={styles.attemptItem} key={item.id}>
              <button type="button" className={styles.attemptTitle} aria-label="View submission result" onClick={() => showResult(item)}>
                <span>
                  <strong>Attempt {(history.data?.length ?? 0) - i}</strong>
                  <small>{item.created_at ? new Date(item.created_at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Saved attempt'}</small>
                </span>
                <span className={styles.attemptResult}>
                  {item.result && !item.feedback_hidden && <strong className={styles.attemptScore}>{item.result.score.overall_percent}%</strong>}
                  <IconChevronRight size={16} aria-hidden />
                </span>
              </button>
              <div className={styles.attemptActions}>
                {item.result && !item.feedback_hidden && <Badge size="sm" color={item.result.decision === 'accepted' ? 'green' : item.result.decision === 'staff_review' ? 'yellow' : 'red'}>{item.result.decision === 'accepted' ? 'Accepted' : item.result.decision === 'staff_review' ? 'Review' : 'Revise'}</Badge>}
                <Button size="compact-xs" variant="subtle" aria-label="Reopen copy" disabled={String(item.question_version) !== question.version} onClick={() => setReopening(item)}>Reopen copy</Button>
              </div>
            </article>)}
            {!history.isLoading && !history.error && !history.data?.length && <div className={styles.emptyPanel}>
              <IconHistory size={26} aria-hidden />
              <strong>No submissions yet</strong>
              <p>Your submitted attempts will appear here.</p>
            </div>}
          </Tabs.Panel>
          {canUseTutor && user && <Tabs.Panel value="chat" className={styles.chatPanel}>
            <NormalizationTutor question={question} userId={user.id} fds={completeFDs}
              rootKey={draft.root.primary_key} steps={draft.steps} active={inspectorTab === 'chat'} />
          </Tabs.Panel>}
        </Tabs>}
      </aside>
    </div>
    <Modal opened={confirmSubmit} onClose={() => !submitting && setConfirmSubmit(false)} title={question.semantic_judge_enabled ? 'Add an assumption (optional)' : 'Submit complete solution'} closeButtonProps={{ 'aria-label': 'Close submission confirmation' }} classNames={{ content: styles.workspaceModal }} centered size="lg">
      <Text>Evaluate your functional dependencies and normalization together. Submitted attempts remain in history.</Text>
      <div className={styles.submissionSummary}><span><strong>{completeFDs.length}</strong>functional dependencies</span><span><strong>{leaves.length}</strong>final relations</span><span><strong>{draft.steps.length}</strong>decomposition steps</span></div>
      {!draft.steps.length && <Checkbox mt="md" label="Keep the original table" checked={keepOriginal} onChange={e => setKeepOriginal(e.currentTarget.checked)} />}
      {question.semantic_judge_enabled && <Textarea mt="md" label="Assumptions" description="Optional: explain an assumption behind your interpretation of the business rules."
        placeholder="Record an interpretation, if needed…" autosize minRows={3} maxRows={5} maxLength={1000} value={draft.assumption} onChange={e => change({ ...draft, assumption: e.currentTarget.value })} />}
      {error && <Alert color="red" mt="sm">{error}</Alert>}<Group justify="flex-end" mt="md"><Button variant="default" disabled={submitting} onClick={() => setConfirmSubmit(false)}>Continue editing</Button><Button loading={submitting} onClick={submit}>Evaluate both sections</Button></Group>
    </Modal>
    <Modal opened={!!reopening} onClose={() => setReopening(null)} title="Replace current draft?" closeButtonProps={{ 'aria-label': 'Close reopen confirmation' }} centered><Text>Reopening replaces your current FD and decomposition work. The submitted attempt stays unchanged.</Text>
      <Group mt="md"><Button variant="default" onClick={() => setReopening(null)}>Cancel</Button><Button onClick={() => reopening && reopen(reopening)}>Reopen copy</Button></Group></Modal>
    {preview && <Modal opened={!!attempt} onClose={() => setAttempt(null)} title="Submit complete solution" closeButtonProps={{ 'aria-label': 'Close submission result' }} classNames={{ content: styles.workspaceModal }} centered size="lg">
      {attempt && <NormalizationFeedback attempt={attempt} />}
      <Group justify="flex-end" mt="md"><Button onClick={() => setAttempt(null)}>Return to workspace</Button></Group>
    </Modal>}
  </div>;
}
