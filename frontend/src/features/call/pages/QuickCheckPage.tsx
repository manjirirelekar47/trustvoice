import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { RiskCard } from '../components/RiskCard';
import { SafetyHoldOverlay } from '../components/SafetyHoldOverlay';
import { useCallSession } from '../hooks/useCallSession';

const WHO_OPTIONS = ['family', 'bank', 'police-CBI-customs', 'courier-other'] as const;
const ASK_OPTIONS = ['OTP-PIN', 'money', 'cash_handover', 'personal_details', 'nothing'] as const;
const BEHAVIOUR_OPTIONS = ['urgent', 'secrecy', 'arrest_threat', 'stay_on_line', 'none'] as const;
const ORIGIN_OPTIONS = ['unknown', 'known_but_new', 'hidden-intl', 'saved_contact'] as const;

export function QuickCheckPage() {
  const { t } = useTranslation('call');
  const navigate = useNavigate();
  const session = useCallSession();

  const [step, setStep] = useState<number>(0);
  const [who, setWho] = useState<string>('');
  const [ask, setAsk] = useState<string>('');
  const [behaviour, setBehaviour] = useState<string>('');
  const [origin, setOrigin] = useState<string>('');
  const [submitted, setSubmitted] = useState<boolean>(false);

  const showHoldOverlay =
    session.holdState !== null &&
    session.holdState.status !== 'none' &&
    !session.holdDismissed;

  const handleOriginSelect = (selectedOrigin: string) => {
    setOrigin(selectedOrigin);
    setSubmitted(true);
    session.submitQuickCheck({
      who,
      ask,
      behaviour,
      origin: selectedOrigin,
    });
  };

  const handleReset = () => {
    session.endCheck('end_call');
    setStep(0);
    setWho('');
    setAsk('');
    setBehaviour('');
    setOrigin('');
    setSubmitted(false);
  };

  const stepsConfig = [
    {
      question: t('quick.q1'),
      helper: t('quick.q1Sub'),
      options: WHO_OPTIONS.map((key) => ({ key, label: t(`quick.who.${key}`) })),
      selected: who,
      onPick: (val: string) => {
        setWho(val);
        setStep(1);
      },
    },
    {
      question: t('quick.q2'),
      helper: t('quick.q2Sub'),
      options: ASK_OPTIONS.map((key) => ({ key, label: t(`quick.ask.${key}`) })),
      selected: ask,
      onPick: (val: string) => {
        setAsk(val);
        setStep(2);
      },
    },
    {
      question: t('quick.q3'),
      helper: t('quick.q3Sub'),
      options: BEHAVIOUR_OPTIONS.map((key) => ({ key, label: t(`quick.behaviour.${key}`) })),
      selected: behaviour,
      onPick: (val: string) => {
        setBehaviour(val);
        setStep(3);
      },
    },
    {
      question: t('quick.q4'),
      helper: t('quick.q4Sub'),
      options: ORIGIN_OPTIONS.map((key) => ({ key, label: t(`quick.origin.${key}`) })),
      selected: origin,
      onPick: handleOriginSelect,
    },
  ];

  const currentStep = stepsConfig[step];

  return (
    <>
      {showHoldOverlay && <SafetyHoldOverlay />}

      <div className="w-full max-w-2xl space-y-5">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              if (!submitted && step > 0) {
                setStep((s) => s - 1);
              } else {
                navigate('/');
              }
            }}
            className="min-h-[44px] rounded-xl border border-tv-border bg-tv-card px-4 py-2 text-sm font-bold text-tv-navy hover:bg-tv-soft"
          >
            &lsaquo; {t('actions.back')}
          </button>
          <span className="text-sm font-bold text-slate-600">
            {submitted
              ? t('quick.resultHeader')
              : t('quick.stepOf', { step: step + 1, total: 4 })}
          </span>
        </div>

        {!submitted ? (
          <section className="tv-card rounded-2xl border border-tv-border bg-tv-card p-5 shadow-card space-y-5 sm:p-6">
            {/* Step progress bars */}
            <div className="grid grid-cols-4 gap-2">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className={`h-2 rounded-full ${
                    idx <= step ? 'bg-tv-teal' : 'bg-slate-200'
                  }`}
                />
              ))}
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-bold uppercase tracking-wide text-tv-teal">
                {t('actions.quickCheck')}
              </p>
              <h1 className="text-2xl font-extrabold text-tv-navy">
                {currentStep.question}
              </h1>
              <p className="text-sm font-medium text-slate-600">
                {currentStep.helper}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3">
              {currentStep.options.map((opt) => {
                const isSelected = currentStep.selected === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => currentStep.onPick(opt.key)}
                    className={`flex min-h-[56px] w-full items-center justify-between rounded-2xl border-2 px-5 py-3.5 text-left text-base font-bold transition ${
                      isSelected
                        ? 'border-tv-teal bg-tv-teal/10 text-tv-navy'
                        : 'border-tv-border bg-white text-tv-navy hover:border-tv-teal hover:bg-tv-soft/50'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span aria-hidden="true" className="text-xl text-tv-teal">&rsaquo;</span>
                  </button>
                );
              })}
            </div>
          </section>
        ) : (
          <div className="space-y-4">
            {session.wsError ? (
              <div
                role="alert"
                className="rounded-2xl border-2 border-[#F59E0B] bg-amber-50 p-4 text-sm font-bold text-amber-950"
              >
                {t('errors.wsConnection')}
              </div>
            ) : session.quickPending || session.risk === null ? (
              <section className="tv-card flex items-center gap-3.5 rounded-2xl border border-tv-border bg-tv-card p-6 shadow-card">
                <span
                  aria-hidden="true"
                  className="h-6 w-6 shrink-0 rounded-full border-2 border-tv-teal border-t-transparent animate-spin"
                />
                <div>
                  <p className="text-base font-extrabold text-tv-navy">{t('quick.checkingAnswers')}</p>
                  <p className="text-sm text-slate-600">{t('quick.checkingSub')}</p>
                </div>
              </section>
            ) : (
              <RiskCard risk={session.risk} mode="quick" />
            )}

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleReset}
                className="min-h-[52px] rounded-xl bg-tv-teal px-5 py-3 text-base font-bold text-white transition hover:bg-tv-teal-dark"
              >
                {t('quick.checkAnother')}
              </button>
              <button
                type="button"
                onClick={() => {
                  session.endCheck('end_call');
                  navigate('/');
                }}
                className="min-h-[52px] rounded-xl border border-tv-border bg-white px-5 py-3 text-base font-bold text-tv-navy hover:bg-tv-soft"
              >
                {t('actions.backHome')}
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
