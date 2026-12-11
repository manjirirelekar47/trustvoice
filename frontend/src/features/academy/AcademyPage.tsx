import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Card, useElderMode } from '../../shared';
import {
  BookCompassIcon,
  ChartHistoryIcon,
  GradCapIcon,
  HomeIcon,
  PhoneShieldIcon,
  ScaleLawIcon,
  ShieldCheckIcon,
} from './AcademyIcons';
import { DashboardTab } from './DashboardTab';
import { DrillsTab } from './DrillsTab';
import { HistoryTab } from './HistoryTab';
import { HubTab } from './HubTab';
import { QuizTab } from './QuizTab';
import { RightsTab } from './RightsTab';
import { academyApi } from './api';
import trustVoiceLogo from './assets/trustvoice-logo.jpg';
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

  const [activeTab, setActiveTab] = useState<AcademyTab>('dashboard');
  const [channelFilter, setChannelFilter] = useState<'all' | 'call' | 'sms'>('all');
  const [overview, setOverview] = useState<AcademyOverview | null>(null);
  const [drillsData, setDrillsData] = useState<DrillsListResponse | null>(null);
  const [hubData, setHubData] = useState<HubResponse | null>(null);
  const [rightsData, setRightsData] = useState<RightsResponse | null>(null);
  const [autoLaunchDrillId, setAutoLaunchDrillId] = useState<string | null>(null);
  const [confirmingReset, setConfirmingReset] = useState(false);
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
    setChannelFilter('all');
    setActiveTab('drills');
    setAutoLaunchDrillId(overview.next_drill.drill_id);
  };

  const handleLaunchChannelDrill = (channel: 'call' | 'sms') => {
    setChannelFilter(channel);
    setActiveTab('drills');
  };

  const handleReset = async () => {
    await academyApi.resetProgress();
    setConfirmingReset(false);
    await loadAll(i18n.language);
  };

  const navItems: { id: AcademyTab; label: string; icon: React.ReactNode }[] = [
    { id: 'dashboard', label: t('tabs.dashboard'), icon: <HomeIcon /> },
    { id: 'drills', label: t('tabs.drills'), icon: <PhoneShieldIcon /> },
    { id: 'quiz', label: t('tabs.quiz'), icon: <GradCapIcon /> },
    { id: 'hub', label: t('tabs.hub'), icon: <BookCompassIcon /> },
    { id: 'rights', label: t('tabs.rights'), icon: <ScaleLawIcon /> },
    { id: 'history', label: t('tabs.history'), icon: <ChartHistoryIcon /> },
  ];

  const bodyCls = elderMode ? 'text-base leading-relaxed' : 'text-sm';

  if (loading && !overview) {
    return <Card className={bodyCls}>{t('common.loading')}</Card>;
  }

  if (errorMsg || !overview || !drillsData || !hubData || !rightsData) {
    return (
      <Card className={`border-[#E53935]/40 bg-[#FEE2E2] text-[#991B1B] ${bodyCls}`}>
        {errorMsg ?? t('common.error')}
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      {/* Left Sidebar Navigation */}
      <aside className="tv-card w-full shrink-0 space-y-4 rounded-3xl border border-[#E5E7EB] bg-white p-4 shadow-sm lg:sticky lg:top-20 lg:w-64">
        <div className="space-y-2.5 border-b border-[#E5E7EB] pb-3.5">
          <div className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-white px-3 py-2">
            <img
              src={trustVoiceLogo}
              alt="TrustVoice — Detect, Prevent, Stay Safe"
              className="h-auto w-full object-contain"
            />
          </div>
          <div className="flex items-center justify-between px-1">
            <span className={`font-extrabold text-[#0C2D57] ${elderMode ? 'text-base' : 'text-xs'}`}>
              {t('title')}
            </span>
            <span className={`rounded-full bg-[#DFF7F4] px-2.5 py-0.5 font-bold text-[#0C2D57] ${elderMode ? 'text-base' : 'text-[11px]'}`}>
              {t('overview.levelLabel', { level: overview.recommended_difficulty })}
            </span>
          </div>
        </div>

        <nav
          aria-label="Academy sections"
          className="flex flex-wrap gap-1.5 lg:flex-col"
        >
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  if (item.id === 'drills') {
                    setChannelFilter('all');
                  }
                  setActiveTab(item.id);
                }}
                className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-left font-bold transition ${
                  active
                    ? 'bg-[#00A99D] text-white shadow-sm'
                    : 'text-[#0C2D57] hover:bg-[#DFF7F4]/60'
                } ${elderMode ? 'text-base min-h-[48px]' : 'text-sm'}`}
              >
                <span className={active ? 'text-white' : 'text-[#00A99D]'}>{item.icon}</span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Bottom tagline card */}
        <div className="rounded-2xl border border-[#00A99D]/25 bg-[#DFF7F4]/70 p-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-[#1E7A4B] shadow-sm">
              <ShieldCheckIcon className="h-5 w-5" />
            </div>
            <div>
              <div className={`font-bold text-[#0C2D57] ${elderMode ? 'text-base' : 'text-xs'}`}>
                {t('sidebar.tagline')}
              </div>
              <div className={elderMode ? 'text-base text-[#0C2D57]/80' : 'text-[11px] text-[#0C2D57]/75'}>
                {t('sidebar.subtag')}
              </div>
            </div>
          </div>
          {overview.drill_runs_count > 0 || overview.quiz_attempts_count > 0 ? (
            confirmingReset ? (
              <div className="mt-3 space-y-2 rounded-xl border border-[#E53935]/40 bg-white p-2.5">
                <p className={`font-semibold text-[#0C2D57] ${elderMode ? 'text-base' : 'text-xs'}`}>
                  {t('overview.confirmResetPrompt')}
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleReset()}
                    className={`flex-1 rounded-lg bg-[#E53935] px-2.5 py-1.5 font-bold text-white hover:bg-[#C62828] ${
                      elderMode ? 'text-base min-h-[44px]' : 'text-xs'
                    }`}
                  >
                    {t('overview.confirmResetYes')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmingReset(false)}
                    className={`flex-1 rounded-lg border border-[#E5E7EB] bg-[#FFF7EC] px-2.5 py-1.5 font-bold text-[#0C2D57] hover:bg-white ${
                      elderMode ? 'text-base min-h-[44px]' : 'text-xs'
                    }`}
                  >
                    {t('overview.confirmResetCancel')}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmingReset(true)}
                className={`mt-3 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 font-bold text-[#0C2D57] hover:bg-[#FFF7EC] ${
                  elderMode ? 'text-base min-h-[44px]' : 'text-xs'
                }`}
              >
                {t('overview.resetProgress')}
              </button>
            )
          ) : null}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="min-w-0 flex-1">
        {activeTab === 'dashboard' ? (
          <DashboardTab
            overview={overview}
            onNavigate={setActiveTab}
            onStartRecommended={handleStartRecommended}
            onLaunchChannelDrill={handleLaunchChannelDrill}
          />
        ) : null}

        {activeTab === 'drills' ? (
          <DrillsTab
            data={drillsData}
            autoLaunchDrillId={autoLaunchDrillId}
            channelFilter={channelFilter}
            onChannelFilterChange={setChannelFilter}
            onAutoLaunchHandled={() => setAutoLaunchDrillId(null)}
            onDrillCompleted={() => void loadAll(i18n.language)}
          />
        ) : null}

        {activeTab === 'quiz' ? (
          <QuizTab onCompleted={() => void loadAll(i18n.language)} />
        ) : null}

        {activeTab === 'hub' ? <HubTab hub={hubData} /> : null}

        {activeTab === 'rights' ? <RightsTab rights={rightsData} /> : null}

        {activeTab === 'history' ? (
          <HistoryTab overview={overview} drills={drillsData.drills} />
        ) : null}
      </div>
    </div>
  );
}
