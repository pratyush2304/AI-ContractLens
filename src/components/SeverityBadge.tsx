import { AlertOctagon, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import type { RiskSeverity } from '../../shared/types';

const LABELS: Record<RiskSeverity, string> = {
  high: 'High Risk',
  medium: 'Medium Risk',
  low: 'Low Risk',
  standard: 'Standard Term',
};

export function SeverityBadge({ severity }: { severity: RiskSeverity }) {
  return (
    <span className="severity-badge" data-severity={severity}>
      {severity === 'high' && <AlertOctagon size={14} aria-hidden="true" />}
      {severity === 'medium' && <AlertTriangle size={14} aria-hidden="true" />}
      {severity === 'low' && <Info size={14} aria-hidden="true" />}
      {severity === 'standard' && <CheckCircle2 size={14} aria-hidden="true" />}
      <span>{LABELS[severity]}</span>
    </span>
  );
}
