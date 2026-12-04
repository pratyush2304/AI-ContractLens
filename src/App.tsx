import {
  AlertCircle,
  Clock,
  CreditCard,
  FileSearch,
  GitCompare,
  Lock,
  LogOut,
  RotateCcw,
  Settings2,
  Shield,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { getProviderPolicyForPlan } from '../shared/providerPolicy';
import type {
  AnalysisHistorySummary,
  AnalysisPerspective,
  AuthUser,
  BillingState,
  ContractAnalysis,
  ProviderStatus,
} from '../shared/types';
import {
  analyzeTextOrSample,
  analyzeUploadedFile,
  clearHistory,
  confirmCheckoutPurchase,
  deleteHistoryItem,
  fetchAuthProviders,
  fetchBillingState,
  fetchCurrentUser,
  fetchHistory,
  fetchHistoryItem,
  fetchProviderStatus,
  logoutUser,
  type AnalyzerCredentials,
} from './api/client';
import { AnalysisDashboard } from './components/AnalysisDashboard';
import { AuthScreen } from './components/AuthScreen';
import { CheckoutModal } from './components/CheckoutModal';
import { LegalModal } from './components/LegalModal';
import { ProviderModal } from './components/ProviderModal';
import { UploadWorkspace } from './components/UploadWorkspace';

const VersionCompareView = lazy(() =>
  import('./components/VersionCompareView').then((m) => ({ default: m.VersionCompareView }))
);
const HistoryView = lazy(() =>
  import('./components/HistoryView').then((m) => ({ default: m.HistoryView }))
);
const AdminDashboard = lazy(() =>
  import('./components/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);

type AppView = 'analyze' | 'compare' | 'history' | 'admin';

export function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);

  const [view, setView] = useState<AppView>('analyze');
  const [history, setHistory] = useState<AnalysisHistorySummary[]>([]);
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
    model: '',
    perspective: 'general',
  });

  const [analysis, setAnalysis] = useState<ContractAnalysis | null>(null);
  const [compareSeed, setCompareSeed] = useState<{ text: string; name: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lastRetryAction, setLastRetryAction] = useState<(() => Promise<void>) | null>(null);

  const [providerOpen, setProviderOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [legalOpen, setLegalOpen] = useState(false);

  const refreshHistory = async () => {
    const items = await fetchHistory().catch(() => []);
    setHistory(items);
  };

  useEffect(() => {
    const policy = getProviderPolicyForPlan(billing.planId, user?.role ?? 'user');
    const isAllowed = policy.some((p) => p.id === credentials.provider && !p.locked);
    if (!isAllowed && credentials.provider !== 'auto') {
      setCredentials((prev) => ({ ...prev, provider: 'auto' }));
    }
  }, [billing.planId, user?.role, credentials.provider]);

  useEffect(() => {
    void (async () => {
      try {
        const [{ user: me }, authProviders] = await Promise.all([
          fetchCurrentUser(),
          fetchAuthProviders().catch(() => ({ stripeEnabled: false })),
          fetchProviderStatus().then(setProviderStatus).catch(() => undefined),
        ]);
        setStripeEnabled(authProviders.stripeEnabled);

        if (me) {
          setUser(me);
          const [nextBilling] = await Promise.all([
            fetchBillingState().catch(() => null),
            refreshHistory(),
          ]);
          if (nextBilling) setBilling(nextBilling);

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
    void refreshHistory();
  };

  const handleLogout = async () => {
    await logoutUser();
    setUser(null);
    setHistory([]);
    setAnalysis(null);
    setCompareSeed(null);
    setError(null);
    setNotice(null);
    setLastRetryAction(null);
    setCredentials((prev) => ({ ...prev, provider: 'auto', model: '' }));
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
      void refreshHistory();
    });
  };

  const handleAnalyzeText = (text: string, documentName: string) => {
    void runActionWithRetry(async () => {
      const res = await analyzeTextOrSample({ text, documentName }, credentials);
      setAnalysis(res.analysis);
      setBilling(res.billing);
      void refreshHistory();
    });
  };

  const handleOpenHistoryItem = (id: string) => {
    void runActionWithRetry(async () => {
      const record = await fetchHistoryItem(id);
      setAnalysis(record.analysis);
      setView('analyze');
    });
  };

  const handleDeleteHistoryItem = (id: string) => {
    void runActionWithRetry(async () => {
      await deleteHistoryItem(id);
      setHistory((prev) => prev.filter((item) => item.id !== id));
    });
  };

  const handleClearHistory = () => {
    void runActionWithRetry(async () => {
      await clearHistory();
      setHistory([]);
    });
  };

  return (
    <>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <div className="disclaimer-strip" role="note" aria-label="Document assistance notice">
        <div className="disclaimer-strip-inner">
          <ShieldCheck size={15} aria-hidden="true" style={{ flexShrink: 0 }} />
          <span>
            <strong>Document-Assistance Tool:</strong> Plain-English risk summaries and lawyer prep
            questions — not legal advice.
          </span>
        </div>
      </div>

      <header className="app-header">
        <div className="app-header-inner">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              <span className="brand-lens-dot" />
            </div>
            <div>
              <p className="brand-title">ContractLens AI</p>
              <p className="brand-subtitle">Contract Risk Analyzer</p>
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
                  <FileSearch size={15} aria-hidden="true" />
                  Analyze
                </button>
                <button
                  type="button"
                  aria-pressed={view === 'compare'}
                  onClick={() => setView('compare')}
                >
                  <GitCompare size={15} aria-hidden="true" />
                  Compare
                </button>
                <button
                  type="button"
                  aria-pressed={view === 'history'}
                  onClick={() => setView('history')}
                >
                  <Clock size={15} aria-hidden="true" />
                  History{history.length > 0 ? ` (${history.length})` : ''}
                </button>
                {user.role === 'admin' && (
                  <button
                    type="button"
                    aria-pressed={view === 'admin'}
                    onClick={() => setView('admin')}
                  >
                    <Shield size={15} aria-hidden="true" />
                    Admin
                  </button>
                )}
              </nav>

              <div className="header-actions">
                <span className="status-pill" aria-label="Remaining document credits">
                  <CreditCard size={14} aria-hidden="true" />
                  <span>
                    {billing.planId === 'agency-monthly' || user.role === 'admin'
                      ? 'Unlimited'
                      : `${billing.creditsRemaining} Credits`}
                  </span>
                </span>

                {user.role !== 'admin' && billing.planId !== 'agency-monthly' && (
                  <button
                    type="button"
                    className="pill-btn pill-btn-primary"
                    onClick={() => setCheckoutOpen(true)}
                  >
                    <Sparkles size={14} aria-hidden="true" />
                    <span>Upgrade</span>
                  </button>
                )}

                <button
                  type="button"
                  className="pill-btn"
                  onClick={() => setProviderOpen(true)}
                  aria-label="Analyzer engine settings"
                >
                  {user.role !== 'admin' && billing.planId === 'pay-per-doc' ? (
                    <Lock size={14} aria-hidden="true" />
                  ) : (
                    <Settings2 size={14} aria-hidden="true" />
                  )}
                  <span>
                    {credentials.provider === 'auto'
                      ? user.role !== 'admin' && billing.planId === 'pay-per-doc'
                        ? 'Auto AI'
                        : providerStatus?.activeDefault === 'heuristic-demo' || !providerStatus
                        ? 'Local AI'
                        : providerStatus.activeDefault
                      : credentials.provider === 'heuristic-demo'
                      ? 'Local AI'
                      : credentials.provider}
                  </span>
                </button>

                <button
                  type="button"
                  className="pill-btn"
                  onClick={handleLogout}
                  aria-label={`Sign out (${user.name}, ${user.email})`}
                >
                  <LogOut size={14} aria-hidden="true" />
                  <span>Sign out</span>
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      <main id="main-content" className="app-main" tabIndex={-1}>
        <div className={user ? 'page-hero' : 'page-hero page-hero-centered'}>
          <h1>Understand every clause before you sign</h1>
          <p>
            Upload a PDF or DOCX contract to spot payment traps, auto-renewals, broad IP terms,
            missing safeguards, and lawyer prep questions.
          </p>
        </div>

        {notice && (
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
          <div className="auth-shell">
            <div className="card auth-card" role="status" aria-live="polite">
              <p style={{ margin: '0 0 0.75rem', fontWeight: 600 }}>Checking session…</p>
              <div className="skeleton-stack" aria-hidden="true">
                <div className="skeleton-line skeleton-w-60" />
                <div className="skeleton-line skeleton-w-100" />
              </div>
            </div>
          </div>
        ) : !user ? (
          <AuthScreen onAuthenticated={handleAuthenticated} />
        ) : (
          <Suspense
            fallback={
              <div className="card" role="status" aria-live="polite">
                <p style={{ margin: '0 0 0.75rem', fontWeight: 600 }}>Loading workspace…</p>
                <div className="skeleton-stack" aria-hidden="true">
                  <div className="skeleton-line skeleton-w-75" />
                  <div className="skeleton-line skeleton-w-100" />
                </div>
              </div>
            }
          >
            {view === 'analyze' && !analysis && (
              <UploadWorkspace
                loading={loading}
                activeProvider={credentials.provider}
                perspective={(credentials.perspective ?? 'general') as AnalysisPerspective}
                planId={billing.planId}
                userRole={user.role}
                providerStatus={providerStatus}
                history={history}
                onChangePerspective={(next) =>
                  setCredentials((prev) => ({ ...prev, perspective: next }))
                }
                onOpenProviderSettings={() => setProviderOpen(true)}
                onUploadFile={handleUploadFile}
                onAnalyzeText={handleAnalyzeText}
                onOpenHistoryItem={handleOpenHistoryItem}
                onOpenHistoryTab={() => setView('history')}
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
                history={history}
                initialV1Text={compareSeed?.text ?? ''}
                initialV1Name={compareSeed?.name ?? 'Version 1 (Original)'}
              />
            )}

            {view === 'history' && (
              <HistoryView
                history={history}
                loading={loading}
                onOpenItem={handleOpenHistoryItem}
                onDeleteItem={handleDeleteHistoryItem}
                onClearAll={handleClearHistory}
              />
            )}

            {view === 'admin' && user.role === 'admin' && <AdminDashboard />}
          </Suspense>
        )}
      </main>

      <footer className="app-footer">
        <span>ContractLens AI · For freelancers, startups, agencies &amp; small businesses</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
          <span>Not a law firm · Confirm material legal decisions with qualified counsel</span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setLegalOpen(true)}
          >
            Privacy &amp; Terms
          </button>
        </div>
      </footer>

      <LegalModal open={legalOpen} onClose={() => setLegalOpen(false)} />

      <ProviderModal
        open={providerOpen}
        status={providerStatus}
        credentials={credentials}
        planId={billing.planId}
        userRole={user?.role ?? 'user'}
        onChange={setCredentials}
        onOpenUpgrade={() => setCheckoutOpen(true)}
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
