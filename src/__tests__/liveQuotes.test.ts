import { describe, expect, it } from 'vitest'
import { mergeQuoteSources } from '../liveQuotes'
import type { QuoteUpdate } from '../market'

function quote(source: string, price: number): QuoteUpdate {
  return { price, source, at: 1000, kind: 'snapshot' }
}

describe('live quote precedence', () => {
  it('lets later sources override earlier sources for the same symbol', () => {
    const merged = mergeQuoteSources(
      { BTC: quote('Kraken', 100) },
      { BTC: quote('Coinbase', 101), AAPL: quote('NYSE', 200) },
      { XAU: quote('gold-api', 2400) },
    )
    expect(merged.BTC.source).toBe('Coinbase')
    expect(merged.BTC.price).toBe(101)
    expect(merged.AAPL.source).toBe('NYSE')
    expect(merged.XAU.source).toBe('gold-api')
  })
})
