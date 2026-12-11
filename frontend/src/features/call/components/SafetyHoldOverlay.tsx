import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { apiClient } from '../../../shared';
import { useCallSession } from '../hooks/useCallSession';

function useCountdown(deadlineTs?: number | null): string | null {
  const [remaining, setRemaining] = useState<number | null>(() =>
    deadlineTs ? Math.max(0, deadlineTs - Math.floor(Date.now() / 1000)) : null,
  );

  useEffect(() => {
    if (!deadlineTs) {
      setRemaining(null);
      return undefined;
    }
    const update = () => {
      setRemaining(Math.max(0, deadlineTs - Math.floor(Date.now() / 1000)));
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [deadlineTs]);

  if (remaining === null) return null;
  const mins = Math.floor(remaining / 60)
    .toString()
    .padStart(2, '0');
  const secs = (remaining % 60).toString().padStart(2, '0');
  return `${mins}:${secs}`;
}

export function SafetyHoldOverlay() {
  const { t } = useTranslation('call');
  const session = useCallSession();
  const hold = session.holdState;

  const [codewordInput, setCodewordInput] = useState('');
  const [showCodeword, setShowCodeword] = useState(false);
  const [contactsCount, setContactsCount] = useState<number | null>(null);
  const [confirmedScamName, setConfirmedScamName] = useState<string | null>(null);

  const countdown = useCountdown(hold?.deadline_ts);

  useEffect(() => {
    if (!hold || hold.status === 'none' || hold.status === 'released') {
      setConfirmedScamName(null);
    } else if (hold.status === 'confirmed_scam') {
      setConfirmedScamName(hold.contact_current || t('hold.defaultContact'));
    }
  }, [hold?.status, hold?.contact_current, t]);

  useEffect(() => {
    let cancelled = false;
    async function checkContacts() {
      try {
        const list = await apiClient.get<{ id: string }[]>('/api/core/contacts');
        if (!cancelled) {
          setContactsCount(list.length);
        }
      } catch {
        // Leave null if request fails
      }
    }
    if (hold && hold.status !== 'none') {
      void checkContacts();
    }
    return () => {
      cancelled = true;
    };
  }, [hold?.status]);

  if (!hold || hold.status === 'none') {
    return null;
  }

  const contactName = hold.contact_current || t('hold.defaultContact');
  const status = hold.status;
  const hasNoContacts = contactsCount === 0;

  const handleSubmitCodeword = (e: React.FormEvent) => {
    e.preventDefault();
    if (!codewordInput.trim()) return;
    session.submitCodeword(codewordInput);
    setCodewordInput('');
  };

  const handleRefused = () => {
    setCodewordInput('');
    session.refuseCodeword();
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-tv-navy/45 backdrop-blur-sm px-4 py-6 sm:py-10"
      role="dialog"
      aria-modal="true"
      aria-labelledby="safety-hold-title"
    >
      <div className="mx-auto max-w-lg rounded-3xl border border-tv-border bg-tv-canvas p-5 shadow-2xl space-y-4 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h1 id="safety-hold-title" className="text-2xl font-extrabold text-tv-navy">
            {t('hold.title')}
          </h1>
          {session.systemMode?.fallback === 'local_simulator' && (
            <span className="rounded-full border border-tv-amber/60 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-900">
              {t('active.offlineSimulatorBadge')}
            </span>
          )}
        </div>

        {/* Soft coral alert header */}
        <div className="flex items-start gap-3.5 rounded-2xl border border-[#FAD4CC] bg-[#FFF1EE] p-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-tv-red shadow-sm">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} className="h-6 w-6" aria-hidden="true">
              <path d="M12 3l8 4v5c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V7l8-4Z" />
              <path d="M12 8v4" />
              <circle cx="12" cy="15.5" r="0.7" fill="currentColor" />
            </svg>
          </span>
          <div>
            <p className="text-base font-extrabold text-tv-red">{t('hold.pauseTitle')}</p>
            <p className="text-sm font-medium text-tv-navy/80">{t('hold.pauseSubtitle')}</p>
          </div>
        </div>

        {/* SMS Delivery Failure Banner — never fake delivery or release hold */}
        {session.systemMode?.fallback === 'sms_delivery_failed' && (
          <div
            data-testid="sms-delivery-error-banner"
            className="rounded-2xl border-2 border-tv-red/60 bg-[#FEF2F2] p-4 space-y-1"
          >
            <p className="text-sm font-extrabold text-tv-red">{t('hold.smsFailedTitle')}</p>
            <p className="text-xs font-semibold text-tv-navy">{session.systemMode.reason}</p>
          </div>
        )}

        {/* Outcome Cards */}
        {status === 'released' && (
          <div
            data-testid="hold-released-banner"
            className="rounded-2xl border-2 border-tv-green/50 bg-[#EAF7EE] p-5 space-y-4"
          >
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-tv-green text-white">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} className="h-6 w-6" aria-hidden="true">
                  <path d="M20 6L9 17l-5-5" />
                </svg>
              </span>
              <div>
                <p className="text-lg font-extrabold text-tv-green">
                  {t('hold.releasedTitle', { name: contactName })}
                </p>
                <p className="text-sm font-medium text-tv-navy/80">{t('hold.releasedSubtitle')}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={session.dismissHold}
              className="min-h-[52px] w-full rounded-xl bg-tv-green px-5 py-3 text-base font-extrabold text-white transition hover:bg-green-800"
            >
              {t('hold.doneContinue')}
            </button>
          </div>
        )}

        {(status === 'confirmed_scam' || (status === 'cooling_off' && confirmedScamName !== null)) && (
          <div
            data-testid="hold-confirmed-scam-banner"
            className="rounded-2xl border-2 border-tv-red/50 bg-[#FEF2F2] p-5 space-y-4"
          >
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-tv-red text-white">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} className="h-6 w-6" aria-hidden="true">
                  <path d="M18 6L6 18M6 6l12 12" />
                </svg>
              </span>
              <div>
                <p className="text-lg font-extrabold text-tv-red">
                  {t('hold.confirmedScamTitle', { name: confirmedScamName ?? contactName })}
                </p>
                <p className="text-sm font-medium text-tv-navy">{t('hold.confirmedScamSubtitle')}</p>
              </div>
            </div>
            {countdown && (
              <div className="flex items-center justify-between rounded-xl bg-white px-4 py-2.5 border border-tv-red/30">
                <span className="text-sm font-bold text-tv-navy">{t('hold.coolingOffLabel')}</span>
                <span className="font-mono text-base font-extrabold text-tv-red">{countdown}</span>
              </div>
            )}
            <a
              href="tel:1930"
              className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl bg-tv-red px-5 py-3.5 text-base font-extrabold text-white shadow-sm transition hover:bg-red-700"
            >
              <span>{t('helpline.title')}</span>
            </a>
            <button
              type="button"
              onClick={() => session.endCheck('end_call')}
              className="min-h-[48px] w-full rounded-xl border border-tv-border bg-white px-4 py-2.5 text-sm font-bold text-tv-navy hover:bg-tv-soft"
            >
              {t('hold.hungUpClose')}
            </button>
          </div>
        )}

        {(status === 'held_no_reply' ||
          (status === 'cooling_off' && confirmedScamName === null) ||
          status === 'handover') && (
          <div className="rounded-2xl border-2 border-tv-amber/70 bg-[#FFFBEB] p-5 space-y-4">
            <div className="space-y-1">
              <p className="text-lg font-extrabold text-tv-navy">
                {hasNoContacts ? t('hold.noCircleSetupTitle') : t('hold.coolingTitle')}
              </p>
              <p className="text-sm font-medium text-slate-700">
                {hasNoContacts ? t('hold.noCircleSetupBody') : t('hold.coolingSubtitle')}
              </p>
            </div>
            {hasNoContacts && (
              <Link
                to="/circle"
                onClick={() => session.endCheck('end_call')}
                className="flex min-h-[52px] w-full items-center justify-center rounded-xl bg-[#00A6A6] px-5 py-3 text-base font-extrabold text-white transition hover:bg-[#008C8C]"
              >
                {t('hold.addFamilyFirst')}
              </Link>
            )}
            {countdown && (
              <div className="flex items-center justify-between rounded-xl bg-white px-4 py-2.5 border border-tv-amber/60">
                <span className="text-sm font-bold text-tv-navy">{t('hold.coolingOffLabel')}</span>
                <span className="font-mono text-base font-extrabold text-amber-900">{countdown}</span>
              </div>
            )}
            <a
              href="tel:1930"
              className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl bg-tv-red px-5 py-3.5 text-base font-extrabold text-white shadow-sm transition hover:bg-red-700"
            >
              <span>{t('helpline.title')}</span>
            </a>
            <button
              type="button"
              onClick={() => session.endCheck('end_call')}
              className="min-h-[48px] w-full rounded-xl border border-tv-border bg-white px-4 py-2.5 text-sm font-bold text-tv-navy hover:bg-tv-soft"
            >
              {t('hold.hungUpClose')}
            </button>
          </div>
        )}

        {/* Step 1 — Check the family code word (shown during codeword or before resolution) */}
        {(status === 'codeword' || status === 'awaiting_circle') && (
          <section className="tv-card rounded-2xl border border-tv-border bg-tv-card p-4 space-y-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-tv-teal text-sm font-extrabold text-white">
                1
              </span>
              <h2 className="text-base font-extrabold text-tv-navy">{t('hold.step1Title')}</h2>
            </div>
            <p className="text-sm text-slate-600">{t('hold.step1Hint')}</p>

            {status === 'codeword' ? (
              <>
                <form onSubmit={handleSubmitCodeword} className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <input
                        data-testid="codeword-input"
                        type={showCodeword ? 'text' : 'password'}
                        value={codewordInput}
                        onChange={(e) => setCodewordInput(e.target.value)}
                        placeholder={t('hold.codewordPlaceholder')}
                        autoComplete="off"
                        className="min-h-[48px] w-full rounded-xl border border-tv-border bg-white pl-3.5 pr-11 py-2.5 text-base font-medium text-tv-navy focus:border-tv-teal focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCodeword((v) => !v)}
                        aria-label={showCodeword ? t('actions.hide') : t('actions.show')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-500 hover:bg-tv-soft"
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-5 w-5" aria-hidden="true">
                          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
                          <circle cx="12" cy="12" r="3" />
                        </svg>
                      </button>
                    </div>
                    <button
                      type="submit"
                      data-testid="check-codeword-btn"
                      className="min-h-[48px] shrink-0 rounded-xl bg-tv-teal px-4 py-2.5 text-sm font-extrabold text-white hover:bg-tv-teal-dark"
                    >
                      {t('hold.checkBtn')}
                    </button>
                  </div>
                </form>

                <button
                  type="button"
                  data-testid="refuse-codeword-btn"
                  onClick={handleRefused}
                  className="min-h-[52px] w-full rounded-xl border-2 border-[#FAD4CC] bg-white px-4 py-2.5 text-sm font-extrabold text-tv-red transition hover:bg-[#FFF1EE]"
                >
                  {t('hold.refusedBtn')}
                </button>
              </>
            ) : (
              <p className="rounded-xl bg-tv-soft/70 px-3.5 py-2 text-sm font-semibold text-tv-navy">
                {t('hold.escalatedToCircle')}
              </p>
            )}
          </section>
        )}

        {/* Step 2 — Check with your Trusted Circle */}
        {(status === 'codeword' || status === 'awaiting_circle') && (
          <section className="tv-card rounded-2xl border border-tv-border bg-tv-card p-4 space-y-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-tv-teal text-sm font-extrabold text-white">
                2
              </span>
              <h2 className="text-base font-extrabold text-tv-navy">{t('hold.step2Title')}</h2>
            </div>

            {hasNoContacts ? (
              <div className="rounded-xl border border-tv-amber/70 bg-amber-50 p-3.5 space-y-3">
                <p className="text-sm font-semibold text-tv-navy">{t('hold.noCircleSetupBody')}</p>
                <Link
                  to="/circle"
                  onClick={() => session.endCheck('end_call')}
                  className="flex min-h-[48px] w-full items-center justify-center rounded-xl bg-[#00A6A6] px-4 py-2.5 text-sm font-extrabold text-white transition hover:bg-[#008C8C]"
                >
                  {t('hold.addFamilyFirst')}
                </Link>
              </div>
            ) : status === 'awaiting_circle' ? (
              <div
                data-testid="awaiting-circle-panel"
                className="space-y-3 rounded-xl border border-tv-border bg-tv-soft/60 p-3.5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-tv-teal/15 text-base font-extrabold text-tv-teal">
                      {contactName.slice(0, 1).toUpperCase()}
                    </span>
                    <div>
                      <p className="text-sm font-extrabold text-tv-navy">
                        {t('hold.askingContact', { name: contactName })}
                      </p>
                      <p className="text-xs font-medium text-slate-600">
                        {t('hold.waitingReply')}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {countdown && (
                      <span className="font-mono text-sm font-extrabold text-tv-navy">{countdown}</span>
                    )}
                    <span
                      aria-hidden="true"
                      className="h-5 w-5 rounded-full border-2 border-tv-teal border-t-transparent animate-spin"
                    />
                  </div>
                </div>
                {session.systemMode?.fallback === 'local_simulator' && (
                  <Link
                    to="/family"
                    className="inline-flex min-h-[40px] items-center rounded-lg border border-tv-amber/60 bg-amber-50 px-3 py-1.5 text-xs font-extrabold text-amber-900 hover:bg-amber-100"
                  >
                    {t('hold.openFamilySim')} &rarr;
                  </Link>
                )}
              </div>
            ) : (
              <p className="text-sm text-slate-600">{t('hold.step2Standby')}</p>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
