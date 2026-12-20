import type { OHLCV } from '@luxalgo/vela'
import type { ChartRangeId } from './chartPrefs'
import type { HistoryQuote, HistoryResult } from './historicalBars'
import { deskSymbol, isStockSymbol, providerSymbol, stockSymbols, type QuoteUpdate } from './market'
import { apiUrl } from './apiBase'
import { parseNyseCatalog } from './assetCatalog'

/**
 * NYSE's public quote endpoint returns a five-year daily OHLC series and a
 * last/previous snapshot. It does not publish intraday bars, so the chart uses
 * it for 1W and 1M and keeps the existing intraday provider for lower ranges.
 *
 * The browser cannot call nyse.com directly (no CORS header), so requests go
 * through the same-origin /api/nyse proxy in Vite and deploy/worker.js.
 */
const PROXY_PATH = '/api/nyse'
const MAX_NYSE_BARS = 400
const NYSE_TIMEOUT_MS = 9_000
const NYSE_BULK_TIMEOUT_MS = 15_000
const NYSE_CACHE_KEY = 'kestrel.nyseQuotes.v1'
const NYSE_CACHE_MAX_AGE_MS = 15 * 60 * 1000
const NYSE_BULK_BACKOFF_MS = 5 * 60 * 1000
let bulkBackoffUntil = 0

export function isNyseSymbol(symbol: string): boolean {
  return isStockSymbol(symbol)
}

interface NyseQuoteCache {
  at: number
  quotes: Record<string, QuoteUpdate>
}

function isQuote(value: unknown): value is QuoteUpdate {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return (
    typeof item.price === 'number' &&
    Number.isFinite(item.price) &&
    item.price > 0 &&
    typeof item.at === 'number' &&
    Number.isFinite(item.at) &&
    item.at > 0 &&
    typeof item.source === 'string'
  )
}

function loadQuoteCache(now: number): NyseQuoteCache | null {
  try {
    const raw = localStorage.getItem(NYSE_CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { at?: unknown; quotes?: unknown }
    if (typeof parsed.at !== 'number' || now - parsed.at > NYSE_CACHE_MAX_AGE_MS) return null
    if (!parsed.quotes || typeof parsed.quotes !== 'object') return null
    const quotes = Object.fromEntries(
      Object.entries(parsed.quotes as Record<string, unknown>).filter(
        (entry): entry is [string, QuoteUpdate] => isQuote(entry[1]),
      ),
    )
    return Object.keys(quotes).length > 0 ? { at: parsed.at, quotes } : null
  } catch {
    return null
  }
}

function saveQuoteCache(quotes: Record<string, QuoteUpdate>, at: number): void {
  try {
    localStorage.setItem(NYSE_CACHE_KEY, JSON.stringify({ at, quotes }))
  } catch {
    // storage unavailable
  }
}

export function clearNyseQuoteCache(): void {
  bulkBackoffUntil = 0
  try {
    localStorage.removeItem(NYSE_CACHE_KEY)
  } catch {
    // storage unavailable
  }
}

function cachedQuotes(
  symbols: string[],
  now: number,
): { quotes: Record<string, QuoteUpdate>; missed: number; cached: boolean } | null {
  const cache = loadQuoteCache(now)
  if (!cache) return null
  const quotes: Record<string, QuoteUpdate> = {}
  for (const symbol of symbols) {
    const quote = cache.quotes[symbol]
    if (quote) quotes[symbol] = quote
  }
  return {
    quotes,
    missed: symbols.length - Object.keys(quotes).length,
    cached: true,
  }
}

function nyseProxyBase(): string {
  return import.meta.env.VITE_NYSE_PROXY?.trim() || apiUrl(PROXY_PATH)
}

function finite(value: unknown): number | null {
  const number = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(number) && number > 0 ? number : null
}

function nyseDate(value: unknown): number | null {
  const match = /^(\d{4})\/(\d{2})\/(\d{2})$/.exec(String(value ?? ''))
  if (!match) return null
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
}

/** NYSE history rows are daily bars with slash-separated dates. */
export function parseNyseHistory(raw: unknown): OHLCV[] {
  const list = (raw as { quoteHistory?: { historyList?: unknown[] } } | null)?.quoteHistory
    ?.historyList
  if (!Array.isArray(list)) return []

  const bars: OHLCV[] = []
  for (const row of list) {
    if (!row || typeof row !== 'object') continue
    const item = row as Record<string, unknown>
    const time = nyseDate(item.date)
    const open = finite(item.open)
    const high = finite(item.high)
    const low = finite(item.low)
    const close = finite(item.close)
    if (time === null || open === null || high === null || low === null || close === null) {
      continue
    }
    bars.push({
      time,
      open,
      high: Math.max(high, open, close),
      low: Math.min(low, open, close),
      close,
      volume: finite(item.volume) ?? 0,
    })
  }
  return bars.sort((a, b) => a.time - b.time)
}

function quoteTimestamp(quote: Record<string, unknown>): number | undefined {
  for (const key of ['time', 'lastTradeTime', 'utcTime', 'timestamp']) {
    const value = quote[key]
    const numeric = typeof value === 'number' ? value : Number(value)
    if (Number.isFinite(numeric) && numeric > 0) {
      return numeric < 1e12 ? numeric * 1000 : numeric
    }
    if (typeof value === 'string') {
      const parsed = Date.parse(value)
      if (Number.isFinite(parsed) && parsed > 0) return parsed
    }
  }
  return undefined
}

/** The endpoint's quote block carries the latest consolidated last price. */
export function parseNyseQuote(raw: unknown, at = Date.now()): HistoryQuote | null {
  const quote = (raw as { quote?: Record<string, unknown> } | null)?.quote
  if (!quote) return null
  const price = finite(quote.last)
  if (price === null) return null
  const exchange = typeof quote.exchg === 'string' ? quote.exchg.trim() : ''

  // The endpoint's `prev` is often the last close, not the prior session.
  // Fall back to the two most recent daily closes when the two values match.
  let prevClose = finite(quote.prev) ?? undefined
  if (prevClose === undefined || Math.abs(prevClose - price) < 1e-9) {
    const bars = parseNyseHistory(raw)
    const lastBar = bars[bars.length - 1]
    const previousBar = bars[bars.length - 2]
    if (lastBar && Math.abs(lastBar.close - price) > 1e-9) prevClose = lastBar.close
    else if (previousBar) prevClose = previousBar.close
  }

  const providerAt = quoteTimestamp(quote)
  return {
    price,
    prevClose,
    at,
    providerAt,
    source: exchange ? `NYSE (${exchange})` : 'NYSE',
    kind: 'snapshot',
  }
}

async function fetchNyseRaw(
  symbol: string,
  signal?: AbortSignal,
  compact = false,
): Promise<unknown | null> {
  const provider = providerSymbol(symbol)
  if (!isNyseSymbol(symbol)) return null
  if (signal?.aborted) return null
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(abort, NYSE_TIMEOUT_MS)
  try {
    const base = nyseProxyBase()
    const separator = base.includes('?') ? '&' : '?'
    const compactParam = compact ? '&compact=1' : ''
    const response = await fetch(
      `${base}${separator}symbol=${encodeURIComponent(provider)}${compactParam}`,
      {
        signal: controller.signal,
        headers: { accept: 'application/json' },
        cache: 'no-store',
      },
    )
    if (!response.ok) return null
    return await response.json()
  } catch {
    return null
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
}

/**
 * Returns NYSE daily bars for the ranges the public endpoint supports. The
 * full series is kept so verified-history hydration still has enough bars for
 * every strategy; the chart trims it to the selected range.
 */
export async function fetchNyseHistory(
  symbol: string,
  range: ChartRangeId,
  signal?: AbortSignal,
  now = Date.now(),
): Promise<HistoryResult | null> {
  if (!isNyseSymbol(symbol) || (range !== '1W' && range !== '1M')) return null
  const raw = await fetchNyseRaw(symbol, signal)
  if (!raw || signal?.aborted) return null
  const bars = parseNyseHistory(raw)
  if (bars.length < 2) return null
  return {
    bars: bars.slice(-MAX_NYSE_BARS),
    source: 'NYSE daily',
    timeframe: '1D',
    quote: parseNyseQuote(raw, now) ?? undefined,
  }
}

/**
 * Latest NYSE snapshot for every stock in the watchlist. A full NYSE catalog
 * is quoted from Nasdaq's one-request screener; the small built-in list keeps
 * the per-symbol NYSE path so it works without the feed proxy.
 */
export async function fetchNyseQuotes(
  at = Date.now(),
): Promise<{ quotes: Record<string, QuoteUpdate>; missed: number; cached?: boolean }> {
  const symbols = stockSymbols()
  if (symbols.length > 80) {
    if (at < bulkBackoffUntil) {
      const fallback = cachedQuotes(symbols, at)
      return fallback ?? { quotes: {}, missed: symbols.length }
    }
    const base = import.meta.env.VITE_FEED_PROXY?.trim() || apiUrl('/api/feed')
    const separator = base.includes('?') ? '&' : '?'
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), NYSE_BULK_TIMEOUT_MS)
    try {
      const response = await fetch(`${base}${separator}provider=nasdaq&exchange=nyse&limit=10000`, {
        signal: controller.signal,
        headers: { accept: 'application/json' },
        cache: 'no-store',
      })
      if (response.ok) {
        const assets = parseNyseCatalog(await response.json())
        if (assets.length > 0) {
          const quotes: Record<string, QuoteUpdate> = {}
          const wanted = new Set(symbols)
          for (const asset of assets) {
            const desk = deskSymbol('NYSE', asset.symbol)
            if (!wanted.has(desk)) continue
            quotes[desk] = {
              price: asset.price,
              prevClose: asset.prevClose,
              source: 'NYSE',
              at,
              providerAt: asset.providerAt,
              kind: 'snapshot',
            }
          }
          saveQuoteCache(quotes, at)
          bulkBackoffUntil = 0
          return { quotes, missed: symbols.length - Object.keys(quotes).length }
        }
      }
    } catch {
      // fall through to the cached snapshot
    } finally {
      clearTimeout(timer)
    }
    bulkBackoffUntil = at + NYSE_BULK_BACKOFF_MS
    const fallback = cachedQuotes(symbols, at)
    return fallback ?? { quotes: {}, missed: symbols.length }
  }

  const quotes: Record<string, QuoteUpdate> = {}
  let missed = 0
  await Promise.all(
    symbols.map(async (symbol) => {
      const raw = await fetchNyseRaw(symbol, undefined, true)
      const quote = raw ? parseNyseQuote(raw, at) : null
      if (!quote) {
        missed += 1
        return
      }
      quotes[symbol] = {
        price: quote.price,
        prevClose: quote.prevClose,
        source: quote.source,
        at: quote.at,
        providerAt: quote.providerAt,
        kind: 'snapshot',
      }
    }),
  )
  return { quotes, missed }
}
