# Security Summary

During Milestone 12 hardening of **PROJECT TITAN**, we audited the dependency tree, authentication and multi-tenant authorization paths, input/output handling, database isolation, and AI domain boundaries:

- **Fixed high-severity transitive transport advisory:** Upgraded the nested `@grpc/grpc-js` dependency from `1.9.16` to `1.14.7` via a package override so Firebase client and server libraries run on a patched transport stack with zero high-severity advisories.
- **Documented dev-tooling-only moderate advisory transparently:** `drizzle-kit` still pulls an older nested `esbuild` (`0.18.20`) used only for offline schema CLI commands; runtime server code and production frontend bundles do not execute it.
- **Hardened account registration and portfolio ownership:** Added least-privilege self-registration (`POST /api/v1/auth/register`) that strictly assigns the `VIEWER` role regardless of request payload, and enforced explicit owner-or-admin checks on portfolio creation, inspection, and updates (`POST /api/v1/portfolios`, `PATCH /api/v1/portfolios/:id`, `GET /api/v1/portfolios?portfolioId=...`).
- **Confirmed attack-surface and AI isolation defenses:** Verified parameterized database queries across SQLite and Cloud SQL PostgreSQL, strict cross-origin request blocking, outbound URL host filtering against internal metadata/loopback addresses, safe document path confinement, immediate token revocation on sign-out, zero unsafe raw HTML rendering in client code, and unconditional blocking of AI provenance headers on Risk Guardian and order execution routes.

## PoC Verification

Each security control was validated directly against the Express API router (`tests/milestone12Security.test.ts`), the live Cloud SQL PostgreSQL instance (`tests/cloudsqlIntegration.test.ts`), and the installed dependency tree:

1. **Privilege Escalation Prevention:** Sending `role: "ADMIN"` to `POST /api/v1/auth/register` created a `VIEWER` account (`201`), and subsequent calls by that user to `PUT /api/v1/risk/rules`, `POST /api/v1/risk/kill-switch`, and `POST /api/v1/quant/models/qm-1/promote` all returned `403 FORBIDDEN_ROLE`.
2. **Cross-Tenant Ownership Isolation:** A second registered user attempting to read or patch the first user's private portfolio received `403 FORBIDDEN_OWNERSHIP`, and non-admin attempts to modify `port-global-core` were rejected identically. Under Cloud SQL PostgreSQL, non-owner role `SQL_USER` remained confined by Row-Level Security (`portfolios_tenant_isolation`) and blocked from schema DDL.
3. **Token Replay & Cross-Origin Protection:** Replaying a bearer token immediately after `POST /api/v1/auth/logout` returned `401 UNAUTHORIZED`. Sending an untrusted `Origin: https://evil-attacker.example` header on state-changing or authenticated requests returned `403 CORS_ORIGIN_BLOCKED`.
4. **AI Domain Separation:** Passing `X-Titan-Agent-Id: agent-10` alongside a valid `ADMIN` token to `PUT /api/v1/risk/rules` returned `403 AI_AGENT_FORBIDDEN_DOMAIN`.
5. **Injection, Path Traversal & Outbound URL Filtering:** Parameterized search resisted SQL injection payloads without altering the 24-instrument table; outbound URL validation blocked `169.254.169.254`, `127.0.0.1`, `[::1]`, and `metadata.google.internal`; upload validation blocked `../../etc/passwd` and null-byte filenames; and a recursive scan of `src/` confirmed zero raw HTML injection sinks.
