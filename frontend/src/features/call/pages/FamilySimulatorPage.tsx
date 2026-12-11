import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { apiClient } from '../../../shared';

interface PendingPrompt {
  hold_id: string;
  contact_id: string;
  contact_name: string;
  text: string;
  yes_token: string | null;
  no_token: string | null;
  expires_at: number;
}

export function FamilySimulatorPage() {
  const { t } = useTranslation('call');
  const [prompts, setPrompts] = useState<PendingPrompt[]>([]);
  const [submitting, setSubmitting] = useState<string | null>(null);
  const [lastActionMsg, setLastActionMsg] = useState<string | null>(null);
  const [demoAllowed, setDemoAllowed] = useState<boolean | null>(null);

  const fetchPending = useCallback(async () => {
    try {
      const items = await apiClient.get<PendingPrompt[]>('/api/core/family/pending');
      setPrompts(items);
    } catch {
      // Keep current list on transient network or 403 error
    }
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const health = await apiClient.get<{ demo?: boolean }>('/api/core/health');
        if (active) setDemoAllowed(Boolean(health.demo));
      } catch {
        if (active) setDemoAllowed(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (demoAllowed !== true) return undefined;
    void fetchPending();
    const timer = window.setInterval(() => void fetchPending(), 2000);
    return () => window.clearInterval(timer);
  }, [demoAllowed, fetchPending]);

  if (demoAllowed === false) {
    return (
      <div
        data-testid="family-sim-disabled"
        className="mx-auto max-w-xl rounded-2xl border border-tv-border bg-tv-card p-6 text-center shadow-card space-y-3"
      >
        <h1 className="text-xl font-extrabold text-tv-navy">{t('familySim.disabledTitle')}</h1>
        <p className="text-sm text-slate-600">{t('familySim.disabledBody')}</p>
        <Link
          to="/circle"
          className="inline-flex min-h-[44px] items-center rounded-xl bg-tv-teal px-4 py-2 text-sm font-bold text-white"
        >
          {t('familySim.manageCircle')}
        </Link>
      </div>
    );
  }

  const sendReply = async (token: string | null, label: 'yes' | 'no') => {
    if (!token) return;
    setSubmitting(token);
    try {
      await apiClient.post('/api/core/family/reply', { token });
      setLastActionMsg(label === 'yes' ? t('familySim.sentYes') : t('familySim.sentNo'));
      await fetchPending();
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-block rounded-full border border-tv-amber/60 bg-amber-50 px-3 py-0.5 text-xs font-bold text-amber-900">
            {t('familySim.badge')}
          </span>
          <h1 className="mt-1.5 text-2xl font-extrabold text-tv-navy">{t('familySim.title')}</h1>
          <p className="text-sm text-slate-600">{t('familySim.subtitle')}</p>
        </div>
        <Link
          to="/circle"
          className="inline-flex min-h-[44px] items-center rounded-xl border border-tv-border bg-tv-card px-4 py-2 text-sm font-bold text-tv-navy hover:bg-tv-soft"
        >
          {t('familySim.manageCircle')}
        </Link>
      </div>

      {lastActionMsg && (
        <div className="rounded-xl border border-[#CBE5CB] bg-[#EAF4EA] px-4 py-3 text-sm font-bold text-tv-green">
          {lastActionMsg}
        </div>
      )}

      {prompts.length === 0 ? (
        <section className="rounded-2xl border border-tv-border bg-tv-card p-6 text-center shadow-card space-y-3">
          <p className="text-base font-bold text-tv-navy">{t('familySim.emptyTitle')}</p>
          <p className="text-sm text-slate-600">{t('familySim.emptyBody')}</p>
          <button
            type="button"
            onClick={() => void fetchPending()}
            className="min-h-[44px] rounded-xl border border-tv-border bg-tv-soft px-4 py-2 text-sm font-bold text-tv-navy"
          >
            {t('actions.refresh')}
          </button>
        </section>
      ) : (
        <div className="space-y-4">
          {prompts.map((item) => (
            <section
              key={`${item.hold_id}-${item.contact_id}`}
              data-testid="family-sim-prompt"
              className="rounded-2xl border border-tv-border bg-tv-card p-5 shadow-card space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-extrabold text-tv-teal">
                  {t('familySim.forContact', { name: item.contact_name })}
                </span>
                <span className="text-xs font-semibold text-slate-500">
                  {t('familySim.oneTimePrompt')}
                </span>
              </div>

              <p className="rounded-2xl bg-tv-soft/80 p-4 text-lg font-extrabold text-tv-navy">
                {t('familySim.promptText')}
              </p>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  data-testid="sim-yes-btn"
                  disabled={!item.yes_token || submitting !== null}
                  onClick={() => void sendReply(item.yes_token, 'yes')}
                  className="min-h-[56px] rounded-2xl bg-tv-green px-5 py-3.5 text-base font-extrabold text-white shadow-sm transition hover:bg-green-800 disabled:opacity-50"
                >
                  {t('familySim.yesBtn')}
                </button>
                <button
                  type="button"
                  data-testid="sim-no-btn"
                  disabled={!item.no_token || submitting !== null}
                  onClick={() => void sendReply(item.no_token, 'no')}
                  className="min-h-[56px] rounded-2xl bg-tv-red px-5 py-3.5 text-base font-extrabold text-white shadow-sm transition hover:bg-red-700 disabled:opacity-50"
                >
                  {t('familySim.noBtn')}
                </button>
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
