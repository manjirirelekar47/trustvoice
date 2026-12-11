import { useTranslation } from 'react-i18next';
import { Badge, useElderMode } from '../../shared';
import {
  AcademyHeroIllustration,
  ArrowRightCircle,
  ChatSmsIcon,
  GradCapIcon,
  PhoneShieldIcon,
  ScaleLawIcon,
  ShieldCheckIcon,
} from './AcademyIcons';
import type { AcademyOverview, AcademyTab } from './types';

interface DashboardTabProps {
  overview: AcademyOverview;
  onNavigate: (tab: AcademyTab) => void;
  onStartRecommended: () => void;
  onLaunchChannelDrill: (channel: 'call' | 'sms') => void;
}

export function DashboardTab({
  overview,
  onNavigate,
  onStartRecommended,
  onLaunchChannelDrill,
}: DashboardTabProps) {
  const { t } = useTranslation('academy');
  const { elderMode } = useElderMode();

  const totalActions = overview.drill_runs_count + overview.quiz_attempts_count;
  const masteryPct = Math.min(100, Math.max(15, Math.round(overview.safety_score * 0.7 + Math.min(30, totalActions * 10))));

  const avgSeconds =
    overview.avg_time_to_verify_ms !== null
      ? `${(overview.avg_time_to_verify_ms / 1000).toFixed(1)} s`
      : t('overview.noData');

  const h1Cls = elderMode ? 'text-3xl font-bold text-slate-950' : 'text-2xl sm:text-3xl font-bold text-slate-900';
  const h2Cls = elderMode ? 'text-2xl font-bold text-slate-950' : 'text-lg font-bold text-slate-900';
  const bodyCls = elderMode ? 'text-base leading-relaxed text-slate-800' : 'text-sm leading-relaxed text-slate-600';
  const labelCls = elderMode ? 'text-base font-medium text-slate-700' : 'text-xs font-medium text-slate-500';
  const statValCls = elderMode ? 'text-2xl font-bold text-slate-950' : 'text-xl font-bold text-slate-900';

  const quickActions = [
    {
      id: 'call-drills',
      icon: <PhoneShieldIcon className="h-6 w-6" />,
      title: t('dashboard.actionCallTitle'),
      desc: t('dashboard.actionCallDesc'),
      onClick: () => onLaunchChannelDrill('call'),
    },
    {
      id: 'sms-drills',
      icon: <ChatSmsIcon className="h-6 w-6" />,
      title: t('dashboard.actionSmsTitle'),
      desc: t('dashboard.actionSmsDesc'),
      onClick: () => onLaunchChannelDrill('sms'),
    },
    {
      id: 'quiz',
      icon: <GradCapIcon className="h-6 w-6" />,
      title: t('dashboard.actionQuizTitle'),
      desc: t('dashboard.actionQuizDesc'),
      onClick: () => onNavigate('quiz'),
    },
    {
      id: 'rights',
      icon: <ScaleLawIcon className="h-6 w-6" />,
      title: t('dashboard.actionRightsTitle'),
      desc: t('dashboard.actionRightsDesc'),
      onClick: () => onNavigate('rights'),
    },
  ];

  return (
    <div className="space-y-5">
      {/* Hero Banner matching reference Scam Drill Academy card */}
      <section className="relative overflow-hidden rounded-2xl border border-teal-200/80 bg-gradient-to-br from-teal-50/90 via-cyan-50/40 to-white p-6 shadow-[0_10px_30px_-14px_rgba(13,148,136,0.22)]">
        <div className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
          <div className="max-w-xl space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className={`border border-teal-300 bg-white/90 text-teal-900 ${elderMode ? 'text-base' : ''}`}>
                {t('title')} · {t('overview.levelLabel', { level: overview.recommended_difficulty })}
              </Badge>
            </div>
            <h1 className={h1Cls}>{t('dashboard.heroTitle')}</h1>
            <p className={bodyCls}>{t('dashboard.heroSubtitle')}</p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={onStartRecommended}
                className={`inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-teal-700 to-teal-500 px-5 py-2.5 font-semibold text-white shadow-sm transition hover:from-teal-800 hover:to-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-500 ${
                  elderMode ? 'text-base min-h-[48px]' : 'text-sm'
                }`}
              >
                {t('overview.startRecommended')} →
              </button>
              <button
                type="button"
                onClick={() => onNavigate('quiz')}
                className={`inline-flex items-center gap-2 rounded-xl border border-teal-300 bg-white px-4 py-2.5 font-semibold text-teal-900 transition hover:bg-teal-50 ${
                  elderMode ? 'text-base min-h-[48px]' : 'text-sm'
                }`}
              >
                {t('dashboard.startQuizBtn')} →
              </button>
            </div>
          </div>

          <div className="hidden shrink-0 sm:block">
            <AcademyHeroIllustration className="h-36 w-56" />
          </div>
        </div>

        {/* Mastery Progress Bar */}
        <div className="mt-5 space-y-1.5 border-t border-teal-200/60 pt-4">
          <div className="flex items-center justify-between">
            <span className={`font-semibold text-slate-800 ${elderMode ? 'text-base' : 'text-xs'}`}>
              {t('dashboard.progressLabel')}
            </span>
            <span className={`font-bold text-teal-800 ${elderMode ? 'text-base' : 'text-xs'}`}>
              {masteryPct}%
            </span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-teal-100">
            <div
              className="h-full rounded-full bg-gradient-to-r from-teal-600 to-emerald-500 transition-all duration-500"
              style={{ width: `${masteryPct}%` }}
            />
          </div>
        </div>
      </section>

      {/* Status + Metrics Card matching "You're Protected!" */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="grid gap-4 md:grid-cols-12 md:items-center">
          <div className="flex items-start gap-3.5 md:col-span-5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-200">
              <ShieldCheckIcon className="h-7 w-7" />
            </div>
            <div>
              <div className={`font-bold text-slate-900 ${elderMode ? 'text-xl' : 'text-lg'}`}>
                {totalActions > 0 ? t('dashboard.statusTrained') : t('dashboard.statusReady')}
              </div>
              <p className={labelCls}>{t('dashboard.statusDesc')}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 md:col-span-7">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className={labelCls}>{t('overview.safetyScore')}</div>
              <div className={`${statValCls} text-teal-800`}>{overview.safety_score}/100</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className={labelCls}>{t('overview.pauseRate')}</div>
              <div className={statValCls}>
                {overview.pause_rate_pct !== null ? `${overview.pause_rate_pct}%` : t('overview.noData')}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className={labelCls}>{t('overview.avgVerify')}</div>
              <div className={statValCls}>{avgSeconds}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className={labelCls}>{t('overview.safeStreak')}</div>
              <div className={statValCls}>{overview.consecutive_safe_runs}</div>
            </div>
          </div>
        </div>
      </section>

      {/* Quick Actions Grid matching reference */}
      <section className="space-y-3">
        <h2 className={h2Cls}>{t('dashboard.quickActionsTitle')}</h2>
        <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
          {quickActions.map((qa) => (
            <button
              key={qa.id}
              type="button"
              onClick={qa.onClick}
              className="group flex flex-col items-center justify-between rounded-2xl border border-slate-200 bg-white p-5 text-center shadow-sm transition hover:-translate-y-0.5 hover:border-teal-300 hover:shadow-md"
            >
              <div className="flex flex-col items-center space-y-2.5">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-50 text-teal-700 border border-teal-100">
                  {qa.icon}
                </div>
                <div className={`font-bold text-slate-900 ${elderMode ? 'text-lg' : 'text-base'}`}>
                  {qa.title}
                </div>
                <p className={labelCls}>{qa.desc}</p>
              </div>
              <div className="mt-4">
                <ArrowRightCircle />
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Simulation disclaimer */}
      <div
        className={`rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-2.5 font-medium text-amber-950 ${
          elderMode ? 'text-base' : 'text-xs'
        }`}
      >
        {overview.simulation_notice}
      </div>
    </div>
  );
}
