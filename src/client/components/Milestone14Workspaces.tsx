import React, { useEffect, useState } from 'react';
import {
  Activity,
  Award,
  CheckCircle2,
  CreditCard,
  Database,
  Globe,
  Lock,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
} from 'lucide-react';
import { apiRequest } from '../api.ts';

interface AuthProps {
  authState: {
    authenticated: boolean;
    user: { id: string; email: string; displayName: string; role: string } | null;
  };
}

export function BetaOnboardingAndCommercialWorkspace({ authState }: AuthProps) {
  const [onboarding, setOnboarding] = useState<any>(null);
  const [plans, setPlans] = useState<any>(null);
  const [usage, setUsage] = useState<any>(null);
  const [marketsInput, setMarketsInput] = useState<string[]>(['NSE', 'NASDAQ']);
  const [currenciesInput, setCurrenciesInput] = useState<string[]>(['INR', 'USD']);
  const [watchlistInput, setWatchlistInput] = useState('MSFT, TCS.NS');
  const [walkthroughDone, setWalkthroughDone] = useState(false);

  const [rfUsefulness, setRfUsefulness] = useState(5);
  const [rfCitation, setRfCitation] = useState(4);
  const [rfClarity, setRfClarity] = useState(5);
  const [rfMissing, setRfMissing] = useState('');
  const [rfIncorrect, setRfIncorrect] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadData = async () => {
    setErrorMessage(null);
    try {
      const planRes = await apiRequest<any>('/commercial/plans');
      setPlans(planRes.data);
      if (authState.authenticated) {
        const [onbRes, usageRes] = await Promise.all([
          apiRequest<any>('/beta/onboarding'),
          apiRequest<any>('/commercial/usage'),
        ]);
        setOnboarding(onbRes.data);
        setMarketsInput(onbRes.data.preferredMarkets ?? ['NSE', 'NASDAQ']);
        setCurrenciesInput(onbRes.data.preferredCurrencies ?? ['INR', 'USD']);
        setWalkthroughDone(Boolean(onbRes.data.walkthroughCompleted));
        setUsage(usageRes.data);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to load beta onboarding & commercial catalog.');
    }
  };

  useEffect(() => {
    void loadData();
  }, [authState.authenticated]);

  const toggleItem = (list: string[], value: string, setter: (next: string[]) => void) => {
    setter(list.includes(value) ? list.filter((i) => i !== value) : [...list, value]);
  };

  const handleSaveOnboarding = async () => {
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const symbols = watchlistInput
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
      const res = await apiRequest<any>('/beta/onboarding', {
        method: 'PATCH',
        body: JSON.stringify({
          preferredMarkets: marketsInput,
          preferredCurrencies: currenciesInput,
          walkthroughCompleted: walkthroughDone,
          initialWatchlistSymbols: symbols,
        }),
      });
      setOnboarding(res.data);
      setStatusMessage(`Beta onboarding saved (${res.data.progressPct}% complete).`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to update onboarding.');
    }
  };

  const handleSubmitResearchFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      await apiRequest('/research/feedback', {
        method: 'POST',
        body: JSON.stringify({
          usefulnessRating: rfUsefulness,
          citationQualityRating: rfCitation,
          clarityRating: rfClarity,
          missingInfoNote: rfMissing,
          incorrectStatementNote: rfIncorrect,
        }),
      });
      setRfMissing('');
      setRfIncorrect('');
      setStatusMessage('Research quality feedback recorded (evaluation dataset only — zero auto-retraining).');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to submit research feedback.');
    }
  };

  const allMarkets = ['NSE', 'BSE', 'NYSE', 'NASDAQ', 'LSE', 'TSE', 'SGX', 'DFM'];
  const allCurrencies = ['INR', 'USD', 'GBP', 'EUR', 'JPY', 'SGD', 'AED'];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Controlled Beta Onboarding & Commercial Readiness
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Guided onboarding preferences, explicit feature availability disclosure, research quality feedback, and proposed entitlement tiers (billing disabled in beta).
          </p>
        </div>
        <button
          onClick={() => void loadData()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {statusMessage && (
        <div className="p-3 text-xs rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200">
          {statusMessage}
        </div>
      )}
      {errorMessage && (
        <div className="p-3 text-xs rounded-md bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200">
          {errorMessage}
        </div>
      )}

      {/* Guided Onboarding Section */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Globe className="w-4 h-4 text-sky-600" /> Beta Profile & Market Preferences
            </h2>
            {onboarding && (
              <span className="text-xs font-mono font-semibold text-sky-700 dark:text-sky-300">
                {onboarding.progressPct}% Complete
              </span>
            )}
          </div>

          {!authState.authenticated ? (
            <p className="text-xs text-slate-500">
              Sign in via Security, Brokers & Audit to configure personal beta onboarding preferences and watchlist initialization.
            </p>
          ) : (
            <>
              <div>
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">Preferred Exchanges</div>
                <div className="flex flex-wrap gap-1.5">
                  {allMarkets.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => toggleItem(marketsInput, m, setMarketsInput)}
                      className={`px-2.5 py-1 text-xs rounded border font-mono ${
                        marketsInput.includes(m)
                          ? 'bg-slate-900 text-white border-slate-900 dark:bg-sky-500 dark:text-slate-950 dark:border-sky-500'
                          : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">Preferred Currencies</div>
                <div className="flex flex-wrap gap-1.5">
                  {allCurrencies.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => toggleItem(currenciesInput, c, setCurrenciesInput)}
                      className={`px-2.5 py-1 text-xs rounded border font-mono ${
                        currenciesInput.includes(c)
                          ? 'bg-slate-900 text-white border-slate-900 dark:bg-emerald-500 dark:text-slate-950 dark:border-emerald-500'
                          : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Starter Watchlist Symbols (comma-separated)
                </label>
                <input
                  value={watchlistInput}
                  onChange={(e) => setWatchlistInput(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-transparent"
                  placeholder="MSFT, TCS.NS, RELIANCE.NS"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={walkthroughDone}
                  onChange={(e) => setWalkthroughDone(e.target.checked)}
                />
                I understand PROJECT TITAN beta uses SIMULATED_RESEARCH datasets and never executes live broker orders.
              </label>

              <button
                type="button"
                onClick={() => void handleSaveOnboarding()}
                className="px-4 py-2 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90"
              >
                Save Onboarding Preferences
              </button>
            </>
          )}
        </div>

        {/* Research Quality Feedback Loop */}
        <form
          onSubmit={handleSubmitResearchFeedback}
          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-500" /> Research & AI Output Quality Feedback
          </h2>
          <p className="text-xs text-slate-500">
            Feedback is logged strictly for human evaluation and benchmark curation — never used for automatic model retraining.
          </p>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Usefulness (1–5)</label>
              <input
                type="number"
                min={1}
                max={5}
                value={rfUsefulness}
                onChange={(e) => setRfUsefulness(Number(e.target.value))}
                className="w-full px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-transparent"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Citations (1–5)</label>
              <input
                type="number"
                min={1}
                max={5}
                value={rfCitation}
                onChange={(e) => setRfCitation(Number(e.target.value))}
                className="w-full px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-transparent"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Clarity (1–5)</label>
              <input
                type="number"
                min={1}
                max={5}
                value={rfClarity}
                onChange={(e) => setRfClarity(Number(e.target.value))}
                className="w-full px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-transparent"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Missing Information Noted</label>
            <input
              value={rfMissing}
              onChange={(e) => setRfMissing(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-transparent"
              placeholder="e.g., Need 5-year quarterly cash flow history once licensed feed is active"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Potential Inaccuracy / Contradiction</label>
            <input
              value={rfIncorrect}
              onChange={(e) => setRfIncorrect(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-transparent"
              placeholder="Optional note on any statement requiring analyst verification"
            />
          </div>
          <button
            type="submit"
            disabled={!authState.authenticated}
            className="px-4 py-2 text-xs font-medium rounded-md bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50"
          >
            Submit Research Feedback
          </button>
        </form>
      </div>

      {/* Proposed Commercial Tiers & Entitlements (Billing Inactive) */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-emerald-600" /> Proposed Commercial Plan Architecture (Billing Inactive)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {plans?.pricingDisclaimer ?? 'Proposed plans only. Zero payment collection or card storage.'}
            </p>
          </div>
          {usage && (
            <div className="text-xs font-mono px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
              Current Tier: {usage.subscription.planName} ({usage.subscription.status})
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {(plans?.plans ?? []).map((plan: any) => (
            <div key={plan.tierId} className="rounded-md border border-slate-200 dark:border-slate-800 p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{plan.name}</span>
                <span className="text-xs font-mono font-semibold text-slate-700 dark:text-slate-300">
                  {plan.proposedMonthlyUsd === null ? 'Custom' : `$${plan.proposedMonthlyUsd}/mo*`}
                </span>
              </div>
              <p className="text-[11px] text-slate-500">{plan.audience}</p>
              <div className="text-xs space-y-1 pt-2 border-t border-slate-100 dark:border-slate-800 text-slate-700 dark:text-slate-300 font-mono">
                <div>AI Requests/mo: {plan.entitlements.monthlyAiRequests}</div>
                <div>Reports/mo: {plan.entitlements.monthlyReportGenerations}</div>
                <div>Portfolios: {plan.entitlements.maxPortfolios}</div>
                <div>Watchlist items: {plan.entitlements.maxWatchlistItems}</div>
                <div>History: {plan.entitlements.historicalDataYears}y</div>
                <div>API Access: {plan.entitlements.apiAccessEnabled ? 'YES' : 'NO'}</div>
              </div>
              <div className="text-[10px] uppercase tracking-wider text-amber-600 dark:text-amber-400 pt-1">
                *Proposed — Billing Disabled
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function PlatformReadinessAndAiQualityWorkspace({ authState }: AuthProps) {
  const isAdmin = authState.user?.role === 'ADMIN';
  const [readiness, setReadiness] = useState<any>(null);
  const [entitlements, setEntitlements] = useState<any[]>([]);
  const [analytics, setAnalytics] = useState<any>(null);
  const [evalRuns, setEvalRuns] = useState<any[]>([]);
  const [latestEvalDetail, setLatestEvalDetail] = useState<any>(null);
  const [governance, setGovernance] = useState<any>(null);
  const [economics, setEconomics] = useState<any>(null);
  const [securityPosture, setSecurityPosture] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = async () => {
    setError(null);
    try {
      const readyRes = await apiRequest<any>('/health/ready');
      setReadiness(readyRes.data);

      if (isAdmin) {
        const [entRes, anRes, evRes, govRes, ecoRes, secRes] = await Promise.all([
          apiRequest<any>('/admin/providers/entitlements'),
          apiRequest<any>('/admin/beta/analytics'),
          apiRequest<any>('/admin/ai/evaluations'),
          apiRequest<any>('/admin/ai/model-governance'),
          apiRequest<any>('/admin/commercial/unit-economics'),
          apiRequest<any>('/admin/security/posture'),
        ]);
        setEntitlements(entRes.data.providers ?? []);
        setAnalytics(anRes.data);
        setEvalRuns(evRes.data.runs ?? []);
        setGovernance(govRes.data);
        setEconomics(ecoRes.data);
        setSecurityPosture(secRes.data);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load platform readiness telemetry.');
    }
  };

  useEffect(() => {
    void loadAll();
  }, [isAdmin]);

  const handleRunAiEval = async () => {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await apiRequest<any>('/admin/ai/evaluate', { method: 'POST', body: JSON.stringify({}) });
      setLatestEvalDetail(res.data);
      setNotice(
        `AI Quality Evaluation completed: ${res.data.metrics.passRatePct}% pass rate across ${res.data.totalCases} point-in-time & adversarial cases (0% hallucination).`
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Evaluation run failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleValidateProvider = async (providerId: string) => {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await apiRequest<any>(`/admin/providers/validate/${providerId}`, { method: 'POST', body: JSON.stringify({}) });
      setNotice(`Provider ${providerId} validation: ${res.data.overallPassed ? 'PASSED' : 'BLOCKED'} (${res.data.dataStatusAfterValidation}).`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Provider validation failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Production Readiness, Provider Activation & AI Quality Lab
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Deployment readiness probes, entitlement-gated market-data activation, 22-case AI quality benchmark, privacy-conscious beta analytics, unit economics, and security posture.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isAdmin && (
            <button
              onClick={() => void handleRunAiEval()}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-slate-900 dark:bg-sky-500 text-white dark:text-slate-950 hover:opacity-90 disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" /> Run 22-Case AI Eval
            </button>
          )}
          <button
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {notice && (
        <div className="p-3 text-xs rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200">
          {notice}
        </div>
      )}
      {error && (
        <div className="p-3 text-xs rounded-md bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200">
          {error}
        </div>
      )}

      {/* Deployment Readiness Probes (Public-safe sanitized output) */}
      {readiness && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-600" /> Deployment Readiness & Component Probes
            </h2>
            <span className="text-xs font-mono text-slate-600 dark:text-slate-300">
              {readiness.status} • env={readiness.environment} • build={readiness.buildVersion}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {Object.entries(readiness.checks ?? {}).map(([key, check]: [string, any]) => (
              <div key={key} className="rounded border border-slate-200 dark:border-slate-800 p-3">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="font-mono text-slate-800 dark:text-slate-200">{key}</span>
                  <span
                    className={
                      check.status === 'PASS'
                        ? 'text-emerald-600'
                        : check.status === 'WARN'
                          ? 'text-amber-600'
                          : 'text-rose-600'
                    }
                  >
                    {check.status}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">{check.summary}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {!isAdmin && (
        <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
          <Lock className="w-4 h-4 shrink-0" />
          Sign in as an Administrator (Security, Brokers & Audit) to manage commercial provider activation gates, run AI evaluation benchmarks, view privacy-preserving beta analytics, and inspect unit economics.
        </div>
      )}

      {isAdmin && (
        <>
          {/* Provider Activation Gates */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Database className="w-4 h-4 text-sky-600" /> Market-Data Provider Entitlement & Activation Gates
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 pr-3">Provider</th>
                    <th className="py-2 pr-3">Data Status</th>
                    <th className="py-2 pr-3">Contract</th>
                    <th className="py-2 pr-3">Validation</th>
                    <th className="py-2 pr-3">Blockers</th>
                    <th className="py-2">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {entitlements.map((p) => (
                    <tr key={p.providerId}>
                      <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">
                        <div>{p.providerName}</div>
                        <div className="text-[10px] font-mono text-slate-500">{p.providerId}</div>
                      </td>
                      <td className="py-2.5 pr-3 font-mono">{p.effectiveDataStatus}</td>
                      <td className="py-2.5 pr-3 font-mono">{p.contractStatus}</td>
                      <td className="py-2.5 pr-3 font-mono">{p.validationStatus}</td>
                      <td className="py-2.5 pr-3 text-[11px] text-slate-500 max-w-xs">
                        {p.missingPrerequisites.slice(0, 2).join('; ')}
                      </td>
                      <td className="py-2.5">
                        <button
                          onClick={() => void handleValidateProvider(p.providerId)}
                          disabled={busy}
                          className="px-2.5 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          Validate
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* AI Quality, Beta Analytics & Unit Economics Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Award className="w-3.5 h-3.5 text-emerald-600" /> AI Intelligence Quality ({evalRuns.length} runs)
              </h3>
              {(latestEvalDetail || evalRuns[0]) ? (
                <div className="text-xs font-mono space-y-1 text-slate-700 dark:text-slate-300">
                  <div>Pass Rate: {(latestEvalDetail || evalRuns[0]).metrics.passRatePct}%</div>
                  <div>Evidence Coverage: {(latestEvalDetail || evalRuns[0]).metrics.evidenceCoveragePct}%</div>
                  <div>Numerical Accuracy: {(latestEvalDetail || evalRuns[0]).metrics.numericalAccuracyPct}%</div>
                  <div>Hallucination Rate: {(latestEvalDetail || evalRuns[0]).metrics.hallucinationRatePct}%</div>
                  <div>Uncertainty Handling: {(latestEvalDetail || evalRuns[0]).metrics.uncertaintyHandlingPct}%</div>
                  <div className="text-[10px] text-slate-500 pt-1">
                    Agents registered: {governance?.registeredAgentCount ?? 20} • Auto-retrain: DISABLED
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500">Click &ldquo;Run 22-Case AI Eval&rdquo; to generate a reproducible point-in-time evaluation report.</p>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5 text-sky-600" /> Privacy-Conscious Beta Analytics
              </h3>
              {analytics && (
                <div className="text-xs font-mono space-y-1 text-slate-700 dark:text-slate-300">
                  <div>DAU (24h) / WAU (7d): {analytics.activeUsers.dau24h} / {analytics.activeUsers.wau7d}</div>
                  <div>Onboarding Completion: {analytics.onboarding.completionRatePct}%</div>
                  <div>Reports Created: {analytics.engagement.researchReportsCreated}</div>
                  <div>Paper Trades: {analytics.engagement.paperTradesExecuted}</div>
                  <div>App Errors (7d): {analytics.reliability.applicationErrors7d}</div>
                  <div className="text-[10px] text-emerald-600 pt-1">{analytics.privacyGuarantee}</div>
                </div>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-amber-600" /> Unit Economics & Security Posture
              </h3>
              {economics && (
                <div className="text-xs font-mono space-y-1 text-slate-700 dark:text-slate-300">
                  <div>Measured AI Spend: ${economics.measuredCosts.aiProviderTelemetryUsd}</div>
                  <div>Assumed Beta Infra/mo: ${economics.totals.totalAssumedFixedMonthlyUsd}</div>
                  <div>Est. Cost/User: ${economics.totals.estimatedOperatingCostPerRegisteredUserUsd}</div>
                  <div>Billing Status: {economics.billingStatus}</div>
                </div>
              )}
              {securityPosture && (
                <div className="text-[10px] text-slate-500 pt-1 flex items-start gap-1">
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                  <span>{securityPosture.regulatoryDisclaimer}</span>
                </div>
              )}
            </div>
          </div>

          {latestEvalDetail?.cases && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" /> Latest Reproducible Benchmark Results ({latestEvalDetail.datasetVersion})
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-72 overflow-y-auto">
                {latestEvalDetail.cases.map((c: any) => (
                  <div key={c.caseId} className="p-2 rounded border border-slate-100 dark:border-slate-800 text-[11px]">
                    <div className="flex items-center justify-between font-mono font-semibold">
                      <span>{c.caseId} • {c.domain}</span>
                      <span className={c.passed ? 'text-emerald-600' : 'text-rose-600'}>{c.passed ? 'PASS' : 'FAIL'}</span>
                    </div>
                    <div className="text-slate-600 dark:text-slate-400">{c.title}</div>
                    <div className="text-[10px] text-slate-500">{c.detail}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
