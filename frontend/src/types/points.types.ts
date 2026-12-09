export interface PointsSummary {
  balance: number;
  lifetime: number;
}

/** One line of the "How to earn stars" table. */
export interface PointRule {
  label: string;
  stars: string;
}

/** One ledger row, newest first on the history page. */
export interface PointEventRow {
  id: number;
  reason: 'sql_question' | 'er_question' | 'ra_question' | 'normalization_question' | 'lab_complete'
    | 'lab_finish_rank' | 'login_day' | 'quest' | 'topic_tier' | 'badge' | string;
  label: string;
  item_title: string | null;
  amount: number;
  earned_at: string;
}

/** Star values per practice item and what the student has earned (⭐ badges). */
export interface PointsBadges {
  /** SQL question id -> stars. Only published practice items, so assessment copies have none. */
  questions: Record<string, number>;
  er_questions: Record<string, number>;
  /** Empty while RA is switched off. */
  ra_questions: Record<string, number>;
  normalization_questions: Record<string, number>;
  /** Lab id -> stars for completing it. */
  labs: Record<string, number>;
  /** Published quest id -> stars for reaching the pass mark. */
  quests: Record<string, number>;
  lab_task: number;
  lab_complete_bonus: number;
  /** Finish place ("1".."3") -> extra stars. */
  lab_finish_rank: Record<string, number>;
  /** Credited items, e.g. "question:12", "lab:3", "quest:4". Items hiding correctness are left out. */
  earned: string[];
}

export type TierName = 'basic' | 'intermediate' | 'advanced' | 'master';

/** One topic in the "Topic badges" table. */
export interface TopicTierRow {
  /** Stable topic key, e.g. "sql:inner_join", "erd", "graph". */
  topic: string;
  label: string;
  /** Highest tier reached; null before Basic. */
  tier: TierName | null;
  /** Items counted toward the next tier (daily limit applied): completed ones for Basic, qualifying ones after. */
  counted: number;
  /** Null once Master is reached. */
  next_tier: TierName | null;
  next_threshold: number | null;
}

export interface TopicTiers {
  thresholds: Record<TierName, number>;
  daily_limit: number;
  topics: TopicTierRow[];
  topics_not_started: number;
}

/** One single-tier badge (ported from EduQuest) and whether the student has it. */
export interface BadgeInfo {
  key: string;
  name: string;
  description: string;
  condition: string;
  stars: number;
  earned_at: string | null;
}

export interface PointsHistory {
  summary: PointsSummary;
  rules: PointRule[];
  events: PointEventRow[];
  badges: BadgeInfo[];
  /** Null for the pilot's single-tier (control) group. */
  tiers: TopicTiers | null;
}
