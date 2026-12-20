import { apiUrl } from './apiBase'
import { deskSymbol, type CatalogAsset } from './market'

/**
 * Venue directories that turn the desk into a full-market feed: every NYSE
 * listing from Nasdaq's public screener, every USD product on Coinbase, and
 * every USD pair on Kraken that Coinbase does not already list.
 *
 * Nasdaq and Kraken do not send CORS headers, so they go through /api/feed.
 * Coinbase Exchange is open to the browser and is called directly.
 */

export interface CatalogResult {
  assets: CatalogAsset[]
  sources: { name: string; detail: string }[]
  failed: string[]
}

const FEED_PATH = '/api/feed'
const FEED_TIMEOUT_MS = 15_000
const KRAKEN_BATCH = 50
const KRAKEN_PAIRS = new Map<string, string>()
const COINBASE_SYMBOLS = new Set<string>()

function feedProxyBase(): string {
  return import.meta.env.VITE_FEED_PROXY?.trim() || apiUrl(FEED_PATH)
}

async function getJson(url: string, ms = FEED_TIMEOUT_MS): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { accept: 'application/json' },
      cache: 'no-store',
    })
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`.trim())
    return await response.json()
  } finally {
    clearTimeout(timer)
  }
}

function proxyUrl(provider: string, params: Record<string, string> = {}): string {
  const base = feedProxyBase()
  const query = new URLSearchParams({ provider, ...params })
  return `${base}${base.includes('?') ? '&' : '?'}${query.toString()}`
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function num(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) && n > 0 ? n : null
}

function signedNum(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(text(value).replace(/[$,%]/g, ''))
  return Number.isFinite(n) ? n : null
}

function money(value: unknown): number | null {
  return num(text(value).replace(/[$,%]/g, ''))
}

function timestamp(value: unknown): number | undefined {
  const numeric = typeof value === 'number' ? value : Number(value)
  if (Number.isFinite(numeric) && numeric > 0) return numeric < 1e12 ? numeric * 1000 : numeric
  const parsed = Date.parse(text(value))
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
}

function symbol(value: unknown): string {
  return text(value)
    .toUpperCase()
    .replace(/\//g, '.')
    .replace(/[^A-Z0-9.-]/g, '')
}

function decimals(increment: unknown): number {
  const raw = text(increment)
  const dot = raw.indexOf('.')
  return dot >= 0 ? Math.min(8, raw.length - dot - 1) : 2
}

/** Coinbase products + their 24h stats, one request each. */
export function parseCoinbaseCatalog(products: unknown, stats: unknown): CatalogAsset[] {
  if (!Array.isArray(products)) return []
  const statsByProduct =
    stats && typeof stats === 'object' ? (stats as Record<string, unknown>) : {}
  const assets: CatalogAsset[] = []
  const seen = new Set<string>()
  for (const row of products) {
    if (!row || typeof row !== 'object') continue
    const product = row as Record<string, unknown>
    if (text(product.quote_currency) !== 'USD') continue
    if (text(product.status) !== 'online' || product.trading_disabled === true) continue
    const symbolName = symbol(product.base_currency)
    if (!symbolName || seen.has(symbolName)) continue
    const id = text(product.id)
    const stat = statsByProduct[id] as
      { stats_24hour?: { open?: unknown; last?: unknown; volume?: unknown } } | undefined
    const price = num(stat?.stats_24hour?.last) ?? num(stat?.stats_24hour?.open)
    if (price === null) continue
    const open = num(stat?.stats_24hour?.open)
    seen.add(symbolName)
    assets.push({
      symbol: symbolName,
      name: symbolName,
      cls: 'Crypto',
      price,
      prevClose: open ?? undefined,
      dp: decimals(product.quote_increment),
      source: 'Coinbase',
      rank: assets.length,
    })
  }
  return assets
}

/** Nasdaq's NYSE screener: one row per listed security, with a last sale. */
export function parseNyseCatalog(raw: unknown): CatalogAsset[] {
  const rows = (raw as { data?: { table?: { rows?: unknown[] } } } | null)?.data?.table?.rows
  if (!Array.isArray(rows)) return []
  const assets: CatalogAsset[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const item = row as Record<string, unknown>
    const symbolName = symbol(item.symbol)
    if (!symbolName || seen.has(symbolName)) continue
    const price = money(item.lastsale)
    if (price === null) continue
    const change = signedNum(item.netchange)
    const prevClose = change === null ? undefined : Math.max(0.01, price - change)
    const providerAt = timestamp(
      item.lastTradeTimestamp ?? item.lasttradetime ?? item.lastTradeTime ?? item.tradeTime,
    )
    seen.add(symbolName)
    assets.push({
      symbol: symbolName,
      name: text(item.name) || symbolName,
      cls: 'Stocks',
      price,
      prevClose,
      dp: price < 1 ? 4 : 2,
      source: 'NYSE',
      rank: assets.length,
      providerAt,
    })
  }
  return assets
}

export interface KrakenPair {
  symbol: string
  pair: string
}

/** Kraken's wsname uses legacy asset codes for a few coins. */
const KRAKEN_SYMBOL_ALIASES: Record<string, string> = { XBT: 'BTC', XDG: 'DOGE' }

/** Kraken AssetPairs, filtered to online USD pairs. */
export function parseKrakenCatalog(raw: unknown): KrakenPair[] {
  const result = (raw as { result?: Record<string, unknown> } | null)?.result
  if (!result || typeof result !== 'object') return []
  const pairs: KrakenPair[] = []
  const seen = new Set<string>()
  for (const [pair, value] of Object.entries(result)) {
    if (!value || typeof value !== 'object') continue
    const row = value as Record<string, unknown>
    const quote = text(row.quote)
    if (quote !== 'USD' && quote !== 'ZUSD') continue
    if (text(row.status) !== 'online') continue
    const wsname = text(row.wsname)
    const base = wsname.includes('/') ? wsname.split('/')[0] : text(row.base)
    const code = symbol(base)
    const symbolName = KRAKEN_SYMBOL_ALIASES[code] ?? code
    if (!symbolName || seen.has(symbolName)) continue
    seen.add(symbolName)
    pairs.push({ symbol: symbolName, pair })
  }
  return pairs
}

export function coinbaseSymbols(): string[] {
  return [...COINBASE_SYMBOLS]
}

export function krakenPairs(): KrakenPair[] {
  return [...KRAKEN_PAIRS.entries()].map(([symbol, pair]) => ({ symbol, pair }))
}

export function registerKrakenPairs(pairs: KrakenPair[]): void {
  for (const item of pairs) KRAKEN_PAIRS.set(item.symbol, item.pair)
}

export function clearKrakenPairs(): void {
  KRAKEN_PAIRS.clear()
}

async function fetchCoinbaseCatalog(): Promise<CatalogAsset[]> {
  const [products, stats] = await Promise.all([
    getJson('https://api.exchange.coinbase.com/products'),
    getJson('https://api.exchange.coinbase.com/products/stats'),
  ])
  const assets = parseCoinbaseCatalog(products, stats)
  if (assets.length > 0) {
    COINBASE_SYMBOLS.clear()
    for (const asset of assets) COINBASE_SYMBOLS.add(asset.symbol)
  }
  return assets
}

async function fetchNyseCatalog(): Promise<CatalogAsset[]> {
  const raw = await getJson(
    proxyUrl('nasdaq', { exchange: 'nyse', limit: '10000' }),
    FEED_TIMEOUT_MS,
  )
  return parseNyseCatalog(raw)
}

async function fetchKrakenCatalog(known: Set<string>): Promise<CatalogAsset[]> {
  const raw = await getJson(proxyUrl('kraken', { kind: 'pairs' }), FEED_TIMEOUT_MS)
  const pairs = parseKrakenCatalog(raw)
  const extra = pairs.filter((item) => !known.has(item.symbol))
  if (pairs.length > 0) {
    // Keep the whole registry: a built-in or Coinbase-listed coin can still
    // need Kraken when the Coinbase directory or stats request fails.
    clearKrakenPairs()
    registerKrakenPairs(pairs)
  }
  return extra.map((item, index) => ({
    symbol: item.symbol,
    name: item.symbol,
    cls: 'Crypto' as const,
    price: 0,
    source: 'Kraken',
    rank: index,
  }))
}

/** Pulls every venue directory that answers. Never throws. */
export async function fetchAssetCatalog(): Promise<CatalogResult> {
  const failed: string[] = []
  const [coinbase, nyse] = await Promise.allSettled([fetchCoinbaseCatalog(), fetchNyseCatalog()])
  const assets: CatalogAsset[] = []
  const sources: { name: string; detail: string }[] = []
  if (coinbase.status === 'fulfilled') {
    assets.push(...coinbase.value)
    sources.push({ name: 'Coinbase', detail: `${coinbase.value.length} USD products` })
  } else {
    failed.push('Coinbase directory unavailable')
  }
  if (nyse.status === 'fulfilled') {
    assets.push(...nyse.value)
    sources.push({ name: 'NYSE', detail: `${nyse.value.length} listed securities` })
  } else {
    failed.push('NYSE directory unavailable')
  }

  const knownCrypto = new Set(
    assets.filter((asset) => asset.cls === 'Crypto').map((asset) => asset.symbol),
  )
  try {
    const kraken = await fetchKrakenCatalog(knownCrypto)
    assets.push(...kraken)
    if (kraken.length > 0) {
      sources.push({ name: 'Kraken', detail: `${kraken.length} extra USD pairs` })
    }
  } catch {
    failed.push('Kraken directory unavailable')
  }
  return { assets, sources, failed }
}

/** Kraken ticker snapshots, batched so one request covers many pairs. */
export async function fetchKrakenQuotes(at = Date.now()): Promise<{
  quotes: Record<
    string,
    { price: number; prevClose?: number; source: string; at: number; kind: 'snapshot' }
  >
  missed: number
}> {
  const pairs = krakenPairs()
  const quotes: Record<
    string,
    { price: number; prevClose?: number; source: string; at: number; kind: 'snapshot' }
  > = {}
  let missed = 0
  const batches: KrakenPair[][] = []
  for (let index = 0; index < pairs.length; index += KRAKEN_BATCH) {
    batches.push(pairs.slice(index, index + KRAKEN_BATCH))
  }
  await Promise.all(
    batches.map(async (batch) => {
      try {
        const raw = await getJson(
          proxyUrl('kraken', { kind: 'ticker', pairs: batch.map((item) => item.pair).join(',') }),
        )
        const result = (raw as { result?: Record<string, unknown> } | null)?.result
        if (!result || typeof result !== 'object') {
          missed += batch.length
          return
        }
        for (const item of batch) {
          const row = result[item.pair] as { c?: unknown[]; o?: unknown } | undefined
          const price = Array.isArray(row?.c) ? num(row?.c[0]) : null
          if (price === null) {
            missed += 1
            continue
          }
          quotes[deskSymbol('Kraken', item.symbol)] = {
            price,
            prevClose: num(row?.o) ?? undefined,
            source: 'Kraken',
            at,
            kind: 'snapshot',
          }
        }
      } catch {
        missed += batch.length
      }
    }),
  )
  return { quotes, missed }
}
