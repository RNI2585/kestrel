/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it } from 'vitest'
import {
  emptyBrokerReconciliation,
  loadBrokerReconciliation,
  saveBrokerReconciliation,
} from '../brokerReconciliation'
import { adoptLegacyStorage, setActiveScope } from '../localScope'

beforeEach(() => localStorage.clear())

describe('broker reconciliation persistence', () => {
  it('round-trips pending exits and buy reservations', () => {
    adoptLegacyStorage({ provider: 'password', email: 'trader@example.com', since: 1 })
    saveBrokerReconciliation({
      exits: [{ symbol: 'BTC', at: 10 }],
      reservations: [
        {
          id: 'buy-1',
          assetClass: 'Stocks',
          symbol: 'AAPL',
          notional: 1000,
          opensPosition: true,
          expiresAt: Date.now() + 60_000,
          at: 10,
        },
      ],
    })
    const loaded = loadBrokerReconciliation()
    expect(loaded.exits).toEqual([{ symbol: 'BTC', at: 10 }])
    expect(loaded.reservations[0]).toMatchObject({
      id: 'buy-1',
      assetClass: 'Stocks',
      symbol: 'AAPL',
      notional: 1000,
      opensPosition: true,
    })
  })

  it('drops malformed entries and is isolated by profile', () => {
    adoptLegacyStorage({ provider: 'password', email: 'one@example.com', since: 1 })
    saveBrokerReconciliation({
      exits: [{ symbol: 'BTC', at: 1 }, { symbol: 'bad symbol' } as never],
      reservations: [{ id: 'nope' } as never],
    })
    expect(loadBrokerReconciliation()).toMatchObject({
      exits: [{ symbol: 'BTC' }],
      reservations: [],
    })

    setActiveScope({ provider: 'password', email: 'two@example.com', since: 2 })
    expect(loadBrokerReconciliation()).toEqual(emptyBrokerReconciliation())
  })
})
