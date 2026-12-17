/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Reconciliation from '../components/Reconciliation'

afterEach(cleanup)

const pending = {
  exits: [{ symbol: 'BTC', at: 1 }],
  reservations: [
    {
      id: 'buy-1',
      assetClass: 'Stocks' as const,
      symbol: 'AAPL',
      notional: 1000,
      opensPosition: true,
      expiresAt: Date.now() + 60_000,
      at: 1,
    },
  ],
}

describe('reconciliation pending venue checks', () => {
  it('shows persisted checks and lets the operator clear them', () => {
    const onClearExit = vi.fn()
    const onClearReservation = vi.fn()
    const onClearAll = vi.fn()
    render(
      <Reconciliation
        fills={[]}
        pending={pending}
        onClearExit={onClearExit}
        onClearReservation={onClearReservation}
        onClearAll={onClearAll}
      />,
    )

    expect(screen.getByText('Awaiting venue confirmation')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Clear BTC exit' }))
    expect(onClearExit).toHaveBeenCalledWith('BTC')
    fireEvent.click(screen.getByRole('button', { name: 'Clear AAPL buy check' }))
    expect(onClearReservation).toHaveBeenCalledWith('buy-1')
    fireEvent.click(screen.getByRole('button', { name: 'Clear all pending venue checks' }))
    expect(onClearAll).toHaveBeenCalled()
  })

  it('hides the section when nothing is pending', () => {
    render(<Reconciliation fills={[]} pending={{ exits: [], reservations: [] }} />)
    expect(screen.queryByText('Awaiting venue confirmation')).toBeNull()
  })
})
