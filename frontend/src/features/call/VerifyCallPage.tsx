import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { apiClient, useElderMode } from '../../shared';
import { useCallStore } from './callStore';
import { liveSessionManager } from './liveSessionManager';

interface FamilyPendingPrompt {
  hold_id: string;
  contact_id: string;
  contact_name: string;
  text: string;
  yes_token: string | null;
  no_token: string | null;
  expires_at: number;
}

export function VerifyCallPage() {
  const { t } = useTranslation('call');
  const { elderMode } = useElderMode();
  const navigate = useNavigate();

  const {
    contacts,
    assessment,
    holdState,
    codewordResult,
    sessionId,
    wsConnected,
    systemModes,
    syncCircleFromBackend,
  } = useCallStore();

  const [attempt, setAttempt] = useState('');
  const [submittingCode, setSubmittingCode] = useState(false);
  const [pendingPrompts, setPendingPrompts] = useState<FamilyPendingPrompt[]>([]);
  const [secondsLeft, setSecondsLeft] = useState(20);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const primaryContact = contacts[0] ?? {
    id: 'default',
    name: holdState.contactCurrent || 'Rohan',
    relation: 'Family',
    handle: 'Local simulator',
    verified: true,
  };

  useEffect(() => {
    void syncCircleFromBackend();
  }, [syncCircleFromBackend]);

  // Poll pending Trusted Circle tokens when hold is awaiting_circle
  useEffect(() => {
    let active = true;
    const loadPending = async () => {
      try {
        const list = await apiClient.get<FamilyPendingPrompt[]>('/api/core/family/pending');
        if (active) setPendingPrompts(list);
      } catch {
        // ignore
      }
    };
    if (holdState.status === 'awaiting_circle') {
      void loadPending();
      const pollId = window.setInterval(() => void loadPending(), 1500);
      return () => {
        active = false;
        window.clearInterval(pollId);
      };
    }
    setPendingPrompts([]);
    return () => {
      active = false;
    };
  }, [holdState.status]);

  // Countdown from backend deadlineTs when awaiting_circle
  useEffect(() => {
    if (holdState.status !== 'awaiting_circle') return;
    const updateClock = () => {
      if (holdState.deadlineTs) {
        const rem = Math.max(0, holdState.deadlineTs - Math.floor(Date.now() / 1000));
        setSecondsLeft(rem);
      } else {
        setSecondsLeft((s) => Math.max(0, s - 1));
      }
    };
    updateClock();
    const id = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(id);
  }, [holdState.status, holdState.deadlineTs]);

  const handleCheckCode = () => {
    if (!attempt.trim()) return;
    setVerifyError(null);
    const sent = liveSessionManager.submitCodeword({ answer_text: attempt.trim(), refused: false });
    if (!sent) {
      setVerifyError('No active Safety Hold WebSocket session. Start Live Check or Quick Check first.');
      return;
    }
    setSubmittingCode(true);
    window.setTimeout(() => setSubmittingCode(false), 600);
  };

  const handleRefused = () => {
    setVerifyError(null);
    const sent = liveSessionManager.submitCodeword({ refused: true });
    if (!sent) {
      setVerifyError('No active Safety Hold WebSocket session. Start Live Check or Quick Check first.');
    }
  };

  const handleFamilySimReply = async (action: 'yes' | 'no') => {
    setVerifyError(null);
    const prompt = pendingPrompts[0];
    if (!prompt) {
      setVerifyError('Waiting for backend Trusted Circle prompt token...');
      return;
    }
    const token = action === 'yes' ? prompt.yes_token : prompt.no_token;
    if (!token) return;
    try {
      await apiClient.post('/api/core/family/reply', { token });
      const updated = await apiClient.get<FamilyPendingPrompt[]>('/api/core/family/pending');
      setPendingPrompts(updated);
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Failed to deliver Trusted Circle reply');
    }
  };

  const bodyCls = elderMode ? 'text-base leading-relaxed' : 'text-sm';
  const metaCls = elderMode ? 'text-base' : 'text-xs';

  const codeStateBanner = (() => {
    if (holdState.status === 'released' && codewordResult === 'match') {
      return { cls: 'border-[#1E7A4B]/30 bg-[#E8F6EE] text-[#1E7A4B]', text: `✓ ${t('verify.codeMatch')}` };
    }
    if (codewordResult === 'match' && holdState.status === 'awaiting_circle') {
      return { cls: 'border-[#F59E0B]/40 bg-[#FEF3C7] text-[#92400E]', text: t('verify.codeMatchCritical') };
    }
    if (codewordResult === 'mismatch') {
      return { cls: 'border-[#E53935]/40 bg-[#FEE2E2] text-[#991B1B]', text: t('verify.codeMismatch') };
    }
    if (codewordResult === 'refused') {
      return { cls: 'border-[#E53935]/40 bg-[#FEE2E2] text-[#991B1B]', text: t('verify.codeRefused') };
    }
    return null;
  })();

  const activeContactName = holdState.contactCurrent || pendingPrompts[0]?.contact_name || primaryContact.name;
  const isScamConfirmed =
    holdState.status === 'confirmed_scam' ||
    holdState.status === 'held_no_reply' ||
    holdState.status === 'cooling_off' ||
    holdState.status === 'handover';

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {/* Header */}
      <div className="tv-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5E7EB] bg-white px-4 py-3.5 shadow-sm">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#E5E7EB] bg-[#FFF7EC] font-bold text-[#0C2D57] hover:bg-[#DFF7F4]"
            aria-label="Back"
          >
            ←
          </button>
          <div>
            <h1 className={elderMode ? 'text-2xl font-extrabold text-[#0C2D57]' : 'text-xl font-extrabold text-[#0C2D57]'}>
              {t('verify.title')}
            </h1>
            <div className={`${metaCls} text-[#0C2D57]/70`}>
              {sessionId ? `Session ${sessionId} · Hold: ${holdState.status}` : 'No active screening session'}
              {wsConnected ? ' · Live WS' : ''}
            </div>
          </div>
        </div>
        <span className="rounded-full bg-[#DFF7F4] px-3 py-1 text-xs font-bold text-[#0C2D57]">
          Risk: {assessment.level.toUpperCase()}
        </span>
      </div>

      {/* Red Pause Banner */}
      <div className="tv-card flex items-start gap-3.5 rounded-3xl border border-[#E53935]/40 bg-[#FEE2E2] p-5">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#E53935] text-xl font-extrabold text-white">
          !
        </span>
        <div className="space-y-1">
          <h2 className={elderMode ? 'text-xl font-extrabold text-[#991B1B]' : 'text-lg font-extrabold text-[#991B1B]'}>
            {t('verify.pauseBannerTitle')}
          </h2>
          <p className={`${bodyCls} font-medium text-[#7F1D1D]`}>{t('verify.pauseBannerDesc')}</p>
          {assessment.level === 'critical' ? (
            <p className={`${metaCls} font-bold text-[#991B1B]`}>{t('verify.criticalNote')}</p>
          ) : null}
        </div>
      </div>

      {verifyError && (
        <div className="rounded-xl border border-[#E53935]/40 bg-[#FEE2E2] px-4 py-2.5 text-sm font-semibold text-[#991B1B]">
          {verifyError}
        </div>
      )}

      {/* Step 1: Ask for Family Code Word */}
      <section className="tv-card space-y-3 rounded-3xl border border-[#E5E7EB] bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#00A99D] text-sm font-extrabold text-white">
            1
          </span>
          <div>
            <h3 className={elderMode ? 'text-xl font-bold text-[#0C2D57]' : 'text-base font-bold text-[#0C2D57]'}>
              {t('verify.step1Title')}
            </h3>
            <p className={`${metaCls} text-[#0C2D57]/75`}>{t('verify.step1Desc')}</p>
          </div>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row">
          <input
            type="text"
            data-testid="codeword-input"
            value={attempt}
            onChange={(e) => setAttempt(e.target.value)}
            placeholder={t('verify.codePlaceholder')}
            disabled={holdState.status !== 'codeword'}
            className={`flex-1 rounded-xl border border-[#E5E7EB] bg-[#FFFDF8] px-4 py-2.5 font-semibold text-[#0C2D57] focus:border-[#00A99D] focus:outline-none focus:ring-2 focus:ring-[#00A99D]/40 disabled:opacity-60 ${
              elderMode ? 'text-base min-h-[52px]' : 'text-sm'
            }`}
          />
          <button
            type="button"
            data-testid="check-codeword-btn"
            onClick={handleCheckCode}
            disabled={submittingCode || holdState.status !== 'codeword'}
            className={`rounded-xl bg-[#00A99D] px-5 py-2.5 font-bold text-white hover:bg-[#008F84] disabled:opacity-50 ${
              elderMode ? 'text-base min-h-[52px]' : 'text-sm'
            }`}
          >
            {t('verify.checkCodeBtn')}
          </button>
        </div>

        <button
          type="button"
          data-testid="refuse-codeword-btn"
          onClick={handleRefused}
          disabled={holdState.status !== 'codeword'}
          className={`w-full rounded-xl border border-[#E53935]/50 bg-white px-4 py-2.5 font-bold text-[#E53935] hover:bg-red-50 disabled:opacity-50 ${
            elderMode ? 'text-base min-h-[52px]' : 'text-sm'
          }`}
        >
          {t('verify.refusedBtn')}
        </button>

        <p className={`${metaCls} text-[#0C2D57]/65`}>{t('verify.demoHint')}</p>

        {codeStateBanner ? (
          <div data-testid="codeword-result-banner" className={`rounded-xl border p-3.5 font-bold ${codeStateBanner.cls} ${bodyCls}`}>
            {codeStateBanner.text}
          </div>
        ) : null}
      </section>

      {/* Step 2: Check with Trusted Circle (Real Backend HoldManager + /api/core/family/*) */}
      <section className="tv-card space-y-3 rounded-3xl border border-[#E5E7EB] bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#00A99D] text-sm font-extrabold text-white">
              2
            </span>
            <div>
              <h3 className={elderMode ? 'text-xl font-bold text-[#0C2D57]' : 'text-base font-bold text-[#0C2D57]'}>
                {t('verify.step2Title')}
              </h3>
              <p className={`${metaCls} text-[#0C2D57]/75`}>{t('verify.step2Desc')}</p>
            </div>
          </div>
          <span className={`rounded-full bg-[#DFF7F4] px-3 py-1 font-semibold text-[#0C2D57] ${metaCls}`}>
            {systemModes.some((m) => m.fallback === 'local_simulator') ? t('verify.simLabel') : 'Trusted Circle'}
          </span>
        </div>

        {holdState.status === 'none' && (
          <p className={`${metaCls} text-[#0C2D57]/70`}>
            Safety Hold triggers automatically on High or Critical risk during Live Check or Quick Check.
          </p>
        )}

        {holdState.status === 'codeword' && (
          <p className={`${metaCls} text-[#0C2D57]/70`}>
            Complete Step 1 above first. If the code word fails or risk is Critical, Trusted Circle alerts trigger automatically.
          </p>
        )}

        {holdState.status === 'awaiting_circle' && (
          <div data-testid="awaiting-circle-panel" className="space-y-3 rounded-2xl border border-[#E5E7EB] bg-[#FFFDF8] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className={`font-bold text-[#0C2D57] ${bodyCls}`}>
                {t('verify.askingContact', { name: activeContactName })}
              </span>
              <span className={`font-mono font-bold text-[#00A99D] ${bodyCls}`}>
                00:{String(secondsLeft).padStart(2, '0')}
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#E5E7EB]">
              <div
                className="h-full rounded-full bg-[#00A99D] transition-all duration-700"
                style={{ width: `${Math.max(10, Math.min(100, (secondsLeft / 20) * 100))}%` }}
              />
            </div>
            <p className={`${metaCls} text-[#0C2D57]/70`}>{t('verify.waitingReply')}</p>
            {pendingPrompts.length > 0 && (
              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  data-testid="family-approve-btn"
                  onClick={() => void handleFamilySimReply('yes')}
                  className={`rounded-xl bg-[#1E7A4B] px-4 py-2.5 font-bold text-white hover:bg-[#16603B] ${
                    elderMode ? 'text-base min-h-[48px]' : 'text-sm'
                  }`}
                >
                  {t('verify.simApproveBtn')}
                </button>
                <button
                  type="button"
                  data-testid="family-deny-btn"
                  onClick={() => void handleFamilySimReply('no')}
                  className={`rounded-xl bg-[#E53935] px-4 py-2.5 font-bold text-white hover:bg-[#C62828] ${
                    elderMode ? 'text-base min-h-[48px]' : 'text-sm'
                  }`}
                >
                  {t('verify.simDenyBtn')}
                </button>
              </div>
            )}
          </div>
        )}

        {holdState.status === 'released' && (
          <div data-testid="hold-released-banner" className={`rounded-2xl border border-[#1E7A4B]/40 bg-[#E8F6EE] p-4 font-extrabold text-[#1E7A4B] ${bodyCls}`}>
            ✓ {t('verify.verifiedSuccess', { name: activeContactName })}
          </div>
        )}

        {isScamConfirmed && (
          <div data-testid="hold-confirmed-scam-banner" className="space-y-3 rounded-2xl border border-[#E53935]/50 bg-[#FEE2E2] p-4">
            <div className={`font-extrabold text-[#991B1B] ${bodyCls}`}>
              ✕ {t('verify.confirmedScam', { name: activeContactName })} ({holdState.status})
            </div>
            <div className="rounded-xl bg-white p-3.5 space-y-2">
              <div className={`font-bold text-[#0C2D57] ${bodyCls}`}>{t('verify.coolingTitle')}</div>
              <p className={`${metaCls} text-[#0C2D57]/80`}>{t('verify.coolingDesc')}</p>
              <a
                href="tel:1930"
                className={`inline-flex items-center justify-center rounded-xl bg-[#E53935] px-4 py-2.5 font-extrabold text-white hover:bg-[#C62828] ${
                  elderMode ? 'text-base min-h-[48px]' : 'text-sm'
                }`}
              >
                {t('verify.call1930Now')}
              </a>
            </div>
          </div>
        )}
      </section>

      {/* While We Check Tips */}
      <div className="rounded-2xl border border-[#00A99D]/25 bg-[#DFF7F4] p-4 text-[#0C2D57]">
        <div className={`font-extrabold ${bodyCls}`}>{t('verify.whileCheckingTitle')}</div>
        <ul className={`mt-1.5 list-disc space-y-1 pl-5 font-medium ${bodyCls}`}>
          <li>{t('verify.rule1')}</li>
          <li>{t('verify.rule2')}</li>
          <li>{t('verify.rule3')}</li>
        </ul>
      </div>
    </div>
  );
}
