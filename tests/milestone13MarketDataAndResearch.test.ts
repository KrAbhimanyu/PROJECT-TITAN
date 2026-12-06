import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { getDb } from '../src/server/db/database.ts';
import { createApiV1Router } from '../src/server/routes/apiV1.ts';
import {
  createDefaultProviderRegistry,
  NormalizedProviderError,
  ProviderAdapterRegistry,
  type MarketDataProviderAdapter,
} from '../src/server/providers/providerAdapterFramework.ts';
import {
  assertCriticalDataQualityForAction,
  auditMarketDataQuality,
} from '../src/server/services/dataQualityEngine.ts';
import { SPECIALIST_AGENTS } from '../src/server/services/aiBrain.ts';
import type { OhlcvBar } from '../src/shared/types.ts';

describe('Milestone 13 — Market-Data Provider Adapters, Data Quality & Institutional Research Intelligence', () => {
  let db: Database.Database;
  let app: express.Express;

  beforeAll(() => {
    db = getDb(':memory:');
    app = express();
    app.use(express.json());
    app.use('/api/v1', createApiV1Router(db));
  });

  afterAll(() => {
    db.close();
  });

  it('enforces provider adapter entitlement, license fail-closed guards, rate limits, and retry/backoff recovery', async () => {
    const registry = createDefaultProviderRegistry(db);

    // 1. Reference adapter returns provenance envelope
    const quoteEnv = await registry.executeWithGuard('titan-reference-sim-v1', {}, (a) => a.getQuote('inst-nasdaq-msft'));
    expect(quoteEnv.classification).toBe('SIMULATED_RESEARCH');
    expect(quoteEnv.data?.symbol).toBe('MSFT');

    // 2. Requesting LIVE entitlement on simulated adapter fails with ENTITLEMENT_DENIED
    await expect(
      registry.executeWithGuard('titan-reference-sim-v1', { requireLiveEntitlement: true }, (a) =>
        a.getQuote('inst-nasdaq-msft')
      )
    ).rejects.toMatchObject({ code: 'ENTITLEMENT_DENIED' });

    // 3. Unconfigured commercial vendor fails closed with UNCONFIGURED_REQUIRES_LICENSE
    await expect(
      registry.executeWithGuard('nse-bse-official-vendor', {}, (a) => a.getQuote('inst-nse-reliance'))
    ).rejects.toMatchObject({ code: 'UNCONFIGURED_REQUIRES_LICENSE' });

    // 4. Custom flaky adapter verifies retry + exponential backoff and per-provider rate limiting
    let calls = 0;
    const flakyAdapter: MarketDataProviderAdapter = {
      config: {
        providerId: 'test-flaky-adapter',
        providerName: 'Test Flaky Provider',
        regions: ['US'],
        exchanges: ['NASDAQ'],
        classification: 'DELAYED',
        licensedForLive: false,
        rateLimitPerMinute: 2,
        timeoutMs: 200,
        maxRetries: 2,
        baseBackoffMs: 5,
        costPerRequestUsd: 0.001,
        capabilities: {
          instrumentSearch: false,
          instrumentMetadata: false,
          historicalOhlcv: false,
          quotes: true,
          fundamentals: false,
          corporateActions: false,
          exchangeStatus: false,
          marketCalendar: false,
          newsMacro: false,
          optionsData: false,
        },
      },
      isConfigured: () => true,
      searchInstruments: async () => [],
      getInstrumentMetadata: async () => null,
      getHistoricalOhlcv: async () => [],
      getQuote: async () => {
        calls++;
        if (calls === 1) {
          throw new NormalizedProviderError('test-flaky-adapter', 'PROVIDER_UNAVAILABLE', 'Transient 503', true);
        }
        return {
          instrumentId: 'inst-nasdaq-msft',
          symbol: 'MSFT',
          lastPrice: 410,
          prevClose: 408,
          currency: 'USD',
          asOfUtc: new Date().toISOString(),
          classification: 'DELAYED',
        };
      },
      getFundamentals: async () => null,
      getCorporateActions: async () => [],
      getExchangeStatus: async () => ({
        exchangeCode: 'NASDAQ',
        mic: 'XNAS',
        timezone: 'America/New_York',
        sessionLocal: '09:30–16:00',
        status: 'OPEN',
        classification: 'DELAYED',
      }),
      getMarketCalendar: async () => ({ exchangeCode: 'NASDAQ', holidays: [], timezone: 'America/New_York' }),
      getNewsAndMacro: async () => [],
      getOptionsSnapshot: async () => ({ instrumentId: 'x', available: false, classification: 'UNAVAILABLE', reason: 'N/A' }),
    };

    const customReg = new ProviderAdapterRegistry();
    customReg.register(flakyAdapter);

    // First call succeeds after 1 retry
    const recovered = await customReg.executeWithGuard(
      'test-flaky-adapter',
      { sleepFn: async () => {} },
      (a) => a.getQuote('inst-nasdaq-msft')
    );
    expect(recovered.data?.lastPrice).toBe(410);
    // Second call succeeds
    await customReg.executeWithGuard('test-flaky-adapter', { sleepFn: async () => {} }, (a) => a.getQuote('inst-nasdaq-msft'));
    // Third call within same minute exceeds rateLimitPerMinute=2 -> RATE_LIMITED
    await expect(
      customReg.executeWithGuard('test-flaky-adapter', { sleepFn: async () => {} }, (a) => a.getQuote('inst-nasdaq-msft'))
    ).rejects.toMatchObject({ code: 'RATE_LIMITED' });

    const metrics = customReg.getAdapterMetrics()[0];
    expect(metrics.retriesTotal).toBe(1);
    expect(metrics.rateLimitedTotal).toBe(1);
    expect(metrics.estimatedCostUsd).toBeCloseTo(0.002, 5);
  });

  it('detects all critical market-data anomalies (stale, currency mismatch, out-of-order, negative price, timezone, source conflict) and blocks dependent actions', () => {
    const badBars: OhlcvBar[] = [
      { barDate: '2026-04-05', open: 100, high: 105, low: 98, close: 102, volume: 1000, availableAt: '2026-04-05T16:00:00Z', dataMode: 'SIMULATED_RESEARCH' },
      { barDate: '2026-04-03', open: -5, high: 105, low: 98, close: 103, volume: -10, availableAt: '2026-04-03T16:00:00Z', dataMode: 'SIMULATED_RESEARCH' },
      { barDate: '2026-04-03', open: 101, high: 104, low: 99, close: 104, volume: 500, availableAt: '2026-04-03T16:00:00Z', dataMode: 'SIMULATED_RESEARCH' },
    ];

    const report = auditMarketDataQuality({
      instrumentId: 'inst-test-bad',
      bars: badBars,
      asOfUtc: '2026-04-05 12:00:00', // missing UTC/offset -> TIMEZONE_ERROR
      maxStaleSeconds: 60,
      secondaryReferencePrice: 120, // >15% divergence -> SOURCE_CONFLICT
      expectedCurrency: 'INR',
      reportedCurrency: 'USD', // CURRENCY_MISMATCH
    });

    const types = report.issues.map((i) => i.issueType);
    expect(types).toContain('TIMEZONE_ERROR');
    expect(types).toContain('CURRENCY_MISMATCH');
    expect(types).toContain('NEGATIVE_OR_IMPOSSIBLE_PRICE');
    expect(types).toContain('OUT_OF_ORDER_EVENTS');
    expect(types).toContain('DUPLICATE_CANDLES');
    expect(types).toContain('SOURCE_CONFLICT');
    expect(report.healthy).toBe(false);
    expect(report.dependentActionsBlocked).toBe(true);

    const gate = assertCriticalDataQualityForAction(report);
    expect(gate.allowed).toBe(false);
    expect(gate.reason).toContain('CURRENCY_MISMATCH');
  });

  it('serves canonical MIC metadata, Company Intelligence Dossier without fabricated statements, Opportunity Radar, and versioned reports', async () => {
    // Canonical metadata check
    const canonRes = await request(app).get('/api/v1/instruments/inst-nse-reliance/canonical');
    expect(canonRes.status).toBe(200);
    expect(canonRes.body.data.mic).toBe('XNSE');
    expect(canonRes.body.data.dataSourceMapping.classification).toBe('SIMULATED_RESEARCH');

    // Global coverage matrix never claims LIVE without license
    const adaptersRes = await request(app).get('/api/v1/markets/providers/adapters');
    expect(adaptersRes.status).toBe(200);
    expect(
      adaptersRes.body.data.globalCoverageMatrix.every((m: any) => m.activeDataClassification !== 'LIVE')
    ).toBe(true);

    // Company Intelligence Dossier provenance & explicit UNAVAILABLE check
    const dossierRes = await request(app).get('/api/v1/research/company/inst-nasdaq-msft');
    expect(dossierRes.status).toBe(200);
    expect(dossierRes.body.data.canonical.mic).toBe('XNAS');
    expect(dossierRes.body.data.governanceAndOwnership.status).toBe('UNAVAILABLE');
    const allFigures = [
      ...dossierRes.body.data.financialMetrics.growthAndProfitability,
      ...dossierRes.body.data.financialMetrics.cashFlowQuality,
      ...dossierRes.body.data.financialMetrics.valuationMetrics,
    ];
    expect(allFigures.every((f: any) => ['REPORTED', 'ESTIMATED', 'DERIVED', 'UNAVAILABLE'].includes(f.figureType))).toBe(true);

    // Opportunity & Risk Radar classifications
    const radarRes = await request(app).get('/api/v1/research/radar');
    expect(radarRes.status).toBe(200);
    expect(radarRes.body.data.items.length).toBeGreaterThanOrEqual(20);
    const validLabels = ['BUY SETUP FOR RESEARCH', 'WATCH', 'WAIT', 'AVOID', 'INSUFFICIENT EVIDENCE'];
    expect(radarRes.body.data.items.every((i: any) => validLabels.includes(i.classification))).toBe(true);

    // Existing 20-agent registry preserved with zero duplicates
    expect(SPECIALIST_AGENTS.length).toBe(20);
    expect(new Set(SPECIALIST_AGENTS.map((a) => a.id)).size).toBe(20);

    // Save v1 and v2 versioned research reports, compare, and export Markdown
    const r1 = await request(app).post('/api/v1/research/reports').send({
      instrumentId: 'inst-nasdaq-msft',
      customThesisFocus: 'Cloud margin resilience',
    });
    expect(r1.status).toBe(201);
    expect(r1.body.data.version).toBe(1);

    const r2 = await request(app).post('/api/v1/research/reports').send({
      instrumentId: 'inst-nasdaq-msft',
      customThesisFocus: 'Capex cycle sensitivity',
    });
    expect(r2.status).toBe(201);
    expect(r2.body.data.version).toBe(2);

    const cmp = await request(app).get(
      `/api/v1/research/reports/compare?baseId=${r1.body.data.id}&compareId=${r2.body.data.id}`
    );
    expect(cmp.status).toBe(200);
    expect(cmp.body.data.baseReport.version).toBe(1);
    expect(cmp.body.data.compareReport.version).toBe(2);

    const md = await request(app).get(`/api/v1/research/reports/${r2.body.data.id}/export?format=markdown`);
    expect(md.status).toBe(200);
    expect(md.text).toContain('# MSFT Institutional Research Report v2');
    expect(md.text).toContain('SIMULATED RESEARCH');
  });
});
