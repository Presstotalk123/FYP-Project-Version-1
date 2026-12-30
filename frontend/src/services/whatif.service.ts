import { API_BASE_URL, API_ENDPOINTS } from '@/config/api.config';
import api from './api.service';
import type {
  LabRunResult,
  WhatIfLab,
  ClueResponse,
  BaselineResult,
  BuildResult,
  DryRunResult,
  FoundRowInput,
  PredictionInput,
  SubmitEvent,
  TestResult,
  WhatIfSequence,
  AuditRun,
  AuditStep,
  WhatIfQuestionConfig,
  WhatIfReport,
  WhatIfStatus,
  WhatIfStep,
} from '@/types/whatif.types';

// These calls run LLM work server-side (writing records or a change, placing
// facts into tables, one correction); the axios instance has no default
// timeout, and these are bounded generously rather than left open.
const LLM_TIMEOUT_MS = 180_000;

const SUBMIT_EVENTS = new Set(['status', 'result', 'done', 'error']);

function parseBlock(block: string): SubmitEvent | null {
  let event = '';
  const data: string[] = [];
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
  }
  if (!SUBMIT_EVENTS.has(event) || !data.length) return null;
  try {
    return { event, data: JSON.parse(data.join('\n')) } as SubmitEvent;
  } catch {
    return null;
  }
}

export const whatIfService = {
  async getStatus(questionId: number): Promise<WhatIfStatus> {
    const { data } = await api.get<WhatIfStatus>(API_ENDPOINTS.WHATIF.STATUS, { params: { question_id: questionId } });
    return data;
  },

  async start(questionId: number): Promise<WhatIfSequence> {
    const { data } = await api.post<WhatIfSequence>(API_ENDPOINTS.WHATIF.SEQUENCES, { question_id: questionId });
    return data;
  },

  async getSequence(id: number): Promise<WhatIfSequence> {
    const { data } = await api.get<WhatIfSequence>(API_ENDPOINTS.WHATIF.SEQUENCE(id));
    return data;
  },

  async saveSchemaDraft(id: number, schemaSql: string): Promise<void> {
    await api.put(API_ENDPOINTS.WHATIF.SCHEMA_DRAFT(id), { schema_sql: schemaSql });
  },

  async build(id: number, schemaSql: string): Promise<BuildResult> {
    const { data } = await api.post<BuildResult>(API_ENDPOINTS.WHATIF.BUILD(id), { schema_sql: schemaSql });
    return data;
  },

  async loadBaseline(id: number): Promise<BaselineResult> {
    const { data } = await api.post<BaselineResult>(API_ENDPOINTS.WHATIF.BASELINE(id), undefined, {
      timeout: LLM_TIMEOUT_MS,
    });
    return data;
  },

  async createStep(sequenceId: number): Promise<WhatIfStep> {
    const { data } = await api.post<WhatIfStep>(API_ENDPOINTS.WHATIF.STEPS(sequenceId), undefined, {
      timeout: LLM_TIMEOUT_MS,
    });
    return data;
  },

  async getStep(stepId: number): Promise<WhatIfStep> {
    const { data } = await api.get<WhatIfStep>(API_ENDPOINTS.WHATIF.STEP(stepId));
    return data;
  },

  async predict(stepId: number, body: PredictionInput): Promise<WhatIfStep> {
    const { data } = await api.post<WhatIfStep>(API_ENDPOINTS.WHATIF.STEP_PREDICTION(stepId), body);
    return data;
  },

  async biggerHint(stepId: number): Promise<WhatIfStep> {
    const { data } = await api.post<WhatIfStep>(API_ENDPOINTS.WHATIF.STEP_HINT(stepId));
    return data;
  },

  async saveStepDraft(stepId: number, body: { xml?: string; schema_sql?: string }): Promise<void> {
    await api.put(API_ENDPOINTS.WHATIF.STEP_DRAFT(stepId), body);
  },

  async testStep(stepId: number, body: { xml: string; schema_sql: string }): Promise<TestResult> {
    const { data } = await api.post<TestResult>(API_ENDPOINTS.WHATIF.STEP_TEST(stepId), body, {
      timeout: LLM_TIMEOUT_MS,
    });
    return data;
  },

  /** Grade a revision. Streams status events, then `result`, then `done`. */
  submitStep(stepId: number, body: { xml: string; schema_sql: string; rationale: string }): AsyncGenerator<SubmitEvent> {
    return streamPost(API_ENDPOINTS.WHATIF.STEP_SUBMISSION(stepId), body);
  },

  async findRows(stepId: number, rows: FoundRowInput[]): Promise<WhatIfStep> {
    const { data } = await api.post<WhatIfStep>(API_ENDPOINTS.WHATIF.STEP_FIND(stepId), { rows });
    return data;
  },

  async cleanDryRun(stepId: number, cleanSql: string): Promise<DryRunResult> {
    const { data } = await api.post<DryRunResult>(API_ENDPOINTS.WHATIF.STEP_CLEAN(stepId), { clean_sql: cleanSql }, {
      timeout: LLM_TIMEOUT_MS,
    });
    return data;
  },

  async migrateDryRun(stepId: number, body: { clean_sql: string; migrate_sql: string; xml: string }): Promise<DryRunResult> {
    const { data } = await api.post<DryRunResult>(API_ENDPOINTS.WHATIF.STEP_MIGRATE(stepId), body, {
      timeout: LLM_TIMEOUT_MS,
    });
    return data;
  },

  // ---- the lab: one live database, a diagram, and event cards

  async getLab(sequenceId: number): Promise<WhatIfLab> {
    const { data } = await api.get<WhatIfLab>(API_ENDPOINTS.WHATIF.LAB(sequenceId));
    return data;
  },

  /** Run SQL on the live database, as in SQL Labs. */
  async labRun(sequenceId: number, sql: string): Promise<LabRunResult> {
    const { data } = await api.post<LabRunResult>(API_ENDPOINTS.WHATIF.LAB_RUN(sequenceId), { sql });
    return data;
  },

  /** Back to how the database was when the current card arrived. */
  async labReset(sequenceId: number): Promise<{ state: LabRunResult['state']; can_reset: boolean }> {
    const { data } = await api.post<{ state: LabRunResult['state']; can_reset: boolean }>(
      API_ENDPOINTS.WHATIF.LAB_RESET(sequenceId));
    return data;
  },

  async labDiagram(sequenceId: number, xml: string): Promise<void> {
    await api.put(API_ENDPOINTS.WHATIF.LAB_DIAGRAM(sequenceId), { xml });
  },

  /** The brief's records, tried on the live database. */
  async labBrief(sequenceId: number): Promise<WhatIfLab> {
    const { data } = await api.post<WhatIfLab>(API_ENDPOINTS.WHATIF.LAB_BRIEF(sequenceId), undefined, {
      timeout: LLM_TIMEOUT_MS,
    });
    return data;
  },

  /** The next event card, delivered into the live database. */
  async labNext(sequenceId: number): Promise<WhatIfLab> {
    const { data } = await api.post<WhatIfLab>(API_ENDPOINTS.WHATIF.LAB_NEXT(sequenceId), undefined, {
      timeout: LLM_TIMEOUT_MS,
    });
    return data;
  },

  /** Check a card against the live database as it is now. */
  async labCheck(stepId: number, xml: string): Promise<WhatIfLab> {
    const { data } = await api.post<WhatIfLab>(API_ENDPOINTS.WHATIF.STEP_LAB_CHECK(stepId), { xml }, {
      timeout: LLM_TIMEOUT_MS,
    });
    return data;
  },

  async labFinish(sequenceId: number): Promise<WhatIfLab> {
    const { data } = await api.post<WhatIfLab>(API_ENDPOINTS.WHATIF.LAB_FINISH(sequenceId));
    return data;
  },



  async clue(stepId: number, recordId: string): Promise<ClueResponse> {
    const { data } = await api.post<ClueResponse>(API_ENDPOINTS.WHATIF.STEP_CLUE(stepId), { record_id: recordId });
    return data;
  },



  async moveOn(stepId: number): Promise<WhatIfStep> {
    const { data } = await api.post<WhatIfStep>(API_ENDPOINTS.WHATIF.STEP_MOVE_ON(stepId));
    return data;
  },

  async startFinalRound(sequenceId: number): Promise<WhatIfStep> {
    const { data } = await api.post<WhatIfStep>(API_ENDPOINTS.WHATIF.FINAL_ROUND(sequenceId), undefined, {
      timeout: LLM_TIMEOUT_MS,
    });
    return data;
  },

  async getReport(sequenceId: number): Promise<WhatIfReport> {
    const { data } = await api.get<WhatIfReport>(API_ENDPOINTS.WHATIF.REPORT(sequenceId));
    return data;
  },

  async getChat(stepId: number): Promise<{ role: 'user' | 'assistant'; content: string }[]> {
    const { data } = await api.get<{ messages: { role: 'user' | 'assistant'; content: string }[] }>(
      API_ENDPOINTS.WHATIF.STEP_CHAT(stepId),
    );
    return data.messages;
  },

  /** Ask the tutor about this step; streams tokens, resolves with the full answer. */
  async askTutor(stepId: number, message: string, onToken?: (text: string) => void): Promise<string> {
    let text = '';
    for await (const ev of streamEvents(API_ENDPOINTS.WHATIF.STEP_QUERY(stepId), { message })) {
      if (ev.event === 'token') {
        text = String((ev.data as { text?: string }).text ?? text);
        onToken?.(text);
      } else if (ev.event === 'done') {
        return String((ev.data as { text?: string }).text ?? text);
      } else if (ev.event === 'error') {
        throw new Error(String((ev.data as { detail?: string }).detail ?? 'The tutor could not answer.'));
      }
    }
    return text;
  },

  async getConfig(questionId: number): Promise<WhatIfQuestionConfig> {
    const { data } = await api.get<WhatIfQuestionConfig>(API_ENDPOINTS.WHATIF.QUESTION_CONFIG(questionId));
    return data;
  },

  async saveConfig(questionId: number, body: WhatIfQuestionConfig): Promise<WhatIfQuestionConfig> {
    const { data } = await api.put<WhatIfQuestionConfig>(API_ENDPOINTS.WHATIF.QUESTION_CONFIG(questionId), body);
    return data;
  },

  async listRuns(questionId: number): Promise<AuditRun[]> {
    const { data } = await api.get<{ runs: AuditRun[] }>(API_ENDPOINTS.WHATIF.QUESTION_RUNS(questionId));
    return data.runs;
  },

  async flagStep(stepId: number, flagged: boolean, note: string): Promise<AuditStep> {
    const { data } = await api.put<AuditStep>(API_ENDPOINTS.WHATIF.STEP_FLAG(stepId), { flagged, note });
    return data;
  },

  /** Grade a dirty-data step: scripts on the live data, then the diagram. */
  submitMigration(
    stepId: number,
    body: { clean_sql: string; migrate_sql: string; xml: string; rationale: string },
  ): AsyncGenerator<SubmitEvent> {
    return streamPost(API_ENDPOINTS.WHATIF.STEP_MIGRATION_SUBMISSION(stepId), body);
  },
};

async function* streamPost(path: string, body: unknown): AsyncGenerator<SubmitEvent> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('access_token') : null;
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  if (!response.ok || !response.body) {
    let detail = `Submission failed (${response.status})`;
    try {
      const parsed = (await response.json()) as { detail?: unknown };
      if (typeof parsed.detail === 'string') detail = parsed.detail;
    } catch {
      // not JSON: keep the status line
    }
    throw new Error(detail);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let cut = buffer.indexOf('\n\n');
    while (cut >= 0) {
      const event = parseBlock(buffer.slice(0, cut));
      buffer = buffer.slice(cut + 2);
      if (event) {
        yield event;
        if (event.event === 'done' || event.event === 'error') return;
      }
      cut = buffer.indexOf('\n\n');
    }
  }
  throw new Error('The grading stream ended before a result.');
}

type RawEvent = { event: string; data: unknown };

async function* streamEvents(path: string, body: unknown): AsyncGenerator<RawEvent> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('access_token') : null;
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  if (!response.ok || !response.body) {
    let detail = `Request failed (${response.status})`;
    try {
      const parsed = (await response.json()) as { detail?: unknown };
      if (typeof parsed.detail === 'string') detail = parsed.detail;
    } catch {
      // not JSON
    }
    throw new Error(detail);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    let cut = buffer.indexOf('\n\n');
    while (cut >= 0) {
      const block = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      let event = '';
      const data: string[] = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
      }
      if (event && data.length) {
        try {
          yield { event, data: JSON.parse(data.join('\n')) };
        } catch {
          // malformed block: skip it
        }
      }
      cut = buffer.indexOf('\n\n');
    }
  }
}
