import { X } from 'lucide-react';
import { useRef } from 'react';
import { useDialogControl } from '../hooks/useDialogControl';

interface LegalModalProps {
  open: boolean;
  onClose: () => void;
}

export function LegalModal({ open, onClose }: LegalModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useDialogControl(dialogRef, open);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="legal-dialog-title"
      closedby="any"
      onClose={onClose}
    >
      <div className="dialog-inner">
        <div className="dialog-header">
          <div>
            <h1 id="legal-dialog-title">Privacy Policy &amp; Terms of Use</h1>
            <p style={{ margin: '0.25rem 0 0', fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
              How ContractLens AI processes contract text, retains history, and handles third-party AI providers.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={onClose}
            aria-label="Close privacy policy dialog"
          >
            <X size={16} aria-hidden="true" />
            Close
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', fontSize: '0.88rem' }}>
          <section>
            <h3 style={{ margin: '0 0 0.3rem', fontSize: '0.96rem' }}>1. Document Processing &amp; Storage</h3>
            <p style={{ margin: 0, color: 'var(--ink-secondary)' }}>
              Uploaded PDFs, scanned PDFs (via local OCR), and DOCX files are parsed strictly in memory;
              raw binary uploads are never saved to disk or logged. Audit logs store only timestamps,
              account actions, word counts, and aggregate risk levels. Derived review summaries are stored
              in your account&apos;s Analyze File History until you delete an item or click Clear History.
            </p>
          </section>

          <section>
            <h3 style={{ margin: '0 0 0.3rem', fontSize: '0.96rem' }}>2. External AI Data Transmission &amp; Retention</h3>
            <p style={{ margin: 0, color: 'var(--ink-secondary)' }}>
              When using <strong>Local AI</strong> or <strong>Auto (without external API keys)</strong>,
              zero contract text leaves your server. If you are on a paid tier with <strong>Google Gemini</strong>,{' '}
              <strong>OpenAI</strong>, or <strong>Anthropic Claude</strong> enabled via server-side environment
              keys, up to <code>40,000</code> characters of extracted text are transmitted over TLS exclusively
              to generate your review. API keys remain strictly server-side, and retention on third-party AI
              platforms follows the configured commercial API zero-retention / data-use policy of that provider.
            </p>
          </section>

          <section>
            <h3 style={{ margin: '0 0 0.3rem', fontSize: '0.96rem' }}>3. Document-Assistance Terms (Not Legal Advice)</h3>
            <p style={{ margin: 0, color: 'var(--ink-secondary)' }}>
              ContractLens AI is not a law firm and does not provide legal representation or legal advice.
              Risk scores, missing-protection checks, and suggested counter-positions are automated aids to
              help you prepare questions for qualified legal counsel before executing any binding agreement.
            </p>
          </section>
        </div>
      </div>
    </dialog>
  );
}
