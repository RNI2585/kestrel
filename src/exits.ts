import type { RiskSettings } from './bot'
import { validExitLevels, type Side } from './trade'

/**
 * The stop and target a position was opened with, held as absolute prices so
 * a setup's exits travel with the trade rather than with whatever strategy is
 * armed later. The bot closes the position when either level trades.
 */
export interface PositionExit {
  stopLoss: number
  takeProfit: number
  /** The fill the levels were built around, used by a trailing stop. */
  entry?: number
  /** How far behind the best price the stop follows, in percent. 0 is off. */
  trailPct?: number
  /** The reviewed entry that opened this position, for exit attribution. */
  proposalId?: string
  /** Short books invert both the stop and the target comparison. */
  side?: Side
}

export type ExitBook = Record<string, PositionExit>

function roundTo(value: number, dp: number): number {
  return Number(value.toFixed(dp))
}

/** Turns the risk percentages of a setup into prices around the entry fill. */
export function exitsFrom(
  entry: number,
  risk: RiskSettings,
  dp: number,
  side: Side = 'buy',
): PositionExit {
  const direction = side === 'buy' ? 1 : -1
  const exit: PositionExit = {
    stopLoss: roundTo(entry * (1 - direction * (risk.stopLossPct / 100)), dp),
    takeProfit: roundTo(entry * (1 + direction * (risk.takeProfitPct / 100)), dp),
    ...(side === 'sell' ? { side: 'sell' as const } : {}),
  }
  if (risk.trailPct && risk.trailPct > 0) {
    exit.entry = entry
    exit.trailPct = risk.trailPct
  }
  return exit
}

/**
 * Ratchets a trailing stop toward the best price seen. It only tightens, only
 * once the trade is in profit, and never moves the target. Null means no
 * change, so the scan loop can leave the book untouched.
 */
export function trailExit(exit: PositionExit, price: number, dp: number): PositionExit | null {
  if (!exit.trailPct || exit.trailPct <= 0 || !exit.entry || exit.entry <= 0) return null
  if (!Number.isFinite(price)) return null
  if (exit.side === 'sell') {
    if (price >= exit.entry) return null
    const nextStop = roundTo(price * (1 + exit.trailPct / 100), dp)
    if (nextStop >= exit.stopLoss) return null
    return { ...exit, stopLoss: nextStop }
  }
  if (price <= exit.entry) return null
  const nextStop = roundTo(price * (1 - exit.trailPct / 100), dp)
  if (nextStop <= exit.stopLoss) return null
  return { ...exit, stopLoss: nextStop }
}

/** The exit levels to attach after a fill, preserving the strategy's trailing stop. */
export function exitForFill(
  fill: {
    side: Side
    price: number
    stopLoss?: number
    takeProfit?: number
    proposalId?: string
  },
  avgCost: number,
  risk: RiskSettings,
  dp: number,
): PositionExit {
  const trail =
    risk.trailPct && risk.trailPct > 0 ? { trailPct: risk.trailPct, entry: fill.price } : {}
  const levels =
    fill.stopLoss &&
    fill.takeProfit &&
    validExitLevels(fill.side, fill.price, fill.stopLoss, fill.takeProfit)
      ? { stopLoss: fill.stopLoss, takeProfit: fill.takeProfit }
      : exitsFrom(avgCost, risk, dp, fill.side)
  return {
    ...levels,
    ...trail,
    ...(fill.proposalId ? { proposalId: fill.proposalId } : {}),
    ...(fill.side === 'sell' ? { side: 'sell' as const } : {}),
  }
}

/** Which attached exit the tape has traded through, if any. */
export function exitHit(exit: PositionExit | undefined, price: number): 'stop' | 'target' | null {
  if (!exit) return null
  if (exit.side === 'sell') {
    if (exit.stopLoss > 0 && price >= exit.stopLoss) return 'stop'
    if (exit.takeProfit > 0 && price <= exit.takeProfit) return 'target'
    return null
  }
  if (exit.stopLoss > 0 && price <= exit.stopLoss) return 'stop'
  if (exit.takeProfit > 0 && price >= exit.takeProfit) return 'target'
  return null
}
