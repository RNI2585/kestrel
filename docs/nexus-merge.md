# Nexus merge and five-agent review

Kestrel now carries the Nexus desk's visual language and its independent review
model, while keeping Kestrel's paper ledger, market feeds and broker bridge.

## Visual merge

- Near-black canvas, green accent, rounded panels and horizontal section tabs
  follow Nexus; phones keep a compact bottom dock.
- Inter is the display face; IBM Plex Mono carries prices and audit text.
- The Overview view mirrors the Nexus dashboard: net P&L, win rate, total
  trades, average P&L, an equity curve and recent fills.
- The Vela chart opens in candle mode with the drawing rail visible, a compact
  OHLC strip, and the same near-black/green grid treatment as the rest of the desk.
- The watchlist, chart, ticket, proposals and new Agent desk share the same card
  and border tokens instead of layering a second unrelated theme.
- `src/nexus-theme.css` is the current skin and loads after `src/styles.css`.

## Five mandates

Every bot proposal and manual entry is attached to five deterministic opinions
before it can be approved, auto-executed or filled:

| Agent    | Mandate      | Rejects when                                                     |
| -------- | ------------ | ---------------------------------------------------------------- |
| ATLAS    | Research     | The instrument or thesis context is missing                      |
| VOLT     | Trade design | Entry, stop or target geometry is invalid                        |
| DELTA    | Risk         | There is no stop, or the worst-case loss exceeds the desk budget |
| TAURUS   | Sentiment    | Price is stretched against a range entry                         |
| MERIDIAN | Execution    | The order size or price is not executable                        |

`approve` and `revise` are advisory. A single `reject` is a hard stop for an
entry. A risk-reducing sell is an exit, not a new entry, so it can still proceed
after an entry review rejects it. A proposal with fewer than five opinions is
blocked as an entry, so a partial review can never slip through.

## Agent-proposed exits

`proposeExitLevels` gives every trade a desk stop and target. It starts from the
armed strategy's risk profile, widens the stop toward recent structure and bar
noise, caps it inside the desk limit, and enforces a minimum reward-to-risk.
The order ticket previews those levels before submission. Manual fills, script
orders, approved bot proposals and auto-executed bot intents carry the levels
with the fill, and `syncExits` locks them onto the position instead of
recomputing from whatever risk profile is armed later.

## Auto execution and grouped trade charts

Auto execution is unanimous: the bot may scan many instruments, but an intent
only reaches the paper ledger or broker when all five agents approve it. A
split desk logs the block and leaves the setup for approval instead.

Open trades are charted by asset class in the Trades view. One instrument gets
its own chart; several instruments of the same class share one performance
chart with one line per symbol. Clicking a legend row selects that symbol in
the Desk chart.

## Chart trade overlay

The Desk chart reads the selected market's open holding and adds its entry
price as a blue line alongside the existing stop and target lines. A compact
`ChartTradeBadge` in the chart legend shows side, units, entry, live P&L and the
attached stop/target, so the chart and position card agree without switching
views.

## Auto desk launch

The Agent desk can prepare one trade or a whole desk without waiting for a bot
scan. Leave **Market** blank to scan every enabled instrument, or name one
market; set **Trades** to the requested batch size. `prepareDeskBatch` runs one
broad scan over the universe, reuses those rows for ranking, then backtests the
strongest rows and keeps the best long setup per market. Verified histories are
tried first; when live bars are not ready, the scan falls back to the simulated
tape so a paper desk can still prepare trades. With real-data mode on, that
fallback is disabled: the desk requires verified bars, an open session and a
provider quote, and it never prepares an entry in a closed asset class. Each
setup card labels the tape it used as **Verified bars** or **Simulated bars**.
`buildDeskProposal` sizes each leg from the strategy risk profile, divides the
allocation budget across the configured position slots, and gives every setup
agent stop/target levels and all five reviews.

While the batch is being prepared the launch panel shows a live desk wire: the scan and ranking
phases, then all five agent cards with their verdicts and comments as each candidate is reviewed.
The panel stays visible after the batch is prepared so the operator can see why a setup was
cleared or revised.

TAURUS treats a trend-following entry at the top of the recent range as continuation rather than
an automatic late-entry revise, provided the day move is not already extreme. Range strategies at
the same stretch still get the revise warning. This keeps momentum and breakout setups executable
without weakening the hard risk and geometry checks.

On the paper ledger, MERIDIAN approves a simulated or snapshot tape because the paper fill is
local. A broker-routed batch still needs a streaming live quote; the risk governor's live-quote
gate remains authoritative for external orders.

The batch is capped by **Max open positions** and **Max entries a day** in Setup.
`Execute N on auto desk` fills every setup with five unanimous approvals through
the paper or routed venue, then arms market-fit auto scanning so the desk keeps
looking for more entries inside the same risk limits. `Execute N + queue M`
fills the unanimous setups and parks the reviewed remainder in the proposal
inbox in one action. `Queue N for approval` queues the reviewed setups that are
not blocked; a blocked setup is never parked, and a symbol already waiting in
the inbox is not queued twice. Preparation and execution both count accepted
venue orders that have not been booked locally yet, so a batch cannot fill past
the position or daily-entry caps. Unattended scans reserve the same way, so a
venue that accepts without confirming cannot let the next scan overfill the
desk. A batch that only partly fills still leaves the bot running; the next scan
can add more trades until the risk governor is full.

If a routed venue
accepts an order without confirming the fill, or the outcome cannot be
determined, that leg is not counted as filled and auto scanning stays off until
the operator reconciles the venue. An accepted exit also stays pending, which
blocks a second exit for the same symbol until the venue is checked. The pending
exit guard lives for the current app session; reconcile the venue before
reloading and retrying.

The operator-initiated batch is not the same as unattended trading: the armed
bot still has to satisfy the model graduation gate before it can add entries
without approval. When that gate is active, the launch section explains why and
links straight to Setup; the top risk banner carries the same message.

## Test lab execution

The Test lab backtest panel can start the tested model directly. `Execute paper`
copies the tested configuration into the bot, forces paper routing, starts
scanning and turns off approval mode; `Queue approval` starts the same model but
sends entries to the proposal inbox. When walk-forward has run, a second card
offers the fitted stop, target and risk instead of the saved setup. The desk
graduation and risk gates still apply.

## Sweep setups

The Scripts page can sweep stops, targets and risk levels for the chart plan.
Every row in the result table is selectable; choosing a row prepares that exact
setup and runs the five-agent review against its stop, target and risk. The
prepared card shows the entry, stop, target, size and all five opinions. A reject
disables **Place trade**. **Place trade** applies the selected levels to the plan
and runs the generated order steps; script and console orders are reviewed again
by the same five-agent gate before execution.

## Agent desk Q&A

Clicking an agent card or pipeline step selects it and shows a current read for
the selected market. The ask box accepts a market question and answers from that
agent's mandate: ATLAS reads trend and history, VOLT levels and R:R, DELTA size
and concentration, TAURUS stretch and range position, and MERIDIAN quote freshness
and routing. **Ask all five** puts the same question to the whole desk.

Answers are deterministic and offline. They use the selected instrument, the
armed strategy's risk profile, the portfolio, quote age and broker label. A
question can name another watchlist symbol, for example `What about JPM?`, and
the answer switches to that instrument while keeping the current model context.

## Execution gate

- Approval mode: the reviewed proposal appears in the inbox with its stop,
  target, R:R and all five opinions. **Approve** is disabled after a reject for
  buys; a risk-reducing sell stays approvable.
- Auto mode: `reviewedIntents` drops any buy intent that is incomplete or
  rejected and writes a `block` audit event. Sells bypass the entry review as
  exits. The remaining intents go to the paper ledger or the routed broker
  exactly as before.
- Manual entries: the order ticket runs the same five-agent review using the
  armed strategy's stop and target, then the same pre-trade risk governor used by
  the bot. A reject or a risk-blocked entry stops a buy, short or written option;
  sells and covers are exits and are not gated, and the opinions stay visible in
  the ticket. In fixed mode the armed model wins over the
  market-fit suggestion; in market-fit mode the selected fit model wins. That
  same model supplies the position exits. Risk-reducing sells remain exits and
  are not gated.
- The review is deterministic and independent of the bot's own signal. It does
  not call an external model, so it works offline and its output is testable. Each
  review also checks the proposal against the strategy's risk profile: class
  coverage, stop distance and reward-to-risk must match the armed model, and a
  risk budget above the 3% desk ceiling is rejected.

## Paper short and option mechanics

- Short and option entries use the same five-agent gate and exposure, position,
  entry-count and daily-loss governor as spot longs. A reject blocks the entry;
  closing buys and sells are exits and stay ungated.
- Limit orders are supported for spot shorts and paper options. The resting
  order carries the reviewed stop, target and `proposalId`, and the fill is
  booked by `applyShortOrder` or `applyOptionOrder`, not the spot ledger.
- Short exits invert the geometry: the stop sits above entry and the target
  below, and a trailing stop ratchets downward. `PositionExit.side` is persisted
  so a reload keeps the comparison correct.
- Option labels include the expiry date (`AAPL 200C 2026-01-16`) everywhere the
  contract is shown in orders, fills and positions. Strikes are canonicalized
  before they become ledger keys, so float noise cannot create duplicate books.
- Written options reserve margin against the higher of strike and underlying
  spot, and short spot/option maintenance margin is marked live in the Account
  panel. A margin call or negative cash is flagged there.
- The ticket and portfolio prefer a listed Yahoo option-chain mark (bid/ask midpoint, then last) when the contract matches the selected expiry; Black-Scholes remains the fallback when the chain is unavailable. The chain is proxied by the Worker because Yahoo blocks browser CORS. The ticket also lists provider expiries, uses provider IV for Greeks, and blocks orders with no market or a spread wider than 100%.
- Provider chains are requested only for stocks; metals, crypto, FX and energy options remain model-priced and say so in the ticket.
- The ticket shows delta, gamma, theta and vega. Long paper options can be
  exercised early at intrinsic value; deep out-of-the-money exercise is refused.
- Position cards offer close-half actions for long spot, short spot and option
  contracts with more than one unit.
- Expired paper options are cash-settled at intrinsic value before the next scan.
  A written option that expires in the money is forced flat even if the account
  cash would otherwise be insufficient, because the assignment cannot be avoided.
- Partial closes keep the remaining position's attached exit; only a full close
  removes it.

## Verification

```bash
npm run lint
npm test
npm run build
npm run test:e2e
E2E_PYNECORE=1 npm run test:e2e
```

The browser smoke test covers chart rendering, provider hydration, drawings,
alerts, viewport persistence, real-bar backtests, the PyneCore sidecar and the
mobile layout. Agent review logic and the disabled approval state are covered by
Vitest.

## Implemented follow-ups

The first three gaps from the original review are now closed:

- **Real sentiment input.** `src/sentiment.ts` loads Yahoo Finance headlines
  through the Worker's `/api/news` proxy. TAURUS uses the bounded score and the
  first headline in both the review and the market Q&A; when the feed is
  unavailable it falls back to a price-only read.
- **Agent performance history.** `src/agentHistory.ts` records each reviewed
  proposal once, settles it by `proposalId` when a fill or block arrives, marks
  filled buys to market after a minute, and shows per-agent approvals, fills,
  wins and hit rate in the Agents view.
- **Configurable mandates.** `src/mandates.ts` owns the defaults and bounds, and
  **Setup → Agent mandates** exposes the thresholds without touching
  `agents.ts`.

## Remaining gaps and suggested next steps

1. **Chart structure overlays.** The reference chart shows CHoCH, BOS, liquidity
   sweeps and order blocks. Kestrel's ICT strategy reads wicks, but the chart
   does not yet draw those events.
2. **Live stock data.** US stocks now use NYSE snapshots and daily bars; intraday
   stock ranges still fall back to Yahoo because the public NYSE endpoint has no
   intraday series. A licensed intraday feed or a user-supplied bridge is still
   required for exchange-native intraday bars. FX and energy also use delayed
   snapshots. Quote freshness now prefers a provider print timestamp when the
   feed reports one, and energy follows the NYMEX Sunday 18:00–Friday 17:00 ET
   futures calendar with a daily 17:00–18:00 break, exchange holidays and
   13:00 ET early closes. A key-less Yahoo pricing WebSocket now streams stock,
   energy and FX prints in front of the one-minute snapshot poller.
3. **Broker reconciliation.** Accepted and partial broker orders are logged but
   not polled or cancelled. A reconciliation pass would close that operational
   gap.
4. **Cloud accounts and local isolation.** Kestrel is deliberately local-first.
   The sign-in page has a local auth flow: email/password accounts with a PBKDF2
   hash, recovery-code password reset, remembered email, guest entry and an admin
   console with local roles. Google/Apple/GitHub OAuth is wired through public
   client IDs and an exchange endpoint, but stays on the local-profile fallback
   until that server exists. Local accounts currently share one paper desk,
   settings and billing state in the origin; sign-in controls access, not data
   isolation. Cross-device sync still needs a backend, conflict handling and a
   clear privacy story before it belongs in this build.
5. **Nexus section navigation.** Implemented as horizontal section tabs under
   the topbar; the bottom dock is the phone shortcut. The full watchlist lives
   in **Markets** so the Desk chart keeps the full width; the compact instrument
   selector stays on the chart. Keep both paths when adding a view.
