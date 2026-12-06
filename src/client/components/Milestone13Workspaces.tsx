import React, { useEffect, useState } from 'react';
import type { Instrument } from '../../shared/types.ts';
import { apiRequest, formatMoney, formatSignedPct, formatUtcShort, setAuthToken } from '../api.ts';

interface AuthStateProp {
  authenticated: boolean;
  user: { id: string; email: string; displayName: string; role: string } | null;
  requiresFirstRunBootstrap: boolean;
  envPasscodeManaged: boolean;
}

// =============================================================================
// 1. Institutional Research Dossier, Opportunity/Risk Radar & Versioned Reports
// =============================================================================
export function InstitutionalResearchWorkspace({
  initialInstrumentId,
  instruments,
}: {
  initialInstrumentId: string;
  instruments: Instrument[];
}) {
  const [subTab, setSubTab] = useState<'dossier' | 'radar' | 'reports'>('dossier');
  const [instrumentId, setInstrumentId] = useState(initialInstrumentId || 'inst-nasdaq-msft');
  const [dossier, setDossier] = useState<any>(null);
  const [radar, setRadar] = useState<any>(null);
  const [radarFilter, setRadarFilter] = useState<string>('');
  const [reports, setReports] = useState<any[]>([]);
  const [thesisFocus, setThesisFocus] = useState('');
  const [compareBaseId, setCompareBaseId] = useState('');
  const [compareNextId, setCompareNextId] = useState('');
  const [comparison, setComparison] = useState<any>(null);
  const [markdownPreview, setMarkdownPreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const loadDossier = async (id: string) => {
    setLoading(true);
    setMessage(null);
    try {
      const res = await apiRequest<any>(`/research/company/${id}`);
      setDossier(res.data);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Unable to load company dossier.');
    } finally {
      setLoading(false);
    }
  };

  const loadRadar = async (classificationFilter: string) => {
    setLoading(true);
    try {
      const q = classificationFilter ? `?classification=${encodeURIComponent(classificationFilter)}` : '';
      const res = await apiRequest<any>(`/research/radar${q}`);
      setRadar(res.data);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Unable to load Opportunity & Risk Radar.');
    } finally {
      setLoading(false);
    }
  };

  const loadReports = async () => {
    try {
      const res = await apiRequest<{ reports: any[] }>('/research/reports');
      setReports(res.data.reports);
      if (res.data.reports.length >= 2 && !compareBaseId) {
        setCompareBaseId(res.data.reports[1].id);
        setCompareNextId(res.data.reports[0].id);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (subTab === 'dossier') void loadDossier(instrumentId);
    if (subTab === 'radar') void loadRadar(radarFilter);
    if (subTab === 'reports') void loadReports();
  }, [subTab, instrumentId, radarFilter]);

  const handleGenerateReport = async () => {
    setLoading(true);
    setMessage(null);
    try {
      const res = await apiRequest<any>('/research/reports', {
        method: 'POST',
        body: { instrumentId, customThesisFocus: thesisFocus || undefined },
      });
      setMessage(`Saved ${res.data.title} (${res.data.classification}).`);
      setThesisFocus('');
      await loadReports();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to generate research report.');
    } finally {
      setLoading(false);
    }
  };

  const handleCompare = async () => {
    if (!compareBaseId || !compareNextId) return;
    setMessage(null);
    try {
      const res = await apiRequest<any>(
        `/research/reports/compare?baseId=${encodeURIComponent(compareBaseId)}&compareId=${encodeURIComponent(compareNextId)}`
      );
      setComparison(res.data);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Comparison failed.');
    }
  };

  const handleExportMarkdown = async (id: string) => {
    try {
      const res = await fetch(`/api/v1/research/reports/${id}/export?format=markdown`);
      const text = await res.text();
      setMarkdownPreview(text);
    } catch {
      setMessage('Unable to export report.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Institutional Research & Reports</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Provenanced company dossiers, quality-gated Opportunity/Risk Radar, and versioned multi-agent research reports. Non-advisory.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {(['dossier', 'radar', 'reports'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setSubTab(t)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border ${
                subTab === t
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              {t === 'dossier' ? 'Company Dossier' : t === 'radar' ? 'Opportunity & Risk Radar' : 'Versioned Reports'}
            </button>
          ))}
        </div>
      </div>

      {message && (
        <div className="p-3 text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-md">
          {message}
        </div>
      )}

      {subTab === 'dossier' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Instrument</label>
            <select
              value={instrumentId}
              onChange={(e) => setInstrumentId(e.target.value)}
              className="px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
            >
              {instruments.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.symbol} — {i.canonicalName} ({i.exchangeCode})
                </option>
              ))}
            </select>
            <button
              onClick={() => {
                setSubTab('reports');
                void handleGenerateReport();
              }}
              disabled={loading}
              className="px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md"
            >
              Generate Versioned Report
            </button>
          </div>

          {dossier && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
                  <div className="text-[11px] text-slate-500">Canonical Identity</div>
                  <div className="text-sm font-semibold mt-1">{dossier.canonical.symbol} · {dossier.canonical.mic}</div>
                  <div className="text-xs text-slate-500 mt-1">{dossier.canonical.exchangeCode} · {dossier.canonical.currency}</div>
                </div>
                <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
                  <div className="text-[11px] text-slate-500">Data Classification</div>
                  <div className="text-sm font-semibold mt-1">{dossier.dataMode}</div>
                  <div className="text-xs text-slate-500 mt-1">FIGI: {dossier.canonical.figi ?? 'Unmapped'}</div>
                </div>
                <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
                  <div className="text-[11px] text-slate-500">Contract & Session</div>
                  <div className="text-sm font-semibold mt-1 tabular-nums">
                    Lot {dossier.canonical.contractSpecs.lotSize} · Tick {dossier.canonical.contractSpecs.tickSize}
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    {dossier.canonical.contractSpecs.tradingTimezone} ({dossier.canonical.contractSpecs.tradingSessionLocal})
                  </div>
                </div>
                <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
                  <div className="text-[11px] text-slate-500">Data Quality Gate</div>
                  <div className="text-sm font-semibold mt-1">
                    {dossier.dataQuality.healthy ? 'HEALTHY' : 'CRITICAL ISSUES'}
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    {dossier.dataQuality.issues.length} issue(s) flagged
                  </div>
                </div>
              </div>

              <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md space-y-2">
                <h2 className="text-sm font-semibold">Business Overview & Revenue Model</h2>
                <p className="text-xs text-slate-700 dark:text-slate-300">{dossier.businessOverview.summary}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">{dossier.businessOverview.revenueModelSummary}</p>
              </div>

              {(
                [
                  ['Growth & Profitability', dossier.financialMetrics.growthAndProfitability],
                  ['Cash Flow Quality', dossier.financialMetrics.cashFlowQuality],
                  ['Balance Sheet & Liquidity', dossier.financialMetrics.balanceSheetAndLiquidity],
                  ['Valuation Metrics', dossier.financialMetrics.valuationMetrics],
                  ['Governance & Ownership Disclosures', dossier.governanceAndOwnership.items],
                ] as const
              ).map(([title, rows]) => (
                <div key={title} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold">{title}</div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 text-left">
                        <tr>
                          <th className="px-4 py-2 font-medium">Metric</th>
                          <th className="px-4 py-2 font-medium text-right">Value</th>
                          <th className="px-4 py-2 font-medium">Period</th>
                          <th className="px-4 py-2 font-medium">Type</th>
                          <th className="px-4 py-2 font-medium">Source</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {rows.map((m: any) => (
                          <tr key={m.label}>
                            <td className="px-4 py-2 font-medium">
                              <div>{m.label}</div>
                              {m.note && <div className="text-[11px] text-slate-500">{m.note}</div>}
                            </td>
                            <td className="px-4 py-2 text-right tabular-nums">
                              {m.value === null ? 'UNAVAILABLE' : `${m.value} ${m.unit}`}
                            </td>
                            <td className="px-4 py-2 text-slate-500">{m.period}</td>
                            <td className="px-4 py-2 font-medium">{m.figureType}</td>
                            <td className="px-4 py-2 text-slate-500 truncate max-w-[220px]">{m.source}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
                  <h3 className="text-xs font-semibold mb-2">Key Risks</h3>
                  <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 list-disc pl-4">
                    {dossier.keyRisks.map((r: string, idx: number) => (
                      <li key={idx}>{r}</li>
                    ))}
                  </ul>
                </div>
                <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
                  <h3 className="text-xs font-semibold mb-2">Explicit Missing Information</h3>
                  <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 list-disc pl-4">
                    {dossier.missingInformation.map((m: string, idx: number) => (
                      <li key={idx}>{m}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'radar' && radar && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Classification Filter</label>
            <select
              value={radarFilter}
              onChange={(e) => setRadarFilter(e.target.value)}
              className="px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
            >
              <option value="">All Classifications ({radar.items.length})</option>
              <option value="BUY SETUP FOR RESEARCH">BUY SETUP FOR RESEARCH</option>
              <option value="WATCH">WATCH</option>
              <option value="WAIT">WAIT</option>
              <option value="AVOID">AVOID</option>
              <option value="INSUFFICIENT EVIDENCE">INSUFFICIENT EVIDENCE</option>
            </select>
            <span className="text-xs text-slate-500">{radar.nonAdvisoryNotice}</span>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 text-left">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Instrument</th>
                  <th className="px-4 py-2.5 font-medium">Classification</th>
                  <th className="px-4 py-2.5 font-medium text-right">Score</th>
                  <th className="px-4 py-2.5 font-medium text-right">Price</th>
                  <th className="px-4 py-2.5 font-medium text-right">Vol %</th>
                  <th className="px-4 py-2.5 font-medium text-right">Liquidity</th>
                  <th className="px-4 py-2.5 font-medium">Rationale</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {radar.items.map((item: any) => (
                  <tr key={item.instrumentId}>
                    <td className="px-4 py-2.5 font-medium">
                      <div>{item.symbol}</div>
                      <div className="text-[11px] text-slate-500">{item.exchangeCode} · {item.assetClass}</div>
                    </td>
                    <td className="px-4 py-2.5 font-semibold">{item.classification}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{item.compositeResearchScore}/100</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{formatMoney(item.lastPrice, item.currency)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{item.factors.volatilityAnnualizedPct ?? '—'}%</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{item.factors.liquidityScore}/100</td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400 max-w-md">{item.rationale}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'reports' && (
        <div className="space-y-5">
          <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md flex flex-col md:flex-row gap-3">
            <select
              value={instrumentId}
              onChange={(e) => setInstrumentId(e.target.value)}
              className="px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
            >
              {instruments.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.symbol} — {i.canonicalName}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={thesisFocus}
              onChange={(e) => setThesisFocus(e.target.value)}
              placeholder="Optional research focus (e.g., Margin durability & FX sensitivity)"
              className="flex-1 px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
            />
            <button
              onClick={handleGenerateReport}
              disabled={loading}
              className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md whitespace-nowrap"
            >
              {loading ? 'Generating...' : 'Save New Report Version'}
            </button>
          </div>

          {reports.length >= 2 && (
            <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md space-y-3">
              <div className="text-xs font-semibold">Compare Saved Report Versions</div>
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={compareBaseId}
                  onChange={(e) => setCompareBaseId(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
                >
                  {reports.map((r) => (
                    <option key={r.id} value={r.id}>{r.title} ({formatUtcShort(r.createdAtUtc)})</option>
                  ))}
                </select>
                <span className="text-xs text-slate-500">vs</span>
                <select
                  value={compareNextId}
                  onChange={(e) => setCompareNextId(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
                >
                  {reports.map((r) => (
                    <option key={r.id} value={r.id}>{r.title} ({formatUtcShort(r.createdAtUtc)})</option>
                  ))}
                </select>
                <button
                  onClick={handleCompare}
                  className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-md"
                >
                  Run Diff
                </button>
              </div>
              {comparison && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                  <div>
                    <div className="text-slate-500">Classification Change</div>
                    <div className="font-semibold mt-0.5">
                      {comparison.baseReport.classification} → {comparison.compareReport.classification}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Snapshot Price Delta</div>
                    <div className="font-semibold mt-0.5 tabular-nums">
                      {comparison.snapshotPriceDelta} ({formatSignedPct(comparison.snapshotPriceDeltaPct)})
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Confidence Delta</div>
                    <div className="font-semibold mt-0.5 tabular-nums">
                      {comparison.overallConfidenceDelta >= 0 ? '+' : ''}{comparison.overallConfidenceDelta} pts
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="space-y-3">
            {reports.length === 0 ? (
              <div className="p-6 text-xs text-slate-500 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
                No saved versioned reports yet. Generate your first report above to persist and compare versions.
              </div>
            ) : (
              reports.map((r) => (
                <div key={r.id} className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-sm font-semibold">{r.title}</span>
                      <span className="ml-3 text-xs font-medium text-slate-600 dark:text-slate-400">
                        {r.classification} · Overall Confidence {r.payload.confidenceDecomposition.overall}/100
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-slate-500">{formatUtcShort(r.createdAtUtc)}</span>
                      <button
                        onClick={() => handleExportMarkdown(r.id)}
                        className="px-2.5 py-1 text-xs border border-slate-200 dark:border-slate-700 rounded-md"
                      >
                        Export Markdown
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-300">{r.payload.mainConclusion}</p>
                </div>
              ))
            )}
          </div>

          {markdownPreview && (
            <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">Markdown Report Export</span>
                <button
                  onClick={() => setMarkdownPreview(null)}
                  className="text-xs text-slate-500 hover:underline"
                >
                  Close
                </button>
              </div>
              <pre className="text-[11px] overflow-x-auto whitespace-pre-wrap p-3 bg-slate-50 dark:bg-slate-950 rounded border border-slate-200 dark:border-slate-800">
                {markdownPreview}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// =============================================================================
// 2. Configurable Portfolio Digital Twin & Rebalance Comparator
// =============================================================================
export function DigitalTwinLabWorkspace() {
  const [mode, setMode] = useState<'stress' | 'rebalance'>('stress');
  const [presets, setPresets] = useState<any[]>([]);
  const [scenarioName, setScenarioName] = useState('Bear Market (-20%)');
  const [equityShockPct, setEquityShockPct] = useState(-20);
  const [interestRateShockBps, setInterestRateShockBps] = useState(100);
  const [inflationShockPct, setInflationShockPct] = useState(2.0);
  const [inrFxShockPct, setInrFxShockPct] = useState(-6);
  const [commodityShockPct, setCommodityShockPct] = useState(8);
  const [corrMult, setCorrMult] = useState(1.35);
  const [liqHaircut, setLiqHaircut] = useState(1.5);
  const [simResult, setSimResult] = useState<any>(null);

  // Rebalance comparator state
  const [holdings, setHoldings] = useState<any[]>([]);
  const [targetWeights, setTargetWeights] = useState<Record<string, number>>({});
  const [txCostBps, setTxCostBps] = useState(15);
  const [taxJurisdiction, setTaxJurisdiction] = useState<'US_FEDERAL_2026' | 'INDIA_FY2025_26'>('US_FEDERAL_2026');
  const [rebalanceResult, setRebalanceResult] = useState<any>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ presets: any[] }>('/portfolios/digital-twin/presets')
      .then((res) => setPresets(res.data.presets))
      .catch(() => {});

    apiRequest<any>('/portfolios')
      .then((res) => {
        const list = res.data?.summary?.holdings ?? [];
        setHoldings(list);
        const initWeights: Record<string, number> = {};
        for (const h of list) {
          initWeights[h.symbol] = Number(h.weightPct ?? 0);
        }
        setTargetWeights(initWeights);
      })
      .catch(() => {});
  }, []);

  const runStressTest = async (overrideInput?: any) => {
    setErrorMsg(null);
    const body = overrideInput ?? {
      portfolioId: 'port-global-core',
      scenarioName,
      equityShockPct,
      interestRateShockBps,
      inflationShockPct,
      fxShockPctByCurrency: { INR: inrFxShockPct },
      commodityShockPct,
      correlationBreakdownMultiplier: corrMult,
      liquidityHaircutPct: liqHaircut,
    };
    try {
      const res = await apiRequest<any>('/portfolios/digital-twin/simulate', {
        method: 'POST',
        body,
      });
      setSimResult(res.data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Stress simulation failed.');
    }
  };

  useEffect(() => {
    void runStressTest();
  }, []);

  const runRebalanceCompare = async () => {
    setErrorMsg(null);
    try {
      const res = await apiRequest<any>('/portfolios/digital-twin/compare', {
        method: 'POST',
        body: {
          portfolioId: 'port-global-core',
          proposedWeightsBySymbol: targetWeights,
          transactionCostBps: txCostBps,
          taxJurisdiction,
        },
      });
      setRebalanceResult(res.data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Allocation comparison failed.');
    }
  };

  const totalProposedWeight = Object.values(targetWeights).reduce((acc, n) => acc + (Number.isFinite(n) ? n : 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Portfolio Digital Twin Lab</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            SIMULATED_RESEARCH multi-factor stress testing and hypothetical allocation comparator. No automatic rebalancing or live trade execution.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setMode('stress')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md border ${
              mode === 'stress'
                ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
            }`}
          >
            Configurable Stress Simulator
          </button>
          <button
            onClick={() => setMode('rebalance')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md border ${
              mode === 'rebalance'
                ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
            }`}
          >
            Rebalance Comparator
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 text-xs border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 rounded-md">
          {errorMsg}
        </div>
      )}

      {mode === 'stress' && (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2">
            {presets.map((p) => (
              <button
                key={p.id}
                onClick={() => {
                  setScenarioName(p.input.scenarioName);
                  setEquityShockPct(p.input.equityShockPct);
                  setInterestRateShockBps(p.input.interestRateShockBps);
                  setInflationShockPct(p.input.inflationShockPct);
                  setInrFxShockPct(p.input.fxShockPctByCurrency?.INR ?? 0);
                  setCommodityShockPct(p.input.commodityShockPct ?? 0);
                  setCorrMult(p.input.correlationBreakdownMultiplier ?? 1.2);
                  setLiqHaircut(p.input.liquidityHaircutPct ?? 1.0);
                  void runStressTest({ portfolioId: 'port-global-core', ...p.input });
                }}
                className="px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:border-slate-400"
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
            <label className="space-y-1">
              <span className="text-slate-500">Equity Shock (%)</span>
              <input
                type="number"
                value={equityShockPct}
                onChange={(e) => setEquityShockPct(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-transparent tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500">Interest Rate Shock (bps)</span>
              <input
                type="number"
                value={interestRateShockBps}
                onChange={(e) => setInterestRateShockBps(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-transparent tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500">Inflation Shock (%)</span>
              <input
                type="number"
                step="0.5"
                value={inflationShockPct}
                onChange={(e) => setInflationShockPct(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-transparent tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500">INR FX vs USD (%)</span>
              <input
                type="number"
                value={inrFxShockPct}
                onChange={(e) => setInrFxShockPct(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-transparent tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500">Commodity Shock (%)</span>
              <input
                type="number"
                value={commodityShockPct}
                onChange={(e) => setCommodityShockPct(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-transparent tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500">Correlation Breakdown (1.0–2.5x)</span>
              <input
                type="number"
                step="0.1"
                min="1"
                max="2.5"
                value={corrMult}
                onChange={(e) => setCorrMult(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-transparent tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500">Liquidity Haircut (%)</span>
              <input
                type="number"
                step="0.5"
                min="0"
                max="30"
                value={liqHaircut}
                onChange={(e) => setLiqHaircut(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-transparent tabular-nums"
              />
            </label>
            <div className="flex items-end">
              <button
                onClick={() => void runStressTest()}
                className="w-full px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md"
              >
                Run Simulation
              </button>
            </div>
          </div>

          {simResult && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
                  <div className="text-[11px] text-slate-500">Baseline Portfolio Value</div>
                  <div className="text-lg font-semibold tabular-nums mt-1">{formatMoney(simResult.baselineValueUsd, 'USD')}</div>
                </div>
                <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
                  <div className="text-[11px] text-slate-500">Stressed Value ({simResult.dataMode})</div>
                  <div className="text-lg font-semibold tabular-nums mt-1">{formatMoney(simResult.stressedValueUsd, 'USD')}</div>
                  <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                    Real (inflation-adj): {formatMoney(simResult.realPurchasingPowerValueUsd, 'USD')}
                  </div>
                </div>
                <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
                  <div className="text-[11px] text-slate-500">Estimated Scenario Impact</div>
                  <div className="text-lg font-semibold tabular-nums mt-1">
                    {formatMoney(simResult.absoluteChangeUsd, 'USD')} ({formatSignedPct(simResult.pctChange)})
                  </div>
                </div>
                <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
                  <div className="text-[11px] text-slate-500">Concentration (HHI)</div>
                  <div className="text-lg font-semibold tabular-nums mt-1">
                    {simResult.concentrationMetrics.baselineHhi} → {simResult.concentrationMetrics.stressedHhi}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Top 3 Weight: {simResult.concentrationMetrics.top3WeightPct}%
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold">
                    Asset-Class Contribution
                  </div>
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 text-left">
                      <tr>
                        <th className="px-4 py-2">Asset Class</th>
                        <th className="px-4 py-2 text-right">Baseline</th>
                        <th className="px-4 py-2 text-right">Impact</th>
                        <th className="px-4 py-2 text-right">% of Port</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {simResult.assetClassContribution.map((a: any) => (
                        <tr key={a.assetClass}>
                          <td className="px-4 py-2 font-medium">{a.assetClass}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{formatMoney(a.baselineUsd, 'USD')}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{formatMoney(a.impactUsd, 'USD')}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{formatSignedPct(a.impactPctOfPortfolio)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold">
                    Currency & FX Translation Attribution
                  </div>
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 text-left">
                      <tr>
                        <th className="px-4 py-2">Currency</th>
                        <th className="px-4 py-2 text-right">Baseline</th>
                        <th className="px-4 py-2 text-right">Total Impact</th>
                        <th className="px-4 py-2 text-right">FX Impact</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {simResult.currencyContribution.map((c: any) => (
                        <tr key={c.currency}>
                          <td className="px-4 py-2 font-medium">{c.currency}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{formatMoney(c.baselineUsd, 'USD')}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{formatMoney(c.impactUsd, 'USD')}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{formatMoney(c.fxImpactUsd, 'USD')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
                  <div className="font-semibold mb-2">Liquidity Concerns & Assumptions</div>
                  <ul className="space-y-1 text-slate-600 dark:text-slate-400 list-disc pl-4">
                    {simResult.liquidityConcerns.map((x: string, i: number) => <li key={i}>{x}</li>)}
                    {simResult.assumptions.map((x: string, i: number) => <li key={`a-${i}`}>{x}</li>)}
                  </ul>
                </div>
                <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
                  <div className="font-semibold mb-2">Model Limitations ({simResult.dataMode})</div>
                  <ul className="space-y-1 text-slate-600 dark:text-slate-400 list-disc pl-4">
                    {simResult.limitations.map((x: string, i: number) => <li key={i}>{x}</li>)}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {mode === 'rebalance' && (
        <div className="space-y-5">
          <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs font-semibold">
                Proposed Target Allocation Weights (Allocated: {totalProposedWeight.toFixed(1)}% · Implied Cash: {Math.max(0, 100 - totalProposedWeight).toFixed(1)}%)
              </div>
              <div className="flex items-center gap-3 text-xs">
                <label className="flex items-center gap-1.5">
                  <span className="text-slate-500">Cost (bps)</span>
                  <input
                    type="number"
                    value={txCostBps}
                    onChange={(e) => setTxCostBps(Number(e.target.value))}
                    className="w-16 px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-transparent tabular-nums"
                  />
                </label>
                <select
                  value={taxJurisdiction}
                  onChange={(e) => setTaxJurisdiction(e.target.value as 'US_FEDERAL_2026' | 'INDIA_FY2025_26')}
                  className="px-2.5 py-1 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-900"
                >
                  <option value="US_FEDERAL_2026">US Federal 2026</option>
                  <option value="INDIA_FY2025_26">India FY2025-26</option>
                </select>
                <button
                  onClick={runRebalanceCompare}
                  className="px-3 py-1.5 font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md"
                >
                  Compare Allocation
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              {holdings.map((h) => (
                <label key={h.symbol} className="p-2.5 border border-slate-200 dark:border-slate-800 rounded space-y-1">
                  <div className="flex justify-between">
                    <span className="font-medium">{h.symbol}</span>
                    <span className="text-slate-500 tabular-nums">Now {Number(h.weightPct ?? 0).toFixed(1)}%</span>
                  </div>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={targetWeights[h.symbol] ?? 0}
                    onChange={(e) =>
                      setTargetWeights((prev) => ({ ...prev, [h.symbol]: Number(e.target.value) }))
                    }
                    className="w-full px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-transparent tabular-nums"
                  />
                </label>
              ))}
            </div>
          </div>

          {rebalanceResult && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
                  <div className="text-[11px] text-slate-500">Volatility Proxy Shift</div>
                  <div className="text-sm font-semibold tabular-nums mt-1">
                    {rebalanceResult.riskComparison.currentWeightedVolProxyPct}% → {rebalanceResult.riskComparison.proposedWeightedVolProxyPct}%
                  </div>
                </div>
                <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
                  <div className="text-[11px] text-slate-500">Concentration HHI Shift</div>
                  <div className="text-sm font-semibold tabular-nums mt-1">
                    {rebalanceResult.riskComparison.currentHhi} → {rebalanceResult.riskComparison.proposedHhi}
                  </div>
                </div>
                <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
                  <div className="text-[11px] text-slate-500">Estimated Turnover & Cost</div>
                  <div className="text-sm font-semibold tabular-nums mt-1">
                    {formatMoney(rebalanceResult.estimatedTurnoverUsd, 'USD')} · Cost {formatMoney(rebalanceResult.estimatedTransactionCostUsd, 'USD')}
                  </div>
                </div>
                <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
                  <div className="text-[11px] text-slate-500">Illustrative Tax Notice</div>
                  <div className="text-sm font-semibold tabular-nums mt-1">
                    {formatMoney(rebalanceResult.taxImpactNotice.estimatedCapitalGainsTaxUsd, 'USD')}
                  </div>
                  <div className="text-[11px] text-slate-500">{rebalanceResult.executionStatus}</div>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 text-left">
                    <tr>
                      <th className="px-4 py-2">Symbol</th>
                      <th className="px-4 py-2 text-right">Current %</th>
                      <th className="px-4 py-2 text-right">Proposed %</th>
                      <th className="px-4 py-2 text-right">Implied Trade (USD)</th>
                      <th className="px-4 py-2">Simulated Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {rebalanceResult.proposedTrades.map((t: any) => (
                      <tr key={t.symbol}>
                        <td className="px-4 py-2 font-medium">{t.symbol} ({t.currency})</td>
                        <td className="px-4 py-2 text-right tabular-nums">{t.currentWeightPct}%</td>
                        <td className="px-4 py-2 text-right tabular-nums">{t.proposedWeightPct}%</td>
                        <td className="px-4 py-2 text-right tabular-nums">{formatMoney(t.impliedTradeUsd, 'USD')}</td>
                        <td className="px-4 py-2 font-medium">{t.action}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// =============================================================================
// 3. Controlled Beta Account, Service Status, Feedback & Admin Operations
// =============================================================================
export function BetaOperationsAndAccountWorkspace({
  authState,
  onAuthChanged,
}: {
  authState: AuthStateProp;
  onAuthChanged: () => Promise<void>;
}) {
  const isAdmin = authState.user?.role === 'ADMIN';
  const [subTab, setSubTab] = useState<'status' | 'account' | 'admin'>('status');
  const [serviceStatus, setServiceStatus] = useState<any>(null);
  const [adaptersData, setAdaptersData] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);
  const [adminOverview, setAdminOverview] = useState<any>(null);
  const [opsAlerts, setOpsAlerts] = useState<any>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Registration form (with invite code + consent)
  const [regEmail, setRegEmail] = useState('');
  const [regName, setRegName] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regInvite, setRegInvite] = useState('');
  const [regConsent, setRegConsent] = useState(true);

  // Feedback form
  const [fbCategory, setFbCategory] = useState<'BUG' | 'FEATURE' | 'DATA_QUALITY' | 'UX'>('BUG');
  const [fbSeverity, setFbSeverity] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'>('MEDIUM');
  const [fbTitle, setFbTitle] = useState('');
  const [fbDesc, setFbDesc] = useState('');

  // Admin invite form
  const [invEmail, setInvEmail] = useState('');
  const [invRole, setInvRole] = useState<'VIEWER' | 'ANALYST'>('VIEWER');
  const [exportJson, setExportJson] = useState<string | null>(null);

  const loadStatusAndAdapters = async () => {
    try {
      const [sRes, aRes] = await Promise.all([
        apiRequest<any>('/status/services'),
        apiRequest<any>('/markets/providers/adapters'),
      ]);
      setServiceStatus(sRes.data);
      setAdaptersData(aRes.data);
    } catch {
      // ignore
    }
  };

  const loadProfile = async () => {
    if (!authState.authenticated) return;
    try {
      const res = await apiRequest<any>('/account/profile');
      setProfile(res.data.profile);
    } catch {
      // ignore
    }
  };

  const loadAdmin = async () => {
    if (!isAdmin) return;
    try {
      const [ov, al] = await Promise.all([
        apiRequest<any>('/admin/beta/overview'),
        apiRequest<any>('/ops/alerts'),
      ]);
      setAdminOverview(ov.data);
      setOpsAlerts(al.data);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to load admin operations.');
    }
  };

  useEffect(() => {
    void loadStatusAndAdapters();
  }, []);

  useEffect(() => {
    if (subTab === 'account') void loadProfile();
    if (subTab === 'admin') void loadAdmin();
  }, [subTab, authState.authenticated, isAdmin]);

  const handleBetaRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const res = await apiRequest<{ token: string; user: any }>('/auth/register', {
        method: 'POST',
        body: {
          email: regEmail,
          displayName: regName,
          password: regPassword,
          inviteCode: regInvite || undefined,
          acceptConsent: regConsent,
        },
      });
      setAuthToken(res.data.token);
      await onAuthChanged();
      setNotice(`Registered beta account as ${res.data.user.role}.`);
      setRegPassword('');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Registration blocked.');
    }
  };

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      await apiRequest('/feedback', {
        method: 'POST',
        body: { category: fbCategory, severity: fbSeverity, title: fbTitle, description: fbDesc },
      });
      setFbTitle('');
      setFbDesc('');
      setNotice('Feedback submitted and logged for beta triage.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to submit feedback.');
    }
  };

  const handleExportAccount = async () => {
    try {
      const res = await apiRequest<any>('/account/export');
      setExportJson(JSON.stringify(res.data, null, 2));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Export failed.');
    }
  };

  const handleAcceptConsent = async () => {
    try {
      const res = await apiRequest<any>('/account/profile', { method: 'PATCH', body: { acceptConsent: true } });
      setProfile(res.data.profile);
      setNotice('Updated Terms & Privacy consent recorded.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Consent update failed.');
    }
  };

  const handleCreateInvite = async () => {
    try {
      const res = await apiRequest<any>('/admin/beta/invitations', {
        method: 'POST',
        body: { email: invEmail || null, assignedRole: invRole, expiresInDays: 14 },
      });
      setNotice(`Created invite code ${res.data.code} (${res.data.assignedRole}).`);
      setInvEmail('');
      await loadAdmin();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Invite creation failed.');
    }
  };

  const handleUpdateBetaMode = async (mode: 'OPEN' | 'INVITE_ONLY' | 'CLOSED') => {
    try {
      await apiRequest('/admin/beta/config', { method: 'PATCH', body: { registrationMode: mode } });
      setNotice(`Beta registration mode updated to ${mode}.`);
      await loadAdmin();
      await loadStatusAndAdapters();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Config update failed.');
    }
  };

  const handleToggleFlag = async (flagKey: string, enabled: boolean) => {
    try {
      await apiRequest(`/admin/beta/feature-flags/${flagKey}`, { method: 'PUT', body: { enabled } });
      setNotice(`Feature flag '${flagKey}' set to ${enabled ? 'ENABLED' : 'DISABLED'}.`);
      await loadAdmin();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Feature flag update rejected.');
    }
  };

  const handleUserStatus = async (userId: string, status: 'ACTIVE' | 'SUSPENDED') => {
    try {
      await apiRequest(`/admin/beta/users/${userId}/status`, { method: 'PATCH', body: { status } });
      setNotice(`User status updated to ${status}.`);
      await loadAdmin();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Status update failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Controlled Beta, Feeds & Operations</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Live service availability, global market-data adapter registry, beta account controls, feedback, and admin operations.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setSubTab('status')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md border ${
              subTab === 'status'
                ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
            }`}
          >
            Service & Feed Status
          </button>
          <button
            onClick={() => setSubTab('account')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md border ${
              subTab === 'account'
                ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
            }`}
          >
            Account & Feedback
          </button>
          {isAdmin && (
            <button
              onClick={() => setSubTab('admin')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border ${
                subTab === 'admin'
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
              }`}
            >
              Admin Beta Ops & Alerts
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div className="p-3 text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-md">
          {notice}
        </div>
      )}

      {subTab === 'status' && serviceStatus && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs font-semibold">Platform Service Availability</span>
              <span className="text-xs text-slate-500">
                Beta Mode: {serviceStatus.betaConfig?.registrationMode} · Checked {formatUtcShort(serviceStatus.checkedAtUtc)}
              </span>
            </div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 text-left">
                <tr>
                  <th className="px-4 py-2">Service Component</th>
                  <th className="px-4 py-2">Status</th>
                  <th className="px-4 py-2">Operational Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {serviceStatus.components.map((c: any) => (
                  <tr key={c.component}>
                    <td className="px-4 py-2.5 font-medium">{c.component}</td>
                    <td className="px-4 py-2.5 font-semibold">{c.status}</td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">{c.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {adaptersData && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-x-auto">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold">
                Global Market-Data Provider Adapter Registry
              </div>
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 text-left">
                  <tr>
                    <th className="px-4 py-2">Provider</th>
                    <th className="px-4 py-2">Classification</th>
                    <th className="px-4 py-2">Health</th>
                    <th className="px-4 py-2">Exchanges</th>
                    <th className="px-4 py-2 text-right">Requests / Failures</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {adaptersData.adapters.map((a: any) => (
                    <tr key={a.providerId}>
                      <td className="px-4 py-2 font-medium">{a.providerName}</td>
                      <td className="px-4 py-2">{a.classification}</td>
                      <td className="px-4 py-2 font-semibold">{a.health}</td>
                      <td className="px-4 py-2 text-slate-500">{a.exchanges.join(', ')}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{a.requestsTotal} / {a.failuresTotal}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subTab === 'account' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {!authState.authenticated ? (
            <form
              onSubmit={handleBetaRegister}
              className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md space-y-3 text-xs"
            >
              <h2 className="text-sm font-semibold">Register Controlled Beta Account</h2>
              <p className="text-slate-500">
                New accounts receive least-privilege VIEWER (or invited ANALYST) access. Admin privileges are never self-assigned.
              </p>
              <input
                type="email"
                required
                placeholder="Email address"
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded bg-transparent"
              />
              <input
                type="text"
                required
                placeholder="Display name"
                value={regName}
                onChange={(e) => setRegName(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded bg-transparent"
              />
              <input
                type="password"
                required
                minLength={8}
                placeholder="Password (min 8 chars)"
                value={regPassword}
                onChange={(e) => setRegPassword(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded bg-transparent"
              />
              <input
                type="text"
                placeholder="Beta Invite Code (required in INVITE_ONLY mode)"
                value={regInvite}
                onChange={(e) => setRegInvite(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded bg-transparent"
              />
              <label className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
                <input type="checkbox" checked={regConsent} onChange={(e) => setRegConsent(e.target.checked)} />
                <span>I acknowledge the non-advisory research terms & privacy notice.</span>
              </label>
              <button
                type="submit"
                className="px-4 py-2 font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md"
              >
                Create Beta Account
              </button>
            </form>
          ) : (
            <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md space-y-3 text-xs">
              <h2 className="text-sm font-semibold">Account Profile, Consent & Data Portability</h2>
              {profile && (
                <div className="space-y-1.5 text-slate-600 dark:text-slate-300">
                  <div><span className="text-slate-500">Email:</span> {profile.email}</div>
                  <div><span className="text-slate-500">Role / Status:</span> {profile.role} · {profile.status}</div>
                  <div><span className="text-slate-500">Terms / Privacy:</span> {profile.termsVersion} / {profile.privacyVersion}</div>
                  <div><span className="text-slate-500">Consent Accepted:</span> {formatUtcShort(profile.consentAcceptedAtUtc)}</div>
                </div>
              )}
              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  onClick={handleAcceptConsent}
                  className="px-3 py-1.5 border border-slate-200 dark:border-slate-700 rounded-md"
                >
                  Confirm Latest Consent
                </button>
                <button
                  onClick={handleExportAccount}
                  className="px-3 py-1.5 border border-slate-200 dark:border-slate-700 rounded-md"
                >
                  Export Account Data (JSON)
                </button>
              </div>
              {exportJson && (
                <pre className="max-h-48 overflow-auto p-2.5 text-[11px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded">
                  {exportJson}
                </pre>
              )}
            </div>
          )}

          <form
            onSubmit={handleSubmitFeedback}
            className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md space-y-3 text-xs"
          >
            <h2 className="text-sm font-semibold">Submit Beta Feedback or Bug Report</h2>
            <div className="grid grid-cols-2 gap-3">
              <select
                value={fbCategory}
                onChange={(e) => setFbCategory(e.target.value as any)}
                className="px-3 py-2 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-900"
              >
                <option value="BUG">BUG</option>
                <option value="DATA_QUALITY">DATA_QUALITY</option>
                <option value="FEATURE">FEATURE</option>
                <option value="UX">UX</option>
              </select>
              <select
                value={fbSeverity}
                onChange={(e) => setFbSeverity(e.target.value as any)}
                className="px-3 py-2 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-900"
              >
                <option value="LOW">LOW</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="HIGH">HIGH</option>
                <option value="CRITICAL">CRITICAL</option>
              </select>
            </div>
            <input
              type="text"
              required
              minLength={4}
              placeholder="Short summary title"
              value={fbTitle}
              onChange={(e) => setFbTitle(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded bg-transparent"
            />
            <textarea
              required
              minLength={10}
              rows={3}
              placeholder="Steps to reproduce or research workflow feedback..."
              value={fbDesc}
              onChange={(e) => setFbDesc(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded bg-transparent"
            />
            <button
              type="submit"
              disabled={!authState.authenticated}
              className="px-4 py-2 font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md disabled:opacity-50"
            >
              {authState.authenticated ? 'Submit Feedback' : 'Sign In to Submit Feedback'}
            </button>
          </form>
        </div>
      )}

      {subTab === 'admin' && isAdmin && adminOverview && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
            <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
              <div className="text-slate-500">Beta Users (Active / Cap)</div>
              <div className="text-lg font-semibold tabular-nums mt-1">
                {adminOverview.metrics.activeUsers} / {adminOverview.betaConfig.maxBetaUsers}
              </div>
            </div>
            <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
              <div className="text-slate-500">Active Invitations</div>
              <div className="text-lg font-semibold tabular-nums mt-1">{adminOverview.metrics.activeInvitations}</div>
            </div>
            <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
              <div className="text-slate-500">AI Runs / Total Spend</div>
              <div className="text-lg font-semibold tabular-nums mt-1">
                {adminOverview.metrics.aiTotalRuns} · ${adminOverview.metrics.aiTotalCostUsd}
              </div>
            </div>
            <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md">
              <div className="text-slate-500">Operational Health</div>
              <div className="text-lg font-semibold mt-1">{opsAlerts?.overallHealth ?? 'HEALTHY'}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md space-y-3">
              <div className="font-semibold">Beta Access Mode & Invite Generator</div>
              <div className="flex gap-2">
                {(['OPEN', 'INVITE_ONLY', 'CLOSED'] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => void handleUpdateBetaMode(m)}
                    className={`px-3 py-1.5 rounded border ${
                      adminOverview.betaConfig.registrationMode === m
                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <div className="flex gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <input
                  type="email"
                  placeholder="Optional target email"
                  value={invEmail}
                  onChange={(e) => setInvEmail(e.target.value)}
                  className="flex-1 px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-transparent"
                />
                <select
                  value={invRole}
                  onChange={(e) => setInvRole(e.target.value as 'VIEWER' | 'ANALYST')}
                  className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-900"
                >
                  <option value="VIEWER">VIEWER</option>
                  <option value="ANALYST">ANALYST</option>
                </select>
                <button
                  onClick={handleCreateInvite}
                  className="px-3 py-1.5 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded"
                >
                  Generate Invite
                </button>
              </div>
            </div>

            <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md space-y-2">
              <div className="font-semibold">Feature Flags (Safety-Gated)</div>
              <div className="space-y-1.5">
                {adminOverview.featureFlags.map((f: any) => (
                  <div key={f.flagKey} className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
                    <div>
                      <div className="font-medium">{f.label}</div>
                      <div className="text-[11px] text-slate-500">{f.flagKey} · {f.rolloutStage}</div>
                    </div>
                    <button
                      onClick={() => void handleToggleFlag(f.flagKey, !f.enabled)}
                      className="px-2.5 py-1 border border-slate-200 dark:border-slate-700 rounded"
                    >
                      {f.enabled ? 'Disable' : 'Enable'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-x-auto">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold">
              Workspace Users & Beta Access Revocation
            </div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 text-left">
                <tr>
                  <th className="px-4 py-2">Email</th>
                  <th className="px-4 py-2">Role</th>
                  <th className="px-4 py-2">Status</th>
                  <th className="px-4 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {adminOverview.users.map((u: any) => (
                  <tr key={u.id}>
                    <td className="px-4 py-2 font-medium">{u.email}</td>
                    <td className="px-4 py-2">{u.role}</td>
                    <td className="px-4 py-2 font-semibold">{u.status}</td>
                    <td className="px-4 py-2 text-right">
                      {u.id !== authState.user?.id && (
                        <button
                          onClick={() => void handleUserStatus(u.id, u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE')}
                          className="px-2.5 py-1 border border-slate-200 dark:border-slate-700 rounded"
                        >
                          {u.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {opsAlerts && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-x-auto">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold">
                Actionable Operational Alerts ({opsAlerts.alerts.length})
              </div>
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 text-left">
                  <tr>
                    <th className="px-4 py-2">Severity</th>
                    <th className="px-4 py-2">Category</th>
                    <th className="px-4 py-2">Alert</th>
                    <th className="px-4 py-2">Required Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {opsAlerts.alerts.map((al: any) => (
                    <tr key={al.id}>
                      <td className="px-4 py-2 font-semibold">{al.severity}</td>
                      <td className="px-4 py-2">{al.category}</td>
                      <td className="px-4 py-2">
                        <div className="font-medium">{al.title}</div>
                        <div className="text-[11px] text-slate-500">{al.detail}</div>
                      </td>
                      <td className="px-4 py-2 text-slate-600 dark:text-slate-400">{al.actionRequired}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
