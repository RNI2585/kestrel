import { beforeEach, describe, expect, it } from 'vitest'
import {
  cachedOptionMark,
  clearOptionChainCache,
  parseOptionChain,
  providerMark,
  rememberChain,
} from '../optionChain'

const expiry = 1_797_984_000_000
const payload = {
  optionChain: {
    result: [
      {
        expirationDates: [1_797_984_000, 1_798_070_400],
        options: [
          {
            expirationDate: 1_797_984_000,
            calls: [
              {
                strike: 200,
                bid: 2.1,
                ask: 2.3,
                lastPrice: 2.2,
                impliedVolatility: 0.32,
                volume: 12,
                openInterest: 300,
              },
            ],
            puts: [{ strike: 200, bid: 1.1, ask: 1.3, lastPrice: 1.2 }],
          },
        ],
      },
    ],
  },
}

beforeEach(clearOptionChainCache)

describe('option chain provider', () => {
  it('normalizes Yahoo calls and puts', () => {
    const chain = parseOptionChain(payload, 'aapl', expiry)
    expect(chain).toMatchObject({ underlying: 'AAPL', source: 'Yahoo Finance' })
    expect(chain?.expiries).toEqual([expiry, 1_798_070_400_000])
    expect(chain?.quotes).toHaveLength(2)
  })

  it('marks a contract at the bid/ask midpoint and caches it', () => {
    const chain = parseOptionChain(payload, 'AAPL', expiry)!
    expect(
      providerMark(chain, { underlying: 'AAPL', type: 'call', strike: 200, expiry }),
    ).toBeCloseTo(2.2)
    expect(
      providerMark(chain, { underlying: 'AAPL', type: 'put', strike: 200, expiry }),
    ).toBeCloseTo(1.2)
    rememberChain(chain)
    expect(cachedOptionMark({ underlying: 'AAPL', type: 'call', strike: 200, expiry })).toBeCloseTo(
      2.2,
    )
    expect(
      cachedOptionMark({ underlying: 'AAPL', type: 'call', strike: 205, expiry }),
    ).toBeUndefined()
  })

  it('returns null for malformed or empty payloads', () => {
    expect(parseOptionChain({}, 'AAPL')).toBeNull()
    expect(parseOptionChain({ optionChain: { result: [{ options: [] }] } }, 'AAPL')).toBeNull()
  })
})
