import { describe, expect, it } from 'vitest'
import { toCsv } from '../csv'

describe('CSV export', () => {
  it('joins rows and escapes commas, quotes and newlines', () => {
    expect(
      toCsv([
        ['symbol', 'note'],
        ['XAU', 'entry, after pullback'],
        ['AAPL', 'said "wait"'],
        ['NVDA', 'line one\nline two'],
      ]),
    ).toBe(
      'symbol,note\nXAU,"entry, after pullback"\nAAPL,"said ""wait"""\nNVDA,"line one\nline two"',
    )
  })

  it('turns nullish values into empty cells', () => {
    expect(toCsv([[null, undefined, 0, false]])).toBe(',,0,false')
  })

  it('neutralises spreadsheet formulas without touching numbers', () => {
    expect(toCsv([['=HYPERLINK("https://evil.test")', -5, '+cmd', '@SUM(A1)']])).toBe(
      `"'=HYPERLINK(""https://evil.test"")",-5,'+cmd,'@SUM(A1)`,
    )
  })
})
