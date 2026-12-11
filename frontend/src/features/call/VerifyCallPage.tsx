import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { useElderMode } from '../../shared';
import { useCallStore } from './callStore';

type CodeState = 'idle' | 'match' | 'match_critical' | 'mismatch' | 'refused' | 'not_configured';
type CircleState = 'idle' | 'waiting' | 'yes' | 'no';

export function VerifyCallPage() {
  const { t } = useTranslation('call');
  const { elderMode } = useElderMode();
  const navigate = useNavigate();

  const {
    contacts,
    assessment,
    codewordConfigured,
    refreshCodewordStatus,
    verifyCodeword,
  } = useCallStore();

  const [attempt, setAttempt] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [codeState, setCodeState] = useState<CodeState>('idle');
  const [circleState, setCircleState] = useState<CircleState>('idle');
  const [secondsLeft, setSecondsLeft] = useState(20);
  const [checking, setChecking] = useState(false);

  const primaryContact = contacts[0] ?? {
    id: 'default',
    name: 'Rohan',
    relation: 'Son',
    handle: '+91 98765 43210',
    verified: true,
  };

  useEffect(() => {
    void refreshCodewordStatus();
  }, [refreshCodewordStatus]);

  useEffect(() => {
    if (circleState !== 'waiting') return;
    if (secondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((s) => Math.max(0, s - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [circleState, secondsLeft]);

  const handleCheckCode = async () => {
    const trimmed = attempt.trim();
    if (!trimmed) {
      setCodeError(t('verify.emptyAttemptError'));
      return;
    }
    setCodeError(null);
    setChecking(true);
    try {
      const result = await verifyCodeword({ answerText: trimmed });
      setAttempt('');
      if (result === 'not_configured') {
        setCodeState('not_configured');
      } else if (result === 'match' && assessment.level === 'critical') {
        setCodeState('match_critical');
        setSecondsLeft(20);
        setCircleState('waiting');
      } else if (result === 'match') {
        setCodeState('match');
      } else {
        setCodeState('mismatch');
        setSecondsLeft(20);
        setCircleState('waiting');
      }
    } finally {
      setChecking(false);
    }
  };

  const handleRefused = async () => {
    setCodeError(null);
    setChecking(true);
    try {
      await verifyCodeword({ refused: true });
      setCodeState('refused');
      setSecondsLeft(20);
      setCircleState('waiting');
    } finally {
      setChecking(false);
    }
  };

  const startCircleCheck = () => {
    setSecondsLeft(20);
    setCircleState('waiting');
  };

  const bodyCls = elderMode ? 'text-base leading-relaxed' : 'text-sm';
  const metaCls = elderMode ? 'text-base' : 'text-xs';

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {/* Header */}
      <div className="tv-card flex items-center gap-3 rounded-2xl border border-[#E5E7EB] bg-white px-4 py-3.5 shadow-sm">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#E5E7EB] bg-[#FFF7EC] font-bold text-[#0C2D57] hover:bg-[#DFF7F4]"
          aria-label="Back"
        >
          ←
        </button>
        <h1 className={elderMode ? 'text-2xl font-extrabold text-[#0C2D57]' : 'text-xl font-extrabold text-[#0C2D57]'}>
          {t('verify.title')}
        </h1>
      </div>

      {/* Red Pause Banner */}
      <div className="tv-card flex items-start gap-3.5 rounded-3xl border border-[#E53935]/40 bg-[#FEE2E2] p-5">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#E53935] text-xl font-extrabold text-white">
          !
        </span>
        <div className="space-y-1">
          <h2 className={elderMode ? 'text-xl font-extrabold text-[#991B1B]' : 'text-lg font-extrabold text-[#991B1B]'}>
            {t('verify.pauseBannerTitle')}
          </h2>
          <p className={`${bodyCls} font-medium text-[#7F1D1D]`}>{t('verify.pauseBannerDesc')}</p>
          {assessment.level === 'critical' ? (
            <p className={`${metaCls} font-bold text-[#991B1B]`}>{t('verify.criticalNote')}</p>
          ) : null}
        </div>
      </div>

      {/* Step 1: Ask for Family Code Word */}
      <section className="tv-card space-y-3 rounded-3xl border border-[#E5E7EB] bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#00A99D] text-sm font-extrabold text-white">
            1
          </span>
          <div>
            <h3 className={elderMode ? 'text-xl font-bold text-[#0C2D57]' : 'text-base font-bold text-[#0C2D57]'}>
              {t('verify.step1Title')}
            </h3>
            <p className={`${metaCls} text-[#0C2D57]/75`}>{t('verify.step1Desc')}</p>
          </div>
        </div>

        {codewordConfigured ? (
          <div className={`rounded-xl border border-[#00A99D]/25 bg-[#DFF7F4]/60 px-3.5 py-2 font-medium text-[#0C2D57] ${metaCls}`}>
            {t('verify.codewordActive')}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F59E0B]/40 bg-[#FEF3C7] px-3.5 py-2.5">
            <span className={`font-semibold text-[#92400E] ${metaCls}`}>{t('verify.codewordNotSet')}</span>
            <Link
              to="/circle"
              className={`rounded-lg bg-[#0C2D57] px-3 py-1.5 font-bold text-white hover:bg-[#092040] ${metaCls}`}
            >
              {t('verify.setInCircleBtn')} →
            </Link>
          </div>
        )}

        <div className="flex flex-col gap-2.5 sm:flex-row">
          <input
            type="password"
            autoComplete="off"
            value={attempt}
            onChange={(e) => {
              setAttempt(e.target.value);
              if (codeError) setCodeError(null);
            }}
            placeholder={t('verify.codePlaceholder')}
            className={`flex-1 rounded-xl border border-[#E5E7EB] bg-[#FFFDF8] px-4 py-2.5 font-semibold text-[#0C2D57] focus:border-[#00A99D] focus:outline-none focus:ring-2 focus:ring-[#00A99D]/40 ${
              elderMode ? 'text-base min-h-[52px]' : 'text-sm'
            }`}
          />
          <button
            type="button"
            disabled={checking}
            onClick={() => void handleCheckCode()}
            className={`rounded-xl bg-[#00A99D] px-5 py-2.5 font-bold text-white hover:bg-[#008F84] disabled:opacity-50 ${
              elderMode ? 'text-base min-h-[52px]' : 'text-sm'
            }`}
          >
            {t('verify.checkCodeBtn')}
          </button>
        </div>

        {codeError ? (
          <div className={`rounded-xl border border-[#E53935]/40 bg-[#FEE2E2] px-3.5 py-2 font-semibold text-[#991B1B] ${metaCls}`}>
            {codeError}
          </div>
        ) : null}

        <button
          type="button"
          disabled={checking}
          onClick={() => void handleRefused()}
          className={`w-full rounded-xl border border-[#E53935]/50 bg-white px-4 py-2.5 font-bold text-[#E53935] hover:bg-red-50 disabled:opacity-50 ${
            elderMode ? 'text-base min-h-[52px]' : 'text-sm'
          }`}
        >
          {t('verify.refusedBtn')}
        </button>

        {codeState === 'not_configured' ? (
          <div className={`rounded-xl border border-[#F59E0B]/40 bg-[#FEF3C7] p-3.5 font-bold text-[#92400E] ${bodyCls}`}>
            {t('verify.codewordNotSet')}
          </div>
        ) : null}
        {codeState === 'match' ? (
          <div className={`rounded-xl border border-[#1E7A4B]/30 bg-[#E8F6EE] p-3.5 font-bold text-[#1E7A4B] ${bodyCls}`}>
            ✓ {t('verify.codeMatch')}
          </div>
        ) : null}
        {codeState === 'match_critical' ? (
          <div className={`rounded-xl border border-[#F59E0B]/40 bg-[#FEF3C7] p-3.5 font-bold text-[#92400E] ${bodyCls}`}>
            {t('verify.codeMatchCritical')}
          </div>
        ) : null}
        {codeState === 'mismatch' ? (
          <div className={`rounded-xl border border-[#E53935]/40 bg-[#FEE2E2] p-3.5 font-bold text-[#991B1B] ${bodyCls}`}>
            {t('verify.codeMismatch')}
          </div>
        ) : null}
        {codeState === 'refused' ? (
          <div className={`rounded-xl border border-[#E53935]/40 bg-[#FEE2E2] p-3.5 font-bold text-[#991B1B] ${bodyCls}`}>
            {t('verify.codeRefused')}
          </div>
        ) : null}
      </section>

      {/* Step 2: Check with Trusted Circle */}
      <section className="tv-card space-y-3 rounded-3xl border border-[#E5E7EB] bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#00A99D] text-sm font-extrabold text-white">
              2
            </span>
            <div>
              <h3 className={elderMode ? 'text-xl font-bold text-[#0C2D57]' : 'text-base font-bold text-[#0C2D57]'}>
                {t('verify.step2Title')}
              </h3>
              <p className={`${metaCls} text-[#0C2D57]/75`}>{t('verify.step2Desc')}</p>
            </div>
          </div>
          <span className={`rounded-full bg-[#DFF7F4] px-3 py-1 font-semibold text-[#0C2D57] ${metaCls}`}>
            {t('verify.simLabel')}
          </span>
        </div>

        {circleState === 'idle' ? (
          <button
            type="button"
            onClick={startCircleCheck}
            className={`w-full rounded-xl border border-[#00A99D] bg-[#DFF7F4]/60 px-4 py-3 font-bold text-[#0C2D57] hover:bg-[#DFF7F4] ${
              elderMode ? 'text-base min-h-[52px]' : 'text-sm'
            }`}
          >
            {t('verify.sendCircleBtn')} ({primaryContact.name})
          </button>
        ) : null}

        {circleState === 'waiting' ? (
          <div className="space-y-3 rounded-2xl border border-[#E5E7EB] bg-[#FFFDF8] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className={`font-bold text-[#0C2D57] ${bodyCls}`}>
                {t('verify.askingContact', { name: primaryContact.name })}
              </span>
              <span className={`font-mono font-bold text-[#00A99D] ${bodyCls}`}>
                00:{String(secondsLeft).padStart(2, '0')}
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#E5E7EB]">
              <div
                className="h-full rounded-full bg-[#00A99D] transition-all duration-700"
                style={{ width: `${Math.max(10, (secondsLeft / 20) * 100)}%` }}
              />
            </div>
            <p className={`${metaCls} text-[#0C2D57]/70`}>{t('verify.waitingReply')}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setCircleState('yes')}
                className={`rounded-xl bg-[#1E7A4B] px-4 py-2.5 font-bold text-white hover:bg-[#16603B] ${
                  elderMode ? 'text-base min-h-[48px]' : 'text-sm'
                }`}
              >
                {t('verify.simApproveBtn')}
              </button>
              <button
                type="button"
                onClick={() => setCircleState('no')}
                className={`rounded-xl bg-[#E53935] px-4 py-2.5 font-bold text-white hover:bg-[#C62828] ${
                  elderMode ? 'text-base min-h-[48px]' : 'text-sm'
                }`}
              >
                {t('verify.simDenyBtn')}
              </button>
            </div>
          </div>
        ) : null}

        {circleState === 'yes' ? (
          <div className={`rounded-2xl border border-[#1E7A4B]/40 bg-[#E8F6EE] p-4 font-extrabold text-[#1E7A4B] ${bodyCls}`}>
            ✓ {t('verify.verifiedSuccess', { name: primaryContact.name })}
          </div>
        ) : null}

        {circleState === 'no' ? (
          <div className="space-y-3 rounded-2xl border border-[#E53935]/50 bg-[#FEE2E2] p-4">
            <div className={`font-extrabold text-[#991B1B] ${bodyCls}`}>
              ✕ {t('verify.confirmedScam', { name: primaryContact.name })}
            </div>
            <div className="space-y-2 rounded-xl bg-white p-3.5">
              <div className={`font-bold text-[#0C2D57] ${bodyCls}`}>{t('verify.coolingTitle')}</div>
              <p className={`${metaCls} text-[#0C2D57]/80`}>{t('verify.coolingDesc')}</p>
              <a
                href="tel:1930"
                className={`inline-flex items-center justify-center rounded-xl bg-[#E53935] px-4 py-2.5 font-extrabold text-white hover:bg-[#C62828] ${
                  elderMode ? 'text-base min-h-[48px]' : 'text-sm'
                }`}
              >
                {t('verify.call1930Now')}
              </a>
            </div>
          </div>
        ) : null}
      </section>

      {/* While We Check Tips */}
      <div className="rounded-2xl border border-[#00A99D]/25 bg-[#DFF7F4] p-4 text-[#0C2D57]">
        <div className={`font-extrabold ${bodyCls}`}>{t('verify.whileCheckingTitle')}</div>
        <ul className={`mt-1.5 list-disc space-y-1 pl-5 font-medium ${bodyCls}`}>
          <li>{t('verify.rule1')}</li>
          <li>{t('verify.rule2')}</li>
          <li>{t('verify.rule3')}</li>
        </ul>
      </div>
    </div>
  );
}
