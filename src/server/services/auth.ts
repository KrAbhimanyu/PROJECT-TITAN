import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { NextFunction, Request, Response } from 'express';
import type { UserRole } from '../../shared/types.ts';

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
    return null;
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
  return (req: Request, _res: Response, next: NextFunction) => {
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

        if (session && !session.revoked_at_utc && new Date(session.expires_at_utc).getTime() > Date.now()) {
          authReq.authUser = {
            id: session.user_id,
            email: session.email,
            displayName: session.display_name,
            role: session.role,
          };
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
