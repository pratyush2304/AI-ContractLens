import type {
  AnalysisHistoryRecord,
  AnalysisHistorySummary,
  ContractAnalysis,
} from '../../../shared/types.js';
import { loadStoreSnapshot, saveStoreSnapshot } from './persistence.js';

const HISTORY_FILE = 'contractlens-history.json';
const MAX_HISTORY_PER_USER = 25;

interface PersistedHistoryData {
  recordsByUser: Record<string, AnalysisHistoryRecord[]>;
}

const historyByEmail = new Map<string, AnalysisHistoryRecord[]>();
let initialized = false;
let disablePersistence = false;

function ensureInitialized(): void {
  if (initialized) return;
  initialized = true;
  if (disablePersistence) return;

  const snapshot = loadStoreSnapshot<PersistedHistoryData>(HISTORY_FILE);
  if (snapshot && snapshot.recordsByUser && typeof snapshot.recordsByUser === 'object') {
    for (const [email, items] of Object.entries(snapshot.recordsByUser)) {
      if (Array.isArray(items)) {
        historyByEmail.set(email.toLowerCase().trim(), items.slice(0, MAX_HISTORY_PER_USER));
      }
    }
  }
}

function persistHistory(): void {
  if (disablePersistence) return;
  const recordsByUser: Record<string, AnalysisHistoryRecord[]> = {};
  for (const [email, items] of historyByEmail.entries()) {
    recordsByUser[email] = items;
  }
  saveStoreSnapshot({ recordsByUser } satisfies PersistedHistoryData, HISTORY_FILE);
}

function toSummary(record: AnalysisHistoryRecord): AnalysisHistorySummary {
  return {
    id: record.id,
    documentName: record.documentName,
    fileType: record.fileType,
    extractionMethod: record.extractionMethod,
    perspective: record.perspective,
    analyzedAt: record.analyzedAt,
    overallRiskScore: record.overallRiskScore,
    overallRiskLevel: record.overallRiskLevel,
    wordCount: record.wordCount,
    providerUsed: record.providerUsed,
    clauseCount: record.clauseCount,
  };
}

export function saveAnalysisToHistory(
  userEmail: string,
  analysis: ContractAnalysis
): AnalysisHistorySummary {
  ensureInitialized();
  const cleanEmail = userEmail.toLowerCase().trim();
  const existing = historyByEmail.get(cleanEmail) ?? [];

  const record: AnalysisHistoryRecord = {
    id: analysis.id,
    userEmail: cleanEmail,
    documentName: analysis.documentName,
    fileType: analysis.fileType,
    extractionMethod: analysis.extractionMethod,
    perspective: analysis.perspective,
    analyzedAt: analysis.analyzedAt,
    overallRiskScore: analysis.overallRiskScore,
    overallRiskLevel: analysis.overallRiskLevel,
    wordCount: analysis.wordCount,
    providerUsed: analysis.providerUsed,
    clauseCount: analysis.clauses.length,
    analysis,
  };

  const next = [record, ...existing.filter((item) => item.id !== analysis.id)].slice(
    0,
    MAX_HISTORY_PER_USER
  );
  historyByEmail.set(cleanEmail, next);
  persistHistory();
  return toSummary(record);
}

export function listUserHistory(userEmail: string): AnalysisHistorySummary[] {
  ensureInitialized();
  const cleanEmail = userEmail.toLowerCase().trim();
  return (historyByEmail.get(cleanEmail) ?? []).map(toSummary);
}

export function getUserHistoryItem(
  userEmail: string,
  analysisId: string
): AnalysisHistoryRecord | null {
  ensureInitialized();
  const cleanEmail = userEmail.toLowerCase().trim();
  const items = historyByEmail.get(cleanEmail) ?? [];
  return items.find((item) => item.id === analysisId) ?? null;
}

export function deleteUserHistoryItem(userEmail: string, analysisId: string): boolean {
  ensureInitialized();
  const cleanEmail = userEmail.toLowerCase().trim();
  const items = historyByEmail.get(cleanEmail) ?? [];
  const filtered = items.filter((item) => item.id !== analysisId);
  if (filtered.length === items.length) {
    return false;
  }
  historyByEmail.set(cleanEmail, filtered);
  persistHistory();
  return true;
}

export function clearUserHistory(userEmail: string): void {
  ensureInitialized();
  const cleanEmail = userEmail.toLowerCase().trim();
  historyByEmail.delete(cleanEmail);
  persistHistory();
}

export function resetHistoryForTests(): void {
  disablePersistence = true;
  initialized = false;
  historyByEmail.clear();
}
