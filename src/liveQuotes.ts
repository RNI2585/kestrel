import { cryptoSymbols, deskSymbol, providerSymbol, type QuoteUpdate } from './market'
import { coinbaseSymbols, fetchKrakenQuotes } from './assetCatalog'
import { fetchNyseQuotes } from './nyse'

/**
 * Free, key-less quotes the browser may call directly (all three send
 * `Access-Control-Allow-Origin: *`):
 *
 *  - Coinbase Exchange for crypto, with the exchange's 24h open as the
 *    reference for the day's change.
 *  - gold-api.com for spot metals.
 *  - open.er-api.com for the daily FX fix.
 *
 * These are polls, not streams, so they are marked as snapshots. The Coinbase
 * ticker socket can upgrade crypto to a stream. US stocks get their quote from
 * the NYSE public endpoint; energy gets a Yahoo snapshot from the chart-history
 * path. Markets without a provider quote keep the simulated tape and are marked
 * as such.
 */

const METALS = ['XAU', 'XAG', 'XPT']

/** Pairs quoted as units of `quote` per one `base`, the usual FX convention. */
const FX: { symbol: string; base: string; quote: string }[] = [
  { symbol: 'EURUSD', base: 'EUR', quote: 'USD' },
  { symbol: 'USDJPY', base: 'USD', quote: 'JPY' },
  { symbol: 'GBPUSD', base: 'GBP', quote: 'USD' },
]

export interface LiveSnapshot {
  quotes: Record<string, QuoteUpdate>
  at: number
  /** Quote feeds that answered this pull, with what they cover. */
  sources: { name: string; detail: string; at?: number }[]
  /** Feeds that failed, so the desk can say the tape is partly simulated. */
  failed: string[]
}

async function getJson(url: string, ms = 9000): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { accept: 'application/json' },
      cache: 'no-store',
    })
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`.trim())
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

function num(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) && n > 0 ? n : null
}

async function cryptoQuotes(at: number, failed: string[]): Promise<Record<string, QuoteUpdate>> {
  const out: Record<string, QuoteUpdate> = {}
  const listed = coinbaseSymbols()
  const wanted = new Set(listed.length > 0 ? listed : cryptoSymbols().map(providerSymbol))
  try {
    const raw = (await getJson('https://api.exchange.coinbase.com/products/stats')) as Record<
      string,
      { stats_24hour?: { open?: string; last?: string } }
    >
    for (const [product, stats] of Object.entries(raw)) {
      if (!product.endsWith('-USD')) continue
      const symbol = product.slice(0, -4)
      if (!wanted.has(symbol)) continue
      const price = num(stats?.stats_24hour?.last)
      if (price === null) continue
      out[deskSymbol('Coinbase', symbol)] = {
        price,
        prevClose: num(stats?.stats_24hour?.open) ?? undefined,
        source: 'Coinbase',
        at,
        kind: 'snapshot',
      }
    }
  } catch {
    failed.push('Coinbase stats unavailable')
  }
  const missed = [...wanted].filter((symbol) => !out[deskSymbol('Coinbase', symbol)]).length
  if (missed > 0) failed.push(`Coinbase missed ${missed} of ${wanted.size} USD products`)
  return out
}

async function metalQuotes(at: number, failed: string[]): Promise<Record<string, QuoteUpdate>> {
  const out: Record<string, QuoteUpdate> = {}
  let missed = 0
  await Promise.all(
    METALS.map(async (symbol) => {
      try {
        const raw = (await getJson(`https://api.gold-api.com/price/${symbol}`)) as {
          price?: number
        }
        const price = num(raw.price)
        if (price === null) {
          missed += 1
          return
        }
        out[symbol] = { price, source: 'gold-api', at, kind: 'snapshot' }
      } catch {
        missed += 1
      }
    }),
  )
  if (missed > 0) failed.push(`gold-api missed ${missed} of ${METALS.length} metals`)
  return out
}

async function fxQuotes(at: number, failed: string[]): Promise<Record<string, QuoteUpdate>> {
  try {
    const raw = (await getJson('https://open.er-api.com/v6/latest/USD')) as {
      result?: string
      rates?: Record<string, number>
      time_last_update_unix?: number
    }
    const rates = raw.rates
    if (raw.result !== 'success' || !rates) throw new Error('no rates')
    const updatedAt =
      typeof raw.time_last_update_unix === 'number' ? raw.time_last_update_unix * 1000 : NaN
    if (!Number.isFinite(updatedAt) || updatedAt <= 0 || updatedAt > at + 30_000) {
      throw new Error('invalid FX update timestamp')
    }
    const usdPer = (code: string) => {
      const perUsd = num(rates[code])
      return perUsd === null ? null : 1 / perUsd
    }
    const out: Record<string, QuoteUpdate> = {}
    for (const pair of FX) {
      const baseUsd = pair.base === 'USD' ? 1 : usdPer(pair.base)
      const quoteUsd = pair.quote === 'USD' ? 1 : usdPer(pair.quote)
      if (baseUsd === null || quoteUsd === null) continue
      out[pair.symbol] = {
        price: baseUsd / quoteUsd,
        source: 'open.er-api',
        at: updatedAt,
        kind: 'snapshot',
      }
    }
    return out
  } catch {
    failed.push('open.er-api FX fix unavailable')
    return {}
  }
}

/** Later sources win; this is the precedence used by the desk. */
export function mergeQuoteSources(
  ...sources: Record<string, QuoteUpdate>[]
): Record<string, QuoteUpdate> {
  return Object.assign({}, ...sources)
}

/** Pulls every live quote the terminal can reach. Never throws. */
export async function fetchLiveQuotes(): Promise<LiveSnapshot> {
  const at = Date.now()
  const failed: string[] = []
  const [stocks, crypto, kraken, metals, fx] = await Promise.all([
    fetchNyseQuotes(at),
    cryptoQuotes(at, failed),
    fetchKrakenQuotes(at).catch(() => ({ quotes: {}, missed: 0 })),
    metalQuotes(at, failed),
    fxQuotes(at, failed),
  ])
  if (stocks.missed > 0) failed.push(`NYSE missed ${stocks.missed} stock quotes`)
  if (kraken.missed > 0) failed.push(`Kraken missed ${kraken.missed} USD pairs`)
  // Kraken fills gaps; Coinbase stays authoritative for its listed products.
  const quotes = mergeQuoteSources(kraken.quotes, stocks.quotes, crypto, metals, fx)
  const latestAt = (updates: Record<string, QuoteUpdate>) =>
    Object.values(updates).reduce((latest, quote) => Math.max(latest, quote.at), 0)
  const sources: { name: string; detail: string; at?: number }[] = []
  if (Object.keys(stocks.quotes).length > 0) {
    sources.push({
      name: 'NYSE',
      detail: `${Object.keys(stocks.quotes).length} US stocks${stocks.cached ? ' (cached)' : ''}`,
      at: latestAt(stocks.quotes),
    })
  }
  if (Object.keys(crypto).length > 0) {
    sources.push({
      name: 'Coinbase',
      detail: `${Object.keys(crypto).length} USD products`,
      at: latestAt(crypto),
    })
  }
  if (Object.keys(kraken.quotes).length > 0) {
    sources.push({
      name: 'Kraken',
      detail: `${Object.keys(kraken.quotes).length} extra USD pairs`,
      at: latestAt(kraken.quotes),
    })
  }
  if (Object.keys(metals).length > 0) {
    sources.push({ name: 'gold-api', detail: 'spot metals', at: latestAt(metals) })
  }
  if (Object.keys(fx).length > 0) {
    sources.push({ name: 'open.er-api', detail: 'daily FX fix', at: latestAt(fx) })
  }
  return { quotes, at, sources, failed }
}
