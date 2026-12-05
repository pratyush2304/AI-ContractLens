import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedPublicClient: SupabaseClient | null = null;
let cachedAdminClient: SupabaseClient | null = null;
let cachedKeySignature = '';

function readSupabaseEnv(): {
  url: string;
  publishableKey: string;
  secretKey: string;
} {
  const url = (
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    ''
  ).trim();
  const publishableKey = (
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();
  const secretKey = (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ''
  ).trim();
  return { url, publishableKey, secretKey };
}

export function getMissingSupabaseEnvVars(): string[] {
  const { url, publishableKey, secretKey } = readSupabaseEnv();
  const missing: string[] = [];
  if (!url) missing.push('SUPABASE_URL');
  if (!publishableKey) missing.push('SUPABASE_PUBLISHABLE_KEY');
  if (!secretKey) missing.push('SUPABASE_SECRET_KEY');
  return missing;
}

export function isSupabaseConfigured(): boolean {
  const { url, publishableKey, secretKey } = readSupabaseEnv();
  return Boolean(url && publishableKey && secretKey);
}

export function getSupabasePublicClient(): SupabaseClient {
  const { url, publishableKey, secretKey } = readSupabaseEnv();
  const sig = `${url}|${publishableKey}|${secretKey}`;
  if (cachedPublicClient && cachedKeySignature === sig) {
    return cachedPublicClient;
  }
  if (!url || !publishableKey) {
    throw new Error('SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY must be set.');
  }
  cachedKeySignature = sig;
  cachedAdminClient = null;
  cachedPublicClient = createClient(url, publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  return cachedPublicClient;
}

export function getSupabaseAdminClient(): SupabaseClient {
  const { url, publishableKey, secretKey } = readSupabaseEnv();
  const sig = `${url}|${publishableKey}|${secretKey}`;
  if (cachedAdminClient && cachedKeySignature === sig) {
    return cachedAdminClient;
  }
  if (!url || !secretKey) {
    throw new Error('SUPABASE_URL and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) must be set.');
  }
  cachedKeySignature = sig;
  cachedPublicClient = null;
  cachedAdminClient = createClient(url, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  return cachedAdminClient;
}
