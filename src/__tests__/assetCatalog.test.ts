import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clearKrakenPairs,
  fetchKrakenQuotes,
  parseCoinbaseCatalog,
  parseKrakenCatalog,
  parseNyseCatalog,
  registerKrakenPairs,
} from '../assetCatalog'
import { clearHistoryCache, fetchHistoricalCandles, isHistorySymbol } from '../historicalBars'
import { MarketEngine, cryptoSymbols, deskSymbol, providerSymbol, stockSymbols } from '../market'
import { fetchNyseHistory } from '../nyse'

afterEach(() => {
  clearHistoryCache()
  clearKrakenPairs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('venue asset catalogs', () => {
  it('parses online Coinbase USD products with their 24h stats', () => {
    const products = [
      {
        id: 'BTC-USD',
        base_currency: 'BTC',
        quote_currency: 'USD',
        status: 'online',
        trading_disabled: false,
        quote_increment: '0.01',
      },
      {
        id: 'OLD-USD',
        base_currency: 'OLD',
        quote_currency: 'USD',
        status: 'delisted',
        trading_disabled: true,
        quote_increment: '0.01',
      },
      {
        id: 'BTC-EUR',
        base_currency: 'BTC',
        quote_currency: 'EUR',
        status: 'online',
        trading_disabled: false,
      },
    ]
    const stats = {
      'BTC-USD': { stats_24hour: { open: '47000', last: '48000' } },
      'OLD-USD': { stats_24hour: { open: '1', last: '1' } },
    }

    const assets = parseCoinbaseCatalog(products, stats)
    expect(assets).toHaveLength(1)
    expect(assets[0]).toMatchObject({
      symbol: 'BTC',
      cls: 'Crypto',
      price: 48000,
      prevClose: 47000,
      source: 'Coinbase',
    })
  })

  it('parses every NYSE screener row and normalises class-share symbols', () => {
    const raw = {
      data: {
        table: {
          rows: [
            {
              symbol: 'BRK/A',
              name: 'Berkshire Hathaway',
              lastsale: '$841,489.89',
              netchange: '-3,268.11',
              lastTradeTimestamp: '2026-12-14T15:00:00Z',
            },
            { symbol: 'ZTR', name: 'Virtus Fund', lastsale: '$6.23', netchange: '0.14' },
            { symbol: 'BAD', name: 'No quote', lastsale: 'NA', netchange: 'NA' },
          ],
        },
      },
    }

    const assets = parseNyseCatalog(raw)
    expect(assets.map((asset) => asset.symbol)).toEqual(['BRK.A', 'ZTR'])
    expect(assets[0]).toMatchObject({
      cls: 'Stocks',
      price: 841489.89,
      prevClose: 844758,
      source: 'NYSE',
      providerAt: Date.UTC(2026, 11, 14, 15, 0),
    })
  })

  it('keeps only online USD pairs from Kraken', () => {
    const raw = {
      result: {
        XXBTZUSD: { quote: 'ZUSD', status: 'online', wsname: 'XBT/USD' },
        XDGUSD: { quote: 'ZUSD', status: 'online', wsname: 'XDG/USD' },
        XETHZUSD: { quote: 'ZUSD', status: 'online', wsname: 'ETH/USD' },
        XETHZEUR: { quote: 'ZEUR', status: 'online', wsname: 'ETH/EUR' },
        DEADUSD: { quote: 'ZUSD', status: 'delisted', wsname: 'DEAD/USD' },
      },
    }

    expect(parseKrakenCatalog(raw)).toEqual([
      { symbol: 'BTC', pair: 'XXBTZUSD' },
      { symbol: 'DOGE', pair: 'XDGUSD' },
      { symbol: 'ETH', pair: 'XETHZUSD' },
    ])
  })

  it('batches Kraken ticker requests in groups of fifty', async () => {
    registerKrakenPairs(
      Array.from({ length: 120 }, (_, index) => ({
        symbol: `P${index}`,
        pair: `P${index}USD`,
      })),
    )
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost')
      const pairs = (url.searchParams.get('pairs') ?? '').split(',').filter(Boolean)
      const result = Object.fromEntries(
        pairs.map((pair, index) => [pair, { c: [String(10 + index)], o: '9' }]),
      )
      return new Response(JSON.stringify({ result }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await fetchKrakenQuotes(1000)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(Object.keys(result.quotes)).toHaveLength(120)
    expect(result.missed).toBe(0)
  })

  it('merges a catalog into the engine and registers its symbols', () => {
    const engine = new MarketEngine()
    const beforeStocks = stockSymbols().length
    const beforeCrypto = cryptoSymbols().length
    const added = engine.addCatalog([
      {
        symbol: 'CATSTK',
        name: 'Catalog stock',
        cls: 'Stocks',
        price: 25,
        prevClose: 24,
        source: 'NYSE',
        rank: 1,
      },
      {
        symbol: 'CATCOIN',
        name: 'Catalog coin',
        cls: 'Crypto',
        price: 1.25,
        source: 'Coinbase',
        rank: 2,
      },
    ])

    expect(added).toBe(2)
    expect(engine.get('CATSTK')?.price).toBe(25)
    expect(engine.get('CATSTK')?.live).toBe(true)
    expect(engine.get('CATCOIN')?.price).toBe(1.25)
    expect(stockSymbols()).toContain('CATSTK')
    expect(cryptoSymbols()).toContain('CATCOIN')
    expect(stockSymbols().length).toBe(beforeStocks + 1)
    expect(cryptoSymbols().length).toBe(beforeCrypto + 1)
    expect(
      engine.addCatalog([
        { symbol: 'CATSTK', name: 'Dup', cls: 'Stocks', price: 1, source: 'NYSE' },
      ]),
    ).toBe(0)
  })
})

describe('symbol collisions', () => {
  it('registers the stock side when the crypto side arrives first', () => {
    const engine = new MarketEngine()
    engine.addCatalog([
      { symbol: 'ABT', name: 'Abbott coin', cls: 'Crypto', price: 0.5, source: 'Coinbase' },
      { symbol: 'ABT', name: 'Abbott stock', cls: 'Stocks', price: 100, source: 'NYSE' },
    ])
    expect(engine.get('ABT')?.cls).toBe('Crypto')
    expect(engine.get('ABT.US')?.cls).toBe('Stocks')
    expect(isHistorySymbol('ABT.US')).toBe(true)
    expect(providerSymbol('ABT.US')).toBe('ABT')
  })
  it('qualifies a crypto symbol that collides with a stock ticker', () => {
    const engine = new MarketEngine()
    engine.addCatalog([
      { symbol: 'COL', name: 'Collision stock', cls: 'Stocks', price: 12, source: 'NYSE' },
      { symbol: 'COL', name: 'Collision coin', cls: 'Crypto', price: 0.5, source: 'Coinbase' },
    ])
    expect(engine.get('COL')?.cls).toBe('Stocks')
    expect(engine.get('COL.CB')?.cls).toBe('Crypto')
    expect(engine.get('COL.CB')?.providerSymbol).toBe('COL')
    expect(providerSymbol('COL.CB')).toBe('COL')
    expect(deskSymbol('Coinbase', 'COL')).toBe('COL.CB')
    expect(stockSymbols()).toContain('COL')
    expect(cryptoSymbols()).toContain('COL.CB')
    expect(isHistorySymbol('COL')).toBe(true)
    expect(isHistorySymbol('COL.CB')).toBe(true)
    expect(
      engine.addCatalog([
        { symbol: 'COL', name: 'Collision stock', cls: 'Stocks', price: 12, source: 'NYSE' },
        { symbol: 'COL', name: 'Collision coin', cls: 'Crypto', price: 0.5, source: 'Coinbase' },
      ]),
    ).toBe(0)
  })
})

describe('qualified stock history', () => {
  it('uses the venue ticker for NYSE daily history', async () => {
    const engine = new MarketEngine()
    engine.addCatalog([
      { symbol: 'ABT', name: 'Abbott coin', cls: 'Crypto', price: 0.5, source: 'Coinbase' },
      { symbol: 'ABT', name: 'Abbott stock', cls: 'Stocks', price: 100, source: 'NYSE' },
    ])
    const raw = {
      quote: { exchg: 'NYSE', last: '100', prev: '99' },
      quoteHistory: {
        historyList: [
          { date: '2026/12/10', open: '98', high: '100', low: '97', close: '99', volume: '1' },
          { date: '2026/12/11', open: '99', high: '101', low: '98', close: '100', volume: '2' },
        ],
      },
    }
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(raw), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const result = await fetchNyseHistory('ABT.US', '1M')
    expect(result?.bars).toHaveLength(2)
    expect(String(fetchMock.mock.calls[0][0])).toContain('symbol=ABT')
  })

  it('uses the venue ticker for crypto candles', async () => {
    const engine = new MarketEngine()
    engine.addCatalog([
      { symbol: 'COL', name: 'Collision stock', cls: 'Stocks', price: 12, source: 'NYSE' },
      { symbol: 'COL', name: 'Collision coin', cls: 'Crypto', price: 0.5, source: 'Coinbase' },
    ])
    const candles = [
      [1_700_000_000, 0.5, 0.6, 0.55, 0.58, 10],
      [1_700_000_060, 0.58, 0.62, 0.57, 0.6, 12],
    ]
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(candles), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const result = await fetchHistoricalCandles('COL.CB', '1D')
    expect(result?.source).toBe('Coinbase candles')
    expect(String(fetchMock.mock.calls[0][0])).toContain('/products/COL-USD/candles')
  })
  it('uses the venue ticker for Yahoo intraday history', async () => {
    const engine = new MarketEngine()
    engine.addCatalog([
      { symbol: 'ABT', name: 'Abbott coin', cls: 'Crypto', price: 0.5, source: 'Coinbase' },
      { symbol: 'ABT', name: 'Abbott stock', cls: 'Stocks', price: 100, source: 'NYSE' },
    ])
    const yahoo = {
      chart: {
        result: [
          {
            timestamp: [1_700_000_000, 1_700_000_060],
            indicators: {
              quote: [
                {
                  open: [100, 101],
                  high: [102, 103],
                  low: [99, 100],
                  close: [101, 102],
                  volume: [1, 2],
                },
              ],
            },
          },
        ],
      },
    }
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(yahoo), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    expect(isHistorySymbol('ABT.US')).toBe(true)
    const result = await fetchHistoricalCandles('ABT.US', '1D')
    expect(result?.source).toBe('Yahoo Finance candles')
    expect(decodeURIComponent(String(fetchMock.mock.calls[0][0]))).toContain('ABT?range=')
  })
})
