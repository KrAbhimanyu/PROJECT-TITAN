# PROJECT TITAN — Milestone 12 Phase 1 Baseline Audit Report

**Audit Timestamp (UTC):** 2026-12-05T22:20:00Z  
**Status:** Captured **prior** to any Milestone 12 file modifications.

---

## 1. Repository & Toolchain Inspection
- **Git Status / Branch / Remote:** Workspace `/app/applet` is not initialized as a git repository (`fatal: not a git repository`), and no GitHub remote or `gh` CLI is configured.
- **Installed Runtime Tools:** Node `v22.23.5`, `bun v1.4.5`, `vitest v5.1.2`, `tsc v7.0.2`, `vite v8.3.0`.
- **Missing External Build Toolchains:** `java`, `javac`, `gradle`, `adb`, `emulator`, and `gh` are not present in this Linux container.

## 2. Database & Migration Baseline
- **SQLite WAL (`data/titan.db` + `data/titan.db-wal`, ~1.7 MB):** Operational with migrations `001_initial_schema` and `002_hardening_and_audit_immutability` applied; 24 multi-asset instruments across 7 classes and 9 exchanges; immutable `audit_logs` triggers active.
- **Managed Cloud SQL PostgreSQL (`ai-studio-e58d3ff9`, `asia-southeast1`):** Live PostgreSQL `18.6` instance with 33/33 tables matching SQLite via Drizzle ORM (`src/db/schema.ts`), separate `SQL_USER` and `SQL_ADMIN_USER` roles, non-owner Row-Level Security (`portfolios_tenant_isolation`), and `trg_audit_logs_immutable`.

## 3. Baseline Test, Lint & Build Results (Pre-Milestone 12 Changes)
- **Vitest (`npm test`):** 11 test files, **94/94 tests passing**, 0 failures.
- **TypeScript (`npm run lint` / `tsc --noEmit`):** 0 errors.
- **Production Build (`npm run build` / `vite build`):** Succeeded; `ZERO_SERVER_SECRETS_IN_DIST` verified.
- **Live Server (`http://localhost:3000`):** Healthy (`GET /api/v1/health` returns `HEALTHY`, `cloudSqlConfigured: true`, `instrumentsLoaded: 24`).

## 4. Baseline Dependency Audit (`bun audit`) — Outstanding Security Advisories
`bun audit` reported **3 vulnerabilities (1 High, 1 Moderate, 1 Low)**:
1. **HIGH — `@grpc/grpc-js@1.9.16`** (`GHSA-m9gg-hp2v-232j`, affects `<1.13.6`): `getAuthContext` certificate authorization bypass in certain gRPC server configurations.
   - *Introducing path:* `firebase@^13.4.0` -> `@firebase/firestore-compat` -> `@firebase/firestore` (pins `"@grpc/grpc-js": "~1.9.0"`).
   - *Parallel installation:* `firebase-admin` -> `@google-cloud/firestore` -> `google-gax` already resolves `@grpc/grpc-js@1.14.7` (patched).
2. **LOW — `@grpc/grpc-js@1.9.16`** (`GHSA-f596-whhp-79r4`, affects `<1.13.6`): Server error message disclosure in status messages. Same root cause as above.
3. **MODERATE — `esbuild@0.18.20`** (`GHSA-67mh-4wv8-2f99`, affects `<=0.24.2`): Dev server CORS request issue inside nested transitive `drizzle-kit > esbuild@0.18.20` (CLI-only build tool; root `esbuild` is `0.25.12` and Vite uses `0.28.2`).

## 5. Baseline Gaps Targeted in Milestone 12
1. **Security Remediation (Phase 2):** Override transitive `@grpc/grpc-js` to `>=1.14.7` (and inspect `drizzle-kit` nested `esbuild`), verify Firebase Auth compatibility, add least-privilege non-admin user registration (`VIEWER`) to prove RBAC admin isolation, and execute comprehensive attack-surface tests (SSRF, SQLi, XSS, CSRF/CORS, path traversal, token replay, rate limiting, secret-leak & log-hygiene checks).
2. **Android Verification (Phase 3):** Independently audit all Android Gradle, Kotlin, Compose, Room migration, Keystore, Retrofit, offline cache, and CI workflow files; honestly document missing JDK 17 / Android SDK / GitHub Actions runner blocker.
3. **Independent Financial Reference Suite (Phase 4):** Expand authoritative benchmark verification across all 7 asset classes (adding cross-rates, commodity unit/contract specs, put-call parity exact mathematical identity, portfolio overlap, invalid/missing input fail-closed checks — never silently returning zero).
4. **Full 20-Agent Evaluation Framework (Phase 5):** Build an automated 20-agent scorecard testing every single agent (agents 01–20) on schema, tool permissions, provenance, timestamps, error/timeout/cost/audit controls, plus multi-agent adversarial scenarios (bull/bear conflict, stale data, missing fundamentals, false news, document injection, hallucinated numbers, provider outage).
5. **Expanded E2E, Load, Stress & Chaos Testing (Phases 6 & 7):** Add non-breaking `POST /api/v1/auth/register`, watchlists, and portfolio creation/update endpoints; execute duplicate, concurrent, outage, latency/p95, memory/CPU, failover, and restart tests.
6. **Jurisdiction Compliance Matrix & Release Readiness Report (Phases 8 & 9):** Author India/US/global compliance readiness matrix and update `MASTER_FEATURE_REGISTRY.md` with exact Milestone 12 status taxonomy.
