# Kestrel PyneCore sidecar

PyneCore is a Python runtime for Pine Script, so it cannot run inside the
browser bundle. This optional sidecar lets the Kestrel Scripts view execute the
reviewed strategies in `strategies/` against the selected chart's OHLCV bars.

The service is loopback-only by default, executes only files from its own
registry, and never receives broker credentials. The browser sends bars,
symbol metadata, and input overrides; it cannot send arbitrary Python source.

## Run it

```bash
python3 -m venv .venv
.venv/bin/pip install -r services/pynecore/requirements.txt
.venv/bin/python services/pynecore/server.py
```

The default address is `http://127.0.0.1:8765`. Point the app elsewhere with
`VITE_PYNECORE_URL`, for example:

```bash
VITE_PYNECORE_URL=http://127.0.0.1:8765 npm run dev
```

If the app runs on another origin, add it to `PYNE_ALLOWED_ORIGINS` (comma
separated). `PYNE_HOST` and `PYNE_PORT` change the bind address.

## API

- `GET /health` — service status and strategy count.
- `GET /strategies` — registry entries and their default inputs.
- `POST /run` — `{strategy, bars, symbol, timeframe, inputs, settings}`.
  `bars` is an ascending array of `{time, open, high, low, close, volume}` with
  at least 60 and at most 5000 candles. The response contains closed trades and
  summary metrics.

The browser panel disables the run button when the selected chart has fewer than
60 verified bars or when the sidecar is not reachable.

## Test

```bash
.venv/bin/python -m unittest discover -s services/pynecore -p 'test_*.py'
```

The test runs a real `ScriptRunner` over deterministic bars; it does not mock
PyneCore.

## Security notes

- Keep the service on `127.0.0.1`; do not expose it to a network.
- Only registry strategies are executable. Adding a strategy is a code change
  and should be reviewed like any other server-side code.
- `PYNE_SAVE_SCRIPT_TOML=0` is set by the server so runs do not write generated
  `.toml` files into the repository.
