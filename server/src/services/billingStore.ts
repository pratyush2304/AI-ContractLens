import crypto from 'node:crypto';
import type { BillingPlanId, BillingState, CheckoutInitResponse } from '../../../shared/types.js';
import {
  signGenericPayload,
  syncUserBillingRecord,
  verifyGenericPayload,
} from './authStore.js';
import { loadStoreSnapshot, saveStoreSnapshot } from './persistence.js';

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

interface PersistedBillingData {
  billingByUser: Record<string, BillingState>;
  redeemedOrderIds: string[];
}

const BILLING_FILE = 'contractlens-billing.json';
const billingByUser = new Map<string, BillingState>();
const redeemedOrderIds = new Set<string>();
let initialized = false;
let disablePersistence = false;

function ensureInitialized(): void {
  if (initialized) return;
  initialized = true;
  if (disablePersistence) return;

  const snapshot = loadStoreSnapshot<PersistedBillingData>(BILLING_FILE);
  if (snapshot) {
    if (snapshot.billingByUser && typeof snapshot.billingByUser === 'object') {
      for (const [email, state] of Object.entries(snapshot.billingByUser)) {
        if (state && typeof state.creditsRemaining === 'number') {
          billingByUser.set(email.toLowerCase().trim(), state);
        }
      }
    }
    if (Array.isArray(snapshot.redeemedOrderIds)) {
      for (const id of snapshot.redeemedOrderIds) {
        if (typeof id === 'string') redeemedOrderIds.add(id);
      }
    }
  }
}

function persistBillingState(): void {
  if (disablePersistence) return;
  const obj: Record<string, BillingState> = {};
  for (const [email, state] of billingByUser.entries()) {
    obj[email] = state;
  }
  saveStoreSnapshot(
    {
      billingByUser: obj,
      redeemedOrderIds: Array.from(redeemedOrderIds).slice(-500),
    } satisfies PersistedBillingData,
    BILLING_FILE
  );
}

export function resetBillingInitializedForReload(): void {
  initialized = false;
  billingByUser.clear();
  redeemedOrderIds.clear();
  ensureInitialized();
}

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
  ensureInitialized();
  const key = userEmail.toLowerCase().trim();
  const existing = billingByUser.get(key);
  if (existing) return { ...existing };
  const initial = defaultBillingForUser(isAdmin);
  billingByUser.set(key, initial);
  persistBillingState();
  return { ...initial };
}

export function createSandboxCheckoutOrder(
  userEmail: string,
  planId: PaidPlanId
): CheckoutInitResponse {
  ensureInitialized();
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
  ensureInitialized();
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
  persistBillingState();
  return { ...next };
}

export function verifySandboxOrderToken(
  userEmail: string,
  orderToken: string
): { planId: PaidPlanId; orderId: string } {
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
  return { planId: parsed.planId, orderId: parsed.orderId };
}

export function completeSandboxOrder(userEmail: string, orderToken: string): {
  billing: BillingState;
  planId: PaidPlanId;
  orderId: string;
} {
  ensureInitialized();
  const { planId, orderId } = verifySandboxOrderToken(userEmail, orderToken);
  const billing = redeemPurchaseForUser(userEmail, planId, orderId);
  return { billing, planId, orderId };
}

/**
 * Verifies Stripe webhook HMAC-SHA256 `Stripe-Signature` header (`t=...,v1=...`)
 * with 5-minute replay tolerance and timing-safe comparison.
 */
export function verifyStripeWebhookSignature(
  rawBody: Buffer,
  signatureHeader: string,
  webhookSecret: string
): boolean {
  if (!signatureHeader || !webhookSecret) return false;
  const parts = signatureHeader.split(',').map((s) => s.trim());
  let timestamp = '';
  const signatures: string[] = [];

  for (const part of parts) {
    const [k, v] = part.split('=');
    if (k === 't' && v) timestamp = v;
    if (k === 'v1' && v) signatures.push(v);
  }

  const tsNum = Number(timestamp);
  if (!timestamp || !Number.isFinite(tsNum) || signatures.length === 0) {
    return false;
  }

  const ageSeconds = Math.abs(Math.floor(Date.now() / 1000) - tsNum);
  if (ageSeconds > 300) {
    return false;
  }

  const signedPayload = `${timestamp}.${rawBody.toString('utf8')}`;
  const expectedSig = crypto
    .createHmac('sha256', webhookSecret)
    .update(signedPayload, 'utf8')
    .digest('hex');

  const expectedBuf = Buffer.from(expectedSig, 'hex');
  return signatures.some((sig) => {
    try {
      const actualBuf = Buffer.from(sig, 'hex');
      return (
        actualBuf.length === expectedBuf.length &&
        crypto.timingSafeEqual(actualBuf, expectedBuf)
      );
    } catch {
      return false;
    }
  });
}

export function setExactBillingForUser(
  userEmail: string,
  updates: { creditsRemaining?: number; planId?: BillingPlanId }
): BillingState {
  ensureInitialized();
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
  persistBillingState();
  return { ...next };
}

/**
 * Atomically checks and reserves 1 credit synchronously BEFORE file parsing or AI execution
 * so parallel concurrent uploads cannot double-spend the last remaining credit.
 */
export function reserveAnalysisCredit(
  userEmail = 'default',
  isAdmin = false
): { allowed: boolean; billing: BillingState; reservedCredit: boolean } {
  ensureInitialized();
  const key = userEmail.toLowerCase().trim();
  const current = getBillingState(key, isAdmin);

  if (current.planId === 'agency-monthly' || isAdmin) {
    const next: BillingState = {
      ...current,
      documentsAnalyzedThisMonth: current.documentsAnalyzedThisMonth + 1,
    };
    billingByUser.set(key, next);
    persistBillingState();
    return { allowed: true, billing: { ...next }, reservedCredit: false };
  }

  if (current.creditsRemaining <= 0) {
    return { allowed: false, billing: { ...current }, reservedCredit: false };
  }

  const next: BillingState = {
    ...current,
    creditsRemaining: current.creditsRemaining - 1,
    documentsAnalyzedThisMonth: current.documentsAnalyzedThisMonth + 1,
  };
  billingByUser.set(key, next);
  syncUserBillingRecord(key, next.planId, next.creditsRemaining);
  persistBillingState();
  return { allowed: true, billing: { ...next }, reservedCredit: true };
}

export function refundReservedAnalysisCredit(
  userEmail = 'default',
  isAdmin = false
): BillingState {
  ensureInitialized();
  const key = userEmail.toLowerCase().trim();
  const current = getBillingState(key, isAdmin);

  if (current.planId === 'agency-monthly' || isAdmin) {
    return { ...current };
  }

  const next: BillingState = {
    ...current,
    creditsRemaining: current.creditsRemaining + 1,
    documentsAnalyzedThisMonth: Math.max(0, current.documentsAnalyzedThisMonth - 1),
  };
  billingByUser.set(key, next);
  syncUserBillingRecord(key, next.planId, next.creditsRemaining);
  persistBillingState();
  return { ...next };
}

export function resetBillingForTests(): void {
  disablePersistence = true;
  initialized = false;
  billingByUser.clear();
  redeemedOrderIds.clear();
}
