export type AcademyTab =
  | 'dashboard'
  | 'drills'
  | 'quiz'
  | 'hub'
  | 'rights'
  | 'history';

export interface CueCatalogItem {
  id: string;
  stage: number;
  weight: number;
  label: string;
  description: string;
}

export interface AdaptiveRecommendation {
  drill_id: string;
  targeted_flags: string[];
  recommended_difficulty: number;
  consecutive_safe_runs: number;
  missed_flag_counts?: Record<string, number>;
  reason_key: 'missed_flags' | 'escalated_difficulty' | 'starter' | string;
}

export interface DrillRunRecord {
  id: number;
  drill_id: string;
  channel: 'call' | 'sms';
  difficulty: number;
  action_id: string;
  paused: boolean;
  time_to_verify_ms: number;
  flags_spotted: string[];
  flags_missed: string[];
  paid_or_shared_otp: boolean;
  verified_separate_channel: boolean;
  score: number;
  created_at: string;
}

export interface QuizAttemptRecord {
  id: number;
  correct_count: number;
  total_count: number;
  score_pct: number;
  missed_cues: string[];
  lang: string;
  created_at: string;
}

export interface AcademyOverview {
  lang: string;
  safety_score: number;
  average_drill_score: number | null;
  pause_rate_pct: number | null;
  avg_time_to_verify_ms: number | null;
  drill_runs_count: number;
  quiz_attempts_count: number;
  latest_quiz_pct: number | null;
  consecutive_safe_runs: number;
  recommended_difficulty: number;
  missed_flag_counts: Record<string, number>;
  next_drill: AdaptiveRecommendation;
  simulation_notice: string;
  recent_runs: DrillRunRecord[];
  recent_quiz_attempts?: QuizAttemptRecord[];
}

export interface DrillTurn {
  t_s: number;
  speaker: string;
  text: string;
}

export interface DrillAction {
  id: string;
  label: string;
}

export interface DrillItem {
  id: string;
  channel: 'call' | 'sms';
  script_type: string;
  base_difficulty: number;
  active_difficulty: number;
  cues: string[];
  title: string;
  caller_label: string;
  summary: string;
  harder_note: string;
  turns: DrillTurn[];
  actions: DrillAction[];
}

export interface DrillsListResponse {
  lang: string;
  simulation_notice: string;
  cues_catalog: CueCatalogItem[];
  drills: DrillItem[];
  recommendation: AdaptiveRecommendation;
  recent_runs: DrillRunRecord[];
}

export interface DrillSubmitResponse {
  run_id: number;
  drill_id: string;
  channel: 'call' | 'sms';
  paused: boolean;
  time_to_verify_ms: number;
  flags_spotted: string[];
  flags_missed: string[];
  paid_or_shared_otp: boolean;
  verified_separate_channel: boolean;
  score: number;
  raw_score: number;
  breakdown: {
    base: number;
    paid_or_shared_otp_penalty: number;
    slow_verify_penalty: number;
    missed_flags_penalty: number;
    separate_channel_bonus: number;
  };
  next_recommendation: AdaptiveRecommendation;
}

export interface QuizOption {
  id: string;
  text: string;
}

export interface QuizQuestion {
  id: string;
  category: string;
  cues: string[];
  prompt: string;
  options: QuizOption[];
}

export interface QuizRoundResponse {
  lang: string;
  total_bank_size: number;
  round_size: number;
  questions: QuizQuestion[];
}

export interface QuizQuestionResult {
  question_id: string;
  selected_option: string;
  correct_option: string;
  is_correct: boolean;
  explanation: string;
  cues: string[];
}

export interface QuizSubmitResponse {
  attempt_id: number;
  correct_count: number;
  total_count: number;
  score_pct: number;
  missed_cues: string[];
  results: QuizQuestionResult[];
}

export interface HubPattern {
  id: string;
  cues: string[];
  title: string;
  summary: string;
  what_to_do: string;
}

export interface HubPortal {
  id: string;
  name: string;
  url: string;
  display_url: string;
  description: string;
  source: string;
}

export interface HubResponse {
  lang: string;
  patterns: HubPattern[];
  portals: HubPortal[];
  cues_catalog: CueCatalogItem[];
}

export interface LawProvision {
  id: string;
  act: string;
  section: string;
  title: string;
  punishment_summary: string;
  statutory_text: string;
  plain_summary: string;
  source_label: string;
  source_url: string;
}

export interface GuideStep {
  step: number;
  title: string;
  detail: string;
}

export interface RightsResponse {
  lang: string;
  laws: LawProvision[];
  guide_1930: {
    helpline: string;
    portal_url: string;
    chakshu_url: string;
    title: string;
    intro: string;
    steps: GuideStep[];
    checklist: string[];
  };
}
