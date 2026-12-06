import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';

const PRIVATE_IPV4_PATTERNS = [
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\./,
  /^172\.(1[6-9]|2[0-9]|3[0-1])\./,
];

/**
 * SSRF protection: validates outbound URLs strictly to public http/https hosts,
 * blocking loopback, RFC1918 private ranges, IPv6 localhost, and cloud metadata IPs.
 */
export function validateExternalUrl(rawUrl: string, allowlistHosts?: string[]): { valid: boolean; reason?: string; normalizedUrl?: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { valid: false, reason: 'Malformed URL.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, reason: `Disallowed URL scheme: ${parsed.protocol}` };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '::1' ||
    host === '0:0:0:0:0:0:0:1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    PRIVATE_IPV4_PATTERNS.some((re) => re.test(host))
  ) {
    return { valid: false, reason: `Blocked private/loopback/metadata host: ${host}` };
  }

  if (allowlistHosts && allowlistHosts.length > 0) {
    const allowed = allowlistHosts.some((h) => host === h || host.endsWith(`.${h}`));
    if (!allowed) {
      return { valid: false, reason: `Host ${host} is not in allowlist.` };
    }
  }

  return { valid: true, normalizedUrl: parsed.toString() };
}

/**
 * Open-redirect guard: permits only same-origin relative paths starting with a single '/'.
 */
export function validateSafeRedirect(target: string): { valid: boolean; safePath: string } {
  const trimmed = target.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || /^\/\\/.test(trimmed) || /[\r\n]/.test(trimmed)) {
    return { valid: false, safePath: '/' };
  }
  if (/javascript:|data:|vbscript:/i.test(trimmed)) {
    return { valid: false, safePath: '/' };
  }
  return { valid: true, safePath: trimmed };
}

/**
 * Upload validation & path traversal confinement guard for financial documents.
 */
const ALLOWED_MIME_TYPES = new Set(['application/pdf', 'text/csv', 'text/plain', 'application/json']);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export function validateUploadedDocument(params: {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  baseStorageDir: string;
}): { valid: boolean; reason?: string; resolvedPath?: string } {
  if (!ALLOWED_MIME_TYPES.has(params.mimeType)) {
    return { valid: false, reason: `Unsupported document MIME type: ${params.mimeType}` };
  }
  if (params.sizeBytes <= 0 || params.sizeBytes > MAX_UPLOAD_BYTES) {
    return { valid: false, reason: `File size must be between 1 byte and ${MAX_UPLOAD_BYTES} bytes.` };
  }
  if (params.filename.includes('\0') || params.filename.includes('..') || /[/\\]/.test(params.filename)) {
    return { valid: false, reason: 'Invalid filename containing path traversal or separator characters.' };
  }

  const baseResolved = path.resolve(params.baseStorageDir);
  const candidate = path.resolve(baseResolved, path.basename(params.filename));
  if (!candidate.startsWith(baseResolved + path.sep)) {
    return { valid: false, reason: 'Resolved path escapes storage directory boundary.' };
  }
  return { valid: true, resolvedPath: candidate };
}

/**
 * HTTP Security Headers middleware (AI Studio iframe compatible — intentionally omits X-Frame-Options).
 */
export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cache-Control', 'no-store');
  next();
}

/**
 * Strict CORS middleware: never emits wildcard '*' on authenticated API routes.
 */
export function strictCorsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  if (!origin) {
    next();
    return;
  }

  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const appUrl = process.env.APP_URL?.trim();
  const allowedOrigins = new Set<string>();
  if (host) {
    allowedOrigins.add(`http://${host}`);
    allowedOrigins.add(`https://${host}`);
  }
  if (appUrl && appUrl !== 'MY_APP_URL') {
    try {
      allowedOrigins.add(new URL(appUrl).origin);
    } catch {
      // ignore invalid placeholder
    }
  }

  if (allowedOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Request-Id');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
    return;
  }

  // Reject untrusted cross-origin state-changing or authenticated requests
  if (req.method !== 'GET' || req.headers.authorization) {
    res.status(403).json({
      error: {
        code: 'CORS_ORIGIN_BLOCKED',
        message: 'Cross-origin request from untrusted origin rejected.',
      },
    });
    return;
  }
  next();
}

/**
 * Hard architectural isolation guard: rejects any request claiming AI agent provenance
 * from ever modifying Risk Guardian rules or submitting orders.
 */
export function blockAiActorOnProtectedDomain(req: Request, res: Response, next: NextFunction): void {
  const aiAgentHeader = req.headers['x-titan-agent-id'] || req.headers['x-ai-agent'];
  if (aiAgentHeader) {
    res.status(403).json({
      error: {
        code: 'AI_AGENT_FORBIDDEN_DOMAIN',
        message: 'AI agents are architecturally prohibited from modifying Risk Guardian configuration or executing orders.',
      },
    });
    return;
  }
  next();
}
