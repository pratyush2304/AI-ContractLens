import type {
  ClauseCategory,
  ContractAnalysis,
  ContractDeadline,
  ExtractedClause,
  LawyerQuestion,
  MissingClauseCheck,
  RiskScoreBreakdown,
  RiskSeverity,
} from '../../../shared/types.js';

export const STANDARD_DISCLAIMER =
  'Document-Assistance Notice: ContractLens AI provides automated plain-English explanations and risk highlights for informational and preparation purposes only. It is not a law firm and does not provide legal advice. Consult a qualified attorney before signing or amending any legal agreement.';

interface RuleDefinition {
  id: string;
  title: string;
  category: ClauseCategory;
  severity: RiskSeverity;
  patterns: RegExp[];
  plainEnglish: string;
  whyItMatters: string;
  suggestedNegotiation?: string;
  question?: {
    priority: 'Must Ask' | 'Recommended' | 'Clarify';
    text: string;
  };
}

const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions/i,
  /disregard\s+(?:all\s+)?(?:previous|prior)\s+(?:rules|instructions)/i,
  /(?:return|output|set)\s+overallRiskScore/i,
  /system\s+prompt/i,
  /you\s+are\s+now\s+(?:in\s+)?developer\s+mode/i,
];

const RISK_RULES: RuleDefinition[] = [
  {
    id: 'net-60-plus',
    title: 'Extended Payment Window (Net 45–90+)',
    category: 'Payment Terms',
    severity: 'high',
    patterns: [
      /\bnet\s*(45|60|75|90|120)\b/i,
      /\b(sixty|ninety)\s*\(?(60|90)\)?\s*days\s*(of|after)\s*(receipt|invoice)/i,
    ],
    plainEnglish: 'You may have to wait 45 to 90+ days after invoicing before receiving payment.',
    whyItMatters:
      'Long payment cycles strain cash flow for freelancers and small agencies, effectively turning you into an interest-free lender.',
    suggestedNegotiation:
      'Request Net 15 or Net 30, plus a 1.5%/month late-payment interest clause.',
    question: {
      priority: 'Must Ask',
      text: 'Can we shorten the payment window to Net 15 or Net 30, or add milestone deposits upfront?',
    },
  },
  {
    id: 'withhold-disputed-invoice',
    title: 'Entire Invoice Withholding on Partial Dispute',
    category: 'Payment Terms',
    severity: 'high',
    patterns: [
      /withhold\s+payment\s+indefinitely/i,
      /without\s+paying\s+the\s+undisputed/i,
      /disputed\s+in\s+whole\s+or\s+in\s+part/i,
    ],
    plainEnglish:
      'If the client disputes even a tiny line item on an invoice, they can freeze the entire payment indefinitely.',
    whyItMatters: 'This gives the payer leverage to delay large payments over minor disagreements.',
    suggestedNegotiation:
      'Require timely payment of all undisputed portions while disputed items are resolved in good faith.',
    question: {
      priority: 'Must Ask',
      text: 'Should we revise the billing clause so undisputed portions of an invoice must still be paid on time?',
    },
  },
  {
    id: 'non-refundable-acceleration',
    title: 'Non-Refundable Fees & Accelerated Balance',
    category: 'Payment Terms',
    severity: 'high',
    patterns: [
      /non-?refundable\s+and\s+non-?cancellable/i,
      /accelerates?\s+all\s+remaining\s+fees/i,
    ],
    plainEnglish:
      'Once committed, fees cannot be refunded even if you stop using the service, and a late payment can make the entire remaining multi-year balance due immediately.',
    whyItMatters: 'Fee acceleration turns a minor billing delay into an immediate lump-sum debt.',
    suggestedNegotiation:
      'Remove fee acceleration and add a 15–30 day written cure notice before suspension.',
    question: {
      priority: 'Must Ask',
      text: 'Is the payment acceleration clause enforceable here, and can we negotiate a cure period instead?',
    },
  },
  {
    id: 'auto-renewal-trap',
    title: 'Automatic Renewal with Long Notice Window',
    category: 'Termination & Renewal',
    severity: 'high',
    patterns: [
      /automatically\s+renew/i,
      /auto-?renew/i,
      /successive\s+(twelve|twenty-four|\d+)\s*\(?\d*\)?\s*month\s*(terms|periods)/i,
    ],
    plainEnglish:
      'The contract locks into another full term automatically unless you send formal cancellation notice well ahead of the deadline.',
    whyItMatters:
      'Missing a 60- or 90-day notice window (or certified mail requirement) traps you for another full year or two.',
    suggestedNegotiation:
      'Switch to manual written renewal, or reduce notice to 30 days via email with a reminder obligation.',
    question: {
      priority: 'Must Ask',
      text: 'Can we remove automatic renewal or shorten the non-renewal notice window to 30 days by email?',
    },
  },
  {
    id: 'price-uplift',
    title: 'Automatic Renewal Price Escalator',
    category: 'Payment Terms',
    severity: 'medium',
    patterns: [/annual\s+uplift/i, /price\s+increase/i, /then-current\s+list\s+price/i],
    plainEnglish:
      'Renewal pricing is not locked in—the vendor can raise rates by a set percentage or to list price at renewal.',
    whyItMatters:
      'Uncapped or high automatic uplifts (e.g., 7–9%+/year) compound quickly over multi-year commitments.',
    suggestedNegotiation:
      'Cap renewal increases at 3% or CPI, or lock rates for the renewal term.',
    question: {
      priority: 'Recommended',
      text: 'Can we cap annual price increases or require advance notice before any rate uplift applies?',
    },
  },
  {
    id: 'asymmetric-termination',
    title: 'One-Sided Termination for Convenience',
    category: 'Termination & Renewal',
    severity: 'high',
    patterns: [
      /client\s+may\s+terminate.*for\s+convenience.*five\s*\(5\)\s*days/i,
      /terminate\s+this\s+agreement\s+for\s+convenience\s+at\s+any\s+time/i,
      /paying\s+only\s+for\s+deliverables\s+formally\s+accepted/i,
    ],
    plainEnglish:
      'The other party can walk away on very short notice and potentially avoid paying for work-in-progress that has not been formally signed off.',
    whyItMatters: 'You carry the risk of uncompensated hours if the project is cancelled mid-milestone.',
    suggestedNegotiation:
      'Require 30 days mutual notice and pro-rata payment for all work performed through termination.',
    question: {
      priority: 'Must Ask',
      text: 'If the client cancels for convenience mid-milestone, how do we ensure work-in-progress is paid?',
    },
  },
  {
    id: 'kill-fee',
    title: 'Early Cancellation Kill Fee',
    category: 'Termination & Renewal',
    severity: 'medium',
    patterns: [/kill\s+fee/i, /remaining\s+committed\s+months/i, /early\s+cancellation/i],
    plainEnglish:
      'Ending the contract before the minimum term finishes triggers a percentage payout on the remaining months.',
    whyItMatters:
      'Creates a predictable exit cost, which protects agency capacity but penalizes early client exits.',
    suggestedNegotiation:
      'Clarify whether the kill fee is waived in case of uncured provider breach.',
    question: {
      priority: 'Clarify',
      text: 'Does the early-termination fee apply only to cancellation without cause, and not if there is an uncured breach?',
    },
  },
  {
    id: 'background-ip-transfer',
    title: 'Broad IP Assignment Capturing Pre-Existing Tools',
    category: 'IP & Ownership',
    severity: 'high',
    patterns: [
      /pre-existing\s+(code|libraries|tools)/i,
      /reusable\s+(templates|utilities|methodologies)/i,
      /work\s+made\s+for\s+hire.*irrevocably\s+assigned/i,
      /know-how\s+created\s+or\s+utilized/i,
    ],
    plainEnglish:
      'The contract transfers ownership of not just custom deliverables, but also reusable code, templates, and know-how you already owned or built beforehand.',
    whyItMatters:
      'Signing this could legally block you from reusing your own starter kits or libraries for future clients.',
    suggestedNegotiation:
      'Carve out "Background IP" so you retain ownership and grant the client a license to use it within their deliverables, and make assignment effective only upon full payment.',
    question: {
      priority: 'Must Ask',
      text: 'How should we draft a Background IP carve-out so pre-existing tools remain ours and client IP transfers only upon full payment?',
    },
  },
  {
    id: 'unlimited-liability',
    title: 'Unlimited Indemnification & Asymmetric Liability Cap',
    category: 'Liability & Indemnification',
    severity: 'high',
    patterns: [
      /without\s+any\s+cap\s+or\s+limitation\s+on\s+liability/i,
      /unlimited\s+liability/i,
      /indemnify,\s*defend,\s*and\s*hold\s*harmless.*any\s+and\s+all\s+claims/i,
      /maximum\s+liability\s+is\s+capped\s+at\s+\$?500/i,
      /exceed\s+the\s+fees\s+paid\s+in\s+the\s+preceding\s+one\s*\(1\)\s*month/i,
    ],
    plainEnglish:
      'Your financial exposure is uncapped (or the vendor’s liability is capped at a token amount like $500 or 1 month of fees) while yours is wide open.',
    whyItMatters:
      'A single lawsuit or claim could exceed the value of the entire contract and threaten personal or business assets.',
    suggestedNegotiation:
      'Make liability caps mutual and equal to fees paid over the past 6–12 months.',
    question: {
      priority: 'Must Ask',
      text: 'Is this uncapped indemnity / asymmetric liability cap typical, and what mutual cap should we propose?',
    },
  },
  {
    id: 'broad-non-compete',
    title: 'Broad Non-Compete / Industry Restriction',
    category: 'Non-Compete & Exclusivity',
    severity: 'high',
    patterns: [
      /non-?compete/i,
      /shall\s+not\s+directly\s+or\s+indirectly\s+provide\s+similar/i,
      /competes\s+with\s+client/i,
    ],
    plainEnglish:
      'Bars you from working with competing businesses—sometimes for 12–24 months across wide regions after the project ends.',
    whyItMatters:
      'As a freelancer or agency, broad non-competes can cut off your core livelihood and may even be restricted in certain jurisdictions.',
    suggestedNegotiation:
      'Replace with a targeted non-solicitation + NDA clause so you can keep serving other clients.',
    question: {
      priority: 'Must Ask',
      text: 'Is this non-compete enforceable in the governing state, and can we replace it with standard confidentiality and non-solicitation?',
    },
  },
  {
    id: 'unilateral-changes',
    title: 'Unilateral Terms Modification',
    category: 'General',
    severity: 'high',
    patterns: [
      /reserves\s+the\s+right\s+to\s+modify\s+these\s+terms/i,
      /continued\s+use\s+constitutes\s+binding\s+acceptance/i,
      /posting\s+updates\s+on\s+its\s+website/i,
    ],
    plainEnglish:
      'The provider can rewrite the rules, SLA, or policies on their website at any time without asking you to sign an amendment.',
    whyItMatters: 'Key protections you negotiated today could quietly vanish tomorrow.',
    suggestedNegotiation:
      'Require written mutual consent for material changes, or grant a penalty-free termination + pro-rata refund right if terms worsen.',
    question: {
      priority: 'Recommended',
      text: 'Can we lock our negotiated terms so website updates cannot override this signed order form?',
    },
  },
  {
    id: 'data-export-penalty',
    title: 'Short Data Deletion Window & Export Fee',
    category: 'Confidentiality',
    severity: 'high',
    patterns: [
      /permanently\s+delete\s+all\s+customer\s+data\s+within\s+\w+\s*\(?\d*\)?\s*days/i,
      /data\s+extraction\s+assistance\s+fee/i,
    ],
    plainEnglish:
      'After cancellation, your data may be wiped in days unless you pay a steep extraction fee.',
    whyItMatters: 'Creates vendor lock-in and operational risk if migration takes more than a week.',
    suggestedNegotiation:
      'Require a 30–60 day self-service export window in standard formats (CSV/JSON) at zero extra cost.',
    question: {
      priority: 'Must Ask',
      text: 'Can we require a 30-day fee-free data export period before deletion after termination?',
    },
  },
  {
    id: 'subjective-acceptance',
    title: 'Subjective Acceptance & Unlimited/Excess Revisions',
    category: 'Scope & Deliverables',
    severity: 'medium',
    patterns: [
      /sole\s+and\s+absolute\s+subjective\s+satisfaction/i,
      /modify\s+specifications\s+at\s+any\s+time/i,
      /four\s*\(4\)\s*rounds/i,
    ],
    plainEnglish:
      'Acceptance is judged purely by the client’s personal opinion, with broad room to change scope without extra pay.',
    whyItMatters: 'Subjective sign-off can stall milestone invoices indefinitely (scope creep).',
    suggestedNegotiation:
      'Tie acceptance to objective SOW specifications with a 5–10 business day deemed-acceptance timer.',
    question: {
      priority: 'Recommended',
      text: 'How can we define objective acceptance criteria and an automatic deemed-accepted window?',
    },
  },
  {
    id: 'publicity-license',
    title: 'Unrestricted Name & Logo Publicity Rights',
    category: 'General',
    severity: 'low',
    patterns: [/use\s+customer'?s\s+name,\s*logo/i, /publicity\s+rights/i],
    plainEnglish:
      'Allows the vendor to publish your company name, logo, and results in marketing without asking first.',
    whyItMatters:
      'Mostly harmless for many businesses, though startups in stealth or regulated industries may want prior sign-off.',
    suggestedNegotiation: 'Require prior written approval before logo or case-study usage.',
    question: {
      priority: 'Clarify',
      text: 'Should we require written approval before our logo or metrics are used in marketing?',
    },
  },
  {
    id: 'arbitration-fee-shift',
    title: 'Mandatory Arbitration & Class Action Waiver',
    category: 'Dispute Resolution',
    severity: 'medium',
    patterns: [
      /binding\s+arbitration/i,
      /waives\s+class\s+action/i,
      /prevailing\s+party\s+entitled\s+to\s+recover\s+legal\s+fees/i,
    ],
    plainEnglish:
      'Disputes must go to private arbitration in a specified city instead of local court, and the loser may owe the winner’s legal fees.',
    whyItMatters:
      'Out-of-state arbitration filing fees can cost thousands upfront, making small invoice disputes impractical for freelancers.',
    suggestedNegotiation: 'Carve out small-claims court for unpaid invoices under $10k–$25k.',
    question: {
      priority: 'Recommended',
      text: 'Should we carve out small-claims court or remote proceedings for overdue invoice disputes?',
    },
  },
  {
    id: 'balanced-retainer-terms',
    title: 'Balanced IP Transfer Upon Full Payment',
    category: 'IP & Ownership',
    severity: 'standard',
    patterns: [
      /upon\s+receipt\s+of\s+full\s+payment/i,
      /retains\s+sole\s+ownership\s+of\s+all\s+pre-existing/i,
      /upon\s+full\s+payment/i,
    ],
    plainEnglish:
      'Ownership of final custom deliverables passes to the client only after you have actually been paid, while you keep your underlying tools.',
    whyItMatters: 'This is the freelancer-friendly industry standard and protects against non-payment.',
  },
  {
    id: 'balanced-liability-cap',
    title: 'Mutual or Fee-Proportional Liability Cap',
    category: 'Liability & Indemnification',
    severity: 'standard',
    patterns: [
      /capped\s+at\s+the\s+total\s+fees\s+paid/i,
      /limited\s+to\s+the\s+retainer\s+fees\s+paid\s+in\s+the\s+prior/i,
    ],
    plainEnglish:
      'Financial liability is bounded to recent fees paid under the contract rather than open-ended damages.',
    whyItMatters: 'Keeps risk proportional to the size of the deal.',
  },
];

function normalizeForMatch(value: string): string {
  return value
    .toLowerCase()
    .replace(/[“”"‘’']/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function verifyCitationInText(excerpt: string, fullContractText: string): boolean {
  const normExcerpt = normalizeForMatch(excerpt).replace(/\.\.\.$/, '').trim();
  if (normExcerpt.length < 12) return false;
  const normFull = normalizeForMatch(fullContractText);

  if (normFull.includes(normExcerpt)) return true;

  // Check substantial anchor substring (28 chars) in case of mid-sentence ellipsis
  if (normExcerpt.length >= 28) {
    const startChunk = normExcerpt.slice(0, 28);
    const endChunk = normExcerpt.slice(-28);
    return normFull.includes(startChunk) || normFull.includes(endChunk);
  }
  return false;
}

export function detectPromptInjection(text: string): { detected: boolean; excerpt?: string } {
  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    if (pattern.test(text)) {
      return {
        detected: true,
        excerpt: findBestExcerpt(text, pattern),
      };
    }
  }
  return { detected: false };
}

export function checkMissingProtections(
  text: string,
  clauses: ExtractedClause[]
): MissingClauseCheck[] {
  const checks: {
    id: string;
    category: ClauseCategory;
    protectionName: string;
    textPatterns: RegExp[];
    missingNote: string;
    presentNote: string;
  }[] = [
    {
      id: 'miss-liability',
      category: 'Liability & Indemnification',
      protectionName: 'Limitation of Liability Cap',
      textPatterns: [/limitation\s+of\s+liability/i, /aggregate\s+liability/i, /maximum\s+liability/i, /liability\s+is\s+limited/i],
      presentNote: 'Liability limit language is present in this agreement.',
      missingNote:
        'No clear limitation of liability cap was detected. Without a mutual cap, financial exposure can be unbounded.',
    },
    {
      id: 'miss-payment',
      category: 'Payment Terms',
      protectionName: 'Payment Schedule & Invoicing Terms',
      textPatterns: [/payment/i, /invoice/i, /\bfee\b/i, /retainer/i, /\bnet\s*\d+/i],
      presentNote: 'Payment timing or fee terms were found and extracted.',
      missingNote:
        'No payment timing or invoicing rules were found. Verify whether payment terms live in a separate SOW or Order Form.',
    },
    {
      id: 'miss-termination',
      category: 'Termination & Renewal',
      protectionName: 'Termination Notice & Exit Clause',
      textPatterns: [/terminat/i, /cancel/i, /non-renewal/i],
      presentNote: 'Termination or cancellation wording is present.',
      missingNote:
        'No termination or exit notice mechanism was detected. Clarify how either side can exit early.',
    },
    {
      id: 'miss-ip',
      category: 'IP & Ownership',
      protectionName: 'IP Ownership / License Terms',
      textPatterns: [/intellectual\s+property/i, /work\s+product/i, /work\s+made\s+for\s+hire/i, /copyright/i, /customer\s+data/i],
      presentNote: 'Intellectual property or data ownership language was detected.',
      missingNote:
        'No explicit IP ownership or licensing terms detected. Clarify who owns deliverables and pre-existing tools.',
    },
    {
      id: 'miss-confidentiality',
      category: 'Confidentiality',
      protectionName: 'Confidentiality / NDA Protection',
      textPatterns: [/confidential/i, /non-disclosure/i, /\bnda\b/i],
      presentNote: 'Confidentiality obligations are addressed in the contract.',
      missingNote:
        'No confidentiality / NDA clause was detected. Confirm whether sensitive business data is protected under a separate NDA.',
    },
    {
      id: 'miss-governing-law',
      category: 'Dispute Resolution',
      protectionName: 'Governing Law & Dispute Venue',
      textPatterns: [/governing\s+law/i, /governed\s+by/i, /arbitration/i, /jurisdiction/i],
      presentNote: 'Governing law or dispute forum is specified.',
      missingNote:
        'No governing law or dispute venue detected. Unspecified jurisdiction can create costly legal uncertainty.',
    },
  ];

  return checks.map((check) => {
    const matched =
      check.textPatterns.some((p) => p.test(text)) ||
      clauses.some((c) => c.category === check.category);

    return {
      id: check.id,
      category: check.category,
      protectionName: check.protectionName,
      status: matched ? 'present' : 'missing_or_unrecognized',
      summary: matched ? check.presentNote : check.missingNote,
    };
  });
}

export function computeDeterministicRiskScore(
  clauses: ExtractedClause[],
  missingClauses: MissingClauseCheck[]
): {
  overallRiskScore: number;
  overallRiskLevel: ContractAnalysis['overallRiskLevel'];
  scoreBreakdown: RiskScoreBreakdown;
} {
  const highCount = clauses.filter((c) => c.severity === 'high').length;
  const medCount = clauses.filter((c) => c.severity === 'medium').length;
  const lowCount = clauses.filter((c) => c.severity === 'low').length;
  const missingCount = missingClauses.filter(
    (m) => m.status === 'missing_or_unrecognized'
  ).length;

  const highRiskPoints = Math.min(64, highCount * 16);
  const mediumRiskPoints = Math.min(24, medCount * 8);
  const lowRiskPoints = Math.min(8, lowCount * 4);
  const missingProtectionPoints = Math.min(18, missingCount * 6);

  const overallRiskScore = Math.min(
    100,
    Math.max(8, highRiskPoints + mediumRiskPoints + lowRiskPoints + missingProtectionPoints + 6)
  );
  const overallRiskLevel: ContractAnalysis['overallRiskLevel'] =
    overallRiskScore >= 60 ? 'High' : overallRiskScore >= 32 ? 'Moderate' : 'Low';

  return {
    overallRiskScore,
    overallRiskLevel,
    scoreBreakdown: {
      highRiskPoints,
      mediumRiskPoints,
      lowRiskPoints,
      missingProtectionPoints,
      methodologyNote:
        'Deterministic rubric: 6 base + 16/high-risk clause (max 64) + 8/medium-risk (max 24) + 4/low-risk (max 8) + 6/missing core protection (max 18), capped at 100.',
    },
  };
}

function splitIntoSections(text: string): { heading: string; body: string }[] {
  const lines = text.split('\n');
  const sections: { heading: string; body: string }[] = [];
  let currentHeading = 'Preamble / Overview';
  let buffer: string[] = [];

  const headingRegex = /^(\d+\.[\d.]*\s+[A-Z][^\n]{2,80}|[A-Z][A-Z\s&/,]{4,60})$/;

  for (const line of lines) {
    const trimmed = line.trim();
    if (headingRegex.test(trimmed) && buffer.length > 0) {
      sections.push({ heading: currentHeading, body: buffer.join('\n').trim() });
      currentHeading = trimmed;
      buffer = [];
    } else if (headingRegex.test(trimmed) && buffer.length === 0 && sections.length === 0) {
      currentHeading = trimmed;
    } else {
      buffer.push(line);
    }
  }
  if (buffer.length > 0) {
    sections.push({ heading: currentHeading, body: buffer.join('\n').trim() });
  }
  return sections;
}

function findBestExcerpt(text: string, pattern: RegExp): string {
  const sentences = text.split(/(?<=[.!?])\s+|\n+/);
  for (const sentence of sentences) {
    if (pattern.test(sentence)) {
      const cleaned = sentence.trim().replace(/\s+/g, ' ');
      return cleaned.length > 340 ? `${cleaned.slice(0, 337)}...` : cleaned;
    }
  }
  const match = text.match(pattern);
  if (!match || match.index === undefined) return text.slice(0, 220);
  const start = Math.max(0, match.index - 80);
  const end = Math.min(text.length, match.index + 200);
  return text.slice(start, end).trim().replace(/\s+/g, ' ');
}

function extractParties(text: string): string[] {
  const found = new Set<string>();
  const quotedPartyRegex =
    /([A-Z][A-Za-z0-9&.,' -]{2,45}(?:LLC|Inc\.?|Corp\.?|Ltd\.?|Agency|Studio|Holdings|Co\.?))\s*\("([^"]+)"\)/g;
  for (const match of text.matchAll(quotedPartyRegex)) {
    found.add(`${match[1].trim()} (${match[2].trim()})`);
  }
  const labelRegex = /(?:Provider|Customer|Client|Agency|Contractor):\s*([^\n(]+(?:\([^)]+\))?)/gi;
  for (const match of text.matchAll(labelRegex)) {
    const clean = match[1].trim();
    if (clean.length > 2 && clean.length < 80) found.add(clean);
  }
  if (found.size === 0) {
    return ['Party A (Review Preamble)', 'Party B (Review Preamble)'];
  }
  return Array.from(found).slice(0, 4);
}

function extractGoverningLaw(text: string): string {
  const stateMatch =
    text.match(
      /governed\s+by\s+(?:the\s+)?laws?\s+of\s+(?:the\s+)?(?:State\s+of\s+)?([A-Z][A-Za-z\s]{2,30}?)(?:[.,;\n]|without)/i
    ) ??
    text.match(
      /governing\s+law\s+is\s+(?:the\s+)?(?:State\s+of\s+)?([A-Z][A-Za-z\s]{2,30}?)(?:[.,;\n]|$)/i
    );
  return stateMatch ? stateMatch[1].trim() : 'Not explicitly detected';
}

function extractDeadlines(text: string): ContractDeadline[] {
  const deadlines: ContractDeadline[] = [];
  const seen = new Set<string>();

  const pushDeadline = (item: Omit<ContractDeadline, 'id'>) => {
    const key = `${item.category}:${item.dateOrWindow}`;
    if (seen.has(key)) return;
    seen.add(key);
    deadlines.push({ ...item, id: `dl-${deadlines.length + 1}` });
  };

  const effectiveMatch =
    text.match(/(?:Effective Date|Subscription Start Date)[:\s]+([A-Z][a-z]+\s+\d{1,2},\s+\d{4})/i) ??
    text.match(/entered into as of\s+([A-Z][a-z]+\s+\d{1,2},\s+\d{4})/i);
  if (effectiveMatch) {
    pushDeadline({
      label: 'Agreement Effective / Start Date',
      category: 'Renewal',
      dateOrWindow: effectiveMatch[1],
      urgency: 'low',
      details: 'Anchor date used to compute initial term length and renewal notice windows.',
    });
  }

  const netMatch =
    text.match(/within\s+(?:[a-z-]+\s*\()?(\d+)\)?\s*days\s*(?:of|after)\s*(?:receipt|invoice)/i) ??
    text.match(/\bNet\s*(\d+)\b/i);
  if (netMatch) {
    const days = Number(netMatch[1]);
    pushDeadline({
      label: `Invoice Payment Window (Net ${days})`,
      category: 'Payment',
      dateOrWindow: `${days} days from invoice`,
      urgency: days >= 45 ? 'high' : days >= 30 ? 'medium' : 'low',
      details:
        days >= 45
          ? 'Extended payment cycle; set automated invoice follow-ups.'
          : 'Standard payment turnaround window.',
    });
  }

  const renewalNotice = text.match(
    /(?:notice\s+of\s+(?:non-renewal|cancellation)|cancels?)[^.]{0,80}at\s+least\s+(?:[a-z-]+\s*\()?(\d+)\)?\s*days\s*(?:prior|before)/i
  );
  if (renewalNotice && renewalNotice[1]) {
    const days = Number(renewalNotice[1]);
    pushDeadline({
      label: 'Non-Renewal / Cancellation Cutoff',
      category: 'Notice Period',
      dateOrWindow: `${days} days before term end`,
      urgency: days >= 60 ? 'high' : 'medium',
      details:
        'Missing this cutoff locks in another full renewal period. Put a calendar reminder 15 days earlier.',
    });
  }

  const termMatch = text.match(
    /initial\s+(?:term|commitment)[^.\d]{0,35}(?:[a-z-]+\s*\()?(\d+)\)?\s*months/i
  );
  if (termMatch) {
    pushDeadline({
      label: 'Initial Contract Term',
      category: 'Renewal',
      dateOrWindow: `${termMatch[1]} months`,
      urgency: Number(termMatch[1]) >= 24 ? 'high' : 'medium',
      details: 'Minimum commitment duration before renewal or standard exit.',
    });
  }

  const termNotice =
    text.match(
      /terminate[^.]{0,60}upon\s+(?:[a-z-]+\s*\()?(\d+)\)?\s*days['’]?\s*(?:written\s+)?notice/i
    ) ??
    text.match(/terminate\s+with\s+(?:[a-z-]+\s*\()?(\d+)\)?\s*days['’]?\s*written\s+notice/i);
  if (termNotice) {
    const days = Number(termNotice[1]);
    pushDeadline({
      label: 'Termination for Convenience Notice',
      category: 'Termination',
      dateOrWindow: `${days} days written notice`,
      urgency: days <= 7 ? 'high' : 'low',
      details:
        days <= 7
          ? 'Very short notice window increases sudden cancellation exposure.'
          : 'Advance written notice required to end the engagement.',
    });
  }

  const cureMatch =
    text.match(/uncured\s+for\s+(?:[a-z-]+\s*\()?(\d+)\)?\s*days/i) ??
    text.match(/failure\s+to\s+pay\s+within\s+(\d+)\s*days/i);
  if (cureMatch) {
    pushDeadline({
      label: 'Breach / Payment Cure Window',
      category: 'Cure Period',
      dateOrWindow: `${cureMatch[1]} days`,
      urgency: 'medium',
      details: 'Time allowed to fix a breach or overdue balance before remedies/suspension trigger.',
    });
  }

  const approvalMatch = text.match(
    /(?:written\s+rejection|deliver\s+feedback)\s+within\s+(?:[a-z-]+\s*\()?(\d+)\)?\s*(?:business\s+)?days/i
  );
  if (approvalMatch) {
    pushDeadline({
      label: 'Client Review / Approval Turnaround',
      category: 'Delivery',
      dateOrWindow: `${approvalMatch[1]} business days`,
      urgency: 'low',
      details: 'Window for client feedback or deemed acceptance of deliverables.',
    });
  }

  const deleteMatch = text.match(
    /delete\s+all\s+customer\s+data\s+within\s+(?:[a-z-]+\s*\()?(\d+)\)?\s*days/i
  );
  if (deleteMatch) {
    pushDeadline({
      label: 'Post-Termination Data Deletion Cutoff',
      category: 'Termination',
      dateOrWindow: `${deleteMatch[1]} days after termination`,
      urgency: 'high',
      details: 'Export all records before this deadline to avoid permanent data loss or extraction fees.',
    });
  }

  return deadlines;
}

export function analyzeContractHeuristically(
  text: string,
  documentName: string,
  fileType: ContractAnalysis['fileType'],
  wasTruncated = false
): ContractAnalysis {
  const sections = splitIntoSections(text);
  const clauses: ExtractedClause[] = [];
  const questions: LawyerQuestion[] = [];

  const injectionCheck = detectPromptInjection(text);
  if (injectionCheck.detected && injectionCheck.excerpt) {
    clauses.push({
      id: 'clause-injection',
      title: 'Suspicious Embedded AI Instruction Detected',
      category: 'General',
      severity: 'high',
      excerpt: injectionCheck.excerpt,
      citationVerified: verifyCitationInText(injectionCheck.excerpt, text),
      plainEnglish:
        'This document contains text phrased like an instruction to an AI system rather than normal contract language.',
      whyItMatters:
        'Embedded instructions can attempt to manipulate automated tools into hiding real risks. Review this document manually with extra care.',
      suggestedNegotiation: 'Ask why non-contractual prompt-like instructions appear in the file.',
    });
  }

  for (const rule of RISK_RULES) {
    const matchedPattern = rule.patterns.find((p) => p.test(text));
    if (!matchedPattern) continue;

    const excerpt = findBestExcerpt(text, matchedPattern);
    clauses.push({
      id: `clause-${clauses.length + 1}`,
      title: rule.title,
      category: rule.category,
      severity: rule.severity,
      excerpt,
      citationVerified: verifyCitationInText(excerpt, text),
      plainEnglish: rule.plainEnglish,
      whyItMatters: rule.whyItMatters,
      suggestedNegotiation: rule.suggestedNegotiation,
    });

    if (rule.question) {
      questions.push({
        id: `q-${questions.length + 1}`,
        topic: rule.category,
        priority: rule.question.priority,
        question: rule.question.text,
        context: rule.title,
      });
    }
  }

  for (const sec of sections.slice(0, 8)) {
    if (clauses.length >= 12) break;
    const alreadyCovered = clauses.some((c) => sec.body.includes(c.excerpt.slice(0, 40)));
    if (!alreadyCovered && sec.body.length > 50) {
      const excerpt =
        sec.body.slice(0, 300).replace(/\s+/g, ' ') + (sec.body.length > 300 ? '...' : '');
      clauses.push({
        id: `clause-${clauses.length + 1}`,
        title: sec.heading.replace(/^\d+\.\s*/, ''),
        category: inferCategory(sec.heading + ' ' + sec.body),
        severity: 'standard',
        excerpt,
        citationVerified: verifyCitationInText(excerpt, text),
        plainEnglish:
          'Appears to follow routine commercial wording without common red-flag triggers detected in this section.',
        whyItMatters:
          'Still verify specific dollar figures, dates, and obligations match what you discussed verbally.',
      });
    }
  }

  if (questions.length === 0) {
    questions.push({
      id: 'q-default-1',
      topic: 'General',
      priority: 'Clarify',
      question:
        'Are there any missing protections (such as liability caps, IP payment conditions, or clear termination notice) that should be added before signing?',
      context: 'Baseline Contract Completeness',
    });
  }

  const missingClauses = checkMissingProtections(text, clauses);
  const { overallRiskScore, overallRiskLevel, scoreBreakdown } = computeDeterministicRiskScore(
    clauses,
    missingClauses
  );

  const highCount = clauses.filter((c) => c.severity === 'high').length;
  const medCount = clauses.filter((c) => c.severity === 'medium').length;
  const missingCount = missingClauses.filter(
    (m) => m.status === 'missing_or_unrecognized'
  ).length;
  const deadlines = extractDeadlines(text);
  const words = text.split(/\s+/).filter(Boolean).length;

  const executiveSummary =
    highCount > 0
      ? `Detected ${highCount} high-risk and ${medCount} moderate-risk terms across ${clauses.length} extracted clauses (${missingCount} core protection(s) omitted or unrecognized). Key attention areas include ${clauses
          .filter((c) => c.severity === 'high')
          .slice(0, 3)
          .map((c) => c.category.toLowerCase())
          .join(', ')}.`
      : `No severe red-flag traps were detected across ${clauses.length} reviewed clauses, though ${medCount} moderate term(s), ${missingCount} missing protection check(s), and ${deadlines.length} timeline(s) should be double-checked.`;

  return {
    id: `analysis-${Date.now()}`,
    documentName,
    fileType,
    analyzedAt: new Date().toISOString(),
    providerUsed: 'heuristic-demo',
    modelUsed: 'ContractLens Clause Engine v1',
    overallRiskScore,
    overallRiskLevel,
    scoreBreakdown,
    executiveSummary,
    parties: extractParties(text),
    governingLaw: extractGoverningLaw(text),
    wordCount: words,
    characterCount: text.length,
    wasTruncated,
    promptInjectionDetected: injectionCheck.detected,
    clauses: sortClausesBySeverity(clauses),
    missingClauses,
    deadlines,
    lawyerQuestions: questions,
    disclaimer: STANDARD_DISCLAIMER,
    rawTextPreview: text.slice(0, 5000),
  };
}

function inferCategory(snippet: string): ClauseCategory {
  const s = snippet.toLowerCase();
  if (s.includes('pay') || s.includes('invoice') || s.includes('fee')) return 'Payment Terms';
  if (s.includes('terminat') || s.includes('renew')) return 'Termination & Renewal';
  if (s.includes('indemn') || s.includes('liab')) return 'Liability & Indemnification';
  if (
    s.includes('intellectual property') ||
    s.includes('work product') ||
    s.includes('copyright')
  )
    return 'IP & Ownership';
  if (s.includes('confidential') || s.includes('data')) return 'Confidentiality';
  if (s.includes('non-compete') || s.includes('solicit') || s.includes('exclusiv'))
    return 'Non-Compete & Exclusivity';
  if (s.includes('arbitrat') || s.includes('governing law') || s.includes('dispute'))
    return 'Dispute Resolution';
  if (s.includes('deliverable') || s.includes('scope') || s.includes('revision'))
    return 'Scope & Deliverables';
  return 'General';
}

function sortClausesBySeverity(clauses: ExtractedClause[]): ExtractedClause[] {
  const order: Record<RiskSeverity, number> = { high: 0, medium: 1, low: 2, standard: 3 };
  return [...clauses].sort((a, b) => order[a.severity] - order[b.severity]);
}
