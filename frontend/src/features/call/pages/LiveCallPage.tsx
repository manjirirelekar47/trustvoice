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
  phone_number?: string | null;
  phone_masked?: string | null;
  sms_ready: boolean;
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

function TrustedCircleCard({
  contacts,
  t,
}: {
  contacts: ContactDto[];
  t: (key: string, opts?: Record<string, unknown>) => string;
}) {
  return (
    <section className="rounded-2xl border border-[#E7DEC8] bg-white p-5 shadow-sm space-y-4">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#00A6A6]/10 text-[#00A6A6]">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-5 w-5"
            aria-hidden="true"
          >
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="3.5" />
            <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M16 3.13a3.5 3.5 0 0 1 0 6.74" />
          </svg>
        </span>
        <div>
          <h2 className="text-lg font-extrabold text-tv-navy">{t('sidebar.circleTitle')}</h2>
          <p className="text-xs font-medium text-slate-600">{t('sidebar.circleSub')}</p>
        </div>
      </div>

      {contacts.length > 0 ? (
        <ul className="divide-y divide-[#EDE4D3]">
          {contacts.slice(0, 3).map((contact) => (
            <li key={contact.id}>
              <Link
                to="/circle"
                className="flex min-h-[52px] items-center justify-between gap-3 rounded-xl px-2 py-2.5 transition hover:bg-[#FFFBF5]"
              >
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#E7DEC8] bg-[#F7F1E6] text-sm font-extrabold text-tv-navy">
                    {contact.name.slice(0, 1).toUpperCase()}
                  </span>
                  <div>
                    <p className="text-sm font-bold text-tv-navy">
                      {contact.name}
                      {contact.relation ? ` (${contact.relation})` : ''}
                    </p>
                    <p
                      className={`text-xs font-semibold ${
                        contact.sms_ready ? 'text-[#15803D]' : 'text-amber-700'
                      }`}
                    >
                      {contact.sms_ready
                        ? `${t('sidebar.onSms')}${contact.phone_masked ? ` · ${contact.phone_masked}` : ''}`
                        : t('sidebar.invitePending')}
                    </p>
                  </div>
                </div>
                <span aria-hidden="true" className="font-bold text-slate-400">
                  &rsaquo;
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="rounded-xl border border-dashed border-[#DFD4BF] bg-[#FFFBF5] px-4 py-3.5 text-sm font-medium text-slate-600">
          {t('sidebar.noContacts')}
        </div>
      )}

      <Link
        to="/circle"
        className="flex min-h-[48px] w-full items-center justify-center rounded-xl border border-[#00A6A6]/45 bg-[#F0FAFA]/60 px-4 py-2.5 text-sm font-bold text-[#007A82] transition hover:bg-[#00A6A6]/10"
      >
        + {t('sidebar.addMember')}
      </Link>
    </section>
  );
}

function HelplineCard({ t }: { t: (key: string) => string }) {
  return (
    <a
      href="tel:1930"
      className="flex min-h-[64px] items-center gap-3.5 rounded-2xl border border-[#FECACA] bg-[#FFF5F5] p-4 shadow-sm transition-colors hover:bg-[#FEE2E2]/60"
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#DC2626] text-white shadow-sm">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.2}
          className="h-5 w-5"
          aria-hidden="true"
        >
          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.86 19.86 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.86 19.86 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92Z" />
        </svg>
      </span>
      <div>
        <p className="text-base font-extrabold text-[#DC2626]">{t('helpline.title')}</p>
        <p className="text-xs font-medium text-slate-700">{t('helpline.subtitle')}</p>
      </div>
    </a>
  );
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

  const lastCheckMeta = (() => {
    if (!latestHold) {
      return {
        label: t('sidebar.noChecksYet'),
        badgeCls: 'bg-[#F7F1E6] text-slate-700 border border-[#E7DEC8]',
        accentCls: 'bg-[#00A6A6]/60',
      };
    }
    if (latestHold.outcome === 'released' || latestHold.status === 'released') {
      return {
        label: t('sidebar.statusReleased'),
        badgeCls: 'bg-[#EAF4EA] text-[#15803D] border border-[#CBE5CB]',
        accentCls: 'bg-[#15803D]',
      };
    }
    if (latestHold.outcome === 'confirmed_scam' || latestHold.status === 'confirmed_scam') {
      return {
        label: t('sidebar.statusScam'),
        badgeCls: 'bg-[#DC2626] text-white border border-[#DC2626]',
        accentCls: 'bg-[#DC2626]',
      };
    }
    return {
      label: t('sidebar.statusPaused'),
      badgeCls: 'bg-amber-100 text-amber-900 border border-amber-300',
      accentCls: 'bg-[#F59E0B]',
    };
  })();

  return (
    <>
      {showHoldOverlay && <SafetyHoldOverlay />}

      {isActive ? (
        /* ACTIVE CALL SCREEN (2-column balanced desktop view) */
        <div className="w-full max-w-[1400px] grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          {/* Left Column (7 cols): Header + WS Banner + Risk Card + Live Transcript + End Check */}
          <div className="space-y-4 lg:col-span-7">
            {/* Active Call Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E7DEC8] bg-white px-5 py-4 shadow-sm">
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className={`h-3 w-3 rounded-full ${
                    session.wsError ? 'bg-[#F59E0B]' : 'bg-[#00A6A6] animate-pulse'
                  }`}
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
                <span className="rounded-xl border border-[#E7DEC8] bg-[#F7F1E6] px-3 py-1.5 font-mono text-sm font-extrabold text-tv-navy">
                  {formatTimer(session.elapsedSec)}
                </span>
              </div>
            </div>

            {/* Visible Connection Error Banner */}
            {session.wsError && (
              <div
                role="alert"
                className="flex flex-col gap-3 rounded-2xl border-2 border-[#F59E0B] bg-amber-50 p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F59E0B]/20 text-amber-900">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2.2}
                      className="h-5 w-5"
                      aria-hidden="true"
                    >
                      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
                      <path d="M12 9v4" />
                      <circle cx="12" cy="17" r="0.6" fill="currentColor" />
                    </svg>
                  </span>
                  <p className="text-sm font-bold text-amber-950">
                    {t('errors.wsConnection')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => session.endCheck('end_call')}
                  className="min-h-[44px] shrink-0 rounded-xl border border-amber-400 bg-white px-4 py-2 text-xs font-extrabold text-amber-950 hover:bg-amber-100"
                >
                  {t('actions.backHome')}
                </button>
              </div>
            )}

            {/* Risk Card + 4-Step Progress */}
            <RiskCard risk={session.risk} />

            {/* Temporary Live Transcript Box */}
            <section className="rounded-2xl border border-[#E7DEC8] bg-[#F7F1E6]/80 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded-full border border-[#E7DEC8] bg-white px-2.5 py-0.5 text-xs font-extrabold text-tv-navy">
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
                    <p
                      key={`${item.t_ms}-${idx}`}
                      className="rounded-xl border border-[#E7DEC8] bg-white/95 px-3.5 py-2"
                    >
                      {item.text}
                    </p>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-slate-600">{t('active.waitingSpeech')}</p>
              )}
            </section>

            {/* Reassurance strip + End check */}
            <div className="flex flex-col gap-3 rounded-2xl border border-[#E7DEC8] bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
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

          {/* Right Column (5 cols): Trusted Circle + Quick Safety Checklist + Call 1930 */}
          <aside className="space-y-4 lg:col-span-5">
            <TrustedCircleCard contacts={contacts} t={t} />

            {/* Quick Safety Checklist */}
            <section className="rounded-2xl border border-[#E7DEC8] bg-white p-5 shadow-sm space-y-3">
              <h2 className="text-lg font-extrabold text-tv-navy">
                {t('active.checklistTitle')}
              </h2>
              <ul className="space-y-2.5 text-sm font-medium text-slate-700">
                {(['active.check1', 'active.check2', 'active.check3'] as const).map((key) => (
                  <li
                    key={key}
                    className="flex items-start gap-2.5 rounded-xl border border-[#EDE4D3] bg-[#FFFBF5] px-3.5 py-2.5"
                  >
                    <span
                      aria-hidden="true"
                      className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#15803D]/15 text-xs font-extrabold text-[#15803D]"
                    >
                      &#10003;
                    </span>
                    <span>{t(key)}</span>
                  </li>
                ))}
              </ul>
            </section>

            <HelplineCard t={t} />
          </aside>
        </div>
      ) : (
        /* IDLE STATE (Mobile + Desktop) */
        <div className="w-full max-w-[1400px] grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          {/* Left / Main Flow (7 cols) */}
          <div className="space-y-4 lg:col-span-7">
            {/* Full-Bleed Blended Hero Card */}
            <section className="relative overflow-hidden rounded-3xl border border-[#E7DEC8] bg-[#FFFBF5] shadow-[0_8px_30px_-8px_rgba(11,45,85,0.08)] grid grid-cols-1 md:grid-cols-12 items-stretch min-h-[240px]">
              {/* Left Text Column */}
              <div className="order-2 md:order-1 md:col-span-6 p-6 sm:p-7 flex flex-col justify-center z-10 space-y-3.5">
                <h1 className="text-2xl font-extrabold leading-tight tracking-tight text-tv-navy sm:text-[1.9rem]">
                  {t('hero.title')}
                </h1>
                <p className="text-sm font-medium leading-relaxed text-slate-600 sm:text-base">
                  {t('hero.subtitle')}
                </p>

                <div className="pt-0.5">
                  <span className="inline-flex items-center gap-2 rounded-full border border-[#CBE5CB] bg-[#EAF4EA]/95 px-3.5 py-1.5 text-xs font-bold text-[#15803D] shadow-sm">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2.2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="h-3.5 w-3.5 shrink-0"
                      aria-hidden="true"
                    >
                      <rect x="4" y="11" width="16" height="10" rx="2" />
                      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                    </svg>
                    <span>{t('privacy.notSaved')}</span>
                  </span>
                </div>
              </div>

              {/* Right Photo Column with edge-only CSS mask */}
              <div className="order-1 md:order-2 md:col-span-6 relative overflow-hidden">
                <img
                  src="/images/hero-family.jpg"
                  alt={t('hero.imageAlt')}
                  className="h-48 w-full object-cover object-top [mask-image:linear-gradient(to_bottom,black_82%,transparent_100%)] [-webkit-mask-image:linear-gradient(to_bottom,black_82%,transparent_100%)] md:h-full md:object-center md:[mask-image:linear-gradient(to_right,transparent_0%,black_18%,black_100%)] md:[-webkit-mask-image:linear-gradient(to_right,transparent_0%,black_18%,black_100%)]"
                />
              </div>
            </section>

            {/* Graceful Mic Denied / Unavailable Notice */}
            {session.micError && (
              <div
                role="alert"
                className="rounded-2xl border border-tv-amber/70 bg-amber-50 p-4 space-y-2.5"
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
                    className="min-h-[44px] rounded-xl border border-[#E7DEC8] bg-white px-4 py-2 text-sm font-semibold text-tv-navy"
                  >
                    {t('actions.dismiss')}
                  </button>
                </div>
              </div>
            )}

            {/* Tactile Primary CTA: Check This Call */}
            <button
              type="button"
              onClick={() => void session.startLiveCall()}
              className="group flex min-h-[68px] w-full items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-[#009999] to-[#007A82] px-5 py-4 text-left text-white shadow-[0_10px_24px_-6px_rgba(0,153,153,0.45)] transition-all hover:-translate-y-0.5 hover:shadow-[0_14px_28px_-6px_rgba(0,153,153,0.52)] focus:outline-none focus:ring-2 focus:ring-[#00A6A6] focus:ring-offset-2"
            >
              <span className="flex items-center gap-4">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white/20 ring-1 ring-white/25 backdrop-blur-sm">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2.2}
                    className="h-6 w-6"
                    aria-hidden="true"
                  >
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
              <span
                aria-hidden="true"
                className="text-2xl font-bold text-white/90 transition-transform group-hover:translate-x-0.5"
              >
                &rsaquo;
              </span>
            </button>

            {/* Tactile Secondary Card: Quick 4-Tap Check */}
            <button
              type="button"
              onClick={() => navigate('/quick-check')}
              className="group flex min-h-[64px] w-full items-center justify-between gap-4 rounded-2xl border border-[#E7DEC8] bg-white px-5 py-4 text-left text-tv-navy shadow-sm transition-all hover:-translate-y-0.5 hover:border-[#00A6A6]/50 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-[#00A6A6]"
            >
              <span className="flex items-center gap-4">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[#E7DEC8] bg-[#F7F1E6] text-tv-navy">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="h-6 w-6"
                    aria-hidden="true"
                  >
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
              <span
                aria-hidden="true"
                className="text-2xl font-bold text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-[#00A6A6]"
              >
                &rsaquo;
              </span>
            </button>

            {/* Compact Sleek Demo Sample Strip */}
            <div className="rounded-2xl border border-[#E7DEC8] bg-[#F7F1E6]/80 p-4 space-y-2.5">
              <p className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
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
                    className="min-h-[42px] rounded-full border border-[#DDD2BE] bg-white px-4 py-1.5 text-sm font-bold text-tv-navy shadow-sm transition-all hover:border-[#00A6A6] hover:bg-[#F0FAFA] hover:text-[#007A82]"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Companion Column (5 cols) */}
          <aside className="space-y-4 lg:col-span-5">
            <TrustedCircleCard contacts={contacts} t={t} />

            {/* Safety Hold Status Card */}
            <section className="relative overflow-hidden rounded-2xl border border-[#E7DEC8] bg-white p-5 pl-6 shadow-sm">
              <span
                aria-hidden="true"
                className={`absolute inset-y-0 left-0 w-1.5 ${lastCheckMeta.accentCls}`}
              />
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-extrabold text-tv-navy">{t('sidebar.holdTitle')}</h2>
                  <p className="text-xs font-medium text-slate-600">
                    {latestHold
                      ? t('sidebar.lastCheckTime', { time: formatShortTime(latestHold.updated_at) })
                      : t('sidebar.noChecksYet')}
                  </p>
                </div>
                <span className={`rounded-full px-3 py-1 text-xs font-bold ${lastCheckMeta.badgeCls}`}>
                  {lastCheckMeta.label}
                </span>
              </div>
            </section>

            <HelplineCard t={t} />
          </aside>
        </div>
      )}
    </>
  );
}
