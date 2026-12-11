import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Card, useElderMode } from '../../shared';
import { AcademyOverviewBar } from './AcademyOverviewBar';
import { DrillsTab } from './DrillsTab';
import { HubTab } from './HubTab';
import { QuizTab } from './QuizTab';
import { RightsTab } from './RightsTab';
import { academyApi } from './api';
import type {
  AcademyOverview,
  AcademyTab,
  DrillsListResponse,
  HubResponse,
  RightsResponse,
} from './types';

export function AcademyPage() {
  const { t, i18n } = useTranslation('academy');
  const { elderMode } = useElderMode();

  const [activeTab, setActiveTab] = useState<AcademyTab>('drills');
  const [overview, setOverview] = useState<AcademyOverview | null>(null);
  const [drillsData, setDrillsData] = useState<DrillsListResponse | null>(null);
  const [hubData, setHubData] = useState<HubResponse | null>(null);
  const [rightsData, setRightsData] = useState<RightsResponse | null>(null);
  const [autoLaunchDrillId, setAutoLaunchDrillId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadAll = async (lang: string) => {
    setErrorMsg(null);
    try {
      const [ov, dr, hub, ri] = await Promise.all([
        academyApi.getOverview(lang),
        academyApi.getDrills(lang),
        academyApi.getHub(lang),
        academyApi.getRights(lang),
      ]);
      setOverview(ov);
      setDrillsData(dr);
      setHubData(hub);
      setRightsData(ri);
    } catch {
      setErrorMsg(t('common.error'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll(i18n.language);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i18n.language]);

  const handleStartRecommended = () => {
    if (!overview) return;
    setActiveTab('drills');
    setAutoLaunchDrillId(overview.next_drill.drill_id);
  };

  const handleReset = async () => {
    await academyApi.resetProgress();
    await loadAll(i18n.language);
  };

  const tabs: { id: AcademyTab; label: string }[] = [
    { id: 'drills', label: t('tabs.drills') },
    { id: 'quiz', label: t('tabs.quiz') },
    { id: 'hub', label: t('tabs.hub') },
    { id: 'rights', label: t('tabs.rights') },
  ];

  const bodyCls = elderMode ? 'text-base leading-relaxed' : 'text-sm';

  if (loading && !overview) {
    return <Card className={bodyCls}>{t('common.loading')}</Card>;
  }

  if (errorMsg || !overview || !drillsData || !hubData || !rightsData) {
    return (
      <Card className={`border-red-300 bg-red-50 text-red-900 ${bodyCls}`}>
        {errorMsg ?? t('common.error')}
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <AcademyOverviewBar
        overview={overview}
        onStartRecommended={handleStartRecommended}
        onReset={() => void handleReset()}
      />

      <div
        role="tablist"
        aria-label="Academy sections"
        className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm"
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              type="button"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-xl px-4 py-2.5 font-semibold transition ${
                active
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-700 hover:bg-slate-100'
              } ${elderMode ? 'text-base min-h-[48px]' : 'text-sm'}`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === 'drills' ? (
        <DrillsTab
          data={drillsData}
          autoLaunchDrillId={autoLaunchDrillId}
          onAutoLaunchHandled={() => setAutoLaunchDrillId(null)}
          onDrillCompleted={() => void loadAll(i18n.language)}
        />
      ) : null}

      {activeTab === 'quiz' ? (
        <QuizTab onCompleted={() => void loadAll(i18n.language)} />
      ) : null}

      {activeTab === 'hub' ? <HubTab hub={hubData} /> : null}

      {activeTab === 'rights' ? <RightsTab rights={rightsData} /> : null}
    </div>
  );
}
