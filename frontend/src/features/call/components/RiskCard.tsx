import { useTranslation } from 'react-i18next';
import type { RiskLevel, RiskUpdateEvent } from '../../../shared';

const LEVEL_STYLES: Record<RiskLevel, { badge: string; border: string; bg: string }> = {
  low: {
    badge: 'bg-[#EAF4EA] text-tv-green border border-[#CBE5CB]',
    border: 'border-tv-border',
    bg: 'bg-tv-card',
  },
  caution: {
    badge: 'bg-amber-50 text-amber-900 border border-tv-amber/60',
    border: 'border-tv-amber/60',
    bg: 'bg-[#FFFDF5]',
  },
  high: {
    badge: 'bg-[#FFF1EE] text-tv-red border border-[#FAD4CC]',
    border: 'border-[#F5B5A8]',
    bg: 'bg-[#FFF9F7]',
  },
  critical: {
    badge: 'bg-tv-red text-white border border-tv-red',
    border: 'border-tv-red',
    bg: 'bg-[#FEF2F2]',
  },
};

export function RiskCard({
  risk,
  mode = 'live',
}: {
  risk: RiskUpdateEvent | null;
  mode?: 'live' | 'quick' | 'scenario';
}) {
  const { t } = useTranslation('call');

  const level: RiskLevel = risk?.level ?? 'low';
  const confidence = risk?.confidence ?? 0.3;
  const style = LEVEL_STYLES[level];

  const levelLabel =
    level === 'low' && confidence < 0.5
      ? t('risk.lowLimited')
      : t(`risk.${level}`);

  const stageIndex = risk?.stage?.index ?? 0;
  const stageTotal = risk?.stage?.total ?? 4;
  const scriptName = risk?.stage?.script;

  return (
    <section
      className={`tv-card rounded-2xl border p-5 shadow-card space-y-4 ${style.border} ${style.bg}`}
      aria-live="polite"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
            {t('risk.heading')}
          </p>
          <h2 className="text-xl font-extrabold text-tv-navy">
            {t(`risk.headline.${level}`)}
          </h2>
        </div>
        <span className={`inline-flex items-center rounded-full px-3.5 py-1.5 text-sm font-bold ${style.badge}`}>
          {levelLabel}
        </span>
      </div>

      {/* Plain-language reasons (no raw scores/confidence numbers) */}
      <div className="space-y-2">
        <p className="text-sm font-bold text-tv-navy">{t('risk.whatWeNotice')}</p>
        {risk && risk.reasons.length > 0 ? (
          <ul className="space-y-2">
            {risk.reasons.map((reason) => (
              <li
                key={reason.code}
                className="flex items-start gap-2.5 rounded-xl border border-tv-border bg-white px-3.5 py-2.5 text-sm font-medium text-tv-navy"
              >
                <span
                  aria-hidden="true"
                  className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${
                    level === 'low'
                      ? 'bg-tv-teal'
                      : level === 'caution'
                        ? 'bg-tv-amber'
                        : 'bg-tv-red'
                  }`}
                />
                <span>
                  {t(`reasons.${reason.code}`, {
                    defaultValue: t(reason.text_key, { defaultValue: reason.code }),
                  })}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl border border-tv-border bg-white px-3.5 py-2.5 text-sm text-slate-600">
            {mode === 'quick' ? t('risk.quickNoSigns') : t('risk.listeningStill')}
          </p>
        )}
      </div>

      {/* 4-segment Script-Stage progress bar */}
      <div className="space-y-2 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-600">
          <span>{t('stage.progress', { index: stageIndex, total: stageTotal })}</span>
          {scriptName && (
            <span className="rounded-full bg-tv-soft px-2.5 py-0.5 text-tv-navy">
              {t(`scripts.${scriptName}`, { defaultValue: scriptName })}
            </span>
          )}
        </div>
        <div className="grid grid-cols-4 gap-2" role="progressbar" aria-valuenow={stageIndex} aria-valuemin={0} aria-valuemax={stageTotal}>
          {Array.from({ length: stageTotal }).map((_, idx) => {
            const filled = idx < stageIndex;
            const barColor = !filled
              ? 'bg-slate-200'
              : level === 'high' || level === 'critical'
                ? 'bg-tv-red'
                : level === 'caution'
                  ? 'bg-tv-amber'
                  : 'bg-tv-teal';
            return <div key={idx} className={`h-2.5 rounded-full transition-colors ${barColor}`} />;
          })}
        </div>
      </div>
    </section>
  );
}
