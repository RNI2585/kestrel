/** @vitest-environment jsdom */
import { optionContractLabel } from '../options'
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

  it('shows a covered short as a closed trade, not an open long', () => {
    const shortFills: Fill[] = [
      {
        id: 'short-open',
        ts: 1_700_000_000_000,
        symbol: 'XAU',
        side: 'sell',
        qty: 1,
        price: 3_700,
        source: 'manual',
        reason: 'Opened short',
        direction: 'short',
        action: 'open',
      },
      {
        id: 'short-close',
        ts: 1_700_000_060_000,
        symbol: 'XAU',
        side: 'buy',
        qty: 1,
        price: 3_690,
        source: 'manual',
        reason: 'Covered short',
        direction: 'short',
        action: 'close',
        pnl: 10,
      },
    ]
    render(<TradeLog fills={shortFills} priceOf={() => 3_690} onSelect={vi.fn()} />)
    expect(screen.getByText('XAU short')).toBeTruthy()
    expect(screen.getByText('closed')).toBeTruthy()
    expect(screen.queryByText('open')).toBeNull()
  })

  it('marks a written option open at a profit when its premium falls', () => {
    const option = {
      underlying: 'AAPL',
      type: 'put' as const,
      strike: 200,
      expiry: 4_000_000_000_000,
    }
    const written: Fill[] = [
      {
        id: 'option-write',
        ts: 1_700_000_000_000,
        symbol: 'AAPL',
        side: 'sell',
        qty: 1,
        price: 5,
        source: 'manual',
        reason: 'Wrote put',
        option,
        action: 'open',
      },
    ]
    render(
      <TradeLog fills={written} priceOf={() => 210} optionMarkOf={() => 2} onSelect={vi.fn()} />,
    )
    expect(screen.getByText(optionContractLabel(option))).toBeTruthy()
    expect(screen.getByText(/\+\$300\.00/)).toBeTruthy()
  })

  it('labels option contracts and applies their multiplier to the result', () => {
    const option = {
      underlying: 'AAPL',
      type: 'call' as const,
      strike: 200,
      expiry: 4_000_000_000_000,
    }
    const optionFills: Fill[] = [
      {
        id: 'option-open',
        ts: 1_700_000_000_000,
        symbol: 'AAPL',
        side: 'buy',
        qty: 1,
        price: 5,
        source: 'manual',
        reason: 'Bought call',
        option,
        action: 'open',
      },
      {
        id: 'option-close',
        ts: 1_700_000_060_000,
        symbol: 'AAPL',
        side: 'sell',
        qty: 1,
        price: 8,
        source: 'manual',
        reason: 'Sold call',
        option,
        action: 'close',
        pnl: 300,
      },
    ]
    render(<TradeLog fills={optionFills} priceOf={() => 210} onSelect={vi.fn()} />)
    expect(screen.getByText(optionContractLabel(option))).toBeTruthy()
    expect(screen.getAllByText(/\+\$299\.90/).length).toBeGreaterThan(0)
  })
})
