import React, { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ExternalLink, Lock, Shield, Sparkles } from 'lucide-react';
import type { DigitalTwinScenarioResult, Instrument, PortfolioHolding } from '../../shared/types.ts';
import { apiRequest, formatMoney, formatSignedPct, formatUtcShort, setAuthToken } from '../api.ts';
import { signInWithGooglePopup, signOutFirebaseClient } from '../../lib/firebase.ts';

export function PortfolioDigitalTwinWorkspace({
  onSelectInstrument,
}: {
  onSelectInstrument: (id: string) => void;
}) {
  const [data, setData] = useState<{
    portfolio: { id: string; name: string; baseCurrency: string; cashUsd: number; benchmarkSymbol: string };
    holdings: PortfolioHolding[];
    summary: {
      totalEquityUsd: number;
      investedUsd: number;
      cashUsd: number;
      cashAllocationPct: number;
      totalUnrealizedPnlUsd: number;
      concentrationHhi: number;
      concentrationRating: string;
      byAssetClass: Record<string, number>;
      byCurrency: Record<string, number>;
    };
    digitalTwin: DigitalTwinScenarioResult[];
    taxLots: Array<Record<string, unknown>>;
  } | null>(null);

  useEffect(() => {
    apiRequest<NonNullable<typeof data>>('/portfolios').then((res) => setData(res.data));
  }, []);

  if (!data) return <div className="p-8 text-xs text-slate-500">Loading multi-currency portfolio & Digital Twin...</div>;

  const allocData = Object.entries(data.summary.byAssetClass).map(([name, val]) => ({
    name,
    valueUsd: Math.round(val),
  }));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <p className="text-xs text-slate-500">Total Equity (USD Base)</p>
          <p className="mt-1.5 text-2xl font-mono font-semibold tabular-nums">{formatMoney(data.summary.totalEquityUsd, 'USD')}</p>
          <p className="mt-1 text-xs text-slate-500">{data.portfolio.name}</p>
        </div>
        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <p className="text-xs text-slate-500">Cash Reserve ({data.summary.cashAllocationPct}%)</p>
          <p className="mt-1.5 text-2xl font-mono font-semibold tabular-nums">{formatMoney(data.summary.cashUsd, 'USD')}</p>
          <p className="mt-1 text-xs text-slate-500">Never assume all cash is investable</p>
        </div>
        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <p className="text-xs text-slate-500">Unrealized P&L (Reference FX)</p>
          <p className={`mt-1.5 text-2xl font-mono font-semibold tabular-nums ${data.summary.totalUnrealizedPnlUsd >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
            {formatMoney(data.summary.totalUnrealizedPnlUsd, 'USD')}
          </p>
          <p className="mt-1 text-xs text-slate-500">Benchmark: {data.portfolio.benchmarkSymbol}</p>
        </div>
        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <p className="text-xs text-slate-500">Concentration (HHI Index)</p>
          <p className="mt-1.5 text-2xl font-mono font-semibold tabular-nums">{data.summary.concentrationHhi}</p>
          <p className="mt-1 text-xs text-slate-500">Profile: {data.summary.concentrationRating}</p>
        </div>
      </div>

      {/* Multi-Currency Holdings Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold">Multi-Currency Holdings Aggregation</h2>
        </div>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <th className="py-2.5 px-5">Instrument</th>
              <th className="py-2.5 px-4">Asset Class · Sector</th>
              <th className="py-2.5 px-4 text-right">Qty</th>
              <th className="py-2.5 px-4 text-right">Avg Cost / Last</th>
              <th className="py-2.5 px-4 text-right">Value (USD)</th>
              <th className="py-2.5 px-4 text-right">Weight</th>
              <th className="py-2.5 px-5 text-right">Unrealized P&L</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.holdings.map((h) => (
              <tr key={h.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer" onClick={() => onSelectInstrument(h.instrumentId)}>
                <td className="py-2.5 px-5">
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{h.symbol}</span>
                  <span className="block text-[11px] text-slate-500">{h.canonicalName}</span>
                </td>
                <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">{h.assetClass} · {h.sector}</td>
                <td className="py-2.5 px-4 text-right font-mono tabular-nums">{h.quantity.toLocaleString()}</td>
                <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                  {formatMoney(h.avgCost, h.currency)} / {formatMoney(h.lastPrice, h.currency)}
                </td>
                <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium">{formatMoney(h.marketValueBaseUsd, 'USD')}</td>
                <td className="py-2.5 px-4 text-right font-mono tabular-nums">{h.weightPct}%</td>
                <td className={`py-2.5 px-5 text-right font-mono tabular-nums font-medium ${h.unrealizedPnlBaseUsd >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                  {formatMoney(h.unrealizedPnlBaseUsd, 'USD')} ({formatSignedPct(h.unrealizedPnlPct)})
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Allocation Bar + Portfolio Digital Twin Hypothetical Scenarios */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <h2 className="text-sm font-semibold">Asset-Class Exposure (USD)</h2>
          <div className="h-64 mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={allocData} layout="vertical" margin={{ left: 10, right: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 10, fill: '#64748b' }} width={100} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', fontSize: '12px', color: '#f8fafc' }} />
                <Bar dataKey="valueUsd" fill="#2563eb" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
            <p className="font-medium text-slate-700 dark:text-slate-300 mb-1">Currency Exposure (USD Equivalent)</p>
            <div className="flex flex-wrap gap-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">
              {Object.entries(data.summary.byCurrency).map(([ccy, amt]) => (
                <span key={ccy}>{ccy}: {formatMoney(amt, 'USD')}</span>
              ))}
            </div>
          </div>
        </section>

        <section className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold">Portfolio Digital Twin — Hypothetical Stress Scenarios</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Deterministic scenario stress-testing only — clearly labeled as hypothetical scenarios, never predictions.
            </p>
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2.5 px-5">Hypothetical Scenario</th>
                <th className="py-2.5 px-4 text-right">Stressed Equity</th>
                <th className="py-2.5 px-4 text-right">Impact</th>
                <th className="py-2.5 px-5">Liquidity & Concentration Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.digitalTwin.map((sc) => (
                <tr key={sc.scenarioId}>
                  <td className="py-3 px-5">
                    <p className="font-medium text-slate-900 dark:text-slate-100">{sc.name}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">{sc.description}</p>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{formatMoney(sc.stressedValueUsd, 'USD')}</td>
                  <td className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${sc.impactUsd < 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                    {formatMoney(sc.impactUsd, 'USD')} ({formatSignedPct(sc.impactPct)})
                  </td>
                  <td className="py-3 px-5 text-slate-500 max-w-xs">{sc.liquidityNote}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}

export function FundsSipBondsWorkspace({
  onSelectInstrument,
}: {
  onSelectInstrument: (id: string) => void;
}) {
  const [funds, setFunds] = useState<Instrument[]>([]);
  const [sips, setSips] = useState<Array<Record<string, unknown>>>([]);
  const [monthly, setMonthly] = useState(50000);
  const [retPct, setRetPct] = useState(11.5);
  const [infPct, setInfPct] = useState(6.0);
  const [years, setYears] = useState(15);
  const [stepUp, setStepUp] = useState(10);
  const [sim, setSim] = useState<{
    totalInvested: number;
    nominalCorpus: number;
    realPurchasingPowerCorpus: number;
    yearlySchedule: Array<{ year: number; invested: number; nominalValue: number; inflationAdjustedValue: number }>;
    note: string;
  } | null>(null);

  useEffect(() => {
    apiRequest<{ fundsAndBonds: Instrument[]; sips: Array<Record<string, unknown>> }>('/wealth/overview').then((res) => {
      setFunds(res.data.fundsAndBonds);
      setSips(res.data.sips);
    });
  }, []);

  useEffect(() => {
    apiRequest<NonNullable<typeof sim>>('/wealth/sip-simulate', {
      method: 'POST',
      body: {
        monthlyContribution: monthly,
        expectedAnnualReturnPct: retPct,
        annualInflationPct: infPct,
        years,
        annualStepUpPct: stepUp,
      },
    }).then((res) => setSim(res.data));
  }, [monthly, retPct, infPct, years, stepUp]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg space-y-3 text-xs">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">SIP Inflation-Adjusted Projection</h2>
          <p className="text-slate-500">Models annual step-up and real purchasing power erosion.</p>
          <div>
            <label className="block text-slate-500 mb-1">Monthly Contribution (INR)</label>
            <input type="number" value={monthly} onChange={(e) => setMonthly(Number(e.target.value))} className="w-full px-3 py-1.5 font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-slate-500 mb-1">Expected Return %</label>
              <input type="number" step="0.5" value={retPct} onChange={(e) => setRetPct(Number(e.target.value))} className="w-full px-3 py-1.5 font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded" />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Inflation %</label>
              <input type="number" step="0.5" value={infPct} onChange={(e) => setInfPct(Number(e.target.value))} className="w-full px-3 py-1.5 font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-slate-500 mb-1">Horizon (Years)</label>
              <input type="number" min={1} max={40} value={years} onChange={(e) => setYears(Number(e.target.value))} className="w-full px-3 py-1.5 font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded" />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Annual Step-Up %</label>
              <input type="number" min={0} max={25} value={stepUp} onChange={(e) => setStepUp(Number(e.target.value))} className="w-full px-3 py-1.5 font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded" />
            </div>
          </div>
          {sim && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5 font-mono tabular-nums">
              <div className="flex justify-between"><span className="font-sans text-slate-500">Total Invested</span><span>{formatMoney(sim.totalInvested, 'INR')}</span></div>
              <div className="flex justify-between"><span className="font-sans text-slate-500">Nominal Corpus</span><span className="font-semibold text-blue-700 dark:text-blue-400">{formatMoney(sim.nominalCorpus, 'INR')}</span></div>
              <div className="flex justify-between"><span className="font-sans text-slate-500">Real Purchasing Power</span><span className="font-semibold text-emerald-700 dark:text-emerald-400">{formatMoney(sim.realPurchasingPowerCorpus, 'INR')}</span></div>
            </div>
          )}
        </section>

        <section className="lg:col-span-2 p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <h2 className="text-sm font-semibold mb-1">Nominal vs Inflation-Adjusted Wealth Trajectory</h2>
          <p className="text-xs text-slate-500 mb-4">{sim?.note}</p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={sim?.yearlySchedule ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                <XAxis dataKey="year" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} width={76} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', fontSize: '12px', color: '#f8fafc' }} />
                <Area type="monotone" dataKey="nominalValue" name="Nominal Value" stroke="#2563eb" fill="#2563eb" fillOpacity={0.14} />
                <Area type="monotone" dataKey="inflationAdjustedValue" name="Real (Inflation Adjusted)" stroke="#16a34a" fill="#16a34a" fillOpacity={0.14} />
                <Area type="monotone" dataKey="invested" name="Capital Invested" stroke="#64748b" fill="transparent" strokeDasharray="4 4" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Mutual Funds, ETFs, REITs & Bonds Intelligence Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold">Mutual Funds, ETFs, REITs & Fixed Income Universe</h2>
            <p className="text-xs text-slate-500 mt-0.5">Active SIP Schedules: {sips.length} · Click any bond or fund for YTM, Duration, Tracking Error & Overlap</p>
          </div>
        </div>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <th className="py-2.5 px-5">Instrument</th>
              <th className="py-2.5 px-4">Category</th>
              <th className="py-2.5 px-4 text-right">NAV / Price</th>
              <th className="py-2.5 px-4">Key Structural Attributes</th>
              <th className="py-2.5 px-5 text-right">Analytics</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {funds.map((f) => (
              <tr key={f.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="py-3 px-5">
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{f.symbol}</span>
                  <span className="block text-[11px] text-slate-500">{f.canonicalName}</span>
                </td>
                <td className="py-3 px-4">{f.subClass} · {f.exchangeCode}</td>
                <td className="py-3 px-4 text-right font-mono tabular-nums">{formatMoney(f.lastPrice, f.currency)}</td>
                <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                  {Object.entries(f.metadata).slice(0, 3).map(([k, v]) => `${k}: ${String(v)}`).join(' · ')}
                </td>
                <td className="py-3 px-5 text-right">
                  <button onClick={() => onSelectInstrument(f.id)} className="text-blue-700 dark:text-blue-400 font-medium hover:underline">
                    Open Model
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

export function WealthTaxJournalWorkspace() {
  const [overview, setOverview] = useState<{
    goals: Array<Record<string, unknown>>;
    journal: Array<Record<string, unknown>>;
    behaviouralWarnings: Array<{ code: string; severity: string; message: string }>;
    taxEstimates: { india: Record<string, unknown>; us: Record<string, unknown> };
  } | null>(null);

  const [jurisdiction, setJurisdiction] = useState<
    'INDIA_FY2024_25' | 'INDIA_FY2025_26' | 'INDIA_FY2026_27' | 'US_FEDERAL_2025' | 'US_FEDERAL_2026'
  >('INDIA_FY2025_26');
  const [filingStatus, setFilingStatus] = useState<'SINGLE' | 'MARRIED_FILING_JOINTLY' | 'HEAD_OF_HOUSEHOLD'>('SINGLE');
  const [stGain, setStGain] = useState(85000);
  const [ltGain, setLtGain] = useState(290000);
  const [taxResult, setTaxResult] = useState<Record<string, unknown> | null>(null);

  // Journal form
  const [symbol, setSymbol] = useState('RELIANCE.NS');
  const [thesis, setThesis] = useState('');
  const [emotion, setEmotion] = useState<'CALM' | 'DISCIPLINED' | 'CAUTIOUS' | 'FOMO' | 'ANXIOUS' | 'REVENGE'>('DISCIPLINED');
  const [lessons, setLessons] = useState('');
  const [outcomePnl, setOutcomePnl] = useState('');

  const load = async () => {
    const res = await apiRequest<NonNullable<typeof overview>>('/wealth/overview');
    setOverview(res.data);
  };

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    const isIndia = jurisdiction.startsWith('INDIA_');
    apiRequest<Record<string, unknown>>('/wealth/tax-estimate', {
      method: 'POST',
      body: {
        jurisdiction,
        realizedShortTermGain: stGain,
        realizedLongTermGain: ltGain,
        currency: isIndia ? 'INR' : 'USD',
        filingStatus: isIndia ? undefined : filingStatus,
      },
    }).then((res) => setTaxResult(res.data));
  }, [jurisdiction, filingStatus, stGain, ltGain]);

  const addJournalEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!thesis.trim() || !lessons.trim()) return;
    await apiRequest('/wealth/journal', {
      method: 'POST',
      body: {
        instrumentSymbol: symbol,
        thesis,
        decisionType: 'POST_MORTEM',
        emotionTag: emotion,
        outcomePnl: outcomePnl ? Number(outcomePnl) : null,
        lessonsLearned: lessons,
      },
    });
    setThesis('');
    setLessons('');
    setOutcomePnl('');
    await load();
  };

  if (!overview) return <div className="p-8 text-xs text-slate-500">Loading wealth planning, tax & journal workspace...</div>;

  return (
    <div className="space-y-6">
      {/* Financial Goals & Jurisdiction Tax Estimator */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg space-y-4">
          <h2 className="text-sm font-semibold">Financial Goals & Retirement Readiness</h2>
          <div className="space-y-4">
            {overview.goals.map((g) => {
              const target = Number(g.target_amount);
              const curr = Number(g.current_amount);
              const pct = Math.min(100, Math.round((curr / Math.max(1, target)) * 100));
              const ccy = String(g.currency);
              return (
                <div key={String(g.id)} className="pb-3 border-b border-slate-100 dark:border-slate-800 last:border-0">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-slate-900 dark:text-slate-100">{String(g.title)}</span>
                    <span className="font-mono tabular-nums text-slate-500">Target {String(g.target_year)}</span>
                  </div>
                  <div className="mt-2 h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full bg-blue-600 rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="mt-1.5 flex justify-between text-[11px] font-mono tabular-nums text-slate-500">
                    <span>Saved {formatMoney(curr, ccy)} ({pct}%)</span>
                    <span>Target {formatMoney(target, ccy)} · Monthly {formatMoney(Number(g.monthly_contribution), ccy)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Jurisdiction-Aware Tax Estimator</h2>
            <div className="flex items-center gap-2">
              <select
                value={jurisdiction}
                onChange={(e) => setJurisdiction(e.target.value as typeof jurisdiction)}
                className="px-2.5 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
              >
                <option value="INDIA_FY2024_25">India FY 2024-25 (Historical INR)</option>
                <option value="INDIA_FY2025_26">India FY 2025-26 (Verified INR)</option>
                <option value="INDIA_FY2026_27">India FY 2026-27 (Blocked — Unverified)</option>
                <option value="US_FEDERAL_2025">US Federal 2025 (IRS Rev. Proc. 2024-40)</option>
                <option value="US_FEDERAL_2026">US Federal 2026 (Unverified Reference)</option>
              </select>
              {jurisdiction.startsWith('US_') && (
                <select
                  value={filingStatus}
                  onChange={(e) => setFilingStatus(e.target.value as typeof filingStatus)}
                  className="px-2 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                >
                  <option value="SINGLE">Single</option>
                  <option value="MARRIED_FILING_JOINTLY">Married Jointly</option>
                  <option value="HEAD_OF_HOUSEHOLD">Head of Household</option>
                </select>
              )}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-500 mb-1">Realized Short-Term Gains</label>
              <input type="number" value={stGain} onChange={(e) => setStGain(Number(e.target.value))} className="w-full px-3 py-1.5 font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded" />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Realized Long-Term Gains</label>
              <input type="number" value={ltGain} onChange={(e) => setLtGain(Number(e.target.value))} className="w-full px-3 py-1.5 font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded" />
            </div>
          </div>
          {taxResult && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5 font-mono tabular-nums">
              <div className="flex justify-between">
                <span className="font-sans text-slate-500">Verification Status</span>
                <span className={String(taxResult.verificationStatus) === 'BLOCKED_UNVERIFIED_RULE' ? 'text-amber-700 dark:text-amber-400 font-semibold' : 'text-emerald-700 dark:text-emerald-400'}>
                  {String(taxResult.verificationStatus)}
                </span>
              </div>
              <div className="flex justify-between"><span className="font-sans text-slate-500">Rule Version</span><span>{String(taxResult.effectiveRuleVersion)}</span></div>
              <div className="flex justify-between">
                <span className="font-sans text-slate-500">STCG / LTCG Tax</span>
                <span>
                  {taxResult.shortTermTax === null ? 'BLOCKED' : formatMoney(Number(taxResult.shortTermTax), String(taxResult.currency))}
                  {' / '}
                  {taxResult.longTermTax === null ? 'BLOCKED' : formatMoney(Number(taxResult.longTermTax), String(taxResult.currency))}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-slate-500">Total Estimated Tax</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {taxResult.totalEstimatedTax === null ? 'BLOCKED (Pending Verified Rule)' : formatMoney(Number(taxResult.totalEstimatedTax), String(taxResult.currency))}
                </span>
              </div>
              <p className="font-sans text-[11px] text-slate-500 pt-1">{String(taxResult.disclaimer)}</p>
            </div>
          )}
        </section>
      </div>

      {/* Investment Journal & Behavioural Risk Engine */}
      <section className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">Investment Journal & Behavioural Risk Detector</h2>
            <p className="text-xs text-slate-500">Tracks thesis discipline and flags overtrading or revenge-trading clusters.</p>
          </div>
        </div>

        {overview.behaviouralWarnings.length > 0 && (
          <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-md space-y-1">
            {overview.behaviouralWarnings.map((w) => (
              <p key={w.code} className="text-xs text-amber-800 dark:text-amber-300 font-medium">
                {w.code}: {w.message}
              </p>
            ))}
          </div>
        )}

        <form onSubmit={addJournalEntry} className="grid grid-cols-1 md:grid-cols-6 gap-2 text-xs">
          <input value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder="Symbol" className="px-2.5 py-1.5 font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded" />
          <select value={emotion} onChange={(e) => setEmotion(e.target.value as typeof emotion)} className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded">
            <option value="DISCIPLINED">Disciplined</option>
            <option value="CALM">Calm</option>
            <option value="CAUTIOUS">Cautious</option>
            <option value="FOMO">FOMO</option>
            <option value="ANXIOUS">Anxious</option>
            <option value="REVENGE">Revenge</option>
          </select>
          <input value={thesis} onChange={(e) => setThesis(e.target.value)} placeholder="Investment thesis..." className="md:col-span-2 px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded" />
          <input value={lessons} onChange={(e) => setLessons(e.target.value)} placeholder="Lessons learned..." className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded" />
          <button type="submit" className="px-3 py-1.5 font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded">Log Entry</button>
        </form>

        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {overview.journal.map((j) => (
            <div key={String(j.id)} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <p className="font-medium text-slate-900 dark:text-slate-100">
                  <span className="font-mono">{String(j.instrument_symbol)}</span> · {String(j.decision_type)} · State: {String(j.emotion_tag)}
                </p>
                <p className="text-slate-600 dark:text-slate-300 mt-0.5">{String(j.thesis)}</p>
                <p className="text-slate-500 mt-0.5">Lesson: {String(j.lessons_learned)}</p>
              </div>
              <span className="font-mono text-[11px] text-slate-500 shrink-0">{formatUtcShort(String(j.created_at_utc))}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export function FinanceCopilotWorkspace() {
  const [question, setQuestion] = useState('How should I evaluate my emergency fund reserve and INR vs USD currency concentration before increasing SIPs?');
  const [reply, setReply] = useState<{
    answer: string;
    citations: Array<{ title: string; url: string }>;
    promptInjectionStatus: string;
    generatedAtUtc: string;
    disclaimer: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<NonNullable<typeof reply>>('/ai/copilot', {
        method: 'POST',
        body: { question },
      });
      setReply(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Copilot request failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <form onSubmit={ask} className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg space-y-3">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-blue-600" />
          <h2 className="text-sm font-semibold">Personal Finance & Wealth Intelligence Copilot</h2>
        </div>
        <p className="text-xs text-slate-500">
          Grounded in your workspace portfolio structure and goals. Protects emergency reserves and enforces non-advisory boundaries.
        </p>
        <textarea
          rows={3}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          className="w-full p-3 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
        />
        <button
          type="submit"
          disabled={loading}
          className="px-4 py-2 text-xs font-medium bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white rounded-md"
        >
          {loading ? 'Analyzing Wealth Context...' : 'Ask Copilot'}
        </button>
        {error && <p className="text-xs text-red-600">{error}</p>}
      </form>

      {reply && (
        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg space-y-4">
          <div className="flex justify-between text-xs text-slate-500">
            <span>Prompt Guard: {reply.promptInjectionStatus}</span>
            <span className="font-mono">{formatUtcShort(reply.generatedAtUtc)}</span>
          </div>
          <p className="text-sm leading-relaxed whitespace-pre-line text-slate-800 dark:text-slate-200">{reply.answer}</p>
          {reply.citations.length > 0 && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-xs space-y-1">
              <p className="font-semibold text-slate-700 dark:text-slate-300">References</p>
              {reply.citations.map((c) => (
                <a key={c.url} href={c.url} target="_blank" rel="noopener noreferrer" className="block text-blue-700 dark:text-blue-400 hover:underline">
                  {c.title} <ExternalLink className="w-3 h-3 inline" />
                </a>
              ))}
            </div>
          )}
          <p className="text-[11px] text-slate-500">{reply.disclaimer}</p>
        </div>
      )}
    </div>
  );
}

export function GovernanceAndSecurityWorkspace({
  authState,
  onAuthChanged,
}: {
  authState: {
    authenticated: boolean;
    user: { id: string; email: string; displayName: string; role: string } | null;
    requiresFirstRunBootstrap: boolean;
    envPasscodeManaged: boolean;
  };
  onAuthChanged: () => Promise<void>;
}) {
  const [gov, setGov] = useState<{
    alerts: Array<Record<string, unknown>>;
    entitlements: Array<Record<string, unknown>>;
    incidents: Array<Record<string, unknown>>;
    auditLogs: Array<Record<string, unknown>>;
    brokers: Array<Record<string, unknown>>;
    providers: Array<Record<string, unknown>>;
    docsRegistry: Array<{ path: string; sizeBytes: number }>;
  } | null>(null);

  // Auth form state
  const [email, setEmail] = useState('abhimanyusin20@gmail.com');
  const [displayName, setDisplayName] = useState('Workspace Administrator');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authMsg, setAuthMsg] = useState<string | null>(null);

  // New alert state
  const [alertSymbol, setAlertSymbol] = useState('TCS.NS');
  const [alertCond, setAlertCond] = useState('');

  const load = async () => {
    const res = await apiRequest<NonNullable<typeof gov>>('/governance/overview');
    setGov(res.data);
  };

  useEffect(() => {
    void load();
  }, []);

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthMsg(null);
    try {
      const res = await apiRequest<{ token: string; user: { email: string } }>('/auth/bootstrap', {
        method: 'POST',
        body: { email, displayName, password },
      });
      setAuthToken(res.data.token);
      setPassword('');
      setAuthMsg(`Workspace Admin claimed for ${res.data.user.email}. Session held securely in memory.`);
      await onAuthChanged();
      await load();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Admin setup failed.');
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthMsg(null);
    try {
      const res = await apiRequest<{ token: string; user: { email: string } }>('/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      setAuthToken(res.data.token);
      setPassword('');
      setAuthMsg(`Signed in as ${res.data.user.email}.`);
      await onAuthChanged();
      await load();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Invalid credentials.');
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setAuthMsg(null);
    try {
      const fb = await signInWithGooglePopup();
      setAuthToken(fb.idToken);
      setAuthMsg(`Signed in with Google as ${fb.email}.`);
      await onAuthChanged();
      await load();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
    }
  };

  const handleLogout = async () => {
    await apiRequest('/auth/logout', { method: 'POST' });
    await signOutFirebaseClient().catch(() => {});
    setAuthToken(null);
    await onAuthChanged();
    await load();
  };

  const handleAddAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!alertCond.trim()) return;
    await apiRequest('/alerts', {
      method: 'POST',
      body: { instrumentSymbol: alertSymbol, conditionText: alertCond, severity: 'MEDIUM' },
    });
    setAlertCond('');
    await load();
  };

  if (!gov) return <div className="p-8 text-xs text-slate-500">Loading security, brokers, entitlements & audit trails...</div>;

  return (
    <div className="space-y-6">
      {/* Authentication & First-Run Admin Claim */}
      <section className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-blue-700 dark:text-blue-400" />
            <h2 className="text-sm font-semibold">Workspace Security & Role-Based Access Control</h2>
          </div>
          {authState.authenticated && (
            <button onClick={handleLogout} className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-md">
              Revoke Session & Sign Out
            </button>
          )}
        </div>

        {authState.authenticated && authState.user ? (
          <p className="text-xs text-emerald-700 dark:text-emerald-400">
            Authenticated as <span className="font-mono font-semibold">{authState.user.email}</span> ({authState.user.role}) · Bearer session held in memory (zero localStorage persistence).
          </p>
        ) : authState.requiresFirstRunBootstrap ? (
          <form onSubmit={handleBootstrap} className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
            <div className="md:col-span-4 text-slate-600 dark:text-slate-400">
              First-run setup: Claim the workspace Admin account to unlock Risk Guardian edits, Kill Switch toggles, and Quant Model promotion. Password is hashed server-side via scrypt.
            </div>
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Admin email" className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded" />
            <input type="text" required value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Display name" className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded" />
            <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Set password (min 8 chars)" className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded" />
            <button type="submit" className="px-4 py-1.5 font-medium bg-blue-700 hover:bg-blue-800 text-white rounded">Claim Admin Workspace</button>
          </form>
        ) : (
          <div className="space-y-3">
            <form onSubmit={handleLogin} className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded" />
              <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password / Admin Passcode" className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded" />
              <button type="submit" className="px-4 py-1.5 font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded">Sign In</button>
            </form>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleGoogleSignIn}
                className="px-4 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded"
              >
                Continue with Google (Firebase Auth)
              </button>
            </div>
          </div>
        )}
        {authMsg && <p className="text-xs text-emerald-700 dark:text-emerald-400">{authMsg}</p>}
        {authError && <p className="text-xs text-red-600 dark:text-red-400">{authError}</p>}
      </section>

      {/* Broker Adapter Registry */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <Lock className="w-4 h-4 text-slate-500" />
          <h2 className="text-sm font-semibold">Broker & Execution Adapter Registry (Division 12)</h2>
        </div>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <th className="py-2.5 px-5">Broker Adapter</th>
              <th className="py-2.5 px-4">Region / Exchanges</th>
              <th className="py-2.5 px-4">Live Execution Status</th>
              <th className="py-2.5 px-5">Compliance & Credential Requirement</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {gov.brokers.map((b) => (
              <tr key={String(b.id)}>
                <td className="py-3 px-5 font-medium text-slate-900 dark:text-slate-100">{String(b.broker_name)}</td>
                <td className="py-3 px-4 text-slate-500">{String(b.region)} · {String(b.supported_exchanges)}</td>
                <td className={`py-3 px-4 font-mono font-semibold ${String(b.live_execution_status) === 'BLOCKED' ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                  {String(b.live_execution_status)}
                </td>
                <td className="py-3 px-5 text-slate-600 dark:text-slate-400">{String(b.blocker_reason)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Alerts & Entitlements */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg space-y-3 text-xs">
          <h2 className="text-sm font-semibold">Portfolio & Market Alerts</h2>
          <form onSubmit={handleAddAlert} className="flex gap-2">
            <input value={alertSymbol} onChange={(e) => setAlertSymbol(e.target.value)} className="w-28 px-2.5 py-1.5 font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded" />
            <input value={alertCond} onChange={(e) => setAlertCond(e.target.value)} placeholder="Condition e.g. Alert if RSI < 30..." className="flex-1 px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded" />
            <button type="submit" className="px-3 py-1.5 font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded">Add</button>
          </form>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {gov.alerts.map((a) => (
              <div key={String(a.id)} className="py-2 flex justify-between gap-2">
                <span><strong className="font-mono">{String(a.instrument_symbol)}</strong> — {String(a.condition_text)}</span>
                <span className="font-mono text-slate-500">{String(a.severity)}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg space-y-3 text-xs">
          <h2 className="text-sm font-semibold">5-Tier Business Entitlements Architecture (Division 18)</h2>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {gov.entitlements.map((t) => (
              <div key={String(t.tier_id)} className="py-2 flex items-center justify-between gap-2">
                <div>
                  <p className="font-medium text-slate-900 dark:text-slate-100">{String(t.name)}</p>
                  <p className="text-[11px] text-slate-500">{String(t.audience)}</p>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <p className="font-semibold">${Number(t.monthly_price_usd)}/mo</p>
                  <p className="text-[11px] text-slate-500">{String(t.ai_runs_per_month)} AI runs · {String(t.backtests_per_day)} BTs/day</p>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Immutable Audit Trail & Docs Registry */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold">Immutable Security & Financial Audit Trail</h2>
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2 px-5">UTC</th>
                <th className="py-2 px-4">Event</th>
                <th className="py-2 px-4">Actor / Role</th>
                <th className="py-2 px-5">Entity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono text-[11px]">
              {gov.auditLogs.slice(0, 15).map((l) => (
                <tr key={String(l.id)}>
                  <td className="py-2 px-5 text-slate-500">{formatUtcShort(String(l.created_at_utc))}</td>
                  <td className="py-2 px-4 font-semibold text-slate-800 dark:text-slate-200">{String(l.event_type)}</td>
                  <td className="py-2 px-4 text-slate-500">{String(l.actor_role)}</td>
                  <td className="py-2 px-5 text-slate-500 truncate max-w-[180px]">{String(l.entity_type)}:{String(l.entity_id).slice(0, 12)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <h2 className="text-sm font-semibold mb-1">Master Architecture Docs ({gov.docsRegistry.length})</h2>
          <p className="text-xs text-slate-500 mb-3">Audited Milestone 0 specification registry in repo</p>
          <ul className="space-y-1.5 font-mono text-[11px] text-slate-600 dark:text-slate-400">
            {gov.docsRegistry.map((d) => (
              <li key={d.path} className="flex justify-between gap-2">
                <span className="truncate">{d.path}</span>
                <span className="shrink-0 text-slate-400">{(d.sizeBytes / 1024).toFixed(1)} KB</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
