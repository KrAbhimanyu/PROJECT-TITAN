import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { NextFunction, Request, Response } from 'express';
import type { UserRole } from '../../shared/types.ts';
import { verifyFirebaseIdToken } from '../../lib/firebase-admin.ts';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
}

export interface AuthenticatedRequest extends Request {
  requestId: string;
  authUser: AuthUser | null;
}

const SESSION_TTL_HOURS = 12;

export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const effectiveSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, effectiveSalt, 64).toString('hex');
  return { hash: derived, salt: effectiveSalt };
}

export function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  const { hash } = hashPassword(password, salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function writeAuditLog(
  db: Database.Database,
  params: {
    eventType: string;
    actorId: string;
    actorRole: string;
    entityType: string;
    entityId: string;
    payload: Record<string, unknown>;
    requestId: string;
  }
): void {
  db.prepare(`
    INSERT INTO audit_logs (id, event_type, actor_id, actor_role, entity_type, entity_id, payload_json, request_id, created_at_utc)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    params.eventType,
    params.actorId,
    params.actorRole,
    params.entityType,
    params.entityId,
    JSON.stringify(params.payload),
    params.requestId,
    new Date().toISOString()
  );
}

export function hasAdminUser(db: Database.Database): boolean {
  const row = db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'ADMIN'").get() as { c: number };
  return row.c > 0;
}

export function bootstrapAdminUser(
  db: Database.Database,
  params: { email: string; displayName: string; password: string; requestId: string }
): { user: AuthUser; token: string } {
  if (process.env.TITAN_ADMIN_PASSCODE && process.env.TITAN_ADMIN_PASSCODE.trim().length > 0) {
    throw new Error('Admin passcode is managed via server environment secret TITAN_ADMIN_PASSCODE.');
  }
  if (hasAdminUser(db)) {
    throw new Error('Admin workspace has already been claimed.');
  }
  if (params.password.length < 8) {
    throw new Error('Admin password must be at least 8 characters.');
  }

  const userId = crypto.randomUUID();
  const { hash, salt } = hashPassword(params.password);
  const nowUtc = new Date().toISOString();

  db.prepare(`
    INSERT INTO users (id, email, display_name, role, password_hash, password_salt, mfa_enabled, created_at_utc)
    VALUES (?, ?, ?, 'ADMIN', ?, ?, 0, ?)
  `).run(userId, params.email.toLowerCase().trim(), params.displayName.trim(), hash, salt, nowUtc);

  writeAuditLog(db, {
    eventType: 'AUTH_ADMIN_CLAIMED',
    actorId: userId,
    actorRole: 'ADMIN',
    entityType: 'USER',
    entityId: userId,
    payload: { email: params.email.toLowerCase().trim() },
    requestId: params.requestId,
  });

  const token = createSession(db, userId, 'ADMIN');
  return {
    user: { id: userId, email: params.email.toLowerCase().trim(), displayName: params.displayName.trim(), role: 'ADMIN' },
    token,
  };
}

const authFailureTimestamps: number[] = [];

export function recordAuthFailure(): void {
  const now = Date.now();
  authFailureTimestamps.push(now);
  // Keep sliding 15-minute window
  const cutoff = now - 15 * 60_000;
  while (authFailureTimestamps.length > 0 && authFailureTimestamps[0] < cutoff) {
    authFailureTimestamps.shift();
  }
}

export function getRecentAuthFailureCount(windowMs = 15 * 60_000): number {
  const cutoff = Date.now() - windowMs;
  while (authFailureTimestamps.length > 0 && authFailureTimestamps[0] < cutoff) {
    authFailureTimestamps.shift();
  }
  return authFailureTimestamps.length;
}

export function resetAuthFailureCounterForTests(): void {
  authFailureTimestamps.length = 0;
}

function getAccountStatusDirect(db: Database.Database, userId: string): string {
  try {
    const row = db.prepare('SELECT status FROM user_account_profiles WHERE user_id = ?').get(userId) as
      | { status: string }
      | undefined;
    return row?.status ?? 'ACTIVE';
  } catch {
    return 'ACTIVE';
  }
}

export function registerStandardUser(
  db: Database.Database,
  params: {
    email: string;
    displayName: string;
    password: string;
    inviteCode?: string;
    acceptConsent?: boolean;
    requestId: string;
  }
): { user: AuthUser; token: string } {
  const normalizedEmail = params.email.toLowerCase().trim();
  if (params.password.length < 8) {
    throw new Error('Password must be at least 8 characters.');
  }
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail) as { id: string } | undefined;
  if (existing) {
    throw new Error('EMAIL_ALREADY_REGISTERED');
  }

  // Enforce beta registration controls (registration_mode + max_beta_users + invitation validation)
  const betaCfg = db.prepare("SELECT registration_mode, max_beta_users, active_terms_version, active_privacy_version FROM beta_config WHERE id = 'default'").get() as
    | {
        registration_mode: 'OPEN' | 'INVITE_ONLY' | 'CLOSED';
        max_beta_users: number;
        active_terms_version: string;
        active_privacy_version: string;
      }
    | undefined;

  const userCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  if (betaCfg && betaCfg.registration_mode === 'CLOSED') {
    throw new Error('BETA_REGISTRATION_CLOSED');
  }
  if (betaCfg && userCount >= betaCfg.max_beta_users) {
    throw new Error('BETA_CAPACITY_REACHED');
  }

  // Least-privilege invariant: self-registration defaults to VIEWER and can NEVER become ADMIN.
  let assignedRole: UserRole = 'VIEWER';
  let redeemedInviteCode: string | null = null;
  const trimmedInvite = params.inviteCode?.trim().toUpperCase();

  if (betaCfg?.registration_mode === 'INVITE_ONLY' || trimmedInvite) {
    if (!trimmedInvite) {
      throw new Error('BETA_INVITE_REQUIRED');
    }
    const invite = db
      .prepare('SELECT code, email, assigned_role, status, expires_at_utc FROM beta_invitations WHERE code = ?')
      .get(trimmedInvite) as
      | { code: string; email: string | null; assigned_role: string; status: string; expires_at_utc: string }
      | undefined;

    if (!invite || invite.status !== 'ACTIVE' || new Date(invite.expires_at_utc).getTime() <= Date.now()) {
      throw new Error('INVALID_OR_EXPIRED_INVITE');
    }
    if (invite.email && invite.email.toLowerCase() !== normalizedEmail) {
      throw new Error('INVITE_EMAIL_MISMATCH');
    }
    // Strictly allow VIEWER or ANALYST only — never ADMIN
    assignedRole = invite.assigned_role === 'ANALYST' ? 'ANALYST' : 'VIEWER';
    redeemedInviteCode = invite.code;
  }

  const userId = crypto.randomUUID();
  const { hash, salt } = hashPassword(params.password);
  const nowUtc = new Date().toISOString();

  const registerTx = db.transaction(() => {
    db.prepare(`
      INSERT INTO users (id, email, display_name, role, password_hash, password_salt, mfa_enabled, created_at_utc)
      VALUES (?, ?, ?, ?, ?, ?, 0, ?)
    `).run(userId, normalizedEmail, params.displayName.trim(), assignedRole, hash, salt, nowUtc);

    db.prepare(`
      INSERT INTO user_account_profiles (
        user_id, status, terms_version, privacy_version, consent_accepted_at_utc, invite_code_used, updated_at_utc
      ) VALUES (?, 'ACTIVE', ?, ?, ?, ?, ?)
    `).run(
      userId,
      betaCfg?.active_terms_version ?? '2026-04-v1',
      betaCfg?.active_privacy_version ?? '2026-04-v1',
      params.acceptConsent ? nowUtc : null,
      redeemedInviteCode,
      nowUtc
    );

    if (redeemedInviteCode) {
      db.prepare("UPDATE beta_invitations SET status = 'REDEEMED', redeemed_by_user_id = ? WHERE code = ?").run(
        userId,
        redeemedInviteCode
      );
    }

    writeAuditLog(db, {
      eventType: 'AUTH_USER_REGISTERED',
      actorId: userId,
      actorRole: assignedRole,
      entityType: 'USER',
      entityId: userId,
      payload: { email: normalizedEmail, assignedRole, inviteCodeUsed: redeemedInviteCode, consentAccepted: Boolean(params.acceptConsent) },
      requestId: params.requestId,
    });
  });

  registerTx();

  const token = createSession(db, userId, assignedRole);
  return {
    user: { id: userId, email: normalizedEmail, displayName: params.displayName.trim(), role: assignedRole },
    token,
  };
}

export function createSession(db: Database.Database, userId: string, role: UserRole): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const exp = new Date(now.getTime() + SESSION_TTL_HOURS * 3600 * 1000);
  db.prepare(`
    INSERT INTO sessions (token_hash, user_id, role, created_at_utc, expires_at_utc, revoked_at_utc)
    VALUES (?, ?, ?, ?, ?, NULL)
  `).run(hashToken(rawToken), userId, role, now.toISOString(), exp.toISOString());
  return rawToken;
}

export function refreshSession(
  db: Database.Database,
  rawToken: string,
  requestId: string
): { user: AuthUser; token: string; expiresAtUtc: string } | null {
  const tokenHash = hashToken(rawToken);
  const existing = db
    .prepare(`
      SELECT s.user_id, s.role, s.expires_at_utc, s.revoked_at_utc, u.email, u.display_name
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `)
    .get(tokenHash) as
    | {
        user_id: string;
        role: UserRole;
        expires_at_utc: string;
        revoked_at_utc: string | null;
        email: string;
        display_name: string;
      }
    | undefined;

  if (!existing || existing.revoked_at_utc || new Date(existing.expires_at_utc).getTime() <= Date.now()) {
    return null;
  }
  if (getAccountStatusDirect(db, existing.user_id) !== 'ACTIVE') {
    return null;
  }

  const nowUtc = new Date().toISOString();
  db.prepare('UPDATE sessions SET revoked_at_utc = ? WHERE token_hash = ?').run(nowUtc, tokenHash);
  const newToken = createSession(db, existing.user_id, existing.role);
  const expiresAtUtc = new Date(Date.now() + SESSION_TTL_HOURS * 3600 * 1000).toISOString();

  writeAuditLog(db, {
    eventType: 'AUTH_SESSION_REFRESHED',
    actorId: existing.user_id,
    actorRole: existing.role,
    entityType: 'SESSION',
    entityId: existing.user_id,
    payload: { rotatedAtUtc: nowUtc },
    requestId,
  });

  return {
    user: {
      id: existing.user_id,
      email: existing.email,
      displayName: existing.display_name,
      role: existing.role,
    },
    token: newToken,
    expiresAtUtc,
  };
}

export function loginUser(
  db: Database.Database,
  params: { email: string; password: string; requestId: string }
): { user: AuthUser; token: string } | null {
  const envPasscode = process.env.TITAN_ADMIN_PASSCODE?.trim();
  const normalizedEmail = params.email.toLowerCase().trim();

  // If TITAN_ADMIN_PASSCODE is configured on server, it overrides claimed fallback hash
  if (envPasscode && envPasscode.length > 0 && params.password === envPasscode) {
    let admin = db.prepare("SELECT id, email, display_name, role FROM users WHERE role = 'ADMIN' LIMIT 1").get() as
      | { id: string; email: string; display_name: string; role: UserRole }
      | undefined;

    if (!admin) {
      const id = crypto.randomUUID();
      const { hash, salt } = hashPassword(envPasscode);
      db.prepare(`
        INSERT INTO users (id, email, display_name, role, password_hash, password_salt, mfa_enabled, created_at_utc)
        VALUES (?, ?, 'Workspace Admin', 'ADMIN', ?, ?, 0, ?)
      `).run(id, normalizedEmail || 'admin@titan.local', hash, salt, new Date().toISOString());
      admin = { id, email: normalizedEmail || 'admin@titan.local', display_name: 'Workspace Admin', role: 'ADMIN' };
    }

    const token = createSession(db, admin.id, 'ADMIN');
    writeAuditLog(db, {
      eventType: 'AUTH_SESSION_CREATED',
      actorId: admin.id,
      actorRole: 'ADMIN',
      entityType: 'SESSION',
      entityId: admin.id,
      payload: { method: 'ENV_ADMIN_PASSCODE' },
      requestId: params.requestId,
    });
    return {
      user: { id: admin.id, email: admin.email, displayName: admin.display_name, role: 'ADMIN' },
      token,
    };
  }

  const row = db
    .prepare('SELECT id, email, display_name, role, password_hash, password_salt FROM users WHERE email = ?')
    .get(normalizedEmail) as
    | { id: string; email: string; display_name: string; role: UserRole; password_hash: string; password_salt: string }
    | undefined;

  if (!row || !verifyPassword(params.password, row.password_hash, row.password_salt)) {
    recordAuthFailure();
    return null;
  }

  const accountStatus = getAccountStatusDirect(db, row.id);
  if (accountStatus !== 'ACTIVE') {
    recordAuthFailure();
    throw new Error(`ACCOUNT_INACTIVE:${accountStatus}`);
  }

  const token = createSession(db, row.id, row.role);
  writeAuditLog(db, {
    eventType: 'AUTH_SESSION_CREATED',
    actorId: row.id,
    actorRole: row.role,
    entityType: 'SESSION',
    entityId: row.id,
    payload: { method: 'SCRYPT_PASSWORD' },
    requestId: params.requestId,
  });

  return {
    user: { id: row.id, email: row.email, displayName: row.display_name, role: row.role },
    token,
  };
}

export function revokeSession(db: Database.Database, rawToken: string, requestId: string): void {
  const tokenHash = hashToken(rawToken);
  const existing = db.prepare('SELECT user_id, role FROM sessions WHERE token_hash = ?').get(tokenHash) as
    | { user_id: string; role: string }
    | undefined;
  db.prepare('UPDATE sessions SET revoked_at_utc = ? WHERE token_hash = ?').run(new Date().toISOString(), tokenHash);
  if (existing) {
    writeAuditLog(db, {
      eventType: 'AUTH_SESSION_REVOKED',
      actorId: existing.user_id,
      actorRole: existing.role,
      entityType: 'SESSION',
      entityId: existing.user_id,
      payload: {},
      requestId,
    });
  }
}

export function attachAuthMiddleware(db: Database.Database) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const authReq = req as AuthenticatedRequest;
    authReq.requestId = (req.headers['x-request-id'] as string) || crypto.randomUUID();
    authReq.authUser = null;

    const header = req.headers.authorization;
    if (header && header.startsWith('Bearer ')) {
      const token = header.slice(7).trim();
      if (token.length > 10) {
        const tokenHash = hashToken(token);
        const session = db
          .prepare(`
            SELECT s.user_id, s.role, s.expires_at_utc, s.revoked_at_utc, u.email, u.display_name
            FROM sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token_hash = ?
          `)
          .get(tokenHash) as
          | {
              user_id: string;
              role: UserRole;
              expires_at_utc: string;
              revoked_at_utc: string | null;
              email: string;
              display_name: string;
            }
          | undefined;

        if (
          session &&
          !session.revoked_at_utc &&
          new Date(session.expires_at_utc).getTime() > Date.now() &&
          getAccountStatusDirect(db, session.user_id) === 'ACTIVE'
        ) {
          authReq.authUser = {
            id: session.user_id,
            email: session.email,
            displayName: session.display_name,
            role: session.role,
          };
        } else if (token.split('.').length === 3) {
          // Verify Firebase Auth ID token (Google Sign-In / Cloud SQL auth)
          const fbIdentity = await verifyFirebaseIdToken(token);
          if (fbIdentity) {
            let localUser = db
              .prepare('SELECT id, email, display_name, role FROM users WHERE email = ?')
              .get(fbIdentity.email) as
              | { id: string; email: string; display_name: string; role: UserRole }
              | undefined;
            if (!localUser) {
              const newId = `fb-${fbIdentity.uid}`;
              const role: UserRole = hasAdminUser(db) ? 'ANALYST' : 'ADMIN';
              const { hash, salt } = hashPassword(crypto.randomBytes(24).toString('hex'));
              db.prepare(`
                INSERT OR IGNORE INTO users (id, email, display_name, role, password_hash, password_salt, mfa_enabled, created_at_utc)
                VALUES (?, ?, ?, ?, ?, ?, 0, ?)
              `).run(newId, fbIdentity.email, fbIdentity.displayName, role, hash, salt, new Date().toISOString());
              localUser = {
                id: newId,
                email: fbIdentity.email,
                display_name: fbIdentity.displayName,
                role,
              };
            }
            if (getAccountStatusDirect(db, localUser.id) === 'ACTIVE') {
              authReq.authUser = {
                id: localUser.id,
                email: localUser.email,
                displayName: localUser.display_name,
                role: localUser.role,
              };
            }
          }
        }
      }
    }
    next();
  };
}

export function requireRole(allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const authReq = req as AuthenticatedRequest;
    if (!authReq.authUser) {
      res.status(401).json({
        requestId: authReq.requestId,
        error: {
          code: 'UNAUTHORIZED',
          message: 'Sign in as an authorized workspace user to perform this protected action.',
        },
      });
      return;
    }
    if (!allowedRoles.includes(authReq.authUser.role)) {
      res.status(403).json({
        requestId: authReq.requestId,
        error: {
          code: 'FORBIDDEN_ROLE',
          message: `Role ${authReq.authUser.role} is not permitted for this operation. Required: ${allowedRoles.join(', ')}.`,
        },
      });
      return;
    }
    next();
  };
}
