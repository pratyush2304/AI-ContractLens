import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileSearch,
  GitCompare,
  HelpCircle,
  Info,
  MessageSquareWarning,
  ShieldAlert,
} from 'lucide-react';
import { useId, useMemo, useRef, useState } from 'react';
import type { ContractAnalysis, RiskSeverity } from '../../shared/types';
import { SeverityBadge } from './SeverityBadge';

interface AnalysisDashboardProps {
  analysis: ContractAnalysis;
  onReset: () => void;
  onOpenCompareWithCurrent: (analysis: ContractAnalysis) => void;
}

type TabKey = 'clauses' | 'completeness' | 'deadlines' | 'questions' | 'raw';

export function AnalysisDashboard({
  analysis,
  onReset,
  onOpenCompareWithCurrent,
}: AnalysisDashboardProps) {
  const [activeTab, setActiveTab] = useState<TabKey>('clauses');
  const [severityFilter, setSeverityFilter] = useState<'all' | RiskSeverity>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [checkedQuestions, setCheckedQuestions] = useState<Record<string, boolean>>({});
  const [copiedQuestions, setCopiedQuestions] = useState(false);

  const searchInputId = useId();
  const tabRefs = useRef<Record<TabKey, HTMLButtonElement | null>>({
    clauses: null,
    completeness: null,
    deadlines: null,
    questions: null,
    raw: null,
  });

  const missingCount = analysis.missingClauses.filter(
    (m) => m.status === 'missing_or_unrecognized'
  ).length;

  const tabs: { key: TabKey; label: string; count?: number }[] = [
    { key: 'clauses', label: 'Clauses & Risks', count: analysis.clauses.length },
    { key: 'completeness', label: 'Missing Protections', count: missingCount },
    { key: 'deadlines', label: 'Deadlines & Renewals', count: analysis.deadlines.length },
    { key: 'questions', label: 'Lawyer Questions', count: analysis.lawyerQuestions.length },
    { key: 'raw', label: 'Extracted Text' },
  ];

  const filteredClauses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return analysis.clauses.filter((c) => {
      if (severityFilter !== 'all' && c.severity !== severityFilter) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        c.plainEnglish.toLowerCase().includes(q) ||
        c.excerpt.toLowerCase().includes(q)
      );
    });
  }, [analysis.clauses, severityFilter, searchQuery]);

  const highCount = analysis.clauses.filter((c) => c.severity === 'high').length;
  const medCount = analysis.clauses.filter((c) => c.severity === 'medium').length;

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentIdx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (currentIdx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (currentIdx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabs.length - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      const target = tabs[nextIdx];
      setActiveTab(target.key);
      tabRefs.current[target.key]?.focus();
    }
  };

  const handleCopyQuestions = async () => {
    const lines = analysis.lawyerQuestions.map(
      (q, i) => `${i + 1}. [${q.priority}] (${q.topic}) ${q.question}\n   Context: ${q.context}`
    );
    const body = `Questions for Legal Review — ${analysis.documentName}\n\n${lines.join('\n\n')}\n\n${analysis.disclaimer}`;
    await navigator.clipboard.writeText(body);
    setCopiedQuestions(true);
    setTimeout(() => setCopiedQuestions(false), 2000);
  };

  const handleExportMarkdown = () => {
    const md = [
      `# ContractLens AI Risk Summary: ${analysis.documentName}`,
      ``,
      `> ${analysis.disclaimer}`,
      ``,
      `- **Overall Risk Score:** ${analysis.overallRiskScore}/100 (${analysis.overallRiskLevel} Risk)`,
      `- **Methodology:** ${analysis.scoreBreakdown.methodologyNote}`,
      `- **Parties:** ${analysis.parties.join(', ')}`,
      `- **Governing Law:** ${analysis.governingLaw}`,
      `- **Engine:** ${analysis.modelUsed} (${analysis.providerUsed})`,
      ``,
      `## Executive Summary`,
      analysis.executiveSummary,
      ``,
      `## Extracted Clauses & Risk Flags`,
      ...analysis.clauses.flatMap((c) => [
        `### [${c.severity.toUpperCase()}] ${c.title} (${c.category})`,
        `- **Citation Status:** ${c.citationVerified ? 'Verified verbatim in contract' : 'Unverified / check source text'}`,
        `- **Excerpt:** "${c.excerpt}"`,
        `- **Plain English:** ${c.plainEnglish}`,
        `- **Why it matters:** ${c.whyItMatters}`,
        c.suggestedNegotiation ? `- **Suggested ask:** ${c.suggestedNegotiation}` : '',
        ``,
      ]),
      `## Core Protection Completeness`,
      ...analysis.missingClauses.map(
        (m) =>
          `- **${m.protectionName}** (${m.status === 'present' ? 'Present' : 'Not Detected'}): ${m.summary}`
      ),
      ``,
      `## Deadlines & Renewal Windows`,
      ...analysis.deadlines.map(
        (d) => `- **${d.label}** (${d.category}): ${d.dateOrWindow} — ${d.details}`
      ),
      ``,
      `## Questions to Discuss with a Lawyer`,
      ...analysis.lawyerQuestions.map(
        (q, idx) => `${idx + 1}. **[${q.priority}] ${q.topic}:** ${q.question} _(Ref: ${q.context})_`
      ),
    ].join('\n');

    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${analysis.documentName.replace(/\.[^.]+$/, '')}-risk-summary.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadIcs = () => {
    const now = new Date();
    const dtStamp = now.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    const reminderDate = new Date(now.getTime() + 7 * 86400_000);
    const ymd = reminderDate.toISOString().slice(0, 10).replace(/-/g, '');
    const summaryText = analysis.deadlines
      .map((d) => `${d.label}: ${d.dateOrWindow} (${d.details})`)
      .join('\\n');

    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//ContractLens AI//Contract Deadline Checklist//EN',
      'BEGIN:VEVENT',
      `UID:contractlens-${analysis.id}@local`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;VALUE=DATE:${ymd}`,
      `SUMMARY:Review Contract Deadlines — ${analysis.documentName}`,
      `DESCRIPTION:${summaryText || 'Review contract renewal and payment deadlines.'}`,
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${analysis.documentName.replace(/\.[^.]+$/, '')}-deadlines.ics`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
        <button type="button" className="btn btn-sm" onClick={onReset}>
          <ArrowLeft size={15} aria-hidden="true" />
          Upload another contract
        </button>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onOpenCompareWithCurrent(analysis)}
          >
            <GitCompare size={15} aria-hidden="true" />
            Compare with another version
          </button>
          <button type="button" className="btn btn-sm btn-primary" onClick={handleExportMarkdown}>
            <Download size={15} aria-hidden="true" />
            Export Summary (.md)
          </button>
        </div>
      </div>

      {analysis.promptInjectionDetected && (
        <div className="alert-error" role="alert">
          <ShieldAlert size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px' }} />
          <div>
            <strong>Security Warning:</strong> Embedded AI instruction-like text was found inside
            this document. Deterministic risk rules remain enforced—inspect this contract carefully.
          </div>
        </div>
      )}

      {(analysis.fallbackNotice || analysis.wasTruncated || analysis.deduplicated) && (
        <div className="privacy-notice" role="status" style={{ marginBottom: '1rem' }}>
          <Info size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px' }} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
            {analysis.fallbackNotice && <span>{analysis.fallbackNotice}</span>}
            {analysis.wasTruncated && (
              <span>
                Note: This contract exceeded the single-pass processing limit and was truncated cleanly
                at the boundary—verify later appendices manually.
              </span>
            )}
            {analysis.deduplicated && (
              <span>
                Duplicate upload detected — served your cached analysis without deducting another credit.
              </span>
            )}
          </div>
        </div>
      )}

      <section className="card summary-banner" aria-labelledby="summary-heading">
        <div className="risk-gauge-wrap" data-level={analysis.overallRiskLevel}>
          <svg viewBox="0 0 120 120" className="risk-gauge-svg" aria-hidden="true">
            <circle cx="60" cy="60" r="50" className="risk-gauge-track" />
            <circle
              cx="60"
              cy="60"
              r="50"
              className="risk-gauge-fill"
              style={{
                strokeDasharray: 314.16,
                strokeDashoffset: 314.16 * (1 - analysis.overallRiskScore / 100),
              }}
            />
          </svg>
          <div className="risk-gauge-center">
            <span className="risk-score-number">{analysis.overallRiskScore}</span>
            <span className="risk-score-label">{analysis.overallRiskLevel} Risk</span>
          </div>
        </div>

        <div>
          <h2 id="summary-heading" style={{ margin: '0 0 0.35rem', fontSize: '1.25rem' }}>
            {analysis.documentName}
          </h2>
          <p style={{ margin: 0, color: 'var(--ink-secondary)' }}>{analysis.executiveSummary}</p>
          <div className="meta-chips">
            <span className="meta-chip">
              <strong>Parties:</strong> {analysis.parties.join(' · ')}
            </span>
            <span className="meta-chip">
              <strong>Governing Law:</strong> {analysis.governingLaw}
            </span>
            <span className="meta-chip">
              <strong>Length:</strong> {analysis.wordCount.toLocaleString()} words
            </span>
            <span className="meta-chip">
              <strong>Engine:</strong> {analysis.modelUsed}
            </span>
            {analysis.extractionMethod === 'pdf-ocr' && (
              <span className="meta-chip" style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}>
                <strong>Source:</strong> Scanned PDF (OCR)
              </span>
            )}
            {analysis.perspective && analysis.perspective !== 'general' && (
              <span className="meta-chip">
                <strong>Perspective:</strong> {analysis.perspective}
              </span>
            )}
          </div>

          <details style={{ marginTop: '0.75rem', fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
              How this {analysis.overallRiskScore}/100 risk score is calculated
            </summary>
            <p style={{ margin: '0.4rem 0 0' }}>
              {analysis.scoreBreakdown.methodologyNote} Breakdown: 6 base +{' '}
              {analysis.scoreBreakdown.highRiskPoints} (high-risk) +{' '}
              {analysis.scoreBreakdown.mediumRiskPoints} (medium-risk) +{' '}
              {analysis.scoreBreakdown.lowRiskPoints} (low-risk) +{' '}
              {analysis.scoreBreakdown.missingProtectionPoints} (missing protections).
            </p>
          </details>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', minWidth: '185px' }}>
          <div className="severity-badge" data-severity="high">
            <ShieldAlert size={14} aria-hidden="true" />
            <span>
              {highCount} High Risk Flag{highCount === 1 ? '' : 's'}
            </span>
          </div>
          <div className="severity-badge" data-severity="medium">
            <MessageSquareWarning size={14} aria-hidden="true" />
            <span>
              {medCount} Medium Risk Flag{medCount === 1 ? '' : 's'}
            </span>
          </div>
          <div className="severity-badge" data-severity="low">
            <CalendarClock size={14} aria-hidden="true" />
            <span>
              {analysis.deadlines.length} Key Deadline{analysis.deadlines.length === 1 ? '' : 's'}
            </span>
          </div>
          {missingCount > 0 && (
            <div className="severity-badge" data-severity="medium">
              <HelpCircle size={14} aria-hidden="true" />
              <span>{missingCount} Omitted Protection{missingCount === 1 ? '' : 's'}</span>
            </div>
          )}
        </div>
      </section>

      <div className="tabs-bar" role="tablist" aria-label="Contract analysis sections">
        {tabs.map((tab, idx) => {
          const selected = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              ref={(el) => {
                tabRefs.current[tab.key] = el;
              }}
              id={`tab-${tab.key}`}
              type="button"
              role="tab"
              className="tab-btn"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActiveTab(tab.key)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
            >
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && <span className="tab-count">{tab.count}</span>}
            </button>
          );
        })}
      </div>

      {/* Tab Panel 1: Clauses & Risks */}
      <div role="tabpanel" aria-labelledby="tab-clauses" hidden={activeTab !== 'clauses'}>
        <div className="filter-toolbar">
          <search>
            <label htmlFor={searchInputId} className="visually-hidden">
              Filter clauses by keyword
            </label>
            <input
              id={searchInputId}
              type="search"
              className="field-input"
              style={{ minWidth: '250px' }}
              placeholder="Search clauses, IP, net 60, renewal…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </search>

          <div className="filter-pills" role="group" aria-label="Filter by risk severity">
            {(['all', 'high', 'medium', 'low', 'standard'] as const).map((sev) => (
              <button
                key={sev}
                type="button"
                className="filter-pill"
                aria-pressed={severityFilter === sev}
                onClick={() => setSeverityFilter(sev)}
              >
                {sev === 'all'
                  ? `All (${analysis.clauses.length})`
                  : sev === 'standard'
                  ? 'Standard'
                  : `${sev[0].toUpperCase()}${sev.slice(1)} Risk`}
              </button>
            ))}
          </div>
        </div>

        {filteredClauses.length === 0 ? (
          <div className="card">
            <p style={{ margin: 0, color: 'var(--ink-secondary)' }}>
              No clauses match the current search or severity filter.
            </p>
          </div>
        ) : (
          <ul className="clause-list">
            {filteredClauses.map((clause) => (
              <li key={clause.id} className="clause-card" data-severity={clause.severity}>
                <div className="clause-header">
                  <div>
                    <h3>{clause.title}</h3>
                    <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                      Category: {clause.category}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
                    <span
                      className="citation-pill"
                      data-verified={clause.citationVerified}
                    >
                      {clause.citationVerified ? (
                        <>
                          <BadgeCheck size={14} aria-hidden="true" />
                          Verified Quote
                        </>
                      ) : (
                        <>
                          <AlertTriangle size={14} aria-hidden="true" />
                          Unverified Excerpt
                        </>
                      )}
                    </span>
                    <SeverityBadge severity={clause.severity} />
                  </div>
                </div>

                <blockquote className="clause-quote">“{clause.excerpt}”</blockquote>

                <div className="clause-two-col">
                  <div className="clause-subblock">
                    <h4>Plain-English Meaning</h4>
                    <p>{clause.plainEnglish}</p>
                  </div>
                  <div className="clause-subblock">
                    <h4>Why It Matters</h4>
                    <p>{clause.whyItMatters}</p>
                  </div>
                </div>

                {clause.suggestedNegotiation && (
                  <div className="negotiation-tip">
                    <strong>Suggested discussion point:</strong> {clause.suggestedNegotiation}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Tab Panel 2: Missing Protections / Completeness */}
      <div role="tabpanel" aria-labelledby="tab-completeness" hidden={activeTab !== 'completeness'}>
        <p style={{ marginTop: 0, color: 'var(--ink-secondary)' }}>
          Distinguishes protections explicitly found in this contract from standard safeguards that
          appear omitted or unrecognized (and may live in a separate SOW or MSA).
        </p>

        <ul className="completeness-grid">
          {analysis.missingClauses.map((item) => {
            const isPresent = item.status === 'present';
            return (
              <li
                key={item.id}
                className="clause-card"
                data-severity={isPresent ? 'standard' : 'medium'}
              >
                <div className="clause-header">
                  <div>
                    <h3>{item.protectionName}</h3>
                    <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                      Area: {item.category}
                    </span>
                  </div>
                  <span
                    className="severity-badge"
                    data-severity={isPresent ? 'standard' : 'medium'}
                  >
                    {isPresent ? (
                      <CheckCircle2 size={14} aria-hidden="true" />
                    ) : (
                      <HelpCircle size={14} aria-hidden="true" />
                    )}
                    <span>{isPresent ? 'Present in Contract' : 'Not Detected / Omitted'}</span>
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: '0.9rem' }}>{item.summary}</p>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Tab Panel 3: Deadlines & Renewals */}
      <div role="tabpanel" aria-labelledby="tab-deadlines" hidden={activeTab !== 'deadlines'}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.9rem' }}>
          <p style={{ margin: 0, color: 'var(--ink-secondary)' }}>
            Key payment windows, renewal notice cutoffs, and termination timelines detected in this document.
          </p>
          <button type="button" className="btn btn-sm" onClick={handleDownloadIcs}>
            <CalendarClock size={15} aria-hidden="true" />
            Download Calendar Reminder (.ics)
          </button>
        </div>

        <div tabIndex={0} role="region" aria-labelledby="deadlines-caption" className="table-wrapper">
          <table>
            <caption id="deadlines-caption">Detected Contract Deadlines &amp; Renewal Dates</caption>
            <thead>
              <tr>
                <th scope="col">Milestone / Obligation</th>
                <th scope="col">Type</th>
                <th scope="col">Date or Window</th>
                <th scope="col">Urgency</th>
                <th scope="col">Practical Note</th>
              </tr>
            </thead>
            <tbody>
              {analysis.deadlines.length === 0 ? (
                <tr>
                  <td colSpan={5}>
                    No explicit dates or day-count windows detected. Double-check any attached Statements of Work or Order Forms.
                  </td>
                </tr>
              ) : (
                analysis.deadlines.map((d) => (
                  <tr key={d.id}>
                    <th scope="row">{d.label}</th>
                    <td data-label="Type">{d.category}</td>
                    <td data-label="Date or Window">
                      <strong>{d.dateOrWindow}</strong>
                    </td>
                    <td data-label="Urgency">
                      <SeverityBadge severity={d.urgency} />
                    </td>
                    <td data-label="Practical Note">{d.details}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Tab Panel 4: Lawyer Questions */}
      <div role="tabpanel" aria-labelledby="tab-questions" hidden={activeTab !== 'questions'}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.9rem' }}>
          <p style={{ margin: 0, color: 'var(--ink-secondary)' }}>
            Bring these targeted questions to an attorney or contract negotiation call to save review hours.
          </p>
          <button type="button" className="btn btn-sm" onClick={handleCopyQuestions}>
            {copiedQuestions ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
            {copiedQuestions ? 'Copied to clipboard' : 'Copy all questions'}
          </button>
        </div>

        <ul className="question-list">
          {analysis.lawyerQuestions.map((q) => {
            const checkboxId = `q-check-${q.id}`;
            return (
              <li key={q.id} className="question-item">
                <input
                  id={checkboxId}
                  type="checkbox"
                  checked={Boolean(checkedQuestions[q.id])}
                  onChange={(e) =>
                    setCheckedQuestions((prev) => ({ ...prev, [q.id]: e.target.checked }))
                  }
                />
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center', marginBottom: '0.25rem' }}>
                    <span
                      className="severity-badge"
                      data-severity={
                        q.priority === 'Must Ask'
                          ? 'high'
                          : q.priority === 'Recommended'
                          ? 'medium'
                          : 'low'
                      }
                    >
                      {q.priority}
                    </span>
                    <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--ink-muted)' }}>
                      {q.topic} · {q.context}
                    </span>
                  </div>
                  <label
                    htmlFor={checkboxId}
                    style={{
                      display: 'block',
                      fontWeight: 600,
                      textDecoration: checkedQuestions[q.id] ? 'line-through' : 'none',
                      color: checkedQuestions[q.id] ? 'var(--ink-muted)' : 'var(--ink-primary)',
                      cursor: 'pointer',
                    }}
                  >
                    {q.question}
                  </label>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Tab Panel 5: Extracted Text */}
      <div role="tabpanel" aria-labelledby="tab-raw" hidden={activeTab !== 'raw'}>
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.65rem' }}>
            <FileSearch size={18} aria-hidden="true" />
            <h3 id="raw-preview-title" style={{ margin: 0 }}>
              Extracted Document Text Preview
            </h3>
          </div>
          <pre
            className="raw-pre"
            role="region"
            aria-labelledby="raw-preview-title"
            tabIndex={0}
          >
            <code>{analysis.rawTextPreview}</code>
          </pre>
        </div>
      </div>
    </div>
  );
}
