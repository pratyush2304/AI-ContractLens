import type { ContractAnalysis, LLMProviderName, ProviderStatus } from '../../../shared/types.js';
import { analyzeContractHeuristically, STANDARD_DISCLAIMER } from './heuristicAnalyzer.js';

export interface AnalyzerOptions {
  preferredProvider?: LLMProviderName;
  overrideApiKey?: string;
  overrideModel?: string;
}

export function getProviderStatus(): ProviderStatus {
  const hasOpenAI = Boolean(process.env.OPENAI_API_KEY);
  const hasGemini = Boolean(process.env.GEMINI_API_KEY);
  const hasAnthropic = Boolean(process.env.ANTHROPIC_API_KEY);

  let activeDefault: LLMProviderName = 'heuristic-demo';
  if (hasGemini) activeDefault = 'gemini';
  else if (hasOpenAI) activeDefault = 'openai';
  else if (hasAnthropic) activeDefault = 'anthropic';

  return {
    activeDefault,
    configuredKeys: {
      openai: hasOpenAI,
      gemini: hasGemini,
      anthropic: hasAnthropic,
    },
  };
}

const SYSTEM_PROMPT = `You are ContractLens AI, a plain-English contract review assistant for freelancers, startups, agencies, and small businesses.
Important: You are a document-assistance tool, NOT a replacement for legal advice. Do not claim to provide legal advice.
Analyze the uploaded contract text and return ONLY valid JSON matching this exact TypeScript shape:
{
  "overallRiskScore": number (0-100),
  "overallRiskLevel": "High" | "Moderate" | "Low",
  "executiveSummary": string (2-3 crisp sentences),
  "parties": string[],
  "governingLaw": string,
  "clauses": [
    {
      "id": string,
      "title": string,
      "category": "Payment Terms" | "Termination & Renewal" | "Liability & Indemnification" | "IP & Ownership" | "Confidentiality" | "Non-Compete & Exclusivity" | "Dispute Resolution" | "Scope & Deliverables" | "General",
      "severity": "high" | "medium" | "low" | "standard",
      "excerpt": string (verbatim quote under 320 chars),
      "plainEnglish": string,
      "whyItMatters": string,
      "suggestedNegotiation": string (optional)
    }
  ],
  "deadlines": [
    {
      "id": string,
      "label": string,
      "category": "Payment" | "Renewal" | "Notice Period" | "Termination" | "Delivery" | "Cure Period",
      "dateOrWindow": string,
      "urgency": "high" | "medium" | "low",
      "details": string
    }
  ],
  "lawyerQuestions": [
    {
      "id": string,
      "topic": "Payment Terms" | "Termination & Renewal" | "Liability & Indemnification" | "IP & Ownership" | "Confidentiality" | "Non-Compete & Exclusivity" | "Dispute Resolution" | "Scope & Deliverables" | "General",
      "priority": "Must Ask" | "Recommended" | "Clarify",
      "question": string,
      "context": string
    }
  ]
}`;

export async function analyzeContract(
  text: string,
  documentName: string,
  fileType: ContractAnalysis['fileType'],
  options: AnalyzerOptions = {}
): Promise<ContractAnalysis> {
  const status = getProviderStatus();
  const chosen: LLMProviderName =
    options.preferredProvider && options.preferredProvider !== 'auto'
      ? options.preferredProvider
      : status.activeDefault;

  if (chosen === 'heuristic-demo') {
    return analyzeContractHeuristically(text, documentName, fileType);
  }

  try {
    const trimmedContract = text.slice(0, 45_000);
    if (chosen === 'openai') {
      const apiKey = options.overrideApiKey || process.env.OPENAI_API_KEY;
      if (!apiKey) return analyzeContractHeuristically(text, documentName, fileType);
      const model = options.overrideModel || process.env.OPENAI_MODEL || 'gpt-4o-mini';
      const parsed = await callOpenAI(apiKey, model, trimmedContract);
      return hydrateAnalysis(parsed, text, documentName, fileType, 'openai', model);
    }

    if (chosen === 'gemini') {
      const apiKey = options.overrideApiKey || process.env.GEMINI_API_KEY;
      if (!apiKey) return analyzeContractHeuristically(text, documentName, fileType);
      const model = options.overrideModel || process.env.GEMINI_MODEL || 'gemini-2.5-flash';
      const parsed = await callGemini(apiKey, model, trimmedContract);
      return hydrateAnalysis(parsed, text, documentName, fileType, 'gemini', model);
    }

    if (chosen === 'anthropic') {
      const apiKey = options.overrideApiKey || process.env.ANTHROPIC_API_KEY;
      if (!apiKey) return analyzeContractHeuristically(text, documentName, fileType);
      const model = options.overrideModel || process.env.ANTHROPIC_MODEL || 'claude-3-5-sonnet-latest';
      const parsed = await callAnthropic(apiKey, model, trimmedContract);
      return hydrateAnalysis(parsed, text, documentName, fileType, 'anthropic', model);
    }
  } catch (error) {
    console.warn(`[ContractLens] LLM provider "${chosen}" failed, falling back to heuristic analyzer:`, error);
  }

  return analyzeContractHeuristically(text, documentName, fileType);
}

async function callOpenAI(apiKey: string, model: string, contractText: string) {
  const baseUrl = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      response_format: { type: 'json_object' },
      temperature: 0.2,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: `Analyze this contract:\n\n${contractText}` },
      ],
    }),
  });
  if (!res.ok) throw new Error(`OpenAI API ${res.status}`);
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const raw = data.choices?.[0]?.message?.content ?? '{}';
  return JSON.parse(raw);
}

async function callGemini(apiKey: string, model: string, contractText: string) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [{ text: `${SYSTEM_PROMPT}\n\nContract text:\n\n${contractText}` }],
        },
      ],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
      },
    }),
  });
  if (!res.ok) throw new Error(`Gemini API ${res.status}`);
  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const raw = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
  return JSON.parse(raw);
}

async function callAnthropic(apiKey: string, model: string, contractText: string) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      temperature: 0.2,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: `Analyze this contract and return JSON only:\n\n${contractText}` }],
    }),
  });
  if (!res.ok) throw new Error(`Anthropic API ${res.status}`);
  const data = (await res.json()) as { content?: { text?: string }[] };
  const raw = data.content?.[0]?.text ?? '{}';
  const jsonStart = raw.indexOf('{');
  const jsonEnd = raw.lastIndexOf('}');
  return JSON.parse(jsonStart >= 0 ? raw.slice(jsonStart, jsonEnd + 1) : raw);
}

function hydrateAnalysis(
  raw: Partial<ContractAnalysis>,
  text: string,
  documentName: string,
  fileType: ContractAnalysis['fileType'],
  providerUsed: ContractAnalysis['providerUsed'],
  modelUsed: string
): ContractAnalysis {
  const fallback = analyzeContractHeuristically(text, documentName, fileType);
  return {
    ...fallback,
    providerUsed,
    modelUsed,
    overallRiskScore: typeof raw.overallRiskScore === 'number' ? raw.overallRiskScore : fallback.overallRiskScore,
    overallRiskLevel: raw.overallRiskLevel ?? fallback.overallRiskLevel,
    executiveSummary: raw.executiveSummary || fallback.executiveSummary,
    parties: Array.isArray(raw.parties) && raw.parties.length > 0 ? raw.parties : fallback.parties,
    governingLaw: raw.governingLaw || fallback.governingLaw,
    clauses: Array.isArray(raw.clauses) && raw.clauses.length > 0 ? raw.clauses : fallback.clauses,
    deadlines: Array.isArray(raw.deadlines) && raw.deadlines.length > 0 ? raw.deadlines : fallback.deadlines,
    lawyerQuestions:
      Array.isArray(raw.lawyerQuestions) && raw.lawyerQuestions.length > 0
        ? raw.lawyerQuestions
        : fallback.lawyerQuestions,
    disclaimer: STANDARD_DISCLAIMER,
  };
}
