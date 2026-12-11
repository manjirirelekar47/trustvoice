import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { apiClient, useElderMode } from '../../shared';

interface SmsVerifyStatus {
  valid: boolean;
  state: 'valid' | 'not_found' | 'used' | 'expired' | 'hold_closed' | 'superseded';
  hold_id?: string | null;
  contact_id?: string | null;
  contact_name?: string | null;
  relation?: string | null;
  risk_level?: string | null;
  prompt_text: string;
  expires_at?: number | null;
}

interface SmsVerifyRespondResponse {
  accepted: boolean;
  action: 'yes' | 'no';
  hold_id: string;
  contact_id: string;
  contact_name: string;
  hold_status: string;
}

export function CircleVerifyLinkPage() {
  const { token = '' } = useParams();
  const { elderMode } = useElderMode();

  const [statusInfo, setStatusInfo] = useState<SmsVerifyStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [pendingAction, setPendingAction] = useState<'yes' | 'no' | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [outcome, setOutcome] = useState<SmsVerifyRespondResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await apiClient.get<SmsVerifyStatus>(
          `/api/core/circle-verify/${encodeURIComponent(token)}`,
        );
        if (active) setStatusInfo(res);
      } catch (err) {
        if (active) setErrorMsg(err instanceof Error ? err.message : 'Unable to load verification link.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    if (!statusInfo?.valid || !statusInfo.expires_at) return;
    const tick = () => {
      const rem = Math.max(0, (statusInfo.expires_at ?? 0) - Math.floor(Date.now() / 1000));
      setSecondsLeft(rem);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [statusInfo]);

  const handleConfirm = async () => {
    if (!pendingAction) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await apiClient.post<SmsVerifyRespondResponse>(
        `/api/core/circle-verify/${encodeURIComponent(token)}/respond`,
        { action: pendingAction, confirmed: true },
      );
      setOutcome(res);
      setPendingAction(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Verification link is no longer valid.');
      setPendingAction(null);
    } finally {
      setSubmitting(false);
    }
  };

  const bodyCls = elderMode ? 'text-lg leading-relaxed' : 'text-base';

  if (loading) {
    return (
      <div className="mx-auto max-w-md py-8 text-center font-semibold text-[#0C2D57]">
        Checking verification link...
      </div>
    );
  }

  if (outcome) {
    const isYes = outcome.action === 'yes';
    return (
      <div className="mx-auto max-w-md space-y-4">
        <div
          data-testid="sms-verify-outcome"
          className={`tv-card space-y-3 rounded-3xl border p-6 shadow-sm ${
            isYes
              ? 'border-[#1E7A4B]/40 bg-[#E8F6EE] text-[#1E7A4B]'
              : 'border-[#E53935]/40 bg-[#FEE2E2] text-[#991B1B]'
          }`}
        >
          <h1 className="text-2xl font-extrabold">
            {isYes ? "Confirmed: Yes, it's me" : "Confirmed: No, it's not me"}
          </h1>
          <p className={bodyCls}>
            {isYes
              ? 'Thank you. Your family member has been notified and the Safety Hold is released.'
              : 'Alert sent! The call is marked as a suspected scam and 10-minute cooling-off protection is active.'}
          </p>
        </div>
      </div>
    );
  }

  if (!statusInfo || !statusInfo.valid) {
    const reasonText: Record<string, string> = {
      used: 'This single-use verification link has already been used.',
      expired: 'This verification link has expired.',
      hold_closed: 'This Safety Hold has already been resolved or closed.',
      superseded: 'This request timed out and escalated to the next trusted contact.',
      not_found: 'This verification link is invalid.',
    };
    return (
      <div className="mx-auto max-w-md space-y-4">
        <div
          data-testid="sms-verify-invalid"
          className="tv-card space-y-3 rounded-3xl border border-[#E53935]/40 bg-[#FEE2E2] p-6 text-[#991B1B] shadow-sm"
        >
          <h1 className="text-xl font-extrabold">Link Unavailable</h1>
          <p className={bodyCls}>
            {statusInfo ? reasonText[statusInfo.state] ?? 'Link is no longer valid.' : errorMsg}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md space-y-4">
      <div className="tv-card space-y-4 rounded-3xl border border-[#E5E7EB] bg-white p-6 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <span className="rounded-full bg-[#FEE2E2] px-3 py-1 text-xs font-extrabold text-[#991B1B]">
            URGENT CHECK · {(statusInfo.risk_level || 'high').toUpperCase()}
          </span>
          {secondsLeft !== null && (
            <span className="font-mono text-sm font-bold text-[#00A99D]">
              00:{String(secondsLeft).padStart(2, '0')}
            </span>
          )}
        </div>

        <h1 className="text-2xl font-extrabold text-[#0C2D57]">
          Hi {statusInfo.contact_name || 'Trusted Contact'}
        </h1>
        <p className={`${bodyCls} font-semibold text-[#0C2D57]`}>
          {statusInfo.prompt_text}
        </p>
        <p className="text-xs text-[#0C2D57]/70">
          Your family member received a suspicious call and paused to verify with you via TrustVoice.
        </p>

        {errorMsg && (
          <div className="rounded-xl border border-[#E53935]/40 bg-[#FEE2E2] px-3.5 py-2.5 text-sm font-semibold text-[#991B1B]">
            {errorMsg}
          </div>
        )}

        {pendingAction === null ? (
          <div className="grid gap-3 pt-2">
            <button
              type="button"
              data-testid="sms-link-yes-btn"
              onClick={() => setPendingAction('yes')}
              className="min-h-[56px] w-full rounded-2xl bg-[#1E7A4B] px-5 py-3.5 text-lg font-extrabold text-white shadow-sm hover:bg-[#16603B]"
            >
              Yes, it's me
            </button>
            <button
              type="button"
              data-testid="sms-link-no-btn"
              onClick={() => setPendingAction('no')}
              className="min-h-[56px] w-full rounded-2xl bg-[#E53935] px-5 py-3.5 text-lg font-extrabold text-white shadow-sm hover:bg-[#C62828]"
            >
              No, it's not me
            </button>
          </div>
        ) : (
          <div
            data-testid="sms-link-confirm-box"
            className="space-y-3 rounded-2xl border border-[#0C2D57]/20 bg-[#FFF7EC] p-4"
          >
            <p className="font-bold text-[#0C2D57]">
              {pendingAction === 'yes'
                ? "Confirm: Are you currently calling your family and is it genuinely you?"
                : "Confirm: Are you NOT on this call? This will trigger scam cooling-off."}
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                data-testid="sms-link-confirm-btn"
                disabled={submitting}
                onClick={() => void handleConfirm()}
                className={`min-h-[48px] rounded-xl px-4 py-2.5 font-extrabold text-white disabled:opacity-50 ${
                  pendingAction === 'yes' ? 'bg-[#1E7A4B]' : 'bg-[#E53935]'
                }`}
              >
                {submitting ? 'Sending...' : 'Confirm'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setPendingAction(null)}
                className="min-h-[48px] rounded-xl border border-[#E5E7EB] bg-white px-4 py-2.5 font-bold text-[#0C2D57]"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
