import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { UserRole } from '../../shared/types.ts';
import { writeAuditLog, type AuthUser } from './auth.ts';

export type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED' | 'DELETION_REQUESTED';
export type RegistrationMode = 'OPEN' | 'INVITE_ONLY' | 'CLOSED';
export type FeedbackCategory =
  | 'BUG'
  | 'FEATURE'
  | 'DATA_QUALITY'
  | 'UX'
  | 'RESEARCH_REPORT'
  | 'AI_RESPONSE'
  | 'PERFORMANCE'
  | 'SUPPORT';
export type FeedbackSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type FeedbackStatus = 'OPEN' | 'TRIAGED' | 'RESOLVED';

export interface BetaConfigRecord {
  id: string;
  registrationMode: RegistrationMode;
  maxBetaUsers: number;
  activeTermsVersion: string;
  activePrivacyVersion: string;
  updatedBy: string;
  updatedAtUtc: string;
}

export interface BetaInvitationRecord {
  code: string;
  email: string | null;
  assignedRole: 'VIEWER' | 'ANALYST';
  status: 'ACTIVE' | 'REDEEMED' | 'REVOKED';
  invitedBy: string;
  redeemedByUserId: string | null;
  expiresAtUtc: string;
  createdAtUtc: string;
}

export interface FeatureFlagRecord {
  flagKey: string;
  label: string;
  description: string;
  enabled: boolean;
  rolloutStage: 'INTERNAL' | 'BETA' | 'GA' | 'DISABLED';
  updatedBy: string;
  updatedAtUtc: string;
}

export interface UserAccountProfileRecord {
  userId: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: AccountStatus;
  termsVersion: string;
  privacyVersion: string;
  consentAcceptedAtUtc: string | null;
  inviteCodeUsed: string | null;
  deactivatedAtUtc: string | null;
  deletionRequestedAtUtc: string | null;
  createdAtUtc: string;
  updatedAtUtc: string;
}

const SAFETY_LOCKED_FLAGS = new Set(['live_broker_execution', 'licensed_realtime_market_feeds']);

export function getBetaConfig(db: Database.Database): BetaConfigRecord {
  const row = db.prepare("SELECT * FROM beta_config WHERE id = 'default'").get() as
    | {
        id: string;
        registration_mode: RegistrationMode;
        max_beta_users: number;
        active_terms_version: string;
        active_privacy_version: string;
        updated_by: string;
        updated_at_utc: string;
      }
    | undefined;

  if (!row) {
    const nowUtc = new Date().toISOString();
    db.prepare(`
      INSERT OR IGNORE INTO beta_config (
        id, registration_mode, max_beta_users, active_terms_version, active_privacy_version, updated_by, updated_at_utc
      ) VALUES ('default', 'OPEN', 250, '2026-04-v1', '2026-04-v1', 'SYSTEM_M13', ?)
    `).run(nowUtc);
    return {
      id: 'default',
      registrationMode: 'OPEN',
      maxBetaUsers: 250,
      activeTermsVersion: '2026-04-v1',
      activePrivacyVersion: '2026-04-v1',
      updatedBy: 'SYSTEM_M13',
      updatedAtUtc: nowUtc,
    };
  }

  return {
    id: row.id,
    registrationMode: row.registration_mode,
    maxBetaUsers: Number(row.max_beta_users),
    activeTermsVersion: row.active_terms_version,
    activePrivacyVersion: row.active_privacy_version,
    updatedBy: row.updated_by,
    updatedAtUtc: row.updated_at_utc,
  };
}

export function updateBetaConfig(
  db: Database.Database,
  params: {
    registrationMode?: RegistrationMode;
    maxBetaUsers?: number;
    activeTermsVersion?: string;
    activePrivacyVersion?: string;
    actor: AuthUser;
    requestId: string;
  }
): BetaConfigRecord {
  const current = getBetaConfig(db);
  const next: BetaConfigRecord = {
    id: 'default',
    registrationMode: params.registrationMode ?? current.registrationMode,
    maxBetaUsers: params.maxBetaUsers ?? current.maxBetaUsers,
    activeTermsVersion: params.activeTermsVersion ?? current.activeTermsVersion,
    activePrivacyVersion: params.activePrivacyVersion ?? current.activePrivacyVersion,
    updatedBy: params.actor.email,
    updatedAtUtc: new Date().toISOString(),
  };

  db.prepare(`
    UPDATE beta_config
    SET registration_mode = ?, max_beta_users = ?, active_terms_version = ?, active_privacy_version = ?, updated_by = ?, updated_at_utc = ?
    WHERE id = 'default'
  `).run(
    next.registrationMode,
    next.maxBetaUsers,
    next.activeTermsVersion,
    next.activePrivacyVersion,
    next.updatedBy,
    next.updatedAtUtc
  );

  writeAuditLog(db, {
    eventType: 'BETA_CONFIG_UPDATED',
    actorId: params.actor.id,
    actorRole: params.actor.role,
    entityType: 'BETA_CONFIG',
    entityId: 'default',
    payload: { previous: current, next },
    requestId: params.requestId,
  });

  return next;
}

export function createBetaInvitation(
  db: Database.Database,
  params: {
    email?: string | null;
    assignedRole?: 'VIEWER' | 'ANALYST';
    expiresInDays?: number;
    actor: AuthUser;
    requestId: string;
  }
): BetaInvitationRecord {
  // Security invariant: invitations can NEVER grant ADMIN privileges
  const assignedRole: 'VIEWER' | 'ANALYST' = params.assignedRole === 'ANALYST' ? 'ANALYST' : 'VIEWER';
  const code = `TITAN-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const now = new Date();
  const expiresDays = Math.min(Math.max(params.expiresInDays ?? 14, 1), 90);
  const expiresAtUtc = new Date(now.getTime() + expiresDays * 86400_000).toISOString();
  const createdAtUtc = now.toISOString();
  const normalizedEmail = params.email ? params.email.toLowerCase().trim() : null;

  db.prepare(`
    INSERT INTO beta_invitations (code, email, assigned_role, status, invited_by, redeemed_by_user_id, expires_at_utc, created_at_utc)
    VALUES (?, ?, ?, 'ACTIVE', ?, NULL, ?, ?)
  `).run(code, normalizedEmail, assignedRole, params.actor.email, expiresAtUtc, createdAtUtc);

  writeAuditLog(db, {
    eventType: 'BETA_INVITATION_CREATED',
    actorId: params.actor.id,
    actorRole: params.actor.role,
    entityType: 'BETA_INVITATION',
    entityId: code,
    payload: { email: normalizedEmail, assignedRole, expiresAtUtc },
    requestId: params.requestId,
  });

  return {
    code,
    email: normalizedEmail,
    assignedRole,
    status: 'ACTIVE',
    invitedBy: params.actor.email,
    redeemedByUserId: null,
    expiresAtUtc,
    createdAtUtc,
  };
}

export function listBetaInvitations(db: Database.Database): BetaInvitationRecord[] {
  const rows = db
    .prepare('SELECT * FROM beta_invitations ORDER BY created_at_utc DESC LIMIT 100')
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    code: String(r.code),
    email: r.email ? String(r.email) : null,
    assignedRole: r.assigned_role === 'ANALYST' ? 'ANALYST' : 'VIEWER',
    status: String(r.status) as BetaInvitationRecord['status'],
    invitedBy: String(r.invited_by),
    redeemedByUserId: r.redeemed_by_user_id ? String(r.redeemed_by_user_id) : null,
    expiresAtUtc: String(r.expires_at_utc),
    createdAtUtc: String(r.created_at_utc),
  }));
}

export function revokeBetaInvitation(
  db: Database.Database,
  code: string,
  actor: AuthUser,
  requestId: string
): boolean {
  const result = db
    .prepare("UPDATE beta_invitations SET status = 'REVOKED' WHERE code = ? AND status = 'ACTIVE'")
    .run(code.trim().toUpperCase());

  if (result.changes > 0) {
    writeAuditLog(db, {
      eventType: 'BETA_INVITATION_REVOKED',
      actorId: actor.id,
      actorRole: actor.role,
      entityType: 'BETA_INVITATION',
      entityId: code.trim().toUpperCase(),
      payload: {},
      requestId,
    });
    return true;
  }
  return false;
}

export function listFeatureFlags(db: Database.Database): FeatureFlagRecord[] {
  const rows = db.prepare('SELECT * FROM feature_flags ORDER BY flag_key ASC').all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    flagKey: String(r.flag_key),
    label: String(r.label),
    description: String(r.description),
    enabled: Boolean(Number(r.enabled)),
    rolloutStage: String(r.rollout_stage) as FeatureFlagRecord['rolloutStage'],
    updatedBy: String(r.updated_by),
    updatedAtUtc: String(r.updated_at_utc),
  }));
}

export function updateFeatureFlag(
  db: Database.Database,
  params: {
    flagKey: string;
    enabled: boolean;
    rolloutStage?: FeatureFlagRecord['rolloutStage'];
    actor: AuthUser;
    requestId: string;
  }
): FeatureFlagRecord {
  if (SAFETY_LOCKED_FLAGS.has(params.flagKey) && params.enabled) {
    throw new Error(
      `BLOCKED_BY_SAFETY_POLICY: Feature flag '${params.flagKey}' cannot be enabled without licensed exchange credentials and certified Risk Guardian live authorization.`
    );
  }

  const existing = db.prepare('SELECT * FROM feature_flags WHERE flag_key = ?').get(params.flagKey) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    throw new Error('FEATURE_FLAG_NOT_FOUND');
  }

  const nowUtc = new Date().toISOString();
  const nextStage = params.rolloutStage ?? (params.enabled ? 'BETA' : 'DISABLED');

  db.prepare(`
    UPDATE feature_flags
    SET enabled = ?, rollout_stage = ?, updated_by = ?, updated_at_utc = ?
    WHERE flag_key = ?
  `).run(params.enabled ? 1 : 0, nextStage, params.actor.email, nowUtc, params.flagKey);

  writeAuditLog(db, {
    eventType: 'FEATURE_FLAG_UPDATED',
    actorId: params.actor.id,
    actorRole: params.actor.role,
    entityType: 'FEATURE_FLAG',
    entityId: params.flagKey,
    payload: { enabled: params.enabled, rolloutStage: nextStage },
    requestId: params.requestId,
  });

  return {
    flagKey: params.flagKey,
    label: String(existing.label),
    description: String(existing.description),
    enabled: params.enabled,
    rolloutStage: nextStage,
    updatedBy: params.actor.email,
    updatedAtUtc: nowUtc,
  };
}

export function ensureUserAccountProfile(
  db: Database.Database,
  userId: string,
  options?: { inviteCodeUsed?: string | null; consentAccepted?: boolean }
): void {
  const cfg = getBetaConfig(db);
  const nowUtc = new Date().toISOString();
  db.prepare(`
    INSERT OR IGNORE INTO user_account_profiles (
      user_id, status, terms_version, privacy_version, consent_accepted_at_utc, invite_code_used, updated_at_utc
    ) VALUES (?, 'ACTIVE', ?, ?, ?, ?, ?)
  `).run(
    userId,
    cfg.activeTermsVersion,
    cfg.activePrivacyVersion,
    options?.consentAccepted ? nowUtc : null,
    options?.inviteCodeUsed ?? null,
    nowUtc
  );
}

export function getUserAccountStatus(db: Database.Database, userId: string): AccountStatus {
  const row = db
    .prepare('SELECT status FROM user_account_profiles WHERE user_id = ?')
    .get(userId) as { status: AccountStatus } | undefined;
  return row?.status ?? 'ACTIVE';
}

export function getUserAccountProfile(db: Database.Database, userId: string): UserAccountProfileRecord | null {
  const user = db
    .prepare('SELECT id, email, display_name, role, created_at_utc FROM users WHERE id = ?')
    .get(userId) as
    | { id: string; email: string; display_name: string; role: UserRole; created_at_utc: string }
    | undefined;
  if (!user) return null;

  ensureUserAccountProfile(db, userId);
  const prof = db
    .prepare('SELECT * FROM user_account_profiles WHERE user_id = ?')
    .get(userId) as Record<string, unknown>;

  return {
    userId: user.id,
    email: user.email,
    displayName: user.display_name,
    role: user.role,
    status: String(prof.status) as AccountStatus,
    termsVersion: String(prof.terms_version),
    privacyVersion: String(prof.privacy_version),
    consentAcceptedAtUtc: prof.consent_accepted_at_utc ? String(prof.consent_accepted_at_utc) : null,
    inviteCodeUsed: prof.invite_code_used ? String(prof.invite_code_used) : null,
    deactivatedAtUtc: prof.deactivated_at_utc ? String(prof.deactivated_at_utc) : null,
    deletionRequestedAtUtc: prof.deletion_requested_at_utc ? String(prof.deletion_requested_at_utc) : null,
    createdAtUtc: user.created_at_utc,
    updatedAtUtc: String(prof.updated_at_utc),
  };
}

export function updateUserProfileAndConsent(
  db: Database.Database,
  params: {
    user: AuthUser;
    displayName?: string;
    acceptConsent?: boolean;
    requestId: string;
  }
): UserAccountProfileRecord {
  ensureUserAccountProfile(db, params.user.id);
  const nowUtc = new Date().toISOString();
  const cfg = getBetaConfig(db);

  if (params.displayName && params.displayName.trim().length >= 2) {
    db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(params.displayName.trim(), params.user.id);
  }
  if (params.acceptConsent) {
    db.prepare(`
      UPDATE user_account_profiles
      SET terms_version = ?, privacy_version = ?, consent_accepted_at_utc = ?, updated_at_utc = ?
      WHERE user_id = ?
    `).run(cfg.activeTermsVersion, cfg.activePrivacyVersion, nowUtc, nowUtc, params.user.id);
  } else {
    db.prepare('UPDATE user_account_profiles SET updated_at_utc = ? WHERE user_id = ?').run(nowUtc, params.user.id);
  }

  writeAuditLog(db, {
    eventType: 'ACCOUNT_PROFILE_UPDATED',
    actorId: params.user.id,
    actorRole: params.user.role,
    entityType: 'USER',
    entityId: params.user.id,
    payload: {
      displayNameUpdated: Boolean(params.displayName),
      consentAccepted: Boolean(params.acceptConsent),
      termsVersion: cfg.activeTermsVersion,
      privacyVersion: cfg.activePrivacyVersion,
    },
    requestId: params.requestId,
  });

  return getUserAccountProfile(db, params.user.id)!;
}

export function updateUserAccountStatusByAdmin(
  db: Database.Database,
  params: {
    targetUserId: string;
    status: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
    reason?: string;
    actor: AuthUser;
    requestId: string;
  }
): UserAccountProfileRecord {
  const target = db.prepare('SELECT id, email, role FROM users WHERE id = ?').get(params.targetUserId) as
    | { id: string; email: string; role: UserRole }
    | undefined;
  if (!target) {
    throw new Error('USER_NOT_FOUND');
  }
  if (target.id === params.actor.id && params.status !== 'ACTIVE') {
    throw new Error('CANNOT_SUSPEND_SELF');
  }

  ensureUserAccountProfile(db, target.id);
  const nowUtc = new Date().toISOString();
  const deactivatedAt = params.status === 'DEACTIVATED' ? nowUtc : null;

  db.prepare(`
    UPDATE user_account_profiles
    SET status = ?, deactivated_at_utc = COALESCE(?, deactivated_at_utc), updated_at_utc = ?
    WHERE user_id = ?
  `).run(params.status, deactivatedAt, nowUtc, target.id);

  // Immediately revoke active sessions whenever access is suspended or deactivated
  if (params.status !== 'ACTIVE') {
    db.prepare('UPDATE sessions SET revoked_at_utc = ? WHERE user_id = ? AND revoked_at_utc IS NULL').run(
      nowUtc,
      target.id
    );
  }

  writeAuditLog(db, {
    eventType: 'ADMIN_USER_STATUS_CHANGED',
    actorId: params.actor.id,
    actorRole: params.actor.role,
    entityType: 'USER',
    entityId: target.id,
    payload: { targetEmail: target.email, newStatus: params.status, reason: params.reason ?? 'Admin beta governance action' },
    requestId: params.requestId,
  });

  return getUserAccountProfile(db, target.id)!;
}

export function deactivateOrRequestDeletionForUser(
  db: Database.Database,
  params: {
    user: AuthUser;
    mode: 'DEACTIVATE' | 'DELETE_REQUEST';
    reason?: string;
    requestId: string;
  }
): { status: AccountStatus; sessionsRevoked: number; auditRetentionNotice: string } {
  ensureUserAccountProfile(db, params.user.id);
  const nowUtc = new Date().toISOString();
  const nextStatus: AccountStatus = params.mode === 'DELETE_REQUEST' ? 'DELETION_REQUESTED' : 'DEACTIVATED';

  if (params.mode === 'DELETE_REQUEST') {
    db.prepare(`
      UPDATE user_account_profiles
      SET status = 'DELETION_REQUESTED', deletion_requested_at_utc = ?, deactivated_at_utc = COALESCE(deactivated_at_utc, ?), updated_at_utc = ?
      WHERE user_id = ?
    `).run(nowUtc, nowUtc, nowUtc, params.user.id);
  } else {
    db.prepare(`
      UPDATE user_account_profiles
      SET status = 'DEACTIVATED', deactivated_at_utc = ?, updated_at_utc = ?
      WHERE user_id = ?
    `).run(nowUtc, nowUtc, params.user.id);
  }

  const revoked = db
    .prepare('UPDATE sessions SET revoked_at_utc = ? WHERE user_id = ? AND revoked_at_utc IS NULL')
    .run(nowUtc, params.user.id);

  writeAuditLog(db, {
    eventType: params.mode === 'DELETE_REQUEST' ? 'ACCOUNT_DELETION_REQUESTED' : 'ACCOUNT_DEACTIVATED',
    actorId: params.user.id,
    actorRole: params.user.role,
    entityType: 'USER',
    entityId: params.user.id,
    payload: { reason: params.reason ?? 'User-initiated request', immutableAuditLogsPreserved: true },
    requestId: params.requestId,
  });

  return {
    status: nextStatus,
    sessionsRevoked: revoked.changes,
    auditRetentionNotice:
      'Active sessions have been revoked. Financial compliance and security audit logs remain immutable per retention policy.',
  };
}

export function exportUserAccountData(db: Database.Database, user: AuthUser, requestId: string): Record<string, unknown> {
  const profile = getUserAccountProfile(db, user.id);
  const portfolios = db.prepare('SELECT * FROM portfolios WHERE user_id = ?').all(user.id);
  const watchlists = db.prepare('SELECT * FROM watchlists WHERE user_id = ? ORDER BY created_at_utc DESC').all(user.id);
  const goals = db.prepare('SELECT * FROM financial_goals WHERE user_id = ?').all(user.id);
  const journal = db.prepare('SELECT * FROM investment_journal WHERE user_id = ? ORDER BY created_at_utc DESC').all(user.id);
  const feedback = db.prepare('SELECT * FROM user_feedback WHERE user_id = ? ORDER BY created_at_utc DESC').all(user.id);
  const reports = db
    .prepare('SELECT id, instrument_id, symbol, version, title, classification, data_mode, created_at_utc FROM research_reports WHERE created_by = ? ORDER BY created_at_utc DESC')
    .all(user.email);

  writeAuditLog(db, {
    eventType: 'ACCOUNT_DATA_EXPORTED',
    actorId: user.id,
    actorRole: user.role,
    entityType: 'USER',
    entityId: user.id,
    payload: { portfolioCount: portfolios.length, watchlistCount: watchlists.length, reportCount: reports.length },
    requestId,
  });

  return {
    exportedAtUtc: new Date().toISOString(),
    exportFormatVersion: 'titan-account-export-v1',
    profile,
    portfolios,
    watchlists,
    goals,
    journal,
    feedback,
    researchReports: reports,
  };
}

export function submitUserFeedback(
  db: Database.Database,
  params: {
    userId: string;
    userRole: string;
    category: FeedbackCategory;
    severity: FeedbackSeverity;
    title: string;
    description: string;
    requestId: string;
  }
) {
  const id = crypto.randomUUID();
  const createdAtUtc = new Date().toISOString();
  db.prepare(`
    INSERT INTO user_feedback (id, user_id, category, severity, title, description, status, created_at_utc)
    VALUES (?, ?, ?, ?, ?, ?, 'OPEN', ?)
  `).run(id, params.userId, params.category, params.severity, params.title.trim(), params.description.trim(), createdAtUtc);

  writeAuditLog(db, {
    eventType: 'BETA_FEEDBACK_SUBMITTED',
    actorId: params.userId,
    actorRole: params.userRole,
    entityType: 'USER_FEEDBACK',
    entityId: id,
    payload: { category: params.category, severity: params.severity },
    requestId: params.requestId,
  });

  return {
    id,
    userId: params.userId,
    category: params.category,
    severity: params.severity,
    title: params.title.trim(),
    description: params.description.trim(),
    status: 'OPEN' as FeedbackStatus,
    createdAtUtc,
  };
}

export function updateFeedbackStatusByAdmin(
  db: Database.Database,
  params: { id: string; status: FeedbackStatus; actor: AuthUser; requestId: string }
): boolean {
  const res = db.prepare('UPDATE user_feedback SET status = ? WHERE id = ?').run(params.status, params.id);
  if (res.changes > 0) {
    writeAuditLog(db, {
      eventType: 'BETA_FEEDBACK_STATUS_UPDATED',
      actorId: params.actor.id,
      actorRole: params.actor.role,
      entityType: 'USER_FEEDBACK',
      entityId: params.id,
      payload: { status: params.status },
      requestId: params.requestId,
    });
    return true;
  }
  return false;
}

export function getAdminBetaOverview(db: Database.Database) {
  const config = getBetaConfig(db);
  const invitations = listBetaInvitations(db);
  const featureFlags = listFeatureFlags(db);

  const users = db
    .prepare(`
      SELECT u.id, u.email, u.display_name, u.role, u.created_at_utc,
             COALESCE(p.status, 'ACTIVE') AS status,
             p.terms_version, p.privacy_version, p.consent_accepted_at_utc, p.invite_code_used
      FROM users u
      LEFT JOIN user_account_profiles p ON p.user_id = u.id
      ORDER BY u.created_at_utc DESC
      LIMIT 100
    `)
    .all() as Array<Record<string, unknown>>;

  const feedback = db
    .prepare('SELECT * FROM user_feedback ORDER BY created_at_utc DESC LIMIT 50')
    .all() as Array<Record<string, unknown>>;

  const aiSummary = db
    .prepare(`
      SELECT COUNT(*) as total_runs,
             COALESCE(SUM(estimated_cost_usd), 0) as total_cost_usd,
             COALESCE(AVG(latency_ms), 0) as avg_latency_ms
      FROM ai_telemetry
    `)
    .get() as { total_runs: number; total_cost_usd: number; avg_latency_ms: number };

  const recentAudit = db
    .prepare('SELECT id, event_type, actor_id, actor_role, entity_type, entity_id, created_at_utc FROM audit_logs ORDER BY created_at_utc DESC LIMIT 25')
    .all();

  const activeUsers = users.filter((u) => u.status === 'ACTIVE').length;
  const suspendedUsers = users.filter((u) => u.status === 'SUSPENDED').length;

  return {
    betaConfig: config,
    metrics: {
      totalUsers: users.length,
      activeUsers,
      suspendedUsers,
      remainingCapacity: Math.max(0, config.maxBetaUsers - users.length),
      activeInvitations: invitations.filter((i) => i.status === 'ACTIVE').length,
      openFeedbackCount: feedback.filter((f) => f.status === 'OPEN').length,
      aiTotalRuns: Number(aiSummary.total_runs),
      aiTotalCostUsd: Number(Number(aiSummary.total_cost_usd).toFixed(4)),
      aiAvgLatencyMs: Math.round(Number(aiSummary.avg_latency_ms)),
    },
    users,
    invitations,
    featureFlags,
    feedback,
    recentAudit,
  };
}
