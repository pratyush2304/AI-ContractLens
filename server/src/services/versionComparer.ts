import { diffLines } from 'diff';
import type {
  DiffSegment,
  VersionChangeHighlight,
  VersionComparisonResult,
} from '../../../shared/types.js';
import { analyzeContractHeuristically, STANDARD_DISCLAIMER } from './heuristicAnalyzer.js';

export function compareContractVersions(
  v1Text: string,
  v2Text: string,
  v1Name = 'Version 1 (Original)',
  v2Name = 'Version 2 (Revised)'
): VersionComparisonResult {
  const v1Analysis = analyzeContractHeuristically(v1Text, v1Name, 'txt');
  const v2Analysis = analyzeContractHeuristically(v2Text, v2Name, 'txt');

  const rawDiff = diffLines(v1Text.trim(), v2Text.trim());
  const diffSegments: DiffSegment[] = [];
  let addedLines = 0;
  let removedLines = 0;
  let unchangedLines = 0;

  for (const part of rawDiff) {
    const lineCount = part.value.split('\n').filter((l) => l.length > 0).length || 1;
    if (part.added) {
      addedLines += lineCount;
      diffSegments.push({ type: 'added', value: part.value });
    } else if (part.removed) {
      removedLines += lineCount;
      diffSegments.push({ type: 'removed', value: part.value });
    } else {
      unchangedLines += lineCount;
      diffSegments.push({ type: 'unchanged', value: part.value });
    }
  }

  const highlights: VersionChangeHighlight[] = [];
  const v1ByTitle = new Map(v1Analysis.clauses.map((c) => [c.title, c]));
  const v2ByTitle = new Map(v2Analysis.clauses.map((c) => [c.title, c]));

  // Clauses removed in v2 (often risks resolved!)
  for (const [title, clause] of v1ByTitle) {
    if (!v2ByTitle.has(title) && (clause.severity === 'high' || clause.severity === 'medium')) {
      highlights.push({
        id: `hl-rem-${highlights.length + 1}`,
        area: clause.category,
        impact: 'Reduces Risk',
        summary: `Removed or softened "${title}" present in ${v1Name}.`,
        v1Snippet: clause.excerpt,
      });
    }
  }

  // Clauses newly introduced in v2
  for (const [title, clause] of v2ByTitle) {
    if (!v1ByTitle.has(title)) {
      highlights.push({
        id: `hl-add-${highlights.length + 1}`,
        area: clause.category,
        impact:
          clause.severity === 'high' || clause.severity === 'medium'
            ? 'Increases Risk'
            : clause.severity === 'standard'
            ? 'Reduces Risk'
            : 'Neutral Clarification',
        summary: `Added "${title}" in ${v2Name}.`,
        v2Snippet: clause.excerpt,
      });
    }
  }

  if (highlights.length === 0 && (addedLines > 0 || removedLines > 0)) {
    highlights.push({
      id: 'hl-text-diff',
      area: 'General',
      impact: 'Neutral Clarification',
      summary: `Detected ${addedLines} added line(s) and ${removedLines} removed line(s) with no major risk-tier shift.`,
    });
  }

  const riskDelta = v2Analysis.overallRiskScore - v1Analysis.overallRiskScore;
  const directionText =
    riskDelta < 0
      ? `Version 2 reduces overall risk score by ${Math.abs(riskDelta)} points (${v1Analysis.overallRiskScore} → ${v2Analysis.overallRiskScore}).`
      : riskDelta > 0
      ? `Version 2 increases overall risk score by ${riskDelta} points (${v1Analysis.overallRiskScore} → ${v2Analysis.overallRiskScore}).`
      : `Overall risk score remained unchanged at ${v2Analysis.overallRiskScore}/100 across ${addedLines + removedLines} changed lines.`;

  return {
    v1Name,
    v2Name,
    comparedAt: new Date().toISOString(),
    riskDelta,
    v1RiskScore: v1Analysis.overallRiskScore,
    v2RiskScore: v2Analysis.overallRiskScore,
    summary: directionText,
    stats: {
      addedLines,
      removedLines,
      unchangedLines,
    },
    highlights,
    diffSegments,
    disclaimer: STANDARD_DISCLAIMER,
  };
}
