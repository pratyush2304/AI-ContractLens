import { AlertCircle, Eye, EyeOff, KeyRound, Lock, ShieldCheck, UserPlus } from 'lucide-react';
import { lazy, Suspense, useId, useState } from 'react';
import {
  validateAccountName,
  validateAuthEmail,
  validatePasswordInput,
} from '../../shared/authValidation';
import type { AuthUser, BillingState } from '../../shared/types';
import { loginUser, registerUser } from '../api/client';

const Hero3DStage = lazy(() =>
  import('./Hero3DStage').then((m) => ({ default: m.Hero3DStage }))
);

interface AuthScreenProps {
  onAuthenticated: (user: AuthUser, billing: BillingState) => void;
}

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nameId = useId();
  const emailId = useId();
  const passwordId = useId();
  const confirmId = useId();

  const switchMode = (next: 'login' | 'register') => {
    setMode(next);
    setError(null);
    setConfirmPassword('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const emailCheck = validateAuthEmail(email, { forRegistration: mode === 'register' });
    if (!emailCheck.ok) {
      setError(emailCheck.error);
      return;
    }

    let cleanName = '';
    if (mode === 'register') {
      const nameCheck = validateAccountName(name);
      if (!nameCheck.ok) {
        setError(nameCheck.error);
        return;
      }
      cleanName = nameCheck.value;

      const pwdCheck = validatePasswordInput(password, { forRegistration: true });
      if (!pwdCheck.ok) {
        setError(pwdCheck.error);
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match. Please re-enter your password.');
        return;
      }
    } else {
      const pwdCheck = validatePasswordInput(password, { forRegistration: false });
      if (!pwdCheck.ok) {
        setError('Please enter a valid password (at least 6 characters).');
        return;
      }
    }

    setLoading(true);
    try {
      const res =
        mode === 'login'
          ? await loginUser({ email: emailCheck.value, password })
          : await registerUser({ name: cleanName, email: emailCheck.value, password });
      onAuthenticated(res.user, res.billing);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-stage-grid">
      <div className="auth-shell">
        <section className="card card-elevated auth-card" aria-labelledby="auth-heading">
        <div className="auth-header">
          <h2 id="auth-heading" style={{ margin: 0, fontSize: '1.25rem' }}>
            {mode === 'login' ? 'Sign in' : 'Create account'}
          </h2>
          <div className="mode-nav" role="group" aria-label="Authentication mode">
            <button
              type="button"
              aria-pressed={mode === 'login'}
              onClick={() => switchMode('login')}
            >
              Sign In
            </button>
            <button
              type="button"
              aria-pressed={mode === 'register'}
              onClick={() => switchMode('register')}
            >
              Create Account
            </button>
          </div>
        </div>

        <p style={{ margin: '0 0 1.15rem', fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
          {mode === 'login'
            ? 'Enter your email and password to access your contract workspace.'
            : 'Start with 5 free contract review credits. No card required.'}
        </p>

        {error && (
          <div className="alert-error" role="alert">
            <AlertCircle size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate>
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
                maxLength={60}
                placeholder="Jordan Taylor"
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
              placeholder={
                mode === 'register' ? 'you@gmail.com or you@outlook.com' : 'you@company.com'
              }
            />
            {mode === 'register' && (
              <span style={{ fontSize: '0.74rem', color: 'var(--ink-secondary)', marginTop: '0.15rem' }}>
                Account creation accepts <code>@gmail.com</code> or <code>@outlook.com</code> addresses only.
              </span>
            )}
          </div>

          <div className="field-group">
            <label htmlFor={passwordId}>Password</label>
            <div className="password-input-wrap">
              <input
                id={passwordId}
                className="field-input"
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
                placeholder={mode === 'login' ? 'Enter your password' : 'At least 6 characters'}
              />
              <button
                type="button"
                className="password-toggle-btn"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
              >
                {showPassword ? (
                  <EyeOff size={16} aria-hidden="true" />
                ) : (
                  <Eye size={16} aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {mode === 'register' && (
            <div className="field-group">
              <label htmlFor={confirmId}>Confirm Password</label>
              <input
                id={confirmId}
                className="field-input"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                minLength={6}
                placeholder="Re-enter your password"
              />
            </div>
          )}

          <button
            type="submit"
            className="btn btn-primary"
            disabled={loading}
            style={{ width: '100%', marginTop: '0.25rem' }}
          >
            {mode === 'login' ? (
              <KeyRound size={16} aria-hidden="true" />
            ) : (
              <UserPlus size={16} aria-hidden="true" />
            )}
            {loading
              ? 'Signing in…'
              : mode === 'login'
              ? 'Sign In'
              : 'Create Free Account'}
          </button>
        </form>

        <div className="auth-trust-row">
          <span>
            <Lock size={13} aria-hidden="true" /> In-memory PDF/DOCX review
          </span>
          <span>
            <ShieldCheck size={13} aria-hidden="true" /> Document assistance, not legal advice
          </span>
        </div>
      </section>
      </div>

      <Suspense
        fallback={
          <div className="rams-stage-shell" aria-hidden="true">
            <div className="rams-viewport-card rams-stage-loading">
              <div className="rams-webgl-fallback">
                <p className="rams-fallback-ref">INITIALIZING OPTICAL LENS…</p>
              </div>
            </div>
          </div>
        }
      >
        <Hero3DStage />
      </Suspense>
    </div>
  );
}
