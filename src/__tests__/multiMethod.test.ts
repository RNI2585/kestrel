import { describe, expect, it } from 'vitest'
import {
  FEE,
  OPTION_MULTIPLIER,
  applyOptionOrder,
  applyShortOrder,
  maintenanceMargin,
  optionMarketValue,
  portfolioEquity,
  shortsOf,
  startingPortfolio,
  type OptionContract,
} from '../trade'
import {
  annualVolatility,
  optionContractLabel,
  optionGreeks,
  optionIntrinsic,
  optionKey,
  optionPremium,
} from '../options'

const contract = (overrides: Partial<OptionContract> = {}): OptionContract => ({
  underlying: 'AAPL',
  type: 'call',
  strike: 100,
  expiry: Date.now() + 7 * 24 * 60 * 60 * 1000,
  ...overrides,
})

describe('short spot ledger', () => {
  it('opens a short, credits proceeds and keeps equity net of the liability', () => {
    const opened = applyShortOrder(startingPortfolio(), 'AAPL', 100, 'sell', 10)
    expect(opened.ok).toBe(true)
    if (!opened.ok) return
    expect(shortsOf(opened.portfolio).AAPL).toMatchObject({ qty: 10, avgPrice: 100 })
    expect(opened.portfolio.cash).toBeCloseTo(100_000 + 1000 - 1000 * FEE)
    expect(portfolioEquity(opened.portfolio, () => 100)).toBeCloseTo(100_000 - 1000 * FEE)
  })

  it('books a profit when a short is covered lower', () => {
    const opened = applyShortOrder(startingPortfolio(), 'AAPL', 100, 'sell', 10)
    if (!opened.ok) throw new Error(opened.error)
    const covered = applyShortOrder(opened.portfolio, 'AAPL', 90, 'buy', 10)
    expect(covered.ok).toBe(true)
    if (!covered.ok) return
    expect(covered.pnl).toBeCloseTo(100 - 900 * FEE)
    expect(shortsOf(covered.portfolio).AAPL).toBeUndefined()
    expect(covered.portfolio.realized).toBeCloseTo(covered.pnl ?? 0)
  })

  it('books a loss when a short is covered higher and refuses to over-cover', () => {
    const opened = applyShortOrder(startingPortfolio(), 'AAPL', 100, 'sell', 10)
    if (!opened.ok) throw new Error(opened.error)
    expect(applyShortOrder(opened.portfolio, 'AAPL', 100, 'buy', 11).ok).toBe(false)
    const covered = applyShortOrder(opened.portfolio, 'AAPL', 110, 'buy', 10)
    expect(covered.ok).toBe(true)
    if (!covered.ok) return
    expect(covered.pnl).toBeCloseTo(-100 - 1100 * FEE)
  })

  it('requires cash margin for a short', () => {
    const tiny = { ...startingPortfolio(), cash: 50 }
    expect(applyShortOrder(tiny, 'AAPL', 100, 'sell', 1).ok).toBe(false)
  })

  it('can force a risk-reducing cover even when cash is exhausted', () => {
    const opened = applyShortOrder(startingPortfolio(), 'AAPL', 100, 'sell', 1000)
    if (!opened.ok) throw new Error(opened.error)
    const drained = { ...opened.portfolio, cash: 0 }
    expect(applyShortOrder(drained, 'AAPL', 100, 'buy', 1000).ok).toBe(false)
    expect(applyShortOrder(drained, 'AAPL', 100, 'buy', 1000, { force: true }).ok).toBe(true)
  })

  it('caps gross short exposure instead of letting proceeds fund endless shorts', () => {
    const opened = applyShortOrder(startingPortfolio(), 'AAPL', 100, 'sell', 1000)
    expect(opened.ok).toBe(true)
    if (!opened.ok) return
    expect(applyShortOrder(opened.portfolio, 'AAPL', 100, 'sell', 1000).ok).toBe(false)
  })
})

describe('paper options', () => {
  it('prices calls and puts with a positive time value', () => {
    const years = 7 / 365
    const call = optionPremium(100, 100, years, 0.5, 'call')
    const put = optionPremium(100, 100, years, 0.5, 'put')
    expect(call).toBeGreaterThan(0)
    expect(put).toBeGreaterThan(0)
    expect(optionPremium(100, 100, 0, 0.5, 'call')).toBe(0)
    expect(optionIntrinsic(110, 100, 'call')).toBe(10)
    expect(optionIntrinsic(90, 100, 'put')).toBe(10)
    expect(annualVolatility(0.001)).toBeGreaterThanOrEqual(0.15)
  })

  it('buys a call, marks it and closes it for a profit', () => {
    const c = contract()
    const opened = applyOptionOrder(startingPortfolio(), c, 'buy', 2, 4)
    expect(opened.ok).toBe(true)
    if (!opened.ok) return
    const cost = 2 * 4 * OPTION_MULTIPLIER
    expect(opened.portfolio.cash).toBeCloseTo(100_000 - cost - cost * FEE)
    const holding = Object.values(opened.portfolio.options ?? {})[0]
    expect(holding).toMatchObject({ side: 'long', qty: 2, avgPremium: 4 })
    expect(optionMarketValue(opened.portfolio, () => 6)).toBeCloseTo(1200)

    const closed = applyOptionOrder(opened.portfolio, c, 'sell', 2, 6)
    expect(closed.ok).toBe(true)
    if (!closed.ok) return
    expect(closed.pnl).toBeCloseTo(400 - 1200 * FEE)
    expect(closed.portfolio.options).toEqual({})
  })

  it('writes a put and buys it back cheaper', () => {
    const c = contract({ type: 'put' })
    const opened = applyOptionOrder(startingPortfolio(), c, 'sell', 1, 5)
    expect(opened.ok).toBe(true)
    if (!opened.ok) return
    expect(opened.portfolio.cash).toBeCloseTo(100_000 + 500 - 500 * FEE)
    expect(Object.values(opened.portfolio.options ?? {})[0]).toMatchObject({
      side: 'short',
      qty: 1,
    })
    expect(optionMarketValue(opened.portfolio, () => 5)).toBeCloseTo(-500)

    const closed = applyOptionOrder(opened.portfolio, c, 'buy', 1, 2)
    expect(closed.ok).toBe(true)
    if (!closed.ok) return
    expect(closed.pnl).toBeCloseTo(300 - 200 * FEE)
  })

  it('margins a written call against the underlying spot when it is above the strike', () => {
    const thin = { ...startingPortfolio(), cash: 3000, deposited: 100_000 }
    const c = contract({ strike: 100 })
    expect(applyOptionOrder(thin, c, 'sell', 1, 5, { underlyingPrice: 200 }).ok).toBe(false)
  })

  it('caps aggregate written-option margin', () => {
    const c = contract({ strike: 100 })
    const first = applyOptionOrder(startingPortfolio(), c, 'sell', 40, 5)
    expect(first.ok).toBe(true)
    if (!first.ok) return
    expect(applyOptionOrder(first.portfolio, c, 'sell', 15, 5).ok).toBe(false)
  })

  it('can settle an expired contract at intrinsic value', () => {
    const expired = { ...contract(), expiry: Date.now() - 1 }
    const settled = applyOptionOrder(startingPortfolio(), expired, 'buy', 1, 0, {
      allowExpired: true,
    })
    expect(settled.ok).toBe(true)
  })

  it('canonicalizes float-noise strikes and labels them consistently', () => {
    const expiry = Date.now() + 7 * 24 * 60 * 60 * 1000
    const a = contract({ underlying: ' aapl ', strike: 100.000000001, expiry })
    const b = contract({ strike: 100, expiry })
    expect(optionKey(a)).toBe(optionKey(b))
    expect(optionContractLabel(a)).toContain('100C')
  })

  it('computes sensible Greeks for a call and a put', () => {
    const call = optionGreeks(100, 100, 0.25, 0.3, 'call')
    const put = optionGreeks(100, 100, 0.25, 0.3, 'put')
    expect(call.delta).toBeGreaterThan(0.4)
    expect(call.delta).toBeLessThan(0.7)
    expect(put.delta).toBeLessThan(0)
    expect(call.gamma).toBeGreaterThan(0)
    expect(call.vega).toBeGreaterThan(0)
    expect(call.theta).toBeLessThan(0)
  })

  it('marks maintenance margin for short spot and written options', () => {
    const short = applyShortOrder(startingPortfolio(), 'AAPL', 100, 'sell', 10)
    if (!short.ok) throw new Error(short.error)
    const written = applyOptionOrder(short.portfolio, contract(), 'sell', 1, 5, {
      underlyingPrice: 100,
    })
    if (!written.ok) throw new Error(written.error)
    expect(maintenanceMargin(written.portfolio, () => 100)).toBeCloseTo(
      10 * 100 * 0.25 + 100 * 100 * 0.2,
    )
    expect(maintenanceMargin(written.portfolio, () => 150)).toBeCloseTo(
      10 * 150 * 0.25 + 150 * 100 * 0.2,
    )
  })

  it('falls back to average cost when a long quote is missing', () => {
    const pf = { ...startingPortfolio(), cash: 0, holdings: { AAPL: { qty: 2, avgCost: 50 } } }
    expect(portfolioEquity(pf, () => undefined)).toBe(100)
  })

  it('rejects expired contracts and oversized closes', () => {
    const expired = { ...contract(), expiry: Date.now() - 1 }
    expect(applyOptionOrder(startingPortfolio(), expired, 'buy', 1, 1).ok).toBe(false)
    const expiry = Date.now() + 7 * 24 * 60 * 60 * 1000
    const opened = applyOptionOrder(startingPortfolio(), contract({ expiry }), 'buy', 1, 2)
    if (!opened.ok) throw new Error(opened.error)
    expect(applyOptionOrder(opened.portfolio, contract({ expiry }), 'sell', 2, 2).ok).toBe(false)
  })
})
