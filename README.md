# ContractLens AI — Contract Risk Analyzer

> **Document-Assistance Notice:** ContractLens AI is a document-assistance tool for informational review and lawyer preparation — not a law firm and not a substitute for qualified legal advice.

## Features

- **PDF, DOCX & Text Upload**: Drag-and-drop or browse `.pdf` (via `unpdf`), `.docx` (via `mammoth`), `.txt`, or paste contract text directly. Also includes 3 realistic sample contracts.
- **Plain-English Clause & Risk Breakdown**: Extracts clauses across Payment Terms, Termination & Renewal, Liability & Indemnification, IP & Ownership, Confidentiality, Non-Compete, Dispute Resolution, and Scope, pairing verbatim quotes with plain-English meanings and suggested negotiation points.
- **Deadlines & Renewal Tracker**: Detects payment windows, notice cutoffs, term lengths, cure periods, and data-deletion deadlines with `.ics` calendar reminder export.
- **Contract Version Comparison**: Upload two PDF/DOCX files or paste v1/v2 drafts to inspect line-by-line diffs, clause impact highlights, and risk score delta.
- **Lawyer Question Generator**: Generates prioritized (`Must Ask`, `Recommended`, `Clarify`) checklists ready to copy or export as Markdown.
- **Pluggable AI Engine**: Works immediately out of the box using the built-in Clause Risk Engine, with optional **Google Gemini**, **OpenAI**, or **Anthropic** integration via `.env` or the in-app **Engine** settings dialog.
- **SaaS Plan & Credit Demo**: Interactive Pay-Per-Document vs. Monthly Pro / Agency credit flow.

## Getting Started

```bash
npm install
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:3001`

### Optional Live LLM Keys

Copy `.env.example` to `.env` and set any of `GEMINI_API_KEY`, `OPENAI_API_KEY`, or `ANTHROPIC_API_KEY` (or supply a session key in the **Engine** modal).

## Scripts

- `npm run dev` — Run Express API + Vite dev server concurrently
- `npm run typecheck` — Type-check frontend and backend
- `npm test` — Run backend unit and API tests
- `npm run build` — Compile backend (`dist-server/`) and frontend (`dist/`)
- `npm start` — Run production server
