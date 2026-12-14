# PyneCore integration assessment

Repository: <https://github.com/PyneSys/pynecore>

Reviewed revision: the shallow clone used for this assessment, package `pynesys-pynecore`
version `6.17.1`.

## Verdict

PyneCore is a credible strategy runtime, but it cannot be embedded in the Kestrel browser bundle.
It is a Python 3.11+ package with an import hook, AST transforms, a bar-by-bar runner and a
Pine-compatible strategy simulator. The app is React + TypeScript served as static files and
wrapped by Capacitor, so there is no Python interpreter in the browser, the Android WebView or
the Cloudflare Worker.

It can be incorporated as an **optional Python sidecar**:

```text
React/Vite app ──HTTPS/JSON──> PyneCore sidecar ──> ScriptRunner ──> metrics/trades/curve
       │                              │
       └── existing browser feeds      └── Docker/Fly/Render/VM
```

That is a good fit for curated backtests and strategy validation. It is not a drop-in replacement
for the existing TypeScript bot, which still has to run in the browser for paper trading.

## Implemented in this branch

The recommended sidecar now exists:

- `services/pynecore/server.py` — loopback-only HTTP service with `/health`, `/strategies` and
  `POST /run`; only registry files in `services/pynecore/strategies/` can execute.
- `services/pynecore/strategies/` — `sma_cross.py` and `rsi_reversal.py` use real PyneCore
  `input.int` declarations and `ScriptRunner`.
- `src/pynecore.ts` — browser client with abort/timeout handling and `VITE_PYNECORE_URL`.
- `src/components/PynecorePanel.tsx` — Scripts-view panel showing sidecar status, closed trades
  and metrics; disabled without verified bars or a reachable sidecar.
- `services/pynecore/test_server.py` — runs the real `ScriptRunner` over deterministic bars.

The current contract accepts `timeframe` values used by Kestrel (`5m`, `1h`, `4h`, `1D`, `1W`)
and maps them to PyneCore `SymInfo.period` values. It returns closed trades and summary metrics,
not a full equity curve. The TypeScript replay remains the default; the sidecar is optional.

## What PyneCore gives us

- Pine Script v1–v6 semantics in Python: `Series`, `Persistent`, `na`, bar-by-bar execution.
- A Pine-compatible strategy simulator (`strategy.entry`, `strategy.exit`, commission, slippage,
  pyramiding, spread modes).
- A programmatic `ScriptRunner` API that accepts an iterable of OHLCV bars and a `SymInfo`, and
  yields plots and closed trades per bar.
- `calculate_strategy_statistics` / strategy CSV output for metrics.
- CLI (`pyne run`, `pyne data download`) and optional CCXT provider.
- Apache-2.0 license; core has no mandatory dependencies.
- Pine source conversion is a separate paid service (PyneComp / API key). Compiled `.py` Pyne
  code runs without that service.

## Integration options

### 1. Sidecar service (recommended)

Add a small Python service in `services/pynecore/`:

- `POST /v1/backtest` with `{symbol, timeframe, bars, strategy, settings}`.
- Validate bars (finite, positive, ordered, capped at e.g. 5,000).
- Map `strategy` to an **allowlisted** `.py` file; never accept a path or source code from the
  request.
- Run `ScriptRunner` with a constructed `SymInfo` and return JSON:
  `{metrics, trades, curve, engine: "pynecore", version}`.
- Add `GET /health` and an optional API token.

Kestrel side:

- Add `VITE_PYNECORE_URL` (empty by default; no secret in the bundle).
- Add `src/pynecoreClient.ts` with HTTPS-only validation, timeout and abort support.
- In `BacktestPanel`, show an engine selector only when the URL is configured. Keep the local
  TypeScript replay as the default and the offline fallback.
- Label results with the engine and the data source; never present sidecar output as live.

Deployment: a small container with `pynesys-pynecore[cli]`, a read-only strategy directory,
CPU/memory limits, a request timeout and no outbound network unless a provider is explicitly
enabled. CORS should allow only the Kestrel origin(s). The service must not receive broker keys.

### 2. Offline batch (lowest risk)

Run PyneCore in CI or a local job over exported/real bars, write JSON results into
`public/research/`, and let the app read those static files. This gives reproducible strategy
reports without a runtime service. It does not support ad-hoc user backtests.

### 3. Direct browser embedding (not viable)

Pyodide could run Python in the browser, but PyneCore's import hook, Cython/Rust native extensions,
filesystem workdir and CLI assumptions make this fragile and much heavier than the current Vela
bundle. It also breaks the offline/mobile simplicity of the app. Do not take this route without a
separate proof of concept.

## Mapping Kestrel strategies

Kestrel's ten strategies are original TypeScript rule implementations. PyneCore does not execute
them. A sidecar needs one Pyne file per allowlisted strategy, for example:

```python
"""
@pyne
"""
from pynecore.lib import script, close, ta, strategy

@script.strategy("Momentum", initial_capital=100000, commission_value=0.05)
def main(fast: int = 12, slow: int = 48, edge: float = 0.15):
    fast_ma = ta.sma(close, fast)
    slow_ma = ta.sma(close, slow)
    spread = (fast_ma - slow_ma) / slow_ma * 100
    if ta.crossover(fast_ma, slow_ma) and spread > edge:
        strategy.entry("Long", strategy.long)
    if ta.crossunder(fast_ma, slow_ma):
        strategy.close("Long")
```

Start with two or three strategies, compare their PyneCore results with the TypeScript replay on
the same bars, and only then expand the allowlist. Do not silently substitute one engine's result
for the other.

## Licensing and attribution

PyneCore is Apache-2.0. Keep the `LICENSE` and `NOTICE` files with any sidecar distribution and
mention PyneCore in the service documentation. The Kestrel app itself does not need to change its
license merely because it calls an Apache-2.0 service over HTTP, but the sidecar distribution must
comply with Apache-2.0.

## Risks and limits

- Extra runtime and deployment surface; the app is currently backend-free.
- Strategy drift: TypeScript and Pyne versions can diverge. Pin the PyneCore version and test both
  engines on the same fixture bars.
- Data semantics: PyneCore expects `SymInfo` (tick size, timezone, sessions) and OHLCV. Yahoo
  snapshots and 5-minute bars are not a substitute for a venue's own historical feed.
- Security: never execute arbitrary user-supplied Python; allowlist files, cap input size, run in
  a sandbox/container with a timeout, and keep broker credentials out of the service.
- Latency and cost: a sidecar adds a network hop and a Python process; cache results by
  symbol/timeframe/bar-hash/settings.
- Mobile/offline: the Capacitor build cannot use the sidecar while offline; keep the local replay.

## Next steps

The sidecar and client are implemented. The next useful increments are:

1. Add a fixture test that compares a PyneCore result with the TypeScript replay on the same bars.
2. Return an equity curve and per-bar plots so the Scripts panel can chart the sidecar result.
3. Add a request timeout/process isolation layer if the sidecar is ever exposed beyond loopback.
4. Expand the registry only after each strategy is reviewed and reconciled with its TypeScript
   counterpart.
