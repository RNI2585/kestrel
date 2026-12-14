import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearHistoryCache,
  fetchHistoricalCandles,
  isHistorySymbol,
  parseCoinbaseCandles,
  parseKrakenCandles,
  parseYahooCandles,
  previousSessionClose,
} from '../historicalBars'

const yahooBody = {
  chart: {
    result: [
      {
        timestamp: [1700000000, 1700000060, 1700000120],
        indicators: {
          quote: [
            {
              open: [100, 101, null],
              high: [102, 103, 3],
              low: [99, 100, 2],
              close: [101, 102, 2.5],
              volume: [10, null, 5],
            },
          ],
        },
      },
    ],
  },
}

beforeEach(() => {
  clearHistoryCache()
  vi.restoreAllMocks()
})

describe('historical candle parsing', () => {
  it('parses newest-first Coinbase rows into ascending OHLCV bars', () => {
    const bars = parseCoinbaseCandles([
      [1700003600, 99, 105, 100, 104, 12],
      [1700000000, 95, 101, 96, 100, 10],
    ])

    expect(bars).toHaveLength(2)
    expect(bars[0]).toMatchObject({ time: 1700000000000, open: 96, high: 101, low: 95, close: 100 })
    expect(bars[1].time).toBeGreaterThan(bars[0].time)
    expect(bars[1].volume).toBe(12)
  })

  it('drops malformed Coinbase rows and clamps impossible wicks', () => {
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

  it('parses Kraken rows and ignores the last cursor', () => {
    const bars = parseKrakenCandles({
      result: {
        XXBTZUSD: [
          [1700000000, '100', '105', '99', '104', '101.5', '12', 3],
          [1700000060, '104', '106', '103', '105', '104.5', '8', 2],
        ],
        last: 1700000060,
      },
    })

    expect(bars).toHaveLength(2)
    expect(bars[0]).toMatchObject({ time: 1700000000000, open: 100, high: 105, low: 99, close: 104 })
    expect(bars[1].volume).toBe(8)
  })

  it('parses Yahoo arrays, drops null rows and defaults missing volume', () => {
    const bars = parseYahooCandles(yahooBody)

    expect(bars).toHaveLength(2)
    expect(bars[0]).toMatchObject({ time: 1700000000000, open: 100, high: 102, low: 99, close: 101 })
    expect(bars[1].volume).toBe(0)
  })

  it('finds the previous session close for intraday bars', () => {
    const bars = [
      { time: Date.UTC(2026, 11, 11, 20, 55), open: 100, high: 101, low: 99, close: 100.5 },
      { time: Date.UTC(2026, 11, 14, 14, 30), open: 101, high: 102, low: 100, close: 101.5 },
      { time: Date.UTC(2026, 11, 14, 14, 35), open: 101.5, high: 102, low: 101, close: 101.8 },
    ]
    expect(previousSessionClose(bars)).toBe(100.5)
  })

  it('recognises every instrument with a history provider', () => {
    expect(isHistorySymbol('BTC')).toBe(true)
    expect(isHistorySymbol('AAPL')).toBe(true)
    expect(isHistorySymbol('XAU')).toBe(true)
    expect(isHistorySymbol('EURUSD')).toBe(true)
    expect(isHistorySymbol('WTI')).toBe(true)
    expect(isHistorySymbol('NOPE')).toBe(false)
  })
})

describe('historical candle fetching', () => {
  it('falls back from Coinbase to Kraken for crypto', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 500 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            result: {
              XXBTZUSD: [
                [1700000000, '100', '105', '99', '104', '101.5', '12', 3],
                [1700000060, '104', '106', '103', '105', '104.5', '8', 2],
              ],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
    vi.stubGlobal('fetch', fetchMock)

    const result = await fetchHistoricalCandles('BTC', '5m', undefined, 1700000100000)

    expect(result?.source).toBe('Kraken candles')
    expect(result?.bars).toHaveLength(2)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('caches a successful Yahoo response for repeated requests', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(yahooBody), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const first = await fetchHistoricalCandles('AAPL', '1D', undefined, 1700000100000)
    const second = await fetchHistoricalCandles('AAPL', '1D', undefined, 1700000110000)

    expect(first?.source).toBe('Yahoo Finance candles')
    expect(first?.timeframe).toBe('5m')
    expect(second).toEqual(first)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('returns null when every provider is unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 503 })))

    const result = await fetchHistoricalCandles('XAU', '1D', undefined, 1700000100000)
    expect(result).toBeNull()
  })
})
