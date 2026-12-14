# NYSE market data

Kestrel treats NYSE as the source of truth for US stock quotes and daily history. The public
NYSE endpoint is read through a same-origin proxy so the browser never depends on a CORS header
from `nyse.com`.

## Endpoint and proxy

- Upstream: `https://www.nyse.com/api/quotes?symbol=JPM`
- Same-origin proxy: `GET /api/nyse?symbol=JPM`
- Optional override: `VITE_NYSE_PROXY` points the client at another proxy.
- Symbols are validated as 1–10 uppercase letters, digits, dots or dashes; class shares such as
  `BRK.A` are accepted.
- The Vite dev/preview server and `deploy/worker.js` implement the same contract.
- Responses are cached briefly by the proxy; the client uses `cache: no-store` so a new snapshot
  reaches the desk promptly.
- Quote polling adds `compact=1`. The proxy keeps only the `quote` block and the last two daily
  bars, cutting each response from roughly 600 KB to under 1 KB. History requests omit it.
- The full NYSE catalog is quoted from Nasdaq's public screener through `/api/feed?provider=nasdaq`.
  The per-symbol NYSE endpoint remains the fallback for the small built-in stock list.
- `/api/feed?provider=kraken` serves Kraken asset pairs and batched tickers; Coinbase is called
  directly because it sends CORS headers.
- Requests time out after 9 seconds. A failed stock is counted in the feed badge and keeps the
  previous price; it never becomes a fake live quote.

The response has a `quote` block (last, previous close, exchange, volume and related fields) and
a `quoteHistory.historyList` array of daily OHLC rows.

## Range coverage

| Range               | Stock source            | Why                                                           |
| ------------------- | ----------------------- | ------------------------------------------------------------- |
| 5m, 15m, 1H, 4H, 1D | Yahoo intraday fallback | NYSE's public endpoint does not publish intraday bars.        |
| 1W, 1M              | NYSE daily bars         | Uses the consolidated daily history and keeps up to 400 bars. |

The chart and feed badge label the result explicitly: `NYSE daily`, `NYSE (NYSE)`, or
`Yahoo Finance candles`. The bot's verified-history pass uses the same provider path, so stock
daily series prefer NYSE and any Yahoo fallback keeps its own source label.

## Quote merge rules

- The live poller fetches every stock snapshot in parallel and applies only successful parses.
- A NYSE snapshot may replace a simulated price or an older snapshot, but it never replaces a
  streaming quote from a user bridge.
- Snapshots are still snapshots: they do not satisfy the broker-routing live-quote gate.
- When NYSE is unavailable, the simulated tape remains visible and the feed badge reports the
  missed stock count.

## Stock universe

The **Markets** view starts with NYSE-listed stocks so the source and the instrument agree: JPM,
XOM, IBM, DIS and BA. Use **+ Add** in the watchlist header to append any 1–6 letter US ticker;
the symbol is validated, saved locally, and then uses the same NYSE quote and history path. On first
load sparklines are hydrated from NYSE daily bars and persisted, so the watchlist does not keep a
simulated shape next to a real quote. Other asset classes keep their existing providers
(Coinbase/Kraken for crypto, gold-api for metals, open.er-api for FX, Yahoo for energy).

## Sessions and half-days

The session badge evaluates the New York clock, including DST, the standard NYSE holidays and the
13:00 ET early closes used by the day after Thanksgiving, Christmas Eve and July 3. Unscheduled
closures still need a provider notice; intraday stock bars remain on the Yahoo fallback because
the public NYSE endpoint has no intraday series.
