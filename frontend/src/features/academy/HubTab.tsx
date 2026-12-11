import { useTranslation } from 'react-i18next';
import { Badge, Card, useElderMode } from '../../shared';
import type { HubResponse } from './types';

export function HubTab({ hub }: { hub: HubResponse }) {
  const { t } = useTranslation('academy');
  const { elderMode } = useElderMode();

  const h2Cls = elderMode ? 'text-2xl font-bold text-slate-950' : 'text-xl font-bold text-slate-900';
  const h3Cls = elderMode ? 'text-xl font-bold text-slate-950' : 'text-lg font-semibold text-slate-900';
  const bodyCls = elderMode ? 'text-base leading-relaxed text-slate-900' : 'text-sm leading-relaxed text-slate-700';
  const metaCls = elderMode ? 'text-base font-semibold text-slate-800' : 'text-xs font-medium text-slate-500';

  const cueMap = Object.fromEntries(hub.cues_catalog.map((c) => [c.id, c.label]));

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h2 className={h2Cls}>{t('hub.patternsTitle')}</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {hub.patterns.map((pattern) => (
            <Card key={pattern.id} className="space-y-3 border-slate-200 hover:border-teal-300 transition">
              <h3 className={h3Cls}>{pattern.title}</h3>
              <p className={bodyCls}>{pattern.summary}</p>
              <div className="flex flex-wrap gap-1.5">
                {pattern.cues.map((cue) => (
                  <Badge
                    key={cue}
                    className={`border border-rose-200 bg-rose-50 text-rose-900 ${
                      elderMode ? 'text-base' : ''
                    }`}
                  >
                    {cueMap[cue] ?? cue}
                  </Badge>
                ))}
              </div>
              <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3.5">
                <div
                  className={`font-bold text-teal-950 ${
                    elderMode ? 'text-base' : 'text-xs uppercase tracking-wide'
                  }`}
                >
                  {t('hub.whatToDo')}
                </div>
                <p className={`mt-1 text-teal-950 ${bodyCls}`}>{pattern.what_to_do}</p>
              </div>
            </Card>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className={h2Cls}>{t('hub.portalsTitle')}</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {hub.portals.map((portal) => (
            <Card key={portal.id} className="flex flex-col justify-between space-y-3">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <h3 className={h3Cls}>{portal.name}</h3>
                  <Badge className={`border border-emerald-300 bg-emerald-100 text-emerald-900 ${elderMode ? 'text-base' : ''}`}>
                    {t('hub.officialBadge')}
                  </Badge>
                </div>
                <p className={bodyCls}>{portal.description}</p>
                <p className={metaCls}>
                  {t('hub.sourceLabel')}: {portal.source}
                </p>
              </div>
              <a
                href={portal.url}
                target={portal.url.startsWith('http') ? '_blank' : undefined}
                rel={portal.url.startsWith('http') ? 'noreferrer' : undefined}
                className={`inline-flex items-center justify-center rounded-xl border border-teal-300 bg-teal-50 px-4 py-2.5 font-semibold text-teal-900 hover:bg-teal-100 ${
                  elderMode ? 'text-base min-h-[48px]' : 'text-sm'
                }`}
              >
                {portal.display_url} →
              </a>
            </Card>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className={h2Cls}>{t('hub.glossaryTitle')}</h2>
        <Card>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {hub.cues_catalog.map((cue) => (
              <div key={cue.id} className="space-y-1 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className={`font-bold text-slate-900 ${elderMode ? 'text-base' : 'text-sm'}`}>
                    {cue.label}
                  </span>
                  <Badge className={`bg-teal-100 text-teal-900 ${elderMode ? 'text-base' : ''}`}>
                    Stage {cue.stage}
                  </Badge>
                </div>
                <p className={bodyCls}>{cue.description}</p>
              </div>
            ))}
          </div>
        </Card>
      </section>
    </div>
  );
}
