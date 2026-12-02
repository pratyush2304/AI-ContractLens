import { AlertCircle, CheckCircle2, KeyRound, Lock, ShieldCheck, UserPlus } from 'lucide-react';
import { useId, useState } from 'react';
import type { AuthUser, BillingState } from '../../shared/types';
import { loginUser, registerUser } from '../api/client';

interface AuthScreenProps {
  onAuthenticated: (user: AuthUser, billing: BillingState) => void;
}

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nameId = useId();
  const emailId = useId();
  const passwordId = useId();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res =
        mode === 'login'
          ? await loginUser({ email, password })
          : await registerUser({ name, email, password });
      onAuthenticated(res.user, res.billing);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="upload-grid">
      <section className="card" aria-labelledby="auth-heading">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.75rem',
            marginBottom: '1rem',
          }}
        >
          <h2 id="auth-heading" style={{ margin: 0 }}>
            {mode === 'login' ? 'Sign in to ContractLens AI' : 'Create your free account'}
          </h2>
          <div className="mode-nav" role="group" aria-label="Authentication mode">
            <button
              type="button"
              aria-pressed={mode === 'login'}
              onClick={() => {
                setMode('login');
                setError(null);
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              aria-pressed={mode === 'register'}
              onClick={() => {
                setMode('register');
                setError(null);
              }}
            >
              Create Account
            </button>
          </div>
        </div>

        {error && (
          <div className="alert-error" role="alert">
            <AlertCircle size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          {mode === 'register' && (
            <div className="field-group">
              <label htmlFor={nameId}>Full Name</label>
              <input
                id={nameId}
                className="field-input"
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                minLength={2}
                placeholder="Jane Freelancer"
              />
            </div>
          )}

          <div className="field-group">
            <label htmlFor={emailId}>Email Address</label>
            <input
              id={emailId}
              className="field-input"
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder="you@studio.com"
            />
          </div>

          <div className="field-group">
            <label htmlFor={passwordId}>Password</label>
            <input
              id={passwordId}
              className="field-input"
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={6}
              placeholder="Minimum 6 characters"
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            disabled={loading}
            style={{ width: '100%' }}
          >
            {mode === 'login' ? (
              <KeyRound size={16} aria-hidden="true" />
            ) : (
              <UserPlus size={16} aria-hidden="true" />
            )}
            {loading
              ? 'Authenticating…'
              : mode === 'login'
              ? 'Sign In'
              : 'Create Free Account (5 Credits)'}
          </button>
        </form>
      </section>

      <aside className="card" aria-labelledby="benefits-heading">
        <h2 id="benefits-heading" style={{ marginTop: 0, fontSize: '1.1rem' }}>
          Review contracts with confidence before you sign
        </h2>
        <p style={{ marginTop: 0, color: 'var(--ink-secondary)', fontSize: '0.9rem' }}>
          Create a free account to start with <strong>5 document review credits</strong>, or sign in
          to access your workspace.
        </p>

        <ul className="sample-list">
          <li className="sample-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <CheckCircle2 size={16} color="var(--std-ink)" aria-hidden="true" />
              <strong>Plain-English Clause &amp; Risk Breakdown</strong>
            </div>
            <p>
              Upload PDF or DOCX contracts to spot Net-60 payment traps, auto-renewals, broad IP
              assignments, and missing safeguards—with verified verbatim citations.
            </p>
          </li>

          <li className="sample-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Lock size={16} color="var(--accent)" aria-hidden="true" />
              <strong>In-Memory Processing &amp; Content Validation</strong>
            </div>
            <p>
              Uploaded documents are checked by file signature, processed in memory without disk
              retention, and never replace qualified legal counsel.
            </p>
          </li>

          <li className="sample-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <ShieldCheck size={16} color="var(--accent)" aria-hidden="true" />
              <strong>Deadlines, Version Diff &amp; Lawyer Prep</strong>
            </div>
            <p>
              Export calendar reminders (<code>.ics</code>), compare v1 vs. v2 redlines, and copy
              prioritized questions to discuss with your attorney.
            </p>
          </li>
        </ul>
      </aside>
    </div>
  );
}
