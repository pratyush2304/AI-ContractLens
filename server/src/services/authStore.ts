import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import {
  validateAccountName,
  validateAuthEmail,
  validatePasswordInput,
} from '../../../shared/authValidation.js';
import type { AuditLogEntry, AuthUser, BillingPlanId, UserRole } from '../../../shared/types.js';
import { loadStoreSnapshot, saveStoreSnapshot } from './persistence.js';
import { sbGetUserFromToken } from './supabaseBackend.js';
import { getMissingSupabaseEnvVars, isSupabaseConfigured } from './supabaseClient.js';

interface StoredUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  planId: BillingPlanId;
  creditsRemaining: number;
  tokenVersion: number;
  createdAt: string;
}

interface TokenPayload {
  jti: string;
  sub: string;
  email: string;
  name: string;
  role: UserRole;
  tv: number;
  exp: number;
}

interface PersistedAuthData {
  users: StoredUser[];
  auditLogs: AuditLogEntry[];
  revokedTokens: { jti: string; exp: number }[];
  totalAnalysesCount: number;
  highRiskCount: number;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
  authTokenPayload?: TokenPayload;
  rawAuthToken?: string;
}

const COOKIE_NAME = 'cl_session';
const CSRF_COOKIE_NAME = 'cl_csrf';
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const SCRYPT_PARAMS: crypto.ScryptOptions = { N: 16384, r: 8, p: 1 };

const WEAK_SECRET_VALUES = new Set([
  'contractlens-dev-signing-secret-2026',
  'change-this-to-a-long-random-secret-in-production',
  'secret',
  'changeme',
  'default',
]);

// Runtime ephemeral fallback ONLY used outside NODE_ENV=production when AUTH_SECRET is unset
let ephemeralDevSecret: string | null = null;

export function assertProductionSecurityConfig(): void {
  if (process.env.NODE_ENV !== 'production') return;
  if (isSupabaseConfigured()) return;
  const secret = process.env.AUTH_SECRET?.trim() || '';
  if (!secret || secret.length < 32 || WEAK_SECRET_VALUES.has(secret.toLowerCase())) {
    const missingSb = getMissingSupabaseEnvVars();
    const sbHint =
      missingSb.length < 3
        ? `Missing Supabase env vars: ${missingSb.join(', ')}. `
        : 'Add SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, and SUPABASE_SECRET_KEY in Vercel Project Settings -> Environment Variables ';
    throw new Error(
      `Server auth is not configured in production. ${sbHint}(or set AUTH_SECRET to at least 32 non-placeholder characters) and redeploy.`
    );
  }
}

function getAuthSecret(): string {
  const configured = process.env.AUTH_SECRET?.trim() || '';
  if (configured.length >= 32 && !WEAK_SECRET_VALUES.has(configured.toLowerCase())) {
    return configured;
  }
  if (isSupabaseConfigured()) {
    const sbSecret = (
      process.env.SUPABASE_SECRET_KEY ||
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      ''
    ).trim();
    return crypto
      .createHmac('sha256', 'contractlens-order-signing-v1')
      .update(sbSecret)
      .digest('hex');
  }
  if (process.env.NODE_ENV === 'production') {
    assertProductionSecurityConfig();
    return configured;
  }
  if (configured.length >= 16 && !WEAK_SECRET_VALUES.has(configured.toLowerCase())) {
    return configured;
  }
  if (!ephemeralDevSecret) {
    ephemeralDevSecret = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralDevSecret;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64, SCRYPT_PARAMS).toString('hex');
  return `${salt}:${hash}`;
}

const DUMMY_PASSWORD_HASH = hashPassword(`dummy-${crypto.randomBytes(12).toString('hex')}`);

function verifyPassword(password: string, stored: string): boolean {
  const [salt, originalHex] = stored.split(':');
  if (!salt || !originalHex) return false;
  const candidate = crypto.scryptSync(password, salt, 64, SCRYPT_PARAMS);
  const original = Buffer.from(originalHex, 'hex');
  if (candidate.length !== original.length) return false;
  return crypto.timingSafeEqual(candidate, original);
}

function signToken(payload: TokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getAuthSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getAuthSecret())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    if (typeof parsed.jti !== 'string' || revokedTokens.has(parsed.jti)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

const usersByEmail = new Map<string, StoredUser>();
const revokedTokens = new Map<string, number>();
const loginFailureTracker = new Map<string, { count: number; lockedUntil: number }>();
const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOGIN_LOCKOUT_MS = 5 * 60 * 1000;
const auditLogs: AuditLogEntry[] = [];
let totalAnalysesCount = 0;
let highRiskCount = 0;
let initialized = false;
let disablePersistence = false;

function pruneRevokedTokens(): void {
  const now = Date.now();
  for (const [jti, exp] of revokedTokens.entries()) {
    if (exp <= now) revokedTokens.delete(jti);
  }
}

function revokeTokenById(jti: string, exp: number): void {
  pruneRevokedTokens();
  revokedTokens.set(jti, exp);
  persistAuthState();
}

function checkLoginLockout(email: string): void {
  const rec = loginFailureTracker.get(email);
  if (!rec) return;
  if (rec.lockedUntil > Date.now()) {
    const secs = Math.max(1, Math.ceil((rec.lockedUntil - Date.now()) / 1000));
    throw new Error(`Too many failed sign-in attempts. Please wait ${secs} seconds and try again.`);
  }
  if (rec.lockedUntil > 0 && rec.lockedUntil <= Date.now()) {
    loginFailureTracker.delete(email);
  }
}

function recordFailedLogin(email: string): void {
  const current = loginFailureTracker.get(email) ?? { count: 0, lockedUntil: 0 };
  const nextCount = current.count + 1;
  loginFailureTracker.set(email, {
    count: nextCount,
    lockedUntil: nextCount >= MAX_FAILED_LOGIN_ATTEMPTS ? Date.now() + LOGIN_LOCKOUT_MS : 0,
  });
}

function clearFailedLogin(email: string): void {
  loginFailureTracker.delete(email);
}

function persistAuthState(): void {
  if (disablePersistence) return;
  pruneRevokedTokens();
  saveStoreSnapshot({
    users: Array.from(usersByEmail.values()),
    auditLogs: auditLogs.slice(0, 50),
    revokedTokens: Array.from(revokedTokens.entries()).map(([jti, exp]) => ({ jti, exp })),
    totalAnalysesCount,
    highRiskCount,
  } satisfies PersistedAuthData);
}

function seedDefaultUsers(): void {
  if (initialized) return;
  initialized = true;

  if (process.env.NODE_ENV === 'production') {
    assertProductionSecurityConfig();
  }

  if (!disablePersistence) {
    const snapshot = loadStoreSnapshot<PersistedAuthData>();
    if (snapshot && Array.isArray(snapshot.users)) {
      for (const u of snapshot.users) {
        if (u?.email) {
          usersByEmail.set(u.email.toLowerCase().trim(), {
            ...u,
            tokenVersion: typeof u.tokenVersion === 'number' ? u.tokenVersion : 1,
          });
        }
      }
      if (Array.isArray(snapshot.revokedTokens)) {
        for (const r of snapshot.revokedTokens) {
          if (r?.jti && typeof r.exp === 'number' && r.exp > Date.now()) {
            revokedTokens.set(r.jti, r.exp);
          }
        }
      }
      if (Array.isArray(snapshot.auditLogs)) {
        auditLogs.push(...snapshot.auditLogs.slice(0, 50));
      }
      if (typeof snapshot.totalAnalysesCount === 'number') {
        totalAnalysesCount = snapshot.totalAnalysesCount;
      }
      if (typeof snapshot.highRiskCount === 'number') {
        highRiskCount = snapshot.highRiskCount;
      }
    }
  }

  // Only bootstrap admin when ADMIN_EMAIL and ADMIN_PASSWORD are explicitly configured via environment.
  // Never seed a hardcoded default admin password into production.
  const envAdminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const envAdminPassword = process.env.ADMIN_PASSWORD?.trim();

  if (envAdminEmail && envAdminPassword) {
    const existingAdmin = usersByEmail.get(envAdminEmail);
    usersByEmail.set(envAdminEmail, {
      id: existingAdmin?.id || 'usr-admin-1',
      name: existingAdmin?.name || 'ContractLens Admin',
      email: envAdminEmail,
      passwordHash: hashPassword(envAdminPassword),
      role: 'admin',
      planId: 'agency-monthly',
      creditsRemaining: 999,
      tokenVersion: existingAdmin?.tokenVersion ?? 1,
      createdAt: existingAdmin?.createdAt || new Date().toISOString(),
    });
  }

  persistAuthState();
}

export function resetInitializedStateForReload(): void {
  initialized = false;
  usersByEmail.clear();
  revokedTokens.clear();
  auditLogs.length = 0;
  totalAnalysesCount = 0;
  highRiskCount = 0;
  seedDefaultUsers();
}

function toPublicUser(u: StoredUser): AuthUser {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    planId: u.planId,
    creditsRemaining: u.creditsRemaining,
    createdAt: u.createdAt,
  };
}

export function recordAudit(
  entry: Omit<AuditLogEntry, 'id' | 'timestamp'>,
  isAnalysis = false
): void {
  seedDefaultUsers();
  if (isAnalysis) {
    totalAnalysesCount += 1;
    if (entry.riskLevel === 'High') highRiskCount += 1;
  }
  auditLogs.unshift({
    ...entry,
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
  });
  if (auditLogs.length > 50) {
    auditLogs.length = 50;
  }
  persistAuthState();
}

export function registerNewUser(
  name: unknown,
  email: unknown,
  password: unknown
): { user: AuthUser; token: string } {
  seedDefaultUsers();

  const nameCheck = validateAccountName(name);
  if (!nameCheck.ok) {
    throw new Error(nameCheck.error);
  }
  const emailCheck = validateAuthEmail(email, { forRegistration: true });
  if (!emailCheck.ok) {
    throw new Error(emailCheck.error);
  }
  const passwordCheck = validatePasswordInput(password, { forRegistration: true });
  if (!passwordCheck.ok) {
    throw new Error(passwordCheck.error);
  }

  const cleanName = nameCheck.value;
  const cleanEmail = emailCheck.value;
  const cleanPassword = passwordCheck.value;

  // Anti-enumeration: equalize CPU cost and avoid disclosing whether the email already exists
  if (usersByEmail.has(cleanEmail)) {
    hashPassword(cleanPassword);
    throw new Error(
      'Unable to complete account creation with those details. Please review your input or sign in if you already have an account.'
    );
  }

  const stored: StoredUser = {
    id: `usr-${crypto.randomUUID().slice(0, 8)}`,
    name: cleanName,
    email: cleanEmail,
    passwordHash: hashPassword(cleanPassword),
    role: 'user',
    planId: 'pay-per-doc',
    creditsRemaining: 5,
    tokenVersion: 1,
    createdAt: new Date().toISOString(),
  };
  usersByEmail.set(cleanEmail, stored);

  const token = signToken({
    jti: crypto.randomUUID(),
    sub: stored.id,
    email: stored.email,
    name: stored.name,
    role: stored.role,
    tv: stored.tokenVersion,
    exp: Date.now() + TOKEN_TTL_MS,
  });

  recordAudit({
    userEmail: stored.email,
    userRole: stored.role,
    action: 'REGISTER',
    detail: 'Registered new user account',
  });

  return { user: toPublicUser(stored), token };
}

export function authenticateUser(
  email: unknown,
  password: unknown
): { user: AuthUser; token: string } {
  seedDefaultUsers();

  const emailCheck = validateAuthEmail(email, { forRegistration: false });
  if (!emailCheck.ok) {
    throw new Error(emailCheck.error);
  }
  const passwordCheck = validatePasswordInput(password, { forRegistration: false });
  if (!passwordCheck.ok) {
    throw new Error('Please enter a valid password (at least 6 characters).');
  }

  const cleanEmail = emailCheck.value;
  const cleanPassword = passwordCheck.value;

  checkLoginLockout(cleanEmail);

  const stored = usersByEmail.get(cleanEmail);
  if (!stored) {
    verifyPassword(cleanPassword, DUMMY_PASSWORD_HASH);
    recordFailedLogin(cleanEmail);
    throw new Error('Invalid email or password.');
  }
  if (!verifyPassword(cleanPassword, stored.passwordHash)) {
    recordFailedLogin(cleanEmail);
    throw new Error('Invalid email or password.');
  }

  clearFailedLogin(cleanEmail);

  const token = signToken({
    jti: crypto.randomUUID(),
    sub: stored.id,
    email: stored.email,
    name: stored.name,
    role: stored.role,
    tv: stored.tokenVersion,
    exp: Date.now() + TOKEN_TTL_MS,
  });

  recordAudit({
    userEmail: stored.email,
    userRole: stored.role,
    action: 'LOGIN',
    detail: `Signed in as ${stored.role}`,
  });

  return { user: toPublicUser(stored), token };
}

export function changeUserPassword(
  email: string,
  currentPassword: unknown,
  newPassword: unknown,
  currentTokenPayload?: TokenPayload
): void {
  seedDefaultUsers();
  const cleanEmail = email.toLowerCase().trim();
  const stored = usersByEmail.get(cleanEmail);
  if (
    !stored ||
    typeof currentPassword !== 'string' ||
    !verifyPassword(currentPassword, stored.passwordHash)
  ) {
    throw new Error('Current password is incorrect.');
  }
  const newCheck = validatePasswordInput(newPassword, { forRegistration: true });
  if (!newCheck.ok) {
    throw new Error(newCheck.error);
  }
  stored.passwordHash = hashPassword(newCheck.value);
  // Invalidate every active session for this account across all devices
  stored.tokenVersion = (stored.tokenVersion ?? 1) + 1;
  if (currentTokenPayload?.jti) {
    revokedTokens.set(currentTokenPayload.jti, currentTokenPayload.exp);
  }
  persistAuthState();
}

export function signGenericPayload(data: Record<string, unknown>): string {
  const encoded = Buffer.from(JSON.stringify(data), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getAuthSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyGenericPayload<T>(token: string): T | null {
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getAuthSecret())
    .update(encoded)
    .digest('base64url');
  const sBuf = Buffer.from(sig);
  const eBuf = Buffer.from(expectedSig);
  if (sBuf.length !== eBuf.length || !crypto.timingSafeEqual(sBuf, eBuf)) {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

export function getCookieValue(req: Request, name: string): string | null {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  for (const chunk of cookieHeader.split(';')) {
    const [k, ...rest] = chunk.trim().split('=');
    if (k === name) {
      return decodeURIComponent(rest.join('='));
    }
  }
  return null;
}

function isCookieSecureContext(req: Request): boolean {
  const protoHeader = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  if (req.secure || protoHeader === 'https') return true;
  if (process.env.NODE_ENV === 'production') {
    const host = (req.hostname || '').toLowerCase();
    return host !== 'localhost' && host !== '127.0.0.1';
  }
  return false;
}

export function ensureCsrfCookie(res: Response, req: Request): string {
  const existing = getCookieValue(req, CSRF_COOKIE_NAME);
  if (existing && existing.length >= 24) {
    return existing;
  }
  const csrfToken = crypto.randomBytes(24).toString('hex');
  const isSecure = isCookieSecureContext(req);
  const parts = [
    `${CSRF_COOKIE_NAME}=${encodeURIComponent(csrfToken)}`,
    'Path=/',
    'SameSite=Lax',
    `Max-Age=${Math.floor(TOKEN_TTL_MS / 1000)}`,
  ];
  if (isSecure) {
    parts.push('Secure');
  }
  res.append('Set-Cookie', parts.join('; '));
  return csrfToken;
}

export function setSessionCookie(res: Response, req: Request, token: string): void {
  const isSecure = isCookieSecureContext(req);
  const csrfToken = crypto.randomBytes(24).toString('hex');
  const maxAge = Math.floor(TOKEN_TTL_MS / 1000);

  const sessionParts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ];
  const csrfParts = [
    `${CSRF_COOKIE_NAME}=${encodeURIComponent(csrfToken)}`,
    'Path=/',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ];
  if (isSecure) {
    sessionParts.push('Secure');
    csrfParts.push('Secure');
  }

  res.setHeader('Set-Cookie', [sessionParts.join('; '), csrfParts.join('; ')]);
}

export function clearSessionCookie(res: Response): void {
  res.setHeader('Set-Cookie', [
    `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
    `${CSRF_COOKIE_NAME}=; Path=/; SameSite=Lax; Max-Age=0`,
  ]);
}

export function revokeRequestSession(req: AuthenticatedRequest, res: Response): void {
  const token = extractToken(req);
  if (token) {
    const payload = verifyToken(token);
    if (payload?.jti) {
      revokeTokenById(payload.jti, payload.exp);
    }
  }
  clearSessionCookie(res);
}

/**
 * Enforces Double-Submit Cookie CSRF protection on state-changing requests
 * that rely on cookies (and validates same-origin headers on auth POSTs).
 */
export function verifyCsrfProtection(
  allowedOrigins: Set<string>
): (req: Request, res: Response, next: NextFunction) => void {
  return (req: Request, res: Response, next: NextFunction): void => {
    const method = req.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
      return next();
    }
    // Stripe webhooks authenticate via HMAC Stripe-Signature header
    if (req.path === '/api/billing/webhook') {
      return next();
    }

    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    if (originHeader) {
      const host = req.headers.host ? `${req.protocol}://${req.headers.host}` : '';
      const forwardedHost = req.headers['x-forwarded-host']
        ? `${String(req.headers['x-forwarded-proto'] || req.protocol).split(',')[0].trim()}://${String(req.headers['x-forwarded-host']).split(',')[0].trim()}`
        : '';
      const isTrustedOrigin =
        originHeader === host ||
        (forwardedHost && originHeader === forwardedHost) ||
        allowedOrigins.has(originHeader);
      if (!isTrustedOrigin) {
        res.status(403).json({ error: 'Cross-site state-changing request rejected.' });
        return;
      }
    }

    const hasSessionCookie = Boolean(getCookieValue(req, COOKIE_NAME));
    const hasBearerHeader = Boolean(
      typeof req.headers.authorization === 'string' &&
        req.headers.authorization.startsWith('Bearer ')
    );

    // Cookie-authenticated mutations must provide matching X-CSRF-Token matching cl_csrf cookie
    if (hasSessionCookie && !hasBearerHeader) {
      const csrfCookie = getCookieValue(req, CSRF_COOKIE_NAME) || '';
      const csrfHeader = String(req.headers['x-csrf-token'] || '');
      const a = Buffer.from(csrfCookie);
      const b = Buffer.from(csrfHeader);
      if (a.length < 16 || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(403).json({
          error: 'Invalid or missing CSRF token. Refresh the page and try again.',
        });
        return;
      }
    }

    next();
  };
}

export function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return getCookieValue(req, COOKIE_NAME);
}

export async function attachUser(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = extractToken(req);
    if (!token) {
      return next();
    }

    if (isSupabaseConfigured()) {
      const sbUser = await sbGetUserFromToken(token);
      if (sbUser) {
        req.user = sbUser;
        req.rawAuthToken = token;
      }
      return next();
    }

    seedDefaultUsers();
    const payload = verifyToken(token);
    if (!payload || !payload.email) {
      return next();
    }

    const emailCheck = validateAuthEmail(payload.email, { forRegistration: false });
    if (!emailCheck.ok) {
      return next();
    }
    const normalizedEmail = emailCheck.value;
    const configuredAdminEmail = (process.env.ADMIN_EMAIL?.trim() || '').toLowerCase();

    let stored = usersByEmail.get(normalizedEmail);
    if (stored) {
      if ((stored.tokenVersion ?? 1) !== payload.tv) {
        return next(); // Session invalidated by password change
      }
    } else {
      const safeRole: UserRole =
        configuredAdminEmail && normalizedEmail === configuredAdminEmail ? 'admin' : 'user';
      const nameCheck = validateAccountName(payload.name);
      const safeName = nameCheck.ok ? nameCheck.value : normalizedEmail.split('@')[0];

      stored = {
        id:
          typeof payload.sub === 'string' && payload.sub.startsWith('usr-')
            ? payload.sub
            : `usr-${crypto.randomUUID().slice(0, 8)}`,
        name: safeName,
        email: normalizedEmail,
        passwordHash: '',
        role: safeRole,
        planId: safeRole === 'admin' ? 'agency-monthly' : 'pay-per-doc',
        creditsRemaining: safeRole === 'admin' ? 999 : 5,
        tokenVersion: typeof payload.tv === 'number' ? payload.tv : 1,
        createdAt: new Date().toISOString(),
      };
      usersByEmail.set(normalizedEmail, stored);
    }
    req.authTokenPayload = payload;
    req.rawAuthToken = token;
    req.user = toPublicUser(stored);
    next();
  } catch {
    next();
  }
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
    return;
  }
  next();
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privileges required.' });
    return;
  }
  next();
}

export function getAllUsersForAdmin(): AuthUser[] {
  seedDefaultUsers();
  return Array.from(usersByEmail.values()).map(toPublicUser);
}

export function updateUserCreditsByAdmin(
  userId: string,
  updates: { creditsRemaining?: number; planId?: BillingPlanId }
): AuthUser {
  seedDefaultUsers();
  const target = Array.from(usersByEmail.values()).find((u) => u.id === userId);
  if (!target) {
    throw new Error('User not found.');
  }
  if (
    typeof updates.creditsRemaining === 'number' &&
    Number.isFinite(updates.creditsRemaining) &&
    updates.creditsRemaining >= 0
  ) {
    target.creditsRemaining = Math.floor(updates.creditsRemaining);
  }
  if (updates.planId && ['pay-per-doc', 'pro-monthly', 'agency-monthly'].includes(updates.planId)) {
    target.planId = updates.planId;
  }
  persistAuthState();
  return toPublicUser(target);
}

export function syncUserBillingRecord(
  email: string,
  planId: BillingPlanId,
  creditsRemaining: number
): void {
  seedDefaultUsers();
  const stored = usersByEmail.get(email.toLowerCase().trim());
  if (stored) {
    stored.planId = planId;
    stored.creditsRemaining = creditsRemaining;
    persistAuthState();
  }
}

export function getAdminMetrics() {
  seedDefaultUsers();
  const users = getAllUsersForAdmin();
  return {
    totalUsers: users.length,
    adminUsers: users.filter((u) => u.role === 'admin').length,
    totalAnalyses: totalAnalysesCount,
    highRiskCount,
    recentActivity: [...auditLogs],
  };
}

export function resetAuthForTests(): void {
  disablePersistence = true;
  initialized = false;
  usersByEmail.clear();
  revokedTokens.clear();
  loginFailureTracker.clear();
  auditLogs.length = 0;
  totalAnalysesCount = 0;
  highRiskCount = 0;
  seedDefaultUsers();
}
