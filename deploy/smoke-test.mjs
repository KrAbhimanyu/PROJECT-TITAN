#!/usr/bin/env node
/**
 * PROJECT TITAN — Post-Deployment Smoke Verification Script (Milestone 15)
 * Verifies liveness, readiness, build metadata, RBAC fail-closed auth gate (401),
 * security headers, market-data provenance, commercial plan catalog (billing disabled),
 * and ensures zero secret patterns leak in any response body.
 *
 * Usage: node deploy/smoke-test.mjs http://localhost:3000
 */
const baseUrl = (process.argv[2] || process.env.SMOKE_TARGET_URL || 'http://localhost:3000').replace(/\/$/, '');

const CHECKS = [
  { name: 'Web SPA Root', path: '/', expectStatus: 200, expectJson: false },
  { name: 'Liveness Probe', path: '/api/v1/health/live', expectStatus: 200, expectJson: true, validate: (j) => j?.data?.status === 'ALIVE' },
  { name: 'Readiness Probe', path: '/api/v1/health/ready', expectStatus: 200, expectJson: true, validate: (j) => ['READY', 'DEGRADED'].includes(j?.data?.status) },
  { name: 'Build Metadata Probe', path: '/api/v1/health/build', expectStatus: 200, expectJson: true, validate: (j) => Boolean(j?.data?.buildVersion) && j?.data?.liveBrokerExecutionLocked === true },
  { name: 'Legacy Health Endpoint', path: '/api/v1/health', expectStatus: 200, expectJson: true, validate: (j) => j?.data?.status === 'HEALTHY' },
  { name: 'Public Ops Status', path: '/api/v1/ops/status', expectStatus: 200, expectJson: true, validate: (j) => Boolean(j?.data?.overallStatus) },
  { name: 'Market-Data Provenance (Simulated Labeled)', path: '/api/v1/markets/provenance/inst-nasdaq-msft', expectStatus: 200, expectJson: true, validate: (j) => j?.data?.dataStatus === 'SIMULATED_RESEARCH' && j?.data?.isLiveAuthorized === false },
  { name: 'Provider Adapters Registry', path: '/api/v1/markets/providers/adapters', expectStatus: 200, expectJson: true, validate: (j) => Array.isArray(j?.data?.adapters) },
  { name: 'Company Intelligence Dossier', path: '/api/v1/research/company/inst-nasdaq-msft', expectStatus: 200, expectJson: true, validate: (j) => j?.data?.canonical?.mic === 'XNAS' },
  { name: 'Digital Twin Presets', path: '/api/v1/portfolios/digital-twin/presets', expectStatus: 200, expectJson: true, validate: (j) => Array.isArray(j?.data?.presets) && j.data.presets.length >= 6 },
  { name: 'Commercial Plan Catalog (Billing Disabled)', path: '/api/v1/commercial/plans', expectStatus: 200, expectJson: true, validate: (j) => Array.isArray(j?.data?.plans) && j?.data?.billingActive === false },
  { name: 'RBAC Fail-Closed Gate (Unauthenticated Admin Route -> 401)', path: '/api/v1/ops/deployment-profile', expectStatus: 401, expectJson: true },
];

const FORBIDDEN_PATTERNS = [/AIza[0-9A-Za-z_-]{20,}/, /postgres:\/\/[^"'\s]+@/, /sk-[0-9A-Za-z]{20,}/, /BEGIN PRIVATE KEY/];

async function main() {
  let passed = 0;
  let failed = 0;

  for (const check of CHECKS) {
    const url = `${baseUrl}${check.path}`;
    const started = Date.now();
    try {
      const res = await fetch(url);
      const text = await res.text();
      const latencyMs = Date.now() - started;

      if (res.status !== check.expectStatus) {
        console.error(`[FAIL] ${check.name} (${url}) -> HTTP ${res.status}, expected ${check.expectStatus} (${latencyMs}ms)`);
        failed++;
        continue;
      }

      if (check.path === '/api/v1/health/live') {
        const nosniff = res.headers.get('x-content-type-options');
        if (nosniff !== 'nosniff') {
          console.error(`[FAIL] ${check.name} missing x-content-type-options: nosniff header`);
          failed++;
          continue;
        }
      }

      for (const pat of FORBIDDEN_PATTERNS) {
        if (pat.test(text)) {
          console.error(`[FAIL] ${check.name} leaked sensitive pattern ${pat}`);
          failed++;
          process.exit(1);
        }
      }

      if (check.expectJson) {
        const json = JSON.parse(text);
        if (check.validate && !check.validate(json)) {
          console.error(`[FAIL] ${check.name} payload validation failed`);
          failed++;
          continue;
        }
      }

      console.log(`[PASS] ${check.name} (${res.status}, ${latencyMs}ms)`);
      passed++;
    } catch (err) {
      console.error(`[FAIL] ${check.name} error: ${err instanceof Error ? err.message : String(err)}`);
      failed++;
    }
  }

  console.log(`\nSmoke summary: ${passed}/${CHECKS.length} passed, ${failed} failed.`);
  process.exit(failed > 0 ? 1 : 0);
}

main();
