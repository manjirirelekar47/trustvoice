import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useElderMode } from '../../shared';
import { RightsTab } from './RightsTab';
import { academyApi } from './api';
import type { HubResponse, RightsResponse } from './types';

export function HelpPage() {
  const { t, i18n } = useTranslation('academy');
  const { elderMode } = useElderMode();

  const [rights, setRights] = useState<RightsResponse | null>(null);
  const [hub, setHub] = useState<HubResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([academyApi.getRights(i18n.language), academyApi.getHub(i18n.language)])
      .then(([ri, hb]) => {
        if (!active) return;
        setRights(ri);
        setHub(hb);
      })
      .catch(() => {
        if (!active) return;
        setError(t('common.error'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [i18n.language, t]);

  const bodyCls = elderMode ? 'text-base leading-relaxed' : 'text-sm';

  if (loading && !rights) {
    return (
      <div className={`mx-auto max-w-4xl rounded-3xl border border-[#E5E7EB] bg-white p-6 text-[#0C2D57] ${bodyCls}`}>
        {t('common.loading')}
      </div>
    );
  }

  if (error || !rights || !hub) {
    return (
      <div className={`mx-auto max-w-4xl rounded-3xl border border-[#E53935]/40 bg-[#FEE2E2] p-6 text-[#991B1B] ${bodyCls}`}>
        {error ?? t('common.error')}
      </div>
    );
  }

  return (
    <div id="emergency-1930" className="mx-auto max-w-4xl space-y-6">
      <div className="tv-card flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[#E5E7EB] bg-white p-5 shadow-sm">
        <div>
          <h1 className={elderMode ? 'text-2xl font-extrabold text-[#0C2D57]' : 'text-xl font-extrabold text-[#0C2D57]'}>
            {t('rights.heading')}
          </h1>
          <p className={`${bodyCls} text-[#0C2D57]/75`}>{t('subtitle')}</p>
        </div>
        <Link
          to="/academy"
          className={`rounded-xl border border-[#00A99D] bg-[#DFF7F4] px-4 py-2.5 font-bold text-[#0C2D57] hover:bg-[#c8f0eb] ${
            elderMode ? 'text-base min-h-[48px] inline-flex items-center' : 'text-sm'
          }`}
        >
          {t('tabs.drills')} →
        </Link>
      </div>

      <RightsTab rights={rights} />

      {/* Verified Government Portals from offline Hub */}
      <section className="space-y-3">
        <h2 className={elderMode ? 'text-2xl font-bold text-[#0C2D57]' : 'text-xl font-bold text-[#0C2D57]'}>
          {t('hub.portalsTitle')}
        </h2>
        <div className="grid gap-4 md:grid-cols-2">
          {hub.portals.map((portal) => (
            <div
              key={portal.id}
              className="tv-card flex flex-col justify-between space-y-3 rounded-3xl border border-[#E5E7EB] bg-white p-5 shadow-sm"
            >
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <h3 className={elderMode ? 'text-lg font-bold text-[#0C2D57]' : 'text-base font-bold text-[#0C2D57]'}>
                    {portal.name}
                  </h3>
                  <span className={`rounded-full bg-[#E8F6EE] px-2.5 py-0.5 font-bold text-[#1E7A4B] ${elderMode ? 'text-base' : 'text-xs'}`}>
                    {t('hub.officialBadge')}
                  </span>
                </div>
                <p className={`${bodyCls} text-[#0C2D57]/80`}>{portal.description}</p>
                <p className={`${elderMode ? 'text-base' : 'text-xs'} text-[#0C2D57]/65`}>
                  {t('hub.sourceLabel')}: {portal.source}
                </p>
              </div>
              <a
                href={portal.url}
                target={portal.url.startsWith('http') ? '_blank' : undefined}
                rel={portal.url.startsWith('http') ? 'noreferrer' : undefined}
                className={`inline-flex items-center justify-center rounded-xl border border-[#00A99D] bg-[#DFF7F4] px-4 py-2.5 font-bold text-[#0C2D57] hover:bg-[#c8f0eb] ${
                  elderMode ? 'text-base min-h-[48px]' : 'text-sm'
                }`}
              >
                {portal.display_url} →
              </a>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
