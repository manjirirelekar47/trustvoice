import {
  TrustVoiceWsClient,
  type LangCode,
  type QuickCheckAnswers,
  type ServerWsEvent,
  type SessionMode,
} from '../../shared';
import { PCM16_WORKLET_CODE } from './pcm16Worklet';
import { useCallStore } from './callStore';

class LiveSessionManager {
  private wsClient: TrustVoiceWsClient | null = null;
  private mediaStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private timerId: number | null = null;
  private wsOpen = false;
  private userEnding = false;
  private workletBlobUrl: string | null = null;
  private pendingCodewordResultHint = false;

  private startElapsedTimer(): void {
    this.stopElapsedTimer();
    this.timerId = window.setInterval(() => {
      const st = useCallStore.getState();
      if (st.micActive || st.scenarioRunning) {
        st.setSessionMeta({ elapsedSec: st.elapsedSec + 1 });
      }
    }, 1000);
  }

  private stopElapsedTimer(): void {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  private cleanupAudioPipeline(): void {
    if (this.workletNode) {
      try {
        this.workletNode.port.postMessage('stop');
        this.workletNode.disconnect();
      } catch {
        // ignore
      }
      this.workletNode = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((tr) => tr.stop());
      this.mediaStream = null;
    }
    if (this.workletBlobUrl) {
      URL.revokeObjectURL(this.workletBlobUrl);
      this.workletBlobUrl = null;
    }
    useCallStore.getState().setSessionMeta({
      micActive: false,
      audioLevel: 0,
    });
  }

  private handleServerEvent(ev: ServerWsEvent): void {
    const store = useCallStore.getState();
    if (ev.type === 'risk.update') {
      const prev = store.assessment;
      store.setAssessment({
        source: prev.source === 'none' ? 'live_mic' : prev.source,
        level: ev.level,
        score: ev.score,
        confidence: ev.confidence,
        reasons: ev.reasons.map((r) => r.code),
        stageIndex: ev.stage.index,
        stageScript: ev.stage.script,
        transcript: prev.transcript,
        holdRecommended: ev.hold_recommended,
        lanes: ev.lanes,
      });
      if (ev.reasons.some((r) => r.code === 'codeword_mismatch')) {
        store.setCodewordResult('mismatch');
        this.pendingCodewordResultHint = false;
      } else if (ev.reasons.some((r) => r.code === 'codeword_refused')) {
        store.setCodewordResult('refused');
        this.pendingCodewordResultHint = false;
      }
    } else if (ev.type === 'transcript.partial') {
      store.appendTranscript({
        t_ms: ev.t_ms,
        text: ev.text,
        lang: ev.lang,
      });
    } else if (ev.type === 'hold.state') {
      store.setHoldState({
        status: ev.status,
        contactCurrent: ev.contact_current ?? null,
        deadlineTs: ev.deadline_ts ?? null,
        escalationIdx: ev.escalation_idx,
      });
      if (ev.status === 'released' && this.pendingCodewordResultHint) {
        store.setCodewordResult('match');
        this.pendingCodewordResultHint = false;
      } else if (ev.status === 'awaiting_circle' && this.pendingCodewordResultHint && store.codewordResult === null) {
        // Matched on critical risk (escalated to Trusted Circle even on match)
        store.setCodewordResult('match');
        this.pendingCodewordResultHint = false;
      }
    } else if (ev.type === 'system.mode') {
      store.addSystemMode({
        fallback: ev.fallback,
        reason: ev.reason,
      });
    }
  }

  private openWsSession(
    sessionId: string,
    mode: SessionMode,
    lang: LangCode,
    options?: {
      scenarioId?: string;
      sendAudioConfig?: boolean;
      quickAnswers?: QuickCheckAnswers;
    },
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false;
      this.userEnding = false;
      this.wsOpen = false;

      const client = new TrustVoiceWsClient(
        sessionId,
        (ev) => this.handleServerEvent(ev),
        (connected) => {
          this.wsOpen = connected;
          const st = useCallStore.getState();
          st.setSessionMeta({ wsConnected: connected });
          if (connected) {
            client.startSession({
              mode,
              lang,
              scenario_id: options?.scenarioId,
              local_time: new Date().toISOString(),
            });
            if (options?.sendAudioConfig) {
              client.sendAudioConfig();
            }
            if (options?.quickAnswers) {
              client.submitQuickCheck(options.quickAnswers);
            }
            if (!settled) {
              settled = true;
              resolve();
            }
          } else {
            if (!this.userEnding) {
              st.setSessionMeta({
                errorMsg: 'WebSocket connection lost or unreachable.',
                scenarioRunning: false,
              });
              this.cleanupAudioPipeline();
              this.stopElapsedTimer();
            }
            if (!settled) {
              settled = true;
              reject(new Error('WebSocket failed to connect'));
            }
          }
        },
      );

      this.wsClient = client;
      useCallStore.getState().setSessionMeta({
        sessionId,
        sessionMode: mode,
      });

      try {
        client.connect();
      } catch (err) {
        if (!settled) {
          settled = true;
          reject(err instanceof Error ? err : new Error('WebSocket error'));
        }
      }
    });
  }

  async startLiveMic(lang: LangCode): Promise<void> {
    this.endSession('end_call');
    const store = useCallStore.getState();
    store.resetSessionState('live_mic');

    if (!navigator.mediaDevices?.getUserMedia) {
      store.setSessionMeta({
        micPermission: 'unavailable',
        errorMsg: 'Microphone capture is not supported in this browser.',
      });
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      store.setSessionMeta({ micPermission: 'granted' });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      const denied = name === 'NotAllowedError' || name === 'PermissionDeniedError';
      store.setSessionMeta({
        micPermission: denied ? 'denied' : 'unavailable',
        errorMsg: denied
          ? 'Microphone permission was denied. Allow mic access and try again.'
          : 'No usable microphone was found.',
      });
      return;
    }

    this.mediaStream = stream;
    const sessionId = `live-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    try {
      await this.openWsSession(sessionId, 'live', lang, { sendAudioConfig: true });
    } catch {
      this.cleanupAudioPipeline();
      store.setSessionMeta({
        errorMsg: 'Could not connect to TrustVoice live risk WebSocket.',
      });
      return;
    }

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioCtx = new AudioCtx({ sampleRate: 16000 });
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }
      this.audioCtx = audioCtx;

      const blob = new Blob([PCM16_WORKLET_CODE], { type: 'application/javascript' });
      const blobUrl = URL.createObjectURL(blob);
      this.workletBlobUrl = blobUrl;

      await audioCtx.audioWorklet.addModule(blobUrl);
      const source = audioCtx.createMediaStreamSource(stream);
      const workletNode = new AudioWorkletNode(audioCtx, 'pcm16-resample-processor');
      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;

      workletNode.port.onmessage = (event: MessageEvent<{ buffer: ArrayBuffer; rms: number }>) => {
        const { buffer, rms } = event.data;
        if (!this.wsOpen || !this.wsClient) return;
        if (buffer.byteLength !== 3200) return;
        this.wsClient.sendAudioFrame(buffer);
        const st = useCallStore.getState();
        st.setSessionMeta({
          audioLevel: Math.min(1, rms * 5),
          framesSent: st.framesSent + 1,
        });
      };

      source.connect(workletNode);
      workletNode.connect(silentGain);
      silentGain.connect(audioCtx.destination);
      this.workletNode = workletNode;

      store.setSessionMeta({ micActive: true, errorMsg: null });
      this.startElapsedTimer();
    } catch (err) {
      this.endSession('end_call');
      store.setSessionMeta({
        errorMsg: err instanceof Error ? `Audio capture failed: ${err.message}` : 'AudioWorklet capture failed.',
      });
    }
  }

  async startScenario(scenarioId: string, lang: LangCode): Promise<void> {
    this.endSession('end_call');
    const store = useCallStore.getState();
    store.resetSessionState('scenario_ws');
    store.setSessionMeta({ scenarioRunning: true });
    this.startElapsedTimer();

    const sessionId = `sc-${scenarioId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    try {
      await this.openWsSession(sessionId, 'scenario', lang, { scenarioId });
    } catch {
      this.stopElapsedTimer();
      store.setSessionMeta({
        scenarioRunning: false,
        errorMsg: 'Could not connect to TrustVoice backend for scenario execution.',
      });
    }
  }

  async submitQuickCheck(answers: QuickCheckAnswers, lang: LangCode): Promise<void> {
    this.endSession('end_call');
    const store = useCallStore.getState();
    store.resetSessionState('quick_check');

    const sessionId = `qc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await this.openWsSession(sessionId, 'quick', lang, { quickAnswers: answers });
  }

  pauseMic(): void {
    this.cleanupAudioPipeline();
    this.stopElapsedTimer();
    useCallStore.getState().setSessionMeta({ scenarioRunning: false });
  }

  submitCodeword(payload: { answer_text?: string; refused?: boolean }): boolean {
    if (!this.wsClient || !this.wsOpen) return false;
    this.pendingCodewordResultHint = true;
    this.wsClient.sendCodewordAttempt(payload);
    return true;
  }

  endSession(action: 'end_call' | 'call_known_number_done' = 'end_call'): void {
    this.userEnding = true;
    this.cleanupAudioPipeline();
    this.stopElapsedTimer();
    if (this.wsClient) {
      if (this.wsOpen) {
        this.wsClient.sendUserAction(action);
      }
      this.wsClient.disconnect();
      this.wsClient = null;
    }
    this.wsOpen = false;
    this.pendingCodewordResultHint = false;
    useCallStore.getState().setSessionMeta({
      wsConnected: false,
      sessionMode: 'idle',
      scenarioRunning: false,
    });
  }
}

export const liveSessionManager = new LiveSessionManager();
