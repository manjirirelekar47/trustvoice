import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { apiClient, useElderMode, type LangCode } from '../../shared';
import { useCallStore } from './callStore';
import { liveSessionManager } from './liveSessionManager';

export function QuickCheckPage() {
  const { t, i18n } = useTranslation('call');
  const { elderMode } = useElderMode();
  const navigate = useNavigate();
  const { assessment, setAssessment } = useCallStore();

  const [who, setWho] = useState('family');
  const [ask, setAsk] = useState('nothing');
  const [behaviours, setBehaviours] = useState<string[]>(['none']);
  const [origin, setOrigin] = useState('unknown');
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const toggleBehaviour = (val: string) => {
    if (val === 'none') {
      setBehaviours(['none']);
      return;
    }
    setBehaviours((prev) => {
      const cleaned = prev.filter((x) => x !== 'none');
      const next = cleaned.includes(val) ? cleaned.filter((x) => x !== val) : [...cleaned, val];
      return next.length === 0 ? ['none'] : next;
    });
  };

  const handleCalculate = async () => {
    setLoading(true);
    setErrorMsg(null);
    const shortLang = i18n.language.split('-')[0];
    const lang: LangCode = shortLang === 'hi' || shortLang === 'mr' ? shortLang : 'en';
    const answers = {
      who,
      ask,
      behaviour: behaviours,
      origin,
    };

    try {
      await liveSessionManager.submitQuickCheck(answers, lang);
      setSubmitted(true);
    } catch {
      try {
        const res = await apiClient.post<{
          update: {
            level: 'low' | 'caution' | 'high' | 'critical';
            score: number;
            confidence: number;
            reasons: Array<{ code: string; text_key: string }>;
            stage: { script: string | null; index: number };
            hold_recommended: boolean;
            lanes: {
              audio: { score: number; reliability: number };
              conversation: { score: number; reliability: number };
              context: { score: number; reliability: number };
            };
          } | null;
        }>('/api/risk/quick-check', { lang, answers });
        if (res.update) {
          setAssessment({
            source: 'quick_check',
            level: res.update.level,
            score: res.update.score,
            confidence: res.update.confidence,
            reasons: res.update.reasons.map((r) => r.code),
            stageIndex: res.update.stage.index,
            stageScript: res.update.stage.script,
            transcript: '',
            holdRecommended: res.update.hold_recommended,
            lanes: res.update.lanes,
          });
        }
        setSubmitted(true);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Quick Check failed');
      }
    } finally {
      setLoading(false);
    }
  };

  const bodyCls = elderMode ? 'text-base' : 'text-sm';
  const h2Cls = elderMode ? 'text-xl font-bold text-[#0C2D57]' : 'text-base font-bold text-[#0C2D57]';

  const pillCls = (active: boolean) =>
    `rounded-xl border px-3.5 py-2.5 text-left font-semibold transition ${
      active
        ? 'border-[#00A99D] bg-[#DFF7F4] text-[#0C2D57] ring-2 ring-[#00A99D]'
        : 'border-[#E5E7EB] bg-white text-[#0C2D57] hover:border-[#00A99D]/60'
    } ${elderMode ? 'text-base min-h-[52px]' : 'text-sm'}`;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="tv-card flex items-center gap-3 rounded-2xl border border-[#E5E7EB] bg-white px-4 py-3.5 shadow-sm">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#E5E7EB] bg-[#FFF7EC] font-bold text-[#0C2D57] hover:bg-[#DFF7F4]"
          aria-label="Back to Home"
        >
          ←
        </button>
        <div>
          <h1 className={elderMode ? 'text-2xl font-extrabold text-[#0C2D57]' : 'text-xl font-extrabold text-[#0C2D57]'}>
            {t('quick.title')}
          </h1>
          <p className={`${bodyCls} text-[#0C2D57]/75`}>{t('quick.subtitle')}</p>
        </div>
      </div>

      <div className="tv-card space-y-5 rounded-3xl border border-[#E5E7EB] bg-white p-5 shadow-sm">
        <div className="space-y-2">
          <h2 className={h2Cls}>{t('quick.q1')}</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {(['family', 'bank', 'police-CBI-customs', 'courier-other'] as const).map((opt) => (
              <button key={opt} type="button" onClick={() => setWho(opt)} className={pillCls(who === opt)}>
                {t(`quick.who.${opt}`)}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <h2 className={h2Cls}>{t('quick.q2')}</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {(['OTP-PIN', 'money', 'cash_handover', 'personal_details', 'nothing'] as const).map((opt) => (
              <button key={opt} type="button" onClick={() => setAsk(opt)} className={pillCls(ask === opt)}>
                {t(`quick.ask.${opt}`)}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <h2 className={h2Cls}>{t('quick.q3')}</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {(['urgent', 'secrecy', 'arrest_threat', 'stay_on_line', 'none'] as const).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => toggleBehaviour(opt)}
                className={pillCls(behaviours.includes(opt))}
              >
                {t(`quick.behaviour.${opt}`)}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <h2 className={h2Cls}>{t('quick.q4')}</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {(['unknown', 'known_but_new', 'hidden-intl', 'saved_contact'] as const).map((opt) => (
              <button key={opt} type="button" onClick={() => setOrigin(opt)} className={pillCls(origin === opt)}>
                {t(`quick.origin.${opt}`)}
              </button>
            ))}
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-[#E53935]/40 bg-[#FEE2E2] px-4 py-2.5 text-sm font-semibold text-[#991B1B]">
            {errorMsg}
          </div>
        )}

        <button
          type="button"
          disabled={loading}
          onClick={() => void handleCalculate()}
          className={`w-full rounded-2xl bg-[#00A99D] px-5 py-3.5 font-extrabold text-white shadow-sm transition hover:bg-[#008F84] disabled:opacity-50 ${
            elderMode ? 'text-lg min-h-[56px]' : 'text-base'
          }`}
        >
          {t('quick.calculateBtn')}
        </button>
      </div>

      {submitted ? (
        <div className="tv-card space-y-4 rounded-3xl border border-[#00A99D]/40 bg-white p-5 shadow-md">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className={h2Cls}>{t('quick.resultTitle')}</h2>
            <span
              className={`rounded-full px-3.5 py-1 font-bold text-white ${
                assessment.level === 'critical'
                  ? 'bg-[#E53935]'
                  : assessment.level === 'high'
                    ? 'bg-orange-600'
                    : assessment.level === 'caution'
                      ? 'bg-[#D97706]'
                      : 'bg-[#1E7A4B]'
              } ${bodyCls}`}
            >
              {assessment.level === 'low' && assessment.confidence < 0.5
                ? t('live.riskLowLimited')
                : t(`live.risk${assessment.level.charAt(0).toUpperCase()}${assessment.level.slice(1)}`)}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {assessment.reasons.map((code) => (
              <span
                key={code}
                className={`rounded-xl border border-[#E5E7EB] bg-[#FFF7EC] px-3 py-1.5 font-semibold text-[#0C2D57] ${bodyCls}`}
              >
                {t(`reason.${code}`, { defaultValue: code })}
              </span>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => navigate('/verify')}
              className={`rounded-2xl bg-[#00A99D] px-5 py-3 font-extrabold text-white hover:bg-[#008F84] ${
                elderMode ? 'text-base min-h-[52px]' : 'text-sm'
              }`}
            >
              {t('quick.proceedVerify')} →
            </button>
            <button
              type="button"
              onClick={() => setSubmitted(false)}
              className={`rounded-2xl border border-[#E5E7EB] bg-white px-5 py-3 font-bold text-[#0C2D57] hover:bg-[#FFF7EC] ${
                elderMode ? 'text-base min-h-[52px]' : 'text-sm'
              }`}
            >
              {t('quick.resetBtn')}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
