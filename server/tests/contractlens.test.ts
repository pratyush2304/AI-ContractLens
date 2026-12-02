import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { SAMPLE_CONTRACTS } from '../src/data/sampleContracts.js';
import { createApp } from '../src/index.js';
import { resetAuthForTests } from '../src/services/authStore.js';
import { resetBillingForTests } from '../src/services/billingStore.js';
import { analyzeContractHeuristically } from '../src/services/heuristicAnalyzer.js';
import { compareContractVersions } from '../src/services/versionComparer.js';

async function withServer<T>(fn: (baseUrl: string) => Promise<T>): Promise<T> {
  resetBillingForTests();
  resetAuthForTests();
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

test('Auth, Admin dashboard, real PDF upload, comparison, and JSON 404 handling work end-to-end', async () => {
  await withServer(async (baseUrl) => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);

    // Unmatched API routes must always return JSON (preventing Safari parse SyntaxError)
    const missingRes = await fetch(`${baseUrl}/api/nonexistent-route`);
    assert.equal(missingRes.status, 404);
    assert.match(missingRes.headers.get('content-type') || '', /application\/json/);

    // Protected endpoints reject unauthenticated requests
    const unauthRes = await fetch(`${baseUrl}/api/analyze/text`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sampleId: 'saas-vendor' }),
    });
    assert.equal(unauthRes.status, 401);

    // Register a standard user
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Taylor Designer',
        email: 'taylor@studio.dev',
        password: 'Password123',
      }),
    });
    assert.equal(regRes.status, 201);
    const regData = (await regRes.json()) as { user: { id: string; role: string }; token: string };
    assert.equal(regData.user.role, 'user');

    const userHeaders = { Authorization: `Bearer ${regData.token}` };

    // Standard user cannot access admin overview
    const forbiddenAdmin = await fetch(`${baseUrl}/api/admin/overview`, { headers: userHeaders });
    assert.equal(forbiddenAdmin.status, 403);

    // Analyze sample contract as authenticated user
    const sampleRes = await fetch(`${baseUrl}/api/analyze/text`, {
      method: 'POST',
      headers: { ...userHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sampleId: 'saas-vendor', provider: 'heuristic-demo' }),
    });
    assert.equal(sampleRes.status, 200);
    const sampleData = (await sampleRes.json()) as {
      analysis: { overallRiskLevel: string; clauses: unknown[] };
      billing: { creditsRemaining: number; documentsAnalyzedThisMonth: number };
    };
    assert.equal(sampleData.analysis.overallRiskLevel, 'High');
    assert.equal(sampleData.billing.creditsRemaining, 4);

    // Real PDF file upload test
    const minimalPdf = Buffer.from(
      '%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n4 0 obj << /Length 124 >> stream\nBT /F1 12 Tf 72 720 Td (Client shall pay Contractor within sixty 60 days Net 60 and agreement shall automatically renew annually.) Tj ET\nendstream endobj\n5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\nxref\n0 6\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \n0000000241 00000 n \n0000000415 00000 n \ntrailer << /Size 6 /Root 1 0 R >>\nstartxref\n483\n%%EOF'
    );
    const pdfForm = new FormData();
    pdfForm.append('file', new Blob([minimalPdf], { type: 'application/pdf' }), 'client-agreement.pdf');
    pdfForm.append('provider', 'heuristic-demo');

    const pdfUploadRes = await fetch(`${baseUrl}/api/analyze/upload`, {
      method: 'POST',
      headers: userHeaders,
      body: pdfForm,
    });
    assert.equal(pdfUploadRes.status, 200);
    const pdfData = (await pdfUploadRes.json()) as {
      analysis: { documentName: string; fileType: string; clauses: unknown[] };
    };
    assert.equal(pdfData.analysis.documentName, 'client-agreement.pdf');
    assert.equal(pdfData.analysis.fileType, 'pdf');
    assert.ok(pdfData.analysis.clauses.length >= 1);

    // Compare versions endpoint
    const compareForm = new FormData();
    compareForm.append('v1Text', 'Payment is due Net 60. Auto-renews annually with 90 days notice.');
    compareForm.append('v2Text', 'Payment is due Net 30. Mutual written renewal required 30 days prior.');
    const compareRes = await fetch(`${baseUrl}/api/compare`, {
      method: 'POST',
      headers: userHeaders,
      body: compareForm,
    });
    assert.equal(compareRes.status, 200);

    // Admin login & admin dashboard verification
    const adminLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: process.env.ADMIN_EMAIL || 'admin@contractlens.ai',
        password: process.env.ADMIN_PASSWORD || 'Admin@2026',
      }),
    });
    assert.equal(adminLoginRes.status, 200);
    const adminLoginData = (await adminLoginRes.json()) as {
      user: { role: string };
      token: string;
    };
    assert.equal(adminLoginData.user.role, 'admin');

    const adminOverviewRes = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${adminLoginData.token}` },
    });
    assert.equal(adminOverviewRes.status, 200);
    const overview = (await adminOverviewRes.json()) as {
      stats: { totalUsers: number; totalAnalyses: number };
      users: { id: string; email: string }[];
      recentActivity: unknown[];
    };
    assert.ok(overview.stats.totalUsers >= 3);
    assert.ok(overview.stats.totalAnalyses >= 2);
    assert.ok(overview.recentActivity.length >= 3);

    // Admin grants credits to Taylor
    const grantRes = await fetch(`${baseUrl}/api/admin/users/credits`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminLoginData.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ userId: regData.user.id, creditsRemaining: 25, planId: 'pro-monthly' }),
    });
    assert.equal(grantRes.status, 200);
    const grantData = (await grantRes.json()) as {
      user: { creditsRemaining: number; planId: string };
    };
    assert.equal(grantData.user.creditsRemaining, 25);
    assert.equal(grantData.user.planId, 'pro-monthly');
  });
});
