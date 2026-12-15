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
npm run test:e2e     # Playwright smoke test against a preview build (needs Chromium)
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
  fill as live. NYSE and Yahoo snapshots are labelled **Snapshot**; only streaming
  feeds are **Live**, and snapshots never satisfy the broker live-quote gate.
- US stocks use the NYSE endpoint (`/api/nyse`): NYSE daily bars for 1W/1M and a
  consolidated snapshot for the header. The public endpoint has no intraday bars,
  so 5m–1D stocks use the Yahoo fallback. Do not describe that fallback as NYSE.
- The bot hydrates verified 1D closes in a prioritized batch (up to 80 stocks and
  80 crypto markets per pass). Keep the hydration pass sequential; a burst of
  provider requests trips rate limits. Scans run on each market as it verifies,
  and fresh daily series are persisted for 12 hours.
- Tests live in `src/__tests__/`. Prefer real code paths over mocks; the bridge
  smoke test is the only place that fakes HTTP.
- Keep the five-agent review deterministic and independent of the bot's own
  signal. Do not let auto execution bypass a reject; exits should still run, but
  new entries must pass all five mandates.

## Map

- `src/App.tsx` — desk state, scan loop, order routing, view wiring; fills and working orders carry agent-proposed exits into `syncExits`.
- `src/agents.ts` — deterministic five-agent review pipeline, `rankStrategyCandidates` for the auto desk, `deskIsGreen` for unanimous auto execution, and `proposeExitLevels`; every bot proposal and manual entry gets ATLAS, VOLT, DELTA, TAURUS and MERIDIAN opinions before execution, and a reject blocks approval. Reviews validate class coverage, stop distance, R:R and risk budget; the proposed stop/target travel with the fill.
- `src/components/AgentsPanel.tsx` — Agent desk view showing the five mandates, the review queue, clickable agents, a deterministic market Q&A console and Auto desk launch. The launch section scores every compatible strategy, shows the best setup with all five reviews, and can execute it immediately or queue it for approval. `answerAgentQuestion` in `src/agents.ts` answers from the same price, strategy, risk and quote snapshot as the review pipeline.
- `src/components/BacktestPanel.tsx` — real/synthetic backtests, walk-forward fitting and the Test lab execution section that starts the tested model on the paper ledger.
- `src/components/Proposals.tsx` — reviewed proposal inbox with desk opinions and a hard approval gate.
- `src/market.ts` — instruments, dynamic symbol registry, catalog merge, collision-safe desk symbols (`ABT` vs `ABT.CB`) and the simulated tape; `liveQuotes.ts` and `quoteStream.ts` add the key-less feeds.
- `src/assetCatalog.ts` — loads every NYSE listing from Nasdaq's screener, every Coinbase USD product and every extra Kraken USD pair; `/api/feed` proxies Nasdaq and Kraken. Kraken's legacy XBT/XDG codes are normalized to BTC/DOGE, and the full Kraken pair registry is kept so Coinbase outages can fall back. The watchlist is searchable and virtualised because the catalog is thousands of symbols.
- `src/catalogStore.ts` — six-hour local-storage cache of the venue directories and the Kraken pair registry, with validation and stale-cache startup; partial directories are kept but marked stale so failed venues retry on the next load; legacy caches without the pair registry are discarded.
- `src/liveQuotes.ts` — one Nasdaq screener request quotes the full NYSE list, one Coinbase stats request quotes its USD products, and Kraken tickers are batched. Later sources override earlier ones, so Coinbase stays authoritative; the socket stream is filtered to Coinbase-listed products when the catalog is known.
- `src/bot.ts` / `src/risk.ts` — strategies, sizing and the entry governor.
- `src/exits.ts` — stops, targets and trailing stops attached to positions.
- `src/brokers.ts` — paper ledger and venue bridge client.
- `src/alerts.ts` — price alerts, independent of positions.
- `src/candles.ts` — OHLC aggregation used by the SVG chart fallback.
- `src/chartPrefs.ts` — persisted chart symbol/range/style/study preferences; symbols are normalized to upper case on load and save.
- `src/historicalBars.ts` — OHLC history: Coinbase then Kraken for crypto, NYSE daily for stock 1W/1M, Yahoo via `/api/history` for intraday stocks and other markets, with query2 fallback, one retry after a rate limit, short cache, stale-cache fallback and 4H aggregation.
- `src/nyse.ts` — NYSE quote/history parser, daily fetch and stock snapshot poller; the bulk screener keeps a fifteen-minute last-good cache and backs off after failures.
- `src/components` — Nexus-style horizontal tabs are rendered in `App.tsx`; the dock is the phone-only shortcut. `src/nexus-theme.css` is the current skin and loads after `src/styles.css`; `OverviewPanel.tsx` is the default dashboard.
- `src/verifiedHistory.ts` — validates provider bars, copies the close series onto an instrument, and keeps the OHLCV bars for OHLC-aware tools; this is what sets `historyVerified`.
- `src/verifiedHistoryStore.ts` — bounded 12-hour local-storage persistence for verified daily series, keeping the newest 80 series and restoring them on reload.
- `src/chartDrawings.ts` — per-symbol drawing documents in local storage.
- `src/chartViewportStore.ts` — per-symbol/range visible time window in local storage.
- `src/components/VelaPriceChart.tsx` — Vela chart, studies, zoom, PNG, click-to-price, alerts at the picked level, drawing groups, toolbar state, viewport restore and the live position entry/stop/target levels plus P&L badge.
- `src/chartStudies.ts` / `src/chartViewport.ts` — SMA/EMA overlays and chart zoom/pan math for the fallback chart.
- `src/backtest.ts` — synthetic replay plus optional real close-series replay and 70/30 walk-forward split.
- `src/pynecore.ts` — client for the optional local PyneCore sidecar (health, strategy list, run with timeout/abort).
- `src/components/PynecorePanel.tsx` — Scripts-view strategy lab; disabled when the sidecar or verified bars are unavailable.
- `services/pynecore/` — loopback-only Python sidecar with an allowlisted strategy registry and real `ScriptRunner` tests.
- `scripts/browser-smoke.mjs` — Playwright smoke test; starts `vite preview`, uses deterministic provider fixtures by default, drawing toolbar, alert persistence, viewport persistence, bot history hydration, backtest and mobile overflow. `E2E_LIVE=1` uses the public feeds; `E2E_PYNECORE=1` adds the sidecar step.
- `scripts/e2e-feeds.mjs` — deterministic NYSE/Yahoo/Coinbase/Kraken/metals/FX HTTP and Coinbase WebSocket fixtures for the smoke test.
- `docs/pynecore-integration.md` — PyneCore assessment and the implemented sidecar contract.
- `docs/nyse-data.md` — NYSE endpoint coverage, proxy contract and intraday fallback.
- `src/components/VelaPriceChart.tsx` — lazy-loads `@luxalgo/vela`, wires the terminal feed, native SMA/EMA studies, plan and live-position lines, the current-trade P&L badge and the accessible price table. Keep the Vela attribution visible.
- `src/velaBars.ts` / `src/velaFeed.ts` — convert tick history to OHLCV and stream forming bars into Vela without reloading the chart.
- `src/csv.ts` — CSV escaping and browser download helper for desk exports.
- `src/feedHealth.ts` — shared feed-health shape used by Settings and the top bar.
- `src/session.ts` — DST-aware US market sessions evaluated in America/New_York, with NYSE holidays and 13:00 ET half-days; unscheduled closures still need a provider notice.
- `src/watchlistStore.ts` + `MarketEngine.addStock` — user-added US tickers and pinned favourites persist locally; added stocks register with the NYSE quote/history path. The watchlist lives in the Markets view, not the trading sidebar.
- `src/plans.ts` — public paid tiers; every tier is free during the beta.
- `src/billing.ts` — provider-agnostic checkout state, Paddle/Paystack adapters and env guards.
- `src/billingClaim.ts` — optional Supabase claim call that verifies a completed checkout immediately.
- `src/components/BillingPanel.tsx` — local test checkout, plan status and upgrade/cancel controls.
- `supabase/migrations/` — billing tables; `supabase/functions/billing-webhook/` — signed Paddle/Paystack webhook; `supabase/functions/billing-claim/` — provider-verified immediate entitlement; `supabase/functions/_shared/billing.ts` — pure payload parsers.
- `src/components/CommandPalette.tsx` — Cmd/Ctrl+K navigation and actions.
- `src/components/InstrumentPicker.tsx` — searchable chart/alert/script market picker; renders at most 60 rows so the full catalog never becomes thousands of native options. `MarketEngine` replaces its `instruments` array after catalog additions so React sees the change.
- `src/components/ScanPanel.tsx` — ranks the full catalog, supports symbol/name search, and renders the top 250 rows; the expensive full scan refreshes on a five-second clock rather than on every quote tick. `scanMarkets` reuses its strategy signals for the vote column and the recommendation.
- `bridge/worker.js` — signing bridge; `deploy/worker.js` — static host, `/api/history`, `/api/nyse`, `/api/feed`, `/api/health` and security headers.
- `public/landing/` — static marketing, pricing and legal pages served at `/landing/` for Paddle review.

## Billing backend

- Default provider is `mock`: the Billing panel simulates checkout locally, changes
  `kestrel.billing.v1`, and never charges a card.
- Real checkout: copy `.env.example` to `.env`, set
  `VITE_BILLING_PROVIDER=paddle` or `paystack`, fill the matching public IDs, and
  set `VITE_SUPABASE_URL` or `VITE_BILLING_CLAIM_URL` to enable immediate claim.
- Deploy both functions with `--no-verify-jwt` and set secrets from
  `supabase/.env.example`. The webhook verifies Paddle and Paystack signatures
  (Paddle replay window: five minutes), applies only subscription events, and
  records each event once through `billing_events`. The claim function verifies a
  completed transaction directly with the provider and writes the same record;
  the signed webhook remains the durable source of truth.
- Never put provider secrets or the Supabase service-role key in `VITE_*` env.
  The billing tables have RLS enabled with no anonymous policies.
- See `docs/launch.md` for the full deploy, webhook URL, smoke-test and rollback
  runbook.
