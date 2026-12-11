import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { apiClient, useElderMode, type LangCode, type RiskLevel } from '../../shared';
import { useCallStore } from './callStore';
import { liveSessionManager } from './liveSessionManager';

interface BackendScenarioMeta {
  id: string;
  title: string;
  description: string;
  category: string;
  turn_count: number;
}

const SCENARIO_LABEL_KEYS: Record<string, string> = {
  digital_arrest: 'live.scenarioDigitalArrest',
  family_emergency: 'live.scenarioFamily',
  genuine_urgent: 'live.scenarioGenuine',
};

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

export function LiveCallPage() {
  const { t, i18n } = useTranslation('call');
  const { elderMode } = useElderMode();
  const navigate = useNavigate();

  const {
    assessment,
    transcriptLog,
    holdState,
    systemModes,
    wsConnected,
    micActive,
    audioLevel,
    framesSent,
    elapsedSec,
    errorMsg,
    scenarioRunning,
  } = useCallStore();

  const [scenarios, setScenarios] = useState<BackendScenarioMeta[]>([
    { id: 'digital_arrest', title: 'Digital Arrest Scam', description: '', category: 'scam', turn_count: 4 },
    { id: 'family_emergency', title: 'Family Emergency Scam', description: '', category: 'scam', turn_count: 4 },
    { id: 'bank_otp', title: 'Bank KYC / OTP Scam', description: '', category: 'scam', turn_count: 3 },
    { id: 'courier_cash', title: 'Courier / Cash Scam', description: '', category: 'scam', turn_count: 3 },
    { id: 'genuine_urgent', title: 'Genuine Urgent Call', description: '', category: 'genuine', turn_count: 4 },
  ]);

  useEffect(() => {
    void (async () => {
      try {
        const res = await apiClient.get<{ scenarios: BackendScenarioMeta[] }>('/api/risk/scenarios');
        if (Array.isArray(res.scenarios) && res.scenarios.length > 0) {
          setScenarios(res.scenarios);
        }
      } catch {
        // Keep fallback scenario IDs for backend WS execution
      }
    })();
  }, []);

  const currentLang = ((): LangCode => {
    const short = i18n.language.split('-')[0];
    return short === 'hi' || short === 'mr' ? short : 'en';
  })();

  const formatTimer = (sec: number) => {
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    return `00:${mm}:${ss}`;
  };

  const isLowLimited = assessment.level === 'low' && assessment.confidence < 0.5;
  const levelLabel = isLowLimited
    ? t('live.riskLowLimited')
    : t(`live.risk${assessment.level.charAt(0).toUpperCase()}${assessment.level.slice(1)}`);

  const summaryKey = `live.summary${assessment.level.charAt(0).toUpperCase()}${assessment.level.slice(1)}`;
  const style = RISK_STYLES[assessment.level];
  const bodyCls = elderMode ? 'text-base leading-relaxed' : 'text-sm';
  const metaCls = elderMode ? 'text-base font-medium' : 'text-xs font-medium';
  const isScreening = micActive || scenarioRunning;

  const modeBadgeLabel =
    assessment.source === 'scenario_ws'
      ? t('live.simulatedScenarioBadge', { defaultValue: 'Simulated Scenario (Backend Replay)' })
      : wsConnected && micActive
        ? t('live.wsBadge')
        : wsConnected
          ? t('live.wsConnectedIdle', { defaultValue: 'Connected to Live Risk Engine' })
          : t('live.readyStatus');

  const isHoldActive = holdState.status !== 'none' && holdState.status !== 'released';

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
              {isScreening ? `${t('live.ongoing')} · ${formatTimer(elapsedSec)}` : t('live.readyStatus')}
              {micActive ? ` · ${framesSent} frames` : ''}
            </div>
          </div>
        </div>

        <span
          data-testid="risk-level-badge"
          className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-bold ${style.badge} ${elderMode ? 'text-base' : 'text-xs'}`}
        >
          {levelLabel}
        </span>
      </div>

      {/* Mode Badge + Mic / Scenario Controls */}
      <div className="tv-card space-y-3 rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="mode-badge"
              className={`rounded-full px-3 py-1 font-semibold ${
                assessment.source === 'scenario_ws'
                  ? 'bg-amber-100 text-amber-900'
                  : 'bg-[#DFF7F4] text-[#0C2D57]'
              } ${elderMode ? 'text-base' : 'text-xs'}`}
            >
              {modeBadgeLabel}
            </span>
            {micActive && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 border border-emerald-200">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                {audioLevel < 0.01 ? 'Silence' : 'Mic active'}
              </span>
            )}
          </div>

          <button
            type="button"
            data-testid="mic-toggle-btn"
            onClick={() =>
              micActive
                ? liveSessionManager.pauseMic()
                : void liveSessionManager.startLiveMic(currentLang)
            }
            className={`rounded-xl px-4 py-2.5 font-bold text-white shadow-sm transition ${
              micActive ? 'bg-[#0C2D57] hover:bg-[#092040]' : 'bg-[#00A99D] hover:bg-[#008F84]'
            } ${elderMode ? 'text-base min-h-[48px]' : 'text-sm'}`}
          >
            {micActive ? t('live.stopMic') : t('live.startMic')}
          </button>
        </div>

        {micActive && (
          <div className="space-y-1">
            <div className="flex justify-between text-xs text-[#0C2D57]/70">
              <span>16 kHz mono PCM16 stream</span>
              <span>{Math.round(audioLevel * 100)}% input</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E5E7EB]">
              <div
                className="h-full rounded-full bg-[#00A99D] transition-all duration-100"
                style={{ width: `${Math.max(4, Math.round(audioLevel * 100))}%` }}
              />
            </div>
          </div>
        )}

        {errorMsg && (
          <div
            data-testid="live-error-banner"
            className="rounded-xl border border-[#E53935]/40 bg-[#FEE2E2] px-3.5 py-2.5 text-sm font-semibold text-[#991B1B]"
          >
            {errorMsg}
          </div>
        )}

        {systemModes.length > 0 && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900">
            {systemModes[systemModes.length - 1].reason}
          </div>
        )}

        <div className="space-y-2 border-t border-[#E5E7EB] pt-3">
          <div className={`${metaCls} text-[#0C2D57]/75`}>
            {t('live.tryScenarioLabel')} (Simulated via Backend)
          </div>
          <div className="flex flex-wrap gap-2">
            {scenarios.map((sc) => (
              <button
                key={sc.id}
                type="button"
                data-testid={`scenario-btn-${sc.id}`}
                onClick={() => void liveSessionManager.startScenario(sc.id, currentLang)}
                className={`rounded-xl border border-[#00A99D]/40 bg-[#FFFDF8] px-3.5 py-2 font-semibold text-[#0C2D57] transition hover:bg-[#DFF7F4] ${
                  elderMode ? 'text-base min-h-[48px]' : 'text-xs sm:text-sm'
                }`}
              >
                ▶ {SCENARIO_LABEL_KEYS[sc.id] ? t(SCENARIO_LABEL_KEYS[sc.id]) : sc.title}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Automatic Safety Hold Banner */}
      {(isHoldActive || assessment.holdRecommended) && (
        <div
          data-testid="safety-hold-banner"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E53935]/50 bg-[#FEE2E2] p-4 shadow-sm"
        >
          <div>
            <div className={`font-extrabold text-[#991B1B] ${elderMode ? 'text-lg' : 'text-sm'}`}>
              Safety Hold Active ({holdState.status.replace('_', ' ')})
            </div>
            <div className={`${metaCls} text-[#7F1D1D]`}>
              High/Critical risk detected. Verify caller with your family code word or Trusted Circle.
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate('/verify')}
            className="rounded-xl bg-[#E53935] px-4 py-2 text-sm font-bold text-white hover:bg-[#C62828]"
          >
            {t('live.verifyNow')} →
          </button>
        </div>
      )}

      {/* Main Risk Card */}
      <section className={`tv-card space-y-3 rounded-3xl border p-5 shadow-sm ${style.card}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={`text-xl font-extrabold ${style.title}`}>{levelLabel}</h2>
          <span data-testid="risk-score-text" className={`${metaCls} text-[#0C2D57]/80`}>
            {Math.round(assessment.score * 100)}% · conf {Math.round(assessment.confidence * 100)}%
          </span>
        </div>
        <p className={`${bodyCls} font-medium text-[#0C2D57]`}>
          {isLowLimited && assessment.source === 'none'
            ? t('live.summaryLow')
            : t(summaryKey)}
        </p>

        {/* Evidence Lanes */}
        <div className="grid grid-cols-3 gap-2 pt-1">
          {[
            { label: t('live.laneAudio'), lane: assessment.lanes.audio },
            { label: t('live.laneConversation'), lane: assessment.lanes.conversation },
            { label: t('live.laneContext'), lane: assessment.lanes.context },
          ].map((item) => (
            <div key={item.label} className="rounded-xl border border-black/10 bg-white/85 px-3 py-2">
              <div className="text-[11px] font-semibold text-[#0C2D57]/70">{item.label}</div>
              <div className="font-mono text-xs font-bold text-[#0C2D57]">
                {Math.round(item.lane.score * 100)}% (rel {item.lane.reliability.toFixed(2)})
              </div>
            </div>
          ))}
        </div>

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
                <span className={bodyCls}>{t(`reason.${code}`, { defaultValue: code })}</span>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {/* 4-Step Stage Tracker */}
      <div className="tv-card space-y-2 rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <span data-testid="stage-tracker-text" className={`font-bold text-[#0C2D57] ${bodyCls}`}>
            {t('live.stageFormat', { index: assessment.stageIndex, total: 4 })}
          </span>
          {assessment.stageScript && (
            <span className="rounded-full bg-[#DFF7F4] px-2.5 py-0.5 text-xs font-bold text-[#0C2D57]">
              {assessment.stageScript}
            </span>
          )}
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

      {/* Live Transcript (Temporary, in-memory only) */}
      <div className="tv-card space-y-2 rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className={`h-2.5 w-2.5 rounded-full ${isScreening ? 'bg-[#E53935] animate-pulse' : 'bg-[#94A3B8]'}`} />
            <span className={`font-bold text-[#0C2D57] ${bodyCls}`}>{t('live.transcriptTitle')}</span>
          </div>
          <span className={`rounded-full bg-[#FFF7EC] px-2.5 py-0.5 text-[#0C2D57]/75 border border-[#E5E7EB] ${elderMode ? 'text-base' : 'text-xs'}`}>
            {t('live.transcriptTemp')}
          </span>
        </div>
        <div
          data-testid="live-transcript-box"
          className={`space-y-1.5 rounded-xl bg-[#FFFDF8] p-3 font-medium text-[#0C2D57] border border-[#E5E7EB] ${bodyCls}`}
        >
          {transcriptLog.length > 0 ? (
            transcriptLog.slice(-5).map((item, idx) => (
              <p key={`${item.t_ms}-${idx}`}>
                <span className="mr-2 font-mono text-xs text-[#0C2D57]/55">
                  [{(item.t_ms / 1000).toFixed(1)}s]
                </span>
                “{item.text}”
              </p>
            ))
          ) : assessment.transcript ? (
            <p>“{assessment.transcript}”</p>
          ) : (
            <p className="text-[#0C2D57]/60">{t('live.transcriptPlaceholder')}</p>
          )}
        </div>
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
            liveSessionManager.endSession('end_call');
            useCallStore.getState().resetSessionState('none');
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
