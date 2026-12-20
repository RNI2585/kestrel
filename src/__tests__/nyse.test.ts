/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearHistoryCache, fetchHistoricalCandles } from '../historicalBars'
import {
  clearNyseQuoteCache,
  fetchNyseHistory,
  fetchNyseQuotes,
  isNyseSymbol,
  parseNyseHistory,
  parseNyseQuote,
} from '../nyse'
import { registerStockSymbol } from '../market'

const now = Date.UTC(2026, 11, 14, 15, 0)
const raw = {
  quote: {
    exchg: 'NYSE',
    last: '302.90',
    prev: '299.40',
  },
  quoteHistory: {
    symbol: 'JPM',
    historyList: [
      {
        date: '2026/12/10',
        open: '295.00',
        high: '300.00',
        low: '294.00',
        close: '299.40',
        volume: '1000',
      },
      {
        date: '2026/12/11',
        open: '300.00',
        high: '305.00',
        low: '299.00',
        close: '302.90',
        volume: '1200',
      },
    ],
  },
}

afterEach(() => {
  clearHistoryCache()
  clearNyseQuoteCache()
  vi.restoreAllMocks()
})

describe('NYSE market data', () => {
  it('recognises only stock symbols', () => {
    expect(isNyseSymbol('JPM')).toBe(true)
    expect(isNyseSymbol('XOM')).toBe(true)
    expect(isNyseSymbol('BTC')).toBe(false)
  })

  it('parses daily bars and the consolidated snapshot', () => {
    const bars = parseNyseHistory(raw)
    expect(bars).toHaveLength(2)
    expect(bars[0].time).toBe(Date.UTC(2026, 11, 10))
    expect(bars[1]).toMatchObject({ open: 300, high: 305, low: 299, close: 302.9 })

    const quote = parseNyseQuote(raw, now)
    expect(quote).toMatchObject({
      price: 302.9,
      prevClose: 299.4,
      at: now,
      source: 'NYSE (NYSE)',
      kind: 'snapshot',
    })
  })

  it('keeps the provider print time when the quote block reports one', () => {
    const printed = Date.UTC(2026, 11, 14, 14, 55)
    const quote = parseNyseQuote({ ...raw, quote: { ...raw.quote, time: printed / 1000 } }, now)
    expect(quote?.providerAt).toBe(printed)
    expect(quote?.at).toBe(now)
  })

  it('derives the prior session when NYSE repeats the last close as prev', () => {
    const quote = parseNyseQuote({ ...raw, quote: { ...raw.quote, prev: raw.quote.last } }, now)
    expect(quote?.prevClose).toBe(299.4)
  })

  it('uses NYSE daily bars for 1M stock charts', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(raw), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    )

    const result = await fetchHistoricalCandles('JPM', '1M', undefined, now)
    expect(result?.source).toBe('NYSE daily')
    expect(result?.timeframe).toBe('1D')
    expect(result?.bars).toHaveLength(2)
    expect(result?.quote?.source).toBe('NYSE (NYSE)')
  })

  it('does not pretend the daily endpoint has intraday bars', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    expect(await fetchNyseHistory('JPM', '5m', undefined, now)).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('fetches every stock snapshot for the live poller', async () => {
    const fetchMock = vi.fn().mockImplementation(
      async () =>
        new Response(JSON.stringify(raw), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const snapshot = await fetchNyseQuotes(now)
    expect(snapshot.missed).toBe(0)
    expect(snapshot.quotes.JPM.price).toBe(302.9)
    expect(snapshot.quotes.JPM.source).toBe('NYSE (NYSE)')
    expect(fetchMock.mock.calls.every(([url]) => String(url).includes('compact=1'))).toBe(true)
  })
})

describe('NYSE bulk screener', () => {
  it('quotes the whole catalog in one request and falls back to its cache', async () => {
    const symbols = Array.from({ length: 90 }, (_, index) => `TST${String(index).padStart(2, '0')}`)
    for (const symbol of symbols) registerStockSymbol(symbol)
    const rows = symbols.map((symbol) => ({
      symbol,
      name: symbol,
      lastsale: '$10.00',
      netchange: '0.50',
    }))
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: { table: { rows } } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const first = await fetchNyseQuotes(now)
    expect(first.cached).toBeUndefined()
    expect(first.quotes.TST00.price).toBe(10)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0][0])).toContain('provider=nasdaq')

    fetchMock.mockRejectedValue(new Error('screener down'))
    const second = await fetchNyseQuotes(now + 60_000)
    expect(second.cached).toBe(true)
    expect(second.quotes.TST00.price).toBe(10)
  })
})
