import { describe, expect, it } from 'vitest'
import { applyVerifiedHistory, validBars } from '../verifiedHistory'
import type { Instrument } from '../market'

function bars(count = 70) {
  return Array.from({ length: count }, (_, index) => {
    const time = Date.UTC(2026, 0, 1) + index * 300_000
    const close = 100 + index * 0.1
    return { time, open: close - 0.2, high: close + 0.4, low: close - 0.5, close }
  })
}

function instrument(overrides: Partial<Instrument> = {}): Instrument {
  return {
    symbol: 'AAPL',
    name: 'Apple',
    cls: 'Stocks',
    dp: 2,
    price: 120,
    prevClose: 119,
    history: Array.from({ length: 400 }, () => 120),
    vol: 0.001,
    base: 120,
    historyVerified: false,
    ...overrides,
  }
}

describe('verified history', () => {
  it('rejects short, non-finite and unordered bars', () => {
    expect(validBars(bars(10))).toBe(false)
    expect(validBars([{ ...bars()[0], close: Number.NaN }, ...bars().slice(1)])).toBe(false)
    const unordered = bars()
    unordered[10] = { ...unordered[10], time: 0 }
    expect(validBars(unordered)).toBe(false)
  })

  it('replaces the bot series and anchors a simulated instrument', () => {
    const ins = instrument()
    const series = bars()
    expect(
      applyVerifiedHistory(ins, { bars: series, source: 'Yahoo Finance', timeframe: '5m' }),
    ).toBe(true)
    expect(ins.historyVerified).toBe(true)
    expect(ins.historySource).toBe('Yahoo Finance')
    expect(ins.history).toHaveLength(70)
    expect(ins.price).toBe(series[series.length - 1].close)
    expect(ins.prevClose).toBe(series[series.length - 2].close)
  })

  it('keeps a live price as the last history point', () => {
    const ins = instrument({ live: true, price: 250 })
    applyVerifiedHistory(ins, { bars: bars(), source: 'Coinbase', timeframe: '5m' })
    expect(ins.price).toBe(250)
    expect(ins.history[ins.history.length - 1]).toBe(250)
  })
})
