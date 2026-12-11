import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { TrustVoiceWsClient, useElderMode, type RiskLevel } from '../../shared';
import { evaluateDeterministicRisk, useCallStore } from './callStore';

interface ScenarioDef {
  id: string;
  labelKey: string;
  script: string;
  cues: string[];
  contextKeys: string[];
  audioScore: number;
  audioRel: number;
  lines: string[];
}

const SCENARIOS: ScenarioDef[] = [
  {
    id: 'digital_arrest',
    labelKey: 'live.scenarioDigitalArrest',
    script: 'digital_arrest',
    cues: ['authority', 'arrest_threat', 'secrecy', 'money'],
    contextKeys: ['unknown_number'],
    audioScore: 0.42,
    audioRel: 0.35,
    lines: [
      'This is Mumbai Crime Branch. An arrest warrant is issued against your Aadhaar.',
      "You are under digital arrest. Don't tell anyone at home. Stay on this call.",
      'Transfer ₹48,000 verification deposit now to close the case.',
    ],
  },
  {
    id: 'family_emergency',
    labelKey: 'live.scenarioFamily',
    script: 'family_emergency',
    cues: ['family_claim', 'urgency', 'secrecy', 'money'],
    contextKeys: ['known_person_new_number'],
    audioScore: 0.65,
    audioRel: 0.4,
    lines: [
      "Mom, it's me! My phone broke in an accident — calling from a friend's number.",
      'Please hurry, the hospital needs ₹35,000 right now. Keep this secret from Dad.',
    ],
  },
  {
    id: 'genuine_hospital',
    labelKey: 'live.scenarioGenuine',
    script: 'genuine_urgent',
    cues: ['urgency', 'family_claim'],
    contextKeys: ['unknown_number'],
    audioScore: 0.12,
    audioRel: 0.4,
    lines: [
      'Hello, calling from Deenanath Hospital regarding your relative in OPD room 4. Please come when able.',
    ],
  },
];

const RISK_STYLES: Record<
  RiskLevel,
  { card: string; badge: string; title: string }
> = {
  low: {
    card: 'border-[#1E7A4B]/30 bg-[#E8F6EE]',
    badge: 'bg-[#1E7A4B] text-white',
    title: 'text-[#1E7A4B]',
  },
  caution: {
    card: 'border-[#F59E0B]/40 bg-[#FEF3C7]',
    badge: 'bg-[#D97706] text-white',
    title: 'text-[#92400E]',
  },
  high: {
    card: 'border-orange-400 bg-orange-50',
    badge: 'bg-orange-600 text-white',
    title: 'text-orange-900',
  },
  critical: {
    card: 'border-[#E53935]/50 bg-[#FEE2E2]',
    badge: 'bg-[#E53935] text-white',
    title: 'text-[#991B1B]',
  },
};

const WORKLET_CODE = `
class Pcm16WorkletProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = [];
    this._ratio = sampleRate / 16000;
    this._phase = 0;
  }
  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const ch = input[0];
    while (this._phase < ch.length) {
      const idx = Math.floor(this._phase);
      const sample = Math.max(-1, Math.min(1, ch[idx]));
      this._buffer.push(sample < 0 ? sample * 0x8000 : sample * 0x7FFF);
      this._phase += this._ratio;
    }
    this._phase -= ch.length;
    while (this._buffer.length >= 1600) {
      const frame = new Int16Array(this._buffer.splice(0, 1600));
      this.port.postMessage(frame.buffer, [frame.buffer]);
    }
    return true;
  }
}
registerProcessor('pcm16-16khz-processor', Pcm16WorkletProcessor);
`;

export function LiveCallPage() {
  const { t, i18n } = useTranslation('call');
  const { elderMode } = useElderMode();
  const navigate = useNavigate();

  const { assessment, setAssessment, resetAssessment } = useCallStore();
  const [listening, setListening] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [wsConnected, setWsConnected] = useState(false);

  const wsRef = useRef<TrustVoiceWsClient | null>(null);
  const wsConnectedRef = useRef(false);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const workletUrlRef = useRef<string | null>(null);
  const scenarioTimersRef = useRef<number[]>([]);

  const clearTimers = () => {
    for (const id of scenarioTimersRef.current) {
      window.clearTimeout(id);
    }
    scenarioTimersRef.current = [];
  };

  const stopAudioPipeline = () => {
    if (audioCtxRef.current) {
      void audioCtxRef.current.close();
      audioCtxRef.current = null;
    }
    if (workletUrlRef.current) {
      URL.revokeObjectURL(workletUrlRef.current);
      workletUrlRef.current = null;
    }
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
  };

  useEffect(() => {
    if (!listening) return;
    const timer = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [listening]);

  useEffect(() => {
    return () => {
      clearTimers();
      wsRef.current?.disconnect();
      stopAudioPipeline();
    };
  }, []);

  const stopListening = () => {
    clearTimers();
    wsRef.current?.disconnect();
    wsRef.current = null;
    wsConnectedRef.current = false;
    stopAudioPipeline();
    setListening(false);
    setWsConnected(false);
  };

  const attachAudioWorklet = async (stream: MediaStream) => {
    if (typeof AudioContext === 'undefined' || !('audioWorklet' in AudioContext.prototype)) {
      return;
    }
    const ctx = new AudioContext();
    audioCtxRef.current = ctx;
    const blob = new Blob([WORKLET_CODE], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    workletUrlRef.current = url;
    await ctx.audioWorklet.addModule(url);
    const source = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, 'pcm16-16khz-processor');
    node.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
      if (wsConnectedRef.current && event.data instanceof ArrayBuffer) {
        wsRef.current?.sendAudioFrame(event.data);
      }
    };
    source.connect(node);
  };

  const startLiveCheck = async () => {
    clearTimers();
    setElapsedSec(0);
    setListening(true);

    const sessionId = `s-${Date.now()}`;
    const langShort = (i18n.language.split('-')[0] as 'en' | 'hi' | 'mr') || 'en';
    const client = new TrustVoiceWsClient(
      sessionId,
      (ev) => {
        if (ev.type === 'risk.update') {
          setAssessment({
            source: 'live_ws',
            level: ev.level,
            score: ev.score,
            confidence: ev.confidence,
            reasons: ev.reasons.map((r) => r.code),
            stageIndex: ev.stage.index,
            stageScript: ev.stage.script,
            transcript: useCallStore.getState().assessment.transcript,
            lanes: ev.lanes,
          });
        } else if (ev.type === 'transcript.partial') {
          setAssessment({
            ...useCallStore.getState().assessment,
            source: 'live_ws',
            transcript: ev.text,
          });
        }
      },
      (connected) => {
        wsConnectedRef.current = connected;
        setWsConnected(connected);
        if (connected) {
          client.startSession({
            mode: 'live',
            lang: langShort === 'hi' || langShort === 'mr' ? langShort : 'en',
            local_time: new Date().toISOString(),
          });
          client.sendAudioConfig();
          setAssessment(
            evaluateDeterministicRisk({
              cues: [],
              contextKeys: [],
              audioScore: 0.05,
              audioReliability: 0.35,
              convReliability: 0.35,
              source: 'live_ws',
              transcript: '',
            }),
          );
        }
      },
    );
    wsRef.current = client;
    try {
      client.connect();
    } catch {
      wsConnectedRef.current = false;
      setWsConnected(false);
    }

    try {
      if (navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false },
        });
        streamRef.current = stream;
        await attachAudioWorklet(stream);
      }
    } catch {
      // Mic denied or unavailable; demo scenarios remain available
    }

    if (!wsConnectedRef.current) {
      setAssessment(
        evaluateDeterministicRisk({
          cues: [],
          contextKeys: [],
          audioScore: 0.05,
          audioReliability: 0.35,
          convReliability: 0.35,
          source: 'live_demo',
          transcript: '',
        }),
      );
    }
  };

  const runScenario = (sc: ScenarioDef) => {
    stopListening();
    setElapsedSec(0);
    setListening(true);

    sc.lines.forEach((line, idx) => {
      const id = window.setTimeout(() => {
        const cuesSoFar = sc.cues.slice(0, Math.min(sc.cues.length, idx + 2));
        const next = evaluateDeterministicRisk({
          cues: cuesSoFar,
          contextKeys: sc.contextKeys,
          audioScore: sc.audioScore,
          audioReliability: sc.audioRel,
          convReliability: 0.88,
          source: 'live_demo',
          transcript: line,
          stageScript: sc.script,
        });
        setAssessment(next);
        if (idx === sc.lines.length - 1) {
          setListening(false);
        }
      }, idx * 900);
      scenarioTimersRef.current.push(id);
    });
  };

  const formatTimer = (sec: number) => {
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    return `00:${mm}:${ss}`;
  };

  const levelLabel =
    assessment.level === 'low' && assessment.confidence < 0.5
      ? t('live.riskLowLimited')
      : t(`live.risk${assessment.level.charAt(0).toUpperCase()}${assessment.level.slice(1)}`);

  const summaryKey =
    assessment.level === 'low' && assessment.reasons.length > 0
      ? 'live.summaryLowWithCues'
      : `live.summary${assessment.level.charAt(0).toUpperCase()}${assessment.level.slice(1)}`;

  const style = RISK_STYLES[assessment.level];
  const bodyCls = elderMode ? 'text-base leading-relaxed' : 'text-sm';
  const metaCls = elderMode ? 'text-base font-medium' : 'text-xs font-medium';

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {/* Top Status Strip */}
      <div className="tv-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5E7EB] bg-white px-4 py-3.5 shadow-sm">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#E5E7EB] bg-[#FFF7EC] font-bold text-[#0C2D57] hover:bg-[#DFF7F4]"
            aria-label="Back to Home"
          >
            ←
          </button>
          <div>
            <h1 className={elderMode ? 'text-xl font-bold text-[#0C2D57]' : 'text-base font-bold text-[#0C2D57]'}>
              {t('live.title')}
            </h1>
            <div className={`${metaCls} text-[#0C2D57]/70`}>
              {listening ? `${t('live.ongoing')} · ${formatTimer(elapsedSec)}` : t('live.readyStatus')}
            </div>
          </div>
        </div>

        <span className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-bold ${style.badge} ${elderMode ? 'text-base' : 'text-xs'}`}>
          {levelLabel}
        </span>
      </div>

      {/* Mode Badge + Mic / Scenario Controls */}
      <div className="tv-card space-y-3 rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={`rounded-full bg-[#DFF7F4] px-3 py-1 font-semibold text-[#0C2D57] ${elderMode ? 'text-base' : 'text-xs'}`}>
            {wsConnected ? t('live.wsBadge') : t('live.demoBadge')}
          </span>
          <button
            type="button"
            onClick={() => (listening ? stopListening() : void startLiveCheck())}
            className={`rounded-xl px-4 py-2.5 font-bold text-white shadow-sm transition ${
              listening ? 'bg-[#0C2D57] hover:bg-[#092040]' : 'bg-[#00A99D] hover:bg-[#008F84]'
            } ${elderMode ? 'text-base min-h-[48px]' : 'text-sm'}`}
          >
            {listening ? t('live.stopMic') : t('live.startMic')}
          </button>
        </div>

        <div className="space-y-2 border-t border-[#E5E7EB] pt-3">
          <div className={`${metaCls} text-[#0C2D57]/75`}>{t('live.tryScenarioLabel')}</div>
          <div className="flex flex-wrap gap-2">
            {SCENARIOS.map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => runScenario(sc)}
                className={`rounded-xl border border-[#00A99D]/40 bg-[#FFFDF8] px-3.5 py-2 font-semibold text-[#0C2D57] transition hover:bg-[#DFF7F4] ${
                  elderMode ? 'text-base min-h-[48px]' : 'text-xs sm:text-sm'
                }`}
              >
                ▶ {t(sc.labelKey)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Risk Card */}
      <section className={`tv-card space-y-3 rounded-3xl border p-5 shadow-sm ${style.card}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={`text-xl font-extrabold ${style.title}`}>{levelLabel}</h2>
          <span className={`${metaCls} text-[#0C2D57]/80`}>
            {Math.round(assessment.score * 100)}% · conf {Math.round(assessment.confidence * 100)}%
          </span>
        </div>
        <p className={`${bodyCls} font-medium text-[#0C2D57]`}>{t(summaryKey)}</p>

        {assessment.reasons.length > 0 ? (
          <div className="space-y-2">
            {assessment.reasons.map((code) => (
              <div
                key={code}
                className="flex items-center gap-3 rounded-xl border border-black/10 bg-white/95 px-3.5 py-2.5 font-semibold text-[#0C2D57]"
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#FFF7EC] text-[#D97706]">
                  !
                </span>
                <span className={bodyCls}>{t(`reason.${code}`)}</span>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {/* 4-Step Stage Tracker */}
      <div className="tv-card space-y-2 rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-sm">
        <div className={`font-bold text-[#0C2D57] ${bodyCls}`}>
          {t('live.stageFormat', { index: assessment.stageIndex, total: 4 })}
        </div>
        <div className="grid grid-cols-4 gap-2">
          {[1, 2, 3, 4].map((step) => (
            <div
              key={step}
              className={`h-2.5 rounded-full transition-all ${
                step <= assessment.stageIndex ? 'bg-[#00A99D]' : 'bg-[#E5E7EB]'
              }`}
            />
          ))}
        </div>
      </div>

      {/* Live Transcript (Temporary) */}
      <div className="tv-card space-y-2 rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-[#E53935]" />
            <span className={`font-bold text-[#0C2D57] ${bodyCls}`}>{t('live.transcriptTitle')}</span>
          </div>
          <span className={`rounded-full border border-[#E5E7EB] bg-[#FFF7EC] px-2.5 py-0.5 text-[#0C2D57]/75 ${elderMode ? 'text-base' : 'text-xs'}`}>
            {t('live.transcriptTemp')}
          </span>
        </div>
        <p className={`rounded-xl border border-[#E5E7EB] bg-[#FFFDF8] p-3 font-medium text-[#0C2D57] ${bodyCls}`}>
          {assessment.transcript ? `“${assessment.transcript}”` : t('live.transcriptPlaceholder')}
        </p>
      </div>

      {/* Advice + Action Buttons */}
      <div className="rounded-2xl border border-[#00A99D]/30 bg-[#DFF7F4] p-4 text-[#0C2D57]">
        <p className={`font-semibold ${bodyCls}`}>
          {assessment.level === 'high' || assessment.level === 'critical'
            ? t('live.adviceWarn')
            : t('live.adviceSafe')}
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => navigate('/verify')}
          className={`rounded-2xl bg-[#00A99D] px-5 py-3.5 font-extrabold text-white shadow-sm transition hover:bg-[#008F84] ${
            elderMode ? 'text-lg min-h-[56px]' : 'text-base'
          }`}
        >
          {t('live.verifyNow')} →
        </button>
        <button
          type="button"
          onClick={() => {
            stopListening();
            resetAssessment();
            navigate('/');
          }}
          className={`rounded-2xl border border-[#E53935]/50 bg-white px-5 py-3.5 font-bold text-[#E53935] transition hover:bg-red-50 ${
            elderMode ? 'text-lg min-h-[56px]' : 'text-base'
          }`}
        >
          {t('live.endCheck')}
        </button>
      </div>
    </div>
  );
}
