import { Cpu, X } from 'lucide-react';
import { useId, useRef } from 'react';
import type { LLMProviderName, ProviderStatus } from '../../shared/types';
import type { AnalyzerCredentials } from '../api/client';
import { useDialogControl } from '../hooks/useDialogControl';

interface ProviderModalProps {
  open: boolean;
  status: ProviderStatus | null;
  credentials: AnalyzerCredentials;
  onChange: (next: AnalyzerCredentials) => void;
  onClose: () => void;
}

export function ProviderModal({
  open,
  status,
  credentials,
  onChange,
  onClose,
}: ProviderModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const providerSelectId = useId();
  const modelInputId = useId();
  const keyInputId = useId();

  useDialogControl(dialogRef, open);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="provider-dialog-title"
      closedby="any"
      onClose={onClose}
    >
      <div className="dialog-inner">
        <div className="dialog-header">
          <h1 id="provider-dialog-title">AI Analyzer Settings</h1>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Close AI settings dialog">
            <X size={16} aria-hidden="true" />
            Close
          </button>
        </div>

        <p style={{ marginTop: 0, color: 'var(--ink-secondary)', fontSize: '0.9rem' }}>
          ContractLens AI works out of the box with its built-in Clause Risk Engine, or you can connect
          Google Gemini, OpenAI, or Anthropic for deep LLM-powered contract reasoning.
        </p>

        <div className="field-group">
          <label htmlFor={providerSelectId}>Analysis Engine</label>
          <select
            id={providerSelectId}
            className="field-select"
            value={credentials.provider}
            onChange={(e) =>
              onChange({ ...credentials, provider: e.target.value as LLMProviderName })
            }
            autoFocus
          >
            <option value="auto">
              Auto (Server default: {status?.activeDefault ?? 'heuristic-demo'})
            </option>
            <option value="heuristic-demo">Built-in Clause Risk Engine (Offline Demo)</option>
            <option value="gemini">
              Google Gemini {status?.configuredKeys.gemini ? '(Server key detected)' : ''}
            </option>
            <option value="openai">
              OpenAI {status?.configuredKeys.openai ? '(Server key detected)' : ''}
            </option>
            <option value="anthropic">
              Anthropic Claude {status?.configuredKeys.anthropic ? '(Server key detected)' : ''}
            </option>
          </select>
        </div>

        {credentials.provider !== 'heuristic-demo' && (
          <>
            <div className="field-group">
              <label htmlFor={modelInputId}>Optional Model Override</label>
              <input
                id={modelInputId}
                className="field-input"
                type="text"
                placeholder="e.g. gemini-2.5-flash, gpt-4o-mini, claude-3-5-sonnet-latest"
                value={credentials.model ?? ''}
                onChange={(e) => onChange({ ...credentials, model: e.target.value })}
              />
            </div>

            <div className="field-group">
              <label htmlFor={keyInputId}>Optional Session API Key (kept in memory only)</label>
              <input
                id={keyInputId}
                className="field-input"
                type="password"
                autoComplete="off"
                placeholder="Leave blank to use server .env key or built-in demo fallback"
                value={credentials.apiKey ?? ''}
                onChange={(e) => onChange({ ...credentials, apiKey: e.target.value })}
              />
            </div>
          </>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '1rem' }}>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            <Cpu size={15} aria-hidden="true" />
            Save Settings
          </button>
        </div>
      </div>
    </dialog>
  );
}
