# LoungeCheck

Minimal Indian credit card lounge access, spending condition, and annual fee checker.

**Live app:** [loungecheck.owaisnaim.workers.dev](https://loungecheck.owaisnaim.workers.dev)

## Features

- **145 curated cards across 18 issuers** with domestic airport, international airport, and railway lounge rules, spending conditions, and annual renewal fees.
- **Instant bank icons** (self-hosted and inlined into the bundle at build time — zero extra requests).
- **My Cards (`/`)** — personal wallet saved in `localStorage` with optional cross-device cloud sync via username (+ optional password, backed by Cloudflare D1).
- **Lookup (`/lookup`)** — bank-wise directory with category filters (`Domestic`, `International`, `Railway`, `No spend`), inline fees, and instant search (`/` shortcut).
- **Live re-verification (`POST /api/lookup`)** — searches live Indian sources via **Tavily** and structures rules into JSON via **Gemini** (`gemini-3.8-flash` with `thinkingLevel: "low"`, falling back to `gemini-3.5-flash-lite`).
- **Auto / Light / Dark mode** — follows system preference by default (`prefers-color-scheme`) with manual override.
- **SPA scroll memory** — cards open from the top; returning restores your previous list position.

## Local development

```bash
npm install
npm run dev      # starts Vite dev server on :5174 with /api/lookup middleware
npm run build    # type-check + build to dist/
```

For live web lookup in local dev, copy `.env.example` to `.env` and set `TAVILY_API_KEY` and `GEMINI_API_KEY`.

## Cloudflare deployment

The production app runs on **Cloudflare Workers with Static Assets + D1**:

- `worker.js` — handles `/api/auth/*`, `/api/wallet`, and `/api/lookup`; serves SPA static assets from `dist/`.
- `wrangler.jsonc` — Worker configuration (`ASSETS`, `DB` binding, observability).
- `schema.sql` — D1 schema (`users`, `sessions`, `wallet_cards`).

### First-time setup

```bash
npx wrangler d1 create loungecheck-db
npx wrangler d1 execute loungecheck-db --remote --file=schema.sql
npx wrangler secret put TAVILY_API_KEY
npx wrangler secret put GEMINI_API_KEY
npm run build
npx wrangler deploy
```

*(Update `database_id` in `wrangler.jsonc` if deploying to a new D1 database.)*

## Disclaimer

Issuer lounge policies and spending thresholds change frequently. Always verify eligibility against the linked bank source before travelling.
