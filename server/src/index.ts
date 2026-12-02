import cors from 'cors';
import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import multer from 'multer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BillingPlanId, LLMProviderName } from '../../shared/types.js';
import { SAMPLE_CONTRACTS } from './data/sampleContracts.js';
import {
  addDocumentCredits,
  consumeAnalysisCredit,
  getBillingState,
  selectBillingPlan,
} from './services/billingStore.js';
import { normalizeContractText, parseUploadedContract } from './services/documentParser.js';
import { analyzeContract, getProviderStatus } from './services/llmAnalyzer.js';
import { compareContractVersions } from './services/versionComparer.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

export function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'contractlens-ai', timestamp: new Date().toISOString() });
  });

  app.get('/api/providers', (_req: Request, res: Response) => {
    res.json(getProviderStatus());
  });

  app.get('/api/samples', (_req: Request, res: Response) => {
    res.json({ samples: SAMPLE_CONTRACTS });
  });

  app.get('/api/billing', (_req: Request, res: Response) => {
    res.json(getBillingState());
  });

  app.post('/api/billing/select', (req: Request, res: Response) => {
    const { planId, addCredits } = req.body as { planId?: BillingPlanId; addCredits?: number };
    if (typeof addCredits === 'number' && addCredits > 0) {
      return res.json(addDocumentCredits(addCredits));
    }
    if (planId && ['pay-per-doc', 'pro-monthly', 'agency-monthly'].includes(planId)) {
      return res.json(selectBillingPlan(planId));
    }
    return res.status(400).json({ error: 'Invalid planId or credit amount.' });
  });

  app.post('/api/analyze/upload', upload.single('file'), async (req: Request, res: Response) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: 'No contract file provided. Upload a PDF, DOCX, or TXT file.' });
      }

      const creditCheck = consumeAnalysisCredit();
      if (!creditCheck.allowed) {
        return res.status(402).json({
          error: 'No document credits remaining. Add pay-per-document credits or switch to a monthly plan.',
          billing: creditCheck.billing,
        });
      }

      const parsed = await parseUploadedContract(
        req.file.buffer,
        req.file.originalname,
        req.file.mimetype
      );

      const preferredProvider = req.body?.provider as LLMProviderName | undefined;
      const overrideApiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : undefined;
      const overrideModel = typeof req.body?.model === 'string' ? req.body.model.trim() : undefined;

      const analysis = await analyzeContract(parsed.text, req.file.originalname, parsed.fileType, {
        preferredProvider,
        overrideApiKey,
        overrideModel,
      });

      return res.json({ analysis, billing: creditCheck.billing });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to analyze uploaded contract.';
      return res.status(400).json({ error: message });
    }
  });

  app.post('/api/analyze/text', async (req: Request, res: Response) => {
    try {
      const { text, documentName, sampleId, provider, apiKey, model } = req.body as {
        text?: string;
        documentName?: string;
        sampleId?: string;
        provider?: LLMProviderName;
        apiKey?: string;
        model?: string;
      };

      let targetText = text ?? '';
      let targetName = documentName?.trim() || 'Pasted_Contract.txt';
      let fileType: 'txt' | 'sample' = 'txt';

      if (sampleId) {
        const sample = SAMPLE_CONTRACTS.find((s) => s.id === sampleId);
        if (!sample) {
          return res.status(404).json({ error: 'Sample contract not found.' });
        }
        targetText = sample.text;
        targetName = sample.fileName;
        fileType = 'sample';
      }

      const normalized = normalizeContractText(targetText);
      if (normalized.length < 40) {
        return res.status(400).json({ error: 'Please provide at least 40 characters of contract text.' });
      }

      const creditCheck = consumeAnalysisCredit();
      if (!creditCheck.allowed) {
        return res.status(402).json({
          error: 'No document credits remaining. Add pay-per-document credits or switch to a monthly plan.',
          billing: creditCheck.billing,
        });
      }

      const analysis = await analyzeContract(normalized, targetName, fileType, {
        preferredProvider: provider,
        overrideApiKey: apiKey?.trim(),
        overrideModel: model?.trim(),
      });

      return res.json({ analysis, billing: creditCheck.billing });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to analyze contract text.';
      return res.status(400).json({ error: message });
    }
  });

  app.post(
    '/api/compare',
    upload.fields([
      { name: 'v1File', maxCount: 1 },
      { name: 'v2File', maxCount: 1 },
    ]),
    async (req: Request, res: Response) => {
      try {
        const files = req.files as Record<string, Express.Multer.File[]> | undefined;
        let v1Text = typeof req.body?.v1Text === 'string' ? normalizeContractText(req.body.v1Text) : '';
        let v2Text = typeof req.body?.v2Text === 'string' ? normalizeContractText(req.body.v2Text) : '';
        let v1Name = typeof req.body?.v1Name === 'string' && req.body.v1Name.trim() ? req.body.v1Name.trim() : 'Version 1';
        let v2Name = typeof req.body?.v2Name === 'string' && req.body.v2Name.trim() ? req.body.v2Name.trim() : 'Version 2';

        if (files?.v1File?.[0]) {
          const parsed1 = await parseUploadedContract(
            files.v1File[0].buffer,
            files.v1File[0].originalname,
            files.v1File[0].mimetype
          );
          v1Text = parsed1.text;
          v1Name = files.v1File[0].originalname;
        }
        if (files?.v2File?.[0]) {
          const parsed2 = await parseUploadedContract(
            files.v2File[0].buffer,
            files.v2File[0].originalname,
            files.v2File[0].mimetype
          );
          v2Text = parsed2.text;
          v2Name = files.v2File[0].originalname;
        }

        if (v1Text.length < 20 || v2Text.length < 20) {
          return res.status(400).json({
            error: 'Both Version 1 and Version 2 contract texts (or files) are required for comparison.',
          });
        }

        const comparison = compareContractVersions(v1Text, v2Text, v1Name, v2Name);
        return res.json({ comparison });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to compare contract versions.';
        return res.status(400).json({ error: message });
      }
    }
  );

  // Serve built frontend in production
  if (process.env.NODE_ENV === 'production') {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const distPath = path.resolve(__dirname, '../../../dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  return app;
}

const isMainModule =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  const port = Number(process.env.PORT || 3001);
  const app = createApp();
  app.listen(port, () => {
    console.log(`[ContractLens AI] API server listening on http://localhost:${port}`);
  });
}
