/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it } from 'vitest'
import { MarketEngine, isStockSymbol, stockSymbols } from '../market'
import {
  loadExtraStocks,
  loadFavorites,
  saveExtraStocks,
  saveFavorites,
  toggleFavorite,
} from '../watchlistStore'

beforeEach(() => localStorage.clear())

describe('custom stock watchlist', () => {
  it('adds a valid ticker once and registers it for NYSE data', () => {
    const engine = new MarketEngine()
    const before = stockSymbols().length
    const stock = engine.addStock(' zzz ')
    expect(stock?.symbol).toBe('ZZZ')
    expect(stock?.cls).toBe('Stocks')
    expect(engine.get('ZZZ')).toBe(stock)
    expect(isStockSymbol('ZZZ')).toBe(true)
    expect(stockSymbols().length).toBe(before + 1)
    expect(engine.addStock('ZZZ')).toBeNull()
  })

  it('rejects invalid tickers and keeps the engine unchanged', () => {
    const engine = new MarketEngine()
    const before = engine.instruments.length
    expect(engine.addStock('TOOLONG')).toBeNull()
    expect(engine.addStock('')).toBeNull()
    expect(engine.instruments.length).toBe(before)
  })

  it('persists only valid extra stocks', () => {
    saveExtraStocks([
      { symbol: 'KO', name: 'KO' },
      { symbol: 'bad', name: 'Bad' },
      { symbol: 'PEP', name: 'PEP' },
    ])
    expect(loadExtraStocks()).toEqual([
      { symbol: 'KO', name: 'KO' },
      { symbol: 'PEP', name: 'PEP' },
    ])
  })
})

describe('favourite symbols', () => {
  it('toggles, deduplicates and persists favourites', () => {
    expect(loadFavorites()).toEqual([])
    let favorites = toggleFavorite([], 'JPM')
    expect(favorites).toEqual(['JPM'])
    expect(saveFavorites(favorites)).toBe(true)
    expect(loadFavorites()).toEqual(['JPM'])
    favorites = toggleFavorite(favorites, 'JPM')
    expect(favorites).toEqual([])
    expect(toggleFavorite(['JPM'], 'bad symbol')).toEqual(['JPM'])
    expect(saveFavorites(['JPM', 'JPM', 'bad symbol'])).toBe(true)
    expect(loadFavorites()).toEqual(['JPM'])
  })
})
