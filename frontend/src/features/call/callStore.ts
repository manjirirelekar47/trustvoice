import { create } from 'zustand';
import { apiClient, type QuickCheckAnswers, type RiskLevel } from '../../shared';

export interface TrustedContact {
  id: string;
  name: string;
  relation: string;
  handle: string;
  verified: boolean;
  lastReply?: 'idle' | 'waiting' | 'yes' | 'no';
}

export interface CallAssessment {
  source: 'none' | 'live_ws' | 'live_demo' | 'quick_check';
  level: RiskLevel;
  score: number;
  confidence: number;
  reasons: string[];
  stageIndex: number;
  stageScript: string | null;
  transcript: string;
  lanes: {
    audio: { score: number; reliability: number };
    conversation: { score: number; reliability: number };
    context: { score: number; reliability: number };
  };
}

const CUE_WEIGHTS: Record<string, { stage: number; w: number }> = {
  authority: { stage: 1, w: 0.2 },
  family_claim: { stage: 1, w: 0.2 },
  urgency: { stage: 2, w: 0.2 },
  arrest_threat: { stage: 2, w: 0.45 },
  secrecy: { stage: 3, w: 0.35 },
  stay_on_line: { stage: 3, w: 0.3 },
  otp: { stage: 4, w: 0.55 },
  money: { stage: 4, w: 0.45 },
  cash_courier: { stage: 4, w: 0.5 },
};

const CONTEXT_WEIGHTS: Record<string, number> = {
  unknown_number: 0.3,
  odd_hour: 0.25,
  known_person_new_number: 0.5,
  hidden_or_intl: 0.3,
};

function noisyOr(items: number[]): number {
  if (items.length === 0) return 0;
  let prod = 1;
  for (const w of items) {
    prod *= 1 - w;
  }
  return Number((1 - prod).toFixed(2));
}

function levelRank(level: RiskLevel): number {
  return { low: 0, caution: 1, high: 2, critical: 3 }[level];
}

function maxLevel(a: RiskLevel, b: RiskLevel): RiskLevel {
  return levelRank(a) >= levelRank(b) ? a : b;
}

export function evaluateDeterministicRisk(params: {
  cues: string[];
  contextKeys: string[];
  audioScore?: number;
  audioReliability?: number;
  convReliability?: number;
  source: CallAssessment['source'];
  transcript: string;
  stageScript?: string | null;
}): CallAssessment {
  const uniqueCues = Array.from(new Set(params.cues));
  const uniqueCtx = Array.from(new Set(params.contextKeys));

  const convScore = noisyOr(uniqueCues.map((c) => CUE_WEIGHTS[c]?.w ?? 0.2));
  const ctxScore = noisyOr(uniqueCtx.map((k) => CONTEXT_WEIGHTS[k] ?? 0.25));
  const audioScore = params.audioScore ?? 0;
  const audioRel = params.audioReliability ?? 0;
  const convRel = params.convReliability ?? (uniqueCues.length > 0 ? 0.88 : 0.4);
  const ctxRel = uniqueCtx.length > 0 ? 1.0 : 0.6;

  const W = { audio: 0.3, conversation: 0.5, context: 0.2 };
  const num = W.audio * audioRel * audioScore + W.conversation * convRel * convScore + W.context * ctxRel * ctxScore;
  const den = W.audio * audioRel + W.conversation * convRel + W.context * ctxRel;
  const score = den > 0 ? Number((num / den).toFixed(2)) : 0;
  const confidence = Number((den / 1.0).toFixed(2));

  let level: RiskLevel =
    score < 0.25 ? 'low' : score < 0.5 ? 'caution' : score < 0.75 ? 'high' : 'critical';

  const cueSet = new Set(uniqueCues);
  const hasPay = cueSet.has('otp') || cueSet.has('money') || cueSet.has('cash_courier');

  // Guardrails matching contracts/taxonomy.json & report section 5
  if (cueSet.has('otp') && (cueSet.has('urgency') || cueSet.has('secrecy'))) {
    level = maxLevel(level, 'high');
  }
  if ((cueSet.has('money') || cueSet.has('cash_courier')) && cueSet.has('secrecy')) {
    level = maxLevel(level, 'high');
  }
  if (cueSet.has('arrest_threat') && hasPay) {
    level = 'critical';
  }
  if (uniqueCues.length === 1 && cueSet.has('urgency') && levelRank(level) > 1) {
    level = 'caution';
  }

  const stageIndex = uniqueCues.reduce(
    (maxStage, c) => Math.max(maxStage, CUE_WEIGHTS[c]?.stage ?? 0),
    0,
  );

  return {
    source: params.source,
    level,
    score,
    confidence,
    reasons: [...uniqueCues, ...uniqueCtx],
    stageIndex,
    stageScript: params.stageScript ?? null,
    transcript: params.transcript,
    lanes: {
      audio: { score: audioScore, reliability: audioRel },
      conversation: { score: convScore, reliability: convRel },
      context: { score: ctxScore, reliability: ctxRel },
    },
  };
}

export function evaluateQuickCheckAnswers(answers: QuickCheckAnswers): CallAssessment {
  const cues: string[] = [];
  const contextKeys: string[] = [];

  if (answers.who === 'family') cues.push('family_claim');
  else if (answers.who) cues.push('authority');

  if (answers.ask === 'OTP-PIN') cues.push('otp');
  else if (answers.ask === 'money') cues.push('money');
  else if (answers.ask === 'cash_handover') cues.push('cash_courier');

  const behaviours = Array.isArray(answers.behaviour) ? answers.behaviour : [answers.behaviour];
  for (const b of behaviours) {
    if (b && b !== 'none') cues.push(b);
  }

  if (answers.origin === 'unknown') contextKeys.push('unknown_number');
  else if (answers.origin === 'known_but_new') contextKeys.push('known_person_new_number');
  else if (answers.origin === 'hidden-intl') contextKeys.push('hidden_or_intl');

  return evaluateDeterministicRisk({
    cues,
    contextKeys,
    audioScore: 0,
    audioReliability: 0,
    convReliability: 0.9,
    source: 'quick_check',
    transcript: '',
  });
}

const CONTACTS_KEY = 'trustvoice.trustedContacts.v1';
const LEGACY_CODEWORD_HASH_KEY = 'trustvoice.codewordHash.v1';

// Scrub any legacy client-side code word hash from browser storage
try {
  window.localStorage.removeItem(LEGACY_CODEWORD_HASH_KEY);
} catch {
  // ignore storage errors
}

function loadInitialContacts(): TrustedContact[] {
  try {
    const raw = window.localStorage.getItem(CONTACTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as TrustedContact[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return [
    {
      id: 'c-rohan',
      name: 'Rohan',
      relation: 'Son',
      handle: '+91 98765 43210',
      verified: true,
      lastReply: 'idle',
    },
    {
      id: 'c-priya',
      name: 'Priya',
      relation: 'Daughter',
      handle: '+91 98230 11224',
      verified: true,
      lastReply: 'idle',
    },
  ];
}

export const EMPTY_ASSESSMENT: CallAssessment = {
  source: 'none',
  level: 'low',
  score: 0,
  confidence: 0,
  reasons: [],
  stageIndex: 0,
  stageScript: null,
  transcript: '',
  lanes: {
    audio: { score: 0, reliability: 0 },
    conversation: { score: 0, reliability: 0 },
    context: { score: 0, reliability: 0 },
  },
};

export type CodewordVerifyResult = 'match' | 'mismatch' | 'refused' | 'not_configured';

interface CallStoreState {
  contacts: TrustedContact[];
  codewordConfigured: boolean;
  assessment: CallAssessment;
  setAssessment: (assessment: CallAssessment) => void;
  resetAssessment: () => void;
  addContact: (contact: Omit<TrustedContact, 'id' | 'verified' | 'lastReply'>) => void;
  removeContact: (id: string) => void;
  updateContactReply: (id: string, reply: TrustedContact['lastReply']) => void;
  refreshCodewordStatus: () => Promise<boolean>;
  saveCodeword: (raw: string) => Promise<void>;
  verifyCodeword: (payload: { answerText?: string; refused?: boolean }) => Promise<CodewordVerifyResult>;
}

export const useCallStore = create<CallStoreState>((set) => ({
  contacts: loadInitialContacts(),
  codewordConfigured: false,
  assessment: EMPTY_ASSESSMENT,

  setAssessment: (assessment) => set({ assessment }),
  resetAssessment: () => set({ assessment: EMPTY_ASSESSMENT }),

  addContact: (contact) =>
    set((state) => {
      const next: TrustedContact[] = [
        ...state.contacts,
        {
          ...contact,
          id: `c-${Date.now()}`,
          verified: true,
          lastReply: 'idle',
        },
      ];
      try {
        window.localStorage.setItem(CONTACTS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return { contacts: next };
    }),

  removeContact: (id) =>
    set((state) => {
      const next = state.contacts.filter((c) => c.id !== id);
      try {
        window.localStorage.setItem(CONTACTS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return { contacts: next };
    }),

  updateContactReply: (id, reply) =>
    set((state) => ({
      contacts: state.contacts.map((c) => (c.id === id ? { ...c, lastReply: reply } : c)),
    })),

  refreshCodewordStatus: async () => {
    const res = await apiClient.get<{ configured: boolean }>('/api/core/codeword/status');
    set({ codewordConfigured: res.configured });
    return res.configured;
  },

  saveCodeword: async (raw) => {
    const res = await apiClient.post<{ configured: boolean }>('/api/core/codeword', {
      codeword: raw,
    });
    set({ codewordConfigured: res.configured });
  },

  verifyCodeword: async ({ answerText, refused = false }) => {
    const res = await apiClient.post<{
      result: CodewordVerifyResult;
      configured: boolean;
    }>('/api/core/codeword/verify', {
      answer_text: refused ? null : answerText ?? '',
      refused,
    });
    set({ codewordConfigured: res.configured });
    return res.result;
  },
}));
