import React, { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, Calendar, Filter, RefreshCw, Search, ShieldAlert } from 'lucide-react';
import type {
  BondAnalytics,
  CorporateAction,
  ExchangeInfo,
  FundamentalSnapshot,
  Instrument,
  OhlcvBar,
  OptionGreeks,
  TechnicalIndicators,
} from '../../shared/types.ts';
import { apiRequest, formatMoney, formatSignedPct, formatUtcShort } from '../api.ts';

interface OverviewPayload {
  exchanges: ExchangeInfo[];
  fxReferenceRatesToUsd: Record<string, number>;
  assetClassCounts: Record<string, number>;
  topMovers: Instrument[];
  riskRadar: Array<{
    instrumentId: string;
    symbol: string;
    canonicalName: string;
    assetClass: string;
    currency: string;
    lastPrice: number;
    changePct: number;
    volatilityAnnualizedPct: number | null;
    rsi14: number | null;
    trendRegime: string;
  }>;
  opportunityRadar: Array<{
    instrumentId: string;
    symbol: string;
    canonicalName: string;
    assetClass: string;
    currency: string;
    lastPrice: number;
    changePct: number;
    volatilityAnnualizedPct: number | null;
    rsi14: number | null;
    trendRegime: string;
  }>;
}

export function DashboardWorkspace({
  onSelectInstrument,
  onNavigate,
}: {
  onSelectInstrument: (id: string) => void;
  onNavigate: (tab: string) => void;
}) {
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [portfolioStats, setPortfolioStats] = useState<{
    totalEquityUsd: number;
    cashUsd: number;
    totalUnrealizedPnlUsd: number;
    concentrationRating: string;
  } | null>(null);
  const [riskRules, setRiskRules] = useState<{ killSwitchActive: boolean; capitalPreservationMode: boolean; maxTradeRiskPct: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [mktRes, portRes, riskRes] = await Promise.all([
        apiRequest<OverviewPayload>('/markets/overview'),
        apiRequest<{ summary: { totalEquityUsd: number; cashUsd: number; totalUnrealizedPnlUsd: number; concentrationRating: string } }>('/portfolios'),
        apiRequest<{ rules: { killSwitchActive: boolean; capitalPreservationMode: boolean; maxTradeRiskPct: number } }>('/risk/status'),
      ]);
      setOverview(mktRes.data);
      setPortfolioStats(portRes.data.summary);
      setRiskRules(riskRes.data.rules);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-24 bg-slate-200/70 dark:bg-slate-800/70 rounded-lg" />
          ))}
        </div>
        <div className="h-64 bg-slate-200/70 dark:bg-slate-800/70 rounded-lg" />
      </div>
    );
  }

  if (error || !overview) {
    return (
      <div className="p-6 bg-white dark:bg-slate-900 border border-red-300 dark:border-red-900 rounded-lg">
        <p className="text-sm font-medium text-red-700 dark:text-red-400">{error ?? 'Dashboard data unavailable.'}</p>
        <button
          onClick={load}
          className="mt-3 px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md hover:opacity-90"
        >
          Retry
        </button>
      </div>
    );
  }

  const totalAssets = Object.values(overview.assetClassCounts).reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-8">
      {/* Executive Summary Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Paper Portfolio Equity (USD)</p>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoney(portfolioStats?.totalEquityUsd, 'USD')}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Unrealized {formatMoney(portfolioStats?.totalUnrealizedPnlUsd, 'USD')} · Cash {formatMoney(portfolioStats?.cashUsd, 'USD')}
          </p>
        </div>

        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Global Instrument Universe</p>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {totalAssets} Instruments
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            7 Asset Classes · {overview.exchanges.length} Global Venues
          </p>
        </div>

        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Risk Guardian Posture</p>
          <p className={`mt-2 text-2xl font-semibold ${riskRules?.killSwitchActive ? 'text-red-600 dark:text-red-400' : riskRules?.capitalPreservationMode ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
            {riskRules?.killSwitchActive ? 'Kill Switch Active' : riskRules?.capitalPreservationMode ? 'Preservation Mode' : 'Nominal Active'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Max Trade Risk {riskRules?.maxTradeRiskPct}% · Deterministic Veto
          </p>
        </div>

        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Live Execution & Data Policy</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 dark:text-slate-100">Research & Paper</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Simulated OHLCV · Live Brokers Locked
          </p>
        </div>
      </div>

      {/* Global Exchange Session Grid */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Global Exchange Session Engine</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Primary focus on India (NSE/BSE) & United States (NYSE/NASDAQ) with structured global expansion registries
            </p>
          </div>
          <button
            onClick={() => onNavigate('explorer')}
            className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
          >
            Explore All Assets
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-5">Exchange</th>
                <th className="py-2.5 px-4">Region / Tier</th>
                <th className="py-2.5 px-4">Currency</th>
                <th className="py-2.5 px-4">Local Hours</th>
                <th className="py-2.5 px-5 text-right">Session Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-sm">
              {overview.exchanges.map((ex) => (
                <tr key={ex.code} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-2.5 px-5">
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{ex.code}</span>
                    <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">{ex.name}</span>
                  </td>
                  <td className="py-2.5 px-4 text-xs text-slate-600 dark:text-slate-300">
                    {ex.country} · {ex.tier === 'PRIMARY' ? 'Primary' : 'Expansion Ready'}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-xs text-slate-700 dark:text-slate-300">{ex.currency}</td>
                  <td className="py-2.5 px-4 font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                    {ex.openTimeLocal}–{ex.closeTimeLocal} {ex.timezone}
                  </td>
                  <td className="py-2.5 px-5 text-right text-xs font-medium">
                    <span className={ex.isOpenNow ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}>
                      {ex.nextSessionNote}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Opportunity Radar vs Risk Radar */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Opportunity Radar (Research Candidates)</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Uptrend regime with non-overbought RSI-14 (&lt; 70)</p>
            </div>
            <button onClick={() => onNavigate('scanner')} className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline">
              Open Scanner
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {overview.opportunityRadar.length === 0 ? (
              <p className="p-5 text-xs text-slate-500">No instruments currently match uptrend non-overbought criteria.</p>
            ) : (
              overview.opportunityRadar.map((item) => (
                <button
                  key={item.instrumentId}
                  onClick={() => onSelectInstrument(item.instrumentId)}
                  className="w-full px-5 py-3 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/40 text-left transition-colors"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">{item.symbol}</span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">{item.assetClass}</span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{item.canonicalName}</p>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{formatMoney(item.lastPrice, item.currency)}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      RSI {item.rsi14 ?? '—'} · Vol {item.volatilityAnnualizedPct ?? '—'}%
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Risk Radar (Elevated Volatility Watch)</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Highest 20-day annualized realized volatility across universe</p>
            </div>
            <button onClick={() => onNavigate('risk')} className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline">
              Risk Guardian
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {overview.riskRadar.map((item) => (
              <button
                key={item.instrumentId}
                onClick={() => onSelectInstrument(item.instrumentId)}
                className="w-full px-5 py-3 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/40 text-left transition-colors"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">{item.symbol}</span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">{item.trendRegime}</span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{item.canonicalName}</p>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <p className={`text-sm font-semibold ${(item.volatilityAnnualizedPct ?? 0) > 35 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-slate-100'}`}>
                    {item.volatilityAnnualizedPct ?? '—'}% Vol
                  </p>
                  <p className={`text-xs ${item.changePct >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                    1D {formatSignedPct(item.changePct)}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

const ASSET_CLASS_TABS = [
  { id: 'ALL', label: 'All Assets' },
  { id: 'EQUITY', label: 'Equities' },
  { id: 'FIXED_INCOME', label: 'Fixed Income' },
  { id: 'FX', label: 'FX' },
  { id: 'COMMODITY', label: 'Commodities' },
  { id: 'DERIVATIVE', label: 'Derivatives' },
  { id: 'FUND_REAL_ASSET', label: 'Funds & REITs' },
  { id: 'DIGITAL_ASSET', label: 'Digital Assets' },
];

export function AssetExplorerWorkspace({
  onSelectInstrument,
}: {
  onSelectInstrument: (id: string) => void;
}) {
  const [assetClass, setAssetClass] = useState('ALL');
  const [exchange, setExchange] = useState('ALL');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<Instrument[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const q = new URLSearchParams();
        if (assetClass !== 'ALL') q.set('assetClass', assetClass);
        if (exchange !== 'ALL') q.set('exchange', exchange);
        if (search.trim()) q.set('search', search.trim());
        const res = await apiRequest<{ items: Instrument[] }>(`/instruments?${q.toString()}`);
        setItems(res.data.items);
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [assetClass, exchange, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg">
          {ASSET_CLASS_TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setAssetClass(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                assetClass === t.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter symbol, name, sector..."
              className="pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md w-56 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
            />
          </div>
          <select
            value={exchange}
            onChange={(e) => setExchange(e.target.value)}
            aria-label="Filter by exchange"
            className="px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none"
          >
            <option value="ALL">All Venues</option>
            <option value="NSE">NSE (India)</option>
            <option value="BSE">BSE (India)</option>
            <option value="NASDAQ">NASDAQ (US)</option>
            <option value="NYSE">NYSE (US)</option>
            <option value="LSE">LSE (UK)</option>
            <option value="TSE">TSE (Japan)</option>
            <option value="GLOBAL_OTC">Global OTC</option>
          </select>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">Loading canonical instrument registry...</div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">No instruments match the current filters.</p>
            <button
              onClick={() => { setAssetClass('ALL'); setExchange('ALL'); setSearch(''); }}
              className="mt-3 px-4 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-5">Instrument</th>
                <th className="py-3 px-4">Venue · Class</th>
                <th className="py-3 px-4">Sector</th>
                <th className="py-3 px-4 text-right">Reference Price</th>
                <th className="py-3 px-4 text-right">1D Change</th>
                <th className="py-3 px-4 text-right">20D Avg Vol</th>
                <th className="py-3 px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-sm">
              {items.map((inst) => (
                <tr key={inst.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-5">
                    <p className="font-mono font-semibold text-slate-900 dark:text-slate-100">{inst.symbol}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{inst.canonicalName}</p>
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                    {inst.exchangeCode} · {inst.subClass}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">{inst.sector}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                    {formatMoney(inst.lastPrice, inst.currency)}
                  </td>
                  <td className={`py-3 px-4 text-right font-mono tabular-nums text-xs font-medium ${inst.changePct >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                    {formatSignedPct(inst.changePct)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400">
                    {inst.volume20dAvg.toLocaleString()}
                  </td>
                  <td className="py-3 px-5 text-right">
                    <button
                      onClick={() => onSelectInstrument(inst.id)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
                    >
                      Research <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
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

interface ResearchBundle {
  instrument: Instrument;
  ohlcv: OhlcvBar[];
  technicals: TechnicalIndicators;
  fundamentals: FundamentalSnapshot | null;
  bondAnalytics: BondAnalytics | null;
  optionGreeks: OptionGreeks | null;
  corporateActions: CorporateAction[];
  peers: Instrument[];
}

export function InstrumentResearchWorkspace({
  instrumentId,
  onSelectInstrument,
  onRunAiForInstrument,
  onTradePaperInstrument,
}: {
  instrumentId: string;
  onSelectInstrument: (id: string) => void;
  onRunAiForInstrument: (id: string) => void;
  onTradePaperInstrument: (id: string) => void;
}) {
  const [bundle, setBundle] = useState<ResearchBundle | null>(null);
  const [provenance, setProvenance] = useState<{
    providerId: string;
    providerName: string;
    dataStatus: string;
    observationTimestampUtc: string;
    dataAgeSeconds: number;
    dataFreshnessLabel: string;
    marketSession: string;
    marketSessionIsOpen: boolean;
    marketSessionNote: string;
    lastSuccessfulSyncUtc: string | null;
    entitlementStatus: string;
    displayRights: string;
    redistributionRights: string;
    isLiveAuthorized: boolean;
    displayNotice: string;
    dataLimitations: string[];
  } | null>(null);
  const [asOfDate, setAsOfDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const q = asOfDate ? `?asOfDate=${encodeURIComponent(asOfDate)}` : '';
        const [res, provRes] = await Promise.all([
          apiRequest<ResearchBundle>(`/instruments/${encodeURIComponent(instrumentId)}${q}`),
          apiRequest<{
            providerId: string;
            providerName: string;
            dataStatus: string;
            observationTimestampUtc: string;
            dataAgeSeconds: number;
            dataFreshnessLabel: string;
            marketSession: string;
            marketSessionIsOpen: boolean;
            marketSessionNote: string;
            lastSuccessfulSyncUtc: string | null;
            entitlementStatus: string;
            displayRights: string;
            redistributionRights: string;
            isLiveAuthorized: boolean;
            displayNotice: string;
            dataLimitations: string[];
          }>(`/markets/provenance/${encodeURIComponent(instrumentId)}`).catch(() => null),
        ]);
        setBundle(res.data);
        setProvenance(provRes?.data ?? null);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Unable to load instrument research.');
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [instrumentId, asOfDate]);

  if (loading) {
    return <div className="p-8 text-xs text-slate-500">Loading multi-asset research dossier...</div>;
  }
  if (error || !bundle) {
    return <div className="p-6 text-sm text-red-600">{error ?? 'Instrument not found.'}</div>;
  }

  const { instrument, ohlcv, technicals, fundamentals, bondAnalytics, optionGreeks, corporateActions, peers } = bundle;
  const chartData = ohlcv.slice(-90).map((b) => ({
    date: b.barDate.slice(5),
    close: b.close,
    volume: b.volume,
  }));
  const isSimulated = (provenance?.dataStatus ?? instrument.dataMode) === 'SIMULATED_RESEARCH';
  const formatAge = (secs: number) => {
    if (secs >= 86400) return `${(secs / 86400).toFixed(1)}d (${secs.toLocaleString()}s)`;
    if (secs >= 3600) return `${(secs / 3600).toFixed(1)}h (${secs.toLocaleString()}s)`;
    return `${secs}s`;
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>{instrument.exchangeCode}</span>
              <span>·</span>
              <span>{instrument.assetClass}</span>
              <span>·</span>
              <span>{instrument.subClass}</span>
              <span>·</span>
              <span>{instrument.sector}</span>
              {instrument.isin && (
                <>
                  <span>·</span>
                  <span className="font-mono">ISIN {instrument.isin}</span>
                </>
              )}
            </div>
            <h1 className="mt-1 text-xl font-semibold text-slate-900 dark:text-slate-100">
              {instrument.canonicalName} <span className="font-mono text-slate-500 dark:text-slate-400 text-base">({instrument.symbol})</span>
            </h1>
            <p className="mt-1 text-xs font-medium text-amber-800 dark:text-amber-300">
              {isSimulated ? 'SIMULATED RESEARCH — NOT LIVE EXCHANGE MARKET DATA' : `MARKET DATA STATUS: ${provenance?.dataStatus ?? instrument.dataMode}`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="text-right mr-2">
              <p className="text-[11px] uppercase tracking-wider font-semibold text-amber-700 dark:text-amber-400">
                {isSimulated ? 'SIMULATED RESEARCH VALUE' : (provenance?.dataStatus ?? instrument.dataMode)}
              </p>
              <p className="text-2xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {formatMoney(instrument.lastPrice, instrument.currency)}
              </p>
              <p className={`text-xs font-mono tabular-nums ${instrument.changePct >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                {formatSignedPct(instrument.changePct)} · Range {formatMoney(instrument.dayLow, instrument.currency)}–{formatMoney(instrument.dayHigh, instrument.currency)}
              </p>
            </div>
            <button
              onClick={() => onRunAiForInstrument(instrument.id)}
              className="px-4 py-2 text-xs font-medium bg-blue-700 hover:bg-blue-800 text-white rounded-md whitespace-nowrap shrink-0"
            >
              Run AI Debate
            </button>
            <button
              onClick={() => onTradePaperInstrument(instrument.id)}
              className="px-4 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0"
            >
              Paper Order
            </button>
          </div>
        </div>

        {/* Truthful 8-Field Market Data Provenance Panel */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 text-xs">
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">Source</span>
            <span className="font-medium text-slate-900 dark:text-slate-100">
              {provenance?.providerName ?? instrument.providerId} ({provenance?.providerId ?? instrument.providerId})
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">Status</span>
            <span className="font-semibold text-amber-700 dark:text-amber-400">
              {isSimulated ? 'SIMULATED RESEARCH' : (provenance?.dataStatus ?? instrument.dataMode)}
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">Observed Time (UTC)</span>
            <span className="font-mono text-slate-900 dark:text-slate-100">
              {formatUtcShort(provenance?.observationTimestampUtc ?? instrument.asOfUtc)}
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">Data Age</span>
            <span className="font-mono text-slate-900 dark:text-slate-100">
              {formatAge(provenance?.dataAgeSeconds ?? instrument.freshnessSeconds)}
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">Market Session</span>
            <span className="text-slate-900 dark:text-slate-100">
              {provenance?.marketSessionNote ?? 'Session schedule loaded'} ({provenance?.marketSession ?? instrument.exchangeCode})
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">Entitlement</span>
            <span className="text-slate-900 dark:text-slate-100">
              {provenance?.entitlementStatus ?? 'INTERNAL_SIMULATION_ONLY'} · Live Auth: {provenance?.isLiveAuthorized ? 'YES' : 'NO'}
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">Data Freshness</span>
            <span className="text-slate-900 dark:text-slate-100">
              {provenance?.dataFreshnessLabel ?? 'Static SQLite seed (never externally synced)'}
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">Data Limitations</span>
            <span className="text-slate-700 dark:text-slate-300">
              {provenance?.dataLimitations?.[0] ?? 'Synthetic research dataset — zero external exchange calls; no live execution.'}
            </span>
          </div>
        </div>
      </div>

      {/* Point-in-Time Chart & Technical Regime */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Point-in-Time Historical Price Series</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Anti-lookahead cutoff filter ({ohlcv.length} bars shown · {instrument.currency})
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <label htmlFor="pit-date" className="text-slate-500 dark:text-slate-400">As-Of Date:</label>
              <input
                id="pit-date"
                type="date"
                value={asOfDate}
                max="2026-12-04"
                onChange={(e) => setAsOfDate(e.target.value)}
                className="px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
              />
              {asOfDate && (
                <button onClick={() => setAsOfDate('')} className="text-blue-700 dark:text-blue-400 hover:underline">
                  Reset
                </button>
              )}
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="titanPriceGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563eb" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#2563eb" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} minTickGap={24} />
                <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11, fill: '#64748b' }} width={64} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    border: '1px solid #334155',
                    borderRadius: '6px',
                    fontSize: '12px',
                    color: '#f8fafc',
                  }}
                />
                <Area type="monotone" dataKey="close" stroke="#2563eb" strokeWidth={2} fill="url(#titanPriceGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Deterministic Technical Indicators */}
        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Deterministic Technical Analytics</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Regime: {technicals.trendRegime}</p>
          <dl className="mt-4 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {[
              ['SMA 20 / SMA 50', `${technicals.sma20 ?? '—'} / ${technicals.sma50 ?? '—'}`],
              ['EMA 12 / EMA 26', `${technicals.ema12 ?? '—'} / ${technicals.ema26 ?? '—'}`],
              ['RSI (14)', technicals.rsi14 !== null ? `${technicals.rsi14}` : '—'],
              ['MACD / Signal', `${technicals.macd ?? '—'} / ${technicals.macdSignal ?? '—'}`],
              ['Bollinger Band (20, 2σ)', `${technicals.bollingerLower ?? '—'} – ${technicals.bollingerUpper ?? '—'}`],
              ['ATR (14)', technicals.atr14 !== null ? `${technicals.atr14}` : '—'],
              ['20D VWAP', technicals.vwap20 !== null ? `${technicals.vwap20}` : '—'],
              ['20D Annualized Volatility', technicals.volatilityAnnualizedPct !== null ? `${technicals.volatilityAnnualizedPct}%` : '—'],
            ].map(([label, val]) => (
              <div key={label} className="py-2 flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">{label}</dt>
                <dd className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">{val}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      {/* Asset-Class-Specific Models (Bonds / Derivatives / Equities & Funds) */}
      {bondAnalytics && (
        <section className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Fixed Income Model — Yield, Duration & Convexity</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Dedicated bond mathematics (Newton-Raphson YTM solver, Macaulay/Modified Duration, Convexity & DV01)
          </p>
          <div className="mt-4 grid grid-cols-2 md:grid-cols-4 gap-4 font-mono tabular-nums">
            <div><p className="text-xs font-sans text-slate-500">Yield to Maturity (YTM)</p><p className="text-lg font-semibold mt-1">{bondAnalytics.ytmPct}%</p></div>
            <div><p className="text-xs font-sans text-slate-500">Modified Duration</p><p className="text-lg font-semibold mt-1">{bondAnalytics.modifiedDuration} yrs</p></div>
            <div><p className="text-xs font-sans text-slate-500">Convexity / DV01</p><p className="text-lg font-semibold mt-1">{bondAnalytics.convexity} / {bondAnalytics.dv01}</p></div>
            <div><p className="text-xs font-sans text-slate-500">+100 bps Rate Shock</p><p className="text-lg font-semibold mt-1 text-red-600 dark:text-red-400">{bondAnalytics.priceImpactPlus100bpsPct}%</p></div>
          </div>
        </section>
      )}

      {optionGreeks && (
        <section className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Derivatives Model — Black-Scholes-Merton Pricing & Greeks</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {optionGreeks.optionType} · Spot {optionGreeks.spot} · Strike {optionGreeks.strike} · IV {optionGreeks.volatilityPct}% · Restricted to Research & Paper Simulation
              </p>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 md:grid-cols-6 gap-4 font-mono tabular-nums">
            <div><p className="text-xs font-sans text-slate-500">Theoretical Price</p><p className="text-base font-semibold mt-1">{optionGreeks.theoreticalPrice}</p></div>
            <div><p className="text-xs font-sans text-slate-500">Delta (Δ)</p><p className="text-base font-semibold mt-1">{optionGreeks.delta}</p></div>
            <div><p className="text-xs font-sans text-slate-500">Gamma (Γ)</p><p className="text-base font-semibold mt-1">{optionGreeks.gamma}</p></div>
            <div><p className="text-xs font-sans text-slate-500">Theta / Day (Θ)</p><p className="text-base font-semibold mt-1 text-red-600 dark:text-red-400">{optionGreeks.thetaDaily}</p></div>
            <div><p className="text-xs font-sans text-slate-500">Vega / 1% IV</p><p className="text-base font-semibold mt-1">{optionGreeks.vegaPer1Pct}</p></div>
            <div><p className="text-xs font-sans text-slate-500">Time Value</p><p className="text-base font-semibold mt-1">{optionGreeks.timeValue}</p></div>
          </div>
        </section>
      )}

      {/* Fundamentals, Corporate Actions & Peers */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Fundamental & Fund Profile</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {fundamentals ? `Period ending ${fundamentals.periodEnd}` : 'Not applicable for this asset class'}
          </p>
          {fundamentals && (
            <dl className="mt-3 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {fundamentals.peRatio !== null && <div className="py-2 flex justify-between"><dt className="text-slate-500">P/E Ratio</dt><dd className="font-mono tabular-nums">{fundamentals.peRatio}x</dd></div>}
              {fundamentals.pbRatio !== null && <div className="py-2 flex justify-between"><dt className="text-slate-500">P/B Ratio</dt><dd className="font-mono tabular-nums">{fundamentals.pbRatio}x</dd></div>}
              {fundamentals.evEbitda !== null && <div className="py-2 flex justify-between"><dt className="text-slate-500">EV / EBITDA</dt><dd className="font-mono tabular-nums">{fundamentals.evEbitda}x</dd></div>}
              {fundamentals.roePct !== null && <div className="py-2 flex justify-between"><dt className="text-slate-500">Return on Equity</dt><dd className="font-mono tabular-nums">{fundamentals.roePct}%</dd></div>}
              {fundamentals.debtToEquity !== null && <div className="py-2 flex justify-between"><dt className="text-slate-500">Debt / Equity</dt><dd className="font-mono tabular-nums">{fundamentals.debtToEquity}</dd></div>}
              {fundamentals.dividendYieldPct !== null && <div className="py-2 flex justify-between"><dt className="text-slate-500">Dividend / Yield</dt><dd className="font-mono tabular-nums">{fundamentals.dividendYieldPct}%</dd></div>}
              {fundamentals.expenseRatioPct !== null && <div className="py-2 flex justify-between"><dt className="text-slate-500">Expense Ratio</dt><dd className="font-mono tabular-nums">{fundamentals.expenseRatioPct}%</dd></div>}
              {fundamentals.trackingErrorPct !== null && <div className="py-2 flex justify-between"><dt className="text-slate-500">Tracking Error</dt><dd className="font-mono tabular-nums">{fundamentals.trackingErrorPct}%</dd></div>}
              {fundamentals.creditRating && <div className="py-2 flex justify-between"><dt className="text-slate-500">Credit Quality</dt><dd className="font-mono">{fundamentals.creditRating}</dd></div>}
            </dl>
          )}
        </div>

        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Corporate Actions & Events</h2>
          <div className="mt-3 space-y-3">
            {corporateActions.length === 0 ? (
              <p className="text-xs text-slate-500">No scheduled corporate actions recorded for this instrument.</p>
            ) : (
              corporateActions.map((ca) => (
                <div key={ca.id} className="pb-3 border-b border-slate-100 dark:border-slate-800 last:border-0 last:pb-0">
                  <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
                    {ca.actionType} · Ex-Date {ca.exDate}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{ca.description}</p>
                  <p className="text-[11px] text-slate-400 mt-1">{ca.source}</p>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Peer & Asset-Class Comparison</h2>
          <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {peers.map((p) => (
              <button
                key={p.id}
                onClick={() => onSelectInstrument(p.id)}
                className="w-full py-2.5 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/40"
              >
                <div>
                  <p className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">{p.symbol}</p>
                  <p className="text-xs text-slate-500 truncate max-w-[160px]">{p.canonicalName}</p>
                </div>
                <div className="text-right font-mono tabular-nums text-xs">
                  <p className="text-slate-900 dark:text-slate-100">{formatMoney(p.lastPrice, p.currency)}</p>
                  <p className={p.changePct >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
                    {formatSignedPct(p.changePct)}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ScannerWorkspace({ onSelectInstrument }: { onSelectInstrument: (id: string) => void }) {
  const [assetClass, setAssetClass] = useState('ALL');
  const [regime, setRegime] = useState('ALL');
  const [maxRsi, setMaxRsi] = useState(100);
  const [rows, setRows] = useState<Array<{
    instrument: Instrument;
    technicals: TechnicalIndicators;
    peRatio: number | null;
    roePct: number | null;
    dividendYieldPct: number | null;
  }>>([]);
  const [loading, setLoading] = useState(true);

  const runScan = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: typeof rows }>(
        `/scanner?assetClass=${assetClass}&regime=${regime}&maxRsi=${maxRsi}`
      );
      setRows(res.data.items);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void runScan();
  }, [assetClass, regime, maxRsi]);

  return (
    <div className="space-y-6">
      <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
          <Filter className="w-3.5 h-3.5" /> Screener Controls
        </div>
        <select
          value={assetClass}
          onChange={(e) => setAssetClass(e.target.value)}
          className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
        >
          {ASSET_CLASS_TABS.map((t) => (
            <option key={t.id} value={t.id}>{t.label}</option>
          ))}
        </select>
        <select
          value={regime}
          onChange={(e) => setRegime(e.target.value)}
          className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
        >
          <option value="ALL">All Trend Regimes</option>
          <option value="UPTREND">Uptrend (Close &gt; SMA20 &gt; SMA50)</option>
          <option value="DOWNTREND">Downtrend</option>
          <option value="RANGE_BOUND">Range Bound</option>
          <option value="HIGH_VOLATILITY">High Volatility (&gt; 40%)</option>
        </select>
        <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
          Max RSI-14:
          <input
            type="range"
            min={30}
            max={100}
            value={maxRsi}
            onChange={(e) => setMaxRsi(Number(e.target.value))}
          />
          <span className="font-mono tabular-nums w-8">{maxRsi}</span>
        </label>
        <button
          onClick={runScan}
          className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh Scan
        </button>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">Scanning deterministic technical & fundamental indicators...</div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-5">Symbol</th>
                <th className="py-3 px-4">Regime</th>
                <th className="py-3 px-4 text-right">Price</th>
                <th className="py-3 px-4 text-right">RSI-14</th>
                <th className="py-3 px-4 text-right">20D Vol</th>
                <th className="py-3 px-4 text-right">P/E</th>
                <th className="py-3 px-4 text-right">ROE</th>
                <th className="py-3 px-5 text-right">Dossier</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-sm">
              {rows.map((r) => (
                <tr key={r.instrument.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-2.5 px-5">
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{r.instrument.symbol}</span>
                    <span className="block text-xs text-slate-500">{r.instrument.exchangeCode} · {r.instrument.assetClass}</span>
                  </td>
                  <td className="py-2.5 px-4 text-xs text-slate-700 dark:text-slate-300">{r.technicals.trendRegime}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatMoney(r.instrument.lastPrice, r.instrument.currency)}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{r.technicals.rsi14 ?? '—'}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{r.technicals.volatilityAnnualizedPct ? `${r.technicals.volatilityAnnualizedPct}%` : '—'}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{r.peRatio ? `${r.peRatio}x` : '—'}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{r.roePct ? `${r.roePct}%` : '—'}</td>
                  <td className="py-2.5 px-5 text-right">
                    <button
                      onClick={() => onSelectInstrument(r.instrument.id)}
                      className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
                    >
                      Inspect
                    </button>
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

export function EconomicCalendarWorkspace() {
  const [data, setData] = useState<{
    economicEvents: Array<Record<string, string>>;
    corporateActions: CorporateAction[];
  } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<typeof data>('/calendar')
      .then((res) => setData(res.data))
      .finally(() => setLoading(false));
  }, []);

  if (loading || !data) return <div className="p-8 text-xs text-slate-500">Loading global financial calendar...</div>;

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <Calendar className="w-4 h-4 text-slate-500" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Global Central Bank, Macro & Holiday Calendar</h2>
        </div>
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500">
              <th className="py-2.5 px-5">UTC Schedule</th>
              <th className="py-2.5 px-4">Country / Venue</th>
              <th className="py-2.5 px-4">Event</th>
              <th className="py-2.5 px-4">Impact</th>
              <th className="py-2.5 px-4 text-right">Previous / Consensus</th>
              <th className="py-2.5 px-5">Source</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
            {data.economicEvents.map((ev) => (
              <tr key={ev.id}>
                <td className="py-3 px-5 font-mono tabular-nums text-slate-700 dark:text-slate-300">{formatUtcShort(ev.event_date_utc)}</td>
                <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{ev.country} · {ev.exchange_code}</td>
                <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">{ev.title}</td>
                <td className={`py-3 px-4 font-medium ${ev.impact === 'HIGH' ? 'text-red-600 dark:text-red-400' : ev.impact === 'MEDIUM' ? 'text-amber-600 dark:text-amber-400' : 'text-slate-500'}`}>
                  {ev.impact}
                </td>
                <td className="py-3 px-4 text-right font-mono tabular-nums">{ev.previous_value} / {ev.consensus_value}</td>
                <td className="py-3 px-5 text-slate-500">{ev.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-slate-500" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Corporate Actions, Earnings & Derivative Expiries</h2>
        </div>
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500">
              <th className="py-2.5 px-5">Ex-Date</th>
              <th className="py-2.5 px-4">Type</th>
              <th className="py-2.5 px-4">Description</th>
              <th className="py-2.5 px-5">Source & Publication</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
            {data.corporateActions.map((ca) => (
              <tr key={ca.id}>
                <td className="py-3 px-5 font-mono tabular-nums">{ca.exDate}</td>
                <td className="py-3 px-4 font-medium">{ca.actionType}</td>
                <td className="py-3 px-4 text-slate-800 dark:text-slate-200">{ca.description}</td>
                <td className="py-3 px-5 text-slate-500">{ca.source} · {formatUtcShort(ca.publishedAtUtc)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
