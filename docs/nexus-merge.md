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
| TAURUS   | Sentiment    | Price is already stretched against the entry                     |
| MERIDIAN | Execution    | The order size or price is not executable                        |

`approve` and `revise` are advisory. A single `reject` is a hard stop. A
proposal with fewer than five opinions is also blocked, so a partial review can
never slip through.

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

The Agent desk can prepare a trade without waiting for a bot scan. `Auto desk
launch` takes a market symbol, scores every strategy that covers its asset class
with `rankStrategyCandidates`, and uses the best current long signal. The setup
is sized from the strategy risk profile, given agent stop/target levels, and
reviewed by all five agents. `Execute on auto desk` places the trade through the
paper or routed venue, arms the winning model and starts the bot in auto mode;
`Queue for approval` puts the same reviewed setup in the proposal inbox instead.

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
  target, R:R and all five opinions. **Approve** is disabled after a reject.
- Auto mode: `reviewedIntents` drops any intent that is incomplete or rejected
  and writes a `block` audit event. The remaining intents go to the paper ledger
  or the routed broker exactly as before.
- Manual entries: the order ticket runs the same five-agent review using the
  armed strategy's stop and target. A reject blocks the fill and the opinions
  stay visible in the ticket. In fixed mode the armed model wins over the
  market-fit suggestion; in market-fit mode the selected fit model wins. That
  same model supplies the position exits. Risk-reducing sells remain exits and
  are not gated.
- The review is deterministic and independent of the bot's own signal. It does
  not call an external model, so it works offline and its output is testable. Each
  review also checks the proposal against the strategy's risk profile: class
  coverage, stop distance and reward-to-risk must match the armed model, and a
  risk budget above the 3% desk ceiling is rejected.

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

## Remaining gaps and suggested next steps

1. **Real sentiment input.** TAURUS currently reads price stretch and position
   context. A news/headline or social feed would make the mandate genuinely
   independent of the tape.
2. **Agent performance history.** Persist each opinion with the eventual fill
   result, then show per-agent hit rate and calibration. This turns the desk
   into an accountability layer rather than a static checklist.
3. **Configurable mandates.** Expose risk budget, stretch threshold and
   execution limits in Setup instead of hard-coding them in `agents.ts`.
4. **Chart structure overlays.** The reference chart shows CHoCH, BOS, liquidity
   sweeps and order blocks. Kestrel's ICT strategy reads wicks, but the chart
   does not yet draw those events.
5. **Live stock data.** US stocks now use NYSE snapshots and daily bars; intraday
   stock ranges still fall back to Yahoo because the public NYSE endpoint has no
   intraday series. A licensed intraday feed or a user-supplied bridge is still
   required for exchange-native intraday bars. FX and energy also use delayed
   snapshots.
6. **Broker reconciliation.** Accepted and partial broker orders are logged but
   not polled or cancelled. A reconciliation pass would close that operational
   gap.
7. **Cloud accounts.** Kestrel is deliberately local-first. Nexus uses Supabase
   auth and storage; adding optional sync needs a backend, conflict handling and
   a clear privacy story before it belongs in this build.
8. **Nexus sidebar layout.** Implemented as a grouped desktop rail (Trading,
   Desk, Tools, Account); the bottom dock is now the phone shortcut. The full
   watchlist lives in **Markets** so the Desk chart keeps the full width; the
   compact instrument selector stays on the chart. Keep both paths when adding a
   view.
