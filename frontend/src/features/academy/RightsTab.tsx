import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Card, useElderMode } from '../../shared';
import type { RightsResponse } from './types';

export function RightsTab({ rights }: { rights: RightsResponse }) {
  const { t } = useTranslation('academy');
  const { elderMode } = useElderMode();
  const [checkedItems, setCheckedItems] = useState<Record<number, boolean>>({});

  const h2Cls = elderMode ? 'text-2xl font-bold text-slate-950' : 'text-xl font-bold text-slate-900';
  const h3Cls = elderMode ? 'text-xl font-bold text-slate-950' : 'text-lg font-semibold text-slate-900';
  const bodyCls = elderMode ? 'text-base leading-relaxed text-slate-900' : 'text-sm leading-relaxed text-slate-700';
  const metaCls = elderMode ? 'text-base font-medium text-slate-800' : 'text-xs font-medium text-slate-500';

  const toggleItem = (idx: number) => {
    setCheckedItems((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  return (
    <div className="space-y-6">
      <Card className="space-y-4 border-rose-300 bg-gradient-to-br from-rose-50 via-white to-amber-50/50">
        <div className="space-y-2">
          <h2 className={h2Cls}>{rights.guide_1930.title}</h2>
          <p className={bodyCls}>{rights.guide_1930.intro}</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <a
            href={`tel:${rights.guide_1930.helpline}`}
            className={`inline-flex items-center justify-center rounded-xl bg-red-600 px-5 py-3 font-bold text-white shadow-sm hover:bg-red-700 ${
              elderMode ? 'text-lg min-h-[52px]' : 'text-sm'
            }`}
          >
            {t('rights.call1930Btn')}
          </a>
          <a
            href={rights.guide_1930.portal_url}
            target="_blank"
            rel="noreferrer"
            className={`inline-flex items-center justify-center rounded-xl border border-teal-300 bg-white px-4 py-3 font-semibold text-teal-900 hover:bg-teal-50 ${
              elderMode ? 'text-base min-h-[48px]' : 'text-sm'
            }`}
          >
            {t('rights.reportOnlineBtn')}
          </a>
          <a
            href={rights.guide_1930.chakshu_url}
            target="_blank"
            rel="noreferrer"
            className={`inline-flex items-center justify-center rounded-xl border border-teal-300 bg-white px-4 py-3 font-semibold text-teal-900 hover:bg-teal-50 ${
              elderMode ? 'text-base min-h-[48px]' : 'text-sm'
            }`}
          >
            {t('rights.chakshuBtn')}
          </a>
        </div>
      </Card>

      <section className="space-y-3">
        <h2 className={h2Cls}>{t('rights.stepsTitle')}</h2>
        <div className="grid gap-3 md:grid-cols-2">
          {rights.guide_1930.steps.map((step) => (
            <Card key={step.step} className="space-y-2 border-slate-200 hover:border-teal-300 transition">
              <div className="flex items-center gap-2.5">
                <Badge className={`bg-teal-100 text-teal-900 ${elderMode ? 'text-base' : ''}`}>
                  #{step.step}
                </Badge>
                <h3 className={h3Cls}>{step.title}</h3>
              </div>
              <p className={bodyCls}>{step.detail}</p>
            </Card>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className={h2Cls}>{t('rights.checklistTitle')}</h2>
        <Card className="space-y-2">
          {rights.guide_1930.checklist.map((item, idx) => (
            <label
              key={item}
              className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3 hover:border-teal-300 hover:bg-teal-50/40"
            >
              <input
                type="checkbox"
                checked={Boolean(checkedItems[idx])}
                onChange={() => toggleItem(idx)}
                className="mt-1 h-5 w-5 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
              />
              <span className={`${bodyCls} ${checkedItems[idx] ? 'line-through opacity-70' : ''}`}>
                {item}
              </span>
            </label>
          ))}
        </Card>
      </section>

      <section className="space-y-3">
        <h2 className={h2Cls}>{t('rights.lawsTitle')}</h2>
        <div className="space-y-4">
          {rights.laws.map((law) => (
            <Card key={law.id} className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className={metaCls}>{law.act}</div>
                  <h3 className={h3Cls}>
                    {law.section}: {law.title}
                  </h3>
                </div>
                <Badge className={`border border-amber-300 bg-amber-100 text-amber-950 ${elderMode ? 'text-base' : ''}`}>
                  {t('rights.punishment')}: {law.punishment_summary}
                </Badge>
              </div>

              <div className="space-y-1 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className={`font-bold text-slate-900 ${elderMode ? 'text-base' : 'text-xs uppercase tracking-wide'}`}>
                  {t('rights.statutoryText')}
                </div>
                <blockquote className={`italic text-slate-900 ${bodyCls}`}>
                  “{law.statutory_text}”
                </blockquote>
              </div>

              <div className="space-y-1">
                <div className={`font-bold text-teal-900 ${elderMode ? 'text-base' : 'text-xs uppercase tracking-wide'}`}>
                  {t('rights.plainSummary')}
                </div>
                <p className={bodyCls}>{law.plain_summary}</p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
                <span className={metaCls}>{law.source_label}</span>
                <a
                  href={law.source_url}
                  target="_blank"
                  rel="noreferrer"
                  className={`font-semibold text-teal-700 underline hover:text-teal-900 ${
                    elderMode ? 'text-base' : 'text-sm'
                  }`}
                >
                  {t('rights.viewSource')} →
                </a>
              </div>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
