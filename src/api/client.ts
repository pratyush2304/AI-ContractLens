import type {
  AdminOverview,
  AnalysisHistoryRecord,
  AnalysisHistorySummary,
  AnalysisPerspective,
  AuthUser,
  BillingPlanId,
  BillingState,
  CheckoutInitResponse,
  ContractAnalysis,
  ExtractedClause,
  LLMProviderName,
  MissingClauseCheck,
  ProviderStatus,
  VersionComparisonResult,
} from '../../shared/types';

export interface AnalyzerCredentials {
  provider: LLMProviderName;
  apiKey?: string;
  model?: string;
  perspective?: AnalysisPerspective;
}

export interface ClauseScreenResult {
  perspective: AnalysisPerspective;
  overallRiskScore: number;
  overallRiskLevel: 'High' | 'Moderate' | 'Low';
  executiveSummary: string;
  clauses: ExtractedClause[];
  missingClauses: MissingClauseCheck[];
}

const TOKEN_STORAGE_KEY = 'contractlens_session_token';

export function getStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage restriction errors
  }
}

function buildAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra || {}) };
  const token = getStoredToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const rawBody = await res.text();
  let parsed: (T & { error?: string }) | null = null;

  if (rawBody) {
    try {
      parsed = JSON.parse(rawBody) as T & { error?: string };
    } catch {
      parsed = null;
    }
  }

  if (!res.ok) {
    if (parsed?.error) {
      throw new Error(parsed.error);
    }
    if (res.status === 413) {
      throw new Error(
        'File is too large for serverless upload (limit ~4.5 MB on Vercel). Please compress the PDF or paste the contract text instead.'
      );
    }
    if (res.status === 404 || res.status === 405) {
      throw new Error(
        `API endpoint returned HTTP ${res.status}. Make sure the ContractLens backend / Vercel API route is deployed and reachable.`
      );
    }
    const snippet = rawBody.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
    throw new Error(
      snippet
        ? `Server error (HTTP ${res.status}): ${snippet}`
        : `Request failed with HTTP ${res.status}`
    );
  }

  if (!parsed) {
    throw new Error(
      'Server returned an unexpected non-JSON response. Please verify the API deployment and try again.'
    );
  }

  return parsed;
}

// --- Auth APIs ---

export async function fetchAuthProviders(): Promise<{
  stripeEnabled: boolean;
}> {
  const res = await fetch('/api/auth/providers', {
    credentials: 'include',
    headers: buildAuthHeaders(),
  });
  return parseJsonOrThrow<{
    stripeEnabled: boolean;
  }>(res);
}

export async function fetchCurrentUser(): Promise<{ user: AuthUser | null }> {
  const res = await fetch('/api/auth/me', {
    credentials: 'include',
    headers: buildAuthHeaders(),
  });
  const data = await parseJsonOrThrow<{ user: AuthUser | null }>(res);
  if (!data.user) {
    setStoredToken(null);
  }
  return data;
}

export async function loginUser(payload: {
  email: string;
  password: string;
}): Promise<{ user: AuthUser; token: string; billing: BillingState }> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'include',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{ user: AuthUser; token: string; billing: BillingState }>(res);
  setStoredToken(data.token);
  return data;
}

export async function registerUser(payload: {
  name: string;
  email: string;
  password: string;
}): Promise<{ user: AuthUser; token: string; billing: BillingState }> {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    credentials: 'include',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{ user: AuthUser; token: string; billing: BillingState }>(res);
  setStoredToken(data.token);
  return data;
}

export async function logoutUser(): Promise<void> {
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(),
    });
  } finally {
    setStoredToken(null);
  }
}

// --- Admin APIs ---

export async function fetchAdminOverview(): Promise<AdminOverview> {
  const res = await fetch('/api/admin/overview', {
    credentials: 'include',
    headers: buildAuthHeaders(),
  });
  return parseJsonOrThrow<AdminOverview>(res);
}

export async function adminUpdateUserCredits(payload: {
  userId: string;
  creditsRemaining?: number;
  planId?: BillingPlanId;
}): Promise<{ user: AuthUser }> {
  const res = await fetch('/api/admin/users/credits', {
    method: 'POST',
    credentials: 'include',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<{ user: AuthUser }>(res);
}

// --- Billing & Checkout APIs ---

export async function fetchBillingState(): Promise<BillingState> {
  const res = await fetch('/api/billing', {
    credentials: 'include',
    headers: buildAuthHeaders(),
  });
  return parseJsonOrThrow<BillingState>(res);
}

export async function createCheckoutSession(
  planId: 'pro-monthly' | 'agency-monthly'
): Promise<CheckoutInitResponse> {
  const res = await fetch('/api/billing/checkout/create', {
    method: 'POST',
    credentials: 'include',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ planId }),
  });
  return parseJsonOrThrow<CheckoutInitResponse>(res);
}

export async function confirmCheckoutPurchase(payload: {
  orderToken?: string;
  stripeSessionId?: string;
  cardLast4?: string;
}): Promise<{ billing: BillingState; planId: 'pro-monthly' | 'agency-monthly' }> {
  const res = await fetch('/api/billing/checkout/confirm', {
    method: 'POST',
    credentials: 'include',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<{ billing: BillingState; planId: 'pro-monthly' | 'agency-monthly' }>(res);
}

// --- Core Contract, Clause Screener & History APIs ---

export async function fetchProviderStatus(): Promise<ProviderStatus> {
  const res = await fetch('/api/providers', {
    credentials: 'include',
    headers: buildAuthHeaders(),
  });
  return parseJsonOrThrow<ProviderStatus>(res);
}

export async function screenClause(
  clauseText: string,
  perspective: AnalysisPerspective
): Promise<ClauseScreenResult> {
  const res = await fetch('/api/clause/screen', {
    method: 'POST',
    credentials: 'include',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ clauseText, perspective }),
  });
  return parseJsonOrThrow<ClauseScreenResult>(res);
}

export async function fetchHistory(): Promise<AnalysisHistorySummary[]> {
  const res = await fetch('/api/history', {
    credentials: 'include',
    headers: buildAuthHeaders(),
  });
  const data = await parseJsonOrThrow<{ history: AnalysisHistorySummary[] }>(res);
  return data.history;
}

export async function fetchHistoryItem(id: string): Promise<AnalysisHistoryRecord> {
  const res = await fetch(`/api/history/${encodeURIComponent(id)}`, {
    credentials: 'include',
    headers: buildAuthHeaders(),
  });
  const data = await parseJsonOrThrow<{ item: AnalysisHistoryRecord }>(res);
  return data.item;
}

export async function deleteHistoryItem(id: string): Promise<void> {
  const res = await fetch(`/api/history/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: buildAuthHeaders(),
  });
  await parseJsonOrThrow<{ ok: boolean }>(res);
}

export async function clearHistory(): Promise<void> {
  const res = await fetch('/api/history', {
    method: 'DELETE',
    credentials: 'include',
    headers: buildAuthHeaders(),
  });
  await parseJsonOrThrow<{ ok: boolean }>(res);
}

export async function analyzeUploadedFile(
  file: File,
  creds: AnalyzerCredentials
): Promise<{ analysis: ContractAnalysis; billing: BillingState }> {
  if (file.size === 0) {
    throw new Error('The selected file is empty. Please choose a valid PDF, DOCX, or TXT contract.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error(
      'File exceeds the 10 MB upload limit. Please compress the file or paste the contract text.'
    );
  }

  const form = new FormData();
  form.append('file', file);
  form.append('provider', creds.provider);
  if (creds.perspective) form.append('perspective', creds.perspective);
  if (creds.apiKey) form.append('apiKey', creds.apiKey);
  if (creds.model) form.append('model', creds.model);

  const res = await fetch('/api/analyze/upload', {
    method: 'POST',
    credentials: 'include',
    headers: buildAuthHeaders(),
    body: form,
  });
  return parseJsonOrThrow<{ analysis: ContractAnalysis; billing: BillingState }>(res);
}

export async function analyzeTextOrSample(
  payload: { text?: string; documentName?: string; sampleId?: string },
  creds: AnalyzerCredentials
): Promise<{ analysis: ContractAnalysis; billing: BillingState }> {
  const res = await fetch('/api/analyze/text', {
    method: 'POST',
    credentials: 'include',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      ...payload,
      provider: creds.provider,
      perspective: creds.perspective,
      apiKey: creds.apiKey,
      model: creds.model,
    }),
  });
  return parseJsonOrThrow<{ analysis: ContractAnalysis; billing: BillingState }>(res);
}

export async function compareVersions(params: {
  v1File?: File | null;
  v2File?: File | null;
  v1Text?: string;
  v2Text?: string;
  v1Name?: string;
  v2Name?: string;
}): Promise<VersionComparisonResult> {
  const form = new FormData();
  if (params.v1File) form.append('v1File', params.v1File);
  if (params.v2File) form.append('v2File', params.v2File);
  if (params.v1Text) form.append('v1Text', params.v1Text);
  if (params.v2Text) form.append('v2Text', params.v2Text);
  if (params.v1Name) form.append('v1Name', params.v1Name);
  if (params.v2Name) form.append('v2Name', params.v2Name);

  const res = await fetch('/api/compare', {
    method: 'POST',
    credentials: 'include',
    headers: buildAuthHeaders(),
    body: form,
  });
  const data = await parseJsonOrThrow<{ comparison: VersionComparisonResult }>(res);
  return data.comparison;
}
