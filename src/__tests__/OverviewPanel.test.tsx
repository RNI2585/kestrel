/** @vitest-environment jsdom */
import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import OverviewPanel from '../components/OverviewPanel'
import type { Fill } from '../trade'

const fills: Fill[] = [
  {
    id: '3',
    ts: Date.now(),
    symbol: 'JPM',
    side: 'buy',
    qty: 1,
    price: 100,
    source: 'manual',
    reason: 'Entry',
  },
  {
    id: '0',
    ts: Date.now() - 120_000,
    symbol: 'XAU',
    side: 'buy',
    qty: 1,
    price: 90,
    source: 'manual',
    reason: 'Entry',
  },
  {
    id: '1',
    ts: Date.now() - 60_000,
    symbol: 'XAU',
    side: 'sell',
    qty: 1,
    price: 100,
    source: 'manual',
    reason: 'Target',
    pnl: 10,
  },
  {
    id: '2',
    ts: Date.now(),
    symbol: 'JPM',
    side: 'sell',
    qty: 1,
    price: 98,
    source: 'bot',
    reason: 'Stop',
    pnl: -2,
  },
]

describe('Nexus overview', () => {
  it('summarises recorded trades and links to the desk', () => {
    const onNavigate = vi.fn()
    const onSelectSymbol = vi.fn()
    render(
      <OverviewPanel
        equity={100_008}
        startingCash={100_000}
        dayChangePct={0.01}
        fills={fills}
        points={[]}
        startTs={Date.now() - 60_000}
        deposited={100_000}
        flows={[]}
        now={Date.now()}
        onNavigate={onNavigate}
        onSelectSymbol={onSelectSymbol}
      />,
    )

    expect(screen.getByRole('heading', { name: 'Market overview' })).toBeTruthy()
    expect(screen.getByText('$7.92')).toBeTruthy()
    expect(screen.getByText('50.0%')).toBeTruthy()
    expect(screen.getByText('1 wins · 1 losses')).toBeTruthy()
    expect(screen.getByText('$3.96')).toBeTruthy()
    const totalTrades = screen.getByText('Total trades').closest('article')
    expect(totalTrades).not.toBeNull()
    expect(within(totalTrades!).getByText('2')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Desk chart/ }))
    expect(onNavigate).toHaveBeenCalledWith('trade')

    fireEvent.click(screen.getAllByRole('button', { name: /JPM/ })[0])
    expect(onSelectSymbol).toHaveBeenCalledWith('JPM')
    expect(onNavigate).toHaveBeenLastCalledWith('trade')
  })
})
