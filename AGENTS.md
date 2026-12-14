# Kestrel

A browser-based paper-trading terminal: React + TypeScript + Vite, wrapped with
Capacitor for Android. A Cloudflare Worker (`bridge/`) signs broker requests so
API keys never reach the page, and `deploy/` publishes the static build.

## Commands

```bash
npm install
npm run dev          # Vite dev server
npm run typecheck    # tsc --noEmit
npm run lint         # eslint src
npm test             # vitest run
npm run build        # production bundle in dist/
node bridge/smoke.mjs  # bridge contract tests (no network)
```

## Conventions

- Keep the ledger pure. `src/trade.ts` owns cash, holdings and fees; UI calls it
  rather than doing arithmetic inline.
- The desk saves through `saveDesk` in `src/storage.ts`. Parse every persisted
  field defensively; old or hand-edited saves must never crash a load.
- Broker secrets stay in memory for the session. Never write `key`/`secret` to
  storage or a backup, and validate an endpoint is HTTPS before sending a token.
- Simulated data is labelled as such. Do not present a simulated quote, chart or
  fill as live.
- Tests live in `src/__tests__/`. Prefer real code paths over mocks; the bridge
  smoke test is the only place that fakes HTTP.

## Map

- `src/App.tsx` — desk state, scan loop, order routing, view wiring.
- `src/market.ts` — instruments and the simulated tape; `liveQuotes.ts` and
  `quoteStream.ts` add the key-less feeds.
- `src/bot.ts` / `src/risk.ts` — strategies, sizing and the entry governor.
- `src/exits.ts` — stops, targets and trailing stops attached to positions.
- `src/brokers.ts` — paper ledger and venue bridge client.
- `src/alerts.ts` — price alerts, independent of positions.
- `src/candles.ts` — OHLC aggregation used by the SVG chart fallback.
- `src/chartPrefs.ts` — persisted chart symbol/range/style/study preferences.
- `src/historicalBars.ts` — OHLC history: Coinbase then Kraken for crypto, Yahoo via `/api/history` for every other market, with a short cache and deduplication.
- `src/chartDrawings.ts` — per-symbol drawing documents in local storage.
- `src/components/VelaPriceChart.tsx` — Vela chart, studies, zoom, PNG, click-to-price, alerts at the picked level and the drawing toolbar.
- `src/chartStudies.ts` / `src/chartViewport.ts` — SMA/EMA overlays and chart zoom/pan math for the fallback chart.
- `src/components/VelaPriceChart.tsx` — lazy-loads `@luxalgo/vela`, wires the terminal feed, native SMA/EMA studies, plan lines and the accessible price table. Keep the Vela attribution visible.
- `src/velaBars.ts` / `src/velaFeed.ts` — convert tick history to OHLCV and stream forming bars into Vela without reloading the chart.
- `src/csv.ts` — CSV escaping and browser download helper for desk exports.
- `src/feedHealth.ts` — shared feed-health shape used by Settings and the top bar.
- `src/plans.ts` — public paid tiers; every tier is free during the beta.
- `src/billing.ts` — provider-agnostic test checkout state, Paddle/Paystack adapters and env guards.
- `src/components/BillingPanel.tsx` — local test checkout, plan status and upgrade/cancel controls.
- `supabase/migrations/` — billing tables; `supabase/functions/billing-webhook/` — signed Paddle/Paystack webhook.
- `src/components/CommandPalette.tsx` — Cmd/Ctrl+K navigation and actions.
- `bridge/worker.js` — signing bridge; `deploy/worker.js` — static host and `/api/history` proxy.
- `public/landing/` — static marketing, pricing and legal pages served at `/landing/` for Paddle review.

## Billing test mode

- Default provider is `mock`: the Billing panel simulates checkout locally, changes
  `kestrel.billing.v1`, and never charges a card.
- Real sandbox checkout: copy `.env.example` to `.env`, set
  `VITE_BILLING_PROVIDER=paddle` or `paystack`, then fill the matching IDs.
- Paddle sandbox completion and Paystack `pk_test_` completion activate the local
  test plan so the flow can be exercised. Live plans must be activated by the
  signed webhook, never by the browser.
- Deploy `supabase/functions/billing-webhook` with `--no-verify-jwt` and set its
  secrets from `supabase/.env.example`. The webhook verifies Paddle and Paystack
  signatures and is idempotent through `billing_events`.
