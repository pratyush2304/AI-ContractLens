import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import {
  validateAccountName,
  validateAuthEmail,
  validatePasswordInput,
} from '../../../shared/authValidation.js';
import type { AuditLogEntry, AuthUser, BillingPlanId, UserRole } from '../../../shared/types.js';
import { loadStoreSnapshot, saveStoreSnapshot } from './persistence.js';

interface StoredUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  planId: BillingPlanId;
  creditsRemaining: number;
  createdAt: string;
}

interface TokenPayload {
  sub: string;
  email: string;
  name: string;
  role: UserRole;
  exp: number;
}

interface PersistedAuthData {
  users: StoredUser[];
  auditLogs: AuditLogEntry[];
  totalAnalysesCount: number;
  highRiskCount: number;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

const COOKIE_NAME = 'cl_session';
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function getAuthSecret(): string {
  return (
    process.env.AUTH_SECRET?.trim() ||
    process.env.ADMIN_PASSWORD?.trim() ||
    'contractlens-dev-signing-secret-2026'
  );
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, originalHex] = stored.split(':');
  if (!salt || !originalHex) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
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
    return parsed;
  } catch {
    return null;
  }
}

const usersByEmail = new Map<string, StoredUser>();
const loginFailureTracker = new Map<string, { count: number; lockedUntil: number }>();
const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOGIN_LOCKOUT_MS = 5 * 60 * 1000;
const auditLogs: AuditLogEntry[] = [];
let totalAnalysesCount = 0;
let highRiskCount = 0;
let initialized = false;
let disablePersistence = false;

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
  saveStoreSnapshot({
    users: Array.from(usersByEmail.values()),
    auditLogs: auditLogs.slice(0, 50),
    totalAnalysesCount,
    highRiskCount,
  } satisfies PersistedAuthData);
}

function seedDefaultUsers(): void {
  if (initialized) return;
  initialized = true;

  if (!disablePersistence) {
    const snapshot = loadStoreSnapshot<PersistedAuthData>();
    if (snapshot && Array.isArray(snapshot.users)) {
      for (const u of snapshot.users) {
        if (u?.email) usersByEmail.set(u.email.toLowerCase().trim(), u);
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

  const adminEmail = (process.env.ADMIN_EMAIL?.trim() || 'admin@contractlens.ai').toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD?.trim() || 'Admin@2026';
  if (process.env.NODE_ENV === 'production' && !process.env.ADMIN_PASSWORD?.trim()) {
    console.warn(
      '[ContractLens AI] Security warning: Set ADMIN_EMAIL, ADMIN_PASSWORD, and AUTH_SECRET in production environment variables.'
    );
  }

  // Always keep admin account synced with current environment credentials
  const existingAdmin = usersByEmail.get(adminEmail);
  usersByEmail.set(adminEmail, {
    id: existingAdmin?.id || 'usr-admin-1',
    name: existingAdmin?.name || 'ContractLens Admin',
    email: adminEmail,
    passwordHash: hashPassword(adminPassword),
    role: 'admin',
    planId: 'agency-monthly',
    creditsRemaining: 999,
    createdAt: existingAdmin?.createdAt || new Date().toISOString(),
  });

  if (process.env.NODE_ENV !== 'production' || process.env.DEMO_USER_PASSWORD?.trim()) {
    const demoEmail = (process.env.DEMO_USER_EMAIL?.trim() || 'demo@contractlens.ai').toLowerCase();
    const demoPassword = process.env.DEMO_USER_PASSWORD?.trim() || 'Demo@2026';
    if (!usersByEmail.has(demoEmail)) {
      usersByEmail.set(demoEmail, {
        id: 'usr-demo-1',
        name: 'Alex Freelancer',
        email: demoEmail,
        passwordHash: hashPassword(demoPassword),
        role: 'user',
        planId: 'pay-per-doc',
        creditsRemaining: 5,
        createdAt: new Date().toISOString(),
      });
    }
  }

  persistAuthState();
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

  if (usersByEmail.has(cleanEmail)) {
    throw new Error('An account with that email already exists. Please sign in instead.');
  }

  const stored: StoredUser = {
    id: `usr-${crypto.randomUUID().slice(0, 8)}`,
    name: cleanName,
    email: cleanEmail,
    passwordHash: hashPassword(cleanPassword),
    role: 'user',
    planId: 'pay-per-doc',
    creditsRemaining: 5,
    createdAt: new Date().toISOString(),
  };
  usersByEmail.set(cleanEmail, stored);

  const token = signToken({
    sub: stored.id,
    email: stored.email,
    name: stored.name,
    role: stored.role,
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
  if (!stored || !verifyPassword(cleanPassword, stored.passwordHash)) {
    recordFailedLogin(cleanEmail);
    throw new Error('Invalid email or password.');
  }

  clearFailedLogin(cleanEmail);

  const token = signToken({
    sub: stored.id,
    email: stored.email,
    name: stored.name,
    role: stored.role,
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
  newPassword: unknown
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

export function setSessionCookie(res: Response, req: Request, token: string): void {
  const protoHeader = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const isHttps = req.secure || protoHeader === 'https';
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(TOKEN_TTL_MS / 1000)}`,
  ];
  if (isHttps) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res: Response): void {
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return getCookieValue(req, COOKIE_NAME);
}

export function attachUser(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
  seedDefaultUsers();
  const token = extractToken(req);
  if (!token) {
    return next();
  }
  const payload = verifyToken(token);
  if (!payload || !payload.email) {
    return next();
  }

  const emailCheck = validateAuthEmail(payload.email, { forRegistration: false });
  if (!emailCheck.ok) {
    return next();
  }
  const normalizedEmail = emailCheck.value;
  const configuredAdminEmail = (
    process.env.ADMIN_EMAIL?.trim() || 'admin@contractlens.ai'
  ).toLowerCase();

  let stored = usersByEmail.get(normalizedEmail);
  // Stateless fallback across serverless cold starts for valid signed tokens
  if (!stored) {
    const safeRole: UserRole = normalizedEmail === configuredAdminEmail ? 'admin' : 'user';
    const nameCheck = validateAccountName(payload.name);
    const safeName = nameCheck.ok ? nameCheck.value : normalizedEmail.split('@')[0];

    stored = {
      id: typeof payload.sub === 'string' && payload.sub.startsWith('usr-') ? payload.sub : `usr-${crypto.randomUUID().slice(0, 8)}`,
      name: safeName,
      email: normalizedEmail,
      passwordHash: '',
      role: safeRole,
      planId: safeRole === 'admin' ? 'agency-monthly' : 'pay-per-doc',
      creditsRemaining: safeRole === 'admin' ? 999 : 5,
      createdAt: new Date().toISOString(),
    };
    usersByEmail.set(normalizedEmail, stored);
  }
  req.user = toPublicUser(stored);
  next();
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
  loginFailureTracker.clear();
  auditLogs.length = 0;
  totalAnalysesCount = 0;
  highRiskCount = 0;
  seedDefaultUsers();
}
