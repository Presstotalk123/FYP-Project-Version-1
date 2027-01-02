export type QuestDifficulty = 'easy' | 'medium' | 'hard';

/** A topic a quest can be tagged with (the tier topics). */
export interface QuestTopicOption {
  /** e.g. "sql:inner_join", "erd". */
  key: string;
  label: string;
  /** Group shown in the topic picker. */
  category: string;
}

// --- Staff ----------------------------------------------------------------------

export interface QuestOption {
  text: string;
  is_correct: boolean;
  reason: string | null;
}

export interface QuestQuestionIn {
  text: string;
  options: { text: string; is_correct: boolean; reason?: string | null }[];
  explanation?: string | null;
  hint?: string | null;
}

export interface QuestIn {
  title: string;
  description?: string | null;
  difficulty: QuestDifficulty;
  /** Empty = every class group. */
  class_groups: string[];
  opens_at: string | null;
  due_at: string | null;
  max_attempts: number;
  topics: string[];
  /** Omit to keep the current questions (required once anyone has attempted). */
  questions?: QuestQuestionIn[];
  /** Some questions were drafted from slides: the quest is saved with source "generated". */
  generated?: boolean;
}

export interface QuestGenerateResult {
  questions: QuestQuestionIn[];
  /** Questions the AI returned that broke the quest rules, so were left out. */
  dropped: number;
  /** The file was too long, so only its start was used. */
  truncated: boolean;
}

export interface QuestQuestionOut {
  id: number;
  position: number;
  text: string;
  options: QuestOption[];
  explanation: string | null;
  hint: string | null;
}

export interface QuestStaffSummary {
  id: number;
  title: string;
  difficulty: QuestDifficulty;
  class_groups: string[];
  opens_at: string | null;
  due_at: string | null;
  max_attempts: number;
  is_published: boolean;
  source: string;
  topics: QuestTopicOption[];
  question_count: number;
  /** Students who submitted at least one attempt. */
  student_count: number;
  /** When staff released the answers (which closes the quest); null = not released. */
  answers_released_at: string | null;
  updated_at: string | null;
}

export interface QuestStaffDetail extends QuestStaffSummary {
  description: string | null;
  questions: QuestQuestionOut[];
  /** Students with an attempt started but not submitted. */
  in_progress_count: number;
  /** Someone has attempted: questions, topics and difficulty can't change. */
  locked: boolean;
}

export interface QuestResultRow {
  student_id: number;
  name: string | null;
  email: string;
  class_group: string | null;
  attempts: number;
  best_score: number | null;
  max_score: number | null;
  best_percent: number | null;
  best_hints_used: number;
  best_time_seconds: number | null;
  last_submitted_at: string | null;
}

export interface QuestQuestionStat {
  question_id: number;
  position: number;
  text: string;
  correct_percent: number | null;
}

export interface QuestResults {
  quest_id: number;
  title: string;
  rows: QuestResultRow[];
  questions: QuestQuestionStat[];
}

// --- Student --------------------------------------------------------------------

export interface StudentQuestSummary {
  id: number;
  title: string;
  description: string | null;
  difficulty: QuestDifficulty;
  topics: QuestTopicOption[];
  question_count: number;
  opens_at: string | null;
  due_at: string | null;
  max_attempts: number;
  attempts_used: number;
  best_percent: number | null;
  in_progress: boolean;
  closed: boolean;
  answers_released: boolean;
  stars: number;
}

export interface StudentQuestOption {
  text: string;
  is_correct: boolean | null;
  reason: string | null;
}

export interface StudentQuestQuestion {
  id: number;
  position: number;
  text: string;
  options: StudentQuestOption[];
  has_hint: boolean;
  /** Paid for on an earlier attempt: opening it again is free. */
  hint_unlocked: boolean;
  hint: string | null;
  explanation: string | null;
  your_answer: number | null;
}

export interface StudentQuestAttempt {
  id: number;
  attempt_number: number;
  started_at: string;
  submitted_at: string | null;
  score: number | null;
  max_score: number | null;
  percent: number | null;
  hints_used: number[];
}

export interface StudentQuestDetail extends StudentQuestSummary {
  questions: StudentQuestQuestion[];
  attempts: StudentQuestAttempt[];
  current_attempt_id: number | null;
  answers_revealed: boolean;
  can_start: boolean;
  reason_cannot_start: string | null;
  pass_percent: number;
  /** Stars spent to open a hint (once per question). */
  hint_cost: number;
}
