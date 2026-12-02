import { FileText, FileUp, Lock, ShieldAlert, Sparkles } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import type { LLMProviderName, ProviderStatus, SampleContract } from '../../shared/types';

interface UploadWorkspaceProps {
  samples: SampleContract[];
  loading: boolean;
  activeProvider: LLMProviderName;
  providerStatus: ProviderStatus | null;
  onUseOfflineEngine: () => void;
  onOpenProviderSettings: () => void;
  onUploadFile: (file: File) => void;
  onAnalyzeText: (text: string, documentName: string) => void;
  onAnalyzeSample: (sampleId: string) => void;
}

export function UploadWorkspace({
  samples,
  loading,
  activeProvider,
  providerStatus,
  onUseOfflineEngine,
  onOpenProviderSettings,
  onUploadFile,
  onAnalyzeText,
  onAnalyzeSample,
}: UploadWorkspaceProps) {
  const fileInputId = useId();
  const docNameId = useId();
  const pasteTextId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [dragging, setDragging] = useState(false);
  const [showPaste, setShowPaste] = useState(false);
  const [pastedName, setPastedName] = useState('Client_Service_Agreement.txt');
  const [pastedText, setPastedText] = useState('');
  const [selectedFileMeta, setSelectedFileMeta] = useState<string | null>(null);

  const effectiveProvider =
    activeProvider === 'auto' ? providerStatus?.activeDefault ?? 'heuristic-demo' : activeProvider;
  const isExternalAi = effectiveProvider !== 'heuristic-demo';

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

  return (
    <div className="upload-grid">
      <section className="card" aria-labelledby="upload-heading">
        <h2 id="upload-heading" style={{ marginTop: 0 }}>
          Upload a contract for plain-English risk review
        </h2>
        <p style={{ color: 'var(--ink-secondary)', marginTop: 0 }}>
          Supports <strong>PDF (.pdf)</strong>, <strong>Word (.docx)</strong>, and plain text (
          <code>.txt</code>). Files are validated by actual content signature and never saved to disk.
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
                characters) will be sent to <strong>{effectiveProvider}</strong> for analysis. Do not
                upload strictly confidential contracts unless permitted, or switch to offline mode.
                <div style={{ marginTop: '0.45rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-sm" onClick={onUseOfflineEngine}>
                    Switch to Offline Engine
                  </button>
                  <button type="button" className="btn btn-sm" onClick={onOpenProviderSettings}>
                    Engine Settings
                  </button>
                </div>
              </>
            ) : (
              <>
                <strong>Local Processing Mode:</strong> Your contract is parsed in memory by the
                built-in Clause Risk Engine — <strong>zero third-party AI transmission</strong> and
                zero persistent file storage.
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
            Drag and drop your PDF or DOCX contract here
          </p>
          <p style={{ margin: '0 0 1rem', fontSize: '0.86rem', color: 'var(--ink-muted)' }}>
            Extracts verified citations, missing protections, deadlines, and lawyer questions.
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
              Validating file signature, grounding citations, and computing deterministic risk score…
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

      <aside className="card" aria-labelledby="samples-heading">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.4rem' }}>
          <Sparkles size={18} color="var(--accent)" aria-hidden="true" />
          <h2 id="samples-heading" style={{ margin: 0, fontSize: '1.1rem' }}>
            Try an instant sample contract
          </h2>
        </div>
        <p style={{ marginTop: 0, fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
          See how ContractLens AI breaks down real-world freelancer, startup, and agency agreements.
        </p>
        <ul className="sample-list">
          {samples.map((sample) => (
            <li key={sample.id} className="sample-card">
              <div className="sample-card-top">
                <h3>{sample.title}</h3>
                <span className="sample-audience">{sample.audience}</span>
              </div>
              <p>{sample.subtitle}</p>
              <div>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={loading}
                  onClick={() => onAnalyzeSample(sample.id)}
                >
                  Analyze {sample.fileName}
                </button>
              </div>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
