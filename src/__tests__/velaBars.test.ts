import { describe, expect, it } from 'vitest'
import {
  barsFromSeries,
  CHART_VISIBLE_BARS,
  countBarsInRange,
  RANGE_MS,
  timeframeForRange,
  visibleBarRange,
} from '../velaBars'

const series = Array.from({ length: 288 }, (_, i) => 100 + Math.sin(i / 9) * 4)

describe('Vela bar conversion', () => {
  it('maps every line sample to a flat OHLCV bar with ascending times', () => {
    const now = Date.UTC(2026, 11, 13, 12)
    const bars = barsFromSeries(series, '1D', 'line', now)

    expect(bars).toHaveLength(series.length)
    expect(bars[0].open).toBe(series[0])
    expect(bars[0].high).toBe(series[0])
    expect(bars[0].low).toBe(series[0])
    expect(bars[0].close).toBe(series[0])
    expect(bars[0].time).toBeLessThan(bars[bars.length - 1].time)
    expect(bars[bars.length - 1].time).toBeLessThanOrEqual(now)
    expect(bars[bars.length - 1].time).toBeGreaterThan(now - 5 * 60 * 1000)
  })

  it('groups candle mode into 72 valid OHLC bars', () => {
    const bars = barsFromSeries(series, '1D', 'candles', Date.UTC(2026, 11, 13, 12))

    expect(bars).toHaveLength(72)
    for (const bar of bars) {
      expect(bar.high).toBeGreaterThanOrEqual(Math.max(bar.open, bar.close))
      expect(bar.low).toBeLessThanOrEqual(Math.min(bar.open, bar.close))
    }
    expect(bars[0].time).toBeLessThan(bars[bars.length - 1].time)
  })

  it('frames the same number of bars regardless of how many are loaded', () => {
    const now = Date.UTC(2026, 11, 13, 12)
    const long = barsFromSeries(series, '1M', 'line', now)
    const short = barsFromSeries(series.slice(0, 80), '5m', 'line', now)
    const longRange = visibleBarRange(long)
    const shortRange = visibleBarRange(short)

    expect(longRange).not.toBeNull()
    expect(shortRange).not.toBeNull()
    expect(countBarsInRange(long, longRange!)).toBe(CHART_VISIBLE_BARS)
    expect(countBarsInRange(short, shortRange!)).toBe(CHART_VISIBLE_BARS)
  })

  it('ignores a viewport that frames only a handful of bars', () => {
    const now = Date.UTC(2026, 11, 13, 12)
    const bars = barsFromSeries(series, '1D', 'line', now)
    const giant = { from: bars[bars.length - 5].time, to: bars[bars.length - 1].time }
    expect(countBarsInRange(bars, giant)).toBe(5)
  })

  it('uses the timeframe that matches each range', () => {
    expect(timeframeForRange('5m')).toBe('5m')
    expect(timeframeForRange('15m')).toBe('15m')
    expect(timeframeForRange('1H')).toBe('1h')
    expect(timeframeForRange('4H')).toBe('4h')
    expect(timeframeForRange('1D')).toBe('1D')
    expect(timeframeForRange('1W')).toBe('1W')
    expect(timeframeForRange('1M')).toBe('1M')
    expect(RANGE_MS['1M']).toBe(30 * 24 * 60 * 60 * 1000)
  })
})
