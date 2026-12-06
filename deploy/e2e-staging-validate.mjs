#!/usr/bin/env node
/**
 * PROJECT TITAN — End-to-End Staging & Frontend Bundle Validation Suite (Milestone 16)
 *
 * Validates:
 * 1. Compiled frontend bundle (dist/) contains zero leaked server secrets, private API keys,
 *    or database credentials (explicitly distinguishes Firebase's public Web SDK client identifier
 *    from server-side secrets like GEMINI_API_KEY, SQL passwords, JWT secrets, or private keys).
 * 2. Security headers (x-content-type-options: nosniff, referrer-policy).
 * 3. Liveness, readiness, build metadata (liveBrokerExecutionLocked === true).
 * 4. Authentication & RBAC fail-closed boundaries (401 for unauthenticated admin/account routes).
 * 5. All 7 financial asset classes & deterministic calculation engines (Equities, Bonds,
 *    Derivatives/Options, ETFs, Mutual Funds, Commodities, Forex; Implied Vol; SIP; Tax).
 * 6. 20-agent AI registry + Risk Guardian fail-closed boundaries (403 AI actor block on protected routes).
 * 7. Research dossiers, peer intelligence, Digital Twin simulation, portfolios, paper trading.
 * 8. Data provenance labeling (SIMULATED_RESEARCH, isLiveAuthorized === false), fail-closed
 *    provider licensing matrix, and real-money execution / billing disabled flags.
 *
 * Usage: node deploy/e2e-staging-validate.mjs http://localhost:3000
 */
import fs from 'node:fs';
import path from 'node:path';

const baseUrl = (process.argv[2] || process.env.STAGING_TARGET_URL || 'http://localhost:3000').replace(/\/$/, '');
const skipDistScan = process.argv.includes('--skip-dist');

function loadPublicFirebaseWebApiKey() {
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (!fs.existsSync(cfgPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    return typeof parsed.apiKey === 'string' && parsed.apiKey.startsWith('AIza') ? parsed.apiKey : null;
  } catch {
    return null;
  }
}

const PUBLIC_FIREBASE_WEB_KEY = loadPublicFirebaseWebApiKey();

const FORBIDDEN_SECRET_PATTERNS = [
  { name: 'OpenAI/Anthropic Secret Key', regex: /sk-[0-9A-Za-z_-]{20,}/ },
  { name: 'PostgreSQL Connection URI with Credentials', regex: /postgres(?:ql)?:\/\/[^"'\s]+:[^"'\s]+@/i },
  { name: 'Private Key PEM Block', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: 'Server SQL Password Leak', regex: /SQL_ADMIN_PASSWORD\s*[:=]\s*["'][^"']+["']/ },
  { name: 'Server JWT Secret Leak', regex: /TITAN_JWT_SECRET\s*[:=]\s*["'][^"']+["']/ },
  { name: 'Server Admin Passcode Leak', regex: /TITAN_ADMIN_PASSCODE\s*[:=]\s*["'][^"']+["']/ },
];

function checkForUnauthorizedGoogleKeys(content, allowPublicFirebaseWebKey) {
  const matches = content.match(/AIza[0-9A-Za-z_-]{20,}/g) || [];
  const unauthorized = matches.filter((m) => !(allowPublicFirebaseWebKey && PUBLIC_FIREBASE_WEB_KEY && m === PUBLIC_FIREBASE_WEB_KEY));
  return unauthorized;
}

function walkFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (/\.(html|js|mjs|cjs|css|json|map)$/i.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

function scanDistBundle() {
  const distDir = path.resolve(process.cwd(), 'dist');
  if (!fs.existsSync(distDir)) {
    return {
      ok: false,
      filesScanned: 0,
      publicFirebaseClientKeyDetected: false,
      findings: ['dist/ directory not found. Run npm run build before running E2E validation.'],
    };
  }
  const files = walkFiles(distDir);
  const findings = [];
  let publicFirebaseClientKeyDetected = false;

  const runtimeGeminiKey = (process.env.GEMINI_API_KEY || '').trim();
  const runtimeSqlPass = (process.env.SQL_PASSWORD || '').trim();
  const runtimeAdminPass = (process.env.SQL_ADMIN_PASSWORD || '').trim();

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(process.cwd(), file);

    for (const pat of FORBIDDEN_SECRET_PATTERNS) {
      if (pat.regex.test(content)) {
        findings.push(`${pat.name} detected in ${rel}`);
      }
    }

    if (PUBLIC_FIREBASE_WEB_KEY && content.includes(PUBLIC_FIREBASE_WEB_KEY)) {
      publicFirebaseClientKeyDetected = true;
    }

    const unauthorizedGoogleKeys = checkForUnauthorizedGoogleKeys(content, true);
    if (unauthorizedGoogleKeys.length > 0) {
      findings.push(`Unauthorized Google/Gemini API key pattern detected in ${rel}`);
    }

    if (runtimeGeminiKey && runtimeGeminiKey.length > 10 && runtimeGeminiKey !== 'MY_GEMINI_API_KEY' && content.includes(runtimeGeminiKey)) {
      findings.push(`Runtime GEMINI_API_KEY leaked into ${rel}`);
    }
    if (runtimeSqlPass && runtimeSqlPass.length > 8 && content.includes(runtimeSqlPass)) {
      findings.push(`Runtime SQL_PASSWORD leaked into ${rel}`);
    }
    if (runtimeAdminPass && runtimeAdminPass.length > 8 && content.includes(runtimeAdminPass)) {
      findings.push(`Runtime SQL_ADMIN_PASSWORD leaked into ${rel}`);
    }
  }

  return {
    ok: files.length > 0 && findings.length === 0,
    filesScanned: files.length,
    publicFirebaseClientKeyDetected,
    findings,
  };
}

const HTTP_CHECKS = [
  {
    name: 'SPA Root Delivery (200 HTML)',
    method: 'GET',
    path: '/',
    expectStatus: 200,
    expectJson: false,
    validateText: (text) => text.includes('<!doctype html') || text.includes('<!DOCTYPE html'),
  },
  {
    name: 'Health Liveness + Security Headers',
    method: 'GET',
    path: '/api/v1/health/live',
    expectStatus: 200,
    expectJson: true,
    validateHeaders: (headers) =>
      headers.get('x-content-type-options') === 'nosniff' &&
      Boolean(headers.get('referrer-policy')),
    validate: (j) => j?.data?.status === 'ALIVE',
  },
  {
    name: 'Health Readiness Probe',
    method: 'GET',
    path: '/api/v1/health/ready',
    expectStatus: 200,
    expectJson: true,
    validate: (j) => ['READY', 'DEGRADED'].includes(j?.data?.status),
  },
  {
    name: 'Build Metadata & Real-Money Broker Lock',
    method: 'GET',
    path: '/api/v1/health/build',
    expectStatus: 200,
    expectJson: true,
    validate: (j) => Boolean(j?.data?.buildVersion) && j?.data?.liveBrokerExecutionLocked === true,
  },
  {
    name: 'Auth Status Probe (Public Safe Metadata)',
    method: 'GET',
    path: '/api/v1/auth/status',
    expectStatus: 200,
    expectJson: true,
    validate: (j) => typeof j?.data?.authenticated === 'boolean',
  },
  {
    name: 'RBAC Fail-Closed: Unauthenticated Admin Security Preflight -> 401',
    method: 'GET',
    path: '/api/v1/admin/security/assessment/preflight',
    expectStatus: 401,
    expectJson: true,
  },
  {
    name: 'RBAC Fail-Closed: Unauthenticated Admin Deployment Profile -> 401',
    method: 'GET',
    path: '/api/v1/ops/deployment-profile',
    expectStatus: 401,
    expectJson: true,
  },
  {
    name: 'RBAC Fail-Closed: Unauthenticated Account Profile -> 401',
    method: 'GET',
    path: '/api/v1/account/profile',
    expectStatus: 401,
    expectJson: true,
  },
  {
    name: 'Risk Guardian AI Actor Hard Block on Protected Admin Domain -> 403',
    method: 'GET',
    path: '/api/v1/admin/beta/overview',
    headers: { 'x-titan-actor-type': 'AI_AGENT' },
    expectStatus: 403,
    expectJson: true,
  },
  {
    name: 'Risk Guardian Status & Active Capital Protection Rules',
    method: 'GET',
    path: '/api/v1/risk/status',
    expectStatus: 200,
    expectJson: true,
    validate: (j) =>
      Boolean(j?.data?.rules) &&
      typeof j?.data?.rules?.maxTradeRiskPct === 'number' &&
      typeof j?.data?.rules?.maxDrawdownPct === 'number',
  },
  {
    name: 'All 7 Asset Classes Present in Instruments Catalog',
    method: 'GET',
    path: '/api/v1/instruments',
    expectStatus: 200,
    expectJson: true,
    validate: (j) => {
      const list = Array.isArray(j?.data?.items) ? j.data.items : Array.isArray(j?.data) ? j.data : [];
      if (list.length < 20) return false;
      const classes = new Set(list.map((item) => String(item.assetClass || item.asset_class || '').toUpperCase()));
      return classes.size >= 7;
    },
  },
  {
    name: 'Multi-Asset Analytics Engine (MSFT Equity)',
    method: 'GET',
    path: '/api/v1/instruments/inst-nasdaq-msft/asset-analytics',
    expectStatus: 200,
    expectJson: true,
    validate: (j) => Boolean(j?.data),
  },
  {
    name: 'Derivatives Implied Volatility Engine (Black-Scholes Newton-Raphson)',
    method: 'POST',
    path: '/api/v1/derivatives/implied-vol',
    body: {
      optionType: 'CALL',
      marketPrice: 6.89,
      spot: 100,
      strike: 100,
      timeToExpiryYears: 0.5,
      riskFreeRatePct: 5,
    },
    expectStatus: 200,
    expectJson: true,
    validate: (j) => typeof j?.data?.impliedVolPct === 'number' && j.data.impliedVolPct > 0 && j?.data?.converged === true,
  },
  {
    name: 'Wealth SIP Compounding Engine',
    method: 'POST',
    path: '/api/v1/wealth/sip-simulate',
    body: {
      monthlyContribution: 1000,
      expectedAnnualReturnPct: 10,
      annualInflationPct: 3,
      years: 10,
      annualStepUpPct: 5,
    },
    expectStatus: 200,
    expectJson: true,
    validate: (j) => Boolean(j?.data) && typeof j?.data?.nominalCorpus === 'number' && j.data.nominalCorpus > 120000,
  },
  {
    name: 'Wealth Capital Gains Tax Engine (India FY2025-26)',
    method: 'POST',
    path: '/api/v1/wealth/tax-estimate',
    body: {
      jurisdiction: 'INDIA_FY2025_26',
      realizedShortTermGain: 50000,
      realizedLongTermGain: 250000,
      currency: 'INR',
    },
    expectStatus: 200,
    expectJson: true,
    validate: (j) => Boolean(j?.data) && typeof j?.data?.totalEstimatedTax === 'number',
  },
  {
    name: '20-Agent AI Orchestration Registry',
    method: 'GET',
    path: '/api/v1/ai/agents',
    expectStatus: 200,
    expectJson: true,
    validate: (j) => {
      const agents = Array.isArray(j?.data) ? j.data : j?.data?.agents;
      return Array.isArray(agents) && agents.length === 20;
    },
  },
  {
    name: 'Company Intelligence Dossier & Canonical MIC',
    method: 'GET',
    path: '/api/v1/research/company/inst-nasdaq-msft',
    expectStatus: 200,
    expectJson: true,
    validate: (j) => j?.data?.canonical?.mic === 'XNAS',
  },
  {
    name: 'Peer Intelligence Matrix',
    method: 'GET',
    path: '/api/v1/research/peers/inst-nasdaq-msft',
    expectStatus: 200,
    expectJson: true,
    validate: (j) => Boolean(j?.data),
  },
  {
    name: 'Portfolio Digital Twin Presets (>= 6 Macro Scenarios)',
    method: 'GET',
    path: '/api/v1/portfolios/digital-twin/presets',
    expectStatus: 200,
    expectJson: true,
    validate: (j) => Array.isArray(j?.data?.presets) && j.data.presets.length >= 6,
  },
  {
    name: 'Portfolio Digital Twin Live Stress Simulation',
    method: 'POST',
    path: '/api/v1/portfolios/digital-twin/simulate',
    body: { presetId: 'rate-shock-200bps', portfolioId: 'port-global-core' },
    expectStatus: 200,
    expectJson: true,
    validate: (j) => Boolean(j?.data),
  },
  {
    name: 'Portfolios & Holdings Read Integrity',
    method: 'GET',
    path: '/api/v1/portfolios',
    expectStatus: 200,
    expectJson: true,
    validate: (j) => Boolean(j?.data?.portfolio?.id) && Array.isArray(j?.data?.holdings) && j.data.holdings.length >= 1,
  },
  {
    name: 'Paper-Trading Brokers Registry (No Live-Money Execution Active)',
    method: 'GET',
    path: '/api/v1/brokers',
    expectStatus: 200,
    expectJson: true,
    validate: (j) => {
      const list = Array.isArray(j?.data) ? j.data : j?.data?.brokers;
      return Array.isArray(list) && list.every((b) => String(b.mode || b.executionMode || 'PAPER').toUpperCase() !== 'LIVE_ENABLED');
    },
  },
  {
    name: 'Data Provenance Labeling (SIMULATED_RESEARCH, isLiveAuthorized === false)',
    method: 'GET',
    path: '/api/v1/markets/provenance/inst-nasdaq-msft',
    expectStatus: 200,
    expectJson: true,
    validate: (j) => j?.data?.dataStatus === 'SIMULATED_RESEARCH' && j?.data?.isLiveAuthorized === false,
  },
  {
    name: 'Market-Data Licensing Matrix (Fail-Closed HTTP 412 Guard)',
    method: 'GET',
    path: '/api/v1/markets/licensing-matrix',
    expectStatus: 200,
    expectJson: true,
    validate: (j) => Boolean(j?.data) && JSON.stringify(j.data).includes('412'),
  },
  {
    name: 'Compliance & Legal Matrix (Real-Money Trading & Billing Disabled)',
    method: 'GET',
    path: '/api/v1/compliance/legal-matrix',
    expectStatus: 200,
    expectJson: true,
    validate: (j) =>
      j?.data?.realMoneyBrokerExecutionDisabled === true &&
      j?.data?.paymentCollectionDisabled === true,
  },
  {
    name: 'Commercial Plans Catalog (Billing Disabled)',
    method: 'GET',
    path: '/api/v1/commercial/plans',
    expectStatus: 200,
    expectJson: true,
    validate: (j) => Array.isArray(j?.data?.plans) && j?.data?.billingActive === false,
  },
];

async function main() {
  const startedAt = Date.now();
  const results = [];
  let passed = 0;
  let failed = 0;

  if (!skipDistScan) {
    const distResult = scanDistBundle();
    if (distResult.ok) {
      passed++;
      results.push({
        name: `Frontend Bundle Secret Scan (${distResult.filesScanned} dist files; zero server secrets)`,
        status: 'PASS',
        publicFirebaseClientKeyVerifiedOnly: distResult.publicFirebaseClientKeyDetected,
        latencyMs: 0,
      });
    } else {
      failed++;
      results.push({
        name: `Frontend Bundle Secret Scan (${distResult.filesScanned} dist files)`,
        status: 'FAIL',
        detail: distResult.findings.join('; '),
      });
    }
  }

  for (const check of HTTP_CHECKS) {
    const url = `${baseUrl}${check.path}`;
    const reqStart = Date.now();
    try {
      const headers = {
        Accept: 'application/json, text/html',
        ...(check.body ? { 'Content-Type': 'application/json' } : {}),
        ...(check.headers ?? {}),
      };
      const res = await fetch(url, {
        method: check.method,
        headers,
        body: check.body ? JSON.stringify(check.body) : undefined,
      });
      const text = await res.text();
      const latencyMs = Date.now() - reqStart;

      if (res.status !== check.expectStatus) {
        failed++;
        results.push({
          name: check.name,
          status: 'FAIL',
          httpStatus: res.status,
          expectedStatus: check.expectStatus,
          latencyMs,
          detail: text.slice(0, 200),
        });
        continue;
      }

      if (check.validateHeaders && !check.validateHeaders(res.headers)) {
        failed++;
        results.push({
          name: check.name,
          status: 'FAIL',
          httpStatus: res.status,
          latencyMs,
          detail: 'Required security headers missing or invalid',
        });
        continue;
      }

      let leakedPattern = null;
      for (const pat of FORBIDDEN_SECRET_PATTERNS) {
        if (pat.regex.test(text)) {
          leakedPattern = pat.name;
          break;
        }
      }
      if (!leakedPattern && checkForUnauthorizedGoogleKeys(text, false).length > 0) {
        leakedPattern = 'Google API Key in HTTP Response';
      }
      if (leakedPattern) {
        failed++;
        results.push({
          name: check.name,
          status: 'FAIL',
          httpStatus: res.status,
          latencyMs,
          detail: `Secret pattern leaked: ${leakedPattern}`,
        });
        continue;
      }

      if (check.validateText && !check.validateText(text)) {
        failed++;
        results.push({
          name: check.name,
          status: 'FAIL',
          httpStatus: res.status,
          latencyMs,
          detail: 'Text payload validation failed',
        });
        continue;
      }

      if (check.expectJson) {
        const json = JSON.parse(text);
        if (check.validate && !check.validate(json)) {
          failed++;
          results.push({
            name: check.name,
            status: 'FAIL',
            httpStatus: res.status,
            latencyMs,
            detail: `JSON payload validation failed: ${JSON.stringify(json).slice(0, 240)}`,
          });
          continue;
        }
      }

      passed++;
      results.push({
        name: check.name,
        status: 'PASS',
        httpStatus: res.status,
        latencyMs,
      });
    } catch (err) {
      failed++;
      results.push({
        name: check.name,
        status: 'FAIL',
        latencyMs: Date.now() - reqStart,
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const total = passed + failed;
  const report = {
    status: failed === 0 ? 'PASSED' : 'FAILED',
    timestampUtc: new Date().toISOString(),
    targetUrl: baseUrl,
    totalChecks: total,
    passed,
    failed,
    durationMs: Date.now() - startedAt,
    checks: results,
  };

  console.log(JSON.stringify(report, null, 2));
  process.exit(failed === 0 ? 0 : 1);
}

main();
