import { describe, expect, it } from 'vitest'
import { DEFAULT_BOT, matchStrategyToMarket } from '../bot'
import type { Instrument } from '../market'
import { scanMarkets } from '../scan'

function instrument(): Instrument {
  return {
    symbol: 'TEST',
    name: 'Test market',
    cls: 'Stocks',
    dp: 2,
    price: 100,
    prevClose: 99,
    history: Array.from({ length: 400 }, (_, index) => 100 + Math.sin(index / 8) * 2),
    vol: 0.001,
    base: 100,
  }
}

describe('market scan', () => {
  it('reuses the same signal set for votes and the strategy recommendation', () => {
    const market = instrument()
    const [row] = scanMarkets([market], DEFAULT_BOT, 'All')
    expect(row.recommendation).toEqual(matchStrategyToMarket(market, DEFAULT_BOT))
    expect(row.votes.length).toBeGreaterThan(0)
  })
})
