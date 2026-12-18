import type { StrategyId } from './bot'
import type { FillMatch } from './match'

export type Side = 'buy' | 'sell'
export type OrderType = 'market' | 'limit'
export type PositionSide = 'long' | 'short'
export type OptionType = 'call' | 'put'

export interface Holding {
  qty: number
  avgCost: number
}

/** A short sale is tracked separately so the long-only ledger stays unchanged. */
export interface ShortHolding {
  qty: number
  avgPrice: number
}

export interface OptionContract {
  underlying: string
  type: OptionType
  strike: number
  expiry: number
}

export interface OptionHolding extends OptionContract {
  qty: number
  avgPremium: number
  side: PositionSide
}

/** Rounds float noise from strike inputs before using a strike as an identity. */
export function optionStrike(strike: number): number {
  return Number.isFinite(strike) ? Math.round(strike * 1e8) / 1e8 : strike
}

/** Canonical key for a paper option contract, shared by ledger, storage and analytics. */
export function optionContractKey(
  contract: Pick<OptionContract, 'underlying' | 'type' | 'strike' | 'expiry'>,
): string {
  return `${contract.underlying.trim().toUpperCase()}|${contract.type}|${optionStrike(contract.strike)}|${Math.round(contract.expiry)}`
}

export interface Portfolio {
  cash: number
  holdings: Record<string, Holding>
  /** Short spot positions, keyed by symbol. */
  shorts?: Record<string, ShortHolding>
  /** Paper option positions, keyed by contract. */
  options?: Record<string, OptionHolding>
  realized: number
  deposited: number
}

export type OrderIntent =
  | { kind: 'spot'; direction: PositionSide }
  | { kind: 'option'; optionType: OptionType; strike: number; expiry: number }

/** One indicator reading the setup saw when it fired. */
export interface IndicatorReading {
  label: string
  value: string
}

export interface Fill {
  id: string
  ts: number
  symbol: string
  side: Side
  qty: number
  price: number
  source: 'bot' | 'manual'
  reason: string
  pnl?: number
  /** The strategy that placed this fill, when the bot is the one trading. */
  strategy?: StrategyId
  /** The strategy's indicator values at the moment of the fill. */
  indicators?: IndicatorReading[]
  /** Agent-proposed exits locked in when the position was opened. */
  stopLoss?: number
  takeProfit?: number
  /** The reviewed proposal that opened this fill, when there was one. */
  proposalId?: string
  /** The model that best explains this fill, stamped when it was booked. */
  match?: FillMatch
  /** Whether this fill opened/closed a long or short spot position. */
  direction?: PositionSide
  /** Whether the fill added to or reduced the position. */
  action?: 'open' | 'close'
  /** The paper option contract behind this fill. */
  option?: OptionContract
}

/** A deposit or withdrawal, kept so the equity chart can separate capital from P&L. */
export interface CashFlow {
  id: string
  ts: number
  /** Positive for a deposit, negative for a withdrawal. */
  amount: number
}

/** A resting order held by the terminal until the market trades through it. */
export interface WorkingOrder {
  id: string
  ts: number
  symbol: string
  side: Side
  qty: number
  limit: number
  status: 'working' | 'filled' | 'cancelled'
  broker: string
  note: string
  /** A resting paper option order; its limit is a premium per contract unit. */
  option?: OptionContract
  /** A resting short-spot order. */
  direction?: PositionSide
  /** Agent-proposed exits carried until the limit fills. */
  stopLoss?: number
  takeProfit?: number
  /** The model that proposed the order, so the eventual fill keeps attribution. */
  strategy?: StrategyId
  indicators?: IndicatorReading[]
  /** The reviewed proposal behind this resting order, settled when it fills or cancels. */
  proposalId?: string
}

export type OrderResult =
  { ok: true; portfolio: Portfolio; pnl?: number } | { ok: false; error: string }

/** 2 basis points, charged on both sides like a retail broker. */
export const FEE = 0.0002
export const START_CASH = 100_000
/** Standard equity option multiplier. */
export const OPTION_MULTIPLIER = 100
/** Paper short margin as a share of the short notional. */
export const SHORT_MARGIN_PCT = 0.5
/** Maximum gross short notional as a multiple of net cash. */
export const MAX_SHORT_GROSS_PCT = 200
/** Paper written-option margin as a share of strike notional. */
export const OPTION_WRITE_MARGIN_PCT = 0.2
/** Maximum aggregate written-option margin as a share of deposited capital. */
export const MAX_OPTION_WRITE_MARGIN_PCT = 100
/** Paper maintenance margin on short spot liability. */
export const MAINTENANCE_MARGIN_PCT = 0.25

export function startingPortfolio(): Portfolio {
  return {
    cash: START_CASH,
    holdings: {},
    shorts: {},
    options: {},
    realized: 0,
    deposited: START_CASH,
  }
}

let flowCounter = 0

export function newCashFlow(amount: number, ts = Date.now()): CashFlow {
  flowCounter = (flowCounter + 1) % 1_000_000
  return { id: `flow-${ts.toString(36)}-${flowCounter.toString(36)}`, ts, amount }
}

/**
 * Adds or removes paper capital. Deposits raise cash and the deposited
 * baseline together, so "since open" P&L stays meaningful. Withdrawals are
 * limited to net contributions; trading profits stay in the account.
 */
export function adjustCash(portfolio: Portfolio, amount: number): OrderResult {
  if (!Number.isFinite(amount) || amount === 0) {
    return { ok: false, error: 'Enter an amount above zero.' }
  }
  const nextCash = portfolio.cash + amount
  const nextDeposited = portfolio.deposited + amount
  if (nextCash < -1e-9) {
    return { ok: false, error: 'You cannot withdraw more than the cash balance.' }
  }
  if (nextDeposited < -1e-9) {
    return { ok: false, error: 'You can withdraw capital you deposited, not trading profits.' }
  }
  return {
    ok: true,
    portfolio: { ...portfolio, cash: nextCash, deposited: Math.max(0, nextDeposited) },
  }
}

export function applyOrder(
  portfolio: Portfolio,
  symbol: string,
  marketPrice: number,
  side: Side,
  qty: number,
): OrderResult {
  if (!Number.isFinite(qty) || qty <= 0) {
    return { ok: false, error: 'Enter a quantity above zero.' }
  }
  if (!Number.isFinite(marketPrice) || marketPrice <= 0) {
    return { ok: false, error: 'No price available for this instrument.' }
  }
  const notional = qty * marketPrice
  const fee = notional * FEE
  const holdings = { ...portfolio.holdings }

  if (side === 'buy') {
    if (notional + fee > portfolio.cash + 1e-9) {
      return { ok: false, error: 'Not enough cash for this order.' }
    }
    const held = holdings[symbol] ?? { qty: 0, avgCost: 0 }
    const nextQty = held.qty + qty
    holdings[symbol] = {
      qty: nextQty,
      avgCost: (held.qty * held.avgCost + notional) / nextQty,
    }
    return {
      ok: true,
      portfolio: { ...portfolio, cash: portfolio.cash - notional - fee, holdings },
    }
  }

  const held = holdings[symbol]
  if (!held || held.qty + 1e-9 < qty) {
    return { ok: false, error: 'You do not hold that many units.' }
  }
  const pnl = (marketPrice - held.avgCost) * qty - fee
  const nextQty = held.qty - qty
  if (nextQty <= 1e-9) {
    delete holdings[symbol]
  } else {
    holdings[symbol] = { qty: nextQty, avgCost: held.avgCost }
  }
  return {
    ok: true,
    pnl,
    portfolio: {
      ...portfolio,
      cash: portfolio.cash + notional - fee,
      holdings,
      realized: portfolio.realized + pnl,
    },
  }
}

export function shortsOf(portfolio: Portfolio): Record<string, ShortHolding> {
  return portfolio.shorts ?? {}
}

export function optionsOf(portfolio: Portfolio): Record<string, OptionHolding> {
  return portfolio.options ?? {}
}

/** Positive liability of the short book at the supplied marks. */
export function shortLiability(
  portfolio: Portfolio,
  priceOf: (symbol: string) => number | undefined,
): number {
  return Object.entries(shortsOf(portfolio)).reduce(
    (sum, [symbol, short]) => sum + short.qty * (priceOf(symbol) ?? short.avgPrice),
    0,
  )
}

/** Signed option book value: long options positive, written options negative. */
export function optionMarketValue(
  portfolio: Portfolio,
  markOf: (contract: OptionContract) => number,
): number {
  return Object.values(optionsOf(portfolio)).reduce((sum, holding) => {
    const sign = holding.side === 'long' ? 1 : -1
    return sum + sign * holding.qty * markOf(holding) * OPTION_MULTIPLIER
  }, 0)
}

/**
 * Paper maintenance margin: a quarter of short spot liability plus the same
 * 20% written-option reserve used at entry, marked against the live underlying.
 */
export function maintenanceMargin(
  portfolio: Portfolio,
  priceOf: (symbol: string) => number | undefined,
): number {
  const shorts = Object.entries(shortsOf(portfolio)).reduce(
    (sum, [symbol, short]) =>
      sum + short.qty * (priceOf(symbol) ?? short.avgPrice) * MAINTENANCE_MARGIN_PCT,
    0,
  )
  const options = Object.values(optionsOf(portfolio)).reduce((sum, holding) => {
    if (holding.side !== 'short') return sum
    const spot = priceOf(holding.underlying) ?? holding.strike
    return (
      sum +
      holding.qty * Math.max(holding.strike, spot) * OPTION_MULTIPLIER * OPTION_WRITE_MARGIN_PCT
    )
  }, 0)
  return shorts + options
}

/** Net account value across the long, short and option books. */
export function portfolioEquity(
  portfolio: Portfolio,
  priceOf: (symbol: string) => number | undefined,
  optionMarkOf: (contract: OptionContract) => number = () => 0,
): number {
  return (
    portfolio.cash +
    Object.entries(portfolio.holdings).reduce(
      (sum, [symbol, held]) => sum + held.qty * (priceOf(symbol) ?? held.avgCost),
      0,
    ) -
    shortLiability(portfolio, priceOf) +
    optionMarketValue(portfolio, optionMarkOf)
  )
}

/**
 * Opens or closes a short spot position. A short sale credits proceeds and a
 * buy-back debits them; the separate short book keeps long holdings untouched.
 */
export function applyShortOrder(
  portfolio: Portfolio,
  symbol: string,
  marketPrice: number,
  side: Side,
  qty: number,
  opts: { force?: boolean } = {},
): OrderResult {
  if (!Number.isFinite(qty) || qty <= 0) {
    return { ok: false, error: 'Enter a quantity above zero.' }
  }
  if (!Number.isFinite(marketPrice) || marketPrice <= 0) {
    return { ok: false, error: 'No price available for this instrument.' }
  }
  const notional = qty * marketPrice
  const fee = notional * FEE
  const shorts = { ...shortsOf(portfolio) }
  const existing = shorts[symbol]

  if (side === 'sell') {
    const shortValue = Object.values(shorts).reduce(
      (sum, item) => sum + item.qty * (item === existing ? marketPrice : item.avgPrice),
      0,
    )
    const netCash = portfolio.cash - shortValue
    if (notional * SHORT_MARGIN_PCT + fee > netCash + 1e-9) {
      return { ok: false, error: 'Not enough net cash to margin this short.' }
    }
    if (shortValue + notional > Math.max(0, netCash) * (MAX_SHORT_GROSS_PCT / 100) + 1e-9) {
      return { ok: false, error: 'This short would exceed the paper gross-exposure cap.' }
    }
    const nextQty = (existing?.qty ?? 0) + qty
    shorts[symbol] = {
      qty: nextQty,
      avgPrice: existing ? (existing.qty * existing.avgPrice + notional) / nextQty : marketPrice,
    }
    return {
      ok: true,
      portfolio: {
        ...portfolio,
        cash: portfolio.cash + notional - fee,
        shorts,
      },
    }
  }

  if (!existing || existing.qty + 1e-9 < qty) {
    return { ok: false, error: 'You do not hold that many short units.' }
  }
  const nextCash = portfolio.cash - notional - fee
  if (nextCash < -1e-9 && !opts.force) {
    return { ok: false, error: 'Not enough cash to buy back this short.' }
  }
  const pnl = (existing.avgPrice - marketPrice) * qty - fee
  const nextQty = existing.qty - qty
  if (nextQty <= 1e-9) delete shorts[symbol]
  else shorts[symbol] = { ...existing, qty: nextQty }
  return {
    ok: true,
    pnl,
    portfolio: {
      ...portfolio,
      cash: nextCash,
      shorts,
      realized: portfolio.realized + pnl,
    },
  }
}

function contractKey(contract: OptionContract): string {
  return optionContractKey(contract)
}

/**
 * Buys or writes a paper option. Buying an existing short closes it; selling an
 * existing long closes it; otherwise the order opens or adds to that side.
 */
export function applyOptionOrder(
  portfolio: Portfolio,
  contract: OptionContract,
  side: Side,
  qty: number,
  premium: number,
  opts: { allowExpired?: boolean; force?: boolean; underlyingPrice?: number } = {},
): OrderResult {
  if (!Number.isFinite(qty) || qty <= 0) {
    return { ok: false, error: 'Enter a contract quantity above zero.' }
  }
  if (!Number.isFinite(premium) || premium < 0) {
    return { ok: false, error: 'No option premium is available.' }
  }
  if (!(contract.strike > 0) || (!opts.allowExpired && !(contract.expiry > Date.now()))) {
    return { ok: false, error: 'Choose a strike and a future expiry.' }
  }
  const key = contractKey(contract)
  const options = { ...optionsOf(portfolio) }
  const existing = options[key]
  const notional = qty * premium * OPTION_MULTIPLIER
  const fee = notional * FEE

  if (side === 'buy') {
    if (existing?.side === 'short') {
      if (existing.qty + 1e-9 < qty) {
        return { ok: false, error: 'You do not hold that many written contracts.' }
      }
      const nextCash = portfolio.cash - notional - fee
      if (nextCash < -1e-9 && !opts.force) {
        return { ok: false, error: 'Not enough cash to buy back this option.' }
      }
      const pnl = (existing.avgPremium - premium) * qty * OPTION_MULTIPLIER - fee
      const nextQty = existing.qty - qty
      if (nextQty <= 1e-9) delete options[key]
      else options[key] = { ...existing, qty: nextQty }
      return {
        ok: true,
        pnl,
        portfolio: {
          ...portfolio,
          cash: nextCash,
          options,
          realized: portfolio.realized + pnl,
        },
      }
    }
    if (notional + fee > portfolio.cash + 1e-9) {
      return { ok: false, error: 'Not enough cash for this option premium.' }
    }
    const nextQty = (existing?.qty ?? 0) + qty
    options[key] = {
      ...contract,
      side: 'long',
      qty: nextQty,
      avgPremium: existing
        ? (existing.qty * existing.avgPremium + qty * premium) / nextQty
        : premium,
    }
    return {
      ok: true,
      portfolio: { ...portfolio, cash: portfolio.cash - notional - fee, options },
    }
  }

  if (existing?.side === 'long') {
    if (existing.qty + 1e-9 < qty) {
      return { ok: false, error: 'You do not hold that many long contracts.' }
    }
    const pnl = (premium - existing.avgPremium) * qty * OPTION_MULTIPLIER - fee
    const nextQty = existing.qty - qty
    if (nextQty <= 1e-9) delete options[key]
    else options[key] = { ...existing, qty: nextQty }
    return {
      ok: true,
      pnl,
      portfolio: {
        ...portfolio,
        cash: portfolio.cash + notional - fee,
        options,
        realized: portfolio.realized + pnl,
      },
    }
  }

  const writtenMargin = Object.values(options).reduce((sum, item) => {
    if (item.side !== 'short') return sum
    const spot =
      item.underlying === contract.underlying && (opts.underlyingPrice ?? 0) > 0
        ? opts.underlyingPrice!
        : item.avgPremium
    return (
      sum + item.qty * Math.max(item.strike, spot) * OPTION_MULTIPLIER * OPTION_WRITE_MARGIN_PCT
    )
  }, 0)
  const marginBase =
    Number.isFinite(opts.underlyingPrice) && (opts.underlyingPrice ?? 0) > 0
      ? Math.max(contract.strike, opts.underlyingPrice!)
      : Math.max(contract.strike, premium)
  const margin = qty * marginBase * OPTION_MULTIPLIER * OPTION_WRITE_MARGIN_PCT
  if (margin + fee > portfolio.cash + 1e-9) {
    return { ok: false, error: 'Not enough cash to margin this written option.' }
  }
  if (
    writtenMargin + margin >
    Math.max(0, portfolio.deposited) * (MAX_OPTION_WRITE_MARGIN_PCT / 100) + 1e-9
  ) {
    return { ok: false, error: 'This write would exceed the paper option-margin cap.' }
  }
  const nextQty = (existing?.qty ?? 0) + qty
  options[key] = {
    ...contract,
    side: 'short',
    qty: nextQty,
    avgPremium: existing ? (existing.qty * existing.avgPremium + qty * premium) / nextQty : premium,
  }
  return {
    ok: true,
    portfolio: { ...portfolio, cash: portfolio.cash + notional - fee, options },
  }
}

/** Paper option positions whose expiry has passed. */
export function expiredOptions(portfolio: Portfolio, now = Date.now()): OptionHolding[] {
  return Object.values(optionsOf(portfolio)).filter((option) => option.expiry <= now)
}

/** A buy limit fills at or below its price, a sell limit at or above it. */
export function limitReached(order: WorkingOrder, marketPrice: number): boolean {
  return order.side === 'buy' ? marketPrice <= order.limit : marketPrice >= order.limit
}

/** A long stop must sit below entry and its target above; a short is reversed. */
export function validExitLevels(
  side: Side,
  entry: number,
  stopLoss?: number,
  takeProfit?: number,
): boolean {
  if (!Number.isFinite(entry) || entry <= 0) return false
  if (
    stopLoss !== undefined &&
    (!Number.isFinite(stopLoss) ||
      stopLoss <= 0 ||
      (side === 'buy' ? stopLoss >= entry : stopLoss <= entry))
  ) {
    return false
  }
  if (
    takeProfit !== undefined &&
    (!Number.isFinite(takeProfit) ||
      takeProfit <= 0 ||
      (side === 'buy' ? takeProfit <= entry : takeProfit >= entry))
  ) {
    return false
  }
  return true
}
