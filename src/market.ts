import type { OHLCV } from '@luxalgo/vela'

export type AssetClass = 'Stocks' | 'Metals' | 'Crypto' | 'Fx' | 'Energy'

export const ASSET_CLASSES: AssetClass[] = ['Stocks', 'Metals', 'Crypto', 'Fx', 'Energy']

export const CLASS_COLOR: Record<AssetClass, string> = {
  Stocks: '#4da3ff',
  Metals: '#00b24b',
  Crypto: '#a48be8',
  Fx: '#5fa8ff',
  Energy: '#ffb020',
}

export type QuoteKind = 'stream' | 'snapshot'

export interface Instrument {
  symbol: string
  name: string
  cls: AssetClass
  /** decimal places for quoting */
  dp: number
  price: number
  prevClose: number
  /** True only when `prevClose` came from a provider, not the synthetic seed. */
  prevCloseKnown?: boolean
  history: number[]
  vol: number
  base: number
  /** True once a live quote feed has anchored this instrument. */
  live?: boolean
  /** The feed that last set the price, e.g. Coinbase. */
  source?: string
  /** When the live price was last applied. */
  liveAt?: number
  /** Provider timestamp for the last price, when the feed reports one. */
  providerAt?: number
  /** A streaming feed or a delayed provider snapshot. */
  quoteKind?: QuoteKind
  /** True only when history came from a validated historical market-data feed. */
  historyVerified?: boolean
  /** The provider that supplied the verified close series. */
  historySource?: string
  /** When the verified close series was last applied. */
  historyVerifiedAt?: number
  /** The last validated OHLCV bars, kept for OHLC-aware tools. */
  historyBars?: OHLCV[]
  /** Rank in the discovered catalog; lower is more liquid. */
  catalogRank?: number
  /** The venue's own ticker when the desk needed a collision-safe symbol. */
  providerSymbol?: string
}

/** One asset discovered from a venue directory. */
export interface CatalogAsset {
  symbol: string
  name: string
  cls: AssetClass
  price: number
  prevClose?: number
  dp?: number
  source: string
  rank?: number
  /** Provider print time when the directory carries one. */
  providerAt?: number
}

/** One live price a feed returns, already normalised to US dollars. */
export interface QuoteUpdate {
  price: number
  /** The reference close the feed reports, when it has one. */
  prevClose?: number
  source: string
  at: number
  /** When the provider says the print happened, if it differs from fetch time. */
  providerAt?: number
  /** Defaults to a streaming quote when omitted. */
  kind?: QuoteKind
}

interface InstrumentDef {
  symbol: string
  name: string
  cls: AssetClass
  base: number
  vol: number
  dp: number
}

const DEFS: InstrumentDef[] = [
  { symbol: 'JPM', name: 'JPMorgan Chase', cls: 'Stocks', base: 302.9, vol: 0.0009, dp: 2 },
  { symbol: 'XOM', name: 'Exxon Mobil', cls: 'Stocks', base: 152.54, vol: 0.001, dp: 2 },
  { symbol: 'IBM', name: 'IBM', cls: 'Stocks', base: 275.3, vol: 0.0008, dp: 2 },
  { symbol: 'DIS', name: 'Walt Disney', cls: 'Stocks', base: 131.7, vol: 0.0012, dp: 2 },
  { symbol: 'BA', name: 'Boeing', cls: 'Stocks', base: 159.87, vol: 0.0014, dp: 2 },
  { symbol: 'XAU', name: 'Gold spot', cls: 'Metals', base: 2412.6, vol: 0.0008, dp: 2 },
  { symbol: 'XAG', name: 'Silver spot', cls: 'Metals', base: 29.42, vol: 0.0012, dp: 3 },
  { symbol: 'XPT', name: 'Platinum spot', cls: 'Metals', base: 962.1, vol: 0.0011, dp: 2 },
  { symbol: 'BTC', name: 'Bitcoin', cls: 'Crypto', base: 63850, vol: 0.0016, dp: 2 },
  { symbol: 'ETH', name: 'Ether', cls: 'Crypto', base: 2480.4, vol: 0.0017, dp: 2 },
  { symbol: 'SOL', name: 'Solana', cls: 'Crypto', base: 142.6, vol: 0.0021, dp: 2 },
  { symbol: 'XRP', name: 'XRP', cls: 'Crypto', base: 0.612, vol: 0.0024, dp: 4 },
  { symbol: 'ADA', name: 'Cardano', cls: 'Crypto', base: 0.624, vol: 0.0025, dp: 4 },
  { symbol: 'DOGE', name: 'Dogecoin', cls: 'Crypto', base: 0.1524, vol: 0.0028, dp: 4 },
  { symbol: 'AVAX', name: 'Avalanche', cls: 'Crypto', base: 36.42, vol: 0.0026, dp: 2 },
  { symbol: 'LINK', name: 'Chainlink', cls: 'Crypto', base: 16.84, vol: 0.0024, dp: 3 },
  { symbol: 'DOT', name: 'Polkadot', cls: 'Crypto', base: 7.35, vol: 0.0023, dp: 3 },
  { symbol: 'LTC', name: 'Litecoin', cls: 'Crypto', base: 82.4, vol: 0.002, dp: 2 },
  { symbol: 'BCH', name: 'Bitcoin Cash', cls: 'Crypto', base: 468.2, vol: 0.0022, dp: 2 },
  { symbol: 'SUI', name: 'Sui', cls: 'Crypto', base: 1.784, vol: 0.0029, dp: 3 },
  { symbol: 'EURUSD', name: 'Euro / US dollar', cls: 'Fx', base: 1.0842, vol: 0.0004, dp: 4 },
  { symbol: 'USDJPY', name: 'US dollar / yen', cls: 'Fx', base: 151.36, vol: 0.0005, dp: 3 },
  { symbol: 'GBPUSD', name: 'Sterling / US dollar', cls: 'Fx', base: 1.2718, vol: 0.0005, dp: 4 },
  { symbol: 'WTI', name: 'WTI crude oil', cls: 'Energy', base: 78.42, vol: 0.0014, dp: 2 },
  { symbol: 'NG', name: 'Natural gas', cls: 'Energy', base: 2.684, vol: 0.0022, dp: 3 },
]

const HISTORY = 400

/** The crypto symbols, derived once so the poller and the socket agree. */
export const CRYPTO_SYMBOLS = DEFS.filter((d) => d.cls === 'Crypto').map((d) => d.symbol)

/** US equities served by the NYSE market-data endpoint. */
export const STOCK_SYMBOLS = DEFS.filter((d) => d.cls === 'Stocks').map((d) => d.symbol)

const extraStockSymbols = new Set<string>()
const extraCryptoSymbols = new Set<string>()
const stockAliases = new Map<string, string>()
const cryptoAliases = new Map<string, string>()
const deskBySource = new Map<string, string>()
const STOCK_CATALOG_SYMBOL = /^[A-Z][A-Z0-9.-]{0,9}$/
const CRYPTO_CATALOG_SYMBOL = /^[A-Z0-9]{1,12}$/

/** True for a built-in or discovered US stock symbol. */
export function isStockSymbol(symbol: string): boolean {
  return STOCK_SYMBOLS.includes(symbol) || extraStockSymbols.has(symbol)
}

/** Every US stock symbol currently on the desk, including discovered assets. */
export function stockSymbols(): string[] {
  return [...STOCK_SYMBOLS, ...extraStockSymbols]
}

/** Every crypto symbol currently on the desk, including discovered assets. */
export function cryptoSymbols(): string[] {
  return [...new Set([...CRYPTO_SYMBOLS, ...extraCryptoSymbols])]
}

export function registerStockSymbol(symbol: string): void {
  const clean = symbol.trim().toUpperCase()
  if (STOCK_CATALOG_SYMBOL.test(clean)) extraStockSymbols.add(clean)
}

export function registerCryptoSymbol(symbol: string): void {
  const clean = symbol.trim().toUpperCase()
  if (CRYPTO_CATALOG_SYMBOL.test(clean)) extraCryptoSymbols.add(clean)
}

/** The venue ticker behind a collision-safe desk symbol. */
export function providerSymbol(symbol: string): string {
  return stockAliases.get(symbol) ?? cryptoAliases.get(symbol) ?? symbol
}

/** The desk symbol a venue ticker was assigned, if it had to be qualified. */
export function deskSymbol(source: string, symbol: string): string {
  return deskBySource.get(`${source}:${symbol}`) ?? symbol
}

function registerStockAlias(desk: string, provider: string): void {
  stockAliases.set(desk, provider)
  deskBySource.set(`NYSE:${provider}`, desk)
  extraStockSymbols.add(desk)
}

function registerCryptoAlias(desk: string, provider: string, source: string): void {
  cryptoAliases.set(desk, provider)
  deskBySource.set(`${source}:${provider}`, desk)
  extraCryptoSymbols.add(desk)
}

function catalogDp(cls: AssetClass, priceValue: number, hint?: number): number {
  if (hint && hint > 0 && hint <= 8) return hint
  if (cls === 'Crypto') return priceValue >= 1 ? 2 : priceValue >= 0.01 ? 4 : 6
  return 2
}

function symbolBase(symbol: string): number {
  let hash = 2166136261
  for (let index = 0; index < symbol.length; index += 1) {
    hash ^= symbol.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return 40 + (Math.abs(hash) % 460)
}

function randn(): number {
  let u = 0
  let v = 0
  while (u === 0) u = Math.random()
  while (v === 0) v = Math.random()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

function makeInstrument(d: InstrumentDef): Instrument {
  const history: number[] = []
  let p = d.base * (1 + (Math.random() - 0.5) * 0.012)
  for (let i = 0; i < HISTORY; i++) {
    const shock = randn() * d.vol
    const pull = ((d.base - p) / d.base) * 0.0035
    p = Math.max(p * (1 + shock + pull), d.base * 0.4)
    history.push(p)
  }
  const dp = d.cls === 'Fx' && d.base > 10 ? 3 : d.dp
  return {
    symbol: d.symbol,
    name: d.name,
    cls: d.cls,
    dp,
    price: history[history.length - 1],
    prevClose: history[0],
    prevCloseKnown: false,
    history,
    vol: d.vol,
    base: d.base,
    historyVerified: false,
  }
}

export class MarketEngine {
  instruments: Instrument[]
  private bySymbol = new Map<string, Instrument>()

  constructor() {
    this.instruments = DEFS.map(makeInstrument)
    for (const instrument of this.instruments) this.bySymbol.set(instrument.symbol, instrument)
  }

  /**
   * Merges venue directories into the desk. Existing symbols are left alone so
   * a live quote or a verified series is never overwritten by a catalog row.
   */
  addCatalog(assets: CatalogAsset[]): number {
    let added = 0
    const bySymbol = this.bySymbol
    for (const asset of assets) {
      const provider = asset.symbol.trim().toUpperCase()
      if (!provider) continue
      const valid =
        asset.cls === 'Crypto'
          ? CRYPTO_CATALOG_SYMBOL.test(provider)
          : STOCK_CATALOG_SYMBOL.test(provider)
      if (!valid) continue
      let symbol = provider
      const existing = bySymbol.get(symbol)
      if (existing) {
        if (existing.cls === asset.cls) continue
        const suffix = asset.cls === 'Stocks' ? '.US' : asset.source === 'Kraken' ? '.KR' : '.CB'
        symbol = `${provider}${suffix}`
        if (bySymbol.get(symbol)?.cls === asset.cls) continue
        let serial = 2
        while (bySymbol.has(symbol)) symbol = `${provider}${suffix}${serial++}`
      }
      const base = asset.price > 0 ? asset.price : symbolBase(symbol)
      const instrument = makeInstrument({
        symbol,
        name: asset.name.trim() || symbol,
        cls: asset.cls,
        base,
        vol: asset.cls === 'Crypto' ? 0.0024 : 0.001,
        dp: catalogDp(asset.cls, base, asset.dp),
      })
      if (asset.price > 0) {
        const last = instrument.history[instrument.history.length - 1]
        const ratio = asset.price / last
        instrument.history = instrument.history.map((point) => point * ratio)
        instrument.price = asset.price
        instrument.prevClose =
          asset.prevClose && asset.prevClose > 0 ? asset.prevClose : asset.price
        instrument.prevCloseKnown = Boolean(asset.prevClose && asset.prevClose > 0)
        instrument.live = true
        instrument.quoteKind = 'snapshot'
        instrument.source = asset.source
        instrument.liveAt = Date.now()
        instrument.providerAt = asset.providerAt ?? instrument.liveAt
      }
      instrument.catalogRank = asset.rank
      instrument.providerSymbol = provider
      this.instruments.push(instrument)
      bySymbol.set(symbol, instrument)
      if (asset.cls === 'Stocks') {
        if (symbol === provider) registerStockSymbol(symbol)
        else registerStockAlias(symbol, provider)
      }
      if (asset.cls === 'Crypto') {
        if (symbol === provider) registerCryptoSymbol(symbol)
        else registerCryptoAlias(symbol, provider, asset.source)
      }
      added += 1
    }
    if (added > 0) this.instruments = [...this.instruments]
    return added
  }

  /** Adds a user-selected US stock. Returns null when the symbol is invalid or already present. */
  addStock(symbol: string, name?: string): Instrument | null {
    const clean = symbol.trim().toUpperCase()
    if (!/^[A-Z]{1,6}$/.test(clean) || this.get(clean)) return null
    const instrument = makeInstrument({
      symbol: clean,
      name: name?.trim() || clean,
      cls: 'Stocks',
      base: symbolBase(clean),
      vol: 0.001,
      dp: 2,
    })
    this.instruments.push(instrument)
    this.instruments = [...this.instruments]
    this.bySymbol.set(instrument.symbol, instrument)
    registerStockSymbol(clean)
    return instrument
  }

  get(symbol: string): Instrument | undefined {
    return this.bySymbol.get(symbol)
  }

  /**
   * Anchors instruments to live quotes: the history is rescaled so the chart
   * joins the real price, and the day's reference close comes from the feed.
   * Live instruments stay at the last provider quote until the next update.
   * Returns how many instruments were updated.
   */
  applyLive(updates: Record<string, QuoteUpdate>): number {
    let applied = 0
    for (const ins of this.instruments) {
      const quote = updates[ins.symbol]
      if (
        !quote ||
        !Number.isFinite(quote.price) ||
        quote.price <= 0 ||
        !Number.isFinite(quote.at) ||
        quote.at <= 0 ||
        quote.at > Date.now() + 30_000
      ) {
        continue
      }
      const firstLive = !ins.live
      const ratio = quote.price / ins.price
      if (!Number.isFinite(ratio) || ratio <= 0) continue
      if (firstLive) {
        if (ins.historyVerified) {
          // A provider series is already real; append the live print instead
          // of rescaling every historical close.
          if (ins.history[ins.history.length - 1] !== quote.price) {
            ins.history.push(quote.price)
            if (ins.history.length > HISTORY) ins.history.shift()
          }
        } else {
          ins.history = ins.history.map((p) => p * ratio)
          if (quote.prevClose && quote.prevClose > 0) {
            ins.prevClose = quote.prevClose
            ins.prevCloseKnown = true
          } else {
            // Keep the synthetic reference only for display continuity; the
            // change percentage stays hidden until a provider supplies one.
            ins.prevClose *= ratio
            ins.prevCloseKnown = false
          }
        }
        if (quote.prevClose && quote.prevClose > 0) {
          ins.prevClose = quote.prevClose
          ins.prevCloseKnown = true
        }
      } else {
        // Keep appending real quotes after the initial anchor. Rescaling the
        // whole series on every update would preserve its returns and leave the
        // bot reading the same shape forever.
        if (ins.history[ins.history.length - 1] !== quote.price) {
          ins.history.push(quote.price)
          if (ins.history.length > HISTORY) ins.history.shift()
        }
        if (quote.prevClose && quote.prevClose > 0) {
          ins.prevClose = quote.prevClose
          ins.prevCloseKnown = true
        }
      }
      ins.price = quote.price
      ins.base = quote.price
      ins.live = true
      ins.source = quote.source
      ins.liveAt = quote.at
      ins.providerAt =
        Number.isFinite(quote.providerAt) &&
        (quote.providerAt ?? 0) > 0 &&
        (quote.providerAt ?? 0) <= Date.now() + 30_000
          ? quote.providerAt
          : quote.at
      ins.quoteKind = quote.kind ?? 'stream'
      applied += 1
    }
    return applied
  }

  tick(): void {
    for (const ins of this.instruments) {
      // Never turn a last live quote into a synthetic price.
      if (ins.live) continue
      const shock = randn() * ins.vol
      const pull = ((ins.base - ins.price) / ins.base) * 0.002
      let next = ins.price * (1 + shock + pull)
      // occasional data spike keeps the tape lively
      if (Math.random() < 0.004) next *= 1 + randn() * ins.vol * 9
      ins.price = Math.max(next, ins.base * 0.25)
      ins.history.push(ins.price)
      if (ins.history.length > HISTORY) ins.history.shift()
    }
  }
}

export function changePct(ins: Instrument): number | null {
  if (ins.prevCloseKnown === false || !(ins.prevClose > 0)) return null
  return ((ins.price - ins.prevClose) / ins.prevClose) * 100
}

/**
 * The pip a market is quoted in. FX uses the conventional pip, with the yen
 * pairs on 0.01. Crypto has no single standard, so the pip steps with the
 * price tier to keep one pip a similar slice of the tape across coins.
 */
export function pipSize(priceValue: number, cls?: AssetClass): number {
  const abs = Math.abs(priceValue)
  if (cls === 'Fx') return abs > 10 ? 0.01 : 0.0001
  if (abs >= 10_000) return 10
  if (abs >= 1_000) return 1
  if (abs >= 100) return 0.1
  if (abs >= 10) return 0.01
  if (abs >= 1) return 0.001
  return 0.0001
}

/** A pip size shown the way the market quotes it. */
export function pipLabel(step: number): string {
  if (step >= 1) return step.toFixed(1)
  if (step >= 0.01) return step.toFixed(2)
  return step.toFixed(4)
}
