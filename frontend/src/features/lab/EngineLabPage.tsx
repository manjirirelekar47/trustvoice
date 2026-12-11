import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Badge,
  Card,
  RiskBadge,
  apiClient,
  type LangCode,
  type LaneScore,
} from '../../shared';
import type {
  AnalyzeResponse,
  AuditEntryRow,
  AuditVerifyResult,
  EvalSummary,
  ScenarioMetaItem,
} from './types';

function LaneBar({
  title,
  weight,
  lane,
  reliabilityLabel,
}: {
  title: string;
  weight: string;
  lane: LaneScore;
  reliabilityLabel: string;
}) {
  const pct = Math.round(lane.score * 100);
  const relPct = Math.round(lane.reliability * 100);
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-slate-900">{title}</span>
        <span className="text-xs font-medium text-slate-500">{weight}</span>
      </div>
      <div className="flex items-center justify-between text-sm">
        <span className="font-mono font-bold text-slate-900">{pct}%</span>
        <span className="text-xs text-slate-600">
          {reliabilityLabel}: <strong className="font-mono">{lane.reliability.toFixed(2)}</strong> ({relPct}%)
        </span>
      </div>
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
        <div
          className="h-full rounded-full bg-[#00A6A6] transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function EngineLabPage() {
  const { t } = useTranslation(['lab', 'call']);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [callerNumber, setCallerNumber] = useState('+919876501234');
  const [localTime, setLocalTime] = useState('2026-12-11T22:45:00+05:30');
  const [lang, setLang] = useState<LangCode>('en');
  const [audioEnabled, setAudioEnabled] = useState(true);

  const [loadingAnalysis, setLoadingAnalysis] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<AnalyzeResponse | null>(null);

  const [scenarios, setScenarios] = useState<ScenarioMetaItem[]>([]);
  const [auditVerify, setAuditVerify] = useState<AuditVerifyResult | null>(null);
  const [auditEntries, setAuditEntries] = useState<AuditEntryRow[]>([]);
  const [evalSummary, setEvalSummary] = useState<EvalSummary | null>(null);
  const [runningEval, setRunningEval] = useState(false);

  const refreshAudit = async () => {
    try {
      const [verifyRes, entriesRes] = await Promise.all([
        apiClient.get<AuditVerifyResult>('/api/risk/audit/verify'),
        apiClient.get<{ entries: AuditEntryRow[] }>('/api/risk/audit/entries?limit=25'),
      ]);
      setAuditVerify(verifyRes);
      setAuditEntries(entriesRes.entries);
    } catch {
      // Non-fatal on initial load if backend devserver isn't running yet
    }
  };

  useEffect(() => {
    void (async () => {
      try {
        const scRes = await apiClient.get<{ scenarios: ScenarioMetaItem[] }>('/api/risk/scenarios');
        setScenarios(scRes.scenarios);
      } catch {
        // ignore
      }
      try {
        const evalRes = await apiClient.get<EvalSummary>('/api/risk/eval/summary');
        setEvalSummary(evalRes);
      } catch {
        // ignore
      }
      await refreshAudit();
    })();
  }, []);

  const handleAnalyzeWav = async () => {
    if (!selectedFile) {
      setAnalysisError(t('lab:upload.noFile'));
      return;
    }
    setLoadingAnalysis(true);
    setAnalysisError(null);
    try {
      const form = new FormData();
      form.append('file', selectedFile);
      form.append('caller_number', callerNumber);
      form.append('local_time', localTime);
      form.append('lang', lang);
      form.append('audio_enabled', String(audioEnabled));

      const res = await fetch('/api/risk/analyze-wav', {
        method: 'POST',
        body: form,
      });
      if (!res.ok) {
        const txt = await res.text();
        throw new Error(txt || `HTTP ${res.status}`);
      }
      const data = (await res.json()) as AnalyzeResponse;
      setAnalysis(data);
      await refreshAudit();
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'WAV analysis failed');
    } finally {
      setLoadingAnalysis(false);
    }
  };

  const handleRunScenario = async (scenarioId: string) => {
    setLoadingAnalysis(true);
    setAnalysisError(null);
    try {
      const data = await apiClient.post<AnalyzeResponse>(
        `/api/risk/scenarios/${encodeURIComponent(scenarioId)}/run?audio_enabled=${String(audioEnabled)}`,
      );
      setAnalysis(data);
      await refreshAudit();
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Scenario run failed');
    } finally {
      setLoadingAnalysis(false);
    }
  };

  const handleVerifyAudit = async () => {
    await refreshAudit();
  };

  const handleRunEval = async (includeAudio: boolean) => {
    setRunningEval(true);
    try {
      const res = await apiClient.post<EvalSummary>(
        `/api/risk/eval/run?include_audio=${String(includeAudio)}`,
      );
      setEvalSummary(res);
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Evaluation run failed');
    } finally {
      setRunningEval(false);
    }
  };

  const latest = analysis?.final_update ?? null;
  const chartData =
    analysis?.timeline.map((item) => ({
      t_s: `${(item.t_ms / 1000).toFixed(1)}s`,
      fused: Math.round(item.score * 100),
      conv: Math.round(item.lanes.conversation.score * 100),
      ctx: Math.round(item.lanes.context.score * 100),
      audio: Math.round(item.lanes.audio.score * 100),
    })) ?? [];

  return (
    <div className="space-y-6">
      <Card className="tv-card space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold text-[#0B2D55]">{t('lab:title')}</h1>
            <p className="text-sm text-slate-600">{t('lab:subtitle')}</p>
          </div>
          {analysis?.model_status && (
            <div className="flex flex-wrap gap-1.5">
              <Badge className="bg-slate-100 text-slate-700 border border-slate-300">
                VAD: {analysis.model_status.vad}
              </Badge>
              <Badge className="bg-slate-100 text-slate-700 border border-slate-300">
                ASR: {analysis.model_status.whisper}
              </Badge>
              <Badge className="bg-slate-100 text-slate-700 border border-slate-300">
                Spoof: {analysis.model_status.spoof}
              </Badge>
            </div>
          )}
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="tv-card space-y-4">
          <h2 className="text-lg font-semibold text-[#0B2D55]">{t('lab:upload.heading')}</h2>

          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-slate-700" htmlFor="wav-input">
              {t('lab:upload.fileLabel')}
            </label>
            <input
              id="wav-input"
              type="file"
              accept=".wav,audio/wav"
              onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
              className="block w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-[#00A6A6] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-[#008C8C]"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="caller-num">
                {t('lab:upload.callerLabel')}
              </label>
              <input
                id="caller-num"
                type="text"
                value={callerNumber}
                onChange={(e) => setCallerNumber(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="local-time">
                {t('lab:upload.timeLabel')}
              </label>
              <input
                id="local-time"
                type="text"
                value={localTime}
                onChange={(e) => setLocalTime(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="lang-sel">
                {t('lab:upload.langLabel')}
              </label>
              <select
                id="lang-sel"
                value={lang}
                onChange={(e) => setLang(e.target.value as LangCode)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="en">English (en)</option>
                <option value="hi">Hindi (hi)</option>
                <option value="mr">Marathi (mr)</option>
              </select>
            </div>
          </div>

          <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={audioEnabled}
              onChange={(e) => setAudioEnabled(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-slate-300 text-[#00A6A6] accent-[#00A6A6]"
            />
            <div>
              <div className="text-sm font-semibold text-slate-900">
                {t('lab:upload.audioToggle')}
              </div>
              <div className="text-xs text-slate-600">{t('lab:upload.audioToggleHint')}</div>
            </div>
          </label>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleAnalyzeWav}
              disabled={loadingAnalysis}
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#00A6A6] px-4 py-2.5 font-semibold text-white transition hover:bg-[#008C8C] focus:outline-none focus:ring-2 focus:ring-[#00A6A6] disabled:opacity-50"
            >
              {loadingAnalysis ? t('lab:upload.analyzing') : t('lab:upload.analyzeBtn')}
            </button>
            {analysisError && <span className="text-sm font-medium text-red-600">{analysisError}</span>}
          </div>
        </Card>

        <Card className="tv-card space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-[#0B2D55]">{t('lab:scenarios.heading')}</h2>
            <p className="text-xs text-slate-600">{t('lab:scenarios.subtitle')}</p>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            {scenarios.map((sc) => (
              <button
                key={sc.id}
                type="button"
                disabled={loadingAnalysis}
                onClick={() => void handleRunScenario(sc.id)}
                className="flex flex-col items-start rounded-xl border border-slate-200 bg-slate-50 p-3 text-left transition hover:border-[#00A6A6] hover:bg-[#F0FAFA] disabled:opacity-50"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-[#0B2D55]">{sc.id}</span>
                  <Badge
                    className={
                      sc.category === 'genuine'
                        ? 'bg-emerald-100 text-emerald-900'
                        : 'bg-amber-100 text-amber-900'
                    }
                  >
                    {sc.category}
                  </Badge>
                </div>
                <span className="mt-1 text-xs text-slate-600 line-clamp-2">{sc.description}</span>
              </button>
            ))}
          </div>
        </Card>
      </div>

      {analysis && latest && (
        <Card className="tv-card space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="space-y-1">
              <h2 className="text-lg font-semibold text-[#0B2D55]">{t('lab:results.heading')}</h2>
              <p className="text-xs text-slate-500">
                Session: <span className="font-mono">{analysis.session_id}</span> ·{' '}
                {t('lab:results.latency')}: <span className="font-mono">{analysis.total_latency_ms} ms</span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <RiskBadge level={latest.level} confidence={latest.confidence} />
              <Badge
                className={
                  latest.hold_recommended
                    ? 'bg-red-100 text-red-900 border border-red-300'
                    : 'bg-slate-100 text-slate-700 border border-slate-300'
                }
              >
                {latest.hold_recommended
                  ? t('lab:results.holdRecommended')
                  : t('lab:results.holdNotNeeded')}
              </Badge>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 p-4 space-y-2">
              <div className="flex justify-between text-sm">
                <span className="font-medium text-slate-700">{t('lab:results.fusedScore')}</span>
                <span className="font-mono font-bold">{(latest.score * 100).toFixed(1)}%</span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-[#00A6A6]"
                  style={{ width: `${Math.round(latest.score * 100)}%` }}
                />
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 p-4 space-y-2">
              <div className="flex justify-between text-sm">
                <span className="font-medium text-slate-700">{t('lab:results.confidence')}</span>
                <span className="font-mono font-bold">{(latest.confidence * 100).toFixed(1)}%</span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-emerald-600"
                  style={{ width: `${Math.round(latest.confidence * 100)}%` }}
                />
              </div>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <LaneBar
              title={t('lab:results.audioLane')}
              weight={`${t('lab:results.weight')}: 0.30`}
              lane={latest.lanes.audio}
              reliabilityLabel={t('lab:results.reliability')}
            />
            <LaneBar
              title={t('lab:results.convLane')}
              weight={`${t('lab:results.weight')}: 0.50`}
              lane={latest.lanes.conversation}
              reliabilityLabel={t('lab:results.reliability')}
            />
            <LaneBar
              title={t('lab:results.ctxLane')}
              weight={`${t('lab:results.weight')}: 0.20`}
              lane={latest.lanes.context}
              reliabilityLabel={t('lab:results.reliability')}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#0B2D55]">{t('lab:results.stageHeading')}</h3>
                <Badge className="bg-[#DFF7F4] text-[#0B2D55]">
                  {t('lab:results.classifiedScript')}:{' '}
                  {latest.stage.script ?? t('lab:results.noScript')} ({latest.stage.index}/{latest.stage.total})
                </Badge>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[1, 2, 3, 4].map((idx) => {
                  const active = idx <= latest.stage.index;
                  return (
                    <div
                      key={idx}
                      className={`rounded-lg border px-2.5 py-2 text-xs font-medium ${
                        active
                          ? 'border-[#00A6A6] bg-[#DFF7F4]/60 text-[#0B2D55]'
                          : 'border-slate-200 bg-slate-50 text-slate-500'
                      }`}
                    >
                      {t(`lab:stages.${idx}`)}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 space-y-2">
              <h3 className="text-sm font-semibold text-[#0B2D55]">{t('lab:results.reasonsHeading')}</h3>
              {latest.reasons.length === 0 ? (
                <p className="text-sm text-slate-500">{t('lab:results.noReasons')}</p>
              ) : (
                <ul className="space-y-1.5 text-sm text-slate-700">
                  {latest.reasons.map((r) => (
                    <li key={r.code} className="flex items-start gap-2">
                      <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#00A6A6]" />
                      <span>
                        <strong className="font-mono text-xs text-slate-500 mr-1.5">[{r.code}]</strong>
                        {t(`lab:${r.text_key}`, { defaultValue: r.code })}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {chartData.length > 0 && (
            <div className="rounded-xl border border-slate-200 p-4 space-y-3">
              <h3 className="text-sm font-semibold text-[#0B2D55]">{t('lab:results.timelineHeading')}</h3>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="t_s" tick={{ fontSize: 12 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Line type="monotone" dataKey="fused" name="Fused %" stroke="#0B2D55" strokeWidth={2.5} />
                    <Line type="monotone" dataKey="conv" name="Conversation %" stroke="#ea580c" strokeWidth={1.8} />
                    <Line type="monotone" dataKey="ctx" name="Context %" stroke="#00A6A6" strokeWidth={1.8} />
                    <Line type="monotone" dataKey="audio" name="Audio %" stroke="#64748b" strokeWidth={1.5} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {analysis.transcripts.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
              <h3 className="text-sm font-semibold text-[#0B2D55]">{t('lab:results.transcriptHeading')}</h3>
              <div className="space-y-1 text-xs text-slate-700">
                {analysis.transcripts.map((tr, i) => (
                  <div key={`${tr.t_ms}-${i}`}>
                    <span className="font-mono text-slate-500 mr-2">[{(tr.t_ms / 1000).toFixed(1)}s]</span>
                    <span>{tr.text}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="tv-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-[#0B2D55]">{t('lab:audit.heading')}</h2>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleVerifyAudit}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#0B2D55] px-4 py-2 font-semibold text-white transition hover:bg-[#082240]"
              >
                {t('lab:audit.verifyBtn')}
              </button>
            </div>
          </div>

          {auditVerify && (
            <div
              className={`rounded-xl border p-3.5 text-sm ${
                auditVerify.valid
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                  : 'border-red-300 bg-red-50 text-red-950'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                <span>{auditVerify.valid ? t('lab:audit.valid') : t('lab:audit.tampered')}</span>
                <span className="font-mono text-xs">
                  {t('lab:audit.totalRows')}: {auditVerify.total_rows}
                  {auditVerify.first_broken_seq !== null &&
                    ` · ${t('lab:audit.firstBroken')}: #${auditVerify.first_broken_seq}`}
                </span>
              </div>
              {auditVerify.reason && <p className="mt-1 text-xs">{auditVerify.reason}</p>}
            </div>
          )}

          {auditEntries.length === 0 ? (
            <p className="text-sm text-slate-500">{t('lab:audit.empty')}</p>
          ) : (
            <div className="max-h-72 overflow-auto rounded-xl border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 text-left">Seq</th>
                    <th className="px-3 py-2 text-left">Session</th>
                    <th className="px-3 py-2 text-left">Event</th>
                    <th className="px-3 py-2 text-left">Hash</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {auditEntries.map((row) => (
                    <tr key={row.seq}>
                      <td className="px-3 py-2 font-mono">{row.seq}</td>
                      <td className="px-3 py-2 font-mono text-slate-600">{row.session_id}</td>
                      <td className="px-3 py-2 font-medium">{row.event}</td>
                      <td className="px-3 py-2 font-mono text-[#008C8C]">{row.hash_prefix}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="tv-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-[#0B2D55]">{t('lab:eval.heading')}</h2>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={runningEval}
                onClick={() => void handleRunEval(false)}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#0B2D55] px-4 py-2 font-semibold text-white transition hover:bg-[#082240] disabled:opacity-50"
              >
                {t('lab:eval.runTextBtn')}
              </button>
              <button
                type="button"
                disabled={runningEval}
                onClick={() => void handleRunEval(true)}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#00A6A6] px-4 py-2 font-semibold text-white transition hover:bg-[#008C8C] disabled:opacity-50"
              >
                {t('lab:eval.runFullBtn')}
              </button>
            </div>
          </div>

          {evalSummary && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">{t('lab:eval.detectionRate')}</div>
                  <div className="mt-1 text-lg font-bold text-emerald-700 font-mono">
                    {(evalSummary.detection_rate * 100).toFixed(1)}%
                  </div>
                  <div className="text-xs text-slate-500">
                    {evalSummary.scam_detected}/{evalSummary.scam_total}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">{t('lab:eval.falseAlarmRate')}</div>
                  <div className="mt-1 text-lg font-bold text-[#008C8C] font-mono">
                    {(evalSummary.false_alarm_rate * 100).toFixed(1)}%
                  </div>
                  <div className="text-xs text-slate-500">
                    {evalSummary.false_alarms}/{evalSummary.genuine_total}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">{t('lab:eval.meanLatency')}</div>
                  <div className="mt-1 text-lg font-bold text-slate-900 font-mono">
                    {evalSummary.latency_ms.mean} ms
                  </div>
                  <div className="text-xs text-slate-500">p95: {evalSummary.latency_ms.p95} ms</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">{t('lab:eval.audioRuns')}</div>
                  <div className="mt-1 text-lg font-bold text-slate-900 font-mono">
                    {evalSummary.audio_runs_passed}/{evalSummary.audio_runs_total}
                  </div>
                  <div className="text-xs text-slate-500">
                    {evalSummary.targets.meets_targets ? 'Targets MET' : 'Check targets'}
                  </div>
                </div>
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
