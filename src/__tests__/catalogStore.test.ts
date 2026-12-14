/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it } from 'vitest'
import type { CatalogAsset } from '../market'
import { clearCatalogCache, loadCatalogCache, saveCatalogCache } from '../catalogStore'

const asset: CatalogAsset = {
  symbol: 'TEST',
  name: 'Test asset',
  cls: 'Stocks',
  price: 10,
  prevClose: 9.5,
  source: 'NYSE',
  rank: 1,
}

beforeEach(() => {
  localStorage.clear()
})

describe('catalog cache', () => {
  it('round-trips a validated catalog', () => {
    expect(saveCatalogCache([asset], [{ name: 'NYSE', detail: '1 listed' }], [], 1000)).toBe(true)
    const loaded = loadCatalogCache(2000)
    expect(loaded).toMatchObject({
      at: 1000,
      stale: false,
      assets: [asset],
      sources: [{ name: 'NYSE', detail: '1 listed' }],
    })
  })

  it('keeps the Kraken pair registry so extra crypto quotes work after a reload', () => {
    saveCatalogCache([asset], [], [], 1000, [{ symbol: 'ABT', pair: 'ABTUSD' }])
    expect(loadCatalogCache(2000)?.krakenPairs).toEqual([{ symbol: 'ABT', pair: 'ABTUSD' }])
  })

  it('marks a cache older than the TTL as stale but keeps it for startup', () => {
    saveCatalogCache([asset], [], [], 1000)
    expect(loadCatalogCache(1000 + 7 * 60 * 60 * 1000)?.stale).toBe(true)
  })

  it('keeps a partial directory but retries it on the next load', () => {
    saveCatalogCache([asset], [{ name: 'NYSE', detail: '1 listed' }], ['Kraken unavailable'], 1000)
    const loaded = loadCatalogCache(2000)
    expect(loaded?.assets).toEqual([asset])
    expect(loaded?.failed).toEqual(['Kraken unavailable'])
    expect(loaded?.stale).toBe(true)
  })

  it('discards corrupt, empty and expired caches', () => {
    localStorage.setItem('kestrel.catalog.v1', '{bad')
    expect(loadCatalogCache()).toBeNull()
    localStorage.setItem('kestrel.catalog.v1', JSON.stringify({ at: 1, assets: [] }))
    expect(loadCatalogCache()).toBeNull()
    localStorage.setItem(
      'kestrel.catalog.v1',
      JSON.stringify({ at: 1000, assets: [asset], sources: [], failed: [] }),
    )
    expect(loadCatalogCache(2000)).toBeNull()
    saveCatalogCache([asset], [], [], 1)
    expect(loadCatalogCache(8 * 24 * 60 * 60 * 1000)).toBeNull()
    clearCatalogCache()
    expect(loadCatalogCache()).toBeNull()
  })

  it('drops invalid rows instead of poisoning the desk', () => {
    localStorage.setItem(
      'kestrel.catalog.v1',
      JSON.stringify({
        at: 1000,
        assets: [asset, { symbol: 'bad symbol', cls: 'Stocks', price: 1 }],
        sources: [{ name: 'NYSE', detail: '2 listed' }, { bad: true }],
        failed: ['kept', 42],
        krakenPairs: [],
      }),
    )
    const loaded = loadCatalogCache(2000)
    expect(loaded?.assets).toEqual([asset])
    expect(loaded?.sources).toEqual([{ name: 'NYSE', detail: '2 listed' }])
    expect(loaded?.failed).toEqual(['kept'])
  })
})
