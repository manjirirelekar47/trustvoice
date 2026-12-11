import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Card, useElderMode } from '../../shared';
import { ChatSmsIcon, MicWaveIcon, PhoneShieldIcon } from './AcademyIcons';
import { academyApi } from './api';
import type {
  AdaptiveRecommendation,
  CueCatalogItem,
  DrillItem,
  DrillSubmitResponse,
  DrillsListResponse,
} from './types';

interface DrillsTabProps {
  data: DrillsListResponse;
  autoLaunchDrillId: string | null;
  channelFilter: 'all' | 'call' | 'sms';
  onChannelFilterChange: (ch: 'all' | 'call' | 'sms') => void;
  onAutoLaunchHandled: () => void;
  onDrillCompleted: () => void;
}

export function DrillsTab({
  data,
  autoLaunchDrillId,
  channelFilter,
  onChannelFilterChange,
  onAutoLaunchHandled,
  onDrillCompleted,
}: DrillsTabProps) {
  const { t, i18n } = useTranslation('academy');
  const { elderMode } = useElderMode();

  const [activeDrill, setActiveDrill] = useState<DrillItem | null>(null);
  const [spottedFlags, setSpottedFlags] = useState<string[]>([]);
  const [selectedActionId, setSelectedActionId] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<DrillSubmitResponse | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const startTimeRef = useRef<number>(0);

  const langShort = i18n.language.split('-')[0].toLowerCase();
  const canReadAloud =
    typeof window !== 'undefined' && 'speechSynthesis' in window && langShort !== 'mr';

  const stopSpeech = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeaking(false);
  };

  const startDrill = (drill: DrillItem) => {
    stopSpeech();
    setActiveDrill(drill);
    setSpottedFlags([]);
    setSelectedActionId(null);
    setResult(null);
    setElapsedMs(0);
    startTimeRef.current = Date.now();
  };

  useEffect(() => {
    if (!autoLaunchDrillId) return;
    const found = data.drills.find((d) => d.id === autoLaunchDrillId);
    if (found) {
      startDrill(found);
    }
    onAutoLaunchHandled();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoLaunchDrillId]);

  useEffect(() => {
    if (!activeDrill || result) return;
    const timer = window.setInterval(() => {
      setElapsedMs(Date.now() - startTimeRef.current);
    }, 250);
    return () => window.clearInterval(timer);
  }, [activeDrill, result]);

  useEffect(() => () => stopSpeech(), []);

  useEffect(() => {
    if (!activeDrill) return;
    const updated = data.drills.find((d) => d.id === activeDrill.id);
    if (updated) {
      setActiveDrill(updated);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const toggleFlag = (cueId: string) => {
    setSpottedFlags((prev) =>
      prev.includes(cueId) ? prev.filter((c) => c !== cueId) : [...prev, cueId],
    );
  };

  const handleReadAloud = (drill: DrillItem) => {
    if (!canReadAloud) return;
    if (speaking) {
      stopSpeech();
      return;
    }
    const text = drill.turns.map((turn) => turn.text).join(' ');
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = langShort === 'hi' ? 'hi-IN' : 'en-IN';
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  const handleSubmit = async () => {
    if (!activeDrill || !selectedActionId) return;
    stopSpeech();
    setSubmitting(true);
    const verifyMs = Math.max(500, Date.now() - startTimeRef.current);
    try {
      const res = await academyApi.submitDrill(activeDrill.id, {
        action_id: selectedActionId,
        time_to_verify_ms: verifyMs,
        flags_spotted: spottedFlags,
        difficulty: activeDrill.active_difficulty,
        lang: i18n.language,
      });
      setResult(res);
      onDrillCompleted();
    } finally {
      setSubmitting(false);
    }
  };

  const h2Cls = elderMode ? 'text-2xl font-bold text-slate-950' : 'text-xl font-bold text-slate-900';
  const h3Cls = elderMode ? 'text-xl font-bold text-slate-950' : 'text-lg font-semibold text-slate-900';
  const bodyCls = elderMode ? 'text-base leading-relaxed text-slate-900' : 'text-sm leading-relaxed text-slate-700';
  const metaCls = elderMode ? 'text-base font-medium text-slate-700' : 'text-xs font-medium text-slate-500';
  const tealBtn = `inline-flex items-center justify-center rounded-xl bg-gradient-to-r from-teal-700 to-teal-500 px-4 py-2.5 font-semibold text-white shadow-sm transition hover:from-teal-800 hover:to-teal-600 disabled:opacity-50 ${
    elderMode ? 'text-base min-h-[48px]' : 'text-sm'
  }`;
  const secBtn = `inline-flex items-center justify-center rounded-xl border border-teal-200 bg-white px-4 py-2.5 font-semibold text-teal-900 transition hover:bg-teal-50 ${
    elderMode ? 'text-base min-h-[48px]' : 'text-sm'
  }`;

  const cueLabelMap: Record<string, string> = Object.fromEntries(
    data.cues_catalog.map((c: CueCatalogItem) => [c.id, c.label]),
  );

  const renderRecommendationBanner = (rec: AdaptiveRecommendation) => {
    let text = t('drills.adaptiveBannerStarter');
    if (rec.reason_key === 'missed_flags') {
      text = `${t('drills.adaptiveBannerMissed')}: ${rec.targeted_flags
        .map((c) => cueLabelMap[c] ?? c)
        .join(', ')}`;
    } else if (rec.reason_key === 'escalated_difficulty') {
      text = t('drills.adaptiveBannerEscalated', { level: rec.recommended_difficulty });
    }
    return (
      <div className={`rounded-xl border border-teal-200 bg-teal-50/80 px-4 py-2.5 font-medium text-teal-950 ${bodyCls}`}>
        {text}
      </div>
    );
  };

  if (activeDrill) {
    const nextDrillObj = result
      ? data.drills.find((d) => d.id === result.next_recommendation.drill_id) ?? null
      : null;

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            className={secBtn}
            onClick={() => {
              stopSpeech();
              setActiveDrill(null);
              setResult(null);
            }}
          >
            ← {t('drills.backToList')}
          </button>
          <div className="flex items-center gap-2">
            <Badge className={`bg-slate-900 text-white ${elderMode ? 'text-base' : ''}`}>
              {t('drills.runningTimer')}: {(elapsedMs / 1000).toFixed(1)} s
            </Badge>
            <Badge className={`border border-teal-300 bg-teal-50 text-teal-900 ${elderMode ? 'text-base' : ''}`}>
              {t('overview.levelLabel', { level: activeDrill.active_difficulty })}
            </Badge>
          </div>
        </div>

        {/* Live Call / SMS Simulator panel inspired by Live Call Protection card */}
        <Card className="space-y-5 border-teal-200/80">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-4">
              <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-teal-500 to-teal-700 text-white shadow-md">
                {activeDrill.channel === 'call' ? (
                  <MicWaveIcon className="h-7 w-7" />
                ) : (
                  <ChatSmsIcon className="h-7 w-7" />
                )}
              </div>
              <div>
                <Badge
                  className={`${
                    activeDrill.channel === 'call'
                      ? 'bg-teal-100 text-teal-900'
                      : 'bg-cyan-100 text-cyan-900'
                  } ${elderMode ? 'text-base' : ''}`}
                >
                  {activeDrill.channel === 'call' ? t('drills.channelCall') : t('drills.channelSms')}
                </Badge>
                <h2 className={`mt-1 ${h2Cls}`}>{activeDrill.title}</h2>
                <p className={metaCls}>{activeDrill.caller_label}</p>
              </div>
            </div>

            {canReadAloud && activeDrill.channel === 'call' ? (
              <button
                type="button"
                className={secBtn}
                onClick={() => handleReadAloud(activeDrill)}
              >
                {speaking ? t('drills.stopAudio') : t('drills.readAloud')}
              </button>
            ) : null}
          </div>

          <div className="grid gap-4 lg:grid-cols-12">
            <div className="space-y-2.5 rounded-2xl border border-teal-100 bg-gradient-to-b from-teal-50/50 to-slate-50/70 p-4 lg:col-span-8">
              {activeDrill.turns.map((turn, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm"
                >
                  <div className={metaCls}>
                    {activeDrill.channel === 'sms' ? 'SMS' : `${turn.t_s}s`}
                  </div>
                  <p className={`mt-1 font-medium text-slate-950 ${bodyCls}`}>{turn.text}</p>
                </div>
              ))}
              {activeDrill.active_difficulty >= 2 ? (
                <div
                  className={`rounded-xl border border-orange-300 bg-orange-50 p-3 font-medium text-orange-950 ${bodyCls}`}
                >
                  {activeDrill.harder_note}
                </div>
              ) : null}
            </div>

            {/* Right Cue Radar info box */}
            <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50/80 p-4 lg:col-span-4">
              <div className="space-y-2">
                <div className={`font-bold text-teal-900 ${elderMode ? 'text-lg' : 'text-sm'}`}>
                  {t('drills.liveAnalysis')}
                </div>
                <p className={bodyCls}>{t('drills.listeningHint')}</p>
              </div>
              <div className="mt-4 rounded-xl border border-teal-200 bg-white p-3">
                <div className={metaCls}>{t('drills.stepFlagsTitle')}</div>
                <div className={`mt-1 font-bold text-teal-700 ${elderMode ? 'text-xl' : 'text-lg'}`}>
                  {spottedFlags.length}
                </div>
              </div>
            </div>
          </div>

          {!result ? (
            <>
              <div className="space-y-2">
                <h3 className={h3Cls}>{t('drills.stepFlagsTitle')}</h3>
                <p className={metaCls}>{t('drills.stepFlagsHint')}</p>
                <div className="flex flex-wrap gap-2">
                  {data.cues_catalog.map((cue) => {
                    const checked = spottedFlags.includes(cue.id);
                    return (
                      <button
                        key={cue.id}
                        type="button"
                        onClick={() => toggleFlag(cue.id)}
                        aria-pressed={checked}
                        className={`rounded-xl border px-3.5 py-2 font-semibold transition ${
                          checked
                            ? 'border-teal-600 bg-teal-600 text-white shadow-sm'
                            : 'border-slate-300 bg-white text-slate-800 hover:border-teal-300 hover:bg-teal-50/50'
                        } ${elderMode ? 'text-base min-h-[48px]' : 'text-sm'}`}
                      >
                        {checked ? '✓ ' : ''}
                        {cue.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <h3 className={h3Cls}>{t('drills.stepActionTitle')}</h3>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {activeDrill.actions.map((act) => {
                    const selected = selectedActionId === act.id;
                    return (
                      <button
                        key={act.id}
                        type="button"
                        onClick={() => setSelectedActionId(act.id)}
                        className={`rounded-xl border p-3.5 text-left font-semibold transition ${
                          selected
                            ? 'border-teal-600 bg-teal-50 text-teal-950 ring-2 ring-teal-500'
                            : 'border-slate-300 bg-white text-slate-900 hover:border-teal-300 hover:bg-slate-50'
                        } ${elderMode ? 'text-base min-h-[54px]' : 'text-sm'}`}
                      >
                        {act.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  className={tealBtn}
                  disabled={!selectedActionId || submitting}
                  onClick={() => void handleSubmit()}
                >
                  {t('drills.submitAction')}
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-4 border-t border-slate-200 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className={h2Cls}>{t('drills.resultTitle')}</h3>
                <Badge
                  className={`${
                    result.score >= 80
                      ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                      : result.score >= 50
                        ? 'bg-amber-100 text-amber-900 border border-amber-300'
                        : 'bg-red-100 text-red-900 border border-red-300'
                  } ${elderMode ? 'text-lg px-4 py-1.5' : 'text-base px-4 py-1'}`}
                >
                  {t('drills.scoreLabel')}: {result.score}/100
                </Badge>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className={metaCls}>{t('drills.pausedLabel')}</div>
                  <div
                    className={`font-bold ${result.paused ? 'text-emerald-700' : 'text-red-700'} ${
                      elderMode ? 'text-xl' : 'text-lg'
                    }`}
                  >
                    {result.paused ? t('drills.yes') : t('drills.no')}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className={metaCls}>{t('drills.timeToVerifyLabel')}</div>
                  <div className={`font-bold text-slate-900 ${elderMode ? 'text-xl' : 'text-lg'}`}>
                    {(result.time_to_verify_ms / 1000).toFixed(1)} s
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className={metaCls}>{t('drills.missedFlagsLabel')}</div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {result.flags_missed.length === 0 ? (
                      <span className={`font-semibold text-emerald-700 ${bodyCls}`}>
                        {t('drills.noneMissed')}
                      </span>
                    ) : (
                      result.flags_missed.map((flag) => (
                        <Badge
                          key={flag}
                          className={`border border-red-300 bg-red-100 text-red-900 ${
                            elderMode ? 'text-base' : ''
                          }`}
                        >
                          {cueLabelMap[flag] ?? flag}
                        </Badge>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-3.5">
                <div className={`font-bold text-slate-900 ${bodyCls}`}>
                  {t('drills.breakdownTitle')}
                </div>
                <div className={`grid gap-1 sm:grid-cols-2 ${bodyCls}`}>
                  <span>
                    {t('drills.breakdownBase')}: +{result.breakdown.base}
                  </span>
                  <span>
                    {t('drills.breakdownSeparate')}: +{result.breakdown.separate_channel_bonus}
                  </span>
                  <span>
                    {t('drills.breakdownPayOtp')}: {result.breakdown.paid_or_shared_otp_penalty}
                  </span>
                  <span>
                    {t('drills.breakdownSlow')}: {result.breakdown.slow_verify_penalty}
                  </span>
                  <span>
                    {t('drills.breakdownMissed')}: {result.breakdown.missed_flags_penalty}
                  </span>
                </div>
              </div>

              {renderRecommendationBanner(result.next_recommendation)}

              {nextDrillObj ? (
                <div className="flex justify-end">
                  <button
                    type="button"
                    className={tealBtn}
                    onClick={() => startDrill(nextDrillObj)}
                  >
                    {t('drills.runNext')}: {nextDrillObj.title} →
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </Card>
      </div>
    );
  }

  const visibleDrills =
    channelFilter === 'all'
      ? data.drills
      : data.drills.filter((d) => d.channel === channelFilter);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className={h2Cls}>{t('drills.heading')}</h2>
        <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-1">
          {(['all', 'call', 'sms'] as const).map((ch) => (
            <button
              key={ch}
              type="button"
              onClick={() => onChannelFilterChange(ch)}
              className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                channelFilter === ch
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'text-slate-700 hover:bg-slate-100'
              } ${elderMode ? 'text-base min-h-[44px]' : 'text-xs'}`}
            >
              {ch === 'all'
                ? t('drills.backToList')
                : ch === 'call'
                  ? t('drills.channelCall')
                  : t('drills.channelSms')}
            </button>
          ))}
        </div>
      </div>

      {renderRecommendationBanner(data.recommendation)}

      <div className="grid gap-4 md:grid-cols-2">
        {visibleDrills.map((drill) => {
          const isRecommended = data.recommendation.drill_id === drill.id;
          return (
            <Card
              key={drill.id}
              className={`flex flex-col justify-between space-y-4 transition hover:border-teal-300 hover:shadow-md ${
                isRecommended ? 'border-teal-500 ring-1 ring-teal-300' : ''
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                      {drill.channel === 'call' ? (
                        <PhoneShieldIcon className="h-4 w-4" />
                      ) : (
                        <ChatSmsIcon className="h-4 w-4" />
                      )}
                    </span>
                    <Badge
                      className={`${
                        drill.channel === 'call'
                          ? 'bg-teal-100 text-teal-900'
                          : 'bg-cyan-100 text-cyan-900'
                      } ${elderMode ? 'text-base' : ''}`}
                    >
                      {drill.channel === 'call' ? t('drills.channelCall') : t('drills.channelSms')}
                    </Badge>
                  </div>
                  {isRecommended ? (
                    <Badge className={`bg-teal-600 text-white ${elderMode ? 'text-base' : ''}`}>
                      {t('drills.recommendedBadge')}
                    </Badge>
                  ) : null}
                </div>

                <h3 className={h3Cls}>{drill.title}</h3>
                <p className={metaCls}>{drill.caller_label}</p>
                <p className={bodyCls}>{drill.summary}</p>
              </div>

              <button
                type="button"
                className={isRecommended ? tealBtn : secBtn}
                onClick={() => startDrill(drill)}
              >
                {t('drills.startDrill')} →
              </button>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
