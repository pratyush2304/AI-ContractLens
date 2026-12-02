import type { BillingPlanId, BillingState } from '../../../shared/types.js';
import { syncUserBillingRecord } from './authStore.js';

const billingByUser = new Map<string, BillingState>();

function defaultBillingForUser(userKey: string, isAdmin = false): BillingState {
  if (isAdmin) {
    return {
      planId: 'agency-monthly',
      creditsRemaining: 999,
      monthlyLimit: null,
      documentsAnalyzedThisMonth: 0,
    };
  }
  return {
    planId: 'pay-per-doc',
    creditsRemaining: 5,
    monthlyLimit: null,
    documentsAnalyzedThisMonth: 0,
  };
  void userKey;
}

export function getBillingState(userEmail = 'default', isAdmin = false): BillingState {
  const key = userEmail.toLowerCase().trim();
  const existing = billingByUser.get(key);
  if (existing) return { ...existing };
  const initial = defaultBillingForUser(key, isAdmin);
  billingByUser.set(key, initial);
  return { ...initial };
}

export function selectBillingPlan(planId: BillingPlanId, userEmail = 'default'): BillingState {
  const key = userEmail.toLowerCase().trim();
  const current = getBillingState(key);
  let next = current;

  if (planId === 'pay-per-doc') {
    next = {
      ...current,
      planId: 'pay-per-doc',
      creditsRemaining: Math.max(current.creditsRemaining, 3),
      monthlyLimit: null,
    };
  } else if (planId === 'pro-monthly') {
    next = {
      ...current,
      planId: 'pro-monthly',
      creditsRemaining: 30,
      monthlyLimit: 30,
    };
  } else if (planId === 'agency-monthly') {
    next = {
      ...current,
      planId: 'agency-monthly',
      creditsRemaining: 999,
      monthlyLimit: null,
    };
  }

  billingByUser.set(key, next);
  syncUserBillingRecord(key, next.planId, next.creditsRemaining);
  return { ...next };
}

export function addDocumentCredits(count = 5, userEmail = 'default'): BillingState {
  const key = userEmail.toLowerCase().trim();
  const current = getBillingState(key);
  const next: BillingState = {
    ...current,
    creditsRemaining: current.creditsRemaining + count,
  };
  billingByUser.set(key, next);
  syncUserBillingRecord(key, next.planId, next.creditsRemaining);
  return { ...next };
}

export function setExactBillingForUser(
  userEmail: string,
  updates: { creditsRemaining?: number; planId?: BillingPlanId }
): BillingState {
  const key = userEmail.toLowerCase().trim();
  const current = getBillingState(key);
  const next: BillingState = {
    ...current,
    planId: updates.planId ?? current.planId,
    creditsRemaining:
      typeof updates.creditsRemaining === 'number'
        ? updates.creditsRemaining
        : current.creditsRemaining,
  };
  billingByUser.set(key, next);
  return { ...next };
}

export function hasAnalysisCredit(
  userEmail = 'default',
  isAdmin = false
): { allowed: boolean; billing: BillingState } {
  const key = userEmail.toLowerCase().trim();
  const current = getBillingState(key, isAdmin);
  if (current.planId === 'agency-monthly' || isAdmin) {
    return { allowed: true, billing: { ...current } };
  }
  return {
    allowed: current.creditsRemaining > 0,
    billing: { ...current },
  };
}

export function consumeAnalysisCredit(
  userEmail = 'default',
  isAdmin = false
): { allowed: boolean; billing: BillingState } {
  const key = userEmail.toLowerCase().trim();
  const current = getBillingState(key, isAdmin);

  if (current.planId === 'agency-monthly' || isAdmin) {
    const next: BillingState = {
      ...current,
      documentsAnalyzedThisMonth: current.documentsAnalyzedThisMonth + 1,
    };
    billingByUser.set(key, next);
    return { allowed: true, billing: { ...next } };
  }

  if (current.creditsRemaining <= 0) {
    return { allowed: false, billing: { ...current } };
  }

  const next: BillingState = {
    ...current,
    creditsRemaining: current.creditsRemaining - 1,
    documentsAnalyzedThisMonth: current.documentsAnalyzedThisMonth + 1,
  };
  billingByUser.set(key, next);
  syncUserBillingRecord(key, next.planId, next.creditsRemaining);
  return { allowed: true, billing: { ...next } };
}

export function resetBillingForTests(): void {
  billingByUser.clear();
}
