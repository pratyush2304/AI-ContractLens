import type { BillingPlanId, BillingState } from '../../../shared/types.js';

let currentState: BillingState = {
  planId: 'pay-per-doc',
  creditsRemaining: 5,
  monthlyLimit: null,
  documentsAnalyzedThisMonth: 0,
};

export function getBillingState(): BillingState {
  return { ...currentState };
}

export function selectBillingPlan(planId: BillingPlanId): BillingState {
  if (planId === 'pay-per-doc') {
    currentState = {
      ...currentState,
      planId: 'pay-per-doc',
      creditsRemaining: Math.max(currentState.creditsRemaining, 3),
      monthlyLimit: null,
    };
  } else if (planId === 'pro-monthly') {
    currentState = {
      ...currentState,
      planId: 'pro-monthly',
      creditsRemaining: 30,
      monthlyLimit: 30,
    };
  } else if (planId === 'agency-monthly') {
    currentState = {
      ...currentState,
      planId: 'agency-monthly',
      creditsRemaining: 999,
      monthlyLimit: null,
    };
  }
  return getBillingState();
}

export function addDocumentCredits(count = 5): BillingState {
  currentState = {
    ...currentState,
    creditsRemaining: currentState.creditsRemaining + count,
  };
  return getBillingState();
}

export function consumeAnalysisCredit(): { allowed: boolean; billing: BillingState } {
  if (currentState.planId === 'agency-monthly') {
    currentState = {
      ...currentState,
      documentsAnalyzedThisMonth: currentState.documentsAnalyzedThisMonth + 1,
    };
    return { allowed: true, billing: getBillingState() };
  }

  if (currentState.creditsRemaining <= 0) {
    return { allowed: false, billing: getBillingState() };
  }

  currentState = {
    ...currentState,
    creditsRemaining: currentState.creditsRemaining - 1,
    documentsAnalyzedThisMonth: currentState.documentsAnalyzedThisMonth + 1,
  };
  return { allowed: true, billing: getBillingState() };
}

export function resetBillingForTests(): void {
  currentState = {
    planId: 'pay-per-doc',
    creditsRemaining: 5,
    monthlyLimit: null,
    documentsAnalyzedThisMonth: 0,
  };
}
