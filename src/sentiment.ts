import { apiUrl } from './apiBase'
import { cryptoSymbols, providerSymbol } from './market'

export interface SentimentHeadline {
  title: string
  publisher?: string
  url?: string
  publishedAt?: number
}

export interface SentimentSnapshot {
  symbol: string
  /** -1 is very bearish, +1 is very bullish. */
  score: number
  label: 'bearish' | 'neutral' | 'bullish'
  headlines: SentimentHeadline[]
  source: string
  fetchedAt: number
}

const POSITIVE = new Set([
  'beat',
  'beats',
  'bullish',
  'buy',
  'gain',
  'gains',
  'growth',
  'high',
  'jump',
  'jumps',
  'outperform',
  'positive',
  'profit',
  'rally',
  'rebound',
  'record',
  'rise',
  'rises',
  'strong',
  'surge',
  'surges',
  'up',
  'upgrade',
  'upside',
  'win',
])
const NEGATIVE = new Set([
  'bearish',
  'crash',
  'cut',
  'cuts',
  'decline',
  'declines',
  'down',
  'downgrade',
  'drop',
  'drops',
  'fall',
  'falls',
  'fear',
  'loss',
  'losses',
  'low',
  'negative',
  'plunge',
  'plunges',
  'recession',
  'risk',
  'sell',
  'selloff',
  'short',
  'slump',
  'weak',
  'warning',
])

const YAHOO_SYMBOL: Record<string, string> = {
  BTC: 'BTC-USD',
  ETH: 'ETH-USD',
  SOL: 'SOL-USD',
  XRP: 'XRP-USD',
  ADA: 'ADA-USD',
  DOGE: 'DOGE-USD',
  AVAX: 'AVAX-USD',
  LINK: 'LINK-USD',
  DOT: 'DOT-USD',
  LTC: 'LTC-USD',
  BCH: 'BCH-USD',
  SUI: 'SUI-USD',
  XAU: 'GC=F',
  XAG: 'SI=F',
  XPT: 'PL=F',
  WTI: 'CL=F',
  NG: 'NG=F',
  EURUSD: 'EURUSD=X',
  USDJPY: 'USDJPY=X',
  GBPUSD: 'GBPUSD=X',
}

const CACHE_TTL_MS = 10 * 60_000
const FAILURE_TTL_MS = 60_000
const cache = new Map<string, { at: number; value: SentimentSnapshot | null }>()

/** The provider ticker used by the news endpoint. */
export function sentimentSymbol(symbol: string): string {
  const normalized = symbol.trim().toUpperCase()
  return (
    YAHOO_SYMBOL[normalized] ??
    (cryptoSymbols().includes(normalized)
      ? `${providerSymbol(normalized)}-USD`
      : providerSymbol(normalized))
  )
}

/** A small deterministic headline score; no external model is involved. */
export function scoreHeadlines(headlines: SentimentHeadline[]): number {
  if (headlines.length === 0) return 0
  let hits = 0
  let total = 0
  for (const headline of headlines) {
    for (const word of headline.title.toLowerCase().match(/[a-z]+/g) ?? []) {
      if (POSITIVE.has(word)) {
        hits += 1
        total += 1
      } else if (NEGATIVE.has(word)) {
        hits -= 1
        total += 1
      }
    }
  }
  if (total === 0) return 0
  return Math.max(-1, Math.min(1, hits / Math.max(3, Math.sqrt(total) * 2)))
}

export function sentimentLabel(score: number): SentimentSnapshot['label'] {
  if (score >= 0.25) return 'bullish'
  if (score <= -0.25) return 'bearish'
  return 'neutral'
}

function isHeadline(value: unknown): value is {
  title: string
  publisher?: unknown
  link?: unknown
  providerPublishTime?: unknown
} {
  return Boolean(
    value && typeof value === 'object' && typeof (value as { title?: unknown }).title === 'string',
  )
}

/** Parses Yahoo Finance's search-news payload into a bounded snapshot. */
export function parseYahooNews(
  raw: unknown,
  symbol: string,
  fetchedAt = Date.now(),
): SentimentSnapshot | null {
  if (!raw || typeof raw !== 'object') return null
  const source = (raw as { news?: unknown }).news
  if (!Array.isArray(source)) return null
  const headlines: SentimentHeadline[] = []
  for (const item of source) {
    if (!isHeadline(item)) continue
    const title = item.title.trim().slice(0, 240)
    if (!title) continue
    headlines.push({
      title,
      ...(typeof item.publisher === 'string' ? { publisher: item.publisher.slice(0, 80) } : {}),
      ...(typeof item.link === 'string' ? { url: item.link.slice(0, 500) } : {}),
      ...(typeof item.providerPublishTime === 'number'
        ? { publishedAt: item.providerPublishTime * 1000 }
        : {}),
    })
    if (headlines.length >= 8) break
  }
  if (headlines.length === 0) return null
  const score = scoreHeadlines(headlines)
  return {
    symbol,
    score,
    label: sentimentLabel(score),
    headlines,
    source: 'Yahoo Finance news',
    fetchedAt,
  }
}

/**
 * Loads recent headlines through the same-origin worker proxy. A missing
 * proxy, an offline device or an empty feed simply leaves TAURUS on its
 * price-based fallback; it never blocks a review.
 */
export async function fetchSentiment(
  symbol: string,
  options: { now?: number; signal?: AbortSignal } = {},
): Promise<SentimentSnapshot | null> {
  const now = options.now ?? Date.now()
  const provider = sentimentSymbol(symbol)
  const cached = cache.get(provider)
  if (cached && now - cached.at < (cached.value ? CACHE_TTL_MS : FAILURE_TTL_MS)) {
    return cached.value
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 5_000)
  const abort = () => controller.abort()
  options.signal?.addEventListener('abort', abort)
  let response: Response
  try {
    response = await fetch(apiUrl(`/api/news?symbol=${encodeURIComponent(provider)}`), {
      headers: { accept: 'application/json' },
      signal: controller.signal,
    })
  } catch {
    cache.set(provider, { at: now, value: null })
    return null
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', abort)
  }
  if (!response.ok) {
    cache.set(provider, { at: now, value: null })
    return null
  }
  let raw: unknown
  try {
    raw = await response.json()
  } catch {
    cache.set(provider, { at: now, value: null })
    return null
  }
  const snapshot = parseYahooNews(raw, symbol, now)
  cache.set(provider, { at: now, value: snapshot })
  return snapshot
}

/** Test and profile-switch hook; production callers should rely on the TTL. */
export function clearSentimentCache(): void {
  cache.clear()
}
