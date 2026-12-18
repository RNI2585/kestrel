import { describe, expect, it } from 'vitest'
import {
  AGENTS,
  buildDeskProposal,
  buildProposalReviews,
  deskIsGreen,
  rankStrategyCandidates,
  rankUniverseSetups,
  reviewBlockReason,
  reviewSummary,
} from '../agents'
import type { Instrument } from '../market'
import { DEFAULT_BOT, DEFAULT_RISK, STRATEGIES } from '../bot'
import { DEFAULT_AGENT_MANDATES } from '../mandates'
import type { Proposal } from '../settings'
import { startingPortfolio } from '../trade'

function instrument(cls: Instrument['cls'] = 'Stocks', symbol = 'TEST'): Instrument {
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

  it('uses the contract multiplier when sizing an option proposal', () => {
    const reviews = buildProposalReviews(
      proposal({
        side: 'buy',
        qty: 100,
        price: 5,
        multiplier: 100,
        stopLoss: 4.5,
        takeProfit: 6,
        option: { underlying: 'TEST', type: 'call', strike: 100, expiry: Date.now() + 86_400_000 },
      }),
      {
        instruments: [instrument()],
        portfolio: startingPortfolio(),
        equity: 100_000,
      },
    )
    const delta = reviews.find((review) => review.agentId === 'delta')
    expect(delta?.verdict).toBe('revise')
    expect(delta?.comment).toMatch(/5\.0% of equity/)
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

  it('finds one ranked setup per market across the enabled universe', () => {
    const btc = instrument('Crypto', 'BTC')
    const eth = instrument('Crypto', 'ETH')
    const ranked = rankUniverseSetups([btc, eth], DEFAULT_BOT, {
      limit: 2,
      requireVerified: true,
    })

    expect(ranked.length).toBeGreaterThan(0)
    expect(ranked.every((setup) => setup.candidate.dir === 1)).toBe(true)
    expect(new Set(ranked.map((setup) => setup.instrument.symbol)).size).toBe(ranked.length)
    expect(ranked.map((setup) => setup.candidate.score)).toEqual(
      [...ranked.map((setup) => setup.candidate.score)].sort((a, b) => b - a),
    )
  })

  it('limits a universe scan to a named market', () => {
    const btc = instrument('Crypto', 'BTC')
    const eth = instrument('Crypto', 'ETH')
    const ranked = rankUniverseSetups([btc, eth], DEFAULT_BOT, {
      symbol: 'eth',
      limit: 5,
      requireVerified: true,
    })

    expect(ranked).toHaveLength(1)
    expect(ranked[0].instrument.symbol).toBe('ETH')
  })

  it('ignores instruments without a usable price', () => {
    const btc = instrument('Crypto', 'BTC')
    const broken = { ...btc, symbol: 'ZERO', price: 0 }
    expect(
      rankUniverseSetups([broken], DEFAULT_BOT, { limit: 1, requireVerified: false }),
    ).toHaveLength(0)

    const candidate = rankStrategyCandidates(btc, DEFAULT_BOT).find((item) => item.dir === 1)
    expect(candidate).toBeTruthy()
    expect(
      buildDeskProposal({
        instrument: broken,
        candidate: candidate!,
        cfg: DEFAULT_BOT,
        portfolio: startingPortfolio(),
        equity: 100_000,
        instruments: [broken],
      }),
    ).toBeNull()
  })

  it('keeps low-priced stops and targets outside the entry after rounding', () => {
    const base = instrument('Stocks', 'OPEN')
    const low = {
      ...base,
      price: 0.07,
      prevClose: 0.07,
      history: base.history.map((value) => value * 0.0007),
    }
    const candidate = rankStrategyCandidates(low, DEFAULT_BOT).find((item) => item.dir === 1)
    expect(candidate).toBeTruthy()
    const proposal = buildDeskProposal({
      instrument: low,
      candidate: candidate!,
      cfg: DEFAULT_BOT,
      portfolio: startingPortfolio(),
      equity: 100_000,
      instruments: [low],
    })

    expect(proposal?.stopLoss).toBeGreaterThan(0)
    expect(proposal?.stopLoss).toBeLessThan(0.07)
    expect(proposal?.takeProfit).toBeGreaterThan(0.07)
  })

  it('sizes a reviewed setup inside the per-trade allocation', () => {
    const btc = instrument('Crypto', 'BTC')
    const ranked = rankUniverseSetups([btc], DEFAULT_BOT, { limit: 1, requireVerified: true })[0]
    const proposal = buildDeskProposal({
      instrument: btc,
      candidate: ranked.candidate,
      cfg: DEFAULT_BOT,
      portfolio: startingPortfolio(),
      equity: 100_000,
      instruments: [btc],
      allocationRoom: 10_000,
    })

    expect(proposal).not.toBeNull()
    expect(proposal?.side).toBe('buy')
    expect(proposal?.qty).toBeGreaterThan(0)
    expect((proposal?.qty ?? 0) * (proposal?.price ?? 0)).toBeLessThanOrEqual(10_000 + 1e-6)
    expect(proposal?.reviews).toHaveLength(AGENTS.length)
  })
})

describe('sentiment and configurable mandates', () => {
  it('lets a negative news tone turn TAURUS against a long', () => {
    const reviews = buildProposalReviews(proposal(), {
      instruments: [instrument()],
      portfolio: startingPortfolio(),
      equity: 100_000,
      sentiment: {
        symbol: 'TEST',
        score: -0.8,
        label: 'bearish',
        headlines: [{ title: 'Weak demand and losses deepen' }],
        source: 'Test news',
        fetchedAt: 1_700_000_000_000,
      },
    })
    const taurus = reviews.find((review) => review.agentId === 'taurus')

    expect(taurus?.verdict).toBe('revise')
    expect(taurus?.comment).toContain('Test news')
    expect(taurus?.comment).toContain('Weak demand')
  })

  it('lets a positive news tone support the long', () => {
    const reviews = buildProposalReviews(proposal(), {
      instruments: [instrument()],
      portfolio: startingPortfolio(),
      equity: 100_000,
      sentiment: {
        symbol: 'TEST',
        score: 0.8,
        label: 'bullish',
        headlines: [{ title: 'Buyers return as earnings beat' }],
        source: 'Test news',
        fetchedAt: 1_700_000_000_000,
      },
    })
    const taurus = reviews.find((review) => review.agentId === 'taurus')

    expect(taurus?.verdict).toBe('approve')
    expect(taurus?.comment).toContain('support')
  })

  it('applies a custom R:R mandate to VOLT', () => {
    const reviews = buildProposalReviews(proposal(), {
      instruments: [instrument()],
      portfolio: startingPortfolio(),
      equity: 100_000,
      mandates: { ...DEFAULT_AGENT_MANDATES, voltMinRr: 5 },
    })
    const volt = reviews.find((review) => review.agentId === 'volt')

    expect(volt?.verdict).toBe('revise')
    expect(volt?.comment).toContain('1:5.00')
  })
})
