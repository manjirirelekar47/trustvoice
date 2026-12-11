import type { QuickCheckAnswers, ServerWsEvent, SessionMode, LangCode } from './types';

export type WsEventHandler = (event: ServerWsEvent) => void;
export type WsStatusHandler = (connected: boolean) => void;

export interface SessionStartPayload {
  mode: SessionMode;
  lang: LangCode;
  scenario_id?: string;
  caller_number?: string;
  local_time?: string;
}

/**
 * Frozen WebSocket client for `/ws/session/{session_id}`.
 */
export class TrustVoiceWsClient {
  private ws: WebSocket | null = null;
  private readonly sessionId: string;
  private readonly onEvent: WsEventHandler;
  private readonly onStatus?: WsStatusHandler;
  private readonly baseUrl?: string;

  constructor(
    sessionId: string,
    onEvent: WsEventHandler,
    onStatus?: WsStatusHandler,
    baseUrl?: string,
  ) {
    this.sessionId = sessionId;
    this.onEvent = onEvent;
    this.onStatus = onStatus;
    this.baseUrl = baseUrl;
  }

  connect(): void {
    const configuredBase = (this.baseUrl ?? import.meta.env.VITE_WS_URL ?? '').trim().replace(/\/+$/, '');
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const base = configuredBase || `${protocol}//${window.location.host}`;
    const url = `${base}/ws/session/${encodeURIComponent(this.sessionId)}`;
    this.ws = new WebSocket(url);
    this.ws.binaryType = 'arraybuffer';

    this.ws.onopen = () => this.onStatus?.(true);
    this.ws.onclose = () => this.onStatus?.(false);
    this.ws.onmessage = (msg: MessageEvent) => {
      if (typeof msg.data !== 'string') return;
      try {
        const parsed = JSON.parse(msg.data) as ServerWsEvent;
        this.onEvent(parsed);
      } catch {
        // Ignore malformed non-contract text frames
      }
    };
  }

  disconnect(): void {
    this.ws?.close();
    this.ws = null;
  }

  sendJson(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  sendAudioFrame(pcm16Buffer: ArrayBuffer): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(pcm16Buffer);
    }
  }

  startSession(payload: SessionStartPayload): void {
    this.sendJson({ type: 'session.start', ...payload });
  }

  sendAudioConfig(): void {
    this.sendJson({
      type: 'audio.config',
      format: 'pcm_s16le',
      sample_rate: 16000,
      channels: 1,
      frame_bytes: 3200,
    });
  }

  submitQuickCheck(answers: QuickCheckAnswers): void {
    this.sendJson({ type: 'quick.submit', answers });
  }

  sendCodewordAttempt(payload: { answer_text?: string; refused?: boolean }): void {
    this.sendJson({ type: 'hold.codeword_attempt', ...payload });
  }

  sendUserAction(action: 'call_known_number_done' | 'end_call'): void {
    this.sendJson({ type: 'hold.user_action', action });
  }
}
