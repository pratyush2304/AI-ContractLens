# ContractLens AI — Contract Risk Analyzer

> **Document-Assistance Notice:** ContractLens AI is a document-assistance tool for informational review and lawyer preparation — not a law firm and not a substitute for qualified legal advice.

## Features

- **Hardened User & Admin Authentication**: Sign Up / Sign In restricted to verified `@gmail.com` and `@outlook.com` accounts with `scrypt` (`N=16384, r=8, p=1`), timing-safe HMAC-SHA256 `HttpOnly` cookie sessions (`cl_session`), double-submit CSRF protection (`cl_csrf` / `X-CSRF-Token`), login/signup rate limiting & lockout, and token revocation on logout or password change.
- **Text PDF, Scanned PDF (OCR), DOCX & Text Upload**: Drag-and-drop or browse `.pdf` (embedded text via `unpdf` + automatic local `tesseract.js` OCR fallback for scanned PDFs), `.docx` (via `mammoth` with ZIP-bomb header checks), `.txt`, or paste contract text directly.
- **Instant Clause Screener & Review Playbook**: Tailor full reviews by perspective (`Balanced Commercial`, `Freelancer / Consultant`, `Startup / Buyer`, `Agency / Retainer`) or screen single paragraphs at zero credit cost.
- **Analyze File History & Version Comparison**: Revisit saved past analyses from your account history or compare v1 vs. v2 revisions line-by-line.
- **Tiered AI Engine Access**:
  - **Starter Free (`₹0`)**: `Auto (Server default)` open; all other engines visible and locked.
  - **Pro Credit Pack (`₹2000`, +30 credits)**: Unlocks `Auto`, `Built-in Clause Risk Engine (Local AI)`, and `Google Gemini`.
  - **Agency Unlimited (`₹5000`, unlimited)**: Unlocks all local and external LLM providers (`OpenAI`, `Anthropic Claude`, `Google Gemini`, `Local AI`).
- **Vercel Ready**: Includes `vercel.json` (with strict CSP, HSTS, X-Frame-Options, and nosniff security headers) and `api/index.ts`.

## Production Security Configuration

Never ship default passwords or fallback signing keys. Set the required environment variables before deploying:

1. **Supabase Auth & Postgres Persistence *(Recommended for Vercel)***: Set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (or `SUPABASE_ANON_KEY`), and `SUPABASE_SECRET_KEY` (or `SUPABASE_SERVICE_ROLE_KEY`, strictly server-side). Schema lives in [`supabase/migrations/0001_contractlens_schema.sql`](supabase/migrations/0001_contractlens_schema.sql) with Row-Level Security enabled on all tables.
2. **`AUTH_SECRET`** *(Required in production if Supabase is not configured)*: At least 32 random bytes (e.g. `openssl rand -hex 32`). If neither Supabase nor `AUTH_SECRET` is configured in production, `api/index.ts` returns HTTP `503` cleanly and standalone `npm start` fails closed at startup.
3. **Admin Account Bootstrapping**: No fixed admin password is ever seeded in production. Set `ADMIN_EMAIL` (and `ADMIN_PASSWORD` 10+ characters for standalone local mode) via environment variables when initializing an admin user.
4. **`ALLOWED_ORIGINS`**: Comma-separated list of trusted frontend origins for CORS (e.g. `https://your-app.vercel.app`). Vercel preview/production hostnames (`VERCEL_URL`, `VERCEL_PROJECT_PRODUCTION_URL`, `VERCEL_BRANCH_URL`) are automatically allowed.
5. **Stripe Billing**: Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` (verified on `POST /api/billing/webhook`).
6. **Fallback Serverless KV**: When Supabase is not configured, you can optionally set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL` and `KV_REST_API_TOKEN`) for durable persistence across serverless cold starts.

## Privacy & Contract Data Handling

- Uploaded PDF/DOCX binaries are parsed strictly in memory and never written to disk as raw files; contract contents are never written to audit logs.
- When **Local AI / Auto (without external API keys)** runs, zero contract text leaves your server.
- When an external AI provider (`Google Gemini`, `OpenAI`, `Anthropic Claude`) is active on upgraded plans, up to `40,000` characters of extracted document text are transmitted over TLS using **server-side API keys only** (user API keys are never collected or stored). Retention is governed by your configured AI provider's API data policy; derived review summaries remain in your account history until you delete or clear them.

## Getting Started

```bash
cp .env.example .env
# Generate a strong AUTH_SECRET (e.g. openssl rand -hex 32) and set ADMIN_EMAIL / ADMIN_PASSWORD in .env
npm install
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:3001`

## Scripts

- `npm run dev` — Run Express API + Vite dev server concurrently
- `npm run typecheck` — Type-check frontend and backend
- `npm test` — Run backend unit, security, and API tests
- `npm run build` — Compile backend (`dist-server/`) and frontend (`dist/`)
- `npm start` — Run production server (requires `AUTH_SECRET` >= 32 chars)
