import {
  Clock,
  ExternalLink,
  FileScan,
  FileText,
  FileUp,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useId, useRef, useState } from 'react';
import type {
  AnalysisHistorySummary,
  AnalysisPerspective,
  BillingPlanId,
  LLMProviderName,
  ProviderStatus,
  UserRole,
} from '../../shared/types';
import { screenClause, type ClauseScreenResult } from '../api/client';
import { SeverityBadge } from './SeverityBadge';

interface UploadWorkspaceProps {
  loading: boolean;
  activeProvider: LLMProviderName;
  perspective: AnalysisPerspective;
  planId: BillingPlanId;
  userRole: UserRole;
  providerStatus: ProviderStatus | null;
  history: AnalysisHistorySummary[];
  onChangePerspective: (next: AnalysisPerspective) => void;
  onOpenProviderSettings: () => void;
  onUploadFile: (file: File) => void;
  onAnalyzeText: (text: string, documentName: string) => void;
  onOpenHistoryItem: (id: string) => void;
  onOpenHistoryTab: () => void;
}

const PERSPECTIVES: { id: AnalysisPerspective; label: string; hint: string }[] = [
  { id: 'general', label: 'Balanced Commercial', hint: 'Standard neutral commercial benchmark' },
  { id: 'freelancer', label: 'Freelancer / Consultant', hint: 'Prioritizes IP retention & Net-30 payment guards' },
  { id: 'buyer', label: 'Startup / Buyer', hint: 'Prioritizes SLA, termination flexibility & privacy' },
  { id: 'agency', label: 'Agency / Retainer', hint: 'Prioritizes scope boundaries & capped liability' },
];

export function UploadWorkspace({
  loading,
  activeProvider,
  perspective,
  planId,
  userRole,
  providerStatus,
  history,
  onChangePerspective,
  onOpenProviderSettings,
  onUploadFile,
  onAnalyzeText,
  onOpenHistoryItem,
  onOpenHistoryTab,
}: UploadWorkspaceProps) {
  const fileInputId = useId();
  const docNameId = useId();
  const pasteTextId = useId();
  const screenerInputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [dragging, setDragging] = useState(false);
  const [showPaste, setShowPaste] = useState(false);
  const [pastedName, setPastedName] = useState('Client_Service_Agreement.txt');
  const [pastedText, setPastedText] = useState('');
  const [selectedFileMeta, setSelectedFileMeta] = useState<string | null>(null);

  const [clauseDraft, setClauseDraft] = useState('');
  const [screening, setScreening] = useState(false);
  const [screenError, setScreenError] = useState<string | null>(null);
  const [screenResult, setScreenResult] = useState<ClauseScreenResult | null>(null);

  const effectiveProvider =
    activeProvider === 'auto' ? providerStatus?.activeDefault ?? 'heuristic-demo' : activeProvider;
  const isExternalAi = effectiveProvider !== 'heuristic-demo';
  const isStarterFree = userRole !== 'admin' && planId === 'pay-per-doc';

  const handleFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || loading) return;
    const file = fileList[0];
    const sizeLabel =
      file.size >= 1024 * 1024
        ? `${(file.size / (1024 * 1024)).toFixed(2)} MB`
        : `${Math.max(1, Math.round(file.size / 1024))} KB`;
    setSelectedFileMeta(`${file.name} (${sizeLabel})`);
    onUploadFile(file);
  };

  const handleScreenClause = async (e: React.FormEvent) => {
    e.preventDefault();
    setScreening(true);
    setScreenError(null);
    try {
      const result = await screenClause(clauseDraft, perspective);
      setScreenResult(result);
    } catch (err) {
      setScreenError(err instanceof Error ? err.message : 'Unable to screen clause.');
    } finally {
      setScreening(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.35rem' }}>
      <div className="upload-grid">
        <section className="card" aria-labelledby="upload-heading">
          <h2 id="upload-heading" style={{ marginTop: 0 }}>
            Upload a contract for plain-English risk review
          </h2>
          <p style={{ color: 'var(--ink-secondary)', marginTop: 0 }}>
            Supports <strong>Text PDFs</strong>, <strong>Scanned PDFs (automatic OCR)</strong>,{' '}
            <strong>Word (.docx)</strong>, and plain text (<code>.txt</code>). Validated by content
            signature and analyzed privately.
          </p>

          <div
            className={isExternalAi ? 'privacy-notice privacy-notice-warn' : 'privacy-notice'}
            role="region"
            aria-label="Data privacy disclosure"
          >
            {isExternalAi ? (
              <ShieldAlert size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px' }} />
            ) : (
              <Lock size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px' }} />
            )}
            <div style={{ flex: 1 }}>
              {isExternalAi ? (
                <>
                  <strong>External AI Disclosure:</strong> Extracted contract text (up to 40,000
                  characters) will be sent to <strong>{effectiveProvider}</strong> for analysis.
                  <div style={{ marginTop: '0.45rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-sm" onClick={onOpenProviderSettings}>
                      Engine Settings
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <strong>{isStarterFree ? 'Auto (Server Default)' : 'Local Processing Mode'}:</strong>{' '}
                  Your document—including scanned image PDFs via local OCR—is processed in memory with{' '}
                  <strong>zero third-party AI transmission</strong>.
                </>
              )}
            </div>
          </div>

          <div
            className="dropzone"
            data-dragging={dragging}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              handleFiles(e.dataTransfer.files);
            }}
          >
            <div className="dropzone-icon" aria-hidden="true">
              <FileUp size={24} />
            </div>
            <p style={{ margin: '0 0 0.4rem', fontWeight: 600 }}>
              Drag and drop your PDF (text or scanned) or DOCX contract here
            </p>
            <p style={{ margin: '0 0 1rem', fontSize: '0.86rem', color: 'var(--ink-muted)' }}>
              Automatic OCR extracts clauses from scanned PDFs alongside standard PDFs, Word docs, and text.
            </p>

            <input
              ref={fileInputRef}
              id={fileInputId}
              type="file"
              accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
              className="visually-hidden"
              disabled={loading}
              onChange={(e) => {
                handleFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <div style={{ display: 'flex', justifyContent: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={loading}
                onClick={() => fileInputRef.current?.click()}
              >
                <FileUp size={16} aria-hidden="true" />
                Choose PDF or DOCX
              </button>
              <button
                type="button"
                className="btn"
                aria-expanded={showPaste}
                disabled={loading}
                onClick={() => setShowPaste((v) => !v)}
              >
                <FileText size={16} aria-hidden="true" />
                {showPaste ? 'Hide text input' : 'Paste contract text instead'}
              </button>
            </div>

            {selectedFileMeta && (
              <p style={{ margin: '0.75rem 0 0', fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
                Selected: <strong>{selectedFileMeta}</strong>
              </p>
            )}
          </div>

          {loading && (
            <div className="progress-wrap" role="status" aria-live="polite">
              <label htmlFor="analyze-progress" style={{ fontWeight: 600, fontSize: '0.88rem' }}>
                Validating file signature, extracting text / running scanned-PDF OCR, and computing risk score…
              </label>
              <progress id="analyze-progress" />
              <div className="skeleton-stack" aria-hidden="true">
                <div className="skeleton-line skeleton-w-75" />
                <div className="skeleton-line skeleton-w-100" />
                <div className="skeleton-line skeleton-w-60" />
              </div>
            </div>
          )}

          {showPaste && (
            <form
              style={{ marginTop: '1.15rem' }}
              onSubmit={(e) => {
                e.preventDefault();
                onAnalyzeText(pastedText, pastedName);
              }}
            >
              <div className="field-group">
                <label htmlFor={docNameId}>Document label</label>
                <input
                  id={docNameId}
                  className="field-input"
                  type="text"
                  value={pastedName}
                  onChange={(e) => setPastedName(e.target.value)}
                  required
                />
              </div>
              <div className="field-group">
                <label htmlFor={pasteTextId}>Paste contract clauses or full agreement</label>
                <textarea
                  id={pasteTextId}
                  className="field-textarea"
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  placeholder="Paste sections covering payment terms, renewal, IP ownership, liability, or termination..."
                  required
                  minLength={40}
                />
              </div>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={loading || pastedText.trim().length < 40}
              >
                Analyze Pasted Contract
              </button>
            </form>
          )}
        </section>

        {/* Replacement Feature: Clause Risk Screener & Review Perspective */}
        <aside className="card" aria-labelledby="screener-heading">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.35rem' }}>
            <Sparkles size={18} style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <h2 id="screener-heading" style={{ margin: 0, fontSize: '1.12rem' }}>
              Instant Clause Screener &amp; Playbook
            </h2>
          </div>
          <p style={{ marginTop: 0, fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
            Choose your negotiation perspective for full reviews, or screen any single clause paragraph without spending document credits.
          </p>

          <div className="field-group">
            <label>Review Perspective</label>
            <div className="filter-pills" role="group" aria-label="Contract review perspective">
              {PERSPECTIVES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="filter-pill"
                  aria-pressed={perspective === item.id}
                  title={item.hint}
                  onClick={() => onChangePerspective(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <span style={{ fontSize: '0.76rem', color: 'var(--ink-secondary)', marginTop: '0.25rem' }}>
              {PERSPECTIVES.find((p) => p.id === perspective)?.hint}
            </span>
          </div>

          <form onSubmit={handleScreenClause}>
            <div className="field-group" style={{ marginBottom: '0.75rem' }}>
              <label htmlFor={screenerInputId}>Single-Clause Quick Check (0 credits)</label>
              <textarea
                id={screenerInputId}
                className="field-textarea"
                style={{ minBlockSize: '6.2rem' }}
                value={clauseDraft}
                onChange={(e) => setClauseDraft(e.target.value)}
                placeholder="Paste a suspicious paragraph (e.g. uncapped indemnity, 90-day auto-renewal, IP assignment, or Net-90 payment)..."
              />
            </div>

            {screenError && (
              <div className="alert-error" role="alert" style={{ marginBlock: '0 0.75rem' }}>
                <span>{screenError}</span>
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={screening || clauseDraft.trim().length < 20}
            >
              <ShieldCheck size={14} aria-hidden="true" />
              {screening ? 'Screening clause…' : 'Screen Clause'}
            </button>
          </form>

          {screenResult && (
            <div
              style={{
                marginTop: '1rem',
                padding: '0.95rem 1rem',
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-inset)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.5rem',
                  marginBottom: '0.5rem',
                }}
              >
                <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>Clause Assessment</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <span className="meta-chip">{screenResult.overallRiskScore} / 100</span>
                  <SeverityBadge
                    severity={
                      screenResult.overallRiskLevel === 'High'
                        ? 'high'
                        : screenResult.overallRiskLevel === 'Moderate'
                        ? 'medium'
                        : 'standard'
                    }
                  />
                </div>
              </div>

              {screenResult.clauses.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                  {screenResult.clauses.map((c) => (
                    <div key={c.id} style={{ fontSize: '0.82rem' }}>
                      <strong>{c.title}:</strong> {c.plainEnglish}
                      {c.suggestedNegotiation && (
                        <div className="negotiation-tip" style={{ marginTop: '0.4rem', fontSize: '0.8rem' }}>
                          <strong>Suggested Counter-Position:</strong> {c.suggestedNegotiation}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
                  {screenResult.executiveSummary}
                </p>
              )}
            </div>
          )}
        </aside>
      </div>

      {history.length > 0 && (
        <section className="card" aria-labelledby="recent-history-heading">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '0.6rem',
              marginBottom: '0.85rem',
            }}
          >
            <h2
              id="recent-history-heading"
              style={{ margin: 0, fontSize: '1.08rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}
            >
              <Clock size={17} aria-hidden="true" style={{ color: 'var(--accent)' }} />
              Recent Analyzed Files
            </h2>
            <button type="button" className="btn btn-sm" onClick={onOpenHistoryTab}>
              View All History ({history.length})
            </button>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem' }}>
            {history.slice(0, 4).map((item) => (
              <button
                key={item.id}
                type="button"
                className="sample-card"
                style={{
                  cursor: 'pointer',
                  textAlign: 'left',
                  flex: '1 1 220px',
                  maxWidth: '280px',
                }}
                onClick={() => onOpenHistoryItem(item.id)}
              >
                <div className="sample-card-top">
                  <span style={{ fontSize: '0.86rem', fontWeight: 500, display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    {item.extractionMethod === 'pdf-ocr' ? (
                      <FileScan size={14} aria-hidden="true" style={{ color: 'var(--accent)' }} />
                    ) : (
                      <FileText size={14} aria-hidden="true" style={{ color: 'var(--ink-secondary)' }} />
                    )}
                    {item.documentName}
                  </span>
                  <ExternalLink size={13} aria-hidden="true" style={{ color: 'var(--ink-secondary)' }} />
                </div>
                <span style={{ fontSize: '0.76rem', color: 'var(--ink-secondary)' }}>
                  Score {item.overallRiskScore}/100 · {item.overallRiskLevel} ·{' '}
                  {new Date(item.analyzedAt).toLocaleDateString()}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
