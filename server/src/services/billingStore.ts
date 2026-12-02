import crypto from 'node:crypto';
import type { BillingPlanId, BillingState, CheckoutInitResponse } from '../../../shared/types.js';
import {
  signGenericPayload,
  syncUserBillingRecord,
  verifyGenericPayload,
} from './authStore.js';

export type PaidPlanId = 'pro-monthly' | 'agency-monthly';

export const PAID_PLAN_CATALOG: Record<
  PaidPlanId,
  { name: string; amountInr: number; creditsGranted: number; creditsLabel: string }
> = {
  'pro-monthly': {
    name: 'Pro Credit Pack',
    amountInr: 2000,
    creditsGranted: 30,
    creditsLabel: '+30 Document Credits',
  },
  'agency-monthly': {
    name: 'Agency Unlimited',
    amountInr: 5000,
    creditsGranted: 999,
    creditsLabel: 'Unlimited Document Reviews',
  },
};

interface OrderPayload {
  orderId: string;
  email: string;
  planId: PaidPlanId;
  exp: number;
}

const billingByUser = new Map<string, BillingState>();
const redeemedOrderIds = new Set<string>();

function defaultBillingForUser(isAdmin = false): BillingState {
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
}

export function getBillingState(userEmail = 'default', isAdmin = false): BillingState {
  const key = userEmail.toLowerCase().trim();
  const existing = billingByUser.get(key);
  if (existing) return { ...existing };
  const initial = defaultBillingForUser(isAdmin);
  billingByUser.set(key, initial);
  return { ...initial };
}

export function createSandboxCheckoutOrder(
  userEmail: string,
  planId: PaidPlanId
): CheckoutInitResponse {
  const catalog = PAID_PLAN_CATALOG[planId];
  const orderToken = signGenericPayload({
    orderId: `ord_${crypto.randomBytes(10).toString('hex')}`,
    email: userEmail.toLowerCase().trim(),
    planId,
    exp: Date.now() + 30 * 60 * 1000,
  });

  return {
    mode: 'sandbox',
    planId,
    planName: catalog.name,
    amountInr: catalog.amountInr,
    creditsLabel: catalog.creditsLabel,
    orderToken,
  };
}

export function redeemPurchaseForUser(
  userEmail: string,
  planId: PaidPlanId,
  uniqueOrderId: string
): BillingState {
  if (redeemedOrderIds.has(uniqueOrderId)) {
    throw new Error('This payment order has already been redeemed.');
  }
  redeemedOrderIds.add(uniqueOrderId);

  const key = userEmail.toLowerCase().trim();
  const current = getBillingState(key);
  const catalog = PAID_PLAN_CATALOG[planId];

  const next: BillingState =
    planId === 'agency-monthly'
      ? {
          ...current,
          planId: 'agency-monthly',
          creditsRemaining: 999,
          monthlyLimit: null,
        }
      : {
          ...current,
          planId: 'pro-monthly',
          creditsRemaining: current.creditsRemaining + catalog.creditsGranted,
          monthlyLimit: 30,
        };

  billingByUser.set(key, next);
  syncUserBillingRecord(key, next.planId, next.creditsRemaining);
  return { ...next };
}

export function completeSandboxOrder(userEmail: string, orderToken: string): {
  billing: BillingState;
  planId: PaidPlanId;
  orderId: string;
} {
  const parsed = verifyGenericPayload<OrderPayload>(orderToken);
  if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
    throw new Error('Checkout session expired or invalid. Please start checkout again.');
  }
  if (parsed.email !== userEmail.toLowerCase().trim()) {
    throw new Error('Checkout order does not belong to the signed-in user.');
  }
  if (!(parsed.planId in PAID_PLAN_CATALOG)) {
    throw new Error('Unsupported plan selected.');
  }

  const billing = redeemPurchaseForUser(userEmail, parsed.planId, parsed.orderId);
  return { billing, planId: parsed.planId, orderId: parsed.orderId };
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
  redeemedOrderIds.clear();
}
