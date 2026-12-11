import type {
  LaneScore,
  LangCode,
  ReasonItem,
  RiskLevel,
  StageInfo,
} from '../../shared';

export interface TimelineEntry {
  session_id: string;
  t_ms: number;
  level: RiskLevel;
  score: number;
  confidence: number;
  lanes: {
    audio: LaneScore;
    conversation: LaneScore;
    context: LaneScore;
  };
  reasons: ReasonItem[];
  stage: StageInfo;
  hold_recommended: boolean;
  has_speech?: boolean;
  speech_ratio?: number;
  latency_ms?: number;
}

export interface AnalyzeResponse {
  session_id: string;
  scenario_id?: string;
  title?: string;
  duration_ms?: number;
  window_count?: number;
  audio_enabled?: boolean;
  model_status?: Record<string, string>;
  total_latency_ms: number;
  summary: {
    session_id: string;
    final_level: RiskLevel;
    final_score: number;
    confidence: number;
    reasons: ReasonItem[];
    stage: StageInfo;
  };
  final_update: TimelineEntry | null;
  timeline: TimelineEntry[];
  transcripts: Array<{ t_ms: number; text: string; lang: LangCode }>;
}

export interface ScenarioMetaItem {
  id: string;
  title: string;
  description: string;
  category: string;
  turn_count: number;
  has_audio: boolean;
}

export interface AuditVerifyResult {
  valid: boolean;
  total_rows: number;
  first_broken_seq: number | null;
  reason: string | null;
}

export interface AuditEntryRow {
  seq: number;
  session_id: string;
  ts_ms: number;
  event: string;
  payload: Record<string, unknown>;
  prev_hash: string;
  row_hash: string;
  hash_prefix: string;
}

export interface EvalSummary {
  scam_total: number;
  scam_detected: number;
  detection_rate: number;
  genuine_total: number;
  false_alarms: number;
  false_alarm_rate: number;
  targets: {
    detection_rate_min: number;
    false_alarm_rate_max: number;
    meets_targets: boolean;
  };
  latency_ms: {
    mean: number;
    p50: number;
    p95: number;
    max: number;
  };
  audio_runs_total: number;
  audio_runs_passed: number;
  audio_runs: Array<{
    id: string;
    wav: string;
    expected_category: string;
    final_level?: RiskLevel;
    final_score?: number;
    total_latency_ms?: number;
    passed: boolean;
  }>;
}
