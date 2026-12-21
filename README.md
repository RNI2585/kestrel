# RAHADESK — paper trading terminal

A browser-based terminal for paper trading stocks, metals, FX, energy and crypto. The account is
a simulated ledger stored locally; crypto, metals and FX can use public quote feeds, and optional
broker or quote bridges receive requests only when you configure them. The paper account has no
server backend; an optional Cloudflare billing Worker with D1 handles paid subscriptions. It also installs as
an app on a phone or desktop and works offline.

## Run it locally

```bash
npm install
npm run dev
```

Vite prints a local address (usually `http://localhost:5173`). `npm run build` type-checks and
writes a static `dist/` folder you can serve from any static host; `npm run preview` serves that
build. The terminal itself needs no backend or database. Paid plans optionally use the Cloudflare
billing Worker in `billing/`; build-time `VITE_*` values are public and never contain provider
secrets.

Useful checks:

```bash
npm run lint         # ESLint for src/
npm test             # Vitest
npm run build        # tsc + Vite production build
npm run test:e2e     # Playwright smoke test against a preview build
npm run format       # Prettier
```

`npm run test:e2e` starts a preview server and needs Chromium (set `CHROME_PATH` if it is not at
`/usr/bin/chromium`). It replaces the public provider responses with deterministic fixtures by
default; set `E2E_LIVE=1` to exercise the real feeds instead. Set `E2E_PYNECORE=1` to include the
optional PyneCore sidecar step.

## Install it on a phone (Android or iOS)

The project ships a web app manifest (`public/manifest.webmanifest`) and a service worker
(`public/sw.js`), so a hosted copy installs to the home screen and runs offline after the first
visit. You need an `https://` address for this — a deployed copy, not `http://` LAN dev.

- **Android / Chrome:** open the site → menu (⋮) → **Add to Home screen** / **Install app**.
  It launches full screen with no browser chrome, like a normal app.
- **iOS / Safari:** Share → **Add to Home Screen**.

Because it is a web app rather than an `.apk`, installing it needs no sideloading, no unknown
sources toggle and no update step: opening it while online picks up the newest build. Store
publishing is the only thing this does not give you.

## Build an Android app (APK)

The repo is already wired for [Capacitor](https://capacitorjs.com) 8, which wraps the same web
build in a native Android shell. The native project lives in `android/` and is committed, so you
do not need to run `cap add android` again.

You need:

| Requirement             | Version                                  |
| ----------------------- | ---------------------------------------- |
| Node.js                 | 22 or newer                              |
| JDK                     | 21                                       |
| Android SDK platform    | API 36, plus SDK Build Tools 36          |
| Android Studio          | Optional; the Gradle CLI build works too |
| Minimum Android version | 7.0 (API 24)                             |

Install the Android SDK command-line tools, then set `ANDROID_HOME` (or put
`sdk.dir=/path/to/android-sdk` in `android/local.properties`). A command-line build needs no
Android Studio:

```bash
npm install
npm run android:sync   # builds the web app and copies it into android/
cd android
ANDROID_HOME="$ANDROID_HOME" ./gradlew assembleDebug
```

The debug APK lands in `android/app/build/outputs/apk/debug/app-debug.apk`. Copy it to your phone
(cable, Drive, or `adb install -r app-debug.apk` with USB debugging on and "install unknown apps"
allowed for the file manager). Android Studio users can run `npm run android:open` and use
**Build → Build Bundle(s) / APK(s) → Build APK(s)** instead.

A debug APK is signed with Android's debug key, which is fine for your own phone. For a Play Store
upload or a release APK, create a keystore and point Gradle at it with an ignored
`android/keystore.properties`:

```bash
keytool -genkeypair -v -keystore /secure/kestrel-release.keystore \
  -keyalg RSA -keysize 4096 -validity 10000 -alias kestrel
cat > android/keystore.properties <<'EOF'
storeFile=/secure/kestrel-release.keystore
storePassword=…
keyAlias=kestrel
keyPassword=…
EOF
cd android
./gradlew assembleRelease
```

The release APK lands in `android/app/build/outputs/apk/release/app-release.apk`. The Gradle build
also works without `keystore.properties`; it simply builds an unsigned release. Keep the keystore
and the properties file out of the repo (`.gitignore` already excludes `*.jks`, `*.keystore` and
`android/keystore.properties`, but a committed key is still a leaked key).

The launcher icon, round icon, adaptive icon layers and splash screens are RAHADESK's own branding
(`android/app/src/main/res/mipmap-*` and `drawable-port-*` / `drawable-land-*`), drawn from the
same three-bar mark as the web icons, so the installed app does not look like a Capacitor demo.

After changing web code, rerun `npm run android:sync` before building, otherwise the APK ships the
previous bundle. The web app and the APK are separate installs with separate `localStorage`:
move an account between them with **Export / Import** in the Setup tab.

## Your data

- State lives in `this browser's localStorage`, per origin. Each profile gets its own namespaced
  keys (for example `kestrel.terminal.v1::<profile-id>`), so signing into another desk cannot read
  the previous trader's paper account, alerts, chart, watchlist or billing state. The first profile
  that signs in adopts any pre-isolation `kestrel.terminal.v1` data exactly once; later profiles
  start clean. A copy served from a different host or port is still a separate origin.
- Two tabs can open the same desk. If one writes after the other, the second tab refuses to
  overwrite it and shows **Reload latest** and **Keep this tab**. Reload is the safe choice;
  keeping this tab explicitly discards the other tab's newer save.
- The sign-in page can create a local email/password desk or enter with a guest or
  social profile. Local passwords are stored as a salted PBKDF2-SHA-256 hash under
  `kestrel.accounts.v1`; the recovery code shown at signup is also hashed and is
  replaced with a new code after every password reset. Neither the password nor the recovery code
  is sent to a server. Local accounts need a secure browser context (HTTPS or localhost) because
  Web Crypto does the hashing. Social buttons use OAuth when a provider is configured; otherwise
  they create a local profile in this browser. Signed-in local accounts can change their password
  from **Setup → Profile** by entering the current password; the recovery code keeps working.
- **Export / Import** in the Setup tab writes the whole terminal — portfolio, fills, bot
  settings, working orders, equity history, broker list, per-class routing, risk settings, alerts,
  watchlist, favourites and chart setup — to a JSON file and reads it back. Use it to move between
  devices or to keep a backup; clearing site data otherwise resets the account. A backup never
  contains broker keys or the local account password/recovery hash.
- Exported files deliberately **do not contain broker keys or secrets**. After a restore, affected
  venues ask for credentials again.

## OAuth and admin access

OAuth wiring is present before you have provider clients. Set the client IDs in `.env` and point
`VITE_OAUTH_EXCHANGE_URL` at a server that exchanges the authorization code. Until both a client ID
and an exchange URL exist for a provider, its button keeps the local-profile fallback.

The exchange endpoint receives:

```json
{ "provider": "google", "code": "...", "redirectUri": "https://your-app.example/" }
```

It must verify the provider callback and return:

```json
{ "name": "Alex Mercer", "email": "alex@example.com", "role": "trader" }
```

Keep client secrets on that server. The endpoint must allow the app origin with CORS and return JSON. `VITE_*` values are public and must never contain a secret.
The exchange and redirect URLs must use HTTPS (plain HTTP is accepted only for localhost).
Register the redirect URI shown in **Admin → OAuth wiring** with each provider.

Admin access is local to the browser. The first email/password desk becomes admin; later accounts
start as traders. An admin can promote or demote desks and remove local password accounts in the
**Admin** tab. Add a comma-separated `VITE_ADMIN_EMAILS` allowlist to force admin access for specific local or OAuth
emails. This is not a multi-user server role: every browser has its own account store.

## Broker connections

Broker keys are held in memory while the page is open; they are not saved to `localStorage` or
included in backups, so you need to re-enter them after a reload. The browser sends them to the
endpoint you configure. If you connect a real venue:

- use paper or read-only keys where the venue offers them, and disable withdrawals;
- keep them in a local copy of the terminal rather than a shared computer;
- remote endpoints must use HTTPS; HTTP is accepted only for localhost bridges;
- the browser books external orders only when the response includes confirmed fill quantity and
  average price. Accepted orders stay unbooked; partial fills are booked only for the confirmed
  quantity, and the unfilled remainder is not tracked here;
- accepted/unknown order acknowledgements are written to the desk log, but this client does not
  poll or cancel them. For custom bridges, return `orderId`, `status`, `filledQty` and
  `averagePrice` for confirmed executions;
- attached stops and targets are evaluated against every applied quote and again before each scan's
  entries, so a level breaks at the quote that crosses it rather than at the next 900 ms tick. A
  trailing stop keeps the strategy's trailing distance, and a fully closed position records its exit
  price, realized P&L and reason on the opening agent review;
- broker-routed stop/target exits leave the local position open until a fill is confirmed. An
  accepted or unknown exit, and an accepted buy awaiting a fill, are saved and survive a reload;
  **Costs & reconciliation** shows them under **Awaiting venue confirmation**. Clear one only after
  checking the venue — clearing removes the local guard, it does not book or cancel a venue order;
- a timeout or server error can leave the outcome unknown. Manual and scripted venue orders stop
  auto scanning until reconciliation, just like bot orders. Check the venue and reconcile before
  retrying. The live broker path has not been validated against real accounts and is not a
  production brokerage integration.

The account is long-only by design: sells reduce or close an existing position.

## Chart data

The visual language follows the Nexus desk: near-black canvas, green accent, Inter display type and IBM Plex Mono numerals, with a centered workspace and horizontal section tabs. The desk chart is powered by [Vela](https://velacharts.dev/). It supports line and candle views,
5m / 15m / 1H / 4H / 1D / 1W / 1M ranges, zoom, a full-screen view, PNG export, a price table,
click-to-price limit orders, alerts at the clicked level, an OHLC strip, and a drawing rail with
line, shape, text, Fibonacci, smart-money and pattern groups. Chart preferences (symbol, range, style, studies
and toolbar visibility) persist in local storage; drawings and the visible time window are stored
per symbol and range. Available studies are SMA, EMA, Bollinger Bands, VWAP, RSI, MACD,
Stochastic, ATR, Volume, Supertrend, Keltner Channels, Donchian Channels and OBV; oscillator
studies open their own pane.

The feed loads the full venue directories on startup: every NYSE listing from Nasdaq's public
screener, every USD product on Coinbase Exchange, and every USD pair on Kraken that Coinbase does
not already list. The watchlist is searchable, virtualises the rendered rows and lets you pin
favourites, so thousands of symbols do not slow the tape. The chart, alert and script market
pickers are searchable and render at most 60 matches instead of native option lists. The market
scan ranks every instrument, supports symbol/name search, reuses one strategy pass for both the
vote column and the recommendation, and renders the top 250 rows. The venue directories and the
Kraken pair registry are cached in local storage for six hours; a partial directory is kept for
an instant start but marked stale so the next load retries the failed venue.
A single Nasdaq screener request quotes the whole NYSE list, one Coinbase stats request quotes its
USD products, and Kraken tickers are fetched in batches. If the Nasdaq screener fails, the last
good NYSE snapshot is used for up to fifteen minutes instead of dropping the stock tape.

US stocks use NYSE data. The same-origin `/api/nyse` proxy reads NYSE's public quote endpoint,
which supplies a consolidated last/previous snapshot and five years of daily OHLC bars. Stock
quotes and 1W/1M charts therefore come from NYSE; lower chart ranges (5m–1D) use the existing
Yahoo intraday fallback because the public NYSE endpoint does not publish intraday bars. The
source label on the chart and feed badge makes that split explicit. Nasdaq and Kraken directories
go through the same-origin `/api/feed` proxy. When a stock and a crypto asset share a ticker, the
crypto desk symbol is qualified (`ABT` and `ABT.CB`) while both keep their own venue quote and
history feeds.

For crypto symbols the chart requests real OHLC candles from Coinbase Exchange, with Kraken as a
secondary feed. FX and energy use the same-origin `/api/history` proxy backed by Yahoo Finance.
The Vite dev and preview servers implement both proxies for local work; the Cloudflare Worker in
`deploy/worker.js` implements them for production. Set `VITE_HISTORY_PROXY`, `VITE_NYSE_PROXY` or `VITE_FEED_PROXY`
to point at different proxies when needed. History responses are cached briefly, duplicate
requests are coalesced, query1 falls back to query2, and an expired cache keeps the last good
chart alive if a refresh fails. 4H candles are aggregated from 1H provider bars; 1W uses daily
bars.

The header labels a delayed provider snapshot as **Snapshot**; only a streaming feed is labelled
**Live**. Metals use gold-api snapshots, FX uses the daily open.er-api fix, stocks use NYSE
snapshots, and energy uses Yahoo snapshots; crypto upgrades from a Coinbase poll to the Coinbase
socket when it connects. A snapshot never satisfies the broker-routing live-quote gate.

## Market fit, risk and backtests

The optional **Market fit** bot mode chooses from the existing strategies using a simple
trend/range and volatility heuristic. The fit is an educational rule match, not a forecast or
profitability ranking. When the bot starts it hydrates verified 1D closes in a prioritized batch
(up to 80 stocks and 80 crypto markets per pass) through the same provider path as the chart, then
scans those bars. The Trading bot panel shows how many markets are verified, and scans use each
market as it verifies rather than waiting for the whole pass. Verified daily series are persisted
for 12 hours, so a reload does not re-download that batch. The store keeps the newest 80 series
and re-fetches older ones when needed. Broker-routed
entries still require both verified bars and a streaming live quote, so snapshot-only markets stay
blocked; paper trading and manual orders are not affected by that automation gate.

Bot position sizes use a configurable equity-risk budget at the stop distance, with size reduced
when recent price movement implies a wider risk distance and always capped by cash and the
allocation limit. An asset-class exposure cap blocks bot entries and approved bot proposals that
would exceed the configured concentration limit. These controls limit modeled exposure; gaps,
slippage, venue behavior and other risks can still produce larger losses.

Backtests use the selected market's verified close series when one is available, and fall back to
a synthetic tape when it is not. Walk-forward fits exits on the first 70% of real bars and scores
the unseen last 30%. Estimated spread and slippage are configurable. Results are still
educational, not a prediction or a production historical-validation suite.

The strategy book also includes close-pivot support/resistance and ICT-style structure signals.
These are original, explainable rule-based approximations, not copied TradingView scripts. When
verified OHLC bars are available, the ICT rule uses wick sweeps and reclaims; without them it
falls back to a close-only proxy. Fair value gaps and order blocks are still not modelled, which
remains a strategy-depth gap rather than a market-data gap.

The Cloudflare Worker adds baseline content-security and browser security headers, and exposes
`/api/health` for uptime checks. If you deploy the `dist/` folder on another static host, configure
equivalent response headers there.

## Layout

| Area               | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Markets / chart    | Markets view holds the full watchlist, including any 1–6 letter ticker you add; the Desk chart uses a compact instrument selector, 5m–1M ranges with a stable 72-candle window, Vela candles/line, OHLC strip, thirteen studies, drawing rail, zoom, PNG and click-to-price. The chart also carries the live position entry line, stop/target lines and a P&L badge for the selected market                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Nexus rail         | Grouped left navigation (Trading, Desk, Tools, Account) on desktop; compact bottom dock on phones                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Trade setup        | Market and limit orders, venue selector, open position                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Current trades     | Account, positions, grouped open-trade charts by asset class, equity curve, working orders, activity                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Bot & backtest     | Ten strategies with per-strategy risk, stop and target; verified-bar hydration, real-bar backtests, walk-forward fitting, sweep and apply, plus one-click execution of the tested or fitted model on the paper ledger                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Agent desk         | Five independent mandates (research, design, risk, sentiment, execution) review every bot proposal and manual entry; a reject blocks buy approval, while a risk-reducing exit can still proceed. The desk also proposes the stop and target for every trade, and those levels are locked onto the position when it opens. Auto desk launch scans every enabled market or one named market, ranks the strongest long setups, labels verified versus simulated bars, divides the allocation budget across the configured position slots, and prepares a batch up to the risk governor's trade cap. Execute the unanimous batch on the paper ledger or routed venue, queue it for approval, or execute the green legs while queueing the reviewed remainder in one click; after a clean fill the bot keeps scanning market-fit for the remaining slots. A venue order that is accepted without a confirmed fill, or whose outcome is unknown, stops auto scanning until you reconcile the venue. Auto execution only fires when all five agents approve, and an active graduation gate links straight to Setup. Agent mandates are editable in Setup; TAURUS reads a real Yahoo headline feed through the Worker's `/api/news` proxy; and the Agents view keeps a per-agent accountability ledger of approvals, fills, wins and exits, filterable by market and regime. Click any agent or ask the whole desk a market question and get a live read from price, model risk and quote context |
| Broker connections | Local venue list, keys, connection test, routing; Setup also offers optional opt-in server snapshots keyed by a local sync secret (broker keys are never uploaded)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Scripts            | Chart-derived plans, plain-English instructions and the optional PyneCore strategy lab                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

## Billing backend and launch

Billing starts in `mock` mode and never charges a card. To take live payments, set
`VITE_BILLING_PROVIDER` and the matching Paddle or Paystack public IDs, then create the
Cloudflare D1 database and deploy the billing Worker:

```bash
npx wrangler d1 create kestrel
npx wrangler d1 execute kestrel --remote --file billing/schema.sql --config billing/wrangler.toml
npx wrangler deploy --config billing/wrangler.toml
npm run build
npx wrangler deploy --config deploy/deploy.json
```

`deploy/deploy.json` binds the app Worker to `kestrel-billing` as `BILLING`, so
`/api/billing/*` stays same-origin without a custom route or CORS setup.

The signed webhook is the durable entitlement source. The claim endpoint verifies a completed
transaction directly with the provider so a paying customer does not wait for webhook delivery.
The browser only claims when the provider returns a checkout reference; a bare
`?billing=success` return never grants a plan by itself. The Worker is the only writer to D1; the
browser never reads the billing tables. A live plan is canceled through the provider portal or
support, not by a local button; the local cancel control is only for test-mode plans. See
[docs/launch.md](docs/launch.md) for the full env list, provider webhook URLs, smoke tests,
Cloudflare WAF/TLS/token settings, and rollback steps.

## Notes

- Fonts load from Google Fonts; offline the terminal falls back to system fonts.
- Crypto, metals and FX use public live feeds; every NYSE listing is quoted from Nasdaq's public
  screener and daily bars come from NYSE; energy uses a real delayed Yahoo snapshot. Any market
  without a provider quote falls back to a simulated tape, clearly labelled. The session badge
  follows New York market hours, NYSE holidays and the common 13:00 ET half-days. Nothing here is
  investment advice.
- [Nexus merge and five-agent review](docs/nexus-merge.md): visual mapping, mandate rules,
  execution gate and the remaining roadmap.
- [NYSE market data](docs/nyse-data.md): endpoint, proxy, range coverage and fallback rules.
- [PyneCore integration](docs/pynecore-integration.md): PyneCore is Apache-2.0 Python, not browser
  code. The optional local sidecar in `services/pynecore/` runs reviewed strategies against the
  selected chart's OHLCV bars; the app remains fully usable when it is offline.

### Optional PyneCore sidecar

The Scripts view shows a PyneCore panel when the sidecar is reachable. Start it separately:

```bash
python3 -m venv .venv
.venv/bin/pip install -r services/pynecore/requirements.txt
.venv/bin/python services/pynecore/server.py
```

It binds to `127.0.0.1:8765` and executes only the strategy files in
`services/pynecore/strategies/`. Point the app at another address with `VITE_PYNECORE_URL`; see
`services/pynecore/README.md` for the API, CORS allowlist and security notes.
