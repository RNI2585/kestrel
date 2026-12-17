import { describe, expect, it } from 'vitest'
import { parseYahooNews, scoreHeadlines, sentimentLabel, sentimentSymbol } from '../sentiment'

describe('news sentiment', () => {
  it('maps desk symbols to provider tickers', () => {
    expect(sentimentSymbol('BTC')).toBe('BTC-USD')
    expect(sentimentSymbol('XAU')).toBe('GC=F')
    expect(sentimentSymbol('AAPL')).toBe('AAPL')
  })

  it('scores positive and negative headlines in a bounded range', () => {
    expect(scoreHeadlines([{ title: 'Shares surge after strong earnings beat' }])).toBeGreaterThan(
      0,
    )
    expect(scoreHeadlines([{ title: 'Shares plunge on weak demand and losses' }])).toBeLessThan(0)
    expect(scoreHeadlines([{ title: 'Company schedules annual meeting' }])).toBe(0)
    expect(sentimentLabel(0.4)).toBe('bullish')
    expect(sentimentLabel(-0.4)).toBe('bearish')
    expect(sentimentLabel(0)).toBe('neutral')
  })

  it('parses Yahoo news into a bounded snapshot', () => {
    const snapshot = parseYahooNews(
      {
        news: [
          {
            title: 'Bitcoin rally continues as buyers return',
            publisher: 'Test Wire',
            link: 'https://example.test/btc',
            providerPublishTime: 1_700_000_000,
          },
          { title: '', publisher: 'ignored' },
        ],
      },
      'BTC',
      1_700_000_000_000,
    )

    expect(snapshot).not.toBeNull()
    expect(snapshot?.symbol).toBe('BTC')
    expect(snapshot?.headlines).toHaveLength(1)
    expect(snapshot?.label).toBe('bullish')
    expect(snapshot?.source).toBe('Yahoo Finance news')
    expect(snapshot?.fetchedAt).toBe(1_700_000_000_000)
  })

  it('returns null for an empty or malformed feed', () => {
    expect(parseYahooNews(null, 'BTC')).toBeNull()
    expect(parseYahooNews({ news: [] }, 'BTC')).toBeNull()
    expect(parseYahooNews({ news: [{ publisher: 'No title' }] }, 'BTC')).toBeNull()
  })
})
