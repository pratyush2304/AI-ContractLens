export type RiskSeverity = 'high' | 'medium' | 'low' | 'standard';

export type ClauseCategory =
  | 'Payment Terms'
  | 'Termination & Renewal'
  | 'Liability & Indemnification'
  | 'IP & Ownership'
  | 'Confidentiality'
  | 'Non-Compete & Exclusivity'
  | 'Dispute Resolution'
  | 'Scope & Deliverables'
  | 'General';

export interface ExtractedClause {
  id: string;
  title: string;
  category: ClauseCategory;
  severity: RiskSeverity;
  excerpt: string;
  citationVerified: boolean;
  plainEnglish: string;
  whyItMatters: string;
  suggestedNegotiation?: string;
}

export interface MissingClauseCheck {
  id: string;
  category: ClauseCategory;
  protectionName: string;
  status: 'present' | 'missing_or_unrecognized';
  summary: string;
}

export interface RiskScoreBreakdown {
  highRiskPoints: number;
  mediumRiskPoints: number;
  lowRiskPoints: number;
  missingProtectionPoints: number;
  methodologyNote: string;
}

export interface ContractDeadline {
  id: string;
  label: string;
  category: 'Payment' | 'Renewal' | 'Notice Period' | 'Termination' | 'Delivery' | 'Cure Period';
  dateOrWindow: string;
  urgency: 'high' | 'medium' | 'low';
  details: string;
}

export interface LawyerQuestion {
  id: string;
  topic: ClauseCategory;
  priority: 'Must Ask' | 'Recommended' | 'Clarify';
  question: string;
  context: string;
}

export type ExtractionMethod = 'pdf-text' | 'pdf-ocr' | 'docx' | 'txt' | 'text';

export type AnalysisPerspective = 'general' | 'freelancer' | 'buyer' | 'agency';

export interface ContractAnalysis {
  id: string;
  documentName: string;
  fileType: 'pdf' | 'docx' | 'txt' | 'sample';
  extractionMethod?: ExtractionMethod;
  perspective?: AnalysisPerspective;
  analyzedAt: string;
  providerUsed: 'heuristic-demo' | 'openai' | 'gemini' | 'anthropic';
  modelUsed: string;
  overallRiskScore: number; // 0 to 100
  overallRiskLevel: 'High' | 'Moderate' | 'Low';
  scoreBreakdown: RiskScoreBreakdown;
  executiveSummary: string;
  parties: string[];
  governingLaw: string;
  wordCount: number;
  characterCount: number;
  wasTruncated: boolean;
  promptInjectionDetected: boolean;
  fallbackNotice?: string;
  deduplicated?: boolean;
  clauses: ExtractedClause[];
  missingClauses: MissingClauseCheck[];
  deadlines: ContractDeadline[];
  lawyerQuestions: LawyerQuestion[];
  disclaimer: string;
  rawTextPreview: string;
}

export interface DiffSegment {
  type: 'added' | 'removed' | 'unchanged';
  value: string;
}

export interface VersionChangeHighlight {
  id: string;
  area: ClauseCategory;
  impact: 'Increases Risk' | 'Reduces Risk' | 'Neutral Clarification';
  summary: string;
  v1Snippet?: string;
  v2Snippet?: string;
}

export interface VersionComparisonResult {
  v1Name: string;
  v2Name: string;
  comparedAt: string;
  riskDelta: number;
  v1RiskScore: number;
  v2RiskScore: number;
  summary: string;
  stats: {
    addedLines: number;
    removedLines: number;
    unchangedLines: number;
  };
  highlights: VersionChangeHighlight[];
  diffSegments: DiffSegment[];
  disclaimer: string;
}

export type LLMProviderName = 'auto' | 'heuristic-demo' | 'openai' | 'gemini' | 'anthropic';

export interface ProviderStatus {
  activeDefault: LLMProviderName;
  configuredKeys: {
    openai: boolean;
    gemini: boolean;
    anthropic: boolean;
  };
}

export type BillingPlanId = 'pay-per-doc' | 'pro-monthly' | 'agency-monthly';

export interface BillingState {
  planId: BillingPlanId;
  creditsRemaining: number;
  monthlyLimit: number | null; // null = unlimited
  documentsAnalyzedThisMonth: number;
}

export interface SampleContract {
  id: string;
  title: string;
  subtitle: string;
  audience: string;
  fileName: string;
  text: string;
  v2Title?: string;
  v2Text?: string;
}

export type UserRole = 'user' | 'admin';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  planId: BillingPlanId;
  creditsRemaining: number;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  userEmail: string;
  userRole: UserRole;
  action:
    | 'LOGIN'
    | 'REGISTER'
    | 'ANALYZE_UPLOAD'
    | 'ANALYZE_TEXT'
    | 'COMPARE_VERSIONS'
    | 'PURCHASE_PLAN'
    | 'ADMIN_CREDIT_UPDATE';
  detail: string;
  riskLevel?: 'High' | 'Moderate' | 'Low';
}

export interface CheckoutInitResponse {
  mode: 'stripe' | 'sandbox';
  planId: 'pro-monthly' | 'agency-monthly';
  planName: string;
  amountInr: number;
  creditsLabel: string;
  checkoutUrl?: string;
  orderToken?: string;
}

export interface AnalysisHistorySummary {
  id: string;
  documentName: string;
  fileType: ContractAnalysis['fileType'];
  extractionMethod?: ExtractionMethod;
  perspective?: AnalysisPerspective;
  analyzedAt: string;
  overallRiskScore: number;
  overallRiskLevel: ContractAnalysis['overallRiskLevel'];
  wordCount: number;
  providerUsed: ContractAnalysis['providerUsed'];
  clauseCount: number;
}

export interface AnalysisHistoryRecord extends AnalysisHistorySummary {
  userEmail: string;
  analysis: ContractAnalysis;
}

export interface AdminOverview {
  stats: {
    totalUsers: number;
    adminUsers: number;
    totalAnalyses: number;
    highRiskCount: number;
    providerDefault: LLMProviderName;
  };
  users: AuthUser[];
  recentActivity: AuditLogEntry[];
}
