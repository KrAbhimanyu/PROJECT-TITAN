# PROJECT TITAN — Security & ₹0 Cost Discipline Review (Milestone 16)

**Report Date (UTC):** 2026-12-06  
**Overall Section Status:** `VERIFIED` (Internal Security Hardening, Secret Scan, RBAC, Risk Guardian & ₹0 Spend Discipline) / `BLOCKED_EXTERNAL` (Independent 3rd-Party Penetration Test & Legal Counsel Sign-Off)

---

## 1. Security Control Verification Matrix

| Security Domain | Status | Milestone 16 Verification Evidence |
| --- | --- | --- |
| **No Server Secrets in Frontend Bundle (`dist/`)** | `VERIFIED` | `deploy/e2e-staging-validate.mjs` scanned all 3 compiled files in `dist/` (`index.html`, CSS, JS): **0** `GEMINI_API_KEY`, **0** `SQL_PASSWORD`/`SQL_ADMIN_PASSWORD`, **0** `TITAN_JWT_SECRET`, **0** `TITAN_ADMIN_PASSCODE`, **0** PEM private keys, **0** PostgreSQL URIs. Confirmed ONLY the public Firebase Web SDK client identifier (`firebase-applet-config.json`) is present as required for browser Google Sign-In. |
| **No Secrets Committed in GitHub Workflows or Android Source** | `VERIFIED` | Audited `.github/workflows/ci-cd-pipeline.yml`, `.github/workflows/android-ci.yml`, `android/app/build.gradle.kts`, and `deploy/`. Zero hardcoded keys, tokens, or signing keystores. |
| **CI/CD Supply-Chain Hardening** | `VERIFIED` | All GitHub Actions pinned to immutable 40-char commit SHAs; least-privilege `permissions: contents: read` (OIDC `id-token: write` scoped to deploy jobs only); pull-request deploy guard prevents untrusted PRs from reaching staging/production. |
| **Android Network & Storage Hardening** | `VERIFIED` | Created `android/app/src/main/res/xml/network_security_config.xml` (`cleartextTrafficPermitted="false"`), wired into `AndroidManifest.xml`, preserved Android Keystore `EncryptedSharedPreferences` and secret-gated release signing. |
| **RBAC & Authentication Fail-Closed Boundaries** | `VERIFIED` | Verified HTTP `401` on unauthenticated `/api/v1/admin/security/assessment/preflight`, `/api/v1/ops/deployment-profile`, and `/api/v1/account/profile`, plus `tests/milestone12Security.test.ts` and `tests/securityAndRecovery.test.ts`. |
| **Independent Risk Guardian & AI Isolation** | `VERIFIED` | Verified HTTP `403` when `x-titan-actor-type: AI_AGENT` attempts to access protected administrative/risk routes; `liveBrokerExecutionLocked: true`; SHA-256 exact-order approval and single-use CAS execution verified in `tests/riskAdversarial.test.ts`. |
| **Database Isolation & Audit Immutability** | `VERIFIED` | Verified `portfolios_tenant_isolation` native PostgreSQL RLS policy and `trg_audit_logs_immutable` blocking both `UPDATE` and `DELETE` on live Cloud SQL and isolated restored PostgreSQL (`deploy/cloudsql-recovery-drill.mjs`). |
| **Dependency Vulnerability Audit (`bun audit`)** | `VERIFIED` (0 High/Critical) | `bun audit v1.4.5` reported **0 Critical, 0 High, 1 Moderate** dev-only transitive advisory (`GHSA-67mh-4wv8-2f99` via `drizzle-kit > esbuild@0.18.20` — development server only; zero production runtime exposure). |
| **HTTP Security Headers** | `VERIFIED` | Verified `x-content-type-options: nosniff` and `referrer-policy` live on `/api/v1/health/live`. |
| **Independent External Penetration Test** | `BLOCKED_EXTERNAL` | Requires external staging URL + accredited third-party security assessor engagement (zero false certification claimed). |
| **Real-Money Trading & Payment Billing Locks** | `VERIFIED` | `/api/v1/compliance/legal-matrix` confirms `realMoneyBrokerExecutionDisabled: true` and `paymentCollectionDisabled: true`; `/api/v1/commercial/plans` confirms `billingActive: false`. |

---

## 2. ₹0 Cost Discipline & Spend Ledger (Milestone 16)

| Resource / Action | Cost Incurred (Milestone 16) | Guardrail / Status |
| --- | --- | --- |
| Local Verification, Vitest (`143` tests), TypeScript Lint, Vite Build, SQLite DR Drill | `₹0` (`$0.00`) | Executed inside existing sandbox |
| Live Managed Cloud SQL Read-Only Snapshot & Isolated Local PostgreSQL (`PGlite`) Recovery Drill | `₹0` (`$0.00`) | Read-only queries against existing Developer-edition dev instance; zero clones or extra storage created |
| Cloud Run Staging Deployment | `₹0` (`$0.00`) | Not deployed from sandbox; manifest enforces `--min-instances 0 --max-instances 5 --cpu 1 --memory 1Gi` for minimal future staging cost |
| Commercial Market-Data Vendors | `₹0` (`$0.00`) | All providers remain fail-closed (`HTTP 412 — PROVIDER_NOT_AUTHORIZED`); `SIMULATED_RESEARCH` provenance explicitly labeled |
| Managed Cloud SQL PITR Clone (`gcloud sql instances clone`) | `₹0` (`$0.00`) | Explicitly deferred until user approves staging PITR + temporary clone billing |
| Payment Processing / Live Broker Execution | `₹0` (`$0.00`) | Hard-disabled (`paymentCollectionDisabled: true`, `liveBrokerExecutionLocked: true`) |
| **Total New External Spend Incurred** | **`₹0` (`$0.00`)** | **Zero unauthorized spending confirmed** |

---

## 3. Approval-Required Future Cost Items (Before External Beta / Production)

1. **Staging Cloud SQL PITR & Automated Backups:** Enabling `archive_mode=on` / PITR and running a temporary clone drill incurs modest GCP Cloud SQL storage + short-lived clone compute cost (delete clone immediately after verification).
2. **Staging Cloud Run (`project-titan-staging`):** Scales to zero (`--min-instances 0`) when idle; free-tier requests/vCPU cover light internal testing.
3. **Licensed Market-Data Feeds:** Required before switching any instrument from `SIMULATED_RESEARCH` to live exchange data.
4. **Independent Third-Party Security Assessment & Legal Counsel Review:** Required before inviting external public users or activating paid tiers.
