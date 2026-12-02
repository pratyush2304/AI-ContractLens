import cors from 'cors';
import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BillingPlanId, ContractAnalysis, LLMProviderName } from '../../shared/types.js';
import { SAMPLE_CONTRACTS } from './data/sampleContracts.js';
import {
  attachUser,
  authenticateGoogleUser,
  authenticateUser,
  clearSessionCookie,
  createOAuthStateToken,
  getAdminMetrics,
  getAllUsersForAdmin,
  getCookieValue,
  recordAudit,
  registerNewUser,
  requireAdmin,
  requireAuth,
  setSessionCookie,
  updateUserCreditsByAdmin,
  verifyOAuthStateToken,
  type AuthenticatedRequest,
} from './services/authStore.js';
import {
  consumeAnalysisCredit,
  getBillingState,
  hasAnalysisCredit,
  setExactBillingForUser,
} from './services/billingStore.js';
import { normalizeContractText, parseUploadedContract } from './services/documentParser.js';
import { analyzeContract, getProviderStatus } from './services/llmAnalyzer.js';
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
const OAUTH_STATE_COOKIE = 'cl_oauth_state';

function buildDedupKey(
  userEmail: string,
  provider: string,
  model: string,
  text: string
): string {
  return crypto
    .createHash('sha256')
    .update(`${userEmail}|${provider}|${model}|${text}`)
    .digest('hex');
}

function resolveGoogleRedirectUri(req: Request): string {
  if (process.env.GOOGLE_REDIRECT_URI) {
    return process.env.GOOGLE_REDIRECT_URI;
  }
  const protoHeader = req.headers['x-forwarded-proto'];
  const proto =
    typeof protoHeader === 'string' && protoHeader.length > 0
      ? protoHeader.split(',')[0].trim()
      : req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3001';
  const cleanHost = Array.isArray(host) ? host[0] : host;
  return `${proto}://${cleanHost}/api/auth/google/callback`;
}

async function runDeduplicatedAnalysis(params: {
  userEmail: string;
  isAdmin: boolean;
  text: string;
  documentName: string;
  fileType: ContractAnalysis['fileType'];
  provider?: LLMProviderName;
  apiKey?: string;
  model?: string;
  wasTruncated?: boolean;
}) {
  const dedupKey = buildDedupKey(
    params.userEmail,
    params.provider || 'auto',
    params.model || '',
    params.text
  );

  const cached = analysisCache.get(dedupKey);
  if (cached && cached.expiresAt > Date.now()) {
    const billing = getBillingState(params.userEmail, params.isAdmin);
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
      overrideApiKey: params.apiKey,
      overrideModel: params.model,
      wasTruncated: params.wasTruncated,
    });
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
      const consumed = consumeAnalysisCredit(params.userEmail, params.isAdmin);
      return { analysis, billing: consumed.billing, wasCached: false };
    }

    return {
      analysis: { ...analysis, deduplicated: true },
      billing: getBillingState(params.userEmail, params.isAdmin),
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

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(cors({ origin: true, credentials: true }));
  app.use(express.json({ limit: '2mb' }));
  app.use(attachUser);

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'contractlens-ai', timestamp: new Date().toISOString() });
  });

  // --- Auth Endpoints ---

  app.get('/api/auth/providers', (_req: Request, res: Response) => {
    res.json({
      googleEnabled: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    });
  });

  app.get('/api/auth/me', (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: req.user ?? null });
  });

  app.post('/api/auth/register', (req: Request, res: Response) => {
    try {
      const { name, email, password } = req.body as {
        name?: string;
        email?: string;
        password?: string;
      };
      const { user, token } = registerNewUser(name ?? '', email ?? '', password ?? '');
      setSessionCookie(res, req, token);
      const billing = getBillingState(user.email, user.role === 'admin');
      return res.status(201).json({ user, token, billing });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Registration failed.';
      const status = message.includes('already exists') ? 409 : 400;
      return res.status(status).json({ error: message });
    }
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    try {
      const { email, password } = req.body as { email?: string; password?: string };
      const { user, token } = authenticateUser(email ?? '', password ?? '');
      setSessionCookie(res, req, token);
      const billing = getBillingState(user.email, user.role === 'admin');
      return res.json({ user, token, billing });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Sign in failed.';
      return res.status(401).json({ error: message });
    }
  });

  app.get('/api/auth/google', (req: Request, res: Response) => {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      return res.redirect(
        '/?auth_error=' +
          encodeURIComponent(
            'Google Sign-In is not configured yet. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in environment variables.'
          )
      );
    }

    const state = createOAuthStateToken();
    const redirectUri = resolveGoogleRedirectUri(req);
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    res.setHeader(
      'Set-Cookie',
      `${OAUTH_STATE_COOKIE}=${encodeURIComponent(state)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600${isHttps ? '; Secure' : ''}`
    );

    const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authUrl.searchParams.set('client_id', clientId);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', 'openid email profile');
    authUrl.searchParams.set('state', state);
    authUrl.searchParams.set('prompt', 'select_account');

    return res.redirect(authUrl.toString());
  });

  app.get('/api/auth/google/callback', async (req: Request, res: Response) => {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    const errorParam = typeof req.query.error === 'string' ? req.query.error : '';
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';

    const clearOAuthState = `${OAUTH_STATE_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;

    if (errorParam) {
      res.setHeader('Set-Cookie', clearOAuthState);
      return res.redirect('/?auth_error=' + encodeURIComponent(`Google Sign-In cancelled: ${errorParam}`));
    }

    const cookieState = getCookieValue(req, OAUTH_STATE_COOKIE);
    if (!clientId || !clientSecret || !code || !verifyOAuthStateToken(state, cookieState)) {
      res.setHeader('Set-Cookie', clearOAuthState);
      return res.redirect('/?auth_error=' + encodeURIComponent('Invalid or expired Google Sign-In state. Please try again.'));
    }

    try {
      const redirectUri = resolveGoogleRedirectUri(req);
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      });

      if (!tokenRes.ok) {
        throw new Error(`Google token exchange failed (${tokenRes.status})`);
      }

      const tokenJson = (await tokenRes.json()) as { id_token?: string };
      if (!tokenJson.id_token) {
        throw new Error('Google did not return an ID token.');
      }

      const verifyRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(tokenJson.id_token)}`
      );
      if (!verifyRes.ok) {
        throw new Error('Unable to verify Google ID token.');
      }

      const profile = (await verifyRes.json()) as {
        aud?: string;
        email?: string;
        email_verified?: string | boolean;
        name?: string;
      };

      if (profile.aud !== clientId) {
        throw new Error('Google token audience mismatch.');
      }
      if (!profile.email || (profile.email_verified !== true && profile.email_verified !== 'true')) {
        throw new Error('Google account email is missing or unverified.');
      }

      const { token } = authenticateGoogleUser(profile.name || profile.email, profile.email);
      const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
      res.setHeader('Set-Cookie', [
        clearOAuthState,
        `cl_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 86400}${isHttps ? '; Secure' : ''}`,
      ]);
      return res.redirect('/');
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Google Sign-In failed.';
      res.setHeader('Set-Cookie', clearOAuthState);
      return res.redirect('/?auth_error=' + encodeURIComponent(msg));
    }
  });

  app.post('/api/auth/logout', (_req: Request, res: Response) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  // --- Admin Endpoints ---

  app.get('/api/admin/overview', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
    const metrics = getAdminMetrics();
    const providerStatus = getProviderStatus();
    const users = getAllUsersForAdmin().map((u) => {
      const b = getBillingState(u.email, u.role === 'admin');
      return { ...u, planId: b.planId, creditsRemaining: b.creditsRemaining };
    });

    res.json({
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
  });

  app.post('/api/admin/users/credits', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    try {
      const { userId, creditsRemaining, planId } = req.body as {
        userId?: string;
        creditsRemaining?: number;
        planId?: BillingPlanId;
      };
      if (!userId) {
        return res.status(400).json({ error: 'userId is required.' });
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

  // --- Protected User Endpoints ---

  app.get('/api/billing', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json(getBillingState(req.user!.email, req.user!.role === 'admin'));
  });

  app.post(
    '/api/analyze/upload',
    requireAuth,
    upload.single('file'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        if (!req.file) {
          return res
            .status(400)
            .json({ error: 'No contract file provided. Upload a PDF, DOCX, or TXT file.' });
        }

        const isAdmin = req.user!.role === 'admin';
        const creditCheck = hasAnalysisCredit(req.user!.email, isAdmin);
        if (!creditCheck.allowed) {
          return res.status(402).json({
            error:
              'No document credits remaining. Please contact an administrator to add credits.',
            billing: creditCheck.billing,
          });
        }

        const parsed = await parseUploadedContract(
          req.file.buffer,
          req.file.originalname,
          req.file.mimetype
        );

        const preferredProvider = req.body?.provider as LLMProviderName | undefined;
        const overrideApiKey =
          typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : undefined;
        const overrideModel =
          typeof req.body?.model === 'string' ? req.body.model.trim() : undefined;

        const { analysis, billing, wasCached } = await runDeduplicatedAnalysis({
          userEmail: req.user!.email,
          isAdmin,
          text: parsed.text,
          documentName: req.file.originalname,
          fileType: parsed.fileType,
          provider: preferredProvider,
          apiKey: overrideApiKey,
          model: overrideModel,
          wasTruncated: parsed.wasTruncated,
        });

        if (!wasCached) {
          recordAudit(
            {
              userEmail: req.user!.email,
              userRole: req.user!.role,
              action: 'ANALYZE_UPLOAD',
              detail: `Analyzed ${parsed.fileType.toUpperCase()} document (${analysis.wordCount} words)`,
              riskLevel: analysis.overallRiskLevel,
            },
            true
          );
        }

        return res.json({ analysis, billing });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Failed to analyze uploaded contract.';
        return res.status(400).json({ error: message });
      }
    }
  );

  app.post('/api/analyze/text', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { text, documentName, sampleId, provider, apiKey, model } = req.body as {
        text?: string;
        documentName?: string;
        sampleId?: string;
        provider?: LLMProviderName;
        apiKey?: string;
        model?: string;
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

      const isAdmin = req.user!.role === 'admin';
      const creditCheck = hasAnalysisCredit(req.user!.email, isAdmin);
      if (!creditCheck.allowed) {
        return res.status(402).json({
          error:
            'No document credits remaining. Please contact an administrator to add credits.',
          billing: creditCheck.billing,
        });
      }

      const wasTruncated = normalized.length > 120_000;
      const boundedText = normalized.slice(0, 120_000);

      const { analysis, billing, wasCached } = await runDeduplicatedAnalysis({
        userEmail: req.user!.email,
        isAdmin,
        text: boundedText,
        documentName: targetName,
        fileType,
        provider,
        apiKey: apiKey?.trim(),
        model: model?.trim(),
        wasTruncated,
      });

      if (!wasCached) {
        recordAudit(
          {
            userEmail: req.user!.email,
            userRole: req.user!.role,
            action: 'ANALYZE_TEXT',
            detail: `Analyzed ${fileType === 'sample' ? targetName : 'pasted contract'} (${analysis.wordCount} words)`,
            riskLevel: analysis.overallRiskLevel,
          },
          true
        );
      }

      return res.json({ analysis, billing });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to analyze contract text.';
      return res.status(400).json({ error: message });
    }
  });

  app.post(
    '/api/compare',
    requireAuth,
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
        recordAudit({
          userEmail: req.user!.email,
          userRole: req.user!.role,
          action: 'COMPARE_VERSIONS',
          detail: `Compared two versions (risk delta ${comparison.riskDelta})`,
        });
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
      const message =
        err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
          ? 'File exceeds the 10 MB upload limit.'
          : err instanceof Error
          ? err.message
          : 'Unexpected server error.';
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
