# Kestrel

A browser-based paper-trading terminal: React + TypeScript + Vite, wrapped with
Capacitor for Android. A Cloudflare Worker (`bridge/`) signs broker requests so
API keys never reach the page, `deploy/` publishes the static build, and
`billing/` handles paid entitlements on Cloudflare D1.

## Commands

```bash
npm install
npm run dev          # Vite dev server
npm run typecheck    # tsc --noEmit
npm run lint         # eslint src billing
npm test             # vitest run
npm run build        # production bundle in dist/
npm run test:e2e     # Playwright smoke test against a preview build (needs Chromium)
npm run test:e2e:deployed  # Playwright auth/admin/desk-sync/reconciliation smoke test against the deployed app
npm run android:sync # build the web app and copy it into android/
(cd android && ./gradlew assembleDebug)  # APK at app/build/outputs/apk/debug/
# Release signing is optional: android/keystore.properties (ignored) points Gradle at the keystore.
# CI signs a release APK when ANDROID_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD,
# ANDROID_KEY_ALIAS and ANDROID_KEY_PASSWORD repository secrets are set.
(cd android && ./gradlew assembleRelease)  # signed APK when keystore.properties exists
node bridge/smoke.mjs  # bridge contract tests (no network)
```

## Conventions

- The public brand is **RAHADESK**. Keep the Android/package id `com.kestrel.terminal`
  and internal `kestrel.*` storage keys so existing installs and saves keep working.
- Keep the next action visible. Secondary chart actions live in the chart **Tools**
  disclosure, the order route and model read fold in the ticket, and Plans,
  Billing, Help and the agent/risk thresholds fold in Setup. On phones the
  topbar search moves into **More → Search or jump**; keep the full brand name
  visible and hide the auto label below 360px rather than clipping it.
- The feed badge stays short: `Live` keeps its status when optional feeds fail
  (`Live · 2 issues`), and the full provider detail stays in the title. Do not
  replace a live status with only an error count.
- The smoke test checks mobile overflow and brand clipping at 390, 360 and
  320px, then opens Setup's advanced fold and the Desk ticket. Keep those
  assertions when changing the topbar or responsive CSS.
- Keep the ledger pure. `src/trade.ts` owns cash, long/short/option holdings, fees
  and the paper margin caps; UI calls it rather than doing arithmetic inline.
- The desk saves through `saveDesk` in `src/storage.ts`. Parse every persisted
  field defensively; old or hand-edited saves must never crash a load.
- Private local state goes through `src/localScope.ts`, which namespaces keys by
  the active profile. Never read a private key directly from `localStorage`; use
  `readScopedItem`/`writeScopedItem` so one account cannot see another's desk.
- Pending broker exits and buy reservations live in `src/brokerReconciliation.ts`
  and are scoped and persisted. Keep them across reloads; clearing a pending check
  is an operator action, not a substitute for booking a venue fill.
- `saveDesk` refuses to clobber a snapshot another tab wrote. The UI offers
  **Reload latest** or an explicit **Keep this tab** via
  `acknowledgeStorageConflict`; do not silently retry an overwrite.
- Broker secrets stay in memory for the session. Never write `key`/`secret` to
  storage or a backup, and validate an endpoint is HTTPS before sending a token.
- Simulated data is labelled as such. Do not present a simulated quote, chart or
  fill as live. NYSE and Yahoo snapshots are labelled **Snapshot**; only streaming
  feeds are **Live**, and snapshots never satisfy the broker live-quote gate.
- US stocks use the NYSE endpoint (`/api/nyse`): NYSE daily bars for 1W/1M and a
  consolidated snapshot for the header. The public endpoint has no intraday bars,
  so 5m–1D stocks use the Yahoo fallback. Do not describe that fallback as NYSE.
- The bot hydrates verified 1D closes in a prioritized batch (up to 80 stocks and
  80 crypto markets per pass), preferring open sessions so a weekend desk still
  has tradable crypto. Keep the hydration pass sequential; a burst of provider
  requests trips rate limits. Scans run on each market as it verifies, and fresh
  daily series are persisted for 12 hours.
- `requireRealData` is on by default. It requires a provider quote and verified
  bars for new paper entries; exits and covers are never blocked by that gate.
  Broker-routed entries additionally require a streaming live quote.
- Quote freshness uses the provider's print time when the feed reports it
  (`providerAt`), falling back to the fetch time. Keep provider timestamps on
  `QuoteUpdate`, `HistoryQuote` and `Instrument` so a delayed snapshot cannot
  look fresh just because the browser just fetched it.
- Energy follows the NYMEX futures calendar: Sunday 18:00 ET through Friday
  17:00 ET with a daily 17:00–18:00 ET maintenance break, full closures for
  New Year’s, Independence Day, Thanksgiving and Christmas, and 13:00 ET early
  closes for the same days as equities. Do not use the cash-equity 09:30–16:00
  window for WTI or natural gas.
- The paper strategy library is sourced from Kakushadze & Serur, **151 Trading
  Strategies** (SSRN 3247865). `src/paperStrategies.ts` keeps every heading,
  including sub-strategies, and marks each as existing, newly implemented,
  reference-only, or out of scope. Reference entries are not executable: options
  need multi-leg orders, and fixed income, volatility, FX carry, structured
  credit, real estate and macro models need data the terminal does not carry.
  Money laundering, loan sharking and pawnbroking are deliberately excluded from
  execution. Do not turn a reference entry into a fake live model.
- The ten paper models that fit the close/OHLCV engine are `sma`, `tma`,
  `channel`, `pricemom`, `multimean`, `knn`, `alphacombo`, `rsq`, `hp` and
  `volrev`. They use the same risk, cooldown, scan and five-agent review path as
  the original models; `volrev` uses volume only when OHLCV bars carry it and
  otherwise says it is a close-only proxy.
- Tests live in `src/__tests__/`. Prefer real code paths over mocks; the bridge
  smoke test and broker endpoint tests fake HTTP at the boundary.
- Keep the five-agent review deterministic and independent of the bot's own
  signal. Do not let auto execution bypass a reject for an entry; risk-reducing
  sells are exits and should still run, but new entries must pass all five
  mandates. TAURUS treats a trend-following entry at the top of the range as
  continuation, not an automatic late-entry revise, while range strategies still
  get the stretch warning. On paper, MERIDIAN may approve a simulated/snapshot
  tape; broker routing still requires a live quote.
- Every reviewed order must keep its `proposalId` through execution. Fills and
  resting limit orders persist it, and `recordFills`, cancel and invalid-fill
  paths settle the matching `agentHistory` record. A sweep ticket passes its
  already-visible review into `runScript`; do not review the same setup twice.
- Validate exit geometry with `validExitLevels` before booking a fill. A stop or
  target on the wrong side of the actual fill is rejected/cancelled instead of
  arming an immediate stop-out.
- Attached stops and targets are evaluated by `checkExits` on every applied quote
  and at the start of each scan, before new entries or limit fills. Do not move
  exit evaluation back to the end of the scan or behind a 900 ms timer; that
  delays a stop and can let the bot add risk after a level has already broken.
  `syncExits` keeps the strategy's trailing-stop settings and the opening
  `proposalId` so a later exit can settle the exact review.
- Exits are attributed, not just entries. When a position fully closes,
  `settleAgentExit` stores the exit price, realized P&L and reason on the opening
  review; `refreshAgentOutcomes` only marks still-open fills to market.
- The optional server snapshot endpoint is opt-in and secret-free. Keep broker
  keys out of `withoutSecrets`, hash the sync key on the Worker, and never make
  the endpoint an unauthenticated public store.

## Map

- `src/App.tsx` — desk state, scan loop, order routing, view wiring; fills and working orders carry agent-proposed exits into `syncExits`.
- `src/paperStrategies.ts` — catalog of every strategy heading in SSRN 3247865 with status, category, model id and data requirement. `src/components/PaperStrategyLibrary.tsx` renders the searchable library inside Strategies & indicators.
- `src/agents.ts` — deterministic five-agent review pipeline, `rankStrategyCandidates` for one market, `rankUniverseSetups` for a whole-universe auto desk, `buildDeskProposal` for sized/reviewed entries, `deskIsGreen` for unanimous auto execution, and `proposeExitLevels`; every bot proposal and manual entry gets ATLAS, VOLT, DELTA, TAURUS and MERIDIAN opinions before execution; a reject blocks buy approval, while a risk-reducing sell is an exit and stays approvable. Reviews validate class coverage, stop distance, R:R and risk budget; the proposed stop/target travel with the fill. Review thresholds come from `src/mandates.ts`; TAURUS also consumes a `SentimentSnapshot` when one is available.
- `src/mandates.ts` — `AgentMandates` defaults and `clampMandates` bounds for the editable desk thresholds (ATLAS range, VOLT R:R/stop, DELTA risk, TAURUS stretch/news). Settings stores the object under `settings.mandates`.
- `src/sentiment.ts` — Yahoo Finance headline proxy client. Maps desk symbols to provider tickers, scores positive/negative words into a bounded `SentimentSnapshot`, caches results for five minutes, and bounds requests with a five-second timeout.
- `src/agentHistory.ts` — per-profile accountability ledger (`kestrel.agent-history.v1`). Records every reviewed proposal once with its market regime, settles fills/blocks by `proposalId`, resolves a fully closed position through `settleAgentExit` with exit price/realized P&L, marks still-open buys to market after a minute, and summarizes per-agent approvals, fills, wins and hit rate. The Agents view filters that ledger by symbol and regime.
- `src/deskBatch.ts` — auto-desk batch builder. Runs one broad universe scan, reuses the rows for ranking, prefers verified bars, values holdings outside the routed universe before exposure checks, sizes each leg inside the allocation budget, and simulates every entry against the risk governor before returning the reviewed proposals. It continues reviewing up to twice the requested count until enough unanimous setups are found, and can fetch per-symbol sentiment before review. `prepareDeskBatch` is async and emits `DeskProgress` scan/rank/review/reviewed/done events so the Agent desk can show the live five-agent wire; keep the sync computation inside each phase and yield between phases only when a progress handler is attached.
- `src/auth.ts` — local-only account service. Hashes email/password accounts with PBKDF2-SHA-256, stores a hashed recovery code, remembers the last email, and creates local guest/social profiles. Password and recovery hashes keep separate iteration counts, so upgrading an old password hash cannot invalidate its recovery code. `changeLocalPassword` requires the current password and rotates the password hash; the recovery code stays usable. The first password account becomes admin; `VITE_ADMIN_EMAILS` can force admin for named emails. Admin roles and account removal are browser-local, not server roles. A corrupt account store is reported instead of being overwritten with an empty list.
- `src/localScope.ts` — stable profile ids and namespaced local-storage keys. The first profile adopts legacy global data once; later profiles start clean. Sign-in and sign-out reload the app so every state initializer reads the right profile's data.
- `src/brokerReconciliation.ts` — scoped persistence for pending venue exits and unconfirmed buy reservations, shown in Costs & reconciliation. TTL reservations still stop counting against risk after their expiry, but remain visible until cleared.
- `src/oauth.ts` — provider wiring for Google, Apple and GitHub. Reads public client IDs plus `VITE_OAUTH_EXCHANGE_URL`, builds the authorize redirect, verifies callback state, and posts the code to the exchange endpoint. Until both values exist, social buttons stay on the local-profile fallback. Never put a client secret in `VITE_*`.
- `src/components/LoginScreen.tsx` — split auth shell with sign-in, create-account, recovery-code reset, saved-code and OAuth callback states. Keep the guest path and `onSubmit(Profile)` contract intact.
- `src/components/AdminPanel.tsx` — admin-only console for local account roles/removal and OAuth readiness. The Admin tab is filtered out for traders.
- `src/components/AgentsPanel.tsx` — Agent desk view showing the five mandates, the review queue, clickable agents, a deterministic market Q&A console and Auto desk launch. While `prepareDeskBatch` runs it renders the live wire: scan/rank status, all five agent cards, each verdict/comment, and a short event log. The launch section can scan every enabled market or one named market, prefers verified histories and falls back to the simulated tape when live bars are not ready, labels each setup's history source, prepares up to the trade count allowed by the risk governor, shows every setup with all five reviews, and executes the unanimous batch, queues it, or executes the green legs while queueing the reviewed remainder. The batch divides the allocation budget across the configured position slots; after a clean fill the bot switches to market-fit auto scanning; an accepted-but-unconfirmed or unknown venue order stops auto scanning until reconciliation. An active graduation gate links straight to Setup. The view also renders the unattended bot's recent scan/review events, a per-agent accountability ledger, and an explanation when the bot cannot add entries. `answerAgentQuestion` in `src/agents.ts` answers from the same price, strategy, risk and quote snapshot as the review pipeline.
- `src/components/BacktestPanel.tsx` — real/synthetic backtests, walk-forward fitting and the Test lab execution section that starts the tested model on the paper ledger.
- `src/components/Proposals.tsx` — reviewed proposal inbox with desk opinions and a hard approval gate.
- `src/market.ts` — instruments, dynamic symbol registry, catalog merge, collision-safe desk symbols (`ABT` vs `ABT.CB`) and the simulated tape; `liveQuotes.ts` and `quoteStream.ts` add the key-less feeds.
- `src/assetCatalog.ts` — loads every NYSE listing from Nasdaq's screener, every Coinbase USD product and every extra Kraken USD pair; `/api/feed` proxies Nasdaq and Kraken. Kraken's legacy XBT/XDG codes are normalized to BTC/DOGE, and the full Kraken pair registry is kept so Coinbase outages can fall back. The watchlist is searchable and virtualised because the catalog is thousands of symbols.
- `src/catalogStore.ts` — six-hour local-storage cache of the venue directories and the Kraken pair registry, with validation and stale-cache startup; partial directories are kept but marked stale so failed venues retry on the next load; legacy caches without the pair registry are discarded.
- `src/liveQuotes.ts` — one Nasdaq screener request quotes the full NYSE list, one Coinbase stats request quotes its USD products, and Kraken tickers are batched. Later sources override earlier ones, so Coinbase stays authoritative; the socket stream is filtered to Coinbase-listed products when the catalog is known.
- `src/bot.ts` / `src/risk.ts` — strategies, sizing and the entry governor. Manual entries, shorts and written options pass through the same governor before placement.
- `src/options.ts` — Black-Scholes fallback marks, Greeks, intrinsic value, contract keys and full expiry labels. The option ledger, margin checks, early exercise and expiry settlement live in `src/trade.ts` and `App.tsx`.
- `src/optionChain.ts` — Yahoo option-chain client, listed-expiry selector, IV lookup, spread/liquidity guard and short-lived mark cache. The ticket and portfolio use a listed bid/ask midpoint when the contract matches; Black-Scholes remains the fallback, and provider chains are requested only for stocks.
- `src/exits.ts` — stops, targets and trailing stops attached to positions. `exitForFill` builds levels from the actual fill, keeping reviewed levels and the opening proposal id; `exitHit` and `trailExit` are side-aware for short books; `syncExits` in `App.tsx` applies both and keeps exits through partial closes.
- `src/deskSync.ts` + `src/components/DeskSyncPanel.tsx` — optional, opt-in server snapshot sync. The browser holds the sync key; the Worker stores only its SHA-256 hash. Snapshots reuse `withoutSecrets`, are trimmed to export-sized arrays, and are pushed manually or on a 30-second timer.
- `src/brokers.ts` — paper ledger and venue bridge client. An accepted venue order is reserved against the risk limits and a pending exit blocks a duplicate sell until the venue is reconciled. A missing or invalid broker configuration is a rejected order, not an unknown outcome, so it never creates a pending reconciliation.
- `src/alerts.ts` — price alerts, independent of positions.
- `src/candles.ts` — OHLC aggregation used by the SVG chart fallback.
- `src/chartPrefs.ts` — persisted chart symbol/range/style/study preferences, scoped per profile; symbols are normalized to upper case on load and save. `parseChartPrefs` also validates backup entries.
- `src/historicalBars.ts` — OHLC history: Coinbase then Kraken for crypto, NYSE daily for stock 1W/1M, Yahoo via `/api/history` for intraday stocks and other markets, with query2 fallback, one retry after a rate limit, short cache, stale-cache fallback and 4H aggregation.
- `src/nyse.ts` — NYSE quote/history parser, daily fetch and stock snapshot poller; the bulk screener keeps a fifteen-minute last-good cache and backs off after failures.
- `src/components` — Nexus-style horizontal tabs are rendered in `App.tsx`; the dock is the phone-only shortcut. `src/nexus-theme.css` is the current skin and loads after `src/styles.css`; `src/auth.css` loads last for the sign-in page; `OverviewPanel.tsx` is the default dashboard.
- `src/verifiedHistory.ts` — validates provider bars, copies the close series onto an instrument, and keeps the OHLCV bars for OHLC-aware tools; this is what sets `historyVerified`.
- `src/verifiedHistoryStore.ts` — IndexedDB-backed, 12-hour persistence for verified daily series. localStorage keeps a synchronous 80-series mirror for first paint, while IndexedDB keeps up to 500 series and is restored asynchronously. Both paths validate bars before applying them.
- `src/chartDrawings.ts` — per-symbol drawing documents in local storage.
- `src/chartViewportStore.ts` — per-symbol/range visible time window in local storage.
- `src/components/VelaPriceChart.tsx` — Vela chart, studies, zoom, PNG, click-to-price, alerts at the picked level, drawing groups, toolbar state (the Tools menu closes after an action), viewport restore and the live position entry/stop/target levels plus P&L badge.
- `src/chartStudies.ts` / `src/chartViewport.ts` — SMA/EMA overlays and chart zoom/pan math for the fallback chart.
- `src/backtest.ts` — synthetic replay plus optional real close-series replay and 70/30 walk-forward split.
- `src/pynecore.ts` — client for the optional local PyneCore sidecar (health, strategy list, run with timeout/abort).
- `src/components/PynecorePanel.tsx` — Scripts-view strategy lab; disabled when the sidecar or verified bars are unavailable.
- `services/pynecore/` — loopback-only Python sidecar with an allowlisted strategy registry and real `ScriptRunner` tests.
- `scripts/browser-smoke.mjs` — Playwright smoke test; starts `vite preview`, uses deterministic provider fixtures by default, drawing toolbar, alert persistence, viewport persistence, bot history hydration, backtest, an Agent desk prepare/execute check and mobile overflow. `E2E_LIVE=1` uses the public feeds; `E2E_PYNECORE=1` adds the sidecar step.
- `scripts/e2e-feeds.mjs` — deterministic NYSE/Yahoo/Coinbase/Kraken/metals/FX HTTP and Coinbase WebSocket fixtures for the smoke test.
- `docs/pynecore-integration.md` — PyneCore assessment and the implemented sidecar contract.
- `docs/nyse-data.md` — NYSE endpoint coverage, proxy contract and intraday fallback.
- `src/components/VelaPriceChart.tsx` — lazy-loads `@luxalgo/vela`, wires the terminal feed, native SMA/EMA studies, plan and live-position lines, the current-trade P&L badge and the accessible price table. Keep the Vela attribution visible.
- `src/velaBars.ts` / `src/velaFeed.ts` — convert tick history to OHLCV and stream forming bars into Vela without reloading the chart.
- `src/csv.ts` — CSV escaping and browser download helper for desk exports.
- `src/apiBase.ts` — resolves `/api/*` to the deployed Worker in native builds, because the APK WebView's local origin cannot serve same-origin proxies. Web builds keep relative paths; `VITE_APP_ORIGIN` overrides both.
- `src/yahooStream.ts` — key-less Yahoo pricing WebSocket for stock, energy and FX prints. It decodes Yahoo's protobuf pricing frames, maps Yahoo tickers back to desk symbols, and falls back to the normal poller outside the session.
- `src/feedHealth.ts` — shared feed-health shape used by Settings and the top bar.
- `src/session.ts` — DST-aware US market sessions evaluated in America/New_York, with NYSE holidays and 13:00 ET half-days; unscheduled closures still need a provider notice. `quoteStale` gates external fills and `quoteAgeLabel` keeps the market badge honest about how old a snapshot is; both prefer the provider print time when the feed supplies one. Energy follows the NYMEX Sunday 18:00–Friday 17:00 ET calendar with a daily 17:00–18:00 break, exchange holidays and early closes.
- `src/watchlistStore.ts` + `MarketEngine.addStock` — user-added US tickers and pinned favourites persist locally, scoped to the active profile; added stocks register with the NYSE quote/history path. The watchlist lives in the Markets view, not the trading sidebar. `parseExtraStocks`/`parseFavorites` also validate backup entries.
- `src/plans.ts` — public paid tiers; every tier is free during the beta.
- `src/billing.ts` — provider-agnostic checkout state, Paddle/Paystack adapters and env guards. Provider return parameters are read with `readBillingReturn` but never grant entitlement; the claim endpoint verifies the reference. Only the mock provider can be canceled locally.
- `src/billingClaim.ts` — optional Cloudflare claim call that verifies a completed checkout immediately. A reference that cannot be verified yet is saved per profile and retried on the next load; success clears it.
- `src/components/BillingPanel.tsx` — local test checkout, plan status and upgrade/cancel controls.
- `billing/worker.ts` — signed Paddle/Paystack webhook and provider-verified claim; `billing/shared.ts` — pure payload parsers; `billing/schema.sql` — D1 tables; `billing/wrangler.toml` — Worker and D1 binding.
- `src/components/CommandPalette.tsx` — Cmd/Ctrl+K navigation and actions, including bulk close/cancel when a book is open.
- `src/components/ErrorBoundary.tsx` — render-crash fallback; keeps the saved paper desk reachable instead of showing a blank terminal.
- `src/components/HelpPanel.tsx` — Setup guide for paper mode, data labels, shortcuts and copyable feed diagnostics.
- `src/components/Positions.tsx` / `WorkingOrders.tsx` — per-row actions plus explicit Close all / Cancel all controls; bulk actions still confirm before changing the ledger.
- `src/components/InstrumentPicker.tsx` — searchable chart/alert/script market picker; renders at most 60 rows so the full catalog never becomes thousands of native options. `MarketEngine` replaces its `instruments` array after catalog additions so React sees the change.
- `src/components/ScanPanel.tsx` — ranks the full catalog, supports symbol/name search, and renders the top 250 rows; the expensive full scan refreshes on a five-second clock rather than on every quote tick. `scanMarkets` reuses its strategy signals for the vote column and the recommendation.
- `bridge/worker.js` — signing bridge; `deploy/worker.js` — static host, `/api/history`, `/api/nyse`, `/api/feed`, `/api/news` (Yahoo headline proxy), `/api/options` (Yahoo option chain with a Cache API cookie/crumb cache and 10-second upstream timeout), `/api/health`, `/api/billing/*` proxied through the `BILLING` service binding, and security headers. Deploy `kestrel-billing` before `kestrel` so the binding resolves.
- `public/landing/` — static marketing, pricing and legal pages served at `/landing/` for Paddle review.

## Billing backend

- Default provider is `mock`: the Billing panel simulates checkout locally, changes
  `kestrel.billing.v1`, and never charges a card.
- Real checkout: copy `.env.example` to `.env`, set
  `VITE_BILLING_PROVIDER=paddle` or `paystack`, fill the matching public IDs, and
  set `VITE_BILLING_CLAIM_URL` if the billing Worker is not on the same origin.
- Deploy the billing Worker with `npx wrangler deploy --config billing/wrangler.toml`
  and set secrets with `wrangler secret put`. The webhook verifies Paddle and
  Paystack signatures (Paddle replay window: five minutes), applies only
  subscription events, and records each event once through `billing_events`. The
  claim endpoint verifies a completed transaction directly with the provider and
  writes the same record; the signed webhook remains the durable source of truth.
- Never put provider secrets or a Cloudflare API token in `VITE_*` env. D1 is
  reached only through the Worker binding.
- See `docs/launch.md` for the full deploy, webhook URL, smoke-test and rollback
  runbook.

## CI deploy

- `.github/workflows/cloudflare-deploy.yml` builds and deploys the bridge and app
  Workers. It also deploys billing when `D1_DATABASE_ID` is set, and skips billing
  cleanly when it is not.
- The repository secret `CLOUDFLARE` may hold a raw API token or labelled values
  such as `CLOUDFLARE <token>`, `CLOUDFLARE_API_TOKEN: <token>`,
  `CLOUDFLARE ACCOUNT ID: <id>` and `D1_DATABASE_ID: <uuid>`.
  `CLOUDFLARE_ACCOUNT_ID` and `D1_DATABASE_ID` may also be separate repository
  secrets; the workflow resolves the account from the token when it is omitted.
  `CLOUDFLARE` must still contain the API token; do not replace it with the D1
  id alone. Use an API token with Workers Scripts:Edit and Account
  Settings:Read; a Global API Key is rejected.
- The workflow can provision the PrimeXBT bridge from repository secrets
  `PRIMEXBT_KEY_ID`, `PRIMEXBT_SECRET` and `BRIDGE_TOKEN`; `BRIDGE_SECRET` is
  optional. It also accepts a combined `PRIMEXBT` secret with two lines:
  `PRIMEXBT KEY_ID pxk_...` and `PRIMEXBT SECRET <base64>`. `BRIDGE_TOKEN` is the
  app-facing bearer token, not a PrimeXBT key, and is still required. Without it
  the Worker deploys but `/health` reports the bridge as not ready and `/account`
  returns 503.
