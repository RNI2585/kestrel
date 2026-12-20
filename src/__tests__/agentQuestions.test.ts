import { describe, expect, it } from 'vitest'
import { AGENTS, AGENT_PROMPTS, answerAgentQuestion, type AgentQuestionContext } from '../agents'
import { DEFAULT_RISK } from '../bot'
import type { Instrument } from '../market'
import { startingPortfolio } from '../trade'

function instrument(symbol = 'XAU', cls: Instrument['cls'] = 'Metals', live = true): Instrument {
  const history = Array.from({ length: 80 }, (_, i) => 100 + Math.sin(i / 6) * 1.5 + i * 0.05)
  return {
    symbol,
    name: symbol === 'XAU' ? 'Gold spot' : 'Test instrument',
    cls,
    dp: 2,
    price: history[history.length - 1],
    prevClose: history[history.length - 2],
    history,
    vol: 0.002,
    base: 100,
    live,
    source: live ? 'Test feed' : 'Simulated feed',
    liveAt: live ? Date.now() : 0,
    historyVerified: true,
  }
}

function context(patch: Partial<AgentQuestionContext> = {}): AgentQuestionContext {
  const xau = instrument()
  return {
    instruments: [xau, instrument('JPM', 'Stocks')],
    instrument: xau,
    portfolio: startingPortfolio(),
    equity: 100_000,
    strategy: 'momentum',
    risk: DEFAULT_RISK.momentum,
    maxQuoteAgeSec: 180,
    brokerLabel: 'Paper ledger',
    ...patch,
  }
}

describe('agent market questions', () => {
  it('returns an answer from every agent with its own facts', () => {
    const answers = AGENTS.map((agent) =>
      answerAgentQuestion(agent.id, 'What do you see?', context()),
    )

    expect(answers.map((answer) => answer.agentId)).toEqual(AGENTS.map((agent) => agent.id))
    for (const answer of answers) {
      expect(answer.answer.length).toBeGreaterThan(20)
      expect(answer.facts.length).toBeGreaterThanOrEqual(3)
      expect(answer.confidence).toBeGreaterThan(0)
    }
    expect(answers.find((answer) => answer.agentId === 'volt')?.answer).toMatch(/stop/i)
    expect(answers.find((answer) => answer.agentId === 'delta')?.answer).toMatch(/budget/i)
    expect(answers.find((answer) => answer.agentId === 'taurus')?.answer).toMatch(/range/i)
    expect(answers.find((answer) => answer.agentId === 'meridian')?.answer).toMatch(/live/i)
  })

  it('answers about a symbol named in the question', () => {
    const answer = answerAgentQuestion('atlas', 'What about JPM today?', context())

    expect(answer.symbol).toBe('JPM')
    expect(answer.answer).toContain('JPM')
  })

  it('does not quote a day move without a verified prior close', () => {
    const noPrev = { ...instrument(), prevCloseKnown: false }
    const answer = answerAgentQuestion('atlas', 'What do you see?', context({ instrument: noPrev }))

    expect(answer.answer).toMatch(/cannot quote a day move/i)
    expect(answer.answer).not.toMatch(/0\.0% today/)
    expect(answer.facts.find((fact) => fact.label === 'Day')?.value).toBe('Unavailable')
  })

  it('rejects a strategy that does not cover the instrument class', () => {
    const answer = answerAgentQuestion(
      'atlas',
      'Is this a buy?',
      context({ strategy: 'pips', risk: DEFAULT_RISK.pips }),
    )

    expect(answer.answer).toContain('does not trade Metals')
    expect(answer.confidence).toBeGreaterThan(80)
  })

  it('warns when the quote is not live or is stale', () => {
    const offline = answerAgentQuestion(
      'meridian',
      'Can I route XAU?',
      context({ instrument: instrument('XAU', 'Metals', false) }),
    )
    expect(offline.answer).toMatch(/not streaming live/i)

    const stale = answerAgentQuestion(
      'meridian',
      'Can I route XAU?',
      context({ instrument: { ...instrument(), liveAt: Date.now() - 300_000 } }),
    )
    expect(stale.answer).toMatch(/older than/i)
  })

  it('clamps a live price that is outside the recent range', () => {
    const base = instrument()
    const answer = answerAgentQuestion(
      'taurus',
      'Is the crowd stretched?',
      context({
        instrument: {
          ...base,
          price: base.price * 3,
          history: base.history.map((value) => value * 0.5),
        },
      }),
    )
    expect(answer.answer).toContain('100%')
    expect(answer.answer).not.toMatch(/[2-9]\d{2,}%/)
  })

  it('provides prompts for every agent', () => {
    for (const agent of AGENTS) {
      expect(AGENT_PROMPTS[agent.id]?.length).toBeGreaterThan(0)
    }
  })
})
