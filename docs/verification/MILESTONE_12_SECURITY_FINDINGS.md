# PROJECT TITAN — Milestone 12 Security Findings & Remediation Report

**Audit Date:** 2026-12-05  
**Scope:** Transitive dependencies, authentication & authorization boundaries, multi-tenant ownership isolation, SSRF/SQLi/XSS/CSRF/CORS/path traversal attack surfaces, token lifecycle, AI agent isolation, and secret hygiene.

---

## 1. Dependency Advisory Audit & Remediation

### Resolved During Milestone 12
| Package | Prior Version | Remediated Version | Severity | Advisory | Resolution |
| --- | --- | --- | --- | --- | --- |
| `@grpc/grpc-js` | `1.9.16` (transitive via `firebase` > `@firebase/firestore-compat`) | `1.14.7` | **High** + Low | `GHSA-m9gg-hp2v-232j` (memory allocation DoS `<1.13.6`), `GHSA-f596-whhp-79r4` | Added `"overrides": { "@grpc/grpc-js": "^1.14.7" }` in `package.json`, reinstalled lockfile, verified `node_modules/@grpc/grpc-js/package.json` resolves to `1.14.7` and Firebase client/admin compatibility passes automated tests. |

### Open Dev-Tooling-Only Advisory (Explicitly Documented, Not Suppressed)
| Package | Version | Severity | Advisory | Production Impact & Risk Acceptance |
| --- | --- | --- | --- | --- |
| `drizzle-kit > @esbuild-kit/esm-loader > @esbuild-kit/core-utils > esbuild` | `0.18.20` | **Moderate** | `GHSA-67mh-4wv8-2f99` (esbuild dev server cross-origin request leak) | **Not reachable in production runtime.** `drizzle-kit` is an offline schema-push CLI tool only; runtime server and Vite frontend bundle use root `esbuild@0.25.12` / Vite's `esbuild@0.28.2`, and `esbuild serve` is never invoked. Tracked for upstream `drizzle-kit` upgrade when Drizzle removes legacy `@esbuild-kit` transitive dependency. |

---

## 2. Authentication, RBAC & Multi-Tenant Ownership Hardening

| Control | Implementation & Verification | Status |
| --- | --- | --- |
| **Least-Privilege Self-Registration (`POST /api/v1/auth/register`)** | Strictly assigns `VIEWER` role server-side and ignores any client-supplied `role` field (`role: "ADMIN"` stripped). Enforces unique email (`409 EMAIL_ALREADY_REGISTERED`), scrypt salted hashing, and audit logging. | `VERIFIED` (`tests/milestone12Security.test.ts`) |
| **Admin Route Isolation** | Ordinary `VIEWER` accounts receive `403 FORBIDDEN_ROLE` on `PUT /api/v1/risk/rules`, `POST /api/v1/risk/kill-switch`, and `POST /api/v1/quant/models/:id/promote`. | `VERIFIED` (`tests/milestone12Security.test.ts`) |
| **Cross-Tenant Portfolio Ownership (`GET/POST/PATCH /api/v1/portfolios`)** | Authenticated users can create and update their own portfolios; reading or mutating another user's portfolio or `port-global-core` as a non-owner returns `403 FORBIDDEN_OWNERSHIP`. Cloud SQL PostgreSQL additionally enforces native Row-Level Security (`portfolios_tenant_isolation`) under non-owner `SQL_USER`. | `VERIFIED` (`tests/milestone12Security.test.ts`, `tests/cloudsqlIntegration.test.ts`) |
| **Session Revocation & Replay Defense** | `POST /api/v1/auth/logout` marks the SHA-256 token hash revoked in `sessions`; replaying the revoked bearer token immediately fails with `401 UNAUTHORIZED`. | `VERIFIED` (`tests/milestone12Security.test.ts`) |
| **Firebase Google Sign-In Compatibility** | Verified `src/lib/firebase.ts` and `src/lib/firebase-admin.ts` fail closed (`null`) on malformed/forged JWTs while preserving Google Sign-In verification compatibility after `@grpc/grpc-js` upgrade. | `VERIFIED` (`tests/milestone12Security.test.ts`) |

---

## 3. Attack-Surface Regression Summary

| Attack Vector | Defense Mechanism | Automated Verification |
| --- | --- | --- |
| **SSRF** | `validateExternalUrl` rejects `169.254.169.254`, `127.0.0.1`, `[::1]`, RFC1918 ranges, `.local`/`.internal`, `metadata.google.internal`, `file:`, and `javascript:`. | `VERIFIED` |
| **SQL Injection** | 100% parameterized prepared statements in SQLite (`better-sqlite3`), Drizzle ORM, and `pg` parameterized queries (`$1..$N`). Verified with `' OR '1'='1; DROP TABLE instruments;--`. | `VERIFIED` |
| **XSS / Raw HTML Injection** | React escaping throughout UI; automated recursive source scan confirms zero occurrences of `dangerouslySetInnerHTML`, `.innerHTML =`, `eval(`, or `new Function(` across `src/`. | `VERIFIED` |
| **CSRF / Cross-Origin Abuse** | `strictCorsMiddleware` rejects untrusted `Origin` headers on state-changing requests and authenticated GET requests with `403 CORS_ORIGIN_BLOCKED` and never emits wildcard `*`. | `VERIFIED` |
| **Path Traversal & Open Redirect** | `validateUploadedDocument` blocks `..`, path separators, null bytes, unsupported MIME types, and files > 5 MB. `validateSafeRedirect` permits only single-leading-slash relative paths. | `VERIFIED` |
| **AI Agent Privilege Escalation** | `blockAiActorOnProtectedDomain` unconditionally rejects AI provenance headers (`X-Titan-Agent-Id`, `X-Ai-Agent`, `X-Titan-Actor-Type: AI*`) with `403 AI_AGENT_FORBIDDEN_DOMAIN` on `/risk/*` and `/orders/*`, even when paired with valid `ADMIN` credentials. | `VERIFIED` |
| **Rate Limiting & Abuse Control** | Sliding-window rate limiter enforces `429 RATE_LIMITED`; 24-hour AI spend guard enforces `429 AI_COST_BUDGET_EXCEEDED`. | `VERIFIED` |
| **Secret & Client Bundle Hygiene** | Verified zero server secrets (`GEMINI_API_KEY`, `SQL_PASSWORD`, `SQL_ADMIN_PASSWORD`) leak into compiled `dist/` frontend assets or HTTP error responses. | `VERIFIED` |
