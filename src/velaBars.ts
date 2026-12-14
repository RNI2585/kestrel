import type { OHLCV } from '@luxalgo/vela'
import { CHART_RANGES, type ChartRangeId } from './chartPrefs'

/** The wall-clock span each chart range represents. */
export const RANGE_MS: Record<string, number> = Object.fromEntries(
  CHART_RANGES.map((range) => [range.id, range.ms]),
)

/** Number of candles kept in view so the body width is stable across ranges. */
export const CHART_VISIBLE_BARS = 72

/** Vela timeframe label for a chart range. */
export function timeframeForRange(range: ChartRangeId | string): string {
  return CHART_RANGES.find((item) => item.id === range)?.timeframe ?? '1D'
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

  const count = Math.min(CHART_VISIBLE_BARS, clean.length)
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

/** The last `count` bars, used as Vela's visible range so candle bodies keep one width. */
export function visibleBarRange(
  bars: readonly OHLCV[],
  count = CHART_VISIBLE_BARS,
): { from: number; to: number } | null {
  if (bars.length < 2) return null
  const from = bars[Math.max(0, bars.length - count)].time
  const to = bars[bars.length - 1].time
  return to > from ? { from, to } : null
}

/** Count loaded bars inside a saved viewport; used to reject pre-fixed-width views. */
export function countBarsInRange(
  bars: readonly OHLCV[],
  range: { from: number; to: number },
): number {
  return bars.filter((bar) => bar.time >= range.from && bar.time <= range.to).length
}
