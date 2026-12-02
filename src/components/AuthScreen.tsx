import { AlertCircle, KeyRound, Shield, UserCheck, UserPlus } from 'lucide-react';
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

  const fillDemo = (role: 'user' | 'admin') => {
    setMode('login');
    setError(null);
    if (role === 'admin') {
      setEmail('admin@contractlens.ai');
      setPassword('Admin@2026');
    } else {
      setEmail('demo@contractlens.ai');
      setPassword('Demo@2026');
    }
  };

  return (
    <div className="upload-grid">
      <section className="card" aria-labelledby="auth-heading">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
          <h2 id="auth-heading" style={{ margin: 0 }}>
            {mode === 'login' ? 'Sign in to ContractLens AI' : 'Create your account'}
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

          <button type="submit" className="btn btn-primary" disabled={loading} style={{ width: '100%' }}>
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

      <aside className="card" aria-labelledby="demo-accounts-heading">
        <h2 id="demo-accounts-heading" style={{ marginTop: 0, fontSize: '1.1rem' }}>
          Quick Access &amp; Admin Login
        </h2>
        <p style={{ marginTop: 0, color: 'var(--ink-secondary)', fontSize: '0.9rem' }}>
          Use a standard user account to test contract reviews, or sign in with the Admin login to
          manage users, credits, and review activity.
        </p>

        <ul className="sample-list">
          <li className="sample-card">
            <div className="sample-card-top">
              <h3>Standard User Login</h3>
              <span className="sample-audience">role: user</span>
            </div>
            <p>
              Email: <code>demo@contractlens.ai</code>
              <br />
              Password: <code>Demo@2026</code>
            </p>
            <div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => fillDemo('user')}
              >
                <UserCheck size={14} aria-hidden="true" />
                Fill User Credentials
              </button>
            </div>
          </li>

          <li className="sample-card">
            <div className="sample-card-top">
              <h3>Administrator Login</h3>
              <span className="sample-audience" style={{ background: '#dbeafe', color: '#1e40af' }}>
                role: admin
              </span>
            </div>
            <p>
              Email: <code>admin@contractlens.ai</code>
              <br />
              Password: <code>Admin@2026</code>
            </p>
            <div>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => fillDemo('admin')}
              >
                <Shield size={14} aria-hidden="true" />
                Fill Admin Credentials
              </button>
            </div>
          </li>
        </ul>
      </aside>
    </div>
  );
}
