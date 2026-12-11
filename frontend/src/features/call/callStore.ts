import { create } from 'zustand';
import {
  apiClient,
  type HoldStatus,
  type QuickCheckAnswers,
  type RiskLevel,
} from '../../shared';

export type CodewordResult = 'match' | 'mismatch' | 'refused';

export interface TrustedContact {
  id: string;
  name: string;
  relation: string;
  handle: string;
  verified: boolean;
  lastReply?: 'idle' | 'waiting' | 'yes' | 'no';
}

export interface TranscriptLine {
  t_ms: number;
  text: string;
  lang: string;
}

export interface SystemModeNotice {
  fallback: string;
  reason: string;
}

export interface HoldSnapshot {
  status: HoldStatus;
  contactCurrent: string | null;
  deadlineTs: number | null;
  escalationIdx: number;
}

export interface CallAssessment {
  source: 'none' | 'live_mic' | 'scenario_ws' | 'quick_check';
  level: RiskLevel;
  score: number;
  confidence: number;
  reasons: string[];
  stageIndex: number;
  stageScript: string | null;
  transcript: string;
  holdRecommended: boolean;
  lanes: {
    audio: { score: number; reliability: number };
    conversation: { score: number; reliability: number };
    context: { score: number; reliability: number };
  };
}

export const INITIAL_ASSESSMENT: CallAssessment = {
  source: 'none',
  level: 'low',
  score: 0,
  confidence: 0,
  reasons: [],
  stageIndex: 0,
  stageScript: null,
  transcript: '',
  holdRecommended: false,
  lanes: {
    audio: { score: 0, reliability: 0 },
    conversation: { score: 0, reliability: 0 },
    context: { score: 0, reliability: 0 },
  },
};

export const INITIAL_HOLD: HoldSnapshot = {
  status: 'none',
  contactCurrent: null,
  deadlineTs: null,
  escalationIdx: 0,
};

interface BackendContactRead {
  id: string;
  name: string;
  relation: string | null;
  priority: number;
  active: boolean;
  telegram_linked: boolean;
  created_at: number;
}

const CONTACTS_KEY = 'trustvoice.trustedContacts.v1';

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
  return [];
}

interface CallStoreState {
  contacts: TrustedContact[];
  codewordConfigured: boolean;
  assessment: CallAssessment;
  transcriptLog: TranscriptLine[];
  holdState: HoldSnapshot;
  codewordResult: CodewordResult | null;
  systemModes: SystemModeNotice[];

  sessionId: string | null;
  sessionMode: 'idle' | 'live' | 'scenario' | 'quick';
  wsConnected: boolean;
  micActive: boolean;
  micPermission: 'unknown' | 'granted' | 'denied' | 'unavailable';
  audioLevel: number;
  framesSent: number;
  elapsedSec: number;
  errorMsg: string | null;
  scenarioRunning: boolean;

  setAssessment: (assessment: CallAssessment) => void;
  appendTranscript: (line: TranscriptLine) => void;
  setHoldState: (hold: HoldSnapshot) => void;
  setCodewordResult: (res: CodewordResult | null) => void;
  addSystemMode: (notice: SystemModeNotice) => void;
  setSessionMeta: (patch: Partial<Pick<
    CallStoreState,
    | 'sessionId'
    | 'sessionMode'
    | 'wsConnected'
    | 'micActive'
    | 'micPermission'
    | 'audioLevel'
    | 'framesSent'
    | 'elapsedSec'
    | 'errorMsg'
    | 'scenarioRunning'
  >>) => void;
  resetSessionState: (source?: CallAssessment['source']) => void;

  syncCircleFromBackend: () => Promise<void>;
  addContact: (contact: Omit<TrustedContact, 'id' | 'verified' | 'lastReply'>) => Promise<void>;
  removeContact: (id: string) => Promise<void>;
  updateContactReply: (id: string, reply: TrustedContact['lastReply']) => void;
  saveCodeword: (raw: string) => Promise<void>;
}

export const useCallStore = create<CallStoreState>((set, get) => ({
  contacts: loadInitialContacts(),
  codewordConfigured: false,
  assessment: INITIAL_ASSESSMENT,
  transcriptLog: [],
  holdState: INITIAL_HOLD,
  codewordResult: null,
  systemModes: [],

  sessionId: null,
  sessionMode: 'idle',
  wsConnected: false,
  micActive: false,
  micPermission: 'unknown',
  audioLevel: 0,
  framesSent: 0,
  elapsedSec: 0,
  errorMsg: null,
  scenarioRunning: false,

  setAssessment: (assessment) => set({ assessment }),

  appendTranscript: (line) =>
    set((state) => {
      const nextLog = [...state.transcriptLog.slice(-19), line];
      return {
        transcriptLog: nextLog,
        assessment: {
          ...state.assessment,
          transcript: line.text,
        },
      };
    }),

  setHoldState: (holdState) => set({ holdState }),
  setCodewordResult: (codewordResult) => set({ codewordResult }),

  addSystemMode: (notice) =>
    set((state) => ({
      systemModes: [...state.systemModes, notice],
    })),

  setSessionMeta: (patch) => set(patch),

  resetSessionState: (source = 'none') =>
    set({
      assessment: { ...INITIAL_ASSESSMENT, source },
      transcriptLog: [],
      holdState: INITIAL_HOLD,
      codewordResult: null,
      systemModes: [],
      audioLevel: 0,
      framesSent: 0,
      elapsedSec: 0,
      errorMsg: null,
      scenarioRunning: false,
    }),

  syncCircleFromBackend: async () => {
    try {
      const [rows, cwStatus] = await Promise.all([
        apiClient.get<BackendContactRead[]>('/api/core/contacts'),
        apiClient.get<{ configured: boolean }>('/api/core/codeword/status'),
      ]);
      const mapped: TrustedContact[] = rows.map((r) => ({
        id: r.id,
        name: r.name,
        relation: r.relation || 'Family',
        handle: r.telegram_linked ? 'Telegram linked' : 'Local simulator',
        verified: true,
        lastReply: 'idle',
      }));
      try {
        window.localStorage.setItem(CONTACTS_KEY, JSON.stringify(mapped));
      } catch {
        // ignore
      }
      set({ contacts: mapped, codewordConfigured: cwStatus.configured });
    } catch {
      // Keep existing local contacts if backend unavailable
    }
  },

  addContact: async (contact) => {
    try {
      const created = await apiClient.post<BackendContactRead>('/api/core/contacts', {
        name: contact.name,
        relation: contact.relation,
        priority: get().contacts.length,
      });
      const entry: TrustedContact = {
        id: created.id,
        name: created.name,
        relation: created.relation || contact.relation,
        handle: contact.handle || 'Local simulator',
        verified: true,
        lastReply: 'idle',
      };
      set((state) => {
        const next = [...state.contacts, entry];
        try {
          window.localStorage.setItem(CONTACTS_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return { contacts: next };
      });
    } catch {
      set((state) => ({
        contacts: [
          ...state.contacts,
          { ...contact, id: `c-${Date.now()}`, verified: true, lastReply: 'idle' },
        ],
      }));
    }
  },

  removeContact: async (id) => {
    try {
      await apiClient.del(`/api/core/contacts/${encodeURIComponent(id)}`);
    } catch {
      // ignore if local-only
    }
    set((state) => {
      const next = state.contacts.filter((c) => c.id !== id);
      try {
        window.localStorage.setItem(CONTACTS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return { contacts: next };
    });
  },

  updateContactReply: (id, reply) =>
    set((state) => ({
      contacts: state.contacts.map((c) => (c.id === id ? { ...c, lastReply: reply } : c)),
    })),

  saveCodeword: async (raw) => {
    await apiClient.post('/api/core/codeword', { codeword: raw });
    set({ codewordConfigured: true });
  },
}));

export type { QuickCheckAnswers };
