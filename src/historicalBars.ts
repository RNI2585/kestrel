import { apiUrl } from './apiBase'
import type { OHLCV } from '@luxalgo/vela'
import { CHART_RANGES, type ChartRangeId } from './chartPrefs'
import { cryptoSymbols, providerSymbol } from './market'
import { krakenPairs } from './assetCatalog'
import { fetchNyseHistory, isNyseSymbol } from './nyse'

export interface HistoryQuote {
  price: number
  prevClose?: number
  at: number
  /** Provider print time when it differs from the fetch timestamp. */
  providerAt?: number
  source: string
  kind: 'snapshot'
}

export interface HistoryResult {
  bars: OHLCV[]
  source: string
  timeframe: string
  /** A real last-price snapshot from the provider, when it supplies one. */
  quote?: HistoryQuote
  /** True when the result came from an expired cache after a failed refresh. */
  stale?: boolean
}

/**
 * Coinbase Exchange is the primary key-less crypto feed. Kraken is the
 * secondary, and the same-origin /api/history proxy covers every other market
 * through Yahoo Finance. The proxy is optional: without it, non-crypto charts
 * stay on the simulated close history.
 */
const COINBASE_GRANULARITY: Record<ChartRangeId, number> = {
  '5m': 60,
  '15m': 300,
  '1H': 900,
  '4H': 3600,
  '1D': 300,
  '1W': 86400,
  '1M': 86400,
}

const COINBASE_TIMEFRAME: Record<ChartRangeId, string> = {
  '5m': '1m',
  '15m': '5m',
  '1H': '15m',
  '4H': '1h',
  '1D': '5m',
  '1W': '1D',
  '1M': '1D',
}

const KRAKEN_INTERVAL: Record<ChartRangeId, number> = {
  '5m': 1,
  '15m': 5,
  '1H': 15,
  '4H': 60,
  '1D': 5,
  '1W': 1440,
  '1M': 1440,
}

const KRAKEN_PAIR: Record<string, string> = {
  BTC: 'XBTUSD',
  ETH: 'ETHUSD',
  SOL: 'SOLUSD',
  XRP: 'XRPUSD',
  ADA: 'ADAUSD',
  DOGE: 'DOGEUSD',
  AVAX: 'AVAXUSD',
  LINK: 'LINKUSD',
  DOT: 'DOTUSD',
  LTC: 'LTCUSD',
  BCH: 'BCHUSD',
  SUI: 'SUIUSD',
}

const YAHOO_SYMBOL: Record<string, string> = {
  AAPL: 'AAPL',
  NVDA: 'NVDA',
  TSLA: 'TSLA',
  MSFT: 'MSFT',
  JPM: 'JPM',
  XOM: 'XOM',
  IBM: 'IBM',
  DIS: 'DIS',
  BA: 'BA',
  XAU: 'GC=F',
  XAG: 'SI=F',
  XPT: 'PL=F',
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
  EURUSD: 'EURUSD=X',
  USDJPY: 'USDJPY=X',
  GBPUSD: 'GBPUSD=X',
  WTI: 'CL=F',
  NG: 'NG=F',
}

interface YahooWindow {
  range: string
  interval: string
  timeframe: string
}

const YAHOO_WINDOW: Record<ChartRangeId, YahooWindow> = {
  '5m': { range: '7d', interval: '1m', timeframe: '1m' },
  '15m': { range: '1mo', interval: '5m', timeframe: '5m' },
  '1H': { range: '1mo', interval: '15m', timeframe: '15m' },
  '4H': { range: '3mo', interval: '1h', timeframe: '1h' },
  '1D': { range: '5d', interval: '5m', timeframe: '5m' },
  '1W': { range: '1y', interval: '1d', timeframe: '1D' },
  '1M': { range: '2y', interval: '1d', timeframe: '1D' },
}

const PROXY_PATH = '/api/history'
const CACHE_TTL_MS = 20_000
const FAILURE_TTL_MS = 10_000
const cache = new Map<string, { at: number; value: HistoryResult | null }>()
const inflight = new Map<string, Promise<HistoryResult | null>>()

export function isCryptoHistorySymbol(symbol: string): boolean {
  return cryptoSymbols().includes(symbol)
}

function krakenPair(symbol: string): string | undefined {
  const provider = providerSymbol(symbol)
  return KRAKEN_PAIR[provider] ?? krakenPairs().find((item) => item.symbol === provider)?.pair
}

export function isHistorySymbol(symbol: string): boolean {
  return Boolean(YAHOO_SYMBOL[symbol]) || isNyseSymbol(symbol) || isCryptoHistorySymbol(symbol)
}

/** Coinbase returns newest-first rows: [time, low, high, open, close, volume]. */
export function parseCoinbaseCandles(raw: unknown): OHLCV[] {
  if (!Array.isArray(raw)) return []
  const bars: OHLCV[] = []
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 6) continue
    const [time, low, high, open, close, volume] = row
    if (
      !Number.isFinite(time) ||
      !Number.isFinite(low) ||
      !Number.isFinite(high) ||
      !Number.isFinite(open) ||
      !Number.isFinite(close) ||
      !Number.isFinite(volume) ||
      low <= 0 ||
      high <= 0 ||
      open <= 0 ||
      close <= 0
    ) {
      continue
    }
    bars.push({
      time: time * 1000,
      open,
      high: Math.max(high, open, close),
      low: Math.min(low, open, close),
      close,
      volume,
    })
  }
  return bars.sort((a, b) => a.time - b.time)
}

/** Kraken returns oldest-first rows: [time, open, high, low, close, vwap, volume, count]. */
export function parseKrakenCandles(raw: unknown): OHLCV[] {
  if (!raw || typeof raw !== 'object') return []
  const result = (raw as { result?: Record<string, unknown> }).result
  if (!result) return []
  for (const value of Object.values(result)) {
    if (!Array.isArray(value)) continue
    const bars: OHLCV[] = []
    for (const row of value) {
      if (!Array.isArray(row) || row.length < 7) continue
      const time = Number(row[0])
      const open = Number(row[1])
      const high = Number(row[2])
      const low = Number(row[3])
      const close = Number(row[4])
      const volume = Number(row[6])
      if (
        !Number.isFinite(time) ||
        !Number.isFinite(open) ||
        !Number.isFinite(high) ||
        !Number.isFinite(low) ||
        !Number.isFinite(close) ||
        open <= 0 ||
        high <= 0 ||
        low <= 0 ||
        close <= 0
      ) {
        continue
      }
      bars.push({
        time: time * 1000,
        open,
        high: Math.max(high, open, close),
        low: Math.min(low, open, close),
        close,
        volume: Number.isFinite(volume) ? volume : 0,
      })
    }
    if (bars.length > 0) return bars.sort((a, b) => a.time - b.time)
  }
  return []
}

/** Yahoo returns parallel timestamp and quote arrays, with nulls for gaps. */
export function parseYahooCandles(raw: unknown): OHLCV[] {
  if (!raw || typeof raw !== 'object') return []
  const chart = (raw as { chart?: { result?: unknown[]; error?: unknown } }).chart
  if (!chart || chart.error || !Array.isArray(chart.result)) return []
  const result = chart.result[0] as
    | {
        timestamp?: unknown[]
        indicators?: { quote?: Array<Record<string, unknown[]>> }
      }
    | undefined
  const timestamps = result?.timestamp
  const quote = result?.indicators?.quote?.[0]
  if (!Array.isArray(timestamps) || !quote) return []

  const bars: OHLCV[] = []
  for (let index = 0; index < timestamps.length; index += 1) {
    const time = Number(timestamps[index])
    const open = Number(quote.open?.[index])
    const high = Number(quote.high?.[index])
    const low = Number(quote.low?.[index])
    const close = Number(quote.close?.[index])
    const volume = Number(quote.volume?.[index])
    if (
      !Number.isFinite(time) ||
      !Number.isFinite(open) ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      !Number.isFinite(close) ||
      open <= 0 ||
      high <= 0 ||
      low <= 0 ||
      close <= 0
    ) {
      continue
    }
    bars.push({
      time: time * 1000,
      open,
      high: Math.max(high, open, close),
      low: Math.min(low, open, close),
      close,
      volume: Number.isFinite(volume) ? volume : 0,
    })
  }
  return bars.sort((a, b) => a.time - b.time)
}

/** Yahoo chart metadata carries a real last-price snapshot alongside the bars. */
export function parseYahooQuote(raw: unknown): HistoryQuote | null {
  if (!raw || typeof raw !== 'object') return null
  const chart = (raw as { chart?: { result?: unknown[]; error?: unknown } }).chart
  if (!chart || chart.error || !Array.isArray(chart.result)) return null
  const result = chart.result[0] as
    | {
        meta?: {
          regularMarketPrice?: unknown
          chartPreviousClose?: unknown
          previousClose?: unknown
          regularMarketTime?: unknown
        }
      }
    | undefined
  const price = Number(result?.meta?.regularMarketPrice)
  const at = Number(result?.meta?.regularMarketTime)
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(at) || at <= 0) return null
  const prev = Number(result?.meta?.previousClose ?? result?.meta?.chartPreviousClose)
  return {
    price,
    prevClose: Number.isFinite(prev) && prev > 0 ? prev : undefined,
    at: at * 1000,
    providerAt: at * 1000,
    source: 'Yahoo Finance',
    kind: 'snapshot',
  }
}

/** The last close before the most recent UTC session in a bar series. */
export function previousSessionClose(bars: OHLCV[]): number | null {
  if (bars.length < 2) return null
  const lastDay = Math.floor(bars[bars.length - 1].time / 86_400_000)
  for (let index = bars.length - 2; index >= 0; index -= 1) {
    if (Math.floor(bars[index].time / 86_400_000) !== lastDay) return bars[index].close
  }
  return bars[bars.length - 2].close
}

/** Buckets provider bars into larger candles while preserving OHLC semantics. */
export function aggregateBars(bars: OHLCV[], bucketMs: number): OHLCV[] {
  if (!Number.isFinite(bucketMs) || bucketMs <= 0) return bars
  const out: OHLCV[] = []
  let bucket: OHLCV | null = null
  let bucketStart = 0
  for (const bar of bars) {
    const start = Math.floor(bar.time / bucketMs) * bucketMs
    if (!bucket || start !== bucketStart) {
      if (bucket) out.push(bucket)
      bucketStart = start
      bucket = { ...bar, time: start, volume: bar.volume ?? 0 }
      continue
    }
    bucket.high = Math.max(bucket.high, bar.high)
    bucket.low = Math.min(bucket.low, bar.low)
    bucket.close = bar.close
    bucket.volume = (bucket.volume ?? 0) + (bar.volume ?? 0)
  }
  if (bucket) out.push(bucket)
  return out
}

function historyProxyBase(): string {
  return import.meta.env.VITE_HISTORY_PROXY?.trim() || apiUrl(PROXY_PATH)
}

function yahooUrl(symbol: string, range: ChartRangeId): string | null {
  const provider = providerSymbol(symbol)
  const yahoo =
    YAHOO_SYMBOL[provider] ?? (isNyseSymbol(symbol) ? provider.replace(/\./g, '-') : undefined)
  const window = YAHOO_WINDOW[range]
  if (!yahoo || !window) return null
  return (
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahoo)}` +
    `?range=${window.range}&interval=${window.interval}&includePrePost=false`
  )
}

async function fetchCoinbaseCandles(
  symbol: string,
  range: ChartRangeId,
  signal?: AbortSignal,
  now = Date.now(),
): Promise<OHLCV[] | null> {
  const window = CHART_RANGES.find((item) => item.id === range)
  const granularity = COINBASE_GRANULARITY[range]
  if (!window || !granularity) return null

  const historyMs = Math.max(window.ms, 300 * granularity * 1000)
  const start = new Date(now - historyMs).toISOString()
  const end = new Date(now).toISOString()
  const url =
    `https://api.exchange.coinbase.com/products/${providerSymbol(symbol)}-USD/candles` +
    `?granularity=${granularity}&start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`

  try {
    const response = await fetch(url, {
      signal,
      headers: { accept: 'application/json' },
      cache: 'no-store',
    })
    if (!response.ok) return null
    const bars = parseCoinbaseCandles(await response.json())
    return bars.length >= 2 ? bars : null
  } catch {
    return null
  }
}

async function fetchKrakenCandles(
  symbol: string,
  range: ChartRangeId,
  signal?: AbortSignal,
  now = Date.now(),
): Promise<OHLCV[] | null> {
  const pair = krakenPair(symbol)
  const window = CHART_RANGES.find((item) => item.id === range)
  const interval = KRAKEN_INTERVAL[range]
  if (!pair || !window || !interval) return null

  const historyMs = Math.max(window.ms, 300 * interval * 60 * 1000)
  const since = Math.floor((now - historyMs) / 1000)
  const url = `https://api.kraken.com/0/public/OHLC?pair=${pair}&interval=${interval}&since=${since}`

  try {
    const response = await fetch(url, {
      signal,
      headers: { accept: 'application/json' },
      cache: 'no-store',
    })
    if (!response.ok) return null
    const bars = parseKrakenCandles(await response.json())
    return bars.length >= 2 ? bars : null
  } catch {
    return null
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve()
      return
    }
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        resolve()
      },
      { once: true },
    )
  })
}

async function fetchYahooTargets(
  targets: string[],
  base: string,
  separator: string,
  signal?: AbortSignal,
): Promise<{ bars: OHLCV[]; quote: HistoryQuote | null } | null> {
  for (const upstream of targets) {
    try {
      const response = await fetch(`${base}${separator}url=${encodeURIComponent(upstream)}`, {
        signal,
        headers: { accept: 'application/json' },
        cache: 'no-store',
      })
      if (!response.ok) continue
      const raw = await response.json()
      const bars = parseYahooCandles(raw)
      if (bars.length >= 2) return { bars, quote: parseYahooQuote(raw) }
    } catch {
      if (signal?.aborted) return null
    }
  }
  return null
}

async function fetchYahooCandles(
  symbol: string,
  range: ChartRangeId,
  signal?: AbortSignal,
): Promise<{ bars: OHLCV[]; quote: HistoryQuote | null } | null> {
  const target = yahooUrl(symbol, range)
  if (!target) return null
  const base = historyProxyBase()
  const separator = base.includes('?') ? '&' : '?'
  const targets = [target, target.replace('query1.finance.yahoo.com', 'query2.finance.yahoo.com')]

  const first = await fetchYahooTargets(targets, base, separator, signal)
  if (first) return first
  if (signal?.aborted) return null
  // One short retry after both hosts fail covers a transient Yahoo 429/5xx.
  await sleep(600, signal)
  if (signal?.aborted) return null
  return fetchYahooTargets(targets, base, separator, signal)
}

async function loadHistory(
  symbol: string,
  range: ChartRangeId,
  signal: AbortSignal | undefined,
  now: number,
): Promise<HistoryResult | null> {
  if (isNyseSymbol(symbol)) {
    const nyse = await fetchNyseHistory(symbol, range, signal, now)
    if (nyse) return nyse
  }
  if (isCryptoHistorySymbol(symbol)) {
    const coinbase = await fetchCoinbaseCandles(symbol, range, signal, now)
    const bucket = range === '4H' ? 4 * 60 * 60 * 1000 : 0
    if (coinbase) {
      return {
        bars: bucket ? aggregateBars(coinbase, bucket) : coinbase,
        source: 'Coinbase candles',
        timeframe: bucket ? '4h' : COINBASE_TIMEFRAME[range],
      }
    }
    const kraken = await fetchKrakenCandles(symbol, range, signal, now)
    if (kraken) {
      return {
        bars: bucket ? aggregateBars(kraken, bucket) : kraken,
        source: 'Kraken candles',
        timeframe: bucket ? '4h' : COINBASE_TIMEFRAME[range],
      }
    }
  }
  const yahoo = await fetchYahooCandles(symbol, range, signal)
  if (!yahoo) return null
  const bars = range === '4H' ? aggregateBars(yahoo.bars, 4 * 60 * 60 * 1000) : yahoo.bars
  return {
    bars,
    source: 'Yahoo Finance candles',
    timeframe: range === '4H' ? '4h' : YAHOO_WINDOW[range].timeframe,
    quote: yahoo.quote ?? undefined,
  }
}

/** Fetches verified OHLC bars with a short TTL cache and in-flight deduplication. */
export async function fetchHistoricalCandles(
  symbol: string,
  range: ChartRangeId,
  signal?: AbortSignal,
  now = Date.now(),
): Promise<HistoryResult | null> {
  if (!isHistorySymbol(symbol)) return null
  const key = `${symbol}:${range}`
  const cached = cache.get(key)
  if (cached && now - cached.at < (cached.value ? CACHE_TTL_MS : FAILURE_TTL_MS)) {
    return cached.value
  }
  const pending = inflight.get(key)
  if (pending) return pending

  const request = loadHistory(symbol, range, signal, now)
    .then((value) => {
      if (value) {
        if (!signal?.aborted) cache.set(key, { at: Date.now(), value })
        return value
      }
      // A provider outage should not blank a chart that already has real bars.
      if (cached?.value && !signal?.aborted) {
        const stale = {
          ...cached.value,
          source: cached.value.source.endsWith('(cached)')
            ? cached.value.source
            : `${cached.value.source} (cached)`,
          stale: true,
        }
        cache.set(key, { at: Date.now(), value: stale })
        return stale
      }
      return null
    })
    .finally(() => inflight.delete(key))
  inflight.set(key, request)
  return request
}

/** Test hook; production code never needs to reset the cache. */
export function clearHistoryCache(): void {
  cache.clear()
  inflight.clear()
}
