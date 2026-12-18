/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import WorkingOrders from '../components/WorkingOrders'
import type { WorkingOrder } from '../trade'

afterEach(cleanup)

const order: WorkingOrder = {
  id: 'ord-1',
  ts: Date.now(),
  symbol: 'XAU',
  side: 'buy',
  qty: 1,
  limit: 2000,
  status: 'working',
  broker: 'paper',
  note: '',
}

describe('WorkingOrders', () => {
  it('offers one action to cancel every resting order', () => {
    const onCancelAll = vi.fn()
    render(
      <WorkingOrders
        orders={[order]}
        onCancel={vi.fn()}
        onSelect={vi.fn()}
        onCancelAll={onCancelAll}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Cancel all working orders' }))
    expect(onCancelAll).toHaveBeenCalledOnce()
  })

  it('hides the bulk action when nothing is resting', () => {
    render(
      <WorkingOrders
        orders={[{ ...order, status: 'filled' }]}
        onCancel={vi.fn()}
        onSelect={vi.fn()}
        onCancelAll={vi.fn()}
      />,
    )
    expect(screen.queryByRole('button', { name: 'Cancel all working orders' })).toBeNull()
  })
})
