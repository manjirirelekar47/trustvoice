import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, useElderMode } from '../../shared';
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
  onAutoLaunchHandled: () => void;
  onDrillCompleted: () => void;
}

export function DrillsTab({
  data,
  autoLaunchDrillId,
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

  // Keep active drill localized when user switches EN/HI/MR mid-view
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
      <div className={`rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2.5 text-indigo-950 ${bodyCls}`}>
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
          <Button
            variant="secondary"
            onClick={() => {
              stopSpeech();
              setActiveDrill(null);
              setResult(null);
            }}
          >
            ← {t('drills.backToList')}
          </Button>
          <div className="flex items-center gap-2">
            <Badge className={`bg-slate-900 text-white ${elderMode ? 'text-base' : ''}`}>
              {t('drills.runningTimer')}: {(elapsedMs / 1000).toFixed(1)} s
            </Badge>
            <Badge className={`bg-indigo-100 text-indigo-900 ${elderMode ? 'text-base' : ''}`}>
              {t('overview.levelLabel', { level: activeDrill.active_difficulty })}
            </Badge>
          </div>
        </div>

        <Card className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <Badge
                className={`${
                  activeDrill.channel === 'call'
                    ? 'bg-purple-100 text-purple-900'
                    : 'bg-sky-100 text-sky-900'
                } ${elderMode ? 'text-base' : ''}`}
              >
                {activeDrill.channel === 'call' ? t('drills.channelCall') : t('drills.channelSms')}
              </Badge>
              <h2 className={`mt-2 ${h2Cls}`}>{activeDrill.title}</h2>
              <p className={metaCls}>{activeDrill.caller_label}</p>
            </div>
            {canReadAloud && activeDrill.channel === 'call' ? (
              <Button variant="secondary" onClick={() => handleReadAloud(activeDrill)}>
                {speaking ? t('drills.stopAudio') : t('drills.readAloud')}
              </Button>
            ) : null}
          </div>

          <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50 p-4">
            {activeDrill.turns.map((turn, idx) => (
              <div
                key={idx}
                className={`rounded-xl border p-3 ${
                  activeDrill.channel === 'sms'
                    ? 'border-sky-200 bg-white'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <div className={metaCls}>
                  {activeDrill.channel === 'sms' ? 'SMS' : `${turn.t_s}s`}
                </div>
                <p className={`mt-0.5 font-medium text-slate-950 ${bodyCls}`}>{turn.text}</p>
              </div>
            ))}
            {activeDrill.active_difficulty >= 2 ? (
              <div className={`rounded-xl border border-orange-300 bg-orange-50 p-3 font-medium text-orange-950 ${bodyCls}`}>
                {activeDrill.harder_note}
              </div>
            ) : null}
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
                            ? 'border-indigo-600 bg-indigo-600 text-white'
                            : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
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
                            ? 'border-indigo-600 bg-indigo-50 text-indigo-950 ring-2 ring-indigo-500'
                            : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-50'
                        } ${elderMode ? 'text-base min-h-[54px]' : 'text-sm'}`}
                      >
                        {act.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end">
                <Button
                  variant="primary"
                  disabled={!selectedActionId || submitting}
                  onClick={() => void handleSubmit()}
                >
                  {t('drills.submitAction')}
                </Button>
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
                  <div className={`font-bold ${result.paused ? 'text-emerald-700' : 'text-red-700'} ${elderMode ? 'text-xl' : 'text-lg'}`}>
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
                          className={`bg-red-100 text-red-900 border border-red-300 ${elderMode ? 'text-base' : ''}`}
                        >
                          {cueLabelMap[flag] ?? flag}
                        </Badge>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-1.5">
                <div className={`font-bold text-slate-900 ${bodyCls}`}>{t('drills.breakdownTitle')}</div>
                <div className={`grid gap-1 sm:grid-cols-2 ${bodyCls}`}>
                  <span>{t('drills.breakdownBase')}: +{result.breakdown.base}</span>
                  <span>{t('drills.breakdownSeparate')}: +{result.breakdown.separate_channel_bonus}</span>
                  <span>{t('drills.breakdownPayOtp')}: {result.breakdown.paid_or_shared_otp_penalty}</span>
                  <span>{t('drills.breakdownSlow')}: {result.breakdown.slow_verify_penalty}</span>
                  <span>{t('drills.breakdownMissed')}: {result.breakdown.missed_flags_penalty}</span>
                </div>
              </div>

              {renderRecommendationBanner(result.next_recommendation)}

              {nextDrillObj ? (
                <div className="flex justify-end">
                  <Button variant="primary" onClick={() => startDrill(nextDrillObj)}>
                    {t('drills.runNext')}: {nextDrillObj.title}
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <h2 className={h2Cls}>{t('drills.heading')}</h2>
        {renderRecommendationBanner(data.recommendation)}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {data.drills.map((drill) => {
          const isRecommended = data.recommendation.drill_id === drill.id;
          return (
            <Card
              key={drill.id}
              className={`flex flex-col justify-between space-y-4 ${
                isRecommended ? 'border-indigo-400 ring-1 ring-indigo-300' : ''
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge
                    className={`${
                      drill.channel === 'call'
                        ? 'bg-purple-100 text-purple-900'
                        : 'bg-sky-100 text-sky-900'
                    } ${elderMode ? 'text-base' : ''}`}
                  >
                    {drill.channel === 'call' ? t('drills.channelCall') : t('drills.channelSms')}
                  </Badge>
                  {isRecommended ? (
                    <Badge className={`bg-indigo-600 text-white ${elderMode ? 'text-base' : ''}`}>
                      {t('drills.recommendedBadge')}
                    </Badge>
                  ) : null}
                </div>

                <h3 className={h3Cls}>{drill.title}</h3>
                <p className={metaCls}>{drill.caller_label}</p>
                <p className={bodyCls}>{drill.summary}</p>
              </div>

              <Button variant={isRecommended ? 'primary' : 'secondary'} onClick={() => startDrill(drill)}>
                {t('drills.startDrill')}
              </Button>
            </Card>
          );
        })}
      </div>

      {data.recent_runs.length > 0 ? (
        <Card className="space-y-3">
          <h3 className={h3Cls}>{t('drills.recentHistory')}</h3>
          <div className="space-y-2">
            {data.recent_runs.map((run) => {
              const title = data.drills.find((d) => d.id === run.drill_id)?.title ?? run.drill_id;
              return (
                <div
                  key={run.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5"
                >
                  <div>
                    <div className={`font-semibold text-slate-900 ${bodyCls}`}>{title}</div>
                    <div className={metaCls}>
                      {t('drills.pausedLabel')}: {run.paused ? t('drills.yes') : t('drills.no')} ·{' '}
                      {(run.time_to_verify_ms / 1000).toFixed(1)} s ·{' '}
                      {t('drills.missedFlagsLabel')}:{' '}
                      {run.flags_missed.length > 0
                        ? run.flags_missed.map((f) => cueLabelMap[f] ?? f).join(', ')
                        : t('drills.noneMissed')}
                    </div>
                  </div>
                  <Badge className={`bg-indigo-100 text-indigo-900 ${elderMode ? 'text-base' : ''}`}>
                    {run.score}/100
                  </Badge>
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
