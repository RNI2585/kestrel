#!/usr/bin/env python3
"""Optional local PyneCore sidecar for Kestrel.

The browser cannot execute Python, so this service runs the reviewed strategies
in ``strategies/`` through PyneCore's ``ScriptRunner`` and returns closed trades
and summary metrics as JSON. It binds to loopback by default and only executes
files from its own strategy registry.

Run:
    python3 -m venv .venv
    .venv/bin/pip install -r services/pynecore/requirements.txt
    .venv/bin/python services/pynecore/server.py

The Kestrel client uses ``VITE_PYNECORE_URL`` (default http://127.0.0.1:8765).
"""
from __future__ import annotations

import json
import math
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

sys.dont_write_bytecode = True
os.environ.setdefault("PYNE_SAVE_SCRIPT_TOML", "0")

from pynecore.core.script_runner import ScriptRunner  # noqa: E402
from pynecore.core.syminfo import SymInfo  # noqa: E402
from pynecore.types.ohlcv import OHLCV  # noqa: E402

ROOT = Path(__file__).resolve().parent
MAX_BARS = 5000
MIN_BARS = 60
MAX_BODY_BYTES = 8_000_000
RUN_LOCK = threading.Lock()

STRATEGIES: dict[str, dict[str, Any]] = {
    "sma_cross": {
        "name": "SMA crossover",
        "description": "Long on a fast/slow SMA cross, close on the opposite cross.",
        "path": ROOT / "strategies" / "sma_cross.py",
        "inputs": {"fast": 9, "slow": 21},
    },
    "rsi_reversal": {
        "name": "RSI reversal",
        "description": "Buy an oversold RSI cross, close on an overbought cross.",
        "path": ROOT / "strategies" / "rsi_reversal.py",
        "inputs": {"length": 14, "oversold": 30, "overbought": 70},
    },
}

ALLOWED_ORIGINS = {
    origin.strip()
    for origin in os.getenv(
        "PYNE_ALLOWED_ORIGINS",
        "http://127.0.0.1:3000,http://localhost:3000,"
        "http://127.0.0.1:4173,http://localhost:4173,"
        "http://127.0.0.1:4180,http://localhost:4180,"
        "http://127.0.0.1:4181,http://localhost:4181,"
        "http://127.0.0.1:4182,http://localhost:4182,"
        "http://127.0.0.1:4183,http://localhost:4183,"
        "http://127.0.0.1:4184,http://localhost:4184,"
        "http://127.0.0.1:5173,http://localhost:5173",
    ).split(",")
    if origin.strip()
}


def _finite(value: Any) -> bool:
    return isinstance(value, (int, float)) and math.isfinite(float(value))


def _round(value: Any, digits: int = 8) -> float | None:
    return round(float(value), digits) if _finite(value) else None


TIMEFRAME_PERIOD = {
    "1m": "1",
    "5m": "5",
    "15m": "15",
    "30m": "30",
    "1h": "60",
    "2h": "120",
    "4h": "240",
    "1d": "1D",
    "1D": "1D",
    "1w": "1W",
    "1W": "1W",
}


def _period(timeframe: str) -> str:
    period = TIMEFRAME_PERIOD.get(timeframe)
    if period is None:
        raise ValueError(f"unsupported timeframe: {timeframe}")
    return period


def _syminfo(symbol: str, timeframe: str) -> SymInfo:
    crypto = symbol.upper() in {
        "BTC",
        "ETH",
        "SOL",
        "XRP",
        "ADA",
        "DOGE",
        "AVAX",
        "LINK",
        "DOT",
        "LTC",
        "BCH",
        "SUI",
    }
    fx = symbol.upper() in {"EURUSD", "USDJPY", "GBPUSD"}
    kind = "crypto" if crypto else "forex" if fx else "stock"
    return SymInfo(
        prefix="KESTREL",
        ticker=symbol,
        currency="USD",
        basecurrency=symbol,
        description=symbol,
        period=_period(timeframe),
        type=kind,
        mintick=0.0001,
        pricescale=10_000,
        minmove=1,
        pointvalue=1.0,
        mincontract=0.00001,
        timezone="UTC",
        volumetype="base",
        opening_hours=[],
        session_starts=[],
        session_ends=[],
    )


def _parse_bars(raw: Any) -> list[OHLCV]:
    if not isinstance(raw, list) or len(raw) < MIN_BARS:
        raise ValueError(f"bars must contain at least {MIN_BARS} candles")
    if len(raw) > MAX_BARS:
        raise ValueError(f"bars must contain at most {MAX_BARS} candles")

    bars: list[OHLCV] = []
    for row in raw:
        if not isinstance(row, dict):
            raise ValueError("each bar must be an object")
        timestamp = row.get("time", row.get("timestamp"))
        values = [row.get("open"), row.get("high"), row.get("low"), row.get("close")]
        volume = row.get("volume", 0)
        if not _finite(timestamp) or not all(_finite(value) for value in values):
            raise ValueError("each bar needs finite time/open/high/low/close")
        timestamp, open_, high, low, close = (float(value) for value in (timestamp, *values))
        if timestamp <= 0 or min(open_, high, low, close) <= 0:
            raise ValueError("bar prices and times must be positive")
        if high < low or high < max(open_, close) or low > min(open_, close):
            raise ValueError("bar high/low do not contain open/close")
        bars.append(
            OHLCV(
                timestamp=int(timestamp),
                open=open_,
                high=high,
                low=low,
                close=close,
                volume=float(volume) if _finite(volume) else 0.0,
            )
        )
    bars.sort(key=lambda bar: bar.timestamp)
    return bars


def _parse_overrides(raw: Any, label: str) -> dict[str, Any]:
    if raw is None:
        return {}
    if not isinstance(raw, dict):
        raise ValueError(f"{label} must be an object")
    out: dict[str, Any] = {}
    for key, value in raw.items():
        if not isinstance(key, str) or not key.isidentifier():
            raise ValueError(f"invalid {label} key")
        if not isinstance(value, (str, int, float, bool)) or (
            isinstance(value, float) and not math.isfinite(value)
        ):
            raise ValueError(f"{label}.{key} must be a primitive value")
        out[key] = value
    return out


def _trade_json(trade: Any) -> dict[str, Any]:
    return {
        "entryTime": int(trade.entry_time),
        "exitTime": int(trade.exit_time),
        "side": "long" if trade.size > 0 else "short",
        "qty": _round(abs(trade.init_size)),
        "entryPrice": _round(trade.entry_price),
        "exitPrice": _round(trade.exit_price),
        "profit": _round(trade.profit),
        "profitPct": _round(trade.profit_percent),
        "commission": _round(trade.commission),
        "maxDrawdown": _round(trade.cum_max_drawdown),
        "entryComment": trade.entry_comment or "",
        "exitComment": trade.exit_comment or "",
    }


def _metrics(trades: list[Any], initial_capital: float) -> dict[str, Any]:
    profits = [float(trade.profit) for trade in trades]
    wins = sum(1 for profit in profits if profit > 0)
    gross_profit = sum(profit for profit in profits if profit > 0)
    gross_loss = abs(sum(profit for profit in profits if profit < 0))
    net_profit = sum(profits)
    equity = initial_capital
    peak = initial_capital
    max_drawdown = 0.0
    for profit in profits:
        equity += profit
        peak = max(peak, equity)
        max_drawdown = max(max_drawdown, peak - equity)
    return {
        "trades": len(trades),
        "wins": wins,
        "losses": len(trades) - wins,
        "winRatePct": round((wins / len(trades)) * 100, 4) if trades else None,
        "grossProfit": round(gross_profit, 8),
        "grossLoss": round(gross_loss, 8),
        "netProfit": round(net_profit, 8),
        "profitFactor": round(gross_profit / gross_loss, 4) if gross_loss > 0 else None,
        "maxDrawdown": round(max_drawdown, 8),
        "initialCapital": round(initial_capital, 8),
        "finalEquity": round(initial_capital + net_profit, 8),
        "returnPct": round((net_profit / initial_capital) * 100, 4) if initial_capital else None,
    }


def run_strategy(
    strategy_id: str,
    bars: Any,
    *,
    symbol: str = "TEST",
    timeframe: str = "1D",
    inputs: Any = None,
    settings: Any = None,
) -> dict[str, Any]:
    """Run one registry strategy. Exposed for tests and the HTTP handler."""
    if strategy_id not in STRATEGIES:
        raise ValueError(f"unknown strategy: {strategy_id}")
    if not isinstance(symbol, str) or not symbol or len(symbol) > 20:
        raise ValueError("invalid symbol")
    if not isinstance(timeframe, str) or not timeframe or len(timeframe) > 10:
        raise ValueError("invalid timeframe")
    _period(timeframe)

    strategy = STRATEGIES[strategy_id]
    merged_inputs = {**strategy["inputs"], **_parse_overrides(inputs, "inputs")}
    merged_settings = _parse_overrides(settings, "settings")
    initial_capital = float(merged_settings.get("initial_capital", 10_000))

    runner = ScriptRunner(
        script_path=strategy["path"],
        ohlcv_iter=_parse_bars(bars),
        syminfo=_syminfo(symbol, timeframe),
        inputs=merged_inputs,
        settings=merged_settings or None,
    )
    trades: list[Any] = []
    with RUN_LOCK:
        for _candle, _plots, new_trades in runner.run_iter():
            trades.extend(new_trades)

    return {
        "ok": True,
        "strategy": strategy_id,
        "name": strategy["name"],
        "symbol": symbol,
        "timeframe": timeframe,
        "bars": len(bars),
        "inputs": merged_inputs,
        "settings": merged_settings,
        "metrics": _metrics(trades, initial_capital),
        "trades": [_trade_json(trade) for trade in trades],
    }


class Handler(BaseHTTPRequestHandler):
    server_version = "KestrelPyneCore/1.0"

    def _cors(self) -> None:
        origin = self.headers.get("Origin")
        if origin and origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "content-type")

    def _send_json(self, status: int, payload: Any) -> None:
        body = json.dumps(payload, allow_nan=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self._cors()
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> Any:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            raise ValueError("empty request body")
        if length > MAX_BODY_BYTES:
            raise ValueError("request body is too large")
        return json.loads(self.rfile.read(length))

    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(204)
        self._cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        path = urlparse(self.path).path
        if path == "/health":
            self._send_json(
                200,
                {
                    "ok": True,
                    "service": "kestrel-pynecore",
                    "strategies": len(STRATEGIES),
                    "maxBars": MAX_BARS,
                },
            )
            return
        if path == "/strategies":
            self._send_json(
                200,
                {
                    "ok": True,
                    "strategies": [
                        {
                            "id": key,
                            "name": value["name"],
                            "description": value["description"],
                            "inputs": value["inputs"],
                        }
                        for key, value in STRATEGIES.items()
                    ],
                },
            )
            return
        self._send_json(404, {"ok": False, "error": "not found"})

    def do_POST(self) -> None:  # noqa: N802
        if urlparse(self.path).path != "/run":
            self._send_json(404, {"ok": False, "error": "not found"})
            return
        try:
            body = self._read_json()
            if not isinstance(body, dict):
                raise ValueError("body must be an object")
            result = run_strategy(
                str(body.get("strategy", "")),
                body.get("bars"),
                symbol=str(body.get("symbol", "TEST")),
                timeframe=str(body.get("timeframe", "1D")),
                inputs=body.get("inputs"),
                settings=body.get("settings"),
            )
            self._send_json(200, result)
        except ValueError as exc:
            self._send_json(400, {"ok": False, "error": str(exc)})
        except Exception as exc:  # noqa: BLE001 - report script failures to the client
            self._send_json(500, {"ok": False, "error": str(exc)})

    def log_message(self, fmt: str, *args: Any) -> None:
        if os.getenv("PYNE_DEBUG"):
            super().log_message(fmt, *args)


def main() -> None:
    host = os.getenv("PYNE_HOST", "127.0.0.1")
    port = int(os.getenv("PYNE_PORT", "8765"))
    server = ThreadingHTTPServer((host, port), Handler)
    server.daemon_threads = True
    print(f"Kestrel PyneCore sidecar listening on http://{host}:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
