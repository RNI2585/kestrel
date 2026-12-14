import type { OHLCV } from '@luxalgo/vela'

/** The wall-clock span each chart range represents. */
export const RANGE_MS: Record<string, number> = {
  '1H': 60 * 60 * 1000,
  '1D': 24 * 60 * 60 * 1000,
  '1W': 7 * 24 * 60 * 60 * 1000,
}

/** Vela timeframe strings that match the sample cadence of each range. */
export function timeframeForRange(range: string): string {
  if (range === '1H') return '1m'
  if (range === '1W') return '30m'
  return '5m'
}

/**
 * The terminal records ticks rather than bars. Vela needs OHLCV bars, so line mode
 * maps each sample to a flat bar and candle mode groups samples into visual candles.
 * Times are anchored to the current interval boundary, which keeps the last bar
 * stable while live ticks update it.
 */
export function barsFromSeries(
  series: number[],
  range: string,
  mode: 'line' | 'candles',
  now = Date.now(),
): OHLCV[] {
  const clean = series.filter((value) => Number.isFinite(value))
  if (clean.length === 0) return []

  const span = RANGE_MS[range] ?? RANGE_MS['1D']
  const step = span / clean.length
  const end = Math.floor(now / step) * step
  const start = end - (clean.length - 1) * step

  if (mode === 'line') {
    return clean.map((value, index) => ({
      time: Math.round(start + index * step),
      open: value,
      high: value,
      low: value,
      close: value,
    }))
  }

  const count = Math.min(72, clean.length)
  const candleSpan = (clean.length - 1) * step
  return Array.from({ length: count }, (_, index) => {
    const from = Math.floor((index * clean.length) / count)
    const to = Math.max(from + 1, Math.floor(((index + 1) * clean.length) / count))
    const chunk = clean.slice(from, to)
    // The open is the previous sample so a one-sample bucket still has a body.
    const open = index === 0 ? chunk[0] : clean[from - 1]
    const close = chunk[chunk.length - 1]
    return {
      time: Math.round(start + (index / Math.max(1, count - 1)) * candleSpan),
      open,
      high: Math.max(open, close, ...chunk),
      low: Math.min(open, close, ...chunk),
      close,
    }
  })
}
