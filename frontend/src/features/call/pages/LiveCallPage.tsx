import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { apiClient } from '../../../shared';
import { RiskCard } from '../components/RiskCard';
import { SafetyHoldOverlay } from '../components/SafetyHoldOverlay';
import { useCallSession, type ScenarioId } from '../hooks/useCallSession';

interface ContactDto {
  id: string;
  name: string;
  relation: string | null;
  priority: number;
  active: boolean;
  telegram_linked: boolean;
}

interface HoldDto {
  hold_id: string;
  status: string;
  outcome: string | null;
  updated_at: number;
}

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60)
    .toString()
    .padStart(2, '0');
  const s = (sec % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function formatShortTime(epochSec: number): string {
  try {
    return new Date(epochSec * 1000).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function LiveCallPage() {
  const { t } = useTranslation('call');
  const navigate = useNavigate();
  const session = useCallSession();

  const [contacts, setContacts] = useState<ContactDto[]>([]);
  const [latestHold, setLatestHold] = useState<HoldDto | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadSidebar() {
      try {
        const [cList, hList] = await Promise.all([
          apiClient.get<ContactDto[]>('/api/core/contacts'),
          apiClient.get<HoldDto[]>('/api/core/holds'),
        ]);
        if (!cancelled) {
          setContacts(cList);
          setLatestHold(hList[0] ?? null);
        }
      } catch {
        // Keep calm empty state if backend is offline
      }
    }
    void loadSidebar();
    return () => {
      cancelled = true;
    };
  }, [session.status, session.holdState?.status]);

  const isActive = session.status === 'active' || session.status === 'connecting';
  const showHoldOverlay =
    session.holdState !== null &&
    session.holdState.status !== 'none' &&
    !session.holdDismissed;

  const lastCheckBadge = (() => {
    if (!latestHold) {
      return { label: t('sidebar.noChecksYet'), cls: 'bg-tv-soft text-slate-700' };
    }
    if (latestHold.outcome === 'released' || latestHold.status === 'released') {
      return { label: t('sidebar.statusReleased'), cls: 'bg-[#EAF4EA] text-tv-green' };
    }
    if (latestHold.outcome === 'confirmed_scam' || latestHold.status === 'confirmed_scam') {
      return { label: t('sidebar.statusScam'), cls: 'bg-tv-red text-white' };
    }
    return { label: t('sidebar.statusPaused'), cls: 'bg-amber-100 text-amber-900' };
  })();

  return (
    <>
      {showHoldOverlay && <SafetyHoldOverlay />}

      {isActive ? (
        /* ACTIVE CALL SCREEN */
        <div className="mx-auto max-w-3xl space-y-4">
          {/* Active Call Header */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-tv-border bg-tv-card px-5 py-4 shadow-card">
            <div className="flex items-center gap-3">
              <span
                aria-hidden="true"
                className="h-3 w-3 rounded-full bg-tv-teal animate-pulse"
              />
              <div>
                <p className="text-base font-extrabold text-tv-navy">
                  {session.mode === 'scenario'
                    ? t('active.sampleRunning')
                    : session.micActive
                      ? t('active.listeningMic')
                      : t('active.checkingCall')}
                </p>
                <p className="text-xs font-medium text-slate-600">
                  {t('active.privacyNote')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              {session.systemMode?.fallback === 'local_simulator' && (
                <span className="rounded-full border border-tv-amber/60 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-900">
                  {t('active.offlineSimulatorBadge')}
                </span>
              )}
              <span className="rounded-xl bg-tv-soft px-3 py-1.5 font-mono text-sm font-extrabold text-tv-navy">
                {formatTimer(session.elapsedSec)}
              </span>
            </div>
          </div>

          {/* Risk Card */}
          <RiskCard risk={session.risk} />

          {/* Temporary Live Transcript Box */}
          <section className="rounded-2xl border border-tv-border bg-tv-soft/80 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-extrabold text-tv-navy border border-tv-border">
                  {t('active.temporaryTag')}
                </span>
                <h3 className="text-sm font-bold text-tv-navy">{t('active.transcriptTitle')}</h3>
              </div>
              <span className="text-xs font-medium text-slate-600">
                {t('active.notSavedNote')}
              </span>
            </div>

            {session.transcripts.length > 0 ? (
              <div className="space-y-1.5 text-sm text-tv-navy">
                {session.transcripts.map((item, idx) => (
                  <p key={`${item.t_ms}-${idx}`} className="rounded-xl bg-white/90 px-3.5 py-2 border border-tv-border/70">
                    {item.text}
                  </p>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-600">{t('active.waitingSpeech')}</p>
            )}
          </section>

          {/* Reassurance strip + End check */}
          <div className="flex flex-col gap-3 rounded-2xl border border-tv-border bg-tv-card p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm font-medium text-slate-700">
              {t('active.reassurance')}
            </p>
            <button
              type="button"
              onClick={() => session.endCheck('end_call')}
              className="min-h-[52px] shrink-0 rounded-xl border-2 border-tv-red bg-white px-6 py-2.5 text-base font-extrabold text-tv-red transition hover:bg-red-50"
            >
              {t('active.endCheck')}
            </button>
          </div>
        </div>
      ) : (
        /* IDLE STATE (Mobile + Desktop) */
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left / Main Column */}
          <div className="space-y-4 lg:col-span-7">
            {/* Warm Hero Card */}
            <section className="rounded-2xl border border-tv-border bg-tv-card p-5 shadow-card sm:p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-2 sm:max-w-[54%]">
                  <h1 className="text-2xl font-extrabold leading-tight tracking-tight text-tv-navy sm:text-3xl">
                    {t('hero.title')}
                  </h1>
                  <p className="text-sm font-medium leading-relaxed text-slate-600 sm:text-base">
                    {t('hero.subtitle')}
                  </p>
                </div>
                <div className="overflow-hidden rounded-2xl border border-tv-border/80 shadow-sm sm:w-52 sm:shrink-0">
                  <img
                    src="/images/hero-family.jpg"
                    alt={t('hero.imageAlt')}
                    className="h-44 w-full object-cover sm:h-36"
                  />
                </div>
              </div>
            </section>

            {/* Graceful Mic Denied / Unavailable Notice */}
            {session.micError && (
              <div
                role="alert"
                className="rounded-2xl border border-tv-amber/70 bg-amber-50 p-4 space-y-2"
              >
                <p className="text-sm font-bold text-tv-navy">
                  {t(`errors.${session.micError}`)}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => navigate('/quick-check')}
                    className="min-h-[44px] rounded-xl bg-tv-teal px-4 py-2 text-sm font-bold text-white"
                  >
                    {t('actions.useQuickCheck')}
                  </button>
                  <button
                    type="button"
                    onClick={session.clearMicError}
                    className="min-h-[44px] rounded-xl border border-tv-border bg-white px-4 py-2 text-sm font-semibold text-tv-navy"
                  >
                    {t('actions.dismiss')}
                  </button>
                </div>
              </div>
            )}

            {/* Primary Trust Teal CTA: Check This Call */}
            <button
              type="button"
              onClick={() => void session.startLiveCall()}
              className="flex min-h-[56px] w-full items-center justify-between gap-4 rounded-2xl bg-tv-teal px-5 py-4 text-left text-white shadow-card transition hover:bg-tv-teal-dark focus:outline-none focus:ring-2 focus:ring-tv-teal focus:ring-offset-2"
            >
              <span className="flex items-center gap-3.5">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/15">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} className="h-6 w-6" aria-hidden="true">
                    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.86 19.86 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.86 19.86 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92Z" />
                  </svg>
                </span>
                <span>
                  <span className="block text-lg font-extrabold leading-snug">
                    {t('actions.checkThisCall')}
                  </span>
                  <span className="block text-sm font-medium text-white/90">
                    {t('actions.checkThisCallSub')}
                  </span>
                </span>
              </span>
              <span aria-hidden="true" className="text-xl font-bold">&rsaquo;</span>
            </button>

            {/* Secondary White Card: Quick 4-Tap Check */}
            <button
              type="button"
              onClick={() => navigate('/quick-check')}
              className="flex min-h-[56px] w-full items-center justify-between gap-4 rounded-2xl border border-tv-border bg-tv-card px-5 py-4 text-left text-tv-navy shadow-card transition hover:bg-tv-soft/60 focus:outline-none focus:ring-2 focus:ring-tv-teal"
            >
              <span className="flex items-center gap-3.5">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-tv-soft text-tv-navy">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6" aria-hidden="true">
                    <path d="M18 11V6a2 2 0 0 0-4 0v4" />
                    <path d="M14 10V4a2 2 0 0 0-4 0v6" />
                    <path d="M10 10.5V6a2 2 0 0 0-4 0v8" />
                    <path d="M6 14a6 6 0 0 0 12 0v-3a2 2 0 0 0-4 0" />
                  </svg>
                </span>
                <span>
                  <span className="block text-lg font-extrabold leading-snug">
                    {t('actions.quickCheck')}
                  </span>
                  <span className="block text-sm font-medium text-slate-600">
                    {t('actions.quickCheckSub')}
                  </span>
                </span>
              </span>
              <span aria-hidden="true" className="text-xl font-bold text-slate-400">&rsaquo;</span>
            </button>

            {/* Calm Privacy Strip */}
            <div className="flex items-center justify-center gap-2 rounded-xl border border-[#CBE5CB] bg-[#EAF4EA] px-4 py-3 text-sm font-semibold text-tv-green">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0" aria-hidden="true">
                <rect x="4" y="11" width="16" height="10" rx="2" />
                <path d="M8 11V7a4 4 0 0 1 8 0v4" />
              </svg>
              <span>{t('privacy.notSaved')}</span>
            </div>

            {/* Subtle Sample Call Bar for Judges */}
            <div className="rounded-2xl border border-tv-border bg-tv-soft/60 p-4 space-y-2.5">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
                {t('demo.playSample')}
              </p>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { id: 'digital_arrest', label: t('demo.digitalArrest') },
                    { id: 'family_emergency', label: t('demo.familyEmergency') },
                    { id: 'genuine_urgent', label: t('demo.genuineUrgent') },
                  ] as { id: ScenarioId; label: string }[]
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => session.startScenario(item.id)}
                    className="min-h-[44px] rounded-xl border border-tv-border bg-white px-3.5 py-2 text-sm font-bold text-tv-navy transition hover:border-tv-teal hover:text-tv-teal"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Column (Desktop prominent; stacks cleanly on mobile) */}
          <aside className="space-y-4 lg:col-span-5">
            {/* Your Trusted Circle */}
            <section className="rounded-2xl border border-tv-border bg-tv-card p-5 shadow-card space-y-3.5">
              <div>
                <h2 className="text-lg font-extrabold text-tv-navy">{t('sidebar.circleTitle')}</h2>
                <p className="text-xs font-medium text-slate-600">{t('sidebar.circleSub')}</p>
              </div>

              {contacts.length > 0 ? (
                <ul className="divide-y divide-tv-border">
                  {contacts.slice(0, 3).map((contact) => (
                    <li key={contact.id}>
                      <Link
                        to="/circle"
                        className="flex min-h-[52px] items-center justify-between gap-3 py-2.5 transition hover:bg-tv-soft/40 rounded-lg px-1"
                      >
                        <div className="flex items-center gap-3">
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-tv-soft text-sm font-extrabold text-tv-navy">
                            {contact.name.slice(0, 1).toUpperCase()}
                          </span>
                          <div>
                            <p className="text-sm font-bold text-tv-navy">
                              {contact.name}
                              {contact.relation ? ` (${contact.relation})` : ''}
                            </p>
                            <p
                              className={`text-xs font-semibold ${
                                contact.telegram_linked ? 'text-tv-green' : 'text-amber-700'
                              }`}
                            >
                              {contact.telegram_linked
                                ? t('sidebar.onTelegram')
                                : t('sidebar.invitePending')}
                            </p>
                          </div>
                        </div>
                        <span aria-hidden="true" className="text-slate-400 font-bold">&rsaquo;</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-xl bg-tv-soft/60 px-3.5 py-3 text-sm text-slate-600">
                  {t('sidebar.noContacts')}
                </p>
              )}

              <Link
                to="/circle"
                className="flex min-h-[48px] w-full items-center justify-center rounded-xl border border-tv-teal/40 bg-white px-4 py-2.5 text-sm font-bold text-tv-teal transition hover:bg-tv-teal/5"
              >
                + {t('sidebar.addMember')}
              </Link>
            </section>

            {/* Safety Hold (Last Check) */}
            <section className="rounded-2xl border border-tv-border bg-tv-card p-5 shadow-card space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-extrabold text-tv-navy">{t('sidebar.holdTitle')}</h2>
                  <p className="text-xs font-medium text-slate-600">
                    {latestHold
                      ? t('sidebar.lastCheckTime', { time: formatShortTime(latestHold.updated_at) })
                      : t('sidebar.noChecksYet')}
                  </p>
                </div>
                <span className={`rounded-full px-3 py-1 text-xs font-bold ${lastCheckBadge.cls}`}>
                  {lastCheckBadge.label}
                </span>
              </div>
            </section>

            {/* Call 1930 Cyber Helpline */}
            <a
              href="tel:1930"
              className="flex min-h-[60px] items-center gap-3.5 rounded-2xl border border-[#FAD4CC] bg-[#FFF5F3] p-4 shadow-card transition hover:bg-[#FFEBE7]"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-tv-red text-white">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} className="h-5 w-5" aria-hidden="true">
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.86 19.86 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.86 19.86 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92Z" />
                </svg>
              </span>
              <div>
                <p className="text-base font-extrabold text-tv-red">{t('helpline.title')}</p>
                <p className="text-xs font-medium text-slate-700">{t('helpline.subtitle')}</p>
              </div>
            </a>
          </aside>
        </div>
      )}
    </>
  );
}
