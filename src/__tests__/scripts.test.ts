import { describe, expect, it } from 'vitest'
import { describeStep, parseScript, stepCode } from '../scripts'

const SYMBOLS = ['AAPL', 'NVDA', 'TSLA', 'MSFT', 'JPM', 'XAU', 'XAG', 'XPT', 'BTC', 'ETH', 'SOL']

describe('plain-English scripts', () => {
  it('reads two orders from one sentence and a focus step', () => {
    const parsed = parseScript('Buy 2 XAU and 3 JPM at market, then focus XAU.', SYMBOLS)

    expect(parsed.problems).toEqual([])
    expect(parsed.steps).toEqual([
      { kind: 'order', symbol: 'XAU', side: 'buy', qty: 2, limit: undefined },
      { kind: 'order', symbol: 'JPM', side: 'buy', qty: 3, limit: undefined },
      { kind: 'select', symbol: 'XAU' },
    ])
  })

  it('merges risk, stop and target from adjacent clauses', () => {
    const parsed = parseScript(
      'Use breakout, set 2% risk with a 3% stop and an 8% target, then start the bot.',
      SYMBOLS,
    )

    expect(parsed.problems).toEqual([])
    expect(parsed.steps).toEqual([
      { kind: 'strategy', strategy: 'breakout' },
      { kind: 'risk', riskPct: 2, stopLossPct: 3, takeProfitPct: 8 },
      { kind: 'bot', running: true },
    ])
  })

  it('distinguishes closing a position from selling a size, and pauses the bot', () => {
    const parsed = parseScript(
      'Close my BTC position, sell 0.5 ETH at limit 2300, then pause the bot.',
      SYMBOLS,
    )

    expect(parsed.problems).toEqual([])
    expect(parsed.steps).toEqual([
      { kind: 'close', symbol: 'BTC' },
      { kind: 'order', symbol: 'ETH', side: 'sell', qty: 0.5, limit: 2300 },
      { kind: 'bot', running: false },
    ])
  })

  it('recognizes the support, ICT and pip models by name', () => {
    const cases: [string, string][] = [
      ['support', 'support'],
      ['ICT liquidity sweep', 'ict'],
      ['pips', 'pips'],
    ]
    for (const [text, strategy] of cases) {
      expect(parseScript(`Use ${text}`, SYMBOLS).steps).toContainEqual({
        kind: 'strategy',
        strategy,
      })
    }
  })

  it('reports an unlisted symbol instead of guessing', () => {
    const parsed = parseScript('buy 2 XYZ', SYMBOLS)
    expect(parsed.steps).toEqual([])
    expect(parsed.problems.join(' ')).toMatch(/could not find a listed symbol/i)
  })

  it('reports a clause it does not understand', () => {
    const parsed = parseScript('do something clever', SYMBOLS)
    expect(parsed.steps).toEqual([])
    expect(parsed.problems.join(' ')).toMatch(/did not understand/i)
  })
})

describe('script code rendering', () => {
  it('renders a limit order with a quoted symbol and price', () => {
    expect(stepCode({ kind: 'order', symbol: 'ETH', side: 'sell', qty: 0.5, limit: 2300 })).toBe(
      "await kestrel.limit('ETH', 'sell', 0.5, 2300)",
    )
  })

  it('describes steps in plain English', () => {
    expect(describeStep({ kind: 'bot', running: true })).toBe('Start the bot')
    expect(describeStep({ kind: 'route', to: 'broker' })).toMatch(/linked broker/i)
  })
})
