import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, useElderMode } from '../../shared';
import type { AcademyOverview } from './types';

interface AcademyOverviewBarProps {
  overview: AcademyOverview;
  onStartRecommended: () => void;
  onReset: () => void;
}

export function AcademyOverviewBar({
  overview,
  onStartRecommended,
  onReset,
}: AcademyOverviewBarProps) {
  const { t } = useTranslation('academy');
  const { elderMode } = useElderMode();

  const labelCls = elderMode ? 'text-base font-medium text-slate-700' : 'text-xs font-medium text-slate-500';
  const valueCls = elderMode ? 'text-2xl font-bold text-slate-900' : 'text-xl font-bold text-slate-900';
  const noteCls = elderMode ? 'text-base text-slate-800' : 'text-xs text-slate-600';

  const avgSeconds =
    overview.avg_time_to_verify_ms !== null
      ? `${(overview.avg_time_to_verify_ms / 1000).toFixed(1)} s`
      : t('overview.noData');

  return (
    <Card className="space-y-4 border-indigo-200 bg-gradient-to-br from-indigo-50/70 via-white to-slate-50">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className={elderMode ? 'text-3xl font-bold text-slate-950' : 'text-2xl font-bold text-slate-900'}>
              {t('title')}
            </h1>
            <Badge className="bg-indigo-100 text-indigo-900 border border-indigo-300">
              {t('overview.levelLabel', { level: overview.recommended_difficulty })}
            </Badge>
          </div>
          <p className={elderMode ? 'text-lg text-slate-900' : 'text-slate-600'}>{t('subtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" onClick={onStartRecommended}>
            {t('overview.startRecommended')}
          </Button>
          {overview.drill_runs_count > 0 || overview.quiz_attempts_count > 0 ? (
            <Button variant="secondary" onClick={onReset}>
              {t('overview.resetProgress')}
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className={labelCls}>{t('overview.safetyScore')}</div>
          <div className={valueCls}>{overview.safety_score}/100</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className={labelCls}>{t('overview.pauseRate')}</div>
          <div className={valueCls}>
            {overview.pause_rate_pct !== null ? `${overview.pause_rate_pct}%` : t('overview.noData')}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className={labelCls}>{t('overview.avgVerify')}</div>
          <div className={valueCls}>{avgSeconds}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className={labelCls}>{t('overview.safeStreak')}</div>
          <div className={valueCls}>
            {overview.consecutive_safe_runs}{' '}
            <span className={labelCls}>({t('overview.runsCount', { count: overview.drill_runs_count })})</span>
          </div>
        </div>
      </div>

      <div className={`rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 font-medium text-amber-950 ${noteCls}`}>
        {overview.simulation_notice}
      </div>
    </Card>
  );
}
