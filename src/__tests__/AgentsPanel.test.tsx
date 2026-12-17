/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AgentsPanel from '../components/AgentsPanel'
import { AGENTS, type StrategyCandidate } from '../agents'
import { DEFAULT_RISK } from '../bot'
import type { AgentQuestionContext } from '../agents'
import type { Instrument } from '../market'
import type { Proposal } from '../settings'
import { startingPortfolio } from '../trade'
import { saveAgentHistory } from '../agentHistory'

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
      regime: 'Uptrend',
      signal: 'Fresh high',
      backtestPct: 4.2,
      trades: 8,
      score: 6.7,
    }
    const onPrepareSetup = vi.fn(() => ({
      ok: true as const,
      proposals: [setup],
      candidates: [candidate],
      target: 1,
      scanned: 42,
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

    fireEvent.change(screen.getByPlaceholderText('Any market'), { target: { value: 'btc' } })
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('button', { name: 'Prepare desk' }))
    await waitFor(() => expect(screen.getByText('Execute 1 on auto desk')).toBeTruthy())
    expect(onPrepareSetup).toHaveBeenCalledWith('BTC', 3, expect.any(Function))
    expect(screen.getAllByText(/Breakout/).length).toBeGreaterThan(0)
    expect(screen.getByText(/42 markets scanned/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Execute 1 on auto desk' }))
    await waitFor(() => expect(onExecuteSetup).toHaveBeenCalledWith([setup], 'auto'))
    expect(screen.getByText('Executed on the paper ledger.')).toBeTruthy()
    expect(screen.queryByText(/Only \d+ of \d+ requested/)).toBeNull()
    expect(screen.queryByText(/No setup has five unanimous approvals/)).toBeNull()
  })

  it('shows the five agents working while a batch is prepared', async () => {
    let finish: (result: {
      ok: true
      proposals: Proposal[]
      candidates: StrategyCandidate[]
      target: number
      scanned: number
    }) => void = () => {}
    const onPrepareSetup = vi.fn(
      (
        _symbol: string,
        _count: number,
        onProgress?: (progress: {
          phase: 'scan' | 'rank' | 'review' | 'reviewed' | 'done'
          message: string
          symbol?: string
        }) => void,
      ) => {
        onProgress?.({
          phase: 'review',
          message: 'ATLAS, VOLT, DELTA, TAURUS and MERIDIAN are reviewing BTC…',
          symbol: 'BTC',
        })
        return new Promise<{
          ok: true
          proposals: Proposal[]
          candidates: StrategyCandidate[]
          target: number
          scanned: number
        }>((resolve) => {
          finish = resolve
        })
      },
    )
    render(<AgentsPanel proposals={[]} context={context()} onPrepareSetup={onPrepareSetup} />)

    fireEvent.click(screen.getByRole('button', { name: 'Prepare desk' }))
    await waitFor(() => expect(screen.getByText('Desk is live')).toBeTruthy())
    expect(screen.getAllByText(/reviewing BTC/).length).toBeGreaterThan(0)
    expect(screen.getAllByText('Reviewing')).toHaveLength(5)

    finish({ ok: true, proposals: [], candidates: [], target: 0, scanned: 0 })
    await waitFor(() => expect(screen.queryByText('Desk is live')).toBeNull())
    expect(screen.getByText('Desk wire')).toBeTruthy()
  })

  it('shows the unattended bot wire and accountability panel', () => {
    const reviews = AGENTS.map((agent) => ({
      agentId: agent.id,
      agentName: agent.name,
      role: agent.role,
      verdict: 'approve' as const,
      confidence: 80,
      comment: 'Cleared by the live bot scan',
      createdAt: new Date().toISOString(),
    }))
    render(
      <AgentsPanel
        proposals={[]}
        context={context()}
        onPrepareSetup={() => ({ ok: false as const, error: 'not used' })}
        botActivity={[
          {
            phase: 'reviewed',
            symbol: 'BTC',
            message: 'BTC: 5/5 approve — released to auto execution.',
            reviews,
          },
        ]}
      />,
    )

    expect(screen.getByText('Bot wire')).toBeTruthy()
    expect(
      screen.getAllByText('BTC: 5/5 approve — released to auto execution.').length,
    ).toBeGreaterThan(0)
    expect(screen.getAllByText('Cleared by the live bot scan')).toHaveLength(5)
    expect(
      screen.getByRole('heading', { name: 'Opinions are kept with their outcomes' }),
    ).toBeTruthy()
  })

  it('filters the reviewed-proposal ledger by market and regime', async () => {
    const reviews = AGENTS.map((agent) => ({
      agentId: agent.id,
      agentName: agent.name,
      role: agent.role,
      verdict: 'approve' as const,
      confidence: 80,
      comment: 'Cleared',
      createdAt: new Date().toISOString(),
    }))
    saveAgentHistory([
      {
        id: 'review-xau',
        ts: Date.now(),
        symbol: 'XAU',
        side: 'buy',
        regime: 'Uptrend',
        entry: 100,
        qty: 1,
        reviews,
        outcome: 'win',
        exitPrice: 104,
        exitAt: Date.now(),
        movePct: 4,
        exitReason: 'Take profit hit',
      },
      {
        id: 'review-btc',
        ts: Date.now() - 1,
        symbol: 'BTC',
        side: 'buy',
        regime: 'Downtrend',
        entry: 60_000,
        qty: 0.1,
        reviews,
        outcome: 'loss',
        exitPrice: 58_000,
        exitAt: Date.now(),
        movePct: -3.3,
        exitReason: 'Stop loss hit',
      },
    ])
    render(<AgentsPanel proposals={[]} context={context()} />)

    const list = screen.getByLabelText('Recent reviewed proposals')
    expect(within(list).getAllByRole('listitem')).toHaveLength(2)
    fireEvent.change(screen.getByLabelText('Filter agent performance by market'), {
      target: { value: 'BTC' },
    })
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(1))
    expect(within(list).getByText('BTC')).toBeTruthy()
    expect(within(list).getByText('Stop loss hit')).toBeTruthy()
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
      regime: 'Uptrend',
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
        onPrepareSetup={() => ({
          ok: true as const,
          proposals: [setup],
          candidates: [candidate],
          target: 1,
          scanned: 42,
        })}
        onExecuteSetup={onExecuteSetup}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Prepare desk' }))
    await waitFor(() => expect(screen.getByText('Execute 0 on auto desk')).toBeTruthy())
    expect(
      (screen.getByRole('button', { name: 'Execute 0 on auto desk' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Queue 1 for approval' }))
    await waitFor(() => expect(onExecuteSetup).toHaveBeenCalledWith([setup], 'approval'))
  })

  it('can fill the unanimous setup and queue the reviewed remainder in one click', async () => {
    const green: Proposal = {
      id: 'green-1',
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
      historySource: 'verified',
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
    const revise: Proposal = {
      ...green,
      id: 'revise-1',
      symbol: 'ETH',
      historySource: 'simulated',
      reviews: green.reviews?.map((review, index) => ({
        ...review,
        verdict: index === 2 ? ('revise' as const) : ('approve' as const),
      })),
    }
    const candidate: StrategyCandidate = {
      strategy: 'breakout',
      name: 'Breakout',
      dir: 1,
      regime: 'Uptrend',
      signal: 'Fresh high',
      backtestPct: 4.2,
      trades: 8,
      score: 6.7,
    }
    const onExecuteSetup = vi.fn(async () => ({
      ok: true as const,
      message: 'Filled 1 unanimous setup and queued 1 for approval.',
    }))
    render(
      <AgentsPanel
        proposals={[]}
        context={context()}
        onPrepareSetup={() => ({
          ok: true as const,
          proposals: [green, revise],
          candidates: [candidate],
          target: 2,
          scanned: 42,
        })}
        onExecuteSetup={onExecuteSetup}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Prepare desk' }))
    await waitFor(() => expect(screen.getByText('Execute 1 + queue 1')).toBeTruthy())
    expect(screen.getByText('Verified bars')).toBeTruthy()
    expect(screen.getByText('Simulated bars')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Execute 1 + queue 1' }))
    await waitFor(() => expect(onExecuteSetup).toHaveBeenCalledWith([green, revise], 'mixed'))
    expect(screen.getByText('Filled 1 unanimous setup and queued 1 for approval.')).toBeTruthy()
  })

  it('links an active graduation gate to Setup', () => {
    const onOpenSettings = vi.fn()
    render(
      <AgentsPanel
        proposals={[]}
        context={context()}
        onPrepareSetup={() => ({ ok: false, error: 'none' })}
        unattendedBlock="Momentum has 0 of 20 closed trades"
        onOpenSettings={onOpenSettings}
      />,
    )

    expect(screen.getByText(/Unattended bot paused/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Open Setup' }))
    expect(onOpenSettings).toHaveBeenCalledTimes(1)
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
