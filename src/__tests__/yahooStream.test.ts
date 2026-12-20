import { describe, expect, it } from 'vitest'
import { registerStockSymbol } from '../market'
import { deskFromYahoo, yahooPricing, yahooStreamSymbol } from '../yahooStream'

const frame = JSON.stringify({
  type: 'pricing',
  message: 'CgRBQVBMFWbm9kKFAQAA8EI=',
})

describe('Yahoo pricing stream', () => {
  it('decodes the protobuf price and previous close', () => {
    expect(yahooPricing(frame)).toMatchObject({
      symbol: 'AAPL',
      prevClose: 120,
    })
    expect(yahooPricing(frame)?.price).toBeCloseTo(123.45, 4)
  })

  it('maps desk symbols to Yahoo tickers and back', () => {
    registerStockSymbol('BRK.A')
    expect(yahooStreamSymbol('WTI')).toBe('CL=F')
    expect(yahooStreamSymbol('BRK.A')).toBe('BRK-A')
    expect(yahooStreamSymbol('EURUSD')).toBe('EURUSD=X')
    expect(deskFromYahoo('CL=F')).toBe('WTI')
    expect(deskFromYahoo('EURUSD=X')).toBe('EURUSD')
    expect(deskFromYahoo('BRK-A')).toBe('BRK.A')
  })

  it('ignores non-pricing and malformed frames', () => {
    expect(yahooPricing('{"type":"heartbeat"}')).toBeNull()
    expect(yahooPricing('{"type":"pricing","message":"not-base64"}')).toBeNull()
    expect(yahooPricing('not json')).toBeNull()
  })
})
