import { Cpu, Lock, Sparkles, Unlock, X } from 'lucide-react';
import { useId, useRef } from 'react';
import { getProviderPolicyForPlan } from '../../shared/providerPolicy';
import type { BillingPlanId, LLMProviderName, ProviderStatus, UserRole } from '../../shared/types';
import type { AnalyzerCredentials } from '../api/client';
import { useDialogControl } from '../hooks/useDialogControl';

interface ProviderModalProps {
  open: boolean;
  status: ProviderStatus | null;
  credentials: AnalyzerCredentials;
  planId: BillingPlanId;
  userRole: UserRole;
  onChange: (next: AnalyzerCredentials) => void;
  onOpenUpgrade: () => void;
  onClose: () => void;
}

export function ProviderModal({
  open,
  status,
  credentials,
  planId,
  userRole,
  onChange,
  onOpenUpgrade,
  onClose,
}: ProviderModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const providerSelectId = useId();
  const modelInputId = useId();
  const keyInputId = useId();

  useDialogControl(dialogRef, open);

  const policyEntries = getProviderPolicyForPlan(planId, userRole);
  const isStarterFree = userRole !== 'admin' && planId === 'pay-per-doc';
  const isProPack = userRole !== 'admin' && planId === 'pro-monthly';

  const currentProviderAllowed = policyEntries.some(
    (entry) => entry.id === credentials.provider && !entry.locked
  );
  const selectedProvider = currentProviderAllowed ? credentials.provider : 'auto';

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="provider-dialog-title"
      closedby="any"
      onClose={onClose}
    >
      <div className="dialog-inner">
        <div className="dialog-header">
          <div>
            <h1 id="provider-dialog-title">AI Analyzer Settings</h1>
            <p style={{ margin: '0.25rem 0 0', fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
              {isStarterFree
                ? 'Starter Free tier: Auto (Server default) is open; specific engines are locked until upgrade.'
                : isProPack
                ? 'Pro Credit Pack tier: Local AI and Google Gemini engines unlocked.'
                : 'Agency Unlimited tier: All local and external LLM engines unlocked.'}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={onClose}
            aria-label="Close AI settings dialog"
          >
            <X size={16} aria-hidden="true" />
            Close
          </button>
        </div>

        <div className="field-group">
          <label htmlFor={providerSelectId}>Analysis Engine</label>
          <select
            id={providerSelectId}
            className="field-select"
            value={selectedProvider}
            onChange={(e) => {
              const nextId = e.target.value as LLMProviderName;
              const entry = policyEntries.find((item) => item.id === nextId);
              if (!entry || entry.locked) return;
              onChange({ ...credentials, provider: nextId });
            }}
            autoFocus
          >
            {policyEntries.map((entry) => {
              const serverKeyHint =
                entry.id === 'gemini' && status?.configuredKeys.gemini
                  ? ' (Server key detected)'
                  : entry.id === 'openai' && status?.configuredKeys.openai
                  ? ' (Server key detected)'
                  : entry.id === 'anthropic' && status?.configuredKeys.anthropic
                  ? ' (Server key detected)'
                  : entry.id === 'auto'
                  ? `: ${status?.activeDefault ?? 'heuristic-demo'}`
                  : '';

              return (
                <option key={entry.id} value={entry.id} disabled={entry.locked}>
                  {entry.locked ? `🔒 ${entry.label} — Locked` : `${entry.label}${serverKeyHint}`}
                </option>
              );
            })}
          </select>
        </div>

        <div className="engine-lock-list" aria-label="Engine availability by plan">
          {policyEntries.map((entry) => {
            const isSelected = selectedProvider === entry.id;
            return (
              <div
                key={entry.id}
                className="engine-lock-row"
                data-locked={entry.locked}
                data-selected={isSelected}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                  {entry.locked ? (
                    <Lock size={14} aria-hidden="true" style={{ color: 'var(--ink-secondary)', flexShrink: 0 }} />
                  ) : (
                    <Unlock size={14} aria-hidden="true" style={{ color: 'var(--std-ink)', flexShrink: 0 }} />
                  )}
                  <div>
                    <div style={{ fontSize: '0.84rem', fontWeight: isSelected ? 600 : 400 }}>
                      {entry.label}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--ink-secondary)' }}>
                      {entry.description}
                    </div>
                  </div>
                </div>
                {entry.locked ? (
                  <span className="tier-badge">
                    <Lock size={10} aria-hidden="true" /> {entry.requiredTier ?? 'Locked'}
                  </span>
                ) : (
                  <span className="citation-pill" data-verified="true">
                    Open
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {!isStarterFree && selectedProvider !== 'heuristic-demo' && (
          <div style={{ marginTop: '1rem' }}>
            <div className="field-group">
              <label htmlFor={modelInputId}>Optional Model Override</label>
              <input
                id={modelInputId}
                className="field-input"
                type="text"
                placeholder={
                  isProPack
                    ? 'e.g. gemini-2.5-flash'
                    : 'e.g. gemini-2.5-flash, gpt-4o-mini, claude-3-5-sonnet-latest'
                }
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
                placeholder="Leave blank to use server .env key or built-in fallback"
                value={credentials.apiKey ?? ''}
                onChange={(e) => onChange({ ...credentials, apiKey: e.target.value })}
              />
            </div>
          </div>
        )}

        <div
          style={{
            display: 'flex',
            justifyContent: isStarterFree || isProPack ? 'space-between' : 'flex-end',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.6rem',
            marginTop: '1.1rem',
          }}
        >
          {(isStarterFree || isProPack) && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                onClose();
                onOpenUpgrade();
              }}
            >
              <Sparkles size={14} aria-hidden="true" />
              {isStarterFree ? 'Unlock All Engines (Upgrade)' : 'Unlock OpenAI & Claude (Agency)'}
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={onClose}>
            <Cpu size={15} aria-hidden="true" />
            Save Settings
          </button>
        </div>
      </div>
    </dialog>
  );
}
