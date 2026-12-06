import React, { useEffect, useState } from 'react';
import { ShieldAlert, Server, Database, Scale, CheckCircle2, AlertTriangle, Play, Lock } from 'lucide-react';
import { apiRequest } from '../api.ts';

interface AuthProps {
  authState: {
    authenticated: boolean;
    user: { id: string; email: string; displayName: string; role: string } | null;
  };
}

export function ReleaseExecutionAndPilotWorkspace({ authState }: AuthProps) {
  const isAdmin = authState.authenticated && authState.user?.role === 'ADMIN';
  const [pilotCohort, setPilotCohort] = useState<any>(null);
  const [licensingMatrix, setLicensingMatrix] = useState<any>(null);
  const [legalMatrix, setLegalMatrix] = useState<any>(null);
  const [preflight, setPreflight] = useState<any>(null);
  const [pilotMonitoring, setPilotMonitoring] = useState<any>(null);
  const [resilience, setResilience] = useState<any>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const loadData = async () => {
    try {
      const [cohortRes, licRes, legRes] = await Promise.all([
        apiRequest('/pilot/cohort'),
        apiRequest('/markets/licensing-matrix'),
        apiRequest('/compliance/legal-matrix'),
      ]);
      setPilotCohort(cohortRes.data);
      setLicensingMatrix(licRes.data);
      setLegalMatrix(legRes.data);

      if (isAdmin) {
        const [preRes, monRes, resiRes] = await Promise.all([
          apiRequest('/admin/security/assessment/preflight'),
          apiRequest('/admin/pilot/monitoring'),
          apiRequest('/admin/ops/resilience'),
        ]);
        setPreflight(preRes.data);
        setPilotMonitoring(monRes.data);
        setResilience(resiRes.data);
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Unable to load release execution data.');
    }
  };

  useEffect(() => {
    void loadData();
  }, [isAdmin]);

  const handleRunDrDrill = async () => {
    setBusyAction('dr');
    setStatusMessage(null);
    try {
      const res = await apiRequest<any>('/admin/ops/dr-drill', { method: 'POST', body: JSON.stringify({}) });
      setStatusMessage(
        `DR restore drill ${res.data.passed ? 'PASSED' : 'FAILED'} in ${res.data.observedRtoSeconds}s (${res.data.restoredTableCount} tables verified, SHA-256 ${res.data.backupSha256.slice(0, 12)}...).`
      );
      await loadData();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'DR drill failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleTogglePilotStop = async () => {
    if (!pilotCohort) return;
    setBusyAction('stop');
    setStatusMessage(null);
    try {
      if (pilotCohort.incidentStopActive) {
        await apiRequest('/admin/pilot/incident-clear', {
          method: 'POST',
          body: JSON.stringify({ nextStatus: 'PREPARED' }),
        });
        setStatusMessage('Pilot incident stop cleared — cohort returned to PREPARED (manual invite-only).');
      } else {
        await apiRequest('/admin/pilot/incident-stop', {
          method: 'POST',
          body: JSON.stringify({
            reason: 'Operator-initiated pilot safety hold for verification review.',
            suspendedCapabilities: ['AI_RESEARCH', 'PAPER_TRADING'],
          }),
        });
        setStatusMessage('Pilot incident stop ENGAGED — affected capabilities suspended.');
      }
      await loadData();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Pilot incident action failed.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Release Execution, Pentest Readiness & Controlled Pilot
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Milestone 15 release gates: Cloud Run staging readiness, Android CI, third-party pentest register, authorized market-data gates, DR restore drills & jurisdiction compliance.
          </p>
        </div>
        {isAdmin && (
          <div className="flex items-center gap-2">
            <button
              onClick={handleRunDrDrill}
              disabled={busyAction !== null}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md hover:opacity-90 disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              {busyAction === 'dr' ? 'Running Restore Drill...' : 'Run Live DR Restore Drill'}
            </button>
            <button
              onClick={handleTogglePilotStop}
              disabled={busyAction !== null}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-amber-500 text-amber-700 dark:text-amber-300 rounded-md hover:bg-amber-50 dark:hover:bg-amber-950/30 disabled:opacity-50"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              {pilotCohort?.incidentStopActive ? 'Clear Incident Stop' : 'Trigger Pilot Stop'}
            </button>
          </div>
        )}
      </div>

      {statusMessage && (
        <div className="p-3 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200">
          {statusMessage}
        </div>
      )}

      {/* Controlled Pilot & Release Gate Summary */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Server className="w-4 h-4" />
            <span>Controlled Pilot Cohort</span>
          </div>
          <div className="mt-2 text-lg font-semibold font-mono text-slate-900 dark:text-slate-100">
            {pilotCohort?.pilotStatus ?? 'PREPARED'}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Cap: {pilotCohort?.maxUsers ?? 25} users · Auto-expand blocked
          </p>
        </div>

        <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Lock className="w-4 h-4" />
            <span>Market-Data Fail-Closed</span>
          </div>
          <div className="mt-2 text-lg font-semibold font-mono text-slate-900 dark:text-slate-100">
            HTTP 412
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {licensingMatrix?.activeMode ?? 'SIMULATED_RESEARCH'} · 0 commercial licenses
          </p>
        </div>

        <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Scale className="w-4 h-4" />
            <span>Legal Launch Blockers</span>
          </div>
          <div className="mt-2 text-lg font-semibold font-mono text-amber-600 dark:text-amber-400">
            {legalMatrix?.blockingItemsCount ?? 7} Pending Counsel
          </div>
          <p className="text-xs text-slate-500 mt-1">
            No regulatory certification claimed
          </p>
        </div>

        <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Database className="w-4 h-4" />
            <span>DR Restore Target</span>
          </div>
          <div className="mt-2 text-lg font-semibold font-mono text-slate-900 dark:text-slate-100">
            RPO 5m / RTO 60m
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {resilience?.recentDrills?.length ?? 0} verified drill run(s) logged
          </p>
        </div>
      </div>

      {/* Market-Data Licensing Readiness */}
      <section className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Authorized Market-Data Licensing Matrix (Fail-Closed HTTP 412 — PROVIDER_NOT_AUTHORIZED)
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="py-2 pr-3">Region</th>
                <th className="py-2 pr-3">Authorized Vendor Candidates</th>
                <th className="py-2 pr-3">Coverage</th>
                <th className="py-2 pr-3">Indicative Cost (Estimate Only)</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(licensingMatrix?.vendorEvaluations ?? []).map((v: any) => (
                <tr key={v.region}>
                  <td className="py-2 pr-3 font-mono font-medium">{v.region}</td>
                  <td className="py-2 pr-3">{v.vendorCandidates.join('; ')}</td>
                  <td className="py-2 pr-3">{v.coverage}</td>
                  <td className="py-2 pr-3 text-slate-500">{v.indicativeMonthlyEstimateUsd}</td>
                  <td className="py-2 font-mono text-amber-600 dark:text-amber-400">{v.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Jurisdiction Legal & Compliance Matrix */}
      <section className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Jurisdiction-Specific Legal & Regulatory Readiness Matrix
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="py-2 pr-3">Jurisdiction</th>
                <th className="py-2 pr-3">Domain</th>
                <th className="py-2 pr-3">Current Posture</th>
                <th className="py-2">Review Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(legalMatrix?.items ?? []).map((item: any) => (
                <tr key={item.id}>
                  <td className="py-2 pr-3 font-mono font-medium">{item.jurisdiction}</td>
                  <td className="py-2 pr-3">{item.regulatoryDomain}</td>
                  <td className="py-2 pr-3 text-slate-600 dark:text-slate-300">{item.titanCurrentPosture}</td>
                  <td className="py-2 font-mono text-amber-600 dark:text-amber-400">{item.reviewStatus}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Admin-only Pentest Pre-flight, Pilot Monitoring & DR Runbook */}
      {isAdmin ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Security Assessment Register (Internal Pre-Flight Only)
              </h2>
              <span className="text-[11px] font-mono text-amber-600 dark:text-amber-400">
                3rd-Party Pentest: BLOCKED_EXTERNAL
              </span>
            </div>
            <div className="space-y-2">
              {(preflight?.findingsRegister ?? []).map((f: any) => (
                <div key={f.id} className="p-2.5 rounded border border-slate-200 dark:border-slate-800 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-900 dark:text-slate-100">{f.title}</span>
                    <span className="font-mono text-[11px] text-amber-600 dark:text-amber-400">{f.severity}</span>
                  </div>
                  <p className="text-slate-500 mt-1">{f.remediationPlan}</p>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                    <span>Owner: {f.remediationOwner}</span>
                    <span className="font-mono">{f.retestStatus}</span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              10-Metric Pilot Telemetry & Recent DR Restore Drills
            </h2>
            {pilotMonitoring && (
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="p-2 rounded bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-slate-500">API Reliability</div>
                  <div className="font-mono font-semibold">{pilotMonitoring.metrics.apiReliabilityPct}%</div>
                </div>
                <div className="p-2 rounded bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-slate-500">5xx Crashes / AI Failures</div>
                  <div className="font-mono font-semibold">
                    {pilotMonitoring.metrics.applicationCrashes5xx} / {pilotMonitoring.metrics.aiAgentFailures}
                  </div>
                </div>
                <div className="p-2 rounded bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-slate-500">Risk Guardian Rejections</div>
                  <div className="font-mono font-semibold">{pilotMonitoring.metrics.riskGuardianRejections}</div>
                </div>
                <div className="p-2 rounded bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-slate-500">Incorrect Output Flags</div>
                  <div className="font-mono font-semibold">{pilotMonitoring.metrics.userReportedIncorrectOutputs}</div>
                </div>
              </div>
            )}
            <div className="space-y-1.5">
              {(resilience?.recentDrills ?? []).slice(0, 4).map((d: any) => (
                <div key={d.id} className="flex items-center justify-between text-xs p-2 rounded border border-slate-200 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    {d.passed ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                    )}
                    <span className="font-mono">{d.restoredTableCount} tables</span>
                    <span className="text-slate-500">RTO {d.observedRtoSeconds}s</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400">{d.backupSha256.slice(0, 10)}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      ) : (
        <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-600 dark:text-slate-400">
          Sign in as an <span className="font-mono font-semibold">ADMIN</span> in Security, Brokers & Audit to inspect the pentest vulnerability register, 10-metric pilot monitoring telemetry, and execute live DR restore drills.
        </div>
      )}
    </div>
  );
}
