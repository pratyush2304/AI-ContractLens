import { AlertCircle, Check, CreditCard, Lock, ShieldCheck, Sparkles, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import type { BillingState, CheckoutInitResponse } from '../../shared/types';
import { confirmCheckoutPurchase, createCheckoutSession } from '../api/client';
import { useDialogControl } from '../hooks/useDialogControl';

interface CheckoutModalProps {
  open: boolean;
  billing: BillingState;
  stripeEnabled: boolean;
  onClose: () => void;
  onPurchased: (nextBilling: BillingState) => void;
}

const TIERS: {
  id: 'pay-per-doc' | 'pro-monthly' | 'agency-monthly';
  name: string;
  price: string;
  cadence: string;
  badge: string;
  description: string;
  features: string[];
  purchasable: boolean;
}[] = [
  {
    id: 'pay-per-doc',
    name: 'Starter Free',
    price: '₹0',
    cadence: 'on signup',
    badge: 'Included',
    description: 'Try ContractLens AI with 5 starter credits.',
    features: [
      '5 contract risk reviews (PDF & OCR)',
      'Auto (Server default) AI engine',
      'Lawyer prep questions & History',
    ],
    purchasable: false,
  },
  {
    id: 'pro-monthly',
    name: 'Pro Credit Pack',
    price: '₹2000',
    cadence: 'one-time / mo',
    badge: 'Popular',
    description: 'Built for active freelancers & growing startups.',
    features: [
      '+30 document review credits',
      'Local AI & Google Gemini engines',
      'Version redline diff & .ics / .md exports',
    ],
    purchasable: true,
  },
  {
    id: 'agency-monthly',
    name: 'Agency Unlimited',
    price: '₹5000',
    cadence: 'per month',
    badge: 'Best Value',
    description: 'Unlimited contract reviews for agencies & SMBs.',
    features: [
      'Unlimited reviews & comparisons',
      'All AI engines (OpenAI, Claude, Gemini, Local AI)',
      'Priority analysis engine support',
    ],
    purchasable: true,
  },
];

export function CheckoutModal({
  open,
  billing,
  stripeEnabled,
  onClose,
  onPurchased,
}: CheckoutModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useDialogControl(dialogRef, open);

  const cardNameId = useId();
  const cardNumId = useId();

  const [pendingOrder, setPendingOrder] = useState<CheckoutInitResponse | null>(null);
  const [cardholderName, setCardholderName] = useState('');
  const [cardNumber, setCardNumber] = useState('4242 4242 4242 4242');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleStartCheckout = async (planId: 'pro-monthly' | 'agency-monthly') => {
    setLoading(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const init = await createCheckoutSession(planId);
      if (init.mode === 'stripe' && init.checkoutUrl) {
        window.location.assign(init.checkoutUrl);
        return;
      }
      setPendingOrder(init);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to initialize checkout.');
    } finally {
      setLoading(false);
    }
  };

  const handleCompletePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingOrder?.orderToken) return;
    setLoading(true);
    setError(null);
    try {
      const digits = cardNumber.replace(/\D/g, '');
      const last4 = digits.slice(-4) || '4242';
      const result = await confirmCheckoutPurchase({
        orderToken: pendingOrder.orderToken,
        cardLast4: last4,
      });
      onPurchased(result.billing);
      setSuccessMsg(
        `Purchase complete! Unlocked ${pendingOrder.planName} (${pendingOrder.creditsLabel}).`
      );
      setPendingOrder(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment confirmation failed.');
    } finally {
      setLoading(false);
    }
  };

  const resetAndClose = () => {
    setPendingOrder(null);
    setError(null);
    setSuccessMsg(null);
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="checkout-dialog-title"
      closedby="any"
      onClose={resetAndClose}
    >
      <div className="dialog-inner">
        <div className="dialog-header">
          <div>
            <h1 id="checkout-dialog-title">Upgrade Credits &amp; Paid Tiers</h1>
            <p style={{ margin: '0.25rem 0 0', fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
              Active plan: <strong>{billing.planId}</strong> ·{' '}
              {billing.planId === 'agency-monthly'
                ? 'Unlimited document reviews'
                : `${billing.creditsRemaining} credits remaining`}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={resetAndClose}
            aria-label="Close upgrade dialog"
          >
            <X size={16} aria-hidden="true" />
            Close
          </button>
        </div>

        {error && (
          <div className="alert-error" role="alert">
            <AlertCircle size={18} aria-hidden="true" style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div
            className="privacy-notice"
            role="status"
            style={{
              background: 'var(--std-bg)',
              borderColor: 'var(--std-border)',
              color: 'var(--std-ink)',
            }}
          >
            <ShieldCheck size={18} aria-hidden="true" style={{ flexShrink: 0 }} />
            <span>{successMsg}</span>
          </div>
        )}

        {!pendingOrder ? (
          <>
            <div className="pricing-grid">
              {TIERS.map((tier) => {
                const isCurrent = billing.planId === tier.id;
                return (
                  <div key={tier.id} className="plan-card tilt-surface" data-active={isCurrent}>
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                        <span className="tier-badge">{tier.badge}</span>
                      </div>
                      <h2 style={{ margin: '0.55rem 0 0', fontSize: '1.08rem' }}>{tier.name}</h2>
                      <p className="plan-price">
                        {tier.price}{' '}
                        <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--ink-muted)' }}>
                          {tier.cadence}
                        </span>
                      </p>
                      <p style={{ margin: '0 0 0.6rem', fontSize: '0.83rem', color: 'var(--ink-secondary)' }}>
                        {tier.description}
                      </p>
                      <ul className="tier-features">
                        {tier.features.map((f) => (
                          <li key={f}>
                            <Check size={14} color="var(--std-ink)" aria-hidden="true" />
                            <span>{f}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {tier.purchasable ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        disabled={loading}
                        onClick={() =>
                          void handleStartCheckout(tier.id as 'pro-monthly' | 'agency-monthly')
                        }
                        autoFocus={tier.id === 'pro-monthly'}
                      >
                        <Sparkles size={14} aria-hidden="true" />
                        {isCurrent ? `Buy Again (${tier.price})` : `Purchase ${tier.price}`}
                      </button>
                    ) : (
                      <span className="btn btn-sm" style={{ opacity: 0.7, cursor: 'default' }}>
                        Starter Tier
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="checkout-footer-note">
              <Lock size={14} aria-hidden="true" />
              <span>
                {stripeEnabled
                  ? 'Live Stripe Checkout is enabled for INR card payments.'
                  : 'Running in Sandbox Checkout mode (add STRIPE_SECRET_KEY in environment variables for live Stripe payments).'}
              </span>
            </div>
          </>
        ) : (
          <form onSubmit={handleCompletePurchase} className="checkout-panel">
            <div className="checkout-summary-bar">
              <div>
                <strong>{pendingOrder.planName}</strong>
                <div style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
                  {pendingOrder.creditsLabel}
                </div>
              </div>
              <div style={{ fontSize: '1.35rem', fontWeight: 800 }}>
                ₹{pendingOrder.amountInr}
              </div>
            </div>

            <div className="field-group">
              <label htmlFor={cardNameId}>Cardholder Name</label>
              <input
                id={cardNameId}
                className="field-input"
                type="text"
                autoComplete="cc-name"
                value={cardholderName}
                onChange={(e) => setCardholderName(e.target.value)}
                placeholder="Jordan Taylor"
                required
                minLength={2}
                autoFocus
              />
            </div>

            <div className="field-group">
              <label htmlFor={cardNumId}>Test Card Number (Sandbox Mode)</label>
              <input
                id={cardNumId}
                className="field-input"
                type="text"
                inputMode="numeric"
                value={cardNumber}
                onChange={(e) => setCardNumber(e.target.value)}
                required
                minLength={12}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn"
                onClick={() => setPendingOrder(null)}
                disabled={loading}
              >
                Back to Plans
              </button>
              <button type="submit" className="btn btn-primary" disabled={loading}>
                <CreditCard size={16} aria-hidden="true" />
                {loading
                  ? 'Processing Payment…'
                  : `Confirm Purchase (₹${pendingOrder.amountInr})`}
              </button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
