/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it } from 'vitest'
import { buildProposalReviews } from '../agents'
import {
  loadAgentHistory,
  parseAgentHistory,
  openReviewForSymbol,
  recordAgentOpinion,
  refreshAgentOutcomes,
  settleAgentExit,
  settleAgentOpinion,
  summarizeAgentPerformance,
} from '../agentHistory'
import type { Instrument } from '../market'
import type { Proposal } from '../settings'
import { startingPortfolio } from '../trade'

function instrument(price = 100): Instrument {
  const history = Array.from({ length: 80 }, (_, i) => 100 + Math.sin(i / 6) * 1.5 + i * 0.05)
  return {
    symbol: 'TEST',
    name: 'Test instrument',
    cls: 'Stocks',
    dp: 2,
    price,
    prevClose: 100,
    history,
    vol: 0.002,
    base: 100,
    live: true,
    source: 'Test',
    liveAt: Date.now(),
    historyVerified: true,
  }
}

function proposal(patch: Partial<Proposal> = {}): Proposal {
  return {
    id: 'prop-history-1',
    ts: 1_700_000_000_000,
    symbol: 'TEST',
    side: 'buy',
    qty: 10,
    price: 100,
    reason: 'Momentum signal',
    status: 'pending',
    strategy: 'momentum',
    regime: 'Uptrend',
    stopLoss: 98,
    takeProfit: 106,
    rr: 3,
    ...patch,
  }
}

function reviewed(patch: Partial<Proposal> = {}): Proposal {
  const item = proposal(patch)
  item.reviews = buildProposalReviews(item, {
    instruments: [instrument()],
    portfolio: startingPortfolio(),
    equity: 100_000,
  })
  return item
}

describe('agent opinion history', () => {
  beforeEach(() => localStorage.clear())

  it('records a reviewed proposal once and parses malformed storage safely', () => {
    const item = reviewed()
    expect(recordAgentOpinion(item)).toBe(true)
    expect(recordAgentOpinion(item)).toBe(false)
    expect(loadAgentHistory()).toHaveLength(1)
    expect(parseAgentHistory('not an array')).toEqual([])
    expect(parseAgentHistory([{ id: 'broken' }])).toEqual([])
  })

  it('settles a fill and marks it to market after a minute', () => {
    const item = reviewed()
    recordAgentOpinion(item)
    const filledAt = 1_700_000_000_000
    settleAgentOpinion(item.id, 'filled', { fillPrice: 100, now: filledAt })

    const before = refreshAgentOutcomes(loadAgentHistory(), [instrument(105)], filledAt + 30_000)
    expect(before[0].outcome).toBe('filled')

    const after = refreshAgentOutcomes(loadAgentHistory(), [instrument(105)], filledAt + 120_000)
    expect(after[0].outcome).toBe('win')
    expect(after[0].movePct).toBeCloseTo(5)
  })

  it('resolves the opening review with the actual exit, not just mark-to-market', () => {
    const item = reviewed()
    recordAgentOpinion(item)
    settleAgentOpinion(item.id, 'filled', { fillPrice: 100, now: 1_700_000_000_000 })
    expect(openReviewForSymbol('TEST')?.id).toBe(item.id)

    settleAgentExit(item.id, {
      exitPrice: 103,
      realizedPnl: 30,
      reason: 'Take profit hit at 103.00',
      now: 1_700_000_120_000,
    })
    const [record] = loadAgentHistory()
    expect(record.outcome).toBe('win')
    expect(record.exitPrice).toBe(103)
    expect(record.realizedPnl).toBe(30)
    expect(record.exitReason).toMatch(/Take profit/)
    expect(record.movePct).toBeCloseTo(3)
    expect(openReviewForSymbol('TEST')).toBeNull()

    const after = refreshAgentOutcomes(loadAgentHistory(), [instrument(90)], 1_700_000_300_000)
    expect(after[0].outcome).toBe('win')
    expect(after[0].exitPrice).toBe(103)
  })

  it('measures an exit from the actual fill when a limit filled away from the signal', () => {
    const item = reviewed()
    recordAgentOpinion(item)
    settleAgentOpinion(item.id, 'filled', { fillPrice: 98, now: 1_700_000_000_000 })
    settleAgentExit(item.id, {
      exitPrice: 103,
      realizedPnl: 50,
      reason: 'Take profit hit',
      now: 1_700_000_120_000,
    })
    const [record] = loadAgentHistory()
    expect(record.movePct).toBeCloseTo(((103 - 98) / 98) * 100)
  })

  it('does not attach a close to a review that never filled', () => {
    const item = reviewed()
    recordAgentOpinion(item)
    expect(openReviewForSymbol('TEST')).toBeNull()
    settleAgentOpinion(item.id, 'expired')
    expect(openReviewForSymbol('TEST')).toBeNull()
  })

  it('keeps the review regime for per-regime performance', () => {
    const item = reviewed()
    recordAgentOpinion(item)
    const [record] = loadAgentHistory()
    expect(record.regime).toBe('Uptrend')
  })

  it('summarizes per-agent approvals and hit rates', () => {
    const item = reviewed()
    recordAgentOpinion(item)
    settleAgentOpinion(item.id, 'filled', { fillPrice: 100, now: 1_700_000_000_000 })
    const records = refreshAgentOutcomes(
      loadAgentHistory(),
      [instrument(95)],
      1_700_000_000_000 + 120_000,
    )
    const performance = summarizeAgentPerformance(records)

    expect(performance).toHaveLength(5)
    expect(performance.every((entry) => entry.total === 1)).toBe(true)
    expect(performance.every((entry) => entry.losses === 1)).toBe(true)
    expect(performance.every((entry) => entry.hitRate === 0)).toBe(true)
  })
})
