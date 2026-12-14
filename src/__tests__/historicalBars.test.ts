import { describe, expect, it } from 'vitest'
import { isCryptoHistorySymbol, parseCoinbaseCandles } from '../historicalBars'

describe('Coinbase historical candles', () => {
  it('parses newest-first rows into ascending OHLCV bars', () => {
    const bars = parseCoinbaseCandles([
      [1700003600, 99, 105, 100, 104, 12],
      [1700000000, 95, 101, 96, 100, 10],
    ])

    expect(bars).toHaveLength(2)
    expect(bars[0]).toMatchObject({ time: 1700000000000, open: 96, high: 101, low: 95, close: 100 })
    expect(bars[1].time).toBeGreaterThan(bars[0].time)
    expect(bars[1].volume).toBe(12)
  })

  it('drops malformed rows and clamps impossible wicks', () => {
    const bars = parseCoinbaseCandles([
      [1700000000, 0, 10, 5, 6, 1],
      [1700000600, 4, 3, 5, 6, 1],
      ['x', 4, 5, 5, 6, 1],
      [1700001200, 4, 8, 5, 6, 2],
    ])

    expect(bars).toHaveLength(2)
    expect(bars[0]).toMatchObject({ open: 5, high: 6, low: 4, close: 6 })
    expect(bars[1]).toMatchObject({ open: 5, high: 8, low: 4, close: 6 })
  })

  it('only enables history for crypto symbols', () => {
    expect(isCryptoHistorySymbol('BTC')).toBe(true)
    expect(isCryptoHistorySymbol('AAPL')).toBe(false)
  })
})
