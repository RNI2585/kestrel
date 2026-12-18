/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Positions, { type PositionRow } from '../components/Positions'

afterEach(cleanup)

const rows: PositionRow[] = [
  { key: 'long-XAU', label: 'XAU', detail: '2 units', value: 200, pnlPct: 4, symbol: 'XAU' },
  { key: 'short-BTC', label: 'BTC', detail: '1 short', value: 50, pnlPct: 2, symbol: 'BTC' },
]

describe('Positions', () => {
  it('offers one action to flatten an open book', () => {
    const onCloseAll = vi.fn()
    render(<Positions rows={rows} onSelect={vi.fn()} onCloseAll={onCloseAll} />)
    fireEvent.click(screen.getByRole('button', { name: 'Close all positions' }))
    expect(onCloseAll).toHaveBeenCalledOnce()
  })

  it('hides the bulk action when there is nothing open', () => {
    render(<Positions rows={[]} onSelect={vi.fn()} onCloseAll={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Close all positions' })).toBeNull()
  })
})
