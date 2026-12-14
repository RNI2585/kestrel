import { describe, expect, it } from 'vitest'
import {
  AGENTS,
  buildProposalReviews,
  deskIsGreen,
  rankStrategyCandidates,
  reviewBlockReason,
  reviewSummary,
} from '../agents'
import type { Instrument } from '../market'
import { DEFAULT_BOT, DEFAULT_RISK, STRATEGIES } from '../bot'
import type { Proposal } from '../settings'
import { startingPortfolio } from '../trade'

function instrument(cls: Instrument['cls'] = 'Stocks'): Instrument {
  const history = Array.from({ length: 80 }, (_, i) => 100 + Math.sin(i / 6) * 1.5 + i * 0.05)
  return {
    symbol: 'TEST',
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
    historyVerified: true,
  }
}

function proposal(patch: Partial<Proposal> = {}): Proposal {
  return {
    id: 'prop-1',
    ts: 1_700_000_000_000,
    symbol: 'TEST',
    side: 'buy',
    qty: 10,
    price: 100,
    reason: 'Momentum signal',
    status: 'pending',
    stopLoss: 98,
    takeProfit: 106,
    rr: 3,
    ...patch,
  }
}

describe('five-agent desk review', () => {
  it('returns one deterministic opinion from every agent', () => {
    const first = buildProposalReviews(proposal(), {
      instruments: [instrument()],
      portfolio: startingPortfolio(),
      equity: 100_000,
    })
    const second = buildProposalReviews(proposal(), {
      instruments: [instrument()],
      portfolio: startingPortfolio(),
      equity: 100_000,
    })

    expect(first).toHaveLength(AGENTS.length)
    expect(first.map((review) => review.agentId)).toEqual(AGENTS.map((agent) => agent.id))
    expect(first).toEqual(second)
    expect(reviewSummary(first).complete).toBe(true)
  })

  it('rejects a proposal without an invalidation stop', () => {
    const reviews = buildProposalReviews(proposal({ stopLoss: undefined, takeProfit: undefined }), {
      instruments: [instrument()],
      portfolio: startingPortfolio(),
      equity: 100_000,
    })

    expect(reviews.find((review) => review.agentId === 'volt')?.verdict).toBe('reject')
    expect(reviews.find((review) => review.agentId === 'delta')?.verdict).toBe('reject')
    expect(reviewSummary(reviews).blocked).toBe(true)
  })

  it('keeps every strategy in sync with the agent risk profile', () => {
    for (const strategy of STRATEGIES) {
      const risk = DEFAULT_RISK[strategy.id]
      const stopLoss = 100 * (1 - risk.stopLossPct / 100)
      const takeProfit = 100 * (1 + risk.takeProfitPct / 100)
      const reviews = buildProposalReviews(
        proposal({
          strategy: strategy.id,
          stopLoss,
          takeProfit,
          rr: risk.takeProfitPct / risk.stopLossPct,
          qty: 1,
        }),
        {
          instruments: [instrument('Fx')],
          portfolio: startingPortfolio(),
          equity: 100_000,
          risk,
        },
      )

      expect(reviews, strategy.id).toHaveLength(AGENTS.length)
      expect(reviewSummary(reviews).complete, strategy.id).toBe(true)
      expect(reviewSummary(reviews).blocked, strategy.id).toBe(false)
    }
  })

  it('rejects a strategy that does not cover the instrument class', () => {
    const risk = DEFAULT_RISK.pips
    const reviews = buildProposalReviews(
      proposal({
        strategy: 'pips',
        stopLoss: 100 * (1 - risk.stopLossPct / 100),
        takeProfit: 100 * (1 + risk.takeProfitPct / 100),
        rr: risk.takeProfitPct / risk.stopLossPct,
      }),
      {
        instruments: [instrument('Stocks')],
        portfolio: startingPortfolio(),
        equity: 100_000,
        risk,
      },
    )

    expect(reviews.find((review) => review.agentId === 'atlas')?.verdict).toBe('reject')
    expect(reviewSummary(reviews).blocked).toBe(true)
    expect(reviewBlockReason(reviews)).toContain('does not trade Stocks')
  })

  it('flags geometry that is out of sync with the armed strategy', () => {
    const risk = DEFAULT_RISK.momentum
    const reviews = buildProposalReviews(
      proposal({
        strategy: 'momentum',
        stopLoss: 98,
        takeProfit: 106,
        rr: 3,
      }),
      {
        instruments: [instrument()],
        portfolio: startingPortfolio(),
        equity: 100_000,
        risk,
      },
    )

    expect(reviews.find((review) => review.agentId === 'volt')?.verdict).toBe('revise')
    expect(reviewBlockReason(reviews)).toBe('')
  })

  it('rejects a strategy risk budget above the desk ceiling', () => {
    const reviews = buildProposalReviews(proposal({ strategy: 'momentum' }), {
      instruments: [instrument()],
      portfolio: startingPortfolio(),
      equity: 100_000,
      risk: { riskPct: 4, stopLossPct: 2.5, takeProfitPct: 6 },
    })

    expect(reviews.find((review) => review.agentId === 'delta')?.verdict).toBe('reject')
    expect(reviewBlockReason(reviews)).toContain('3% desk ceiling')
  })

  it('flags concentration above the risk budget', () => {
    const reviews = buildProposalReviews(proposal({ qty: 500 }), {
      instruments: [instrument()],
      portfolio: startingPortfolio(),
      equity: 10_000,
    })

    expect(reviews.find((review) => review.agentId === 'delta')?.verdict).toBe('revise')
  })

  it('only calls the desk green when every agent approves', () => {
    const risk = DEFAULT_RISK.momentum
    const calm = {
      ...instrument('Crypto'),
      price: 100,
      prevClose: 100,
      history: Array.from({ length: 80 }, (_, i) => 100 + Math.sin(i / 8) * 0.4),
    }
    const reviews = buildProposalReviews(
      proposal({
        strategy: 'momentum',
        stopLoss: 100 * (1 - risk.stopLossPct / 100),
        takeProfit: 100 * (1 + risk.takeProfitPct / 100),
        rr: risk.takeProfitPct / risk.stopLossPct,
        qty: 1,
      }),
      {
        instruments: [calm],
        portfolio: startingPortfolio(),
        equity: 100_000,
        risk,
      },
    )

    expect(reviewSummary(reviews).approve).toBe(AGENTS.length)
    expect(deskIsGreen(reviews)).toBe(true)

    const revised = buildProposalReviews(proposal({ strategy: 'momentum', stopLoss: 98 }), {
      instruments: [calm],
      portfolio: startingPortfolio(),
      equity: 100_000,
      risk,
    })
    expect(deskIsGreen(revised)).toBe(false)
    expect(deskIsGreen(undefined)).toBe(false)
  })
})

describe('auto desk strategy ranking', () => {
  it('scores every compatible strategy and sorts the candidates', () => {
    const ranked = rankStrategyCandidates(instrument('Crypto'), DEFAULT_BOT)

    expect(ranked.length).toBeGreaterThan(0)
    expect(ranked.every((candidate) => Number.isFinite(candidate.backtestPct))).toBe(true)
    expect(ranked.map((candidate) => candidate.score)).toEqual(
      [...ranked.map((candidate) => candidate.score)].sort((a, b) => b - a),
    )
    expect(ranked.some((candidate) => candidate.dir === 1)).toBe(true)
  })
})
