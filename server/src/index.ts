import cors from 'cors';
import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  AnalysisPerspective,
  BillingPlanId,
  ContractAnalysis,
  ExtractionMethod,
  LLMProviderName,
} from '../../shared/types.js';
import { isProviderAllowedForPlan } from '../../shared/providerPolicy.js';
import { SAMPLE_CONTRACTS } from './data/sampleContracts.js';
import {
  assertProductionSecurityConfig,
  attachUser,
  authenticateUser,
  changeUserPassword,
  clearSessionCookie,
  ensureCsrfCookie,
  extractToken,
  getAdminMetrics,
  getAllUsersForAdmin,
  recordAudit,
  registerNewUser,
  requireAdmin,
  requireAuth,
  revokeRequestSession,
  setSessionCookie,
  updateUserCreditsByAdmin,
  verifyCsrfProtection,
  type AuthenticatedRequest,
} from './services/authStore.js';
import {
  completeSandboxOrder,
  createSandboxCheckoutOrder,
  getBillingState,
  PAID_PLAN_CATALOG,
  redeemPurchaseForUser,
  refundReservedAnalysisCredit,
  reserveAnalysisCredit,
  setExactBillingForUser,
  verifySandboxOrderToken,
  verifyStripeWebhookSignature,
  type PaidPlanId,
} from './services/billingStore.js';
import { normalizeContractText, parseUploadedContract } from './services/documentParser.js';
import { analyzeContractHeuristically } from './services/heuristicAnalyzer.js';
import {
  clearUserHistory,
  deleteUserHistoryItem,
  getUserHistoryItem,
  listUserHistory,
  saveAnalysisToHistory,
} from './services/historyStore.js';
import { analyzeContract, getProviderStatus } from './services/llmAnalyzer.js';
import { hydrateRemoteStore, isDurablePersistenceConfigured } from './services/persistence.js';
import { createIpRateLimitMiddleware } from './services/rateLimiter.js';
import {
  sbAuthenticateUser,
  sbChangePassword,
  sbClearUserHistory,
  sbDeleteUserHistoryItem,
  sbGetAdminOverview,
  sbGetBillingState,
  sbGetUserHistoryItem,
  sbListUserHistory,
  sbLogoutToken,
  sbRecordAudit,
  sbRedeemPurchaseForUser,
  sbRefundAnalysisCredit,
  sbRegisterUser,
  sbReserveAnalysisCredit,
  sbSaveAnalysisToHistory,
  sbUpdateUserCreditsByAdmin,
} from './services/supabaseBackend.js';
import { isSupabaseConfigured } from './services/supabaseClient.js';
import { compareContractVersions } from './services/versionComparer.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

interface CachedAnalysisEntry {
  analysis: ContractAnalysis;
  expiresAt: number;
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 80;
const analysisCache = new Map<string, CachedAnalysisEntry>();
const inFlightAnalyses = new Map<string, Promise<ContractAnalysis>>();

function parsePerspective(raw: unknown): AnalysisPerspective {
  if (raw === 'freelancer' || raw === 'buyer' || raw === 'agency' || raw === 'general') {
    return raw;
  }
  return 'general';
}

function normalizeRequestedProvider(raw: unknown): LLMProviderName {
  if (
    raw === 'auto' ||
    raw === 'heuristic-demo' ||
    raw === 'openai' ||
    raw === 'gemini' ||
    raw === 'anthropic'
  ) {
    return raw;
  }
  return 'auto';
}

function buildDedupKey(
  userEmail: string,
  provider: string,
  model: string,
  perspective: AnalysisPerspective,
  text: string
): string {
  return crypto
    .createHash('sha256')
    .update(`${userEmail}|${provider}|${model}|${perspective}|${text}`)
    .digest('hex');
}

function getOriginBase(req: Request): string {
  const protoHeader = req.headers['x-forwarded-proto'];
  const proto =
    typeof protoHeader === 'string' && protoHeader.length > 0
      ? protoHeader.split(',')[0].trim()
      : req.protocol || 'http';
  const rawHost = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3001';
  const host = (Array.isArray(rawHost) ? rawHost[0] : rawHost).split(',')[0].trim();
  return `${proto}://${host}`;
}

async function runDeduplicatedAnalysis(params: {
  userId: string;
  userEmail: string;
  isAdmin: boolean;
  text: string;
  documentName: string;
  fileType: ContractAnalysis['fileType'];
  extractionMethod: ExtractionMethod;
  perspective: AnalysisPerspective;
  provider?: LLMProviderName;
  model?: string;
  wasTruncated?: boolean;
}) {
  const useSupabase = isSupabaseConfigured();
  const dedupKey = buildDedupKey(
    params.userEmail,
    params.provider || 'auto',
    params.model || '',
    params.perspective,
    params.text
  );

  const cached = analysisCache.get(dedupKey);
  if (cached && cached.expiresAt > Date.now()) {
    // Refund the pre-reserved credit since this duplicate cached hit is served free
    const billing = useSupabase
      ? await sbRefundAnalysisCredit(params.userId, params.isAdmin)
      : refundReservedAnalysisCredit(params.userEmail, params.isAdmin);
    return {
      analysis: { ...cached.analysis, deduplicated: true },
      billing,
      wasCached: true,
    };
  }

  let promise = inFlightAnalyses.get(dedupKey);
  const isLeader = !promise;

  if (!promise) {
    promise = analyzeContract(params.text, params.documentName, params.fileType, {
      preferredProvider: params.provider,
      overrideModel: params.model,
      wasTruncated: params.wasTruncated,
    }).then((res) => ({
      ...res,
      extractionMethod: params.extractionMethod,
      perspective: params.perspective,
    }));
    inFlightAnalyses.set(dedupKey, promise);
  }

  try {
    const analysis = await promise;
    if (isLeader) {
      if (analysisCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = analysisCache.keys().next().value;
        if (oldestKey) analysisCache.delete(oldestKey);
      }
      analysisCache.set(dedupKey, { analysis, expiresAt: Date.now() + CACHE_TTL_MS });
      if (useSupabase) {
        await sbSaveAnalysisToHistory(params.userId, params.userEmail, analysis);
        return {
          analysis,
          billing: await sbGetBillingState(params.userId),
          wasCached: false,
        };
      }
      saveAnalysisToHistory(params.userEmail, analysis);
      return {
        analysis,
        billing: getBillingState(params.userEmail, params.isAdmin),
        wasCached: false,
      };
    }

    const billing = useSupabase
      ? await sbRefundAnalysisCredit(params.userId, params.isAdmin)
      : refundReservedAnalysisCredit(params.userEmail, params.isAdmin);
    return {
      analysis: { ...analysis, deduplicated: true },
      billing,
      wasCached: true,
    };
  } finally {
    if (isLeader) {
      inFlightAnalyses.delete(dedupKey);
    }
  }
}

export function resetAnalysisCacheForTests(): void {
  analysisCache.clear();
  inFlightAnalyses.clear();
}

export function buildAllowedOrigins(): Set<string> {
  const set = new Set<string>();
  const envList = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const origin of envList) {
    set.add(origin);
  }
  for (const vercelHost of [
    process.env.VERCEL_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    process.env.VERCEL_BRANCH_URL,
  ]) {
    const cleaned = vercelHost?.trim();
    if (cleaned) {
      set.add(cleaned.startsWith('http') ? cleaned : `https://${cleaned}`);
    }
  }
  if (process.env.NODE_ENV !== 'production') {
    set.add('http://localhost:5173');
    set.add('http://127.0.0.1:5173');
    set.add('http://localhost:3001');
    set.add('http://127.0.0.1:3001');
  } else {
    // Allow local standalone npm start access explicitly when running on localhost
    set.add('http://localhost:3001');
    set.add('http://127.0.0.1:3001');
  }
  return set;
}

export function createApp() {
  assertProductionSecurityConfig();
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const allowedOrigins = buildAllowedOrigins();

  // Security headers across both Express and Vercel routes
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'"
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (req.secure || process.env.NODE_ENV === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Strict CORS allowlist (never reflect arbitrary untrusted origins with credentials)
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          return callback(null, true);
        }
        if (allowedOrigins.has(origin)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
    })
  );

  // Lazy one-time serverless KV hydration if UPSTASH_REDIS_REST_URL / KV_REST_API_URL is configured (skipped when using Supabase Postgres)
  let hydrationPromise: Promise<void> | null = null;
  app.use((_req: Request, _res: Response, next: NextFunction) => {
    if (isSupabaseConfigured()) {
      return next();
    }
    if (!hydrationPromise) {
      hydrationPromise = hydrateRemoteStore([
        'contractlens-store.json',
        'contractlens-billing.json',
        'contractlens-history.json',
      ]);
    }
    hydrationPromise.then(() => next(), () => next());
  });

  // Stripe Webhook (raw body required BEFORE express.json for HMAC signature verification)
  app.post(
    '/api/billing/webhook',
    express.raw({ type: 'application/json', limit: '512kb' }),
    async (req: Request, res: Response) => {
      try {
        const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim() || '';
        if (!webhookSecret) {
          return res.status(400).json({ error: 'Stripe webhook secret is not configured.' });
        }
        const sigHeader = String(req.headers['stripe-signature'] || '');
        const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
        if (!verifyStripeWebhookSignature(rawBody, sigHeader, webhookSecret)) {
          return res.status(400).json({ error: 'Invalid Stripe webhook signature.' });
        }

        const event = JSON.parse(rawBody.toString('utf8')) as {
          type?: string;
          data?: {
            object?: {
              id?: string;
              payment_status?: string;
              customer_email?: string;
              metadata?: { planId?: string; userEmail?: string };
            };
          };
        };

        if (event.type === 'checkout.session.completed') {
          const session = event.data?.object;
          const metaPlan = session?.metadata?.planId;
          const userEmail = (session?.metadata?.userEmail || session?.customer_email || '').trim();
          if (
            session?.id &&
            session.payment_status === 'paid' &&
            userEmail &&
            (metaPlan === 'pro-monthly' || metaPlan === 'agency-monthly')
          ) {
            try {
              if (isSupabaseConfigured()) {
                await sbRedeemPurchaseForUser(userEmail, metaPlan, `stripe_${session.id}`);
                await sbRecordAudit({
                  userEmail,
                  userRole: 'user',
                  action: 'PURCHASE_PLAN',
                  detail: `Confirmed ${PAID_PLAN_CATALOG[metaPlan].name} via Stripe webhook`,
                });
              } else {
                redeemPurchaseForUser(userEmail, metaPlan, `stripe_${session.id}`);
                recordAudit({
                  userEmail,
                  userRole: 'user',
                  action: 'PURCHASE_PLAN',
                  detail: `Confirmed ${PAID_PLAN_CATALOG[metaPlan].name} via Stripe webhook`,
                });
              }
            } catch {
              // Ignore idempotent duplicate webhook deliveries gracefully
            }
          }
        }
        return res.json({ received: true });
      } catch {
        return res.status(400).json({ error: 'Invalid webhook payload.' });
      }
    }
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(attachUser);
  app.use(verifyCsrfProtection(allowedOrigins));

  const loginRateLimit = createIpRateLimitMiddleware({
    namespace: 'auth-login',
    maxRequests: 15,
    windowMs: 15 * 60 * 1000,
    message: 'Too many sign-in attempts from this network. Please wait before trying again.',
  });

  const registerRateLimit = createIpRateLimitMiddleware({
    namespace: 'auth-register',
    maxRequests: 10,
    windowMs: 15 * 60 * 1000,
    message: 'Too many account creation attempts from this network. Please wait before trying again.',
  });

  const aiRateLimit = createIpRateLimitMiddleware({
    namespace: 'ai-analyze',
    maxRequests: 25,
    windowMs: 15 * 60 * 1000,
    keyFn: (req) => (req as AuthenticatedRequest).user?.email || req.ip || 'unknown',
    message: 'Analysis rate limit reached. Please wait a moment before analyzing more contracts.',
  });

  const utilityAiRateLimit = createIpRateLimitMiddleware({
    namespace: 'ai-utility',
    maxRequests: 40,
    windowMs: 15 * 60 * 1000,
    keyFn: (req) => (req as AuthenticatedRequest).user?.email || req.ip || 'unknown',
    message: 'Screening/comparison rate limit reached. Please wait a moment and retry.',
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    const useSupabase = isSupabaseConfigured();
    res.json({
      ok: true,
      service: 'contractlens-ai',
      durablePersistence: useSupabase || isDurablePersistenceConfigured(),
      backend: useSupabase ? 'supabase' : 'local',
      timestamp: new Date().toISOString(),
    });
  });

  // --- Auth Endpoints ---

  app.get('/api/auth/providers', (_req: Request, res: Response) => {
    res.json({
      stripeEnabled: Boolean(process.env.STRIPE_SECRET_KEY?.trim()),
      supabaseEnabled: isSupabaseConfigured(),
    });
  });

  app.get('/api/auth/me', (req: AuthenticatedRequest, res: Response) => {
    ensureCsrfCookie(res, req);
    res.json({ user: req.user ?? null });
  });

  app.post('/api/auth/register', registerRateLimit, async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        name?: unknown;
        email?: unknown;
        password?: unknown;
      };
      if (isSupabaseConfigured()) {
        const { user, token, billing } = await sbRegisterUser(
          body.name ?? '',
          body.email ?? '',
          body.password ?? ''
        );
        setSessionCookie(res, req, token);
        return res.status(201).json({ user, token, billing });
      }
      const { user, token } = registerNewUser(body.name ?? '', body.email ?? '', body.password ?? '');
      setSessionCookie(res, req, token);
      const billing = getBillingState(user.email, user.role === 'admin');
      return res.status(201).json({ user, token, billing });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Registration failed.';
      return res.status(400).json({ error: message });
    }
  });

  app.post('/api/auth/login', loginRateLimit, async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        email?: unknown;
        password?: unknown;
      };
      if (isSupabaseConfigured()) {
        const { user, token, billing } = await sbAuthenticateUser(
          body.email ?? '',
          body.password ?? ''
        );
        setSessionCookie(res, req, token);
        return res.json({ user, token, billing });
      }
      const { user, token } = authenticateUser(body.email ?? '', body.password ?? '');
      setSessionCookie(res, req, token);
      const billing = getBillingState(user.email, user.role === 'admin');
      return res.json({ user, token, billing });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Sign in failed.';
      const status = message.includes('Too many failed')
        ? 429
        : message.includes('Unusual email') || message.includes('Please enter a valid')
        ? 400
        : 401;
      return res.status(status).json({ error: message });
    }
  });

  app.post('/api/auth/change-password', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { currentPassword, newPassword } = req.body as {
        currentPassword?: string;
        newPassword?: string;
      };
      if (isSupabaseConfigured()) {
        await sbChangePassword(
          req.user!.id,
          req.user!.email,
          currentPassword ?? '',
          newPassword ?? '',
          req.rawAuthToken
        );
        clearSessionCookie(res);
        return res.json({ ok: true, reauthRequired: true });
      }
      changeUserPassword(
        req.user!.email,
        currentPassword ?? '',
        newPassword ?? '',
        req.authTokenPayload
      );
      clearSessionCookie(res);
      return res.json({ ok: true, reauthRequired: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to update password.';
      return res.status(400).json({ error: message });
    }
  });

  app.post('/api/auth/logout', async (req: AuthenticatedRequest, res: Response) => {
    if (isSupabaseConfigured()) {
      await sbLogoutToken(extractToken(req));
      clearSessionCookie(res);
      return res.json({ ok: true });
    }
    revokeRequestSession(req, res);
    return res.json({ ok: true });
  });

  // --- Admin Endpoints ---

  app.get('/api/admin/overview', requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const providerStatus = getProviderStatus();
      if (isSupabaseConfigured()) {
        const overview = await sbGetAdminOverview(providerStatus.activeDefault);
        return res.json(overview);
      }

      const metrics = getAdminMetrics();
      const users = getAllUsersForAdmin().map((u) => {
        const b = getBillingState(u.email, u.role === 'admin');
        return { ...u, planId: b.planId, creditsRemaining: b.creditsRemaining };
      });

      return res.json({
        stats: {
          totalUsers: metrics.totalUsers,
          adminUsers: metrics.adminUsers,
          totalAnalyses: metrics.totalAnalyses,
          highRiskCount: metrics.highRiskCount,
          providerDefault: providerStatus.activeDefault,
        },
        users,
        recentActivity: metrics.recentActivity,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to load admin overview.';
      return res.status(500).json({ error: message });
    }
  });

  app.post('/api/admin/users/credits', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { userId, creditsRemaining, planId } = req.body as {
        userId?: string;
        creditsRemaining?: number;
        planId?: BillingPlanId;
      };
      if (!userId) {
        return res.status(400).json({ error: 'userId is required.' });
      }
      if (isSupabaseConfigured()) {
        const updated = await sbUpdateUserCreditsByAdmin(userId, { creditsRemaining, planId });
        await sbRecordAudit({
          userEmail: req.user!.email,
          userRole: req.user!.role,
          action: 'ADMIN_CREDIT_UPDATE',
          detail: `Updated ${updated.email} (${updated.planId}, ${updated.creditsRemaining} credits)`,
        });
        return res.json({ user: updated });
      }
      const updated = updateUserCreditsByAdmin(userId, { creditsRemaining, planId });
      setExactBillingForUser(updated.email, { creditsRemaining, planId });
      recordAudit({
        userEmail: req.user!.email,
        userRole: req.user!.role,
        action: 'ADMIN_CREDIT_UPDATE',
        detail: `Updated ${updated.email} (${updated.planId}, ${updated.creditsRemaining} credits)`,
      });
      return res.json({ user: updated });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to update user.';
      return res.status(404).json({ error: message });
    }
  });

  // --- Public Info ---

  app.get('/api/providers', (_req: Request, res: Response) => {
    res.json(getProviderStatus());
  });

  app.get('/api/samples', (_req: Request, res: Response) => {
    res.json({ samples: SAMPLE_CONTRACTS });
  });

  // --- Billing & Purchase Checkout (Paid Credit Tiers) ---

  app.get('/api/billing', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (isSupabaseConfigured()) {
        return res.json(await sbGetBillingState(req.user!.id));
      }
      return res.json(getBillingState(req.user!.email, req.user!.role === 'admin'));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to load billing status.';
      return res.status(500).json({ error: message });
    }
  });

  app.post(
    '/api/billing/checkout/create',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { planId } = req.body as { planId?: string };
        if (planId !== 'pro-monthly' && planId !== 'agency-monthly') {
          return res
            .status(400)
            .json({ error: 'Select one of the two paid credit tiers (Pro or Agency).' });
        }

        const typedPlan: PaidPlanId = planId;
        const catalog = PAID_PLAN_CATALOG[typedPlan];
        const stripeKey = process.env.STRIPE_SECRET_KEY?.trim();

        if (stripeKey) {
          const origin = getOriginBase(req);
          const body = new URLSearchParams({
            mode: 'payment',
            'payment_method_types[0]': 'card',
            'line_items[0][price_data][currency]': 'inr',
            'line_items[0][price_data][product_data][name]': `ContractLens AI — ${catalog.name}`,
            'line_items[0][price_data][product_data][description]': catalog.creditsLabel,
            'line_items[0][price_data][unit_amount]': String(catalog.amountInr * 100),
            'line_items[0][quantity]': '1',
            customer_email: req.user!.email,
            'metadata[planId]': typedPlan,
            'metadata[userEmail]': req.user!.email,
            success_url: `${origin}/?checkout_session={CHECKOUT_SESSION_ID}`,
            cancel_url: `${origin}/?checkout_cancelled=1`,
          });

          const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${stripeKey}`,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body,
          });

          if (!stripeRes.ok) {
            throw new Error(`Stripe checkout creation failed (${stripeRes.status}).`);
          }

          const session = (await stripeRes.json()) as { id: string; url: string };
          return res.json({
            mode: 'stripe',
            planId: typedPlan,
            planName: catalog.name,
            amountInr: catalog.amountInr,
            creditsLabel: catalog.creditsLabel,
            checkoutUrl: session.url,
          });
        }

        const order = createSandboxCheckoutOrder(req.user!.email, typedPlan);
        return res.json(order);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unable to start checkout.';
        return res.status(400).json({ error: message });
      }
    }
  );

  app.post(
    '/api/billing/checkout/confirm',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { orderToken, stripeSessionId, cardLast4 } = req.body as {
          orderToken?: string;
          stripeSessionId?: string;
          cardLast4?: string;
        };

        if (stripeSessionId) {
          const stripeKey = process.env.STRIPE_SECRET_KEY?.trim();
          if (!stripeKey) {
            return res.status(400).json({ error: 'Stripe is not configured on this server.' });
          }

          const verifyRes = await fetch(
            `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(stripeSessionId)}`,
            {
              headers: { Authorization: `Bearer ${stripeKey}` },
            }
          );
          if (!verifyRes.ok) {
            throw new Error('Could not verify Stripe payment session.');
          }

          const session = (await verifyRes.json()) as {
            id: string;
            payment_status?: string;
            metadata?: { planId?: string; userEmail?: string };
          };

          if (session.payment_status !== 'paid') {
            return res.status(402).json({ error: 'Payment has not completed yet.' });
          }
          const metaPlan = session.metadata?.planId;
          if (metaPlan !== 'pro-monthly' && metaPlan !== 'agency-monthly') {
            throw new Error('Purchased session is missing a valid plan.');
          }
          if (
            session.metadata?.userEmail &&
            session.metadata.userEmail.toLowerCase() !== req.user!.email.toLowerCase()
          ) {
            return res
              .status(403)
              .json({ error: 'Payment session belongs to a different account.' });
          }

          if (isSupabaseConfigured()) {
            const billing = await sbRedeemPurchaseForUser(
              req.user!.email,
              metaPlan,
              `stripe_${session.id}`
            );
            await sbRecordAudit({
              userEmail: req.user!.email,
              userRole: req.user!.role,
              action: 'PURCHASE_PLAN',
              detail: `Purchased ${PAID_PLAN_CATALOG[metaPlan].name} via Stripe`,
            });
            return res.json({ billing, planId: metaPlan });
          }

          const billing = redeemPurchaseForUser(req.user!.email, metaPlan, `stripe_${session.id}`);
          recordAudit({
            userEmail: req.user!.email,
            userRole: req.user!.role,
            action: 'PURCHASE_PLAN',
            detail: `Purchased ${PAID_PLAN_CATALOG[metaPlan].name} via Stripe`,
          });
          return res.json({ billing, planId: metaPlan });
        }

        if (!orderToken) {
          return res.status(400).json({ error: 'Missing orderToken or stripeSessionId.' });
        }

        if (isSupabaseConfigured()) {
          const verified = verifySandboxOrderToken(req.user!.email, orderToken);
          const billing = await sbRedeemPurchaseForUser(
            req.user!.email,
            verified.planId,
            verified.orderId
          );
          await sbRecordAudit({
            userEmail: req.user!.email,
            userRole: req.user!.role,
            action: 'PURCHASE_PLAN',
            detail: `Purchased ${PAID_PLAN_CATALOG[verified.planId].name} (card •••• ${cardLast4 || '4242'})`,
          });
          return res.json({ billing, planId: verified.planId });
        }

        const result = completeSandboxOrder(req.user!.email, orderToken);
        recordAudit({
          userEmail: req.user!.email,
          userRole: req.user!.role,
          action: 'PURCHASE_PLAN',
          detail: `Purchased ${PAID_PLAN_CATALOG[result.planId].name} (card •••• ${cardLast4 || '4242'})`,
        });
        return res.json({ billing: result.billing, planId: result.planId });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unable to confirm purchase.';
        return res.status(400).json({ error: message });
      }
    }
  );

  // --- Analysis File History Endpoints ---

  app.get('/api/history', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (isSupabaseConfigured()) {
        return res.json({ history: await sbListUserHistory(req.user!.id) });
      }
      return res.json({ history: listUserHistory(req.user!.email) });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to load analysis history.';
      return res.status(500).json({ error: message });
    }
  });

  app.get('/api/history/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const id = String(req.params.id || '').trim();
    if (!id) {
      return res.status(400).json({ error: 'History item id is required.' });
    }
    const item = isSupabaseConfigured()
      ? await sbGetUserHistoryItem(req.user!.id, id)
      : getUserHistoryItem(req.user!.email, id);
    if (!item) {
      return res.status(404).json({ error: 'History record not found.' });
    }
    return res.json({ item });
  });

  app.delete('/api/history/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const id = String(req.params.id || '').trim();
    if (!id) {
      return res.status(400).json({ error: 'History item id is required.' });
    }
    const removed = isSupabaseConfigured()
      ? await sbDeleteUserHistoryItem(req.user!.id, id)
      : deleteUserHistoryItem(req.user!.email, id);
    if (!removed) {
      return res.status(404).json({ error: 'History record not found.' });
    }
    return res.json({ ok: true });
  });

  app.delete('/api/history', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (isSupabaseConfigured()) {
      await sbClearUserHistory(req.user!.id);
    } else {
      clearUserHistory(req.user!.email);
    }
    res.json({ ok: true });
  });

  // --- Instant Single-Clause Risk Screener (replaces sample contracts) ---

  app.post('/api/clause/screen', requireAuth, utilityAiRateLimit, (req: AuthenticatedRequest, res: Response) => {
    try {
      const { clauseText, perspective: rawPerspective } = req.body as {
        clauseText?: unknown;
        perspective?: unknown;
      };
      if (typeof clauseText !== 'string') {
        return res.status(400).json({ error: 'Please paste a clause paragraph to screen.' });
      }
      const normalized = normalizeContractText(clauseText);
      if (normalized.length < 20) {
        return res
          .status(400)
          .json({ error: 'Please enter at least 20 characters of contract clause language.' });
      }
      if (normalized.length > 6000) {
        return res
          .status(400)
          .json({ error: 'Clause quick-check is limited to 6,000 characters. Upload full documents on the left.' });
      }
      const perspective = parsePerspective(rawPerspective);
      const screened = analyzeContractHeuristically(normalized, 'Clause_Screener.txt', 'txt');
      return res.json({
        perspective,
        overallRiskScore: screened.overallRiskScore,
        overallRiskLevel: screened.overallRiskLevel,
        executiveSummary: screened.executiveSummary,
        clauses: screened.clauses.slice(0, 4),
        missingClauses: screened.missingClauses.filter((m) => m.status === 'missing_or_unrecognized').slice(0, 3),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to screen clause.';
      return res.status(400).json({ error: message });
    }
  });

  // --- Protected Analysis Endpoints ---

  app.post(
    '/api/analyze/upload',
    requireAuth,
    aiRateLimit,
    upload.single('file'),
    async (req: AuthenticatedRequest, res: Response) => {
      const isAdmin = req.user!.role === 'admin';
      let reserved = false;

      try {
        if (!req.file) {
          return res
            .status(400)
            .json({ error: 'No contract file provided. Upload a PDF (text or scanned), DOCX, or TXT file.' });
        }

        const useSupabase = isSupabaseConfigured();
        const currentBilling = useSupabase
          ? await sbGetBillingState(req.user!.id)
          : getBillingState(req.user!.email, isAdmin);
        const requestedProvider = normalizeRequestedProvider(req.body?.provider);
        const providerPolicy = isProviderAllowedForPlan(
          requestedProvider,
          currentBilling.planId,
          req.user!.role
        );
        if (!providerPolicy.allowed) {
          return res.status(403).json({ error: providerPolicy.reason });
        }

        const creditReservation = useSupabase
          ? await sbReserveAnalysisCredit(req.user!.id, isAdmin)
          : reserveAnalysisCredit(req.user!.email, isAdmin);
        if (!creditReservation.allowed) {
          return res.status(402).json({
            error:
              'No document credits remaining. Purchase the Pro Credit Pack or Agency Unlimited plan to continue.',
            billing: creditReservation.billing,
          });
        }
        reserved = creditReservation.reservedCredit;

        const parsed = await parseUploadedContract(
          req.file.buffer,
          req.file.originalname,
          req.file.mimetype
        );

        const perspective = parsePerspective(req.body?.perspective);
        const overrideModel =
          typeof req.body?.model === 'string' ? req.body.model.trim() : undefined;

        const { analysis, billing, wasCached } = await runDeduplicatedAnalysis({
          userId: req.user!.id,
          userEmail: req.user!.email,
          isAdmin,
          text: parsed.text,
          documentName: req.file.originalname,
          fileType: parsed.fileType,
          extractionMethod: parsed.extractionMethod,
          perspective,
          provider: requestedProvider,
          model: overrideModel,
          wasTruncated: parsed.wasTruncated,
        });
        reserved = false;

        if (!wasCached) {
          const auditEntry = {
            userEmail: req.user!.email,
            userRole: req.user!.role,
            action: 'ANALYZE_UPLOAD' as const,
            detail: `Analyzed ${parsed.extractionMethod === 'pdf-ocr' ? 'Scanned PDF (OCR)' : parsed.fileType.toUpperCase()} document (${analysis.wordCount} words)`,
            riskLevel: analysis.overallRiskLevel,
          };
          if (useSupabase) {
            await sbRecordAudit(auditEntry);
          } else {
            recordAudit(auditEntry, true);
          }
        }

        return res.json({ analysis, billing });
      } catch (error) {
        if (reserved) {
          if (isSupabaseConfigured()) {
            await sbRefundAnalysisCredit(req.user!.id, isAdmin).catch(() => undefined);
          } else {
            refundReservedAnalysisCredit(req.user!.email, isAdmin);
          }
        }
        const message =
          error instanceof Error ? error.message : 'Failed to analyze uploaded contract.';
        return res.status(400).json({ error: message });
      }
    }
  );

  app.post('/api/analyze/text', requireAuth, aiRateLimit, async (req: AuthenticatedRequest, res: Response) => {
    const isAdmin = req.user!.role === 'admin';
    let reserved = false;

    try {
      const { text, documentName, sampleId, provider, model, perspective: rawPerspective } =
        req.body as {
          text?: string;
          documentName?: string;
          sampleId?: string;
          provider?: LLMProviderName;
          model?: string;
          perspective?: AnalysisPerspective;
        };

      let targetText = text ?? '';
      let targetName = documentName?.trim() || 'Pasted_Contract.txt';
      let fileType: 'txt' | 'sample' = 'txt';

      if (sampleId) {
        const sample = SAMPLE_CONTRACTS.find((s) => s.id === sampleId);
        if (!sample) {
          return res.status(404).json({ error: 'Sample contract not found.' });
        }
        targetText = sample.text;
        targetName = sample.fileName;
        fileType = 'sample';
      }

      const normalized = normalizeContractText(targetText);
      if (normalized.length < 40) {
        return res
          .status(400)
          .json({ error: 'Please provide at least 40 characters of contract text.' });
      }

      const useSupabase = isSupabaseConfigured();
      const currentBilling = useSupabase
        ? await sbGetBillingState(req.user!.id)
        : getBillingState(req.user!.email, isAdmin);
      const requestedProvider = normalizeRequestedProvider(provider);
      const providerPolicy = isProviderAllowedForPlan(
        requestedProvider,
        currentBilling.planId,
        req.user!.role
      );
      if (!providerPolicy.allowed) {
        return res.status(403).json({ error: providerPolicy.reason });
      }

      const creditReservation = useSupabase
        ? await sbReserveAnalysisCredit(req.user!.id, isAdmin)
        : reserveAnalysisCredit(req.user!.email, isAdmin);
      if (!creditReservation.allowed) {
        return res.status(402).json({
          error:
            'No document credits remaining. Purchase the Pro Credit Pack or Agency Unlimited plan to continue.',
          billing: creditReservation.billing,
        });
      }
      reserved = creditReservation.reservedCredit;

      const perspective = parsePerspective(rawPerspective);
      const wasTruncated = normalized.length > 120_000;
      const boundedText = normalized.slice(0, 120_000);

      const { analysis, billing, wasCached } = await runDeduplicatedAnalysis({
        userId: req.user!.id,
        userEmail: req.user!.email,
        isAdmin,
        text: boundedText,
        documentName: targetName,
        fileType,
        extractionMethod: fileType === 'sample' ? 'txt' : 'text',
        perspective,
        provider: requestedProvider,
        model: model?.trim(),
        wasTruncated,
      });
      reserved = false;

      if (!wasCached) {
        const auditEntry = {
          userEmail: req.user!.email,
          userRole: req.user!.role,
          action: 'ANALYZE_TEXT' as const,
          detail: `Analyzed ${fileType === 'sample' ? targetName : 'pasted contract'} (${analysis.wordCount} words)`,
          riskLevel: analysis.overallRiskLevel,
        };
        if (useSupabase) {
          await sbRecordAudit(auditEntry);
        } else {
          recordAudit(auditEntry, true);
        }
      }

      return res.json({ analysis, billing });
    } catch (error) {
      if (reserved) {
        if (isSupabaseConfigured()) {
          await sbRefundAnalysisCredit(req.user!.id, isAdmin).catch(() => undefined);
        } else {
          refundReservedAnalysisCredit(req.user!.email, isAdmin);
        }
      }
      const message = error instanceof Error ? error.message : 'Failed to analyze contract text.';
      return res.status(400).json({ error: message });
    }
  });

  app.post(
    '/api/compare',
    requireAuth,
    utilityAiRateLimit,
    upload.fields([
      { name: 'v1File', maxCount: 1 },
      { name: 'v2File', maxCount: 1 },
    ]),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const files = req.files as Record<string, Express.Multer.File[]> | undefined;
        let v1Text =
          typeof req.body?.v1Text === 'string' ? normalizeContractText(req.body.v1Text) : '';
        let v2Text =
          typeof req.body?.v2Text === 'string' ? normalizeContractText(req.body.v2Text) : '';
        let v1Name =
          typeof req.body?.v1Name === 'string' && req.body.v1Name.trim()
            ? req.body.v1Name.trim()
            : 'Version 1';
        let v2Name =
          typeof req.body?.v2Name === 'string' && req.body.v2Name.trim()
            ? req.body.v2Name.trim()
            : 'Version 2';

        if (files?.v1File?.[0]) {
          const parsed1 = await parseUploadedContract(
            files.v1File[0].buffer,
            files.v1File[0].originalname,
            files.v1File[0].mimetype
          );
          v1Text = parsed1.text;
          v1Name = files.v1File[0].originalname;
        }
        if (files?.v2File?.[0]) {
          const parsed2 = await parseUploadedContract(
            files.v2File[0].buffer,
            files.v2File[0].originalname,
            files.v2File[0].mimetype
          );
          v2Text = parsed2.text;
          v2Name = files.v2File[0].originalname;
        }

        if (v1Text.length < 20 || v2Text.length < 20) {
          return res.status(400).json({
            error:
              'Both Version 1 and Version 2 contract texts (or files) are required for comparison.',
          });
        }

        const comparison = compareContractVersions(v1Text, v2Text, v1Name, v2Name);
        const compareAudit = {
          userEmail: req.user!.email,
          userRole: req.user!.role,
          action: 'COMPARE_VERSIONS' as const,
          detail: `Compared two versions (risk delta ${comparison.riskDelta})`,
        };
        if (isSupabaseConfigured()) {
          await sbRecordAudit(compareAudit);
        } else {
          recordAudit(compareAudit);
        }
        return res.json({ comparison });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Failed to compare contract versions.';
        return res.status(400).json({ error: message });
      }
    }
  );

  // Always return JSON for unmatched /api routes and Multer/Express errors
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err);
    if (req.path.startsWith('/api')) {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'File exceeds the 10 MB upload limit.' });
      }
      const isProd = process.env.NODE_ENV === 'production';
      const message =
        !isProd && err instanceof Error
          ? err.message
          : 'Unable to process request. Please check your input and try again.';
      return res.status(400).json({ error: message });
    }
    return next(err);
  });

  // Serve built frontend in standalone production server (not Vercel serverless)
  if (process.env.NODE_ENV === 'production' && !process.env.VERCEL) {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const distPath = path.resolve(__dirname, '../../../dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  return app;
}

const isMainModule =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  const port = Number(process.env.PORT || 3001);
  const app = createApp();
  app.listen(port, () => {
    console.log(`[ContractLens AI] API server listening on http://localhost:${port}`);
  });
}
