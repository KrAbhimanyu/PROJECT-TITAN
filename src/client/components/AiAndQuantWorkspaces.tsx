import React, { useEffect, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ExternalLink, Play, ShieldCheck } from 'lucide-react';
import type {
  AiResearchRun,
  BacktestResult,
  Instrument,
  QuantModelRecord,
  SpecialistAgentDef,
} from '../../shared/types.ts';
import { apiRequest, formatMoney, formatSignedPct, formatUtcShort } from '../api.ts';

export function AiBrainWorkspace({
  initialInstrumentId,
  instruments,
}: {
  initialInstrumentId: string;
  instruments: Instrument[];
}) {
  const [agents, setAgents] = useState<SpecialistAgentDef[]>([]);
  const [recentRuns, setRecentRuns] = useState<AiResearchRun[]>([]);
  const [activeRun, setActiveRun] = useState<AiResearchRun | null>(null);
  const [selectedInstrumentId, setSelectedInstrumentId] = useState(initialInstrumentId);
  const [userQuestion, setUserQuestion] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kg, setKg] = useState<{ entities: Array<Record<string, unknown>>; edges: Array<Record<string, unknown>> } | null>(null);
  const [subTab, setSubTab] = useState<'debate' | 'agents' | 'kg'>('debate');

  useEffect(() => {
    setSelectedInstrumentId(initialInstrumentId);
  }, [initialInstrumentId]);

  useEffect(() => {
    Promise.all([
      apiRequest<{ agents: SpecialistAgentDef[]; recentRuns: AiResearchRun[] }>('/ai/agents'),
      apiRequest<{ entities: Array<Record<string, unknown>>; edges: Array<Record<string, unknown>> }>('/knowledge-graph'),
    ]).then(([aRes, kgRes]) => {
      setAgents(aRes.data.agents);
      setRecentRuns(aRes.data.recentRuns);
      if (aRes.data.recentRuns.length > 0) setActiveRun(aRes.data.recentRuns[0]);
      setKg(kgRes.data);
    });
  }, []);

  const executeDebate = async (e: React.FormEvent) => {
    e.preventDefault();
    setRunning(true);
    setError(null);
    try {
      const res = await apiRequest<AiResearchRun>('/ai/research', {
        method: 'POST',
        body: { instrumentId: selectedInstrumentId, userQuestion },
      });
      setActiveRun(res.data);
      setRecentRuns((prev) => [res.data, ...prev]);
      setUserQuestion('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI Brain debate run failed.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg">
          {[
            ['debate', 'Multi-Agent Debate Engine'],
            ['agents', '20 Governed Agents'],
            ['kg', 'Knowledge Graph & Memory'],
          ].map(([id, label]) => (
            <button
              key={id}
              onClick={() => setSubTab(id as typeof subTab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Powered server-side by Gemini 4 Hydrogen + Web Grounding + Deterministic Risk Guardian
        </p>
      </div>

      {subTab === 'debate' && (
        <div className="space-y-6">
          <form
            onSubmit={executeDebate}
            className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg space-y-4"
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Target Instrument
                </label>
                <select
                  value={selectedInstrumentId}
                  onChange={(e) => setSelectedInstrumentId(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
                >
                  {instruments.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.symbol} — {inst.canonicalName} ({inst.exchangeCode})
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Research Focus (Sanitized Against Prompt Injection)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={userQuestion}
                    onChange={(e) => setUserQuestion(e.target.value)}
                    placeholder="e.g. Evaluate recent earnings catalysts, valuation risk, and macro sensitivity..."
                    className="flex-1 px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
                  />
                  <button
                    type="submit"
                    disabled={running}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white rounded-md whitespace-nowrap shrink-0"
                  >
                    <Play className="w-3.5 h-3.5" /> {running ? 'Running Debate...' : 'Run Multi-Agent Debate'}
                  </button>
                </div>
              </div>
            </div>
            {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
          </form>

          {activeRun ? (
            <div className="space-y-6">
              <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {activeRun.symbol} · {activeRun.modelVersion} · {formatUtcShort(activeRun.createdAtUtc)} · Prompt Guard: {activeRun.promptInjectionStatus}
                    </p>
                    <h2 className="mt-1 text-lg font-semibold text-slate-900 dark:text-slate-100">
                      Research Status: {activeRun.status}
                    </h2>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md text-right">
                    {activeRun.disclaimer}
                  </p>
                </div>
                <p className="mt-4 text-sm leading-relaxed text-slate-700 dark:text-slate-300">{activeRun.summary}</p>

                {/* 8-Dimension Confidence Decomposition (Never blindly averaged) */}
                <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800">
                  <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-3">
                    Decomposed Confidence & Uncertainty Matrix (Not Averaged)
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 font-mono tabular-nums text-xs">
                    {[
                      ['Predicted Probability', activeRun.confidence.predictedProbability],
                      ['Historical Calibration', activeRun.confidence.historicalCalibration],
                      ['Data Quality', activeRun.confidence.dataQuality],
                      ['Evidence Completeness', activeRun.confidence.evidenceCompleteness],
                      ['Model Uncertainty', activeRun.confidence.modelUncertainty],
                      ['Agent Disagreement', activeRun.confidence.agentDisagreement],
                      ['Strategy Validity', activeRun.confidence.strategyValidity],
                      ['Execution Risk', activeRun.confidence.executionRisk],
                    ].map(([label, val]) => (
                      <div key={String(label)} className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-md">
                        <p className="font-sans text-[11px] text-slate-500 dark:text-slate-400">{label}</p>
                        <p className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                          {Math.round(Number(val) * 100)}%
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Specialist Debate Transcript */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {activeRun.debate.map((d, idx) => (
                  <div key={`${d.agentName}-${idx}`} className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{d.agentName}</h3>
                      <span className="text-xs font-mono text-slate-500 dark:text-slate-400">{d.stance}</span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-700 dark:text-slate-300">{d.thesis}</p>
                    {d.keyMetrics.length > 0 && (
                      <p className="mt-3 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        Metrics: {d.keyMetrics.join(' · ')}
                      </p>
                    )}
                    {d.caveats.length > 0 && (
                      <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                        Caveats: {d.caveats.join(' · ')}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              {/* Grounded Citations */}
              <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Verified Web Grounding Evidence</h3>
                {activeRun.evidenceCitations.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">No external web citations returned for this query.</p>
                ) : (
                  <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {activeRun.evidenceCitations.map((c) => (
                      <li key={c.url} className="py-2 flex items-center justify-between gap-4">
                        <a
                          href={c.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-700 dark:text-blue-400 hover:underline inline-flex items-center gap-1 truncate"
                        >
                          {c.title} <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                        <span className="font-mono text-[11px] text-slate-500 shrink-0">
                          Reliability: {c.reliability}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : (
            <div className="p-10 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-center">
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                Select an instrument above and launch a Multi-Agent Debate to inspect bullish, bearish, quantitative, web-grounded evidence, and Risk Guardian outputs.
              </p>
            </div>
          )}

          {recentRuns.length > 1 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
              <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold">Recent Traceable Agent Runs</div>
              <table className="w-full text-left text-xs">
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {recentRuns.slice(0, 8).map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer" onClick={() => setActiveRun(r)}>
                      <td className="py-2.5 px-5 font-mono font-semibold">{r.symbol}</td>
                      <td className="py-2.5 px-4 font-medium">{r.status}</td>
                      <td className="py-2.5 px-4 text-slate-500">{r.evidenceCitations.length} citations</td>
                      <td className="py-2.5 px-5 text-right font-mono text-slate-500">{formatUtcShort(r.createdAtUtc)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subTab === 'agents' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500">
                <th className="py-3 px-5">Agent</th>
                <th className="py-3 px-4">Division · Version</th>
                <th className="py-3 px-4">Governed Role</th>
                <th className="py-3 px-4">Permissions</th>
                <th className="py-3 px-5 text-right">Risk / Execution Override</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {agents.map((a) => (
                <tr key={a.id}>
                  <td className="py-3 px-5 font-medium text-slate-900 dark:text-slate-100">
                    {String(a.number).padStart(2, '0')}. {a.name}
                  </td>
                  <td className="py-3 px-4 text-slate-500 font-mono">{a.division} · {a.version}</td>
                  <td className="py-3 px-4 text-slate-700 dark:text-slate-300 max-w-md">{a.roleSummary}</td>
                  <td className="py-3 px-4 font-mono text-[11px] text-slate-500">{a.permissions.join(', ')}</td>
                  <td className="py-3 px-5 text-right font-mono text-slate-600 dark:text-slate-400">
                    {a.isDeterministicNonLLM ? 'HARD VETO (NON-LLM)' : 'PROHIBITED'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'kg' && kg && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold">Market Memory & Relational Knowledge Graph</h2>
            <p className="text-xs text-slate-500 mt-0.5">Provenance-backed macro, supply-chain, FX, and sector relationships</p>
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2.5 px-5">Source Entity</th>
                <th className="py-2.5 px-4">Relationship</th>
                <th className="py-2.5 px-4">Target Entity</th>
                <th className="py-2.5 px-4">Evidence Summary & Provenance</th>
                <th className="py-2.5 px-5 text-right">Confidence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {kg.edges.map((e) => (
                <tr key={String(e.id)}>
                  <td className="py-3 px-5 font-medium text-slate-900 dark:text-slate-100">{String(e.source_name)}</td>
                  <td className="py-3 px-4 font-mono text-[11px] text-blue-700 dark:text-blue-400">{String(e.relationship_type)}</td>
                  <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">{String(e.target_name)}</td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                    {String(e.evidence_summary)}
                    <span className="block text-[11px] text-slate-400 mt-0.5">Source: {String(e.source_ref)}</span>
                  </td>
                  <td className="py-3 px-5 text-right font-mono tabular-nums">{Math.round(Number(e.confidence) * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function NewsMacroWorkspace() {
  const [topic, setTopic] = useState('India RBI monetary policy, US Federal Reserve yields, and global semiconductor earnings');
  const [briefing, setBriefing] = useState<{
    topic: string;
    briefing: string;
    sources: Array<{ title: string; url: string }>;
    retrievedAtUtc: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runBriefing = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<NonNullable<typeof briefing>>('/ai/news-briefing', {
        method: 'POST',
        body: { topic },
      });
      setBriefing(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch grounded macro briefing.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <form onSubmit={runBriefing} className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Evidence-Grounded News & Macro Intelligence</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Queries live public web sources via server-side Gemini 4 Hydrogen Search Grounding — zero fabricated headlines.
        </p>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            className="flex-1 px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
          />
          <button
            type="submit"
            disabled={loading}
            className="px-4 py-2 text-xs font-medium bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white rounded-md whitespace-nowrap"
          >
            {loading ? 'Retrieving Sources...' : 'Generate Grounded Briefing'}
          </button>
        </div>
        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      </form>

      {briefing && (
        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg space-y-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Topic: {briefing.topic}</span>
            <span className="font-mono">Retrieved {formatUtcShort(briefing.retrievedAtUtc)}</span>
          </div>
          <p className="text-sm leading-relaxed whitespace-pre-line text-slate-800 dark:text-slate-200">{briefing.briefing}</p>
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">Source Citations</h3>
            <ul className="space-y-1.5 text-xs">
              {briefing.sources.map((s) => (
                <li key={s.url}>
                  <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-blue-700 dark:text-blue-400 hover:underline inline-flex items-center gap-1">
                    {s.title} <ExternalLink className="w-3 h-3" />
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

export function QuantLabWorkspace({ isAdmin }: { isAdmin: boolean }) {
  const [models, setModels] = useState<QuantModelRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ models: QuantModelRecord[] }>('/quant/models');
      setModels(res.data.models);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const promoteModel = async (id: string) => {
    setFeedback(null);
    try {
      await apiRequest(`/quant/models/${id}/promote`, { method: 'POST' });
      setFeedback('Model passed validation gates and was promoted with audit record.');
      await load();
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : 'Promotion blocked.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Quantitative Prediction Laboratory & Model Tournament</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Chronological walk-forward validation only (random train/test splitting prohibited). Promotion requires ECE &le; 0.08, PSI drift &lt; 0.20, and Admin approval.
        </p>
        {feedback && <p className="mt-3 text-xs font-medium text-blue-700 dark:text-blue-400">{feedback}</p>}
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
        {loading ? (
          <div className="p-8 text-xs text-slate-500">Loading model registry...</div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-3 px-5">Model & Family</th>
                <th className="py-3 px-4">Validation Protocol</th>
                <th className="py-3 px-4 text-right">Brier / ECE</th>
                <th className="py-3 px-4 text-right">IC</th>
                <th className="py-3 px-4 text-right">OOS Sharpe / Sortino</th>
                <th className="py-3 px-4 text-right">Max DD</th>
                <th className="py-3 px-4 text-right">PSI Drift</th>
                <th className="py-3 px-5 text-right">Governance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {models.map((m) => (
                <tr key={m.id}>
                  <td className="py-3 px-5">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">{m.name}</p>
                    <p className="text-[11px] text-slate-500 font-mono">{m.family} · {m.version}</p>
                  </td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{m.validationMethod}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{m.brierScore} / {m.calibrationError}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{m.informationCoefficient}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{m.outOfSampleSharpe} / {m.sortinoRatio}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-red-600 dark:text-red-400">-{m.maxDrawdownPct}%</td>
                  <td className={`py-3 px-4 text-right font-mono tabular-nums ${m.driftStatus === 'DRIFT_ALERT' ? 'text-red-600 dark:text-red-400 font-semibold' : m.driftStatus === 'WATCH' ? 'text-amber-600' : 'text-emerald-700 dark:text-emerald-400'}`}>
                    {m.psiDriftScore} ({m.driftStatus})
                  </td>
                  <td className="py-3 px-5 text-right">
                    {m.promotionStatus === 'PRODUCTION_APPROVED' ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                        <ShieldCheck className="w-3.5 h-3.5" /> Approved
                      </span>
                    ) : (
                      <button
                        onClick={() => promoteModel(m.id)}
                        disabled={!isAdmin}
                        title={isAdmin ? 'Approve promotion if validation gates pass' : 'Sign in as Admin to promote models'}
                        className="px-2.5 py-1 text-[11px] font-medium border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
                      >
                        {m.promotionStatus} · Promote
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

export function BacktestWorkspace({ instruments }: { instruments: Instrument[] }) {
  const [instrumentId, setInstrumentId] = useState(instruments[0]?.id ?? 'inst-nasdaq-msft');
  const [strategyType, setStrategyType] = useState<'SMA_CROSSOVER' | 'RSI_MEAN_REVERSION' | 'BREAKOUT_MOMENTUM'>('SMA_CROSSOVER');
  const [fastPeriod, setFastPeriod] = useState(12);
  const [slowPeriod, setSlowPeriod] = useState(30);
  const [initialCapital, setInitialCapital] = useState(100000);
  const [brokerageBps, setBrokerageBps] = useState(8);
  const [exchangeTaxBps, setExchangeTaxBps] = useState(10);
  const [slippageBps, setSlippageBps] = useState(6);
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runBacktest = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<BacktestResult>('/backtests/run', {
        method: 'POST',
        body: {
          instrumentId,
          strategyType,
          fastPeriod,
          slowPeriod,
          initialCapital,
          positionSizePct: 80,
          brokerageBps,
          exchangeTaxBps,
          slippageBps,
          spreadBps: 4,
          maxAdvParticipationPct: 2,
          inSampleSplitPct: 65,
        },
      });
      setResult(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backtest failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <form onSubmit={runBacktest} className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Walk-Forward Strategy & Backtesting Laboratory</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Chronological next-bar-open execution with brokerage, exchange fees/taxes, bid-ask spread, slippage, and ADV liquidity caps.
            </p>
          </div>
          <button
            type="submit"
            disabled={loading}
            className="px-4 py-2 text-xs font-medium bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white rounded-md whitespace-nowrap"
          >
            {loading ? 'Running Simulation...' : 'Run Backtest'}
          </button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block text-slate-500 mb-1">Instrument</label>
            <select
              value={instrumentId}
              onChange={(e) => setInstrumentId(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
            >
              {instruments.map((i) => (
                <option key={i.id} value={i.id}>{i.symbol} ({i.exchangeCode})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Strategy Rule</label>
            <select
              value={strategyType}
              onChange={(e) => setStrategyType(e.target.value as typeof strategyType)}
              className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
            >
              <option value="SMA_CROSSOVER">SMA Trend Crossover</option>
              <option value="RSI_MEAN_REVERSION">RSI Mean Reversion</option>
              <option value="BREAKOUT_MOMENTUM">Channel Breakout Momentum</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Fast / Slow Window</label>
            <div className="flex gap-1.5">
              <input type="number" value={fastPeriod} min={3} max={40} onChange={(e) => setFastPeriod(Number(e.target.value))} className="w-1/2 px-2 py-1.5 font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded" />
              <input type="number" value={slowPeriod} min={10} max={90} onChange={(e) => setSlowPeriod(Number(e.target.value))} className="w-1/2 px-2 py-1.5 font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded" />
            </div>
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Brokerage / Tax / Slippage (bps)</label>
            <div className="flex gap-1.5">
              <input type="number" value={brokerageBps} onChange={(e) => setBrokerageBps(Number(e.target.value))} className="w-1/3 px-2 py-1.5 font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded" />
              <input type="number" value={exchangeTaxBps} onChange={(e) => setExchangeTaxBps(Number(e.target.value))} className="w-1/3 px-2 py-1.5 font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded" />
              <input type="number" value={slippageBps} onChange={(e) => setSlippageBps(Number(e.target.value))} className="w-1/3 px-2 py-1.5 font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded" />
            </div>
          </div>
        </div>
        {error && <p className="text-xs text-red-600">{error}</p>}
      </form>

      {result && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-6 gap-4">
            {[
              ['Net Total Return', formatSignedPct(result.totalReturnPct)],
              ['In-Sample / OOS', `${formatSignedPct(result.inSampleReturnPct)} / ${formatSignedPct(result.outOfSampleReturnPct)}`],
              ['Sharpe / Sortino', `${result.sharpeRatio} / ${result.sortinoRatio}`],
              ['Max Drawdown', `-${result.maxDrawdownPct}%`],
              ['Win Rate / Trades', `${result.winRatePct}% (${result.totalTrades})`],
              ['Fees & Taxes Paid', formatMoney(result.totalCostsPaid, result.currency)],
            ].map(([label, val]) => (
              <div key={label} className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
                <p className="text-xs text-slate-500">{label}</p>
                <p className="mt-1 text-base font-mono font-semibold tabular-nums">{val}</p>
              </div>
            ))}
          </div>

          <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold">Equity Curve vs Buy-and-Hold Benchmark ({result.symbol})</h3>
              <span className="text-xs text-slate-500">65% In-Sample · 35% Out-of-Sample</span>
            </div>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={result.equityCurve}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} minTickGap={24} />
                  <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11, fill: '#64748b' }} width={72} />
                  <Tooltip contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', fontSize: '12px', color: '#f8fafc' }} />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Line type="monotone" dataKey="equity" name="Strategy Net Equity" stroke="#2563eb" dot={false} strokeWidth={2} />
                  <Line type="monotone" dataKey="benchmark" name="Buy & Hold Benchmark" stroke="#94a3b8" dot={false} strokeWidth={1.5} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-3 text-xs text-slate-500">{result.disclaimer}</p>
          </div>
        </div>
      )}
    </div>
  );
}
