'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Group, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { Dropzone, MIME_TYPES } from '@mantine/dropzone';
import { IconPresentation, IconUpload, IconX } from '@tabler/icons-react';
import dropzoneStyles from '@/app/er-diagram/add/page.module.css';
import { isoToSgtInput, sgtInputToIso } from '@/components/admin/TimingGatewaySection';
import { assessmentService } from '@/services/assessment.service';
import { questsService } from '@/services/quests.service';
import { queryKeys } from '@/services/query-keys';
import type { QuestDifficulty, QuestGenerateResult, QuestIn, QuestStaffDetail, QuestTopicOption } from '@/types/quest.types';
import { errorDetail } from './quest-format';

const labelStyle: React.CSSProperties = { fontSize: 13, fontWeight: 700, color: 'var(--brand-charcoal)' };
const helpStyle: React.CSSProperties = { margin: 0, fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5 };
const boxStyle: React.CSSProperties = {
  border: '1px solid var(--border-strong)',
  borderRadius: 'var(--radius)',
  padding: 12,
};
const smallBtn: React.CSSProperties = { minHeight: 28, padding: '0 10px', fontSize: 12 };

const MIN_OPTIONS = 2;
const MAX_OPTIONS = 6;
const OPTION_LETTERS = 'ABCDEF';

interface OptionDraft { text: string; reason: string }
interface QuestionDraft {
  key: number;
  text: string;
  options: OptionDraft[];
  correct: number;
  explanation: string;
  hint: string;
}

let draftKey = 0;
const blankQuestion = (): QuestionDraft => ({
  key: ++draftKey,
  text: '',
  options: Array.from({ length: 4 }, () => ({ text: '', reason: '' })),
  correct: 0,
  explanation: '',
  hint: '',
});

function toDrafts(quest?: QuestStaffDetail): QuestionDraft[] {
  if (!quest) return [blankQuestion()];
  return quest.questions.map((q) => ({
    key: ++draftKey,
    text: q.text,
    options: q.options.map((o) => ({ text: o.text, reason: o.reason ?? '' })),
    correct: Math.max(0, q.options.findIndex((o) => o.is_correct)),
    explanation: q.explanation ?? '',
    hint: q.hint ?? '',
  }));
}

const isBlank = (q: QuestionDraft) =>
  !q.text.trim() && !q.explanation.trim() && !q.hint.trim() && q.options.every((o) => !o.text.trim() && !o.reason.trim());

function generatedDrafts(result: QuestGenerateResult): QuestionDraft[] {
  return result.questions.map((q) => ({
    key: ++draftKey,
    text: q.text,
    options: q.options.map((o) => ({ text: o.text, reason: o.reason ?? '' })),
    correct: Math.max(0, q.options.findIndex((o) => o.is_correct)),
    explanation: q.explanation ?? '',
    hint: q.hint ?? '',
  }));
}

const MAX_GENERATE = 20;
const SLIDES_MAX_BYTES = 20 * 1024 ** 2; // matches the backend's limit

function groupTopics(topics: QuestTopicOption[]): [string, QuestTopicOption[]][] {
  const groups = new Map<string, QuestTopicOption[]>();
  for (const t of topics) {
    if (!groups.has(t.category)) groups.set(t.category, []);
    groups.get(t.category)!.push(t);
  }
  return Array.from(groups.entries());
}

export function QuestForm({ quest }: { quest?: QuestStaffDetail }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const isEdit = !!quest;
  const locked = !!quest?.locked;
  // Releasing the answers closes the quest for good, so attempts and dates no longer matter.
  const released = !!quest?.answers_released_at;

  const [title, setTitle] = useState(quest?.title ?? '');
  const [description, setDescription] = useState(quest?.description ?? '');
  const [difficulty, setDifficulty] = useState<QuestDifficulty>(quest?.difficulty ?? 'medium');
  const [topics, setTopics] = useState<string[]>(quest?.topics.map((t) => t.key) ?? []);
  const [classGroups, setClassGroups] = useState<string[]>(quest?.class_groups ?? []);
  const [opensAt, setOpensAt] = useState(quest?.opens_at ? isoToSgtInput(quest.opens_at) : '');
  const [dueAt, setDueAt] = useState(quest?.due_at ? isoToSgtInput(quest.due_at) : '');
  const [maxAttempts, setMaxAttempts] = useState(quest?.max_attempts ?? 1);
  const [questions, setQuestions] = useState<QuestionDraft[]>(() => toDrafts(quest));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [slides, setSlides] = useState<File | null>(null);
  const [generateCount, setGenerateCount] = useState(5);
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  // Any question drafted from slides marks the quest as generated when it is saved.
  const [usedGenerator, setUsedGenerator] = useState(false);

  const topicsQuery = useQuery({ queryKey: queryKeys.questTopics, queryFn: () => questsService.getTopics() });
  const groupsQuery = useQuery({ queryKey: queryKeys.questClassGroups, queryFn: () => assessmentService.getAllClassGroups() });
  const topicGroups = useMemo(() => groupTopics(topicsQuery.data ?? []), [topicsQuery.data]);
  // Keep groups already on the quest selectable even if no student is in them now.
  const allGroups = useMemo(
    () => Array.from(new Set([...(groupsQuery.data ?? []), ...classGroups])).sort(),
    [groupsQuery.data, classGroups],
  );

  const toggle = (list: string[], value: string) =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  const updateQuestion = (key: number, patch: Partial<QuestionDraft>) =>
    setQuestions((qs) => qs.map((q) => (q.key === key ? { ...q, ...patch } : q)));

  const updateOption = (key: number, index: number, patch: Partial<OptionDraft>) =>
    setQuestions((qs) => qs.map((q) => (q.key === key
      ? { ...q, options: q.options.map((o, i) => (i === index ? { ...o, ...patch } : o)) }
      : q)));

  const removeOption = (key: number, index: number) =>
    setQuestions((qs) => qs.map((q) => {
      if (q.key !== key) return q;
      const options = q.options.filter((_, i) => i !== index);
      const correct = q.correct === index ? 0 : q.correct > index ? q.correct - 1 : q.correct;
      return { ...q, options, correct };
    }));

  const moveQuestion = (index: number, delta: number) =>
    setQuestions((qs) => {
      const next = [...qs];
      const [item] = next.splice(index, 1);
      next.splice(index + delta, 0, item);
      return next;
    });

  const handleGenerate = async () => {
    if (!slides) return;
    setGenerateError(null);
    setGenerating(true);
    try {
      const result = await questsService.generate(slides, generateCount, difficulty);
      // Add after the questions already here; only untouched blank ones make way.
      setQuestions((qs) => [...qs.filter((q) => !isBlank(q)), ...generatedDrafts(result)]);
      setUsedGenerator(true);
      const notes = [
        result.dropped > 0 ? `${result.dropped} more didn't meet the question rules and were left out.` : '',
        result.truncated ? 'The file was long, so only its first part was used.' : '',
      ].filter(Boolean).join(' ');
      notifications.show({
        title: 'Questions added',
        message: `Added ${result.questions.length} draft question${result.questions.length === 1 ? '' : 's'}. Check them before saving. ${notes}`.trim(),
        color: 'green',
      });
    } catch (err) {
      setGenerateError(errorDetail(err, 'Failed to generate questions'));
    } finally {
      setGenerating(false);
    }
  };

  const validate = (): string | null => {
    if (!title.trim()) return 'Enter a title.';
    if (opensAt && dueAt && dueAt <= opensAt) return 'The due date must be after the open date.';
    if (!locked) {
      for (const [i, q] of questions.entries()) {
        if (!q.text.trim()) return `Question ${i + 1} needs its text.`;
        if (q.options.some((o) => !o.text.trim())) return `Question ${i + 1} has an empty option.`;
      }
    }
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setSaving(true);
    const body: QuestIn = {
      title: title.trim(),
      description: description.trim() || null,
      difficulty,
      class_groups: classGroups,
      opens_at: opensAt ? sgtInputToIso(opensAt) : null,
      due_at: dueAt ? sgtInputToIso(dueAt) : null,
      max_attempts: maxAttempts,
      topics,
      ...(locked ? {} : {
        questions: questions.map((q) => ({
          text: q.text.trim(),
          options: q.options.map((o, i) => ({ text: o.text.trim(), is_correct: i === q.correct, reason: o.reason.trim() || null })),
          explanation: q.explanation.trim() || null,
          hint: q.hint.trim() || null,
        })),
        generated: usedGenerator,
      }),
    };
    try {
      const saved = isEdit ? await questsService.update(quest!.id, body) : await questsService.create(body);
      queryClient.setQueryData(queryKeys.staffQuest(saved.id), saved);
      queryClient.invalidateQueries({ queryKey: queryKeys.staffQuests });
      notifications.show({ title: 'Saved', message: isEdit ? 'Quest updated' : 'Quest created as a draft', color: 'green' });
      if (!isEdit) router.push(`/admin/quests/${saved.id}`);
    } catch (err) {
      const message = errorDetail(err, `Failed to ${isEdit ? 'update' : 'create'} the quest`);
      setError(message);
      notifications.show({ title: 'Error', message, color: 'red' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 20 }}>
      {error && (
        <div className="da-alert alert-error" role="alert">
          <strong>Error</strong>
          <span>{error}</span>
        </div>
      )}
      {locked && (
        <div className="da-alert alert-warn">
          <strong>Students have attempted this quest</strong>
          <span>Its questions, topics and difficulty are locked so everyone is graded on the same quest. You can still change the title, description, class groups, dates and attempts.</span>
        </div>
      )}
      {released && (
        <div className="da-alert alert-info">
          <strong>Answers released</strong>
          <span>This quest is closed. Changing the attempts or dates won&apos;t reopen it, so they can no longer be edited.</span>
        </div>
      )}

      <div style={{ display: 'grid', gap: 6 }}>
        <label htmlFor="quest-title" style={labelStyle}>
          Title <span style={{ color: 'var(--error)' }}>*</span>
        </label>
        <input id="quest-title" className="da-input" style={{ width: '100%' }} type="text" maxLength={255}
          placeholder="e.g. Week 3: Joins" value={title} onChange={(e) => setTitle(e.target.value)} required />
      </div>

      <div style={{ display: 'grid', gap: 6 }}>
        <label htmlFor="quest-description" style={labelStyle}>Description</label>
        <textarea id="quest-description" className="da-input" rows={3} style={{ width: '100%', resize: 'vertical' }}
          placeholder="What this quest covers" value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16 }}>
        <div style={{ display: 'grid', gap: 6 }}>
          <label htmlFor="quest-difficulty" style={labelStyle}>Difficulty</label>
          <select id="quest-difficulty" className="da-select" value={difficulty} disabled={locked}
            onChange={(e) => setDifficulty(e.target.value as QuestDifficulty)}>
            <option value="easy">Easy (⭐ +10)</option>
            <option value="medium">Medium (⭐ +20)</option>
            <option value="hard">Hard (⭐ +30)</option>
          </select>
        </div>
        <div style={{ display: 'grid', gap: 6 }}>
          <label htmlFor="quest-attempts" style={labelStyle}>Attempts allowed</label>
          <input id="quest-attempts" className="da-input" type="number" min={1} max={20} value={maxAttempts} disabled={released}
            onChange={(e) => setMaxAttempts(Math.min(20, Math.max(1, Number(e.target.value) || 1)))} />
        </div>
        <div style={{ display: 'grid', gap: 6 }}>
          <label htmlFor="quest-opens" style={labelStyle}>Opens (SGT)</label>
          <input id="quest-opens" className="da-input" type="datetime-local" value={opensAt} disabled={released}
            onChange={(e) => setOpensAt(e.target.value)} />
        </div>
        <div style={{ display: 'grid', gap: 6 }}>
          <label htmlFor="quest-due" style={labelStyle}>Due (SGT)</label>
          <input id="quest-due" className="da-input" type="datetime-local" value={dueAt} disabled={released}
            onChange={(e) => setDueAt(e.target.value)} />
        </div>
      </div>
      <p style={{ ...helpStyle, marginTop: -12 }}>
        Leave Opens empty to open as soon as it is published, and Due empty for no due date. Students see the
        correct answers only when you click Release Answers, which also closes the quest.
      </p>

      <div style={{ display: 'grid', gap: 8 }}>
        <span style={labelStyle}>Class groups</span>
        <p style={helpStyle}>Leave all unticked to show the quest to every class group.</p>
        {allGroups.length > 0 ? (
          <div style={{ ...boxStyle, display: 'flex', gap: 14, flexWrap: 'wrap' }}>
            {allGroups.map((g) => (
              <label key={g} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
                <input type="checkbox" checked={classGroups.includes(g)} onChange={() => setClassGroups((c) => toggle(c, g))} />
                <span>{g}</span>
              </label>
            ))}
          </div>
        ) : (
          <p style={helpStyle}>No class groups found; the quest will be shown to everyone.</p>
        )}
      </div>

      <div style={{ display: 'grid', gap: 8 }}>
        <span style={labelStyle}>Topics <span style={{ color: 'var(--error)' }}>*</span></span>
        <p style={helpStyle}>
          Tick every topic the quest covers. A quest counts toward the topic tier of each topic ticked. At least one
          topic is needed to publish.
        </p>
        <div style={{ ...boxStyle, display: 'grid', gap: 12, maxHeight: 320, overflowY: 'auto' }}>
          {topicGroups.map(([category, items]) => (
            <div key={category} style={{ display: 'grid', gap: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                {category}
              </span>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8 }}>
                {items.map((t) => (
                  <label key={t.key} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: locked ? 'default' : 'pointer' }}>
                    <input type="checkbox" checked={topics.includes(t.key)} disabled={locked}
                      onChange={() => setTopics((c) => toggle(c, t.key))} />
                    <span>{t.label.replace(/^SQL · /, '')}</span>
                  </label>
                ))}
              </div>
            </div>
          ))}
          {topicsQuery.isLoading && <span style={helpStyle}>Loading topics…</span>}
        </div>
      </div>

      <div style={{ display: 'grid', gap: 12 }}>
        <span style={labelStyle}>Questions <span style={{ color: 'var(--error)' }}>*</span></span>
        <p style={helpStyle}>
          Each question has 2–6 options with exactly one correct answer. Reasons explain why each option is right or
          wrong; they, and the explanation, are shown to students only once you release the answers. A hint is optional
          and students choose whether to open it.
        </p>
        {!locked && (
          <div style={{ ...boxStyle, display: 'grid', gap: 10 }}>
            <span style={labelStyle}>Generate from slides</span>
            <p style={helpStyle}>
              Upload lecture slides (PDF or PowerPoint .pptx) and the AI drafts questions at the difficulty chosen
              above. They are added below for you to check and edit; nothing is saved until you save the quest. The
              file isn&apos;t stored. Scanned PDFs and picture-only slides can&apos;t be used.
            </p>
            <Dropzone
              className={dropzoneStyles.dropzoneRoot}
              onDrop={(files) => { setSlides(files[0] ?? null); setGenerateError(null); }}
              onReject={(rejected) => {
                const tooBig = rejected[0]?.errors.some((e) => e.code === 'file-too-large');
                setGenerateError(tooBig ? 'That file is over 20 MB.' : 'Choose a PDF or PowerPoint (.pptx) file.');
              }}
              maxSize={SLIDES_MAX_BYTES}
              accept={[MIME_TYPES.pdf, MIME_TYPES.pptx]}
              multiple={false}
              disabled={generating}
            >
              <Group justify="center" gap="xl" mih={110} className={dropzoneStyles.dropzoneInner}>
                <Dropzone.Accept>
                  <IconUpload size={52} color="var(--mantine-color-blue-6)" stroke={1.5} />
                </Dropzone.Accept>
                <Dropzone.Reject>
                  <IconX size={52} color="var(--mantine-color-red-6)" stroke={1.5} />
                </Dropzone.Reject>
                <Dropzone.Idle>
                  <IconPresentation size={52} color="var(--mantine-color-dimmed)" stroke={1.5} />
                </Dropzone.Idle>
                <div>
                  <Text size="xl" inline>
                    {slides ? slides.name : 'Drag slides here or click to select a file'}
                  </Text>
                  <Text size="sm" c="dimmed" inline mt={7} component="div">
                    {slides ? 'Click or drop another file to replace it' : 'PDF or PowerPoint (.pptx), up to 20 MB'}
                  </Text>
                </div>
              </Group>
            </Dropzone>
            <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <div style={{ display: 'grid', gap: 6 }}>
                <label htmlFor="quest-generate-count" style={{ ...labelStyle, fontWeight: 600 }}>Questions</label>
                <input id="quest-generate-count" className="da-input" type="number" min={1} max={MAX_GENERATE}
                  style={{ width: 90 }} disabled={generating} value={generateCount}
                  onChange={(e) => setGenerateCount(Math.min(MAX_GENERATE, Math.max(1, Number(e.target.value) || 1)))} />
              </div>
              <button type="button" className="btn btn-secondary" disabled={!slides || generating || saving}
                onClick={handleGenerate}>
                {generating ? 'Generating…' : 'Generate questions'}
              </button>
            </div>
            {generating && (
              <p role="status" style={helpStyle}>Reading the slides and writing questions. This can take a minute or two.</p>
            )}
            {generateError && (
              <div className="da-alert alert-error" role="alert">
                <strong>Couldn&apos;t generate</strong>
                <span>{generateError}</span>
              </div>
            )}
          </div>
        )}
        {questions.map((q, qi) => (
          <div key={q.key} className="card" style={{ display: 'grid', gap: 10 }}>
            <div className="button-row">
              <strong>Question {qi + 1}</strong>
              {!locked && (
                <div className="button-row">
                  <button type="button" className="btn btn-secondary" style={smallBtn} disabled={qi === 0}
                    onClick={() => moveQuestion(qi, -1)} title="Move up">↑</button>
                  <button type="button" className="btn btn-secondary" style={smallBtn} disabled={qi === questions.length - 1}
                    onClick={() => moveQuestion(qi, 1)} title="Move down">↓</button>
                  <button type="button" className="btn btn-secondary" style={{ ...smallBtn, color: '#ef4444' }}
                    disabled={questions.length === 1}
                    onClick={() => setQuestions((qs) => qs.filter((x) => x.key !== q.key))}>Remove</button>
                </div>
              )}
            </div>
            <textarea className="da-input" rows={2} style={{ width: '100%', resize: 'vertical' }} disabled={locked}
              aria-label={`Question ${qi + 1} text`} placeholder="Question text"
              value={q.text} onChange={(e) => updateQuestion(q.key, { text: e.target.value })} />

            <div style={{ display: 'grid', gap: 8 }}>
              {q.options.map((o, oi) => (
                <div key={oi} style={{ ...boxStyle, padding: 10, display: 'grid', gap: 6,
                  borderColor: q.correct === oi ? '#16a34a' : 'var(--border-strong)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, whiteSpace: 'nowrap', cursor: locked ? 'default' : 'pointer' }}
                      title="Mark as the correct answer">
                      <input type="radio" name={`correct-${q.key}`} checked={q.correct === oi} disabled={locked}
                        onChange={() => updateQuestion(q.key, { correct: oi })} />
                      <strong>{OPTION_LETTERS[oi]}</strong>
                    </label>
                    <input className="da-input" style={{ flex: 1 }} disabled={locked} placeholder={`Option ${OPTION_LETTERS[oi]}`}
                      aria-label={`Question ${qi + 1} option ${OPTION_LETTERS[oi]}`}
                      value={o.text} onChange={(e) => updateOption(q.key, oi, { text: e.target.value })} />
                    {!locked && q.options.length > MIN_OPTIONS && (
                      <button type="button" className="icon-btn" title="Remove option" style={{ color: '#ef4444' }}
                        onClick={() => removeOption(q.key, oi)}>✕</button>
                    )}
                  </div>
                  <input className="da-input" disabled={locked} style={{ fontSize: 13 }}
                    placeholder={q.correct === oi ? 'Why this is correct (optional)' : 'Why this is wrong (optional)'}
                    aria-label={`Question ${qi + 1} option ${OPTION_LETTERS[oi]} reason`}
                    value={o.reason} onChange={(e) => updateOption(q.key, oi, { reason: e.target.value })} />
                </div>
              ))}
              {!locked && q.options.length < MAX_OPTIONS && (
                <div>
                  <button type="button" className="btn btn-secondary" style={smallBtn}
                    onClick={() => updateQuestion(q.key, { options: [...q.options, { text: '', reason: '' }] })}>
                    + Add option
                  </button>
                </div>
              )}
            </div>

            <textarea className="da-input" rows={2} style={{ width: '100%', resize: 'vertical' }} disabled={locked}
              aria-label={`Question ${qi + 1} explanation`} placeholder="Explanation shown with the answers (optional)"
              value={q.explanation} onChange={(e) => updateQuestion(q.key, { explanation: e.target.value })} />
            <input className="da-input" disabled={locked} aria-label={`Question ${qi + 1} hint`}
              placeholder="Hint (optional)" value={q.hint} onChange={(e) => updateQuestion(q.key, { hint: e.target.value })} />
          </div>
        ))}
        {!locked && (
          <div>
            <button type="button" className="btn btn-secondary" onClick={() => setQuestions((qs) => [...qs, blankQuestion()])}>
              + Add question
            </button>
          </div>
        )}
      </div>

      <div className="button-row" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
        <button type="button" className="btn btn-secondary" onClick={() => router.push('/admin/quests')} disabled={saving}>
          Cancel
        </button>
        <button type="submit" className="btn btn-brand" disabled={saving || generating}>
          {saving ? 'Saving…' : isEdit ? 'Save Changes' : 'Create Quest'}
        </button>
      </div>
    </form>
  );
}
