import type { StrategyId } from './bot'
import type { FillMatch } from './match'

export type Side = 'buy' | 'sell'
export type OrderType = 'market' | 'limit'

export interface Holding {
  qty: number
  avgCost: number
}

export interface Portfolio {
  cash: number
  holdings: Record<string, Holding>
  realized: number
  deposited: number
}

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

export function startingPortfolio(): Portfolio {
  return { cash: START_CASH, holdings: {}, realized: 0, deposited: START_CASH }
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
