import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { SAMPLE_CONTRACTS } from '../src/data/sampleContracts.js';
import { createApp } from '../src/index.js';
import { resetBillingForTests } from '../src/services/billingStore.js';
import { analyzeContractHeuristically } from '../src/services/heuristicAnalyzer.js';
import { compareContractVersions } from '../src/services/versionComparer.js';

async function withServer<T>(fn: (baseUrl: string) => Promise<T>): Promise<T> {
  resetBillingForTests();
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected TCP address');
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    return await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

test('analyzeContractHeuristically extracts risky clauses, deadlines, and lawyer questions', () => {
  const msa = SAMPLE_CONTRACTS.find((s) => s.id === 'freelance-msa');
  assert.ok(msa);
  const result = analyzeContractHeuristically(msa.text, msa.fileName, 'sample');

  assert.equal(result.overallRiskLevel, 'High');
  assert.ok(result.overallRiskScore >= 65);
  assert.ok(result.clauses.some((c) => c.severity === 'high'));
  assert.ok(result.deadlines.some((d) => d.category === 'Payment'));
  assert.ok(result.deadlines.some((d) => d.category === 'Notice Period'));
  assert.ok(result.deadlines.some((d) => d.dateOrWindow === '12 months'));
  assert.ok(result.lawyerQuestions.length >= 4);
  assert.match(result.disclaimer, /not provide legal advice/i);
});

test('compareContractVersions detects risk reduction from Freelance MSA v1 to v2', () => {
  const msa = SAMPLE_CONTRACTS.find((s) => s.id === 'freelance-msa');
  assert.ok(msa && msa.v2Text);

  const comparison = compareContractVersions(msa.text, msa.v2Text, 'MSA v1', 'MSA v2');
  assert.ok(comparison.riskDelta < 0, `Expected negative riskDelta, got ${comparison.riskDelta}`);
  assert.ok(comparison.stats.addedLines > 0);
  assert.ok(comparison.stats.removedLines > 0);
  assert.ok(comparison.highlights.some((h) => h.impact === 'Reduces Risk'));
});

test('API endpoints analyze sample contracts, uploaded files, compare versions, and manage billing', async () => {
  await withServer(async (baseUrl) => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);

    const sampleRes = await fetch(`${baseUrl}/api/analyze/text`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sampleId: 'saas-vendor', provider: 'heuristic-demo' }),
    });
    assert.equal(sampleRes.status, 200);
    const sampleData = (await sampleRes.json()) as {
      analysis: { overallRiskLevel: string; clauses: unknown[] };
      billing: { creditsRemaining: number; documentsAnalyzedThisMonth: number };
    };
    assert.equal(sampleData.analysis.overallRiskLevel, 'High');
    assert.ok(sampleData.analysis.clauses.length > 0);
    assert.equal(sampleData.billing.creditsRemaining, 4);
    assert.equal(sampleData.billing.documentsAnalyzedThisMonth, 1);

    // Test file upload endpoint with a plain text contract
    const form = new FormData();
    const contractText =
      'MASTER AGREEMENT. Client pays within sixty (60) days (Net 60). This agreement shall automatically renew for successive 12 month terms unless notice is given 90 days prior.';
    form.append('file', new Blob([contractText], { type: 'text/plain' }), 'test-contract.txt');
    form.append('provider', 'heuristic-demo');

    const uploadRes = await fetch(`${baseUrl}/api/analyze/upload`, {
      method: 'POST',
      body: form,
    });
    assert.equal(uploadRes.status, 200);
    const uploadData = (await uploadRes.json()) as {
      analysis: { documentName: string; fileType: string; clauses: unknown[] };
    };
    assert.equal(uploadData.analysis.documentName, 'test-contract.txt');
    assert.equal(uploadData.analysis.fileType, 'txt');
    assert.ok(uploadData.analysis.clauses.length >= 2);

    // Test version comparison endpoint
    const compareForm = new FormData();
    compareForm.append('v1Text', 'Payment is due Net 60. Auto-renews annually with 90 days notice.');
    compareForm.append('v2Text', 'Payment is due Net 30. Mutual written renewal required 30 days prior.');

    const compareRes = await fetch(`${baseUrl}/api/compare`, {
      method: 'POST',
      body: compareForm,
    });
    assert.equal(compareRes.status, 200);
    const compareData = (await compareRes.json()) as {
      comparison: { stats: { addedLines: number; removedLines: number } };
    };
    assert.ok(compareData.comparison.stats.addedLines > 0);

    // Test billing plan switch
    const billRes = await fetch(`${baseUrl}/api/billing/select`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ planId: 'agency-monthly' }),
    });
    assert.equal(billRes.status, 200);
    const billData = (await billRes.json()) as { planId: string };
    assert.equal(billData.planId, 'agency-monthly');
  });
});
