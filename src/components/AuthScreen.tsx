import { AlertCircle, CheckCircle2, KeyRound, Lock, ShieldCheck, UserPlus } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { AuthUser, BillingState } from '../../shared/types';
import { fetchAuthProviders, loginUser, registerUser } from '../api/client';

interface AuthScreenProps {
  onAuthenticated: (user: AuthUser, billing: BillingState) => void;
}

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleInfo, setGoogleInfo] = useState<{
    googleEnabled: boolean;
    googleRedirectUri: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const nameId = useId();
  const emailId = useId();
  const passwordId = useId();

  useEffect(() => {
    fetchAuthProviders()
      .then((p) =>
        setGoogleInfo({
          googleEnabled: p.googleEnabled,
          googleRedirectUri: p.googleRedirectUri,
        })
      )
      .catch(() => setGoogleInfo({ googleEnabled: false, googleRedirectUri: '' }));

    const params = new URLSearchParams(window.location.search);
    const oauthErr = params.get('auth_error');
    if (oauthErr) {
      setError(oauthErr);
      params.delete('auth_error');
      const nextUrl =
        window.location.pathname + (params.toString() ? `?${params.toString()}` : '');
      window.history.replaceState({}, '', nextUrl);
    }
  }, []);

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

  const handleGoogleLogin = () => {
    if (googleInfo && !googleInfo.googleEnabled) {
      const uriHint = googleInfo.googleRedirectUri
        ? ` Authorized redirect URI to register in Google Cloud Console: ${googleInfo.googleRedirectUri}`
        : '';
      setError(
        `Google Sign-In needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET set in your environment variables.${uriHint}`
      );
      return;
    }
    window.location.assign('/api/auth/google');
  };

  return (
    <div className="upload-grid">
      <section className="card card-elevated" aria-labelledby="auth-heading">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.75rem',
            marginBottom: '1.15rem',
          }}
        >
          <h2 id="auth-heading" style={{ margin: 0 }}>
            {mode === 'login' ? 'Welcome back' : 'Create your free account'}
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

        <button
          type="button"
          className="btn google-btn"
          onClick={handleGoogleLogin}
          disabled={loading}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
            />
          </svg>
          <span>Continue with Google</span>
        </button>

        <div className="auth-divider" aria-hidden="true">
          <span>or continue with email</span>
        </div>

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

      <aside className="card card-feature" aria-labelledby="benefits-heading">
        <span className="eyebrow-pill">Built for Freelancers, Startups &amp; Agencies</span>
        <h2 id="benefits-heading" style={{ marginTop: '0.65rem', fontSize: '1.22rem' }}>
          Review contracts with confidence before you sign
        </h2>
        <p style={{ marginTop: 0, color: 'var(--ink-secondary)', fontSize: '0.92rem' }}>
          Sign in with Google or email to get <strong>5 free contract review credits</strong>.
          Upgrade anytime for Pro Credit Packs or Unlimited Agency reviews.
        </p>

        <ul className="sample-list">
          <li className="sample-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <CheckCircle2 size={16} color="var(--std-ink)" aria-hidden="true" />
              <strong>Plain-English Clause &amp; Risk Breakdown</strong>
            </div>
            <p>
              Spot Net-60 payment traps, auto-renewals, broad IP assignments, and missing
              safeguards—with verified verbatim citations.
            </p>
          </li>

          <li className="sample-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Lock size={16} color="var(--accent)" aria-hidden="true" />
              <strong>In-Memory Processing &amp; Content Validation</strong>
            </div>
            <p>
              Uploaded PDF/DOCX files are validated by content signature, processed in memory, and
              never replace qualified legal advice.
            </p>
          </li>

          <li className="sample-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <ShieldCheck size={16} color="var(--accent)" aria-hidden="true" />
              <strong>Deadlines, Version Diff &amp; Lawyer Prep</strong>
            </div>
            <p>
              Export calendar reminders (<code>.ics</code>), compare v1 vs. v2 redlines, and copy
              prioritized questions for your lawyer.
            </p>
          </li>
        </ul>
      </aside>
    </div>
  );
}
