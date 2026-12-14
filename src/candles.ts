export interface Candle {
  open: number
  high: number
  low: number
  close: number
  /** First and last source sample in the bucket. */
  from: number
  to: number
}

/**
 * Groups a price series into evenly sized OHLC buckets. The terminal records
 * ticks rather than bars, so a candle is a visual summary of consecutive
 * samples, not a claim that a provider supplied open/high/low/close bars.
 */
export function candlesFromSeries(series: number[], target = 48): Candle[] {
  const clean = series.filter((value) => Number.isFinite(value))
  if (clean.length === 0) return []

  const count = Math.max(1, Math.min(Math.floor(target), clean.length))
  const candles: Candle[] = []

  for (let i = 0; i < count; i += 1) {
    const from = Math.floor((i * clean.length) / count)
    const to = Math.max(from + 1, Math.floor(((i + 1) * clean.length) / count))
    const chunk = clean.slice(from, to)
    if (chunk.length === 0) continue
    candles.push({
      open: chunk[0],
      high: Math.max(...chunk),
      low: Math.min(...chunk),
      close: chunk[chunk.length - 1],
      from,
      to: to - 1,
    })
  }

  return candles
}
