/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Proposals from '../components/Proposals'
import type { Proposal } from '../settings'
import { AGENTS } from '../agents'

afterEach(cleanup)

describe('broker-accepted proposals', () => {
  it('shows accepted orders as sent, not filled or awaiting approval', () => {
    const proposal: Proposal = {
      id: 'proposal-1',
      ts: Date.now(),
      symbol: 'BTC',
      side: 'buy',
      qty: 1,
      price: 100,
      reason: 'Momentum signal',
      status: 'accepted',
      note: 'Order accepted; fill not confirmed.',
    }

    render(<Proposals proposals={[proposal]} onApprove={vi.fn()} onSkip={vi.fn()} />)

    expect(screen.getByText('Sent')).toBeTruthy()
    expect(screen.getByText('Order accepted; fill not confirmed.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
  })
})

describe('five-agent proposal review', () => {
  const reviews = AGENTS.map((agent, index) => ({
    agentId: agent.id,
    agentName: agent.name,
    role: agent.role,
    verdict: index === 4 ? ('reject' as const) : ('approve' as const),
    confidence: 80,
    comment: `${agent.name} reviewed the plan.`,
    createdAt: new Date().toISOString(),
  }))

  it('lets a risk-reducing exit through even when an entry review rejects it', () => {
    const onApprove = vi.fn()
    const proposal: Proposal = {
      id: 'proposal-exit',
      ts: Date.now(),
      symbol: 'BTC',
      side: 'sell',
      qty: 1,
      price: 100,
      reason: 'Stop loss hit',
      status: 'pending',
      reviews,
    }

    render(<Proposals proposals={[proposal]} onApprove={onApprove} onSkip={vi.fn()} />)

    const approve = screen.getByRole('button', { name: 'Approve' })
    expect(approve.hasAttribute('disabled')).toBe(false)
    approve.click()
    expect(onApprove).toHaveBeenCalledWith('proposal-exit')
  })

  it('shows every desk opinion and blocks a rejected proposal', () => {
    const proposal: Proposal = {
      id: 'proposal-reviewed',
      ts: Date.now(),
      symbol: 'BTC',
      side: 'buy',
      qty: 1,
      price: 100,
      reason: 'Momentum signal',
      status: 'pending',
      stopLoss: 98,
      takeProfit: 106,
      rr: 3,
      reviews,
    }

    render(<Proposals proposals={[proposal]} onApprove={vi.fn()} onSkip={vi.fn()} />)

    expect(screen.getByText('Desk review')).toBeTruthy()
    expect(screen.getByText('MERIDIAN')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Approve' }).hasAttribute('disabled')).toBe(true)
  })
})
