import type { OHLCV } from '@luxalgo/vela'
import { CHART_RANGES, type ChartRangeId } from './chartPrefs'
import { CRYPTO_SYMBOLS } from './market'

/**
 * Coinbase Exchange is the one historical candle feed that is both free and
 * CORS-open for a browser-only terminal. Stocks, metals, FX and energy have no
 * equivalent key-less source here, so those charts stay simulated.
 */
const GRANULARITY: Record<ChartRangeId, number> = {
  '5m': 60,
  '15m': 60,
  '1H': 300,
  '4H': 900,
  '1D': 3600,
  '1W': 21600,
  '1M': 86400,
}

export function isCryptoHistorySymbol(symbol: string): boolean {
  return CRYPTO_SYMBOLS.includes(symbol)
}

/** Coinbase returns newest-first rows: [time, low, high, open, close, volume]. */
export function parseCoinbaseCandles(raw: unknown): OHLCV[] {
  if (!Array.isArray(raw)) return []
  const bars: OHLCV[] = []
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 6) continue
    const [time, low, high, open, close, volume] = row
    if (
      !Number.isFinite(time) ||
      !Number.isFinite(low) ||
      !Number.isFinite(high) ||
      !Number.isFinite(open) ||
      !Number.isFinite(close) ||
      !Number.isFinite(volume) ||
      low <= 0 ||
      high <= 0 ||
      open <= 0 ||
      close <= 0
    ) {
      continue
    }
    bars.push({
      time: time * 1000,
      open,
      high: Math.max(high, open, close),
      low: Math.min(low, open, close),
      close,
      volume,
    })
  }
  return bars.sort((a, b) => a.time - b.time)
}

/** Fetches real Coinbase candles, or null when the symbol/range is not covered. */
export async function fetchCryptoCandles(
  symbol: string,
  range: ChartRangeId,
  signal?: AbortSignal,
  now = Date.now(),
): Promise<OHLCV[] | null> {
  if (!isCryptoHistorySymbol(symbol)) return null
  const window = CHART_RANGES.find((item) => item.id === range)
  const granularity = GRANULARITY[range]
  if (!window || !granularity) return null

  const historyMs = Math.max(window.ms, 300 * granularity * 1000)
  const start = new Date(now - historyMs).toISOString()
  const end = new Date(now).toISOString()
  const url =
    `https://api.exchange.coinbase.com/products/${symbol}-USD/candles` +
    `?granularity=${granularity}&start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`

  try {
    const response = await fetch(url, {
      signal,
      headers: { accept: 'application/json' },
      cache: 'no-store',
    })
    if (!response.ok) return null
    const bars = parseCoinbaseCandles(await response.json())
    return bars.length >= 2 ? bars : null
  } catch {
    return null
  }
}
