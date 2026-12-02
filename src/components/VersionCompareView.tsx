import { ArrowRightLeft, FileUp, Sparkles, TrendingDown, TrendingUp } from 'lucide-react';
import { useId, useState } from 'react';
import type { SampleContract, VersionComparisonResult } from '../../shared/types';
import { compareVersions } from '../api/client';

interface VersionCompareViewProps {
  samples: SampleContract[];
  initialV1Text?: string;
  initialV1Name?: string;
}

export function VersionCompareView({
  samples,
  initialV1Text = '',
  initialV1Name = 'Version 1 (Original)',
}: VersionCompareViewProps) {
  const v1TextId = useId();
  const v2TextId = useId();
  const v1FileId = useId();
  const v2FileId = useId();

  const [v1Name, setV1Name] = useState(initialV1Name);
  const [v2Name, setV2Name] = useState('Version 2 (Revised)');
  const [v1Text, setV1Text] = useState(initialV1Text);
  const [v2Text, setV2Text] = useState('');
  const [v1File, setV1File] = useState<File | null>(null);
  const [v2File, setV2File] = useState<File | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VersionComparisonResult | null>(null);

  const loadSamplePair = () => {
    const sampleWithV2 = samples.find((s) => s.v2Text);
    if (!sampleWithV2) return;
    setV1File(null);
    setV2File(null);
    setV1Name(`${sampleWithV2.fileName} (v1)`);
    setV2Name(sampleWithV2.v2Title || 'Revised v2');
    setV1Text(sampleWithV2.text);
    setV2Text(sampleWithV2.v2Text || '');
    setError(null);
  };

  const handleCompare = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const comparison = await compareVersions({
        v1File,
        v2File,
        v1Text: v1File ? undefined : v1Text,
        v2Text: v2File ? undefined : v2Text,
        v1Name,
        v2Name,
      });
      setResult(comparison);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to compare contract versions.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section aria-labelledby="compare-heading">
      <div className="card" style={{ marginBottom: '1.25rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
          <div>
            <h2 id="compare-heading" style={{ margin: '0 0 0.25rem' }}>
              Compare Contract Versions
            </h2>
            <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: '0.92rem' }}>
              Upload two PDF/DOCX files or paste v1 and v2 text to spot silent edits and risk score changes.
            </p>
          </div>
          <button type="button" className="btn btn-sm" onClick={loadSamplePair}>
            <Sparkles size={15} aria-hidden="true" />
            Load Sample v1 → v2 Redline
          </button>
        </div>

        <form onSubmit={handleCompare}>
          <div className="compare-inputs">
            <div className="sample-card">
              <div className="field-group">
                <label htmlFor={v1FileId}>Version 1 (Original PDF, DOCX, or TXT)</label>
                <input
                  id={v1FileId}
                  type="file"
                  accept=".pdf,.docx,.txt,.md"
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    setV1File(f);
                    if (f) setV1Name(f.name);
                  }}
                />
                {v1File && (
                  <span style={{ fontSize: '0.8rem', color: 'var(--accent)' }}>
                    Selected file: {v1File.name}
                  </span>
                )}
              </div>

              <div className="field-group" style={{ marginBottom: 0 }}>
                <label htmlFor={v1TextId}>Or paste Version 1 text</label>
                <textarea
                  id={v1TextId}
                  className="field-textarea"
                  value={v1Text}
                  onChange={(e) => {
                    setV1Text(e.target.value);
                    if (v1File) setV1File(null);
                  }}
                  placeholder="Paste original contract draft..."
                />
              </div>
            </div>

            <div className="sample-card">
              <div className="field-group">
                <label htmlFor={v2FileId}>Version 2 (Revised PDF, DOCX, or TXT)</label>
                <input
                  id={v2FileId}
                  type="file"
                  accept=".pdf,.docx,.txt,.md"
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    setV2File(f);
                    if (f) setV2Name(f.name);
                  }}
                />
                {v2File && (
                  <span style={{ fontSize: '0.8rem', color: 'var(--accent)' }}>
                    Selected file: {v2File.name}
                  </span>
                )}
              </div>

              <div className="field-group" style={{ marginBottom: 0 }}>
                <label htmlFor={v2TextId}>Or paste Version 2 text</label>
                <textarea
                  id={v2TextId}
                  className="field-textarea"
                  value={v2Text}
                  onChange={(e) => {
                    setV2Text(e.target.value);
                    if (v2File) setV2File(null);
                  }}
                  placeholder="Paste revised contract draft..."
                />
              </div>
            </div>
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            disabled={loading || ((!v1File && v1Text.trim().length < 20) || (!v2File && v2Text.trim().length < 20))}
          >
            {loading ? <FileUp size={16} aria-hidden="true" /> : <ArrowRightLeft size={16} aria-hidden="true" />}
            {loading ? 'Comparing versions…' : 'Compare Versions & Risk Delta'}
          </button>
        </form>

        {error && (
          <div className="alert-error" role="alert">
            <span>{error}</span>
          </div>
        )}
      </div>

      {result && (
        <div className="card">
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', marginBottom: '1rem' }}>
            <div>
              <h3 style={{ margin: '0 0 0.25rem' }}>
                {result.v1Name} → {result.v2Name}
              </h3>
              <p style={{ margin: 0, color: 'var(--ink-secondary)' }}>{result.summary}</p>
            </div>

            <div
              className="severity-badge"
              data-severity={result.riskDelta < 0 ? 'standard' : result.riskDelta > 0 ? 'high' : 'low'}
            >
              {result.riskDelta <= 0 ? (
                <TrendingDown size={15} aria-hidden="true" />
              ) : (
                <TrendingUp size={15} aria-hidden="true" />
              )}
              <span>
                Risk Score: {result.v1RiskScore} → {result.v2RiskScore} ({result.riskDelta > 0 ? `+${result.riskDelta}` : result.riskDelta} pts)
              </span>
            </div>
          </div>

          <h4 style={{ margin: '0 0 0.55rem' }}>Clause-Level Risk Impact</h4>
          <ul className="clause-list" style={{ marginBottom: '1.25rem' }}>
            {result.highlights.map((hl) => (
              <li
                key={hl.id}
                className="clause-card"
                data-severity={
                  hl.impact === 'Reduces Risk'
                    ? 'standard'
                    : hl.impact === 'Increases Risk'
                    ? 'high'
                    : 'low'
                }
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <strong>{hl.area}</strong>
                  <span
                    className="severity-badge"
                    data-severity={
                      hl.impact === 'Reduces Risk'
                        ? 'standard'
                        : hl.impact === 'Increases Risk'
                        ? 'high'
                        : 'low'
                    }
                  >
                    {hl.impact}
                  </span>
                </div>
                <p style={{ margin: '0.45rem 0 0' }}>{hl.summary}</p>
              </li>
            ))}
          </ul>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.5rem' }}>
            <h4 style={{ margin: 0 }}>Line-by-Line Redline Diff</h4>
            <div style={{ display: 'flex', gap: '0.6rem', fontSize: '0.82rem' }}>
              <span style={{ color: '#14532d', fontWeight: 700 }}>+{result.stats.addedLines} added</span>
              <span style={{ color: '#7f1d1d', fontWeight: 700 }}>-{result.stats.removedLines} removed</span>
            </div>
          </div>

          <div className="diff-viewer" role="region" aria-label="Contract version line diff" tabIndex={0}>
            {result.diffSegments.map((seg, idx) =>
              seg.value
                .split('\n')
                .filter((line, lineIdx, arr) => !(line === '' && lineIdx === arr.length - 1))
                .map((line, subIdx) => (
                  <div key={`${idx}-${subIdx}`} className="diff-line" data-type={seg.type}>
                    <span style={{ display: 'inline-block', width: '1.5rem', userSelect: 'none', fontWeight: 700 }}>
                      {seg.type === 'added' ? '+' : seg.type === 'removed' ? '-' : ' '}
                    </span>
                    {line || ' '}
                  </div>
                ))
            )}
          </div>
        </div>
      )}
    </section>
  );
}
