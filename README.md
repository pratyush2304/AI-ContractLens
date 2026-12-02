# ContractLens AI — Contract Risk Analyzer

> **Document-Assistance Notice:** ContractLens AI is a document-assistance tool for informational review and lawyer preparation — not a law firm and not a substitute for qualified legal advice.

## Features

- **User & Admin Authentication**: Sign Up / Sign In with `scrypt` password hashing and HMAC-SHA256 signed sessions (`cl_session` cookie + Bearer token). Includes an **Admin Control Center** for managing user credits/plans and inspecting audit activity.
- **PDF, DOCX & Text Upload**: Drag-and-drop or browse `.pdf` (via `unpdf`), `.docx` (via `mammoth`), `.txt`, or paste contract text directly. Also includes 3 realistic sample contracts.
- **Plain-English Clause & Risk Breakdown**: Extracts clauses across Payment Terms, Termination & Renewal, Liability & Indemnification, IP & Ownership, Confidentiality, Non-Compete, Dispute Resolution, and Scope, pairing verbatim quotes with plain-English meanings and suggested negotiation points.
- **Deadlines & Renewal Tracker**: Detects payment windows, notice cutoffs, term lengths, cure periods, and data-deletion deadlines with `.ics` calendar reminder export.
- **Contract Version Comparison**: Upload two PDF/DOCX files or paste v1/v2 drafts to inspect line-by-line diffs, clause impact highlights, and risk score delta.
- **Lawyer Question Generator**: Generates prioritized (`Must Ask`, `Recommended`, `Clarify`) checklists ready to copy or export as Markdown.
- **Pluggable AI Engine**: Works immediately out of the box using the built-in Clause Risk Engine, with optional **Google Gemini**, **OpenAI**, or **Anthropic** integration via `.env` or the in-app **Engine** settings dialog.
- **Vercel Ready**: Includes `vercel.json` and `api/index.ts` serverless entrypoint so `/api/*` routes (including PDF & DOCX uploads) deploy cleanly on Vercel.

## Default Demo & Admin Credentials

Configured via `.env` (defaults shown for local/demo use; override `AUTH_SECRET`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` in Vercel / production):

- **Admin Login**: `admin@contractlens.ai` / `Admin@2026`
- **Demo User Login**: `demo@contractlens.ai` / `Demo@2026`

## Getting Started

```bash
npm install
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:3001`

### Deploying to Vercel

1. Push the project (including `vercel.json` and `api/index.ts`) to Vercel.
2. Set `AUTH_SECRET`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` in **Project Settings → Environment Variables** (plus optional `GEMINI_API_KEY` / `OPENAI_API_KEY` / `ANTHROPIC_API_KEY`).
3. To enable **Continue with Google**, create an **OAuth 2.0 Client ID** (Web application) in Google Cloud Console, add `https://<your-vercel-domain>/api/auth/google/callback` (and `http://localhost:3001/api/auth/google/callback` for local use) under **Authorized redirect URIs**, and set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in Vercel Environment Variables.
4. Note: Vercel serverless functions enforce a ~4.5 MB request body limit; larger contracts can be compressed or pasted via **Paste contract text instead**.

## Scripts

- `npm run dev` — Run Express API + Vite dev server concurrently
- `npm run typecheck` — Type-check frontend and backend
- `npm test` — Run backend unit and API tests
- `npm run build` — Compile backend (`dist-server/`) and frontend (`dist/`)
- `npm start` — Run production server
