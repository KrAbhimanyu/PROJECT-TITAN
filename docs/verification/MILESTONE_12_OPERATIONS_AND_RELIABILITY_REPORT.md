# PROJECT TITAN — Milestone 12 Performance, Load & Chaos Reliability Report

**Date (UTC):** 2026-12-05  
**Test Suite:** `tests/milestone12E2eAndReliability.test.ts`, `tests/productionOps.test.ts`, `tests/cloudsqlIntegration.test.ts`

---

## 1. Controlled Load & Performance Benchmark (Real Measured Numbers)

Workload: 120 concurrent HTTP requests (10 waves × 12 parallel clients) across `/api/v1/health`, `/api/v1/markets/overview`, `/api/v1/instruments`, `/api/v1/instruments/inst-nasdaq-msft`, `/api/v1/portfolios`, and `/api/v1/risk/status`, plus 10 timed pooled queries against the live managed Cloud SQL PostgreSQL 18.6 instance (`ai-studio-e58d3ff9`, `asia-southeast1`).

### Root-Cause Bottleneck Identified & Fixed During Phase 7
Initial load testing revealed `/api/v1/markets/overview` recomputed technical indicators across all 24 instruments (24 × 60 OHLCV bars) synchronously on every incoming request. Adding a 15-second TTL in-memory memoization cache on the pure read-only `/markets/overview` payload reduced median latency by **64%** and increased throughput by **2.5×**.

| Metric | Before Optimization (Solo Run) | After Optimization (Solo Run) | Under 15-Worker Full Test Contention |
| --- | --- | --- | --- |
| **HTTP Requests Executed** | 120 (0 errors) | 120 (0 errors) | 120 (0 errors) |
| **API p50 Latency** | 684.97 ms | **245.44 ms** | 466.05 ms |
| **API p95 Latency** | 717.09 ms | **487.47 ms** | 1176.38 ms |
| **API p99 Latency** | 719.13 ms | **489.83 ms** | 1179.63 ms |
| **Sustained Throughput** | 17.6 req/s | **44.6 req/s** | 22.2 req/s |
| **Cloud SQL `pg.Pool` p50 Latency** | 4.35 ms | **4.54 ms** | 4.16 ms |
| **Cloud SQL `pg.Pool` p95 Latency** | 75.41 ms | **77.77 ms** | 85.79 ms |
| **Process RSS Memory** | 222.5 MB | **223.1 MB** | 222.6 MB |
| **V8 Heap Used** | 95.5 MB | **81.4 MB** | 91.5 MB |
| **User CPU Time (120 reqs)** | 6,820.0 ms | **2,800.0 ms** | 4,150.0 ms |

### Market Data Quality Audit Throughput
- Executed 100 full 180-bar OHLCV quality audits (`auditMarketDataQuality` checking freshness, duplicates, gaps, structural anomalies, and price spikes) in `< 100 ms` total (`> 1,000 instrument-audits/sec`).

---

## 2. Chaos, Failure & Recovery Matrix

| Failure Scenario | Expected Safe Behaviour | Verified Behaviour | Status |
| --- | --- | --- | --- |
| **Cloud SQL Primary Outage (READ)** | Degrade transparently to SQLite WAL read path with `failoverTriggered: true` | Returned `source: 'SQLITE_FAILOVER_READ'` cleanly | `VERIFIED` |
| **Cloud SQL Primary Outage (WRITE)** | Fail closed to prevent split-brain financial ledger divergence | Threw `DB_FAILOVER_WRITE_BLOCKED` deterministically | `VERIFIED` |
| **Redis Unconfigured / Outage** | Rate limiting continues safely via local sliding-window limiter without crashing | Enforces HTTP `429 RATE_LIMITED` locally; multi-node distributed Redis remains external infrastructure | `PARTIALLY_VERIFIED` |
| **Market Data Provider Timeout** | Timeout promptly and degrade explicitly to `SIMULATED_RESEARCH` (never fabricate live ticks) | Timed out at 30 ms -> returned `DISCONNECTED_FALLBACK_RESEARCH` & `dataMode: 'SIMULATED_RESEARCH'` | `VERIFIED` |
| **AI Model Provider Outage** | Fail closed with HTTP `503 AI_PROVIDER_ERROR` — never synthesize fake consensus | Verified `503 AI_PROVIDER_ERROR` when `GEMINI_API_KEY` absent | `VERIFIED` |
| **WebSocket Stream Disconnect** | Exponential backoff (`100ms -> 200ms -> 400ms`) then `CIRCUIT_OPEN` after max retries | Exact backoff sequence and circuit-open transition verified | `VERIFIED` |
| **Failed DB Transaction Rollback** | Atomic rollback preserving exact portfolio cash balance (SQLite & Cloud SQL PostgreSQL) | Cash balance unchanged to 4 decimal places after mid-transaction failure | `VERIFIED` |
| **Concurrent Financial Debits (Cloud SQL)** | `SELECT ... FOR UPDATE` row locking prevents lost updates under 5 parallel debits | Exact expected balance (`10,000 - 5 × 500 = 7,500`) preserved | `VERIFIED` |
| **Backup, Checksum & App Restart Recovery** | SHA-256 verified SQLite snapshot passes `PRAGMA integrity_check = ok`; persisted rows survive close/reopen | Verified across temp DB reopen, SQLite backup copy, and Cloud SQL JSON snapshot restore | `VERIFIED` |
