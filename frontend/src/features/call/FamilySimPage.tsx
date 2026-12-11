import { useEffect, useState } from 'react';
import { apiClient, useElderMode } from '../../shared';

interface FamilyPendingPrompt {
  hold_id: string;
  contact_id: string;
  contact_name: string;
  text: string;
  yes_token: string | null;
  no_token: string | null;
  expires_at: number;
}

export function FamilySimPage() {
  const { elderMode } = useElderMode();
  const [demoEnabled, setDemoEnabled] = useState<boolean | null>(null);
  const [prompts, setPrompts] = useState<FamilyPendingPrompt[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadPrompts = async () => {
    try {
      const health = await apiClient.get<{ demo: boolean }>('/api/core/health');
      setDemoEnabled(health.demo);
      if (!health.demo) {
        setPrompts([]);
        return;
      }
      const list = await apiClient.get<FamilyPendingPrompt[]>('/api/core/family/pending');
      setPrompts(list);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Simulator unavailable');
    }
  };

  useEffect(() => {
    void loadPrompts();
    const id = window.setInterval(() => void loadPrompts(), 2000);
    return () => window.clearInterval(id);
  }, []);

  const handleReply = async (token: string | null) => {
    if (!token) return;
    setStatusMsg(null);
    try {
      const res = await apiClient.post<{ accepted: boolean; action: string }>('/api/core/family/reply', { token });
      setStatusMsg(res.accepted ? `Delivered "${res.action}" response.` : 'Prompt already expired or closed.');
      await loadPrompts();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to deliver reply');
    }
  };

  const bodyCls = elderMode ? 'text-base leading-relaxed' : 'text-sm';

  if (demoEnabled === false) {
    return (
      <div className="mx-auto max-w-2xl">
        <div
          data-testid="family-sim-disabled"
          className="tv-card rounded-3xl border border-amber-300 bg-amber-50 p-6 text-amber-950 shadow-sm"
        >
          <h1 className="text-xl font-extrabold">Family Simulator Disabled</h1>
          <p className={`${bodyCls} mt-2`}>
            The Family Simulator is strictly available in demo mode (<code>TV_DEMO=1</code>). In live mode, verification links are sent via SMS.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="tv-card rounded-3xl border border-[#E5E7EB] bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-xl font-extrabold text-[#0C2D57]">Family Simulator (Demo Mode)</h1>
          <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">
            TV_DEMO=1
          </span>
        </div>
        <p className={`${bodyCls} mt-1 text-[#0C2D57]/80`}>
          Simulates the trusted contact receiving a verification prompt when real SMS credentials are not used.
        </p>
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-[#00A99D]/40 bg-[#DFF7F4] px-4 py-2.5 text-sm font-semibold text-[#0C2D57]">
          {statusMsg}
        </div>
      )}

      {prompts.length === 0 ? (
        <div className="tv-card rounded-2xl border border-[#E5E7EB] bg-white p-6 text-center text-sm font-medium text-[#0C2D57]/70">
          No pending Trusted Circle verification prompts right now.
        </div>
      ) : (
        prompts.map((p) => (
          <div
            key={`${p.hold_id}-${p.contact_id}`}
            data-testid="family-sim-prompt"
            className="tv-card space-y-3 rounded-3xl border border-[#E5E7EB] bg-white p-5 shadow-sm"
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-[#0C2D57]">For: {p.contact_name}</span>
              <span className="font-mono text-xs text-[#0C2D57]/60">{p.hold_id}</span>
            </div>
            <p className={`${bodyCls} font-semibold text-[#0C2D57]`}>{p.text}</p>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                data-testid="sim-yes-btn"
                onClick={() => void handleReply(p.yes_token)}
                className="rounded-xl bg-[#1E7A4B] px-4 py-3 font-bold text-white hover:bg-[#16603B]"
              >
                Yes, it's me
              </button>
              <button
                type="button"
                data-testid="sim-no-btn"
                onClick={() => void handleReply(p.no_token)}
                className="rounded-xl bg-[#E53935] px-4 py-3 font-bold text-white hover:bg-[#C62828]"
              >
                No, it's not me (Scam!)
              </button>
            </div>
          </div>
        ))
      )}
    </div>
  );
}
