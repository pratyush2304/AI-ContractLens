import { Check, CreditCard, X } from 'lucide-react';
import { useRef } from 'react';
import type { BillingPlanId, BillingState } from '../../shared/types';
import { useDialogControl } from '../hooks/useDialogControl';

interface PricingModalProps {
  open: boolean;
  billing: BillingState;
  onClose: () => void;
  onSelectPlan: (planId: BillingPlanId) => void;
  onTopUpCredits: () => void;
}

const PLANS: {
  id: BillingPlanId;
  name: string;
  price: string;
  cadence: string;
  audience: string;
  features: string[];
}[] = [
  {
    id: 'pay-per-doc',
    name: 'Pay-Per-Document',
    price: '$9',
    cadence: 'per contract',
    audience: 'Occasional freelancers',
    features: ['No monthly commitment', 'Full PDF & DOCX risk report', 'Lawyer question checklist'],
  },
  {
    id: 'pro-monthly',
    name: 'Pro Monthly',
    price: '$29',
    cadence: 'per month',
    audience: 'Active freelancers & startups',
    features: ['30 contract reviews / month', 'Unlimited version comparisons', 'Calendar (.ics) deadline export'],
  },
  {
    id: 'agency-monthly',
    name: 'Agency & SMB',
    price: '$79',
    cadence: 'per month',
    audience: 'Agencies & small teams',
    features: ['Unlimited contract reviews', 'Client & vendor redline tracking', 'Shared Markdown & PDF summaries'],
  },
];

export function PricingModal({
  open,
  billing,
  onClose,
  onSelectPlan,
  onTopUpCredits,
}: PricingModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useDialogControl(dialogRef, open);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="pricing-dialog-title"
      closedby="any"
      onClose={onClose}
    >
      <div className="dialog-inner">
        <div className="dialog-header">
          <h1 id="pricing-dialog-title">Plans &amp; Document Credits (SaaS Demo)</h1>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Close plans dialog">
            <X size={16} aria-hidden="true" />
            Close
          </button>
        </div>

        <p style={{ marginTop: 0, color: 'var(--ink-secondary)' }}>
          Current status: <strong>{billing.planId}</strong> ·{' '}
          {billing.planId === 'agency-monthly'
            ? 'Unlimited reviews'
            : `${billing.creditsRemaining} document credit(s) remaining`}{' '}
          · {billing.documentsAnalyzedThisMonth} analyzed this session.
        </p>

        <div className="pricing-grid">
          {PLANS.map((plan) => {
            const active = billing.planId === plan.id;
            return (
              <div key={plan.id} className="plan-card" data-active={active}>
                <div>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--accent)' }}>
                    {plan.audience}
                  </span>
                  <h2 style={{ margin: '0.2rem 0 0', fontSize: '1.05rem' }}>{plan.name}</h2>
                  <p className="plan-price">
                    {plan.price}{' '}
                    <span style={{ fontSize: '0.82rem', fontWeight: 500, color: 'var(--ink-muted)' }}>
                      {plan.cadence}
                    </span>
                  </p>
                  <ul style={{ margin: '0.5rem 0', paddingLeft: '1.1rem', fontSize: '0.85rem', color: 'var(--ink-secondary)' }}>
                    {plan.features.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  className={active ? 'btn btn-sm' : 'btn btn-sm btn-primary'}
                  onClick={() => onSelectPlan(plan.id)}
                  autoFocus={plan.id === 'pro-monthly'}
                >
                  {active ? (
                    <>
                      <Check size={14} aria-hidden="true" />
                      Active Plan
                    </>
                  ) : (
                    `Switch to ${plan.name}`
                  )}
                </button>
              </div>
            );
          })}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', paddingTop: '0.75rem', borderTop: '1px solid var(--border-subtle)' }}>
          <span style={{ fontSize: '0.84rem', color: 'var(--ink-muted)' }}>
            Simulated billing state for MVP testing — no real charges.
          </span>
          <button type="button" className="btn btn-sm" onClick={onTopUpCredits}>
            <CreditCard size={15} aria-hidden="true" />
            Add +5 Demo Credits
          </button>
        </div>
      </div>
    </dialog>
  );
}
