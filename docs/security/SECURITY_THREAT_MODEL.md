# PROJECT TITAN — Security Threat Model

## 1. Trust Boundaries
1. **Browser / Android Client <-> Express API (`/api/v1/*`):** All inputs treated as untrusted, validated strictly with Zod schemas, rate-limited per IP, and authenticated via server-verified `Authorization: Bearer` tokens held in client memory (never stored in `localStorage`).
2. **External Content / News / Filings <-> TITAN AI Brain:** All external news, web grounding snippets, uploaded notes, and user text are encapsulated inside strict untrusted-data delimiters and scanned for prompt-injection patterns before entering Gemini prompts. External text is never executed as instructions or tool commands.
3. **TITAN AI Brain <-> Risk Guardian & Execution:** Hard architectural isolation. AI services have read-only access to market/portfolio context and write access solely to `agent_runs` and `knowledge_graph_*`. They have zero code path to modify `risk_rules` or submit orders.
4. **Server <-> Relational SQLite/PostgreSQL Database:** 100% parameterized prepared statements (`better-sqlite3`), preventing SQL injection.

## 2. Mitigated Threat Matrix
| Threat | Mitigation Implemented |
| --- | --- |
| API key / secret leakage | `GEMINI_API_KEY` and provider keys remain exclusively in server `process.env`; never sent to client bundles or UI inputs. |
| Prompt injection overriding risk controls | Prompt sanitization + delimiter isolation + deterministic Risk Guardian veto completely outside LLM loop. |
| Parameter tampering between approval & execution | Cryptographic SHA-256 digest of exact order fields (`instrumentId, side, qty, type, limitPrice, currency`) verified immediately before execution. |
| Duplicate order replay / race conditions | Mandatory `idempotencyKey` uniqueness constraint enforced at database and service layers. |
| Unauthorized privilege escalation | Scrypt password hashing with per-user salts, timing-safe comparison, RBAC (`ADMIN`, `ANALYST`, `VIEWER`), session revocation. |
| XSS / unsafe rendering | React safe text bindings throughout; zero `dangerouslySetInnerHTML`, zero raw HTML injection, strict URL scheme validation (`http:`/`https:` only) on grounding links. |
