import type React from 'react';

export type RiskLevel = 'low' | 'caution' | 'high' | 'critical';

export type HoldStatus =
  | 'none'
  | 'codeword'
  | 'awaiting_circle'
  | 'released'
  | 'confirmed_scam'
  | 'held_no_reply'
  | 'cooling_off'
  | 'handover';

export type LangCode = 'en' | 'hi' | 'mr';
export type SessionMode = 'live' | 'quick' | 'scenario';

export interface LaneScore {
  score: number;
  reliability: number;
}

export interface ReasonItem {
  code: string;
  text_key: string;
}

export interface StageInfo {
  script: string | null;
  index: number;
  total: number;
}

export interface RiskUpdateEvent {
  type: 'risk.update';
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
}

export interface TranscriptPartialEvent {
  type: 'transcript.partial';
  t_ms: number;
  text: string;
  lang: LangCode;
}

export interface HoldStateEvent {
  type: 'hold.state';
  status: HoldStatus;
  contact_current?: string | null;
  deadline_ts?: number | null;
  escalation_idx: number;
}

export interface AuditEntryEvent {
  type: 'audit.entry';
  seq: number;
  event: string;
  hash_prefix: string;
}

export interface SystemModeEvent {
  type: 'system.mode';
  fallback: string;
  reason: string;
}

export type ServerWsEvent =
  | RiskUpdateEvent
  | TranscriptPartialEvent
  | HoldStateEvent
  | AuditEntryEvent
  | SystemModeEvent;

export interface QuickCheckAnswers {
  who: string;
  ask: string;
  behaviour: string | string[];
  origin: string;
}

export interface FeatureRoute {
  path: string;
  labelKey: string;
  ns: string;
  order?: number;
  element: React.ReactElement;
}
