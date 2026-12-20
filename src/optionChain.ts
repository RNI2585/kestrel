import { apiUrl } from './apiBase'
import { optionMark } from './options'
import { optionContractKey, optionStrike, type OptionContract, type OptionType } from './trade'

export interface OptionQuote {
  type: OptionType
  strike: number
  expiry: number
  bid: number
  ask: number
  last: number
  impliedVolatility?: number
  volume?: number
  openInterest?: number
}

export interface OptionChain {
  underlying: string
  at: number
  source: 'Yahoo Finance'
  expiries: number[]
  quotes: OptionQuote[]
}

interface YahooOption {
  strike?: number
  lastPrice?: number
  bid?: number
  ask?: number
  impliedVolatility?: number
  volume?: number
  openInterest?: number
}

interface YahooOptionBlock {
  expirationDate?: number
  calls?: YahooOption[]
  puts?: YahooOption[]
}

interface YahooOptionResult {
  expirationDates?: number[]
  options?: YahooOptionBlock[]
}

const chains = new Map<string, OptionChain>()
const marks = new Map<string, { mark: number; at: number }>()

function positive(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) && n > 0 ? n : null
}

function nonNegative(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) && n >= 0 ? n : 0
}

function quoteMark(quote: OptionQuote): number | undefined {
  if (quote.bid > 0 && quote.ask >= quote.bid) return (quote.bid + quote.ask) / 2
  if (quote.last > 0) return quote.last
  return quote.bid || quote.ask || undefined
}

function parseSide(
  raw: YahooOption[] | undefined,
  type: OptionType,
  expiry: number,
): OptionQuote[] {
  if (!Array.isArray(raw)) return []
  const out: OptionQuote[] = []
  for (const entry of raw) {
    const strike = positive(entry?.strike)
    if (strike === null) continue
    out.push({
      type,
      strike: optionStrike(strike),
      expiry,
      bid: nonNegative(entry?.bid),
      ask: nonNegative(entry?.ask),
      last: nonNegative(entry?.lastPrice),
      impliedVolatility: positive(entry?.impliedVolatility) ?? undefined,
      volume: nonNegative(entry?.volume),
      openInterest: nonNegative(entry?.openInterest),
    })
  }
  return out
}

/** Normalizes the subset of Yahoo's option-chain payload the desk uses. */
export function parseOptionChain(
  body: unknown,
  underlying: string,
  requestedExpiry?: number,
): OptionChain | null {
  const result = (body as { optionChain?: { result?: YahooOptionResult[] } })?.optionChain
    ?.result?.[0]
  if (!result) return null
  const expiries = (Array.isArray(result.expirationDates) ? result.expirationDates : [])
    .map((value) => positive(value))
    .filter((value): value is number => value !== null)
    .map((value) => value * 1000)
  const block = result.options?.[0]
  const selected = block?.expirationDate
    ? block.expirationDate * 1000
    : (requestedExpiry ?? expiries[0])
  if (!selected) return null
  const quotes = [
    ...parseSide(block?.calls, 'call', selected),
    ...parseSide(block?.puts, 'put', selected),
  ]
  if (quotes.length === 0) return null
  return {
    underlying: underlying.trim().toUpperCase(),
    at: Date.now(),
    source: 'Yahoo Finance',
    expiries: [...new Set([...expiries, selected])].sort((a, b) => a - b),
    quotes,
  }
}

/** Returns the provider mark for a contract, or undefined when it is not listed. */
export function providerMark(
  chain: OptionChain | null,
  contract: OptionContract,
): number | undefined {
  if (!chain) return undefined
  const match = chain.quotes.find(
    (quote) =>
      quote.type === contract.type &&
      quote.strike === optionStrike(contract.strike) &&
      Math.abs(quote.expiry - contract.expiry) < 12 * 60 * 60_000,
  )
  return match ? quoteMark(match) : undefined
}

export function rememberChain(chain: OptionChain): void {
  chains.set(`${chain.underlying}|${chain.at}`, chain)
  for (const quote of chain.quotes) {
    const mark = quoteMark(quote)
    if (mark === undefined) continue
    marks.set(
      optionContractKey({
        underlying: chain.underlying,
        type: quote.type,
        strike: quote.strike,
        expiry: quote.expiry,
      }),
      { mark, at: chain.at },
    )
  }
}

/** Provider mark from the most recent chain, kept for portfolio and trade marks. */
export function cachedOptionMark(contract: OptionContract): number | undefined {
  const cached = marks.get(optionContractKey(contract))
  if (!cached) return undefined
  return Date.now() - cached.at <= 5 * 60_000 ? cached.mark : undefined
}

/** Provider mark when a recent chain covers the contract, otherwise Black-Scholes. */
export function optionMarkWithProvider(
  contract: OptionContract,
  spot: number,
  vol: number,
): number {
  return cachedOptionMark(contract) ?? optionMark(contract, spot, vol)
}

export function clearOptionChainCache(): void {
  chains.clear()
  marks.clear()
}

export async function fetchOptionChain(
  symbol: string,
  expiry?: number,
  signal?: AbortSignal,
): Promise<OptionChain | null> {
  const query = new URLSearchParams({ symbol: symbol.trim().toUpperCase() })
  if (expiry) query.set('expiry', String(Math.round(expiry / 1000)))
  const response = await fetch(apiUrl(`/api/options?${query.toString()}`), {
    signal,
    headers: { accept: 'application/json' },
    cache: 'no-store',
  })
  if (!response.ok) return null
  const body = (await response.json()) as unknown
  const chain = parseOptionChain(body, symbol, expiry)
  if (chain) rememberChain(chain)
  return chain
}
