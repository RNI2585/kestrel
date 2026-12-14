/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AgentsPanel from '../components/AgentsPanel'
import { AGENTS, type StrategyCandidate } from '../agents'
import { DEFAULT_RISK } from '../bot'
import type { AgentQuestionContext } from '../agents'
import type { Instrument } from '../market'
import type { Proposal } from '../settings'
import { startingPortfolio } from '../trade'

afterEach(cleanup)

function instrument(): Instrument {
  const history = Array.from({ length: 80 }, (_, i) => 100 + Math.sin(i / 6) * 1.5 + i * 0.05)
  return {
    symbol: 'XAU',
    name: 'Gold spot',
    cls: 'Metals',
    dp: 2,
    price: history[history.length - 1],
    prevClose: history[history.length - 2],
    history,
    vol: 0.002,
    base: 100,
    live: true,
    source: 'Test feed',
    liveAt: Date.now(),
    historyVerified: true,
  }
}

function context(): AgentQuestionContext {
  return {
    instruments: [instrument()],
    instrument: instrument(),
    portfolio: startingPortfolio(),
    equity: 100_000,
    strategy: 'momentum',
    risk: DEFAULT_RISK.momentum,
    maxQuoteAgeSec: 180,
    brokerLabel: 'Paper ledger',
  }
}

describe('interactive agent desk', () => {
  it('selects an agent and answers a market question', () => {
    render(<AgentsPanel proposals={[]} context={context()} />)

    fireEvent.click(screen.getByRole('button', { name: 'Ask VOLT about XAU' }))
    expect(screen.getByRole('heading', { name: /VOLT/ })).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Ask VOLT about the market'), {
      target: { value: 'Where is the stop on XAU?' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Ask VOLT' }))

    expect(screen.getByText('XAU · Where is the stop on XAU?')).toBeTruthy()
    expect(screen.getAllByText(/stop at/).length).toBeGreaterThan(0)
  })

  it('prepares and executes the best strategy through the auto desk', async () => {
    const setup: Proposal = {
      id: 'auto-1',
      ts: Date.now(),
      symbol: 'BTC',
      side: 'buy',
      qty: 0.25,
      price: 60_000,
      reason: 'Auto desk picked Breakout: fresh high',
      status: 'pending',
      strategy: 'breakout',
      stopLoss: 58_000,
      takeProfit: 66_000,
      rr: 3,
      reviews: AGENTS.map((agent) => ({
        agentId: agent.id,
        agentName: agent.name,
        role: agent.role,
        verdict: 'approve' as const,
        confidence: 80,
        comment: 'Cleared',
        createdAt: new Date().toISOString(),
      })),
    }
    const candidate: StrategyCandidate = {
      strategy: 'breakout',
      name: 'Breakout',
      dir: 1,
      signal: 'Fresh high',
      backtestPct: 4.2,
      trades: 8,
      score: 6.7,
    }
    const onPrepareSetup = vi.fn(() => ({
      ok: true as const,
      proposal: setup,
      candidates: [candidate],
    }))
    const onExecuteSetup = vi.fn(async () => ({
      ok: true as const,
      message: 'Executed on the paper ledger.',
    }))
    render(
      <AgentsPanel
        proposals={[]}
        context={context()}
        onPrepareSetup={onPrepareSetup}
        onExecuteSetup={onExecuteSetup}
      />,
    )

    fireEvent.change(screen.getByPlaceholderText('BTC'), { target: { value: 'btc' } })
    fireEvent.click(screen.getByRole('button', { name: 'Prepare best setup' }))
    await waitFor(() => expect(screen.getByText('Execute on auto desk')).toBeTruthy())
    expect(onPrepareSetup).toHaveBeenCalledWith('BTC')
    expect(screen.getAllByText(/Breakout/).length).toBeGreaterThan(0)

    fireEvent.click(screen.getByRole('button', { name: 'Execute on auto desk' }))
    await waitFor(() => expect(onExecuteSetup).toHaveBeenCalledWith(setup, 'auto'))
    expect(screen.getByText('Executed on the paper ledger.')).toBeTruthy()
  })

  it('blocks auto execution unless every agent approves', async () => {
    const setup: Proposal = {
      id: 'auto-2',
      ts: Date.now(),
      symbol: 'BTC',
      side: 'buy',
      qty: 0.25,
      price: 60_000,
      reason: 'Auto desk picked Breakout: fresh high',
      status: 'pending',
      strategy: 'breakout',
      stopLoss: 58_000,
      takeProfit: 66_000,
      rr: 3,
      reviews: AGENTS.map((agent, index) => ({
        agentId: agent.id,
        agentName: agent.name,
        role: agent.role,
        verdict: index === 2 ? ('revise' as const) : ('approve' as const),
        confidence: 80,
        comment: 'Reviewed',
        createdAt: new Date().toISOString(),
      })),
    }
    const candidate: StrategyCandidate = {
      strategy: 'breakout',
      name: 'Breakout',
      dir: 1,
      signal: 'Fresh high',
      backtestPct: 4.2,
      trades: 8,
      score: 6.7,
    }
    const onExecuteSetup = vi.fn(async () => ({
      ok: true as const,
      message: 'Executed on the paper ledger.',
    }))
    render(
      <AgentsPanel
        proposals={[]}
        context={context()}
        onPrepareSetup={() => ({ ok: true as const, proposal: setup, candidates: [candidate] })}
        onExecuteSetup={onExecuteSetup}
      />,
    )

    fireEvent.change(screen.getByPlaceholderText('BTC'), { target: { value: 'BTC' } })
    fireEvent.click(screen.getByRole('button', { name: 'Prepare best setup' }))
    await waitFor(() =>
      expect(screen.getByText(/Auto execution needs all five agents to approve/)).toBeTruthy(),
    )
    expect(
      (screen.getByRole('button', { name: 'Execute on auto desk' }) as HTMLButtonElement).disabled,
    ).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Queue for approval' }))
    await waitFor(() => expect(onExecuteSetup).toHaveBeenCalledWith(setup, 'approval'))
  })

  it('puts one question to all five agents', () => {
    const { container } = render(<AgentsPanel proposals={[]} context={context()} />)

    fireEvent.change(screen.getByLabelText(/Ask ATLAS about the market/), {
      target: { value: 'What do you see on XAU?' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Ask all five' }))

    expect(screen.getByRole('heading', { name: 'Desk huddle' })).toBeTruthy()
    expect(container.querySelectorAll('.agents__huddle-card')).toHaveLength(5)
    expect(screen.getAllByText('What do you see on XAU?').length).toBeGreaterThan(0)
  })
})
