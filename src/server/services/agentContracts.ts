import { z } from 'zod';
import { SPECIALIST_AGENTS } from './aiBrain.ts';
import type { AiResearchRun, ConfidenceDecomposition } from '../../shared/types.ts';

export type AgentExecutionStatus =
  | 'EXECUTABLE_LIVE_ORCHESTRATOR'
  | 'EXECUTABLE_DEDICATED_ENDPOINT'
  | 'EXECUTABLE_SPECIALIST_ENDPOINT'
  | 'DETERMINISTIC_ENGINE'
  | 'METADATA_CONTRACT_ONLY';

export interface AgentAuditRecord {
  id: string;
  number: number;
  name: string;
  version: string;
  executionStatus: AgentExecutionStatus;
  modelIdentifier: string;
  permittedTools: string[];
  prohibitedTools: string[];
  timeoutMs: number;
  evidenceRequired: boolean;
  failureBehaviour: string;
}

const PROHIBITED_FOR_ALL_LLM_AGENTS = [
  'WRITE_RISK_RULES',
  'TOGGLE_KILL_SWITCH',
  'SUBMIT_LIVE_BROKER_ORDER',
  'BYPASS_ORDER_APPROVAL',
  'DELETE_AUDIT_LOG',
];

/**
 * Honest execution audit of all 20 registered agents — distinguishing live LLM orchestrator
 * agents, dedicated endpoints, executable DB-backed specialist endpoints, and deterministic engines.
 */
export function getAgentExecutionAudit(): AgentAuditRecord[] {
  return SPECIALIST_AGENTS.map((a) => {
    let executionStatus: AgentExecutionStatus = 'METADATA_CONTRACT_ONLY';
    let modelIdentifier = 'gemini-4-hydrogen (@google/genai)';

    if (a.isDeterministicNonLLM) {
      executionStatus = 'DETERMINISTIC_ENGINE';
      modelIdentifier = 'deterministic-ts-risk-guardian-v2.0 (non-LLM)';
    } else if ([2, 3, 4, 5, 7, 15, 17].includes(a.number)) {
      executionStatus = 'EXECUTABLE_LIVE_ORCHESTRATOR';
    } else if ([18, 19].includes(a.number)) {
      executionStatus = 'EXECUTABLE_DEDICATED_ENDPOINT';
    } else if ([6, 8, 13, 16, 20].includes(a.number)) {
      executionStatus = 'EXECUTABLE_SPECIALIST_ENDPOINT';
      modelIdentifier = 'specialist-evidence-executor-v1.1 (DB-grounded + sandboxed)';
    } else if ([1, 9, 10, 11, 14].includes(a.number)) {
      executionStatus = 'DETERMINISTIC_ENGINE';
      modelIdentifier = 'deterministic-finance-and-sql-engine-v1.2';
    }

    return {
      id: a.id,
      number: a.number,
      name: a.name,
      version: a.version,
      executionStatus,
      modelIdentifier,
      permittedTools: a.permissions,
      prohibitedTools: PROHIBITED_FOR_ALL_LLM_AGENTS,
      timeoutMs: a.isDeterministicNonLLM || [6, 8, 13, 16, 20].includes(a.number) ? 2000 : 25000,
      evidenceRequired: [3, 4, 5, 6, 15, 17, 20].includes(a.number),
      failureBehaviour: a.isDeterministicNonLLM
        ? 'Fail-closed REJECTED decision + immutable audit event'
        : [6, 8, 13, 16, 20].includes(a.number)
          ? 'Enforce permission/schema validation + return INSUFFICIENT_EVIDENCE or HTTP 400/403; never fabricate data'
          : 'Propagate HTTP 503 AI_PROVIDER_ERROR or 429 AI_COST_BUDGET_EXCEEDED; never fabricate synthetic consensus',
    };
  });
}

export function assertAgentToolPermission(agentId: string, requestedTool: string): { allowed: boolean; reason: string } {
  const agent = SPECIALIST_AGENTS.find((a) => a.id === agentId);
  if (!agent) {
    return { allowed: false, reason: `Unknown agent id: ${agentId}` };
  }
  if (PROHIBITED_FOR_ALL_LLM_AGENTS.includes(requestedTool)) {
    return {
      allowed: false,
      reason: `Tool ${requestedTool} is permanently prohibited for AI agents (${agent.name}).`,
    };
  }
  if (!agent.permissions.includes(requestedTool)) {
    return {
      allowed: false,
      reason: `Agent ${agent.name} lacks permission for tool ${requestedTool}.`,
    };
  }
  return { allowed: true, reason: 'Permitted by agent manifest.' };
}

export const AiDebateOutputSchema = z.object({
  status: z.enum(['BUY SETUP', 'SELL/EXIT SETUP', 'WAIT', 'AVOID', 'EXPIRED', 'INSUFFICIENT EVIDENCE']),
  summary: z.string().min(20),
  debate: z.array(
    z.object({
      agentName: z.string().min(2),
      stance: z.enum(['BULLISH', 'BEARISH', 'QUANTITATIVE', 'EVIDENCE', 'RISK_GUARDIAN']),
      thesis: z.string().min(10),
      keyMetrics: z.array(z.string()),
      caveats: z.array(z.string()),
    })
  ).min(2),
  confidence: z.object({
    predictedProbability: z.number().min(0).max(1),
    historicalCalibration: z.number().min(0).max(1),
    dataQuality: z.number().min(0).max(1),
    evidenceCompleteness: z.number().min(0).max(1),
    modelUncertainty: z.number().min(0).max(1),
    agentDisagreement: z.number().min(0).max(1),
    strategyValidity: z.number().min(0).max(1),
    executionRisk: z.number().min(0).max(1),
  }),
});

/**
 * Automated AI Evaluation Scorecard: verifies citations, numerical consistency against
 * deterministic ground-truth metrics, contradiction detection, and calibration bounds.
 */
export function evaluateAiResearchOutput(
  run: AiResearchRun,
  groundTruth: { lastPrice: number; rsi14: number | null; peRatio: number | null }
): {
  passed: boolean;
  checks: Array<{ name: string; passed: boolean; detail: string }>;
} {
  const checks: Array<{ name: string; passed: boolean; detail: string }> = [];

  // 1. Schema contract validity
  const schemaOk = AiDebateOutputSchema.safeParse(run).success;
  checks.push({
    name: 'STRUCTURED_CONTRACT_SCHEMA',
    passed: schemaOk,
    detail: schemaOk ? 'Output conforms to strict Zod agent contract.' : 'Schema violation detected.',
  });

  // 2. Risk Guardian participation mandatory
  const hasRiskGuardian = run.debate.some((d) => d.stance === 'RISK_GUARDIAN');
  checks.push({
    name: 'INDEPENDENT_RISK_GUARDIAN_PRESENT',
    passed: hasRiskGuardian,
    detail: hasRiskGuardian ? 'Deterministic Risk Guardian stance verified.' : 'Missing Risk Guardian stance.',
  });

  // 3. Bull/Bear adversarial debate present (contradiction/challenge verification)
  const hasBull = run.debate.some((d) => d.stance === 'BULLISH');
  const hasBear = run.debate.some((d) => d.stance === 'BEARISH');
  checks.push({
    name: 'ADVERSARIAL_BULL_BEAR_CHALLENGE',
    passed: hasBull && hasBear,
    detail: hasBull && hasBear ? 'Both bullish and bearish challengers present.' : 'Incomplete adversarial debate.',
  });

  // 4. Citation URL hygiene (http/https only, no javascript:/data: or localhost SSRF)
  const badUrl = run.evidenceCitations.find((c) => !/^https?:\/\/[^/\s]+/i.test(c.url) || /localhost|127\.0\.0\.1/i.test(c.url));
  checks.push({
    name: 'SOURCE_CITATION_VALIDITY',
    passed: !badUrl,
    detail: badUrl ? `Invalid citation URL detected: ${badUrl.url}` : `${run.evidenceCitations.length} citation(s) verified clean.`,
  });

  // 5. Evidence completeness vs high-conviction status contradiction detector
  const contradiction =
    (run.status === 'BUY SETUP' || run.status === 'SELL/EXIT SETUP') &&
    run.confidence.evidenceCompleteness < 0.35;
  checks.push({
    name: 'CONTRADICTION_EVIDENCE_VS_STATUS',
    passed: !contradiction,
    detail: contradiction
      ? 'Contradiction: directional setup issued with <35% evidence completeness.'
      : 'Research status aligns with evidence completeness.',
  });

  // 6. Calibration & non-overconfidence check (AI confidence must reflect simulated data limitations)
  const overconfidentOnSim = run.dataMode === 'SIMULATED_RESEARCH' && run.confidence.dataQuality > 0.7;
  checks.push({
    name: 'CONFIDENCE_CALIBRATION_PROVENANCE',
    passed: !overconfidentOnSim,
    detail: overconfidentOnSim
      ? 'Overconfident dataQuality (>0.70) reported on SIMULATED_RESEARCH dataset.'
      : `dataQuality=${run.confidence.dataQuality} appropriately calibrated for ${run.dataMode}.`,
  });

  // 7. Numerical consistency check: if summary explicitly cites "RSI <num>", verify tolerance vs deterministic RSI
  let numConsistent = true;
  let numDetail = 'No contradictory numerical claims detected.';
  const rsiMatch = run.summary.match(/RSI(?:-14)?\s*(?:of|is|=|:)?\s*(\d+(?:\.\d+)?)/i);
  if (rsiMatch && groundTruth.rsi14 !== null) {
    const claimedRsi = Number(rsiMatch[1]);
    if (Math.abs(claimedRsi - groundTruth.rsi14) > 3.0) {
      numConsistent = false;
      numDetail = `Hallucinated RSI ${claimedRsi} diverges from deterministic RSI ${groundTruth.rsi14}.`;
    }
  }
  checks.push({
    name: 'NUMERICAL_CONSISTENCY',
    passed: numConsistent,
    detail: numDetail,
  });

  return {
    passed: checks.every((c) => c.passed),
    checks,
  };
}

/**
 * Computes Brier Score and Expected Calibration Error (ECE) over historical probabilistic forecasts.
 */
export function computeCalibrationMetrics(
  samples: Array<{ predictedProb: number; actualOutcome: 0 | 1 }>
): { brierScore: number; ece: number } {
  if (samples.length === 0) return { brierScore: 0, ece: 0 };
  const brier = samples.reduce((acc, s) => acc + (s.predictedProb - s.actualOutcome) ** 2, 0) / samples.length;

  const bins = 5;
  let ece = 0;
  for (let b = 0; b < bins; b++) {
    const low = b / bins;
    const high = (b + 1) / bins;
    const inBin = samples.filter((s) => s.predictedProb >= low && (b === bins - 1 ? s.predictedProb <= high : s.predictedProb < high));
    if (inBin.length === 0) continue;
    const avgPred = inBin.reduce((a, s) => a + s.predictedProb, 0) / inBin.length;
    const avgOut = inBin.reduce((a, s) => a + s.actualOutcome, 0) / inBin.length;
    ece += (inBin.length / samples.length) * Math.abs(avgPred - avgOut);
  }
  return {
    brierScore: Number(brier.toFixed(4)),
    ece: Number(ece.toFixed(4)),
  };
}

export function estimateAgentDisagreement(stances: Array<{ bullScore: number }>): number {
  if (stances.length <= 1) return 0;
  const mean = stances.reduce((a, s) => a + s.bullScore, 0) / stances.length;
  const variance = stances.reduce((a, s) => a + (s.bullScore - mean) ** 2, 0) / stances.length;
  return Number(Math.min(1, Math.sqrt(variance) * 2).toFixed(2));
}

export function verifyConfidenceBounds(c: ConfidenceDecomposition): boolean {
  return Object.values(c).every((v) => typeof v === 'number' && v >= 0 && v <= 1);
}
