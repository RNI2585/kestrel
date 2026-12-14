import { describe, expect, it } from 'vitest'
import { proposeExitLevels } from '../agents'
import type { Instrument } from '../market'

function instrument(): Instrument {
  const history = Array.from({ length: 120 }, (_, i) => 100 + i * 0.1 + Math.sin(i / 7) * 0.6)
  return {
    symbol: 'XAU',
    name: 'Gold spot',
    cls: 'Metals',
    dp: 2,
    price: history[history.length - 1],
    prevClose: history[history.length - 2],
    history,
    vol: 0.002,
    base: 100,
    live: true,
    source: 'Test feed',
    liveAt: Date.now(),
    historyVerified: true,
  }
}

describe('agent exit proposals', () => {
  it('proposes a stop below entry and a target above it with a sane R:R', () => {
    const ins = instrument()
    const exits = proposeExitLevels({
      side: 'buy',
      entry: ins.price,
      instrument: ins,
      risk: { riskPct: 1, stopLossPct: 2, takeProfitPct: 6 },
    })
    expect(exits.stopLoss).toBeLessThan(ins.price)
    expect(exits.takeProfit).toBeGreaterThan(ins.price)
    expect(exits.stopLossPct).toBeGreaterThanOrEqual(0.8)
    expect(exits.stopLossPct).toBeLessThanOrEqual(8)
    expect(exits.rr).toBeGreaterThanOrEqual(1.8)
    expect(exits.rationale).toMatch(/ATLAS|VOLT|DELTA|TAURUS/)
  })

  it('inverts the levels for a short', () => {
    const ins = instrument()
    const exits = proposeExitLevels({
      side: 'sell',
      entry: ins.price,
      instrument: ins,
      risk: { riskPct: 1, stopLossPct: 2, takeProfitPct: 5 },
    })
    expect(exits.stopLoss).toBeGreaterThan(ins.price)
    expect(exits.takeProfit).toBeLessThan(ins.price)
    expect(exits.rr).toBeGreaterThan(0)
  })

  it('returns no levels when the entry is invalid', () => {
    const exits = proposeExitLevels({
      side: 'buy',
      entry: 0,
      instrument: instrument(),
      risk: { riskPct: 1, stopLossPct: 2, takeProfitPct: 6 },
    })
    expect(exits.stopLoss).toBe(0)
    expect(exits.takeProfit).toBe(0)
    expect(exits.rr).toBe(0)
  })
})
