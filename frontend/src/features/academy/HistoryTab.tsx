import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Card, useElderMode } from '../../shared';
import type { AcademyOverview, DrillItem } from './types';

interface HistoryTabProps {
  overview: AcademyOverview;
  drills: DrillItem[];
}

type HistoryFilter = 'all' | 'drills' | 'quiz';

export function HistoryTab({ overview, drills }: HistoryTabProps) {
  const { t } = useTranslation('academy');
  const { elderMode } = useElderMode();
  const [filter, setFilter] = useState<HistoryFilter>('all');

  const drillTitleMap = Object.fromEntries(drills.map((d) => [d.id, d.title]));
  const quizAttempts = overview.recent_quiz_attempts ?? [];

  type RowItem = {
    key: string;
    kind: 'drill' | 'quiz';
    created_at: string;
    typeLabel: string;
    badgeLabel: string;
    badgeCls: string;
    scoreText: string;
    details: string;
  };

  const drillRows: RowItem[] = overview.recent_runs.map((run) => ({
    key: `d-${run.id}`,
    kind: 'drill',
    created_at: run.created_at,
    typeLabel: run.channel === 'call' ? t('history.typeCallDrill') : t('history.typeSmsDrill'),
    badgeLabel: run.paused ? t('history.badgeSafe') : t('history.badgeRisky'),
    badgeCls: run.paused
      ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
      : 'bg-rose-100 text-rose-900 border border-rose-300',
    scoreText: `${run.score}/100`,
    details: `${drillTitleMap[run.drill_id] ?? run.drill_id} · ${(run.time_to_verify_ms / 1000).toFixed(1)}s`,
  }));

  const quizRows: RowItem[] = quizAttempts.map((q) => {
    const passed = q.score_pct >= 60;
    return {
      key: `q-${q.id}`,
      kind: 'quiz',
      created_at: q.created_at,
      typeLabel: t('history.typeQuiz'),
      badgeLabel: passed ? t('history.badgePassed') : t('history.badgeReview'),
      badgeCls: passed
        ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
        : 'bg-amber-100 text-amber-900 border border-amber-300',
      scoreText: `${q.score_pct}%`,
      details: `${q.correct_count}/${q.total_count}`,
    };
  });

  const combined = [...drillRows, ...quizRows]
    .filter((row) => (filter === 'all' ? true : filter === 'drills' ? row.kind === 'drill' : row.kind === 'quiz'))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  const h2Cls = elderMode ? 'text-2xl font-bold text-slate-950' : 'text-xl font-bold text-slate-900';
  const bodyCls = elderMode ? 'text-base text-slate-900' : 'text-sm text-slate-700';
  const headCls = elderMode ? 'text-base font-semibold text-slate-700' : 'text-xs font-semibold uppercase tracking-wide text-slate-500';

  const filters: { id: HistoryFilter; label: string }[] = [
    { id: 'all', label: t('history.filterAll') },
    { id: 'drills', label: t('history.filterDrills') },
    { id: 'quiz', label: t('history.filterQuiz') },
  ];

  const formatTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      <Card className="space-y-4 lg:col-span-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className={h2Cls}>{t('history.heading')}</h2>
          <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1">
            {filters.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                  filter === f.id
                    ? 'bg-teal-600 text-white shadow-sm'
                    : 'text-slate-700 hover:bg-white'
                } ${elderMode ? 'text-base min-h-[44px]' : 'text-xs'}`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {combined.length === 0 ? (
          <div className={`rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center ${bodyCls}`}>
            {t('history.emptyState')}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className={`py-2.5 pr-3 ${headCls}`}>{t('history.colTime')}</th>
                  <th className={`py-2.5 pr-3 ${headCls}`}>{t('history.colType')}</th>
                  <th className={`py-2.5 pr-3 ${headCls}`}>{t('history.colResult')}</th>
                  <th className={`py-2.5 pr-3 ${headCls}`}>{t('history.colScore')}</th>
                  <th className={`py-2.5 ${headCls}`}>{t('history.colDetails')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {combined.map((row) => (
                  <tr key={row.key} className="hover:bg-teal-50/40">
                    <td className={`py-3 pr-3 whitespace-nowrap ${bodyCls}`}>{formatTime(row.created_at)}</td>
                    <td className={`py-3 pr-3 font-medium whitespace-nowrap ${bodyCls}`}>{row.typeLabel}</td>
                    <td className="py-3 pr-3 whitespace-nowrap">
                      <Badge className={`${row.badgeCls} ${elderMode ? 'text-base' : ''}`}>
                        {row.badgeLabel}
                      </Badge>
                    </td>
                    <td className={`py-3 pr-3 font-bold text-teal-800 whitespace-nowrap ${bodyCls}`}>
                      {row.scoreText}
                    </td>
                    <td className={`py-3 ${bodyCls}`}>{row.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Right highlight card matching "You're 3x safer with TrustVoice!" */}
      <div className="lg:col-span-4">
        <div className="flex h-full flex-col justify-between rounded-2xl border border-teal-200 bg-gradient-to-b from-teal-50 via-cyan-50/40 to-white p-6 shadow-sm">
          <div className="space-y-3">
            <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-600 text-white shadow-sm">
              <svg viewBox="0 0 24 24" fill="none" className="h-6 w-6" aria-hidden="true">
                <path
                  d="M4 17l5.5-5.5 4 3.5L20 7m0 0h-5m5 0v5"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <h3 className={elderMode ? 'text-2xl font-bold text-slate-950' : 'text-xl font-bold text-slate-900'}>
              {t('history.saferTitle')}
            </h3>
            <p className={bodyCls}>{t('history.saferDesc')}</p>
          </div>
          <div className="mt-6 rounded-xl border border-teal-200 bg-white/90 p-3.5">
            <div className={headCls}>{t('overview.safetyScore')}</div>
            <div className="mt-1 text-2xl font-bold text-teal-700">{overview.safety_score}/100</div>
          </div>
        </div>
      </div>
    </div>
  );
}
