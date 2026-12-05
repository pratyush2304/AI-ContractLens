import {
  validateAccountName,
  validateAuthEmail,
  validatePasswordInput,
} from '../../../shared/authValidation.js';
import type {
  AnalysisHistoryRecord,
  AnalysisHistorySummary,
  AuditLogEntry,
  AuthUser,
  BillingPlanId,
  BillingState,
  ContractAnalysis,
  LLMProviderName,
  UserRole,
} from '../../../shared/types.js';
import { PAID_PLAN_CATALOG, type PaidPlanId } from './billingStore.js';
import { getSupabaseAdminClient, getSupabasePublicClient } from './supabaseClient.js';

interface ProfileRow {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  plan_id: BillingPlanId;
  credits_remaining: number;
  documents_analyzed_this_month: number;
  created_at: string;
}

const sbLoginFailures = new Map<string, { count: number; lockedUntil: number }>();

function checkSbLockout(email: string): void {
  const rec = sbLoginFailures.get(email);
  if (!rec) return;
  if (rec.lockedUntil > Date.now()) {
    const secs = Math.max(1, Math.ceil((rec.lockedUntil - Date.now()) / 1000));
    throw new Error(`Too many failed sign-in attempts. Please wait ${secs} seconds and try again.`);
  }
  if (rec.lockedUntil > 0 && rec.lockedUntil <= Date.now()) {
    sbLoginFailures.delete(email);
  }
}

function recordSbFailure(email: string): void {
  const current = sbLoginFailures.get(email) ?? { count: 0, lockedUntil: 0 };
  const next = current.count + 1;
  sbLoginFailures.set(email, {
    count: next,
    lockedUntil: next >= 5 ? Date.now() + 5 * 60 * 1000 : 0,
  });
}

function profileToAuthUser(row: ProfileRow): AuthUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    planId: row.plan_id,
    creditsRemaining: row.credits_remaining,
    createdAt: row.created_at,
  };
}

function profileToBilling(row: ProfileRow): BillingState {
  return {
    planId: row.plan_id,
    creditsRemaining: row.credits_remaining,
    monthlyLimit: row.plan_id === 'pro-monthly' ? 30 : null,
    documentsAnalyzedThisMonth: row.documents_analyzed_this_month ?? 0,
  };
}

async function fetchProfileById(userId: string): Promise<ProfileRow | null> {
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle<ProfileRow>();
  if (error) {
    throw new Error(`Unable to fetch user profile: ${error.message}`);
  }
  return data;
}

async function ensureProfileRow(params: {
  id: string;
  email: string;
  name: string;
  isConfiguredAdmin?: boolean;
}): Promise<ProfileRow> {
  const admin = getSupabaseAdminClient();
  const existing = await fetchProfileById(params.id);
  if (existing) {
    if (params.isConfiguredAdmin && existing.role !== 'admin') {
      const { data: updated, error } = await admin
        .from('profiles')
        .update({
          role: 'admin',
          plan_id: 'agency-monthly',
          credits_remaining: 999,
          updated_at: new Date().toISOString(),
        })
        .eq('id', params.id)
        .select('*')
        .single<ProfileRow>();
      if (!error && updated) return updated;
    }
    return existing;
  }

  const { data: inserted, error } = await admin
    .from('profiles')
    .upsert(
      {
        id: params.id,
        email: params.email.toLowerCase().trim(),
        name: params.name,
        role: params.isConfiguredAdmin ? 'admin' : 'user',
        plan_id: params.isConfiguredAdmin ? 'agency-monthly' : 'pay-per-doc',
        credits_remaining: params.isConfiguredAdmin ? 999 : 5,
      },
      { onConflict: 'id' }
    )
    .select('*')
    .single<ProfileRow>();

  if (error || !inserted) {
    throw new Error(`Unable to initialize user profile: ${error?.message || 'unknown error'}`);
  }
  return inserted;
}

export async function sbRecordAudit(entry: Omit<AuditLogEntry, 'id' | 'timestamp'>): Promise<void> {
  try {
    const admin = getSupabaseAdminClient();
    await admin.from('audit_logs').insert({
      id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      user_email: entry.userEmail,
      user_role: entry.userRole,
      action: entry.action,
      detail: entry.detail,
      risk_level: entry.riskLevel ?? null,
    });
  } catch {
    // Non-blocking audit logging
  }
}

export async function sbRegisterUser(
  rawName: unknown,
  rawEmail: unknown,
  rawPassword: unknown
): Promise<{ user: AuthUser; token: string; billing: BillingState }> {
  const nameCheck = validateAccountName(rawName);
  if (!nameCheck.ok) throw new Error(nameCheck.error);

  const emailCheck = validateAuthEmail(rawEmail, { forRegistration: true });
  if (!emailCheck.ok) throw new Error(emailCheck.error);

  const passwordCheck = validatePasswordInput(rawPassword, { forRegistration: true });
  if (!passwordCheck.ok) throw new Error(passwordCheck.error);

  const cleanName = nameCheck.value;
  const cleanEmail = emailCheck.value;
  const cleanPassword = passwordCheck.value;

  const admin = getSupabaseAdminClient();
  const publicClient = getSupabasePublicClient();

  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email: cleanEmail,
    password: cleanPassword,
    email_confirm: true,
    user_metadata: { name: cleanName },
  });

  if (createErr || !created?.user) {
    const errMsg = (createErr?.message || '').toLowerCase();
    if (
      errMsg.includes('invalid api key') ||
      errMsg.includes('not allowed') ||
      errMsg.includes('unauthorized') ||
      createErr?.status === 401 ||
      createErr?.status === 403
    ) {
      throw new Error(
        'Supabase admin auth failed: verify SUPABASE_SECRET_KEY in Vercel is your Secret key (sb_secret_... or service_role), not the Publishable key.'
      );
    }
    if (!errMsg.includes('already') && !errMsg.includes('exists')) {
      console.error('Supabase createUser failed:', createErr?.status, createErr?.message);
    }
    // Anti-enumeration: return generic failure whether email existed or failed validation
    throw new Error(
      'Unable to complete account creation with those details. Please review your input or sign in if you already have an account.'
    );
  }

  const profile = await ensureProfileRow({
    id: created.user.id,
    email: cleanEmail,
    name: cleanName,
  });

  const { data: signedIn, error: signInErr } = await publicClient.auth.signInWithPassword({
    email: cleanEmail,
    password: cleanPassword,
  });

  if (signInErr || !signedIn.session?.access_token) {
    throw new Error('Account created, but unable to start session. Please sign in.');
  }

  await sbRecordAudit({
    userEmail: profile.email,
    userRole: profile.role,
    action: 'REGISTER',
    detail: 'Registered new user account (Supabase Auth)',
  });

  return {
    user: profileToAuthUser(profile),
    token: signedIn.session.access_token,
    billing: profileToBilling(profile),
  };
}

export async function sbAuthenticateUser(
  rawEmail: unknown,
  rawPassword: unknown
): Promise<{ user: AuthUser; token: string; billing: BillingState }> {
  const emailCheck = validateAuthEmail(rawEmail, { forRegistration: false });
  if (!emailCheck.ok) throw new Error(emailCheck.error);

  const passwordCheck = validatePasswordInput(rawPassword, { forRegistration: false });
  if (!passwordCheck.ok) {
    throw new Error('Please enter a valid password (at least 6 characters).');
  }

  const cleanEmail = emailCheck.value;
  const cleanPassword = passwordCheck.value;

  checkSbLockout(cleanEmail);

  const envAdminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase() || '';
  const envAdminPassword = process.env.ADMIN_PASSWORD?.trim() || '';
  const matchesEnvAdmin =
    Boolean(envAdminEmail && envAdminPassword) &&
    cleanEmail === envAdminEmail &&
    cleanPassword === envAdminPassword;

  const publicClient = getSupabasePublicClient();
  const admin = getSupabaseAdminClient();

  let { data: signedIn, error: signInErr } = await publicClient.auth.signInWithPassword({
    email: cleanEmail,
    password: cleanPassword,
  });

  // Bootstrap configured admin into Supabase Auth automatically on first admin login
  if ((signInErr || !signedIn.session) && matchesEnvAdmin) {
    const { data: existingProfile } = await admin
      .from('profiles')
      .select('id')
      .eq('email', envAdminEmail)
      .maybeSingle<{ id: string }>();

    if (!existingProfile) {
      await admin.auth.admin.createUser({
        email: envAdminEmail,
        password: envAdminPassword,
        email_confirm: true,
        user_metadata: { name: 'ContractLens Admin' },
      });
    } else {
      await admin.auth.admin.updateUserById(existingProfile.id, {
        password: envAdminPassword,
        email_confirm: true,
      });
    }

    const retry = await publicClient.auth.signInWithPassword({
      email: envAdminEmail,
      password: envAdminPassword,
    });
    signedIn = retry.data;
    signInErr = retry.error;
  }

  if (signInErr || !signedIn.user || !signedIn.session?.access_token) {
    recordSbFailure(cleanEmail);
    throw new Error('Invalid email or password.');
  }

  sbLoginFailures.delete(cleanEmail);

  const metaName =
    typeof signedIn.user.user_metadata?.name === 'string' && signedIn.user.user_metadata.name.trim()
      ? signedIn.user.user_metadata.name.trim()
      : matchesEnvAdmin
      ? 'ContractLens Admin'
      : cleanEmail.split('@')[0];

  const profile = await ensureProfileRow({
    id: signedIn.user.id,
    email: cleanEmail,
    name: metaName,
    isConfiguredAdmin: matchesEnvAdmin,
  });

  await sbRecordAudit({
    userEmail: profile.email,
    userRole: profile.role,
    action: 'LOGIN',
    detail: `Signed in as ${profile.role}`,
  });

  return {
    user: profileToAuthUser(profile),
    token: signedIn.session.access_token,
    billing: profileToBilling(profile),
  };
}

export async function sbGetUserFromToken(token: string): Promise<AuthUser | null> {
  if (!token) return null;
  try {
    const publicClient = getSupabasePublicClient();
    const { data, error } = await publicClient.auth.getUser(token);
    if (error || !data?.user || !data.user.email) {
      return null;
    }
    const email = data.user.email.toLowerCase().trim();
    const envAdminEmail = (process.env.ADMIN_EMAIL?.trim() || '').toLowerCase();
    const metaName =
      typeof data.user.user_metadata?.name === 'string' && data.user.user_metadata.name.trim()
        ? data.user.user_metadata.name.trim()
        : email.split('@')[0];

    const profile = await ensureProfileRow({
      id: data.user.id,
      email,
      name: metaName,
      isConfiguredAdmin: Boolean(envAdminEmail && email === envAdminEmail),
    });

    return profileToAuthUser(profile);
  } catch {
    return null;
  }
}

export async function sbLogoutToken(token: string | null): Promise<void> {
  if (!token) return;
  try {
    const admin = getSupabaseAdminClient();
    await admin.auth.admin.signOut(token, 'global');
  } catch {
    // Ignore already-expired session tokens during logout
  }
}

export async function sbChangePassword(
  userId: string,
  email: string,
  currentPassword: unknown,
  newPassword: unknown,
  currentToken?: string
): Promise<void> {
  if (typeof currentPassword !== 'string' || currentPassword.length === 0) {
    throw new Error('Current password is incorrect.');
  }
  const newCheck = validatePasswordInput(newPassword, { forRegistration: true });
  if (!newCheck.ok) throw new Error(newCheck.error);

  const publicClient = getSupabasePublicClient();
  const { error: verifyErr } = await publicClient.auth.signInWithPassword({
    email,
    password: currentPassword,
  });
  if (verifyErr) {
    throw new Error('Current password is incorrect.');
  }

  const admin = getSupabaseAdminClient();
  const { error: updateErr } = await admin.auth.admin.updateUserById(userId, {
    password: newCheck.value,
  });
  if (updateErr) {
    throw new Error(updateErr.message || 'Unable to update password.');
  }

  if (currentToken) {
    await admin.auth.admin.signOut(currentToken, 'global').catch(() => undefined);
  }
}

export async function sbGetBillingState(userId: string): Promise<BillingState> {
  const profile = await fetchProfileById(userId);
  if (!profile) {
    return {
      planId: 'pay-per-doc',
      creditsRemaining: 5,
      monthlyLimit: null,
      documentsAnalyzedThisMonth: 0,
    };
  }
  return profileToBilling(profile);
}

export async function sbReserveAnalysisCredit(
  userId: string,
  isAdmin: boolean
): Promise<{ allowed: boolean; billing: BillingState; reservedCredit: boolean }> {
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin.rpc('reserve_analysis_credit', {
    p_user_id: userId,
    p_is_admin: isAdmin,
  });

  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row) {
    throw new Error(`Unable to reserve document credit: ${error?.message || 'RPC error'}`);
  }

  const planId = (row.plan_id || 'pay-per-doc') as BillingPlanId;
  const billing: BillingState = {
    planId,
    creditsRemaining: Number(row.credits_remaining ?? 0),
    monthlyLimit: planId === 'pro-monthly' ? 30 : null,
    documentsAnalyzedThisMonth: Number(row.documents_analyzed_this_month ?? 0),
  };

  return {
    allowed: Boolean(row.allowed),
    billing,
    reservedCredit: Boolean(row.allowed) && planId !== 'agency-monthly' && !isAdmin,
  };
}

export async function sbRefundAnalysisCredit(
  userId: string,
  isAdmin: boolean
): Promise<BillingState> {
  const admin = getSupabaseAdminClient();
  const { data } = await admin.rpc('refund_analysis_credit', {
    p_user_id: userId,
    p_is_admin: isAdmin,
  });

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    return sbGetBillingState(userId);
  }
  const planId = (row.plan_id || 'pay-per-doc') as BillingPlanId;
  return {
    planId,
    creditsRemaining: Number(row.credits_remaining ?? 0),
    monthlyLimit: planId === 'pro-monthly' ? 30 : null,
    documentsAnalyzedThisMonth: Number(row.documents_analyzed_this_month ?? 0),
  };
}

export async function sbRedeemPurchaseForUser(
  userEmail: string,
  planId: PaidPlanId,
  uniqueOrderId: string
): Promise<BillingState> {
  const cleanEmail = userEmail.toLowerCase().trim();
  const admin = getSupabaseAdminClient();

  const { data: profile, error: profErr } = await admin
    .from('profiles')
    .select('*')
    .eq('email', cleanEmail)
    .maybeSingle<ProfileRow>();

  if (profErr || !profile) {
    throw new Error('Account not found for payment fulfillment.');
  }

  const { error: orderErr } = await admin.from('redeemed_orders').insert({
    order_id: uniqueOrderId,
    user_id: profile.id,
    user_email: cleanEmail,
    plan_id: planId,
  });

  if (orderErr) {
    if (orderErr.code === '23505') {
      throw new Error('This payment order has already been redeemed.');
    }
    throw new Error(`Unable to record payment order: ${orderErr.message}`);
  }

  const catalog = PAID_PLAN_CATALOG[planId];
  const nextPlan: BillingPlanId = planId === 'agency-monthly' ? 'agency-monthly' : 'pro-monthly';
  const nextCredits =
    planId === 'agency-monthly' ? 999 : profile.credits_remaining + catalog.creditsGranted;

  const { data: updated, error: updErr } = await admin
    .from('profiles')
    .update({
      plan_id: nextPlan,
      credits_remaining: nextCredits,
      updated_at: new Date().toISOString(),
    })
    .eq('id', profile.id)
    .select('*')
    .single<ProfileRow>();

  if (updErr || !updated) {
    throw new Error('Payment recorded, but failed to update credit balance.');
  }

  return profileToBilling(updated);
}

export async function sbSaveAnalysisToHistory(
  userId: string,
  userEmail: string,
  analysis: ContractAnalysis
): Promise<void> {
  const admin = getSupabaseAdminClient();
  await admin.from('analysis_history').upsert(
    {
      id: analysis.id,
      user_id: userId,
      user_email: userEmail.toLowerCase().trim(),
      document_name: analysis.documentName,
      file_type: analysis.fileType,
      extraction_method: analysis.extractionMethod ?? null,
      perspective: analysis.perspective ?? null,
      overall_risk_score: analysis.overallRiskScore,
      overall_risk_level: analysis.overallRiskLevel,
      word_count: analysis.wordCount,
      provider_used: analysis.providerUsed,
      clause_count: analysis.clauses.length,
      analysis_json: analysis,
      analyzed_at: analysis.analyzedAt,
    },
    { onConflict: 'id' }
  );
}

export async function sbListUserHistory(userId: string): Promise<AnalysisHistorySummary[]> {
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin
    .from('analysis_history')
    .select(
      'id, document_name, file_type, extraction_method, perspective, analyzed_at, overall_risk_score, overall_risk_level, word_count, provider_used, clause_count'
    )
    .eq('user_id', userId)
    .order('analyzed_at', { ascending: false })
    .limit(25);

  if (error || !data) return [];
  return data.map((r) => ({
    id: r.id as string,
    documentName: r.document_name as string,
    fileType: r.file_type as ContractAnalysis['fileType'],
    extractionMethod: (r.extraction_method as ContractAnalysis['extractionMethod']) || undefined,
    perspective: (r.perspective as ContractAnalysis['perspective']) || undefined,
    analyzedAt: r.analyzed_at as string,
    overallRiskScore: Number(r.overall_risk_score ?? 0),
    overallRiskLevel: r.overall_risk_level as ContractAnalysis['overallRiskLevel'],
    wordCount: Number(r.word_count ?? 0),
    providerUsed: r.provider_used as ContractAnalysis['providerUsed'],
    clauseCount: Number(r.clause_count ?? 0),
  }));
}

export async function sbGetUserHistoryItem(
  userId: string,
  analysisId: string
): Promise<AnalysisHistoryRecord | null> {
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin
    .from('analysis_history')
    .select('*')
    .eq('user_id', userId)
    .eq('id', analysisId)
    .maybeSingle();

  if (error || !data) return null;
  return {
    id: data.id as string,
    userEmail: data.user_email as string,
    documentName: data.document_name as string,
    fileType: data.file_type as ContractAnalysis['fileType'],
    extractionMethod: (data.extraction_method as ContractAnalysis['extractionMethod']) || undefined,
    perspective: (data.perspective as ContractAnalysis['perspective']) || undefined,
    analyzedAt: data.analyzed_at as string,
    overallRiskScore: Number(data.overall_risk_score ?? 0),
    overallRiskLevel: data.overall_risk_level as ContractAnalysis['overallRiskLevel'],
    wordCount: Number(data.word_count ?? 0),
    providerUsed: data.provider_used as ContractAnalysis['providerUsed'],
    clauseCount: Number(data.clause_count ?? 0),
    analysis: data.analysis_json as ContractAnalysis,
  };
}

export async function sbDeleteUserHistoryItem(
  userId: string,
  analysisId: string
): Promise<boolean> {
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin
    .from('analysis_history')
    .delete()
    .eq('user_id', userId)
    .eq('id', analysisId)
    .select('id');

  if (error) return false;
  return Array.isArray(data) && data.length > 0;
}

export async function sbClearUserHistory(userId: string): Promise<void> {
  const admin = getSupabaseAdminClient();
  await admin.from('analysis_history').delete().eq('user_id', userId);
}

export async function sbGetAdminOverview(providerDefault: LLMProviderName) {
  const admin = getSupabaseAdminClient();

  const [profilesRes, auditRes, analysesCountRes, highRiskCountRes] = await Promise.all([
    admin.from('profiles').select('*').order('created_at', { ascending: false }),
    admin.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(50),
    admin.from('analysis_history').select('id', { count: 'exact', head: true }),
    admin
      .from('analysis_history')
      .select('id', { count: 'exact', head: true })
      .eq('overall_risk_level', 'High'),
  ]);

  const users = ((profilesRes.data as ProfileRow[] | null) ?? []).map(profileToAuthUser);
  const recentActivity: AuditLogEntry[] = (auditRes.data ?? []).map((row) => ({
    id: row.id as string,
    timestamp: row.created_at as string,
    userEmail: row.user_email as string,
    userRole: row.user_role as UserRole,
    action: row.action as AuditLogEntry['action'],
    detail: row.detail as string,
    riskLevel: (row.risk_level as AuditLogEntry['riskLevel']) || undefined,
  }));

  return {
    stats: {
      totalUsers: users.length,
      adminUsers: users.filter((u) => u.role === 'admin').length,
      totalAnalyses: analysesCountRes.count ?? 0,
      highRiskCount: highRiskCountRes.count ?? 0,
      providerDefault,
    },
    users,
    recentActivity,
  };
}

export async function sbUpdateUserCreditsByAdmin(
  userId: string,
  updates: { creditsRemaining?: number; planId?: BillingPlanId }
): Promise<AuthUser> {
  const admin = getSupabaseAdminClient();
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };

  if (
    typeof updates.creditsRemaining === 'number' &&
    Number.isFinite(updates.creditsRemaining) &&
    updates.creditsRemaining >= 0
  ) {
    patch.credits_remaining = Math.floor(updates.creditsRemaining);
  }
  if (updates.planId && ['pay-per-doc', 'pro-monthly', 'agency-monthly'].includes(updates.planId)) {
    patch.plan_id = updates.planId;
  }

  const { data, error } = await admin
    .from('profiles')
    .update(patch)
    .eq('id', userId)
    .select('*')
    .maybeSingle<ProfileRow>();

  if (error || !data) {
    throw new Error('User not found.');
  }
  return profileToAuthUser(data);
}
