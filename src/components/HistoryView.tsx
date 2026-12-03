import { Clock, ExternalLink, FileScan, FileText, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { AnalysisHistorySummary } from '../../shared/types';

interface HistoryViewProps {
  history: AnalysisHistorySummary[];
  loading: boolean;
  onOpenItem: (id: string) => void;
  onDeleteItem: (id: string) => void;
  onClearAll: () => void;
}

export function HistoryView({
  history,
  loading,
  onOpenItem,
  onDeleteItem,
  onClearAll,
}: HistoryViewProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return history;
    return history.filter(
      (item) =>
        item.documentName.toLowerCase().includes(q) ||
        item.overallRiskLevel.toLowerCase().includes(q) ||
        (item.extractionMethod === 'pdf-ocr' && 'scanned ocr'.includes(q))
    );
  }, [history, query]);

  return (
    <section aria-labelledby="history-heading" className="card">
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
        <div>
          <h2 id="history-heading" style={{ margin: '0 0 0.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Clock size={20} aria-hidden="true" style={{ color: 'var(--accent)' }} />
            Analyze File History
          </h2>
          <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: '0.9rem' }}>
            Revisit any previously analyzed PDF, scanned OCR contract, DOCX, or text review saved to your account.
          </p>
        </div>

        {history.length > 0 && (
          <button
            type="button"
            className="btn btn-sm"
            disabled={loading}
            onClick={onClearAll}
          >
            <Trash2 size={14} aria-hidden="true" />
            Clear History
          </button>
        )}
      </div>

      {history.length > 0 && (
        <div className="field-group" style={{ maxInlineSize: '24rem', marginBottom: '1.1rem' }}>
          <label htmlFor="history-search">Filter analyzed files</label>
          <div className="password-input-wrap">
            <input
              id="history-search"
              className="field-input"
              type="search"
              placeholder="Search filename, risk level, or OCR..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Search
              size={15}
              aria-hidden="true"
              style={{ position: 'absolute', right: '0.75rem', color: 'var(--ink-secondary)', pointerEvents: 'none' }}
            />
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        <div
          style={{
            padding: '2.25rem 1.25rem',
            textAlign: 'center',
            borderRadius: 'var(--radius-md)',
            border: '1px dashed var(--border-strong)',
            background: 'var(--bg-inset)',
          }}
        >
          <p style={{ margin: '0 0 0.35rem', fontWeight: 500 }}>
            {history.length === 0 ? 'No contract analyses recorded yet' : 'No matching history items'}
          </p>
          <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
            {history.length === 0
              ? 'Upload a text PDF, scanned PDF, DOCX, or paste contract text in Analyze to build your review history.'
              : 'Try clearing your search filter.'}
          </p>
        </div>
      ) : (
        <div className="table-wrapper">
          <table>
            <caption>Saved Contract Reviews ({filtered.length})</caption>
            <thead>
              <tr>
                <th scope="col">Document</th>
                <th scope="col">Extraction</th>
                <th scope="col">Risk Score</th>
                <th scope="col">Clauses / Words</th>
                <th scope="col">Analyzed At</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => {
                const riskSeverity =
                  item.overallRiskLevel === 'High'
                    ? 'high'
                    : item.overallRiskLevel === 'Moderate'
                    ? 'medium'
                    : 'standard';

                return (
                  <tr key={item.id}>
                    <th scope="row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                        {item.extractionMethod === 'pdf-ocr' ? (
                          <FileScan size={15} aria-hidden="true" style={{ color: 'var(--accent)', flexShrink: 0 }} />
                        ) : (
                          <FileText size={15} aria-hidden="true" style={{ color: 'var(--ink-secondary)', flexShrink: 0 }} />
                        )}
                        <span>{item.documentName}</span>
                      </div>
                    </th>
                    <td data-label="Extraction">
                      <span className="meta-chip">
                        {item.extractionMethod === 'pdf-ocr'
                          ? 'Scanned PDF (OCR)'
                          : item.fileType.toUpperCase()}
                      </span>
                    </td>
                    <td data-label="Risk Score">
                      <span className="severity-badge" data-severity={riskSeverity}>
                        {item.overallRiskScore} / 100 · {item.overallRiskLevel}
                      </span>
                    </td>
                    <td data-label="Clauses / Words">
                      {item.clauseCount} clauses · {item.wordCount.toLocaleString()} words
                    </td>
                    <td data-label="Analyzed At">
                      {new Date(item.analyzedAt).toLocaleString()}
                    </td>
                    <td data-label="Actions">
                      <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          disabled={loading}
                          onClick={() => onOpenItem(item.id)}
                        >
                          <ExternalLink size={13} aria-hidden="true" />
                          Revisit
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={loading}
                          aria-label={`Delete ${item.documentName} from history`}
                          onClick={() => onDeleteItem(item.id)}
                        >
                          <Trash2 size={13} aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
