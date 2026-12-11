import { useEffect } from 'react';
import { create } from 'zustand';
import { useTranslation } from 'react-i18next';
import {
  TrustVoiceWsClient,
  type AuditEntryEvent,
  type HoldStateEvent,
  type LangCode,
  type QuickCheckAnswers,
  type RiskUpdateEvent,
  type ServerWsEvent,
  type SystemModeEvent,
  type TranscriptPartialEvent,
} from '../../../shared';

export type ScenarioId = 'digital_arrest' | 'family_emergency' | 'genuine_urgent';
export type CallSessionStatus = 'idle' | 'connecting' | 'active' | 'ended';
export type WsErrorCode = 'connection_failed' | 'connection_closed';

interface CallStoreState {
  sessionId: string | null;
  status: CallSessionStatus;
  mode: 'live' | 'quick' | 'scenario' | null;
  connected: boolean;
  wsError: WsErrorCode | null;
  micActive: boolean;
  micError: string | null;
  startedAt: number | null;
  elapsedSec: number;
  risk: RiskUpdateEvent | null;
  transcripts: TranscriptPartialEvent[];
  holdState: HoldStateEvent | null;
  auditEntries: AuditEntryEvent[];
  systemMode: SystemModeEvent | null;
  holdDismissed: boolean;
}

const INITIAL_STATE: CallStoreState = {
  sessionId: null,
  status: 'idle',
  mode: null,
  connected: false,
  wsError: null,
  micActive: false,
  micError: null,
  startedAt: null,
  elapsedSec: 0,
  risk: null,
  transcripts: [],
  holdState: null,
  auditEntries: [],
  systemMode: null,
  holdDismissed: false,
};

export const useCallStore = create<CallStoreState>(() => ({ ...INITIAL_STATE }));

let activeClient: TrustVoiceWsClient | null = null;
let manualDisconnect = false;
let connectWatchdog: number | null = null;
let activeStream: MediaStream | null = null;
let activeAudioCtx: AudioContext | null = null;
let activeWorklet: AudioWorkletNode | null = null;

function makeSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `s-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function clearWatchdog(): void {
  if (connectWatchdog !== null) {
    window.clearTimeout(connectWatchdog);
    connectWatchdog = null;
  }
}

function teardownMedia(): void {
  if (activeWorklet) {
    activeWorklet.port.onmessage = null;
    activeWorklet.disconnect();
    activeWorklet = null;
  }
  if (activeAudioCtx) {
    void activeAudioCtx.close().catch(() => {});
    activeAudioCtx = null;
  }
  if (activeStream) {
    for (const track of activeStream.getTracks()) {
      track.stop();
    }
    activeStream = null;
  }
  useCallStore.setState({ micActive: false });
}

function teardownSocket(): void {
  clearWatchdog();
  if (activeClient) {
    manualDisconnect = true;
    const prev = activeClient;
    activeClient = null;
    prev.disconnect();
  }
}

function handleServerEvent(event: ServerWsEvent): void {
  switch (event.type) {
    case 'risk.update':
      useCallStore.setState({ risk: event });
      break;
    case 'transcript.partial':
      useCallStore.setState((prev) => ({
        transcripts: [...prev.transcripts.slice(-14), event],
      }));
      break;
    case 'hold.state':
      useCallStore.setState({
        holdState: event,
        holdDismissed: event.status === 'none',
      });
      break;
    case 'audit.entry':
      useCallStore.setState((prev) => ({
        auditEntries: [...prev.auditEntries.slice(-20), event],
      }));
      break;
    case 'system.mode':
      useCallStore.setState({ systemMode: event });
      break;
    default:
      break;
  }
}

function connectSessionSocket(
  sessionId: string,
  onOpenSend: (client: TrustVoiceWsClient) => void,
): TrustVoiceWsClient {
  teardownSocket();
  manualDisconnect = false;
  let openedSent = false;

  const client = new TrustVoiceWsClient(
    sessionId,
    handleServerEvent,
    (isOpen) => {
      if (activeClient !== client) return;
      if (isOpen) {
        clearWatchdog();
        useCallStore.setState({ connected: true, wsError: null });
        if (!openedSent) {
          openedSent = true;
          onOpenSend(client);
        }
      } else {
        clearWatchdog();
        const isStillActive = useCallStore.getState().status !== 'idle';
        useCallStore.setState({
          connected: false,
          wsError:
            !manualDisconnect && isStillActive
              ? openedSent
                ? 'connection_closed'
                : 'connection_failed'
              : null,
        });
      }
    },
  );
  activeClient = client;
  connectWatchdog = window.setTimeout(() => {
    if (activeClient === client && !openedSent && !manualDisconnect) {
      useCallStore.setState({ wsError: 'connection_failed' });
    }
  }, 4000);
  client.connect();
  return client;
}

export function useCallSession() {
  const { i18n } = useTranslation();
  const state = useCallStore();

  useEffect(() => {
    if (state.status !== 'active' || state.startedAt === null) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      const started = useCallStore.getState().startedAt;
      if (started !== null) {
        useCallStore.setState({ elapsedSec: Math.max(0, Math.floor((Date.now() - started) / 1000)) });
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [state.status, state.startedAt]);

  const lang: LangCode =
    i18n.language === 'hi' || i18n.language === 'mr' ? i18n.language : 'en';

  const startLiveCall = async () => {
    teardownMedia();
    teardownSocket();

    const sessionId = makeSessionId();
    useCallStore.setState({
      ...INITIAL_STATE,
      sessionId,
      status: 'connecting',
      mode: 'live',
      startedAt: Date.now(),
    });

    if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === 'undefined') {
      useCallStore.setState({
        status: 'idle',
        micError: 'mic_unavailable',
      });
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: false,
          noiseSuppression: false,
        },
      });
      activeStream = stream;

      const audioCtx = new AudioContext();
      activeAudioCtx = audioCtx;
      await audioCtx.audioWorklet.addModule('/pcm-processor.js');

      const source = audioCtx.createMediaStreamSource(stream);
      const worklet = new AudioWorkletNode(audioCtx, 'pcm-processor');
      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;

      source.connect(worklet);
      worklet.connect(silentGain);
      silentGain.connect(audioCtx.destination);
      activeWorklet = worklet;

      const client = connectSessionSocket(sessionId, (c) => {
        c.startSession({
          mode: 'live',
          lang,
          local_time: new Date().toISOString(),
        });
        c.sendAudioConfig();
      });

      worklet.port.onmessage = (evt: MessageEvent<ArrayBuffer>) => {
        if (evt.data instanceof ArrayBuffer) {
          client.sendAudioFrame(evt.data);
        }
      };

      useCallStore.setState({
        status: 'active',
        micActive: true,
        micError: null,
      });
      return true;
    } catch {
      teardownMedia();
      teardownSocket();
      useCallStore.setState({
        status: 'idle',
        micActive: false,
        micError: 'mic_denied',
      });
      return false;
    }
  };

  const startScenario = (scenarioId: ScenarioId) => {
    teardownMedia();
    teardownSocket();

    const sessionId = makeSessionId();
    useCallStore.setState({
      ...INITIAL_STATE,
      sessionId,
      status: 'active',
      mode: 'scenario',
      startedAt: Date.now(),
    });

    connectSessionSocket(sessionId, (c) => {
      c.startSession({
        mode: 'scenario',
        lang,
        scenario_id: scenarioId,
        local_time: new Date().toISOString(),
      });
    });
  };

  const submitQuickCheck = (answers: QuickCheckAnswers) => {
    teardownMedia();
    teardownSocket();

    const sessionId = makeSessionId();
    useCallStore.setState({
      ...INITIAL_STATE,
      sessionId,
      status: 'active',
      mode: 'quick',
      startedAt: Date.now(),
    });

    connectSessionSocket(sessionId, (c) => {
      c.startSession({
        mode: 'quick',
        lang,
        local_time: new Date().toISOString(),
      });
      c.submitQuickCheck(answers);
    });
  };

  const submitCodeword = (answerText: string) => {
    if (!activeClient || !answerText.trim()) return;
    activeClient.sendCodewordAttempt({ answer_text: answerText.trim(), refused: false });
  };

  const refuseCodeword = () => {
    if (!activeClient) return;
    activeClient.sendCodewordAttempt({ refused: true });
  };

  const endCheck = (action: 'end_call' | 'call_known_number_done' = 'end_call') => {
    if (activeClient) {
      activeClient.sendUserAction(action);
    }
    teardownMedia();
    teardownSocket();
    useCallStore.setState({
      ...INITIAL_STATE,
    });
  };

  const dismissHold = () => {
    useCallStore.setState({ holdDismissed: true });
  };

  const clearMicError = () => {
    useCallStore.setState({ micError: null });
  };

  const clearWsError = () => {
    useCallStore.setState({ wsError: null });
  };

  return {
    ...state,
    startLiveCall,
    startScenario,
    submitQuickCheck,
    submitCodeword,
    refuseCodeword,
    endCheck,
    dismissHold,
    clearMicError,
    clearWsError,
  };
}
