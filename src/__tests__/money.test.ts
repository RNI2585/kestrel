import { describe, expect, it } from 'vitest'
import {
  FEE,
  START_CASH,
  adjustCash,
  applyOrder,
  limitReached,
  startingPortfolio,
  validExitLevels,
} from '../trade'
import { exitForFill, exitHit, exitsFrom, trailExit } from '../exits'
import type { WorkingOrder } from '../trade'

const order = (over: Partial<WorkingOrder> = {}): WorkingOrder => ({
  id: 'o1',
  ts: 0,
  symbol: 'BTC',
  side: 'buy',
  qty: 1,
  limit: 100,
  status: 'working',
  broker: 'paper',
  note: '',
  ...over,
})

describe('applyOrder', () => {
  it('charges the fee on a buy and keeps the average cost at the fill', () => {
    const result = applyOrder(startingPortfolio(), 'BTC', 100, 'buy', 10)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.portfolio.holdings.BTC).toEqual({ qty: 10, avgCost: 100 })
    expect(result.portfolio.cash).toBeCloseTo(START_CASH - 1000 - 1000 * FEE, 8)
    expect(result.portfolio.realized).toBe(0)
  })

  it('realises profit net of the exit fee on a sell', () => {
    const bought = applyOrder(startingPortfolio(), 'BTC', 100, 'buy', 10)
    if (!bought.ok) throw new Error('buy should fill')
    const sold = applyOrder(bought.portfolio, 'BTC', 110, 'sell', 10)
    expect(sold.ok).toBe(true)
    if (!sold.ok) return
    expect(sold.pnl).toBeCloseTo(100 - 1100 * FEE, 8)
    expect(sold.portfolio.holdings.BTC).toBeUndefined()
    expect(sold.portfolio.cash).toBeCloseTo(START_CASH - 1000 - 1000 * FEE + 1100 - 1100 * FEE, 8)
  })

  it('weights the average cost when adding to a position', () => {
    const first = applyOrder(startingPortfolio(), 'BTC', 100, 'buy', 1)
    if (!first.ok) throw new Error('buy should fill')
    const second = applyOrder(first.portfolio, 'BTC', 200, 'buy', 1)
    if (!second.ok) throw new Error('second buy should fill')
    expect(second.portfolio.holdings.BTC.avgCost).toBeCloseTo(150, 8)
  })

  it('refuses a buy the cash cannot cover', () => {
    const result = applyOrder(startingPortfolio(), 'BTC', 100, 'buy', 2000)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/cash/i)
  })

  it('refuses a sell larger than the position', () => {
    const bought = applyOrder(startingPortfolio(), 'BTC', 100, 'buy', 1)
    if (!bought.ok) throw new Error('buy should fill')
    const result = applyOrder(bought.portfolio, 'BTC', 100, 'sell', 2)
    expect(result.ok).toBe(false)
  })

  it('refuses non-positive quantities and unusable prices', () => {
    expect(applyOrder(startingPortfolio(), 'BTC', 100, 'buy', 0).ok).toBe(false)
    expect(applyOrder(startingPortfolio(), 'BTC', 0, 'buy', 1).ok).toBe(false)
  })
})

describe('validExitLevels', () => {
  it('accepts levels on the correct side of the fill', () => {
    expect(validExitLevels('buy', 100, 95, 110)).toBe(true)
    expect(validExitLevels('sell', 100, 105, 90)).toBe(true)
    expect(validExitLevels('buy', 100)).toBe(true)
  })

  it('rejects a stop or target on the wrong side of the fill', () => {
    expect(validExitLevels('buy', 100, 105, 110)).toBe(false)
    expect(validExitLevels('buy', 100, 95, 90)).toBe(false)
    expect(validExitLevels('sell', 100, 95, 90)).toBe(false)
    expect(validExitLevels('sell', 100, 105, 110)).toBe(false)
    expect(validExitLevels('buy', 0, 1, 2)).toBe(false)
  })
})

describe('limitReached', () => {
  it('fills a buy at or below its limit and a sell at or above it', () => {
    expect(limitReached(order({ side: 'buy', limit: 100 }), 99)).toBe(true)
    expect(limitReached(order({ side: 'buy', limit: 100 }), 100)).toBe(true)
    expect(limitReached(order({ side: 'buy', limit: 100 }), 101)).toBe(false)
    expect(limitReached(order({ side: 'sell', limit: 100 }), 101)).toBe(true)
    expect(limitReached(order({ side: 'sell', limit: 100 }), 99)).toBe(false)
  })
})

describe('attached exits', () => {
  const risk = { riskPct: 2, stopLossPct: 2.5, takeProfitPct: 6 }

  it('rounds the stop below and the target above the entry', () => {
    expect(exitsFrom(100, risk, 2)).toEqual({ stopLoss: 97.5, takeProfit: 106 })
  })

  it('reports whichever level the tape traded through', () => {
    const exit = exitsFrom(100, risk, 2)
    expect(exitHit(exit, 97.4)).toBe('stop')
    expect(exitHit(exit, 97.5)).toBe('stop')
    expect(exitHit(exit, 106)).toBe('target')
    expect(exitHit(exit, 101)).toBeNull()
    expect(exitHit(undefined, 50)).toBeNull()
  })

  it('keeps the strategy trailing stop and the opening review on a filled exit', () => {
    const exit = exitForFill(
      { side: 'buy', price: 100, stopLoss: 95, takeProfit: 110, proposalId: 'prop-1' },
      100,
      { ...risk, trailPct: 1.5 },
      2,
    )
    expect(exit).toEqual({
      stopLoss: 95,
      takeProfit: 110,
      entry: 100,
      trailPct: 1.5,
      proposalId: 'prop-1',
    })
  })

  it('falls back to the strategy exits when explicit levels are on the wrong side', () => {
    const exit = exitForFill(
      { side: 'buy', price: 100, stopLoss: 105, takeProfit: 110 },
      100,
      risk,
      2,
    )
    expect(exit).toEqual(exitsFrom(100, risk, 2))
  })

  it('attaches a trailing stop when the strategy asks for one', () => {
    expect(exitsFrom(100, { ...risk, trailPct: 1.5 }, 2)).toEqual({
      stopLoss: 97.5,
      takeProfit: 106,
      entry: 100,
      trailPct: 1.5,
    })
  })

  it('ratchets the stop only after profit and never loosens it', () => {
    const exit = exitsFrom(100, { ...risk, trailPct: 2 }, 2)
    expect(trailExit(exit, 100, 2)).toBeNull()
    expect(trailExit(exit, 99, 2)).toBeNull()
    expect(trailExit(exit, 101, 2)).toEqual({ ...exit, stopLoss: 98.98 })
    expect(trailExit({ ...exit, stopLoss: 99 }, 101, 2)).toBeNull()
  })

  it('leaves a fixed stop alone', () => {
    expect(trailExit(exitsFrom(100, risk, 2), 120, 2)).toBeNull()
  })
})

describe('short exits', () => {
  const risk = { riskPct: 2, stopLossPct: 2.5, takeProfitPct: 6 }

  it('places a short stop above and a target below the entry', () => {
    expect(exitsFrom(100, risk, 2, 'sell')).toEqual({
      stopLoss: 102.5,
      takeProfit: 94,
      side: 'sell',
    })
  })

  it('derives a short exit from a sell fill', () => {
    const exit = exitForFill({ side: 'sell', price: 100 }, 100, risk, 2)
    expect(exit.stopLoss).toBeGreaterThan(100)
    expect(exit.takeProfit).toBeLessThan(100)
    expect(exit.side).toBe('sell')
  })

  it('hits a short stop on a rally and a target on a selloff', () => {
    const exit = exitsFrom(100, risk, 2, 'sell')
    expect(exitHit(exit, 101)).toBeNull()
    expect(exitHit(exit, 103)).toBe('stop')
    expect(exitHit(exit, 93)).toBe('target')
  })

  it('ratchets a short trailing stop downward as price falls', () => {
    const exit = exitsFrom(100, { ...risk, trailPct: 2 }, 2, 'sell')
    expect(trailExit(exit, 101, 2)).toBeNull()
    expect(trailExit(exit, 99, 2)).toEqual({ ...exit, stopLoss: 100.98 })
    expect(trailExit(exit, 98, 2)).toEqual({ ...exit, stopLoss: 99.96 })
    expect(trailExit({ ...exit, stopLoss: 90 }, 90, 2)).toBeNull()
  })
})

describe('adjustCash', () => {
  it('adds a deposit to cash and the deposited baseline together', () => {
    const result = adjustCash(startingPortfolio(), 2500)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.portfolio.cash).toBe(START_CASH + 2500)
    expect(result.portfolio.deposited).toBe(START_CASH + 2500)
  })

  it('returns deposited capital without touching profits', () => {
    const result = adjustCash(startingPortfolio(), -4000)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.portfolio.cash).toBe(START_CASH - 4000)
    expect(result.portfolio.deposited).toBe(START_CASH - 4000)
  })

  it('rejects zero, overdrawing cash and withdrawing more than was deposited', () => {
    expect(adjustCash(startingPortfolio(), 0).ok).toBe(false)
    expect(adjustCash(startingPortfolio(), -START_CASH - 1).ok).toBe(false)
    expect(adjustCash({ ...startingPortfolio(), deposited: 1000 }, -2000).ok).toBe(false)
  })
})
