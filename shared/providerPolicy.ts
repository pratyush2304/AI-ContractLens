import type { BillingPlanId, LLMProviderName, UserRole } from './types.js';

export interface ProviderOptionMeta {
  id: LLMProviderName;
  label: string;
  description: string;
}

export const ALL_PROVIDER_OPTIONS: ProviderOptionMeta[] = [
  {
    id: 'auto',
    label: 'Auto (Server default)',
    description: 'Uses the server-configured default risk analyzer automatically.',
  },
  {
    id: 'heuristic-demo',
    label: 'Built-in Clause Risk Engine (Local AI)',
    description: 'Deterministic local rule engine with zero external data transfer.',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    description: 'Deep LLM reasoning powered by Google Gemini.',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    description: 'Deep LLM reasoning powered by OpenAI models.',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    description: 'Deep LLM reasoning powered by Anthropic Claude models.',
  },
];

export interface ProviderPolicyEntry extends ProviderOptionMeta {
  visible: boolean;
  locked: boolean;
  requiredTier?: 'Pro Credit Pack' | 'Agency Unlimited';
}

/**
 * Computes provider visibility and lock state by subscription tier:
 * - Starter Free (`pay-per-doc`): Only `auto` is open; all others are visible & locked.
 * - Pro Credit Pack (`pro-monthly`): Shows `auto`, `heuristic-demo`, and `gemini` open; omits `openai` and `anthropic`.
 * - Agency Unlimited (`agency-monthly`) / Admin: All engines visible and unlocked.
 */
export function getProviderPolicyForPlan(
  planId: BillingPlanId,
  role: UserRole = 'user'
): ProviderPolicyEntry[] {
  if (role === 'admin' || planId === 'agency-monthly') {
    return ALL_PROVIDER_OPTIONS.map((opt) => ({
      ...opt,
      visible: true,
      locked: false,
    }));
  }

  if (planId === 'pro-monthly') {
    return ALL_PROVIDER_OPTIONS.filter(
      (opt) => opt.id !== 'openai' && opt.id !== 'anthropic'
    ).map((opt) => ({
      ...opt,
      visible: true,
      locked: false,
    }));
  }

  // Starter Free (`pay-per-doc`)
  return ALL_PROVIDER_OPTIONS.map((opt) => {
    const isAuto = opt.id === 'auto';
    return {
      ...opt,
      visible: true,
      locked: !isAuto,
      requiredTier: isAuto
        ? undefined
        : opt.id === 'openai' || opt.id === 'anthropic'
        ? 'Agency Unlimited'
        : 'Pro Credit Pack',
    };
  });
}

export function isProviderAllowedForPlan(
  provider: LLMProviderName,
  planId: BillingPlanId,
  role: UserRole = 'user'
): { allowed: true } | { allowed: false; reason: string } {
  if (role === 'admin' || planId === 'agency-monthly') {
    return { allowed: true };
  }

  if (planId === 'pro-monthly') {
    if (provider === 'openai' || provider === 'anthropic') {
      return {
        allowed: false,
        reason: `${provider === 'openai' ? 'OpenAI' : 'Anthropic Claude'} requires the Agency Unlimited plan.`,
      };
    }
    return { allowed: true };
  }

  // Starter Free (`pay-per-doc`)
  if (provider !== 'auto') {
    return {
      allowed: false,
      reason:
        'Starter Free accounts can only use Auto (Server default). Upgrade to Pro Credit Pack or Agency Unlimited to select specific engines.',
    };
  }
  return { allowed: true };
}
