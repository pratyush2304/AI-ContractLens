import type {
  BillingPlanId,
  BillingState,
  ContractAnalysis,
  LLMProviderName,
  ProviderStatus,
  SampleContract,
  VersionComparisonResult,
} from '../../shared/types';

export interface AnalyzerCredentials {
  provider: LLMProviderName;
  apiKey?: string;
  model?: string;
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export async function fetchSamples(): Promise<SampleContract[]> {
  const res = await fetch('/api/samples');
  const data = await parseJsonOrThrow<{ samples: SampleContract[] }>(res);
  return data.samples;
}

export async function fetchProviderStatus(): Promise<ProviderStatus> {
  const res = await fetch('/api/providers');
  return parseJsonOrThrow<ProviderStatus>(res);
}

export async function fetchBillingState(): Promise<BillingState> {
  const res = await fetch('/api/billing');
  return parseJsonOrThrow<BillingState>(res);
}

export async function selectPlan(planId: BillingPlanId): Promise<BillingState> {
  const res = await fetch('/api/billing/select', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ planId }),
  });
  return parseJsonOrThrow<BillingState>(res);
}

export async function topUpCredits(addCredits = 5): Promise<BillingState> {
  const res = await fetch('/api/billing/select', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ addCredits }),
  });
  return parseJsonOrThrow<BillingState>(res);
}

export async function analyzeUploadedFile(
  file: File,
  creds: AnalyzerCredentials
): Promise<{ analysis: ContractAnalysis; billing: BillingState }> {
  const form = new FormData();
  form.append('file', file);
  form.append('provider', creds.provider);
  if (creds.apiKey) form.append('apiKey', creds.apiKey);
  if (creds.model) form.append('model', creds.model);

  const res = await fetch('/api/analyze/upload', {
    method: 'POST',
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
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...payload,
      provider: creds.provider,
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
    body: form,
  });
  const data = await parseJsonOrThrow<{ comparison: VersionComparisonResult }>(res);
  return data.comparison;
}
