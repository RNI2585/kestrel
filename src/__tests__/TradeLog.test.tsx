/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TradeLog from '../components/TradeLog'
import type { Fill } from '../trade'

afterEach(cleanup)

const fills: Fill[] = [
  {
    id: 'buy-1',
    ts: 1_700_000_000_000,
    symbol: 'XAU',
    side: 'buy',
    qty: 2,
    price: 3_700,
    source: 'manual',
    reason: 'Manual entry',
  },
  {
    id: 'sell-1',
    ts: 1_700_000_060_000,
    symbol: 'XAU',
    side: 'sell',
    qty: 2,
    price: 3_730,
    source: 'manual',
    reason: 'Manual exit',
    pnl: 60,
  },
]

describe('TradeLog export', () => {
  it('offers a CSV export once there are fills', () => {
    render(<TradeLog fills={fills} priceOf={() => 3_730} onSelect={vi.fn()} />)
    expect((screen.getByRole('button', { name: 'Export CSV' }) as HTMLButtonElement).disabled).toBe(
      false,
    )
  })

  it('disables export when the log is empty', () => {
    render(<TradeLog fills={[]} priceOf={() => undefined} onSelect={vi.fn()} />)
    expect((screen.getByRole('button', { name: 'Export CSV' }) as HTMLButtonElement).disabled).toBe(
      true,
    )
  })
})
