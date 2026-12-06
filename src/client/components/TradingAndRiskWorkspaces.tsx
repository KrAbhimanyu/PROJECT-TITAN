import React, { useEffect, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CheckCircle2, Lock, Pause, Play, ShieldAlert, SkipForward, XCircle } from 'lucide-react';
import type {
  Instrument,
  OhlcvBar,
  OrderApproval,
  PaperOrderRecord,
  RiskCheckItem,
  RiskRules,
} from '../../shared/types.ts';
import { apiRequest, formatMoney, formatUtcShort } from '../api.ts';

export function RiskGuardianWorkspace({
  isAdmin,
  isAnalystOrAdmin,
}: {
  isAdmin: boolean;
  isAnalystOrAdmin: boolean;
}) {
  const [rules, setRules] = useState<RiskRules | null>(null);
  const [decisions, setDecisions] = useState<
    Array<{
      decisionId: string;
      symbol: string;
      approved: boolean;
      status: string;
      recommendedMaxQty: number;
      estimatedOrderValueUsd: number;
      estimatedTradeRiskPct: number;
      checks: RiskCheckItem[];
      evaluatedAtUtc: string;
    }>
  >([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    const res = await apiRequest<{ rules: RiskRules; recentDecisions: typeof decisions }>('/risk/status');
    setRules(res.data.rules);
    setDecisions(res.data.recentDecisions);
  };

  useEffect(() => {
    void load();
  }, []);

  const toggleSafety = async (field: 'killSwitchActive' | 'capitalPreservationMode') => {
    if (!rules) return;
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const res = await apiRequest<{ rules: RiskRules }>('/risk/kill-switch', {
        method: 'POST',
        body: { [field]: !rules[field] },
      });
      setRules(res.data.rules);
      setMessage(`Updated ${field} and recorded immutable audit event.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign in as Admin or Analyst to toggle safety switches.');
    } finally {
      setSaving(false);
    }
  };

  const saveNumericRules = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rules) return;
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const res = await apiRequest<{ rules: RiskRules }>('/risk/rules', {
        method: 'PUT',
        body: {
          maxTradeRiskPct: rules.maxTradeRiskPct,
          dailyLossLimitPct: rules.dailyLossLimitPct,
          maxDrawdownPct: rules.maxDrawdownPct,
          maxPositionPct: rules.maxPositionPct,
          maxSectorPct: rules.maxSectorPct,
          maxAssetClassPct: rules.maxAssetClassPct,
          maxAdvParticipationPct: rules.maxAdvParticipationPct,
        },
      });
      setRules(res.data.rules);
      setMessage('Risk Guardian thresholds updated and audited.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Only Admins can edit Risk Guardian limits.');
    } finally {
      setSaving(false);
    }
  };

  if (!rules) return <div className="p-8 text-xs text-slate-500">Loading Risk Guardian subsystem...</div>;

  return (
    <div className="space-y-6">
      {/* Emergency Controls */}
      <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Independent Capital Protection — Risk Guardian</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Deterministic non-LLM risk engine. AI agents have zero permission to modify rules or bypass vetoes. Last updated {formatUtcShort(rules.updatedAtUtc)} by {rules.updatedBy}.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => toggleSafety('capitalPreservationMode')}
            disabled={saving || !isAnalystOrAdmin}
            title={isAnalystOrAdmin ? 'Toggle Capital Preservation Mode' : 'Sign in as Admin/Analyst in Security tab'}
            className={`px-4 py-2 text-xs font-medium rounded-md border whitespace-nowrap disabled:opacity-50 ${
              rules.capitalPreservationMode
                ? 'bg-amber-600 text-white border-amber-600'
                : 'border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {rules.capitalPreservationMode ? 'Disable Preservation Mode' : 'Enable Preservation Mode'}
          </button>
          <button
            onClick={() => toggleSafety('killSwitchActive')}
            disabled={saving || !isAnalystOrAdmin}
            title={isAnalystOrAdmin ? 'Toggle Emergency Kill Switch' : 'Sign in as Admin/Analyst in Security tab'}
            className={`px-4 py-2 text-xs font-medium rounded-md whitespace-nowrap disabled:opacity-50 ${
              rules.killSwitchActive
                ? 'bg-red-700 hover:bg-red-800 text-white'
                : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90'
            }`}
          >
            {rules.killSwitchActive ? 'Disengage Kill Switch' : 'Engage Emergency Kill Switch'}
          </button>
        </div>
      </div>

      {!isAnalystOrAdmin && (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          Read-only view active. Sign in as Admin in the Security & Audit workspace to modify Risk Guardian rules or toggle the kill switch.
        </p>
      )}
      {message && <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">{message}</p>}
      {error && <p className="text-xs text-red-600 dark:text-red-400 font-medium">{error}</p>}

      {/* Deterministic Rules Form */}
      <form onSubmit={saveNumericRules} className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Hard Portfolio & Trade Risk Limits</h3>
          <button
            type="submit"
            disabled={!isAdmin || saving}
            className="px-4 py-1.5 text-xs font-medium bg-blue-700 hover:bg-blue-800 disabled:opacity-40 text-white rounded-md"
          >
            Save Rules (Admin)
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
          {[
            ['Max Trade Risk (%)', 'maxTradeRiskPct'],
            ['Daily Loss Limit (%)', 'dailyLossLimitPct'],
            ['Max Drawdown (%)', 'maxDrawdownPct'],
            ['Max Position Size (%)', 'maxPositionPct'],
            ['Max Sector Weight (%)', 'maxSectorPct'],
            ['Max Asset Class (%)', 'maxAssetClassPct'],
            ['Max 20D ADV Cap (%)', 'maxAdvParticipationPct'],
          ].map(([label, key]) => (
            <div key={key}>
              <label className="block text-slate-500 mb-1">{label}</label>
              <input
                type="number"
                step="0.1"
                disabled={!isAdmin}
                value={rules[key as keyof RiskRules] as number}
                onChange={(e) => setRules({ ...rules, [key]: Number(e.target.value) })}
                className="w-full px-3 py-1.5 font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded disabled:opacity-60"
              />
            </div>
          ))}
          <div>
            <label className="block text-slate-500 mb-1">Derivatives Live Policy</label>
            <p className="px-3 py-1.5 font-mono bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded text-slate-600 dark:text-slate-300">
              {rules.allowDerivativesLive ? 'Authorized' : 'Locked (Research/Sim)'}
            </p>
          </div>
        </div>
      </form>

      {/* Immutable Risk Decisions Log */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold">Recent Risk Guardian Determinations</h3>
        </div>
        {decisions.length === 0 ? (
          <p className="p-6 text-xs text-slate-500">No risk evaluations recorded yet. Submit an order proposal in Paper Trading to test all 13 hard controls.</p>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2.5 px-5">Timestamp UTC</th>
                <th className="py-2.5 px-4">Symbol</th>
                <th className="py-2.5 px-4">Decision</th>
                <th className="py-2.5 px-4 text-right">Order USD / Trade Risk</th>
                <th className="py-2.5 px-5">Failed Controls (if any)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {decisions.map((d) => {
                const failed = d.checks.filter((c) => !c.passed).map((c) => c.code);
                return (
                  <tr key={d.decisionId}>
                    <td className="py-2.5 px-5 font-mono tabular-nums text-slate-500">{formatUtcShort(d.evaluatedAtUtc)}</td>
                    <td className="py-2.5 px-4 font-mono font-semibold">{d.symbol}</td>
                    <td className={`py-2.5 px-4 font-semibold ${d.approved ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                      {d.status}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatMoney(d.estimatedOrderValueUsd, 'USD')} · {d.estimatedTradeRiskPct}%
                    </td>
                    <td className="py-2.5 px-5 font-mono text-[11px] text-red-600 dark:text-red-400">
                      {failed.length > 0 ? failed.join(', ') : 'All 13 controls passed'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

export function PaperTradingAndReplayWorkspace({
  initialInstrumentId,
  instruments,
}: {
  initialInstrumentId: string;
  instruments: Instrument[];
}) {
  const [instrumentId, setInstrumentId] = useState(initialInstrumentId);
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [quantity, setQuantity] = useState(5);
  const [orderType, setOrderType] = useState<'MARKET' | 'LIMIT'>('MARKET');
  const [limitPrice, setLimitPrice] = useState('');
  const [stopLossPrice, setStopLossPrice] = useState('');
  const [executionMode, setExecutionMode] = useState<'PAPER_SIMULATED' | 'LIVE_BROKER'>('PAPER_SIMULATED');

  const [approval, setApproval] = useState<OrderApproval | null>(null);
  const [orders, setOrders] = useState<PaperOrderRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Market Replay state (chronological bar-by-bar with zero lookahead)
  const [replayBars, setReplayBars] = useState<OhlcvBar[]>([]);
  const [replayCursor, setReplayCursor] = useState(30);
  const [replayPlaying, setReplayPlaying] = useState(false);

  useEffect(() => {
    setInstrumentId(initialInstrumentId);
  }, [initialInstrumentId]);

  const loadOrders = async () => {
    const res = await apiRequest<{ orders: PaperOrderRecord[] }>('/orders');
    setOrders(res.data.orders);
  };

  useEffect(() => {
    void loadOrders();
  }, []);

  useEffect(() => {
    apiRequest<{ ohlcv: OhlcvBar[] }>(`/instruments/${encodeURIComponent(instrumentId)}`).then((res) => {
      setReplayBars(res.data.ohlcv);
      setReplayCursor(Math.min(40, res.data.ohlcv.length));
      setReplayPlaying(false);
    });
  }, [instrumentId]);

  useEffect(() => {
    if (!replayPlaying) return;
    const id = window.setInterval(() => {
      setReplayCursor((c) => {
        if (c >= replayBars.length) {
          setReplayPlaying(false);
          return c;
        }
        return c + 1;
      });
    }, 650);
    return () => window.clearInterval(id);
  }, [replayPlaying, replayBars.length]);

  const selectedInst = instruments.find((i) => i.id === instrumentId);

  const handleRequestApproval = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    setApproval(null);
    try {
      const idempotencyKey = `titan-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const res = await apiRequest<OrderApproval>('/orders/approve', {
        method: 'POST',
        body: {
          portfolioId: 'port-global-core',
          instrumentId,
          side,
          quantity: Number(quantity),
          orderType,
          limitPrice: orderType === 'LIMIT' && limitPrice ? Number(limitPrice) : null,
          stopLossPrice: stopLossPrice ? Number(stopLossPrice) : null,
          executionMode,
          idempotencyKey,
        },
      });
      setApproval(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate order approval.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmExecute = async () => {
    if (!approval) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<PaperOrderRecord>('/orders/execute', {
        method: 'POST',
        body: {
          approvalId: approval.approvalId,
          exactOrderHash: approval.exactOrderHash,
        },
      });
      setSuccessMsg(
        `Simulated Paper Fill Confirmed: ${res.data.side} ${res.data.filledQuantity} ${res.data.symbol} @ ${formatMoney(res.data.fillPrice, res.data.currency)} (Fees: ${formatMoney(res.data.fees, res.data.currency)}).`
      );
      setApproval(null);
      await loadOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Order execution rejected.');
    } finally {
      setBusy(false);
    }
  };

  const visibleReplay = replayBars.slice(0, replayCursor).map((b) => ({
    date: b.barDate.slice(5),
    close: b.close,
  }));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 11-Step Exact-Order Approval & Paper Desk */}
        <section className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Paper Trading & Exact-Order Approval Desk</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Every order requires independent Risk Guardian evaluation and explicit SHA-256 exact-order approval before execution.
            </p>
          </div>

          <form onSubmit={handleRequestApproval} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-500 mb-1">Instrument</label>
                <select
                  value={instrumentId}
                  onChange={(e) => { setInstrumentId(e.target.value); setApproval(null); }}
                  className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                >
                  {instruments.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.symbol} — {formatMoney(i.lastPrice, i.currency)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Execution Channel</label>
                <select
                  value={executionMode}
                  onChange={(e) => { setExecutionMode(e.target.value as typeof executionMode); setApproval(null); }}
                  className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                >
                  <option value="PAPER_SIMULATED">Paper Simulation Engine</option>
                  <option value="LIVE_BROKER">Live Broker (Tests Risk Gate Block)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-slate-500 mb-1">Side</label>
                <div className="grid grid-cols-2 gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded">
                  <button type="button" onClick={() => setSide('BUY')} className={`py-1.5 font-medium rounded ${side === 'BUY' ? 'bg-emerald-700 text-white' : 'text-slate-600 dark:text-slate-400'}`}>BUY</button>
                  <button type="button" onClick={() => setSide('SELL')} className={`py-1.5 font-medium rounded ${side === 'SELL' ? 'bg-red-700 text-white' : 'text-slate-600 dark:text-slate-400'}`}>SELL</button>
                </div>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Quantity</label>
                <input
                  type="number"
                  min={1}
                  value={quantity}
                  onChange={(e) => { setQuantity(Number(e.target.value)); setApproval(null); }}
                  className="w-full px-2.5 py-1.5 font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Order Type</label>
                <select
                  value={orderType}
                  onChange={(e) => setOrderType(e.target.value as typeof orderType)}
                  className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                >
                  <option value="MARKET">MARKET</option>
                  <option value="LIMIT">LIMIT</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-500 mb-1">Limit Price (Optional)</label>
                <input
                  type="number"
                  step="0.01"
                  disabled={orderType !== 'LIMIT'}
                  value={limitPrice}
                  onChange={(e) => setLimitPrice(e.target.value)}
                  placeholder={selectedInst ? String(selectedInst.lastPrice) : ''}
                  className="w-full px-2.5 py-1.5 font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded disabled:opacity-40"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Stop-Loss Reference (For Risk Sizing)</label>
                <input
                  type="number"
                  step="0.01"
                  value={stopLossPrice}
                  onChange={(e) => setStopLossPrice(e.target.value)}
                  placeholder="Optional stop price"
                  className="w-full px-2.5 py-1.5 font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md hover:opacity-90 disabled:opacity-50"
            >
              {busy ? 'Evaluating Risk Guardian...' : 'Step 1: Evaluate Risk Guardian & Prepare Approval'}
            </button>
          </form>

          {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
          {successMsg && <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">{successMsg}</p>}

          {approval && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Risk Guardian Result: {approval.riskDecision.status}
                </span>
                <span className="text-[11px] font-mono text-slate-500">
                  Rec. Max Qty: {approval.riskDecision.recommendedMaxQty}
                </span>
              </div>

              <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-[11px]">
                {approval.riskDecision.checks.map((c) => (
                  <div key={c.code} className="py-1.5 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-1.5">
                      {c.passed ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <p className="font-medium text-slate-800 dark:text-slate-200">{c.label}</p>
                        <p className="text-slate-500">{c.detail}</p>
                      </div>
                    </div>
                    <span className="font-mono text-slate-500 shrink-0">{c.measuredValue}</span>
                  </div>
                ))}
              </div>

              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded text-[11px] space-y-1 font-mono">
                <p>Notional: {formatMoney(approval.estimatedNotional, approval.currency)} · Est. Fees: {formatMoney(approval.estimatedFees, approval.currency)}</p>
                <p className="truncate text-slate-500">SHA-256 Digest: {approval.exactOrderHash}</p>
                <p className="text-slate-500">Expires: {formatUtcShort(approval.expiresAtUtc)}</p>
              </div>

              {approval.status === 'PENDING_CONFIRMATION' ? (
                <button
                  onClick={handleConfirmExecute}
                  disabled={busy}
                  className="w-full py-2 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-md"
                >
                  Step 2: Explicitly Confirm & Execute Simulated Paper Order
                </button>
              ) : (
                <div className="flex items-center gap-2 text-xs text-red-600 dark:text-red-400 font-medium">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>Order execution blocked ({approval.status}). Resolve Risk Guardian vetoes above.</span>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Chronological Market Replay */}
        <section className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-col justify-between space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Chronological Market Replay ({selectedInst?.symbol})</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Bar {replayCursor} of {replayBars.length} · Strict zero-lookahead historical playback
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setReplayPlaying((p) => !p)}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md"
              >
                {replayPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {replayPlaying ? 'Pause' : 'Play'}
              </button>
              <button
                onClick={() => setReplayCursor((c) => Math.min(replayBars.length, c + 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-md"
              >
                <SkipForward className="w-3.5 h-3.5" /> +1 Bar
              </button>
              <button
                onClick={() => { setReplayPlaying(false); setReplayCursor(30); }}
                className="px-2.5 py-1.5 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
              >
                Reset
              </button>
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={visibleReplay}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} minTickGap={18} />
                <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11, fill: '#64748b' }} width={64} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', fontSize: '12px', color: '#f8fafc' }} />
                <Line type="monotone" dataKey="close" stroke="#0284c7" dot={false} strokeWidth={2} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>Stop-loss orders do not guarantee fills at exact trigger prices during overnight gaps or illiquid sessions.</span>
          </div>
        </section>
      </div>

      {/* Paper Order Blotter */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold">Paper Execution Blotter (Immutable Fills)</h3>
        </div>
        {orders.length === 0 ? (
          <p className="p-6 text-xs text-slate-500">No paper orders executed yet. Complete Steps 1 & 2 above to log your first audited paper fill.</p>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2.5 px-5">Executed UTC</th>
                <th className="py-2.5 px-4">Symbol</th>
                <th className="py-2.5 px-4">Side / Qty</th>
                <th className="py-2.5 px-4 text-right">Fill Price</th>
                <th className="py-2.5 px-4 text-right">Fees / Slippage</th>
                <th className="py-2.5 px-5 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {orders.map((o) => (
                <tr key={o.id}>
                  <td className="py-2.5 px-5 font-mono tabular-nums text-slate-500">{formatUtcShort(o.createdAtUtc)}</td>
                  <td className="py-2.5 px-4 font-mono font-semibold">{o.symbol}</td>
                  <td className={`py-2.5 px-4 font-mono font-semibold ${o.side === 'BUY' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                    {o.side} {o.filledQuantity}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatMoney(o.fillPrice, o.currency)}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500">
                    {formatMoney(o.fees, o.currency)} / {formatMoney(o.slippageCost, o.currency)}
                  </td>
                  <td className="py-2.5 px-5 text-right font-mono text-slate-700 dark:text-slate-300">{o.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
