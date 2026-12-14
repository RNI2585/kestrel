import { describe, expect, it } from 'vitest'
import { candlesFromSeries } from '../candles'

describe('candlesFromSeries', () => {
  it('returns nothing for an empty series', () => {
    expect(candlesFromSeries([])).toEqual([])
  })

  it('summarises one bucket with open, high, low and close', () => {
    expect(candlesFromSeries([10, 12, 9, 11], 1)).toEqual([
      { open: 10, high: 12, low: 9, close: 11, from: 0, to: 3 },
    ])
  })

  it('splits a series into contiguous, non-overlapping buckets', () => {
    const candles = candlesFromSeries([1, 2, 3, 4, 5, 6], 3)
    expect(candles).toHaveLength(3)
    expect(candles.map((candle) => [candle.open, candle.close])).toEqual([
      [1, 2],
      [3, 4],
      [5, 6],
    ])
    expect(candles[0].to + 1).toBe(candles[1].from)
    expect(candles[1].to + 1).toBe(candles[2].from)
  })

  it('drops non-finite samples and never asks for more buckets than samples', () => {
    const candles = candlesFromSeries([1, Number.NaN, 3, Number.POSITIVE_INFINITY, 5], 50)
    expect(candles).toHaveLength(3)
    expect(candles.every((candle) => Number.isFinite(candle.close))).toBe(true)
  })
})
