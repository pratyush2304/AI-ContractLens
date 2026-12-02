import {
  AlertCircle,
  CreditCard,
  FileSearch,
  GitCompare,
  LogOut,
  RotateCcw,
  Scale,
  Settings2,
  Shield,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import type {
  AuthUser,
  BillingState,
  ContractAnalysis,
  ProviderStatus,
  SampleContract,
} from '../shared/types';
import {
  analyzeTextOrSample,
  analyzeUploadedFile,
  confirmCheckoutPurchase,
  fetchAuthProviders,
  fetchBillingState,
  fetchCurrentUser,
  fetchProviderStatus,
  fetchSamples,
  logoutUser,
  setStoredToken,
  type AnalyzerCredentials,
} from './api/client';
import { AnalysisDashboard } from './components/AnalysisDashboard';
import { AuthScreen } from './components/AuthScreen';
import { CheckoutModal } from './components/CheckoutModal';
import { ProviderModal } from './components/ProviderModal';
import { UploadWorkspace } from './components/UploadWorkspace';

const VersionCompareView = lazy(() =>
  import('./components/VersionCompareView').then((m) => ({ default: m.VersionCompareView }))
);
const AdminDashboard = lazy(() =>
  import('./components/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);

type AppView = 'analyze' | 'compare' | 'admin';

export function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);

  const [view, setView] = useState<AppView>('analyze');
  const [samples, setSamples] = useState<SampleContract[]>([]);
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(null);
  const [stripeEnabled, setStripeEnabled] = useState(false);
  const [billing, setBilling] = useState<BillingState>({
    planId: 'pay-per-doc',
    creditsRemaining: 5,
    monthlyLimit: null,
    documentsAnalyzedThisMonth: 0,
  });

  const [credentials, setCredentials] = useState<AnalyzerCredentials>({
    provider: 'auto',
    apiKey: '',
    model: '',
  });

  const [analysis, setAnalysis] = useState<ContractAnalysis | null>(null);
  const [compareSeed, setCompareSeed] = useState<{ text: string; name: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lastRetryAction, setLastRetryAction] = useState<(() => Promise<void>) | null>(null);

  const [providerOpen, setProviderOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        // Capture OAuth token returned in URL hash after Google callback
        if (window.location.hash.includes('cl_token=')) {
          const hashParams = new URLSearchParams(window.location.hash.slice(1));
          const oauthToken = hashParams.get('cl_token');
          if (oauthToken) {
            setStoredToken(oauthToken);
          }
          window.history.replaceState({}, '', window.location.pathname + window.location.search);
        }

        const [{ user: me }, authProviders] = await Promise.all([
          fetchCurrentUser(),
          fetchAuthProviders().catch(() => ({
            googleEnabled: false,
            googleRedirectUri: '',
            stripeEnabled: false,
          })),
          fetchSamples().then(setSamples).catch(() => undefined),
          fetchProviderStatus().then(setProviderStatus).catch(() => undefined),
        ]);
        setStripeEnabled(authProviders.stripeEnabled);

        if (me) {
          setUser(me);
          const nextBilling = await fetchBillingState().catch(() => null);
          if (nextBilling) setBilling(nextBilling);

          // Confirm live Stripe checkout redirect if present
          const searchParams = new URLSearchParams(window.location.search);
          const checkoutSession = searchParams.get('checkout_session');
          if (checkoutSession) {
            searchParams.delete('checkout_session');
            const cleanUrl =
              window.location.pathname +
              (searchParams.toString() ? `?${searchParams.toString()}` : '');
            window.history.replaceState({}, '', cleanUrl);
            try {
              const confirmed = await confirmCheckoutPurchase({ stripeSessionId: checkoutSession });
              setBilling(confirmed.billing);
              setNotice('Purchase confirmed! Your upgraded credit tier is now active.');
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Unable to confirm payment.');
            }
          }
        }
      } catch {
        // Stay unauthenticated on check failure
      } finally {
        setAuthChecking(false);
      }
    })();
  }, []);

  const handleAuthenticated = (signedInUser: AuthUser, nextBilling: BillingState) => {
    setUser(signedInUser);
    setBilling(nextBilling);
    setError(null);
    setNotice(null);
    setLastRetryAction(null);
    setView(signedInUser.role === 'admin' ? 'admin' : 'analyze');
  };

  const handleLogout = async () => {
    await logoutUser();
    setUser(null);
    setAnalysis(null);
    setCompareSeed(null);
    setError(null);
    setNotice(null);
    setLastRetryAction(null);
    setView('analyze');
  };

  const runActionWithRetry = async (fn: () => Promise<void>) => {
    setLoading(true);
    setError(null);
    setNotice(null);
    setLastRetryAction(() => fn);
    try {
      await fn();
      setLastRetryAction(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete request.');
    } finally {
      setLoading(false);
    }
  };

  const handleUploadFile = (file: File) => {
    void runActionWithRetry(async () => {
      const res = await analyzeUploadedFile(file, credentials);
      setAnalysis(res.analysis);
      setBilling(res.billing);
    });
  };

  const handleAnalyzeText = (text: string, documentName: string) => {
    void runActionWithRetry(async () => {
      const res = await analyzeTextOrSample({ text, documentName }, credentials);
      setAnalysis(res.analysis);
      setBilling(res.billing);
    });
  };

  const handleAnalyzeSample = (sampleId: string) => {
    void runActionWithRetry(async () => {
      const res = await analyzeTextOrSample({ sampleId }, credentials);
      setAnalysis(res.analysis);
      setBilling(res.billing);
    });
  };

  return (
    <>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <div className="disclaimer-strip" role="note" aria-label="Document assistance notice">
        <div className="disclaimer-strip-inner">
          <ShieldCheck size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
          <span>
            <strong>Document-Assistance Tool Only:</strong> ContractLens AI translates contract
            language into plain-English risk summaries and lawyer prep questions. It does not
            provide legal advice.
          </span>
        </div>
      </div>

      <header className="app-header">
        <div className="app-header-inner">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              <Scale size={20} />
            </div>
            <div>
              <p className="brand-title">ContractLens AI</p>
              <p className="brand-subtitle">Plain-English Contract Risk Analyzer</p>
            </div>
          </div>

          {user && (
            <>
              <nav className="mode-nav" aria-label="Primary workspace views">
                <button
                  type="button"
                  aria-pressed={view === 'analyze'}
                  onClick={() => setView('analyze')}
                >
                  <FileSearch size={16} aria-hidden="true" />
                  Analyze Contract
                </button>
                <button
                  type="button"
                  aria-pressed={view === 'compare'}
                  onClick={() => setView('compare')}
                >
                  <GitCompare size={16} aria-hidden="true" />
                  Compare Versions
                </button>
                {user.role === 'admin' && (
                  <button
                    type="button"
                    aria-pressed={view === 'admin'}
                    onClick={() => setView('admin')}
                  >
                    <Shield size={16} aria-hidden="true" />
                    Admin Console
                  </button>
                )}
              </nav>

              <div className="header-actions">
                <button
                  type="button"
                  className="pill-btn"
                  onClick={() => setProviderOpen(true)}
                >
                  <Settings2 size={15} aria-hidden="true" />
                  <span>
                    Engine:{' '}
                    {credentials.provider === 'auto'
                      ? providerStatus?.activeDefault ?? 'Demo'
                      : credentials.provider}
                  </span>
                </button>

                <span className="status-pill" aria-label="Remaining document credits">
                  <CreditCard size={15} aria-hidden="true" />
                  <span>
                    {billing.planId === 'agency-monthly' || user.role === 'admin'
                      ? 'Unlimited Reviews'
                      : `${billing.creditsRemaining} Credits`}
                  </span>
                </span>

                {user.role !== 'admin' && billing.planId !== 'agency-monthly' && (
                  <button
                    type="button"
                    className="pill-btn pill-btn-primary"
                    onClick={() => setCheckoutOpen(true)}
                  >
                    <Sparkles size={15} aria-hidden="true" />
                    <span>Buy Credits</span>
                  </button>
                )}

                <button
                  type="button"
                  className="pill-btn"
                  onClick={handleLogout}
                  aria-label={`Sign out (${user.name}, ${user.email})`}
                >
                  <LogOut size={15} aria-hidden="true" />
                  <span>
                    {user.name} · Sign out
                  </span>
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      <main id="main-content" className="app-main" tabIndex={-1}>
        <div className="page-hero">
          <h1>Understand every clause, deadline, and hidden risk before you sign</h1>
          <p>
            Built for freelancers, startups, agencies, and small businesses. Upload a PDF or DOCX
            contract to uncover payment traps, auto-renewals, broad IP assignments, and questions to
            review with your lawyer.
          </p>
        </div>

        {notice && (
          <div className="privacy-notice" role="status" style={{ background: 'var(--std-bg)', borderColor: 'var(--std-border)', color: 'var(--std-ink)' }}>
            <ShieldCheck size={18} aria-hidden="true" style={{ flexShrink: 0 }} />
            <span>{notice}</span>
          </div>
        )}

        {error && (
          <div className="alert-error" role="alert">
            <AlertCircle size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px' }} />
            <div style={{ flex: 1 }}>
              <strong>Action needed:</strong> {error}
            </div>
            {lastRetryAction && !loading && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void runActionWithRetry(lastRetryAction)}
              >
                <RotateCcw size={14} aria-hidden="true" />
                Retry
              </button>
            )}
          </div>
        )}

        {authChecking ? (
          <div className="card" role="status" aria-live="polite">
            <p style={{ margin: '0 0 0.75rem', fontWeight: 600 }}>Checking session…</p>
            <div className="skeleton-stack" aria-hidden="true">
              <div className="skeleton-line skeleton-w-60" />
              <div className="skeleton-line skeleton-w-100" />
            </div>
          </div>
        ) : !user ? (
          <AuthScreen onAuthenticated={handleAuthenticated} />
        ) : (
          <Suspense
            fallback={
              <div className="card" role="status" aria-live="polite">
                <p style={{ margin: '0 0 0.75rem', fontWeight: 600 }}>Loading workspace view…</p>
                <div className="skeleton-stack" aria-hidden="true">
                  <div className="skeleton-line skeleton-w-75" />
                  <div className="skeleton-line skeleton-w-100" />
                </div>
              </div>
            }
          >
            {view === 'analyze' && !analysis && (
              <UploadWorkspace
                samples={samples}
                loading={loading}
                activeProvider={credentials.provider}
                providerStatus={providerStatus}
                onUseOfflineEngine={() =>
                  setCredentials((prev) => ({ ...prev, provider: 'heuristic-demo' }))
                }
                onOpenProviderSettings={() => setProviderOpen(true)}
                onUploadFile={handleUploadFile}
                onAnalyzeText={handleAnalyzeText}
                onAnalyzeSample={handleAnalyzeSample}
              />
            )}

            {view === 'analyze' && analysis && (
              <AnalysisDashboard
                analysis={analysis}
                onReset={() => {
                  setAnalysis(null);
                  setError(null);
                  setLastRetryAction(null);
                }}
                onOpenCompareWithCurrent={(current) => {
                  setCompareSeed({ text: current.rawTextPreview, name: current.documentName });
                  setView('compare');
                }}
              />
            )}

            {view === 'compare' && (
              <VersionCompareView
                key={compareSeed?.name || 'default-compare'}
                samples={samples}
                initialV1Text={compareSeed?.text ?? ''}
                initialV1Name={compareSeed?.name ?? 'Version 1 (Original)'}
              />
            )}

            {view === 'admin' && user.role === 'admin' && <AdminDashboard />}
          </Suspense>
        )}
      </main>

      <footer className="app-footer">
        <span>
          ContractLens AI · Document-assistance software for freelancers, startups, agencies &amp;
          SMBs
        </span>
        <span>Not a law firm · Always confirm material legal decisions with qualified counsel</span>
      </footer>

      <ProviderModal
        open={providerOpen}
        status={providerStatus}
        credentials={credentials}
        onChange={setCredentials}
        onClose={() => setProviderOpen(false)}
      />

      <CheckoutModal
        open={checkoutOpen}
        billing={billing}
        stripeEnabled={stripeEnabled}
        onClose={() => setCheckoutOpen(false)}
        onPurchased={(nextBilling) => {
          setBilling(nextBilling);
          setError(null);
        }}
      />
    </>
  );
}

export default App;
