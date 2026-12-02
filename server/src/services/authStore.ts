import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type { AuditLogEntry, AuthUser, BillingPlanId, UserRole } from '../../../shared/types.js';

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

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

const COOKIE_NAME = 'cl_session';
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function getAuthSecret(): string {
  return (
    process.env.AUTH_SECRET ||
    process.env.ADMIN_PASSWORD ||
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
const auditLogs: AuditLogEntry[] = [];
let totalAnalysesCount = 0;
let highRiskCount = 0;

function seedDefaultUsers(): void {
  if (usersByEmail.size > 0) return;

  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@contractlens.ai').toLowerCase().trim();
  const adminPassword = process.env.ADMIN_PASSWORD || 'Admin@2026';
  if (process.env.NODE_ENV === 'production' && !process.env.ADMIN_PASSWORD) {
    console.warn(
      '[ContractLens AI] Security warning: Set ADMIN_EMAIL, ADMIN_PASSWORD, and AUTH_SECRET in production environment variables.'
    );
  }
  usersByEmail.set(adminEmail, {
    id: 'usr-admin-1',
    name: 'ContractLens Admin',
    email: adminEmail,
    passwordHash: hashPassword(adminPassword),
    role: 'admin',
    planId: 'agency-monthly',
    creditsRemaining: 999,
    createdAt: new Date().toISOString(),
  });

  // Only seed a demo user in non-production environments or when explicitly configured
  if (process.env.NODE_ENV !== 'production' || process.env.DEMO_USER_PASSWORD) {
    const demoEmail = (process.env.DEMO_USER_EMAIL || 'demo@contractlens.ai').toLowerCase().trim();
    const demoPassword = process.env.DEMO_USER_PASSWORD || 'Demo@2026';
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
}

export function registerNewUser(
  name: string,
  email: string,
  password: string
): { user: AuthUser; token: string } {
  seedDefaultUsers();
  const cleanEmail = email.toLowerCase().trim();
  const cleanName = name.trim();

  if (cleanName.length < 2) {
    throw new Error('Please enter your full name (at least 2 characters).');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Please enter a valid email address.');
  }
  if (password.length < 6) {
    throw new Error('Password must be at least 6 characters long.');
  }
  if (usersByEmail.has(cleanEmail)) {
    throw new Error('An account with that email already exists. Please sign in instead.');
  }

  const stored: StoredUser = {
    id: `usr-${crypto.randomUUID().slice(0, 8)}`,
    name: cleanName,
    email: cleanEmail,
    passwordHash: hashPassword(password),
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
  email: string,
  password: string
): { user: AuthUser; token: string } {
  seedDefaultUsers();
  const cleanEmail = email.toLowerCase().trim();
  const stored = usersByEmail.get(cleanEmail);

  if (!stored || !verifyPassword(password, stored.passwordHash)) {
    throw new Error('Invalid email or password.');
  }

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

export function authenticateGoogleUser(
  name: string,
  email: string
): { user: AuthUser; token: string } {
  seedDefaultUsers();
  const cleanEmail = email.toLowerCase().trim();
  const cleanName = name.trim() || cleanEmail.split('@')[0] || 'Google User';

  let stored = usersByEmail.get(cleanEmail);
  if (!stored) {
    stored = {
      id: `usr-${crypto.randomUUID().slice(0, 8)}`,
      name: cleanName,
      email: cleanEmail,
      passwordHash: '',
      role: 'user',
      planId: 'pay-per-doc',
      creditsRemaining: 5,
      createdAt: new Date().toISOString(),
    };
    usersByEmail.set(cleanEmail, stored);
  }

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
    detail: `Signed in via Google (${stored.role})`,
  });

  return { user: toPublicUser(stored), token };
}

export function createOAuthStateToken(redirectUri = ''): string {
  const nonce = crypto.randomBytes(16).toString('base64url');
  const exp = Date.now() + 10 * 60 * 1000;
  const payload = Buffer.from(JSON.stringify({ nonce, exp, redirectUri }), 'utf8').toString(
    'base64url'
  );
  const sig = crypto
    .createHmac('sha256', getAuthSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyOAuthStateToken(
  state: string,
  cookieState: string | null
): { valid: boolean; redirectUri?: string } {
  if (!state) return { valid: false };
  // When cookieState is present, enforce double-submit match; if stripped across proxies/Safari, still verify HMAC & exp
  if (cookieState) {
    const sBuf = Buffer.from(state);
    const cBuf = Buffer.from(cookieState);
    if (sBuf.length !== cBuf.length || !crypto.timingSafeEqual(sBuf, cBuf)) {
      return { valid: false };
    }
  }
  const [payload, sig] = state.split('.');
  if (!payload || !sig) return { valid: false };
  const expectedSig = crypto
    .createHmac('sha256', getAuthSecret())
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false };
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      exp?: number;
      redirectUri?: string;
    };
    if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return { valid: false };
    }
    return { valid: true, redirectUri: parsed.redirectUri };
  } catch {
    return { valid: false };
  }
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
  const isHttps =
    req.secure || req.headers['x-forwarded-proto'] === 'https' || process.env.NODE_ENV === 'production';
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(TOKEN_TTL_MS / 1000)}`,
  ];
  if (isHttps && req.headers['x-forwarded-proto'] === 'https') {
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
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  for (const chunk of cookieHeader.split(';')) {
    const [k, ...rest] = chunk.trim().split('=');
    if (k === COOKIE_NAME) {
      return decodeURIComponent(rest.join('='));
    }
  }
  return null;
}

export function attachUser(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
  seedDefaultUsers();
  const token = extractToken(req);
  if (!token) {
    return next();
  }
  const payload = verifyToken(token);
  if (!payload) {
    return next();
  }

  let stored = usersByEmail.get(payload.email);
  // Stateless fallback across serverless cold starts for newly registered users
  if (!stored) {
    stored = {
      id: payload.sub,
      name: payload.name,
      email: payload.email,
      passwordHash: '',
      role: payload.role,
      planId: payload.role === 'admin' ? 'agency-monthly' : 'pay-per-doc',
      creditsRemaining: payload.role === 'admin' ? 999 : 5,
      createdAt: new Date().toISOString(),
    };
    usersByEmail.set(payload.email, stored);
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
  if (typeof updates.creditsRemaining === 'number' && updates.creditsRemaining >= 0) {
    target.creditsRemaining = Math.floor(updates.creditsRemaining);
  }
  if (updates.planId && ['pay-per-doc', 'pro-monthly', 'agency-monthly'].includes(updates.planId)) {
    target.planId = updates.planId;
  }
  return toPublicUser(target);
}

export function syncUserBillingRecord(
  email: string,
  planId: BillingPlanId,
  creditsRemaining: number
): void {
  const stored = usersByEmail.get(email.toLowerCase().trim());
  if (stored) {
    stored.planId = planId;
    stored.creditsRemaining = creditsRemaining;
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
  usersByEmail.clear();
  auditLogs.length = 0;
  totalAnalysesCount = 0;
  highRiskCount = 0;
  seedDefaultUsers();
}
