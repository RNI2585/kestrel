import { describe, expect, it, vi } from 'vitest'
import { deskIsGreen, rankUniverseSetups } from '../agents'
import { DEFAULT_BOT } from '../bot'
import { prepareDeskBatch } from '../deskBatch'
import type { Instrument } from '../market'
import { DEFAULT_RISK_LIMITS } from '../risk'
import { scanMarkets } from '../scan'
import { startingPortfolio } from '../trade'

function instrument(
  cls: Instrument['cls'] = 'Crypto',
  symbol = 'BTC',
  verified = true,
): Instrument {
  const history = Array.from({ length: 80 }, (_, i) => 100 + Math.sin(i / 6) * 1.5 + i * 0.05)
  return {
    symbol,
    name: 'Test instrument',
    cls,
    dp: 2,
    price: history[history.length - 1],
    prevClose: history[history.length - 2],
    history,
    vol: 0.002,
    base: 100,
    live: true,
    source: 'Test',
    liveAt: Date.now(),
    historyVerified: verified,
  }
}

describe('auto-desk batch preparation', () => {
  it('scans once, builds reviewed legs, and reports the universe size', async () => {
    const btc = instrument('Crypto', 'BTC')
    const eth = instrument('Crypto', 'ETH')
    const result = await prepareDeskBatch({
      instruments: [btc, eth],
      cfg: { ...DEFAULT_BOT, classes: ['Crypto'], maxAllocPct: 20 },
      portfolio: startingPortfolio(),
      limits: { ...DEFAULT_RISK_LIMITS, maxPositions: 2 },
      requested: 2,
      now: 1_700_000_000_000,
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.scanned).toBe(2)
    expect(result.target).toBe(2)
    expect(result.proposals.length).toBeGreaterThan(0)
    expect(result.proposals.length).toBeLessThanOrEqual(2)
    expect(result.candidates.length).toBeGreaterThan(0)
    expect(result.proposals.every((proposal) => proposal.historySource === 'verified')).toBe(true)
    expect(result.proposals.every((proposal) => proposal.reviews?.length === 5)).toBe(true)
  })

  it('produces at least one unanimous setup from a trend universe', async () => {
    const instruments = ['BTC', 'ETH', 'SOL', 'XRP', 'ADA', 'DOGE'].map((symbol) =>
      instrument('Crypto', symbol),
    )
    const result = await prepareDeskBatch({
      instruments,
      cfg: { ...DEFAULT_BOT, classes: ['Crypto'], maxAllocPct: 20 },
      portfolio: startingPortfolio(),
      limits: { ...DEFAULT_RISK_LIMITS, maxPositions: 6 },
      requested: 5,
      now: 1_700_000_000_000,
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.proposals.length).toBeGreaterThan(0)
    expect(result.proposals.length).toBeLessThanOrEqual(5)
    expect(result.proposals.some((proposal) => deskIsGreen(proposal.reviews))).toBe(true)
  })

  it('keeps searching for unanimous setups and uses the sentiment loader', async () => {
    const instruments = ['BTC', 'ETH', 'SOL', 'XRP', 'ADA', 'DOGE', 'LTC', 'BCH'].map((symbol) =>
      instrument('Crypto', symbol),
    )
    const sentimentLoader = vi.fn(async () => null)
    const result = await prepareDeskBatch({
      instruments,
      cfg: { ...DEFAULT_BOT, classes: ['Crypto'], maxAllocPct: 20 },
      portfolio: startingPortfolio(),
      limits: { ...DEFAULT_RISK_LIMITS, maxPositions: 8 },
      requested: 5,
      sentimentLoader,
      now: 1_700_000_000_000,
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.green).toBeGreaterThan(0)
    expect(result.proposals.length).toBeGreaterThanOrEqual(result.green ?? 0)
    expect(sentimentLoader).toHaveBeenCalled()
  })

  it('does not prepare a batch in a closed asset class', async () => {
    const stock = instrument('Stocks', 'AAPL')
    const result = await prepareDeskBatch({
      instruments: [stock],
      cfg: { ...DEFAULT_BOT, classes: ['Stocks'] },
      portfolio: startingPortfolio(),
      limits: DEFAULT_RISK_LIMITS,
      requested: 1,
      now: 1_700_000_000_000,
    })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toMatch(/Every enabled asset class is closed/i)
  })

  it('caps the batch at the remaining position slots', async () => {
    const btc = instrument('Crypto', 'BTC')
    const eth = instrument('Crypto', 'ETH')
    const result = await prepareDeskBatch({
      instruments: [btc, eth],
      cfg: { ...DEFAULT_BOT, classes: ['Crypto'] },
      portfolio: startingPortfolio(),
      limits: { ...DEFAULT_RISK_LIMITS, maxPositions: 1 },
      requested: 5,
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.target).toBe(1)
    expect(result.proposals).toHaveLength(1)
  })

  it('reserves slots for accepted venue orders that are not booked yet', async () => {
    const btc = instrument('Crypto', 'BTC')
    const eth = instrument('Crypto', 'ETH')
    const result = await prepareDeskBatch({
      instruments: [btc, eth],
      cfg: { ...DEFAULT_BOT, classes: ['Crypto'] },
      portfolio: startingPortfolio(),
      limits: { ...DEFAULT_RISK_LIMITS, maxPositions: 2 },
      requested: 2,
      reservedPositions: 1,
      reservedTradesToday: 1,
      reservedExposure: 500,
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.target).toBe(1)
    expect(result.proposals).toHaveLength(1)
  })

  it('values holdings outside the routed universe before checking exposure', async () => {
    const btc = instrument('Crypto', 'BTC')
    const offVenue = instrument('Crypto', 'OUT')
    const result = await prepareDeskBatch({
      instruments: [btc],
      valuationInstruments: [btc, offVenue],
      cfg: { ...DEFAULT_BOT, classes: ['Crypto'] },
      portfolio: {
        cash: 1000,
        holdings: { OUT: { qty: 10, avgCost: 100 } },
        realized: 0,
        deposited: 1000,
      },
      limits: { ...DEFAULT_RISK_LIMITS, maxExposurePct: 10, maxClassExposurePct: 100 },
      requested: 1,
    })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toMatch(/risk governor/)
  })

  it('does not let the unattended graduation gate block an operator batch', async () => {
    const btc = instrument('Crypto', 'BTC')
    const result = await prepareDeskBatch({
      instruments: [btc],
      cfg: { ...DEFAULT_BOT, classes: ['Crypto'] },
      portfolio: startingPortfolio(),
      limits: DEFAULT_RISK_LIMITS,
      riskBlocks: [{ code: 'graduation', reason: 'Momentum has 0 of 20 closed trades' }],
      requested: 1,
    })

    expect(result.ok).toBe(true)
  })

  it('falls back to the simulated tape when no verified market qualifies', async () => {
    const simulated = instrument('Crypto', 'SIM', false)
    const result = await prepareDeskBatch({
      instruments: [simulated],
      cfg: { ...DEFAULT_BOT, classes: ['Crypto'] },
      portfolio: startingPortfolio(),
      limits: DEFAULT_RISK_LIMITS,
      requested: 1,
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.proposals).toHaveLength(1)
    expect(result.proposals[0].historySource).toBe('simulated')
    expect(deskIsGreen(result.proposals[0].reviews)).toBe(true)
  })

  it('rejects an unverified named market when broker routing requires live bars', async () => {
    const btc = instrument('Crypto', 'BTC')
    const unverified = instrument('Crypto', 'ETH', false)
    const result = await prepareDeskBatch({
      instruments: [btc, unverified],
      cfg: { ...DEFAULT_BOT, classes: ['Crypto'] },
      portfolio: startingPortfolio(),
      limits: DEFAULT_RISK_LIMITS,
      requested: 1,
      symbol: 'ETH',
      requiresVerifiedHistory: true,
    })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toMatch(/No open enabled market has verified provider bars/i)
  })

  it('prefers verified bars and can reuse a cached broad scan', async () => {
    const verified = instrument('Crypto', 'VER')
    const simulated = instrument('Crypto', 'SIM', false)
    const instruments = [simulated, verified]
    const rows = scanMarkets(instruments, DEFAULT_BOT, 'All')

    const ranked = rankUniverseSetups(instruments, DEFAULT_BOT, {
      limit: 2,
      requireVerified: false,
      preferVerified: true,
      rows,
    })
    expect(ranked[0]?.instrument.historyVerified).toBe(true)

    const verifiedOnly = rankUniverseSetups(instruments, DEFAULT_BOT, {
      limit: 2,
      requireVerified: true,
      rows,
    })
    expect(verifiedOnly).toHaveLength(1)
    expect(verifiedOnly[0].instrument.symbol).toBe('VER')
  })
})
