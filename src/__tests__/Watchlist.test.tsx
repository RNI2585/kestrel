/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Watchlist from '../components/Watchlist'
import type { AssetClass, Instrument } from '../market'

afterEach(cleanup)

function instrument(symbol: string, cls: AssetClass = 'Stocks', rank = 0): Instrument {
  return {
    symbol,
    name: `${symbol} name`,
    cls,
    dp: 2,
    price: 10,
    prevClose: 9,
    history: Array.from({ length: 40 }, () => 10),
    vol: 0.001,
    base: 10,
    live: true,
    catalogRank: rank,
  }
}

const stocks = Array.from({ length: 120 }, (_, index) =>
  instrument(`STK${String(index).padStart(3, '0')}`, 'Stocks', index),
)
const cryptos = Array.from({ length: 30 }, (_, index) =>
  instrument(`COIN${index}`, 'Crypto', index),
)
const instruments = [...stocks, ...cryptos]

function renderWatchlist(overrides: Partial<React.ComponentProps<typeof Watchlist>> = {}) {
  return render(
    <Watchlist
      instruments={instruments}
      selected="STK000"
      filter="All"
      onFilter={() => {}}
      onSelect={() => {}}
      onAddStock={() => null}
      favorites={[]}
      onToggleFavorite={() => {}}
      {...overrides}
    />,
  )
}

describe('Watchlist', () => {
  it('renders a virtual window instead of every catalog row', () => {
    const { container } = renderWatchlist()
    const rows = container.querySelectorAll('.row')
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.length).toBeLessThan(30)
  })

  it('searches by symbol and name', () => {
    renderWatchlist()
    const search = screen.getByLabelText('Search instruments')
    fireEvent.change(search, { target: { value: 'STK119' } })
    expect(screen.getByText('STK119')).toBeTruthy()
    expect(screen.queryByText('STK001')).toBeNull()
  })

  it('pins a market and filters to favourites', () => {
    const onToggleFavorite = vi.fn()
    const { rerender } = renderWatchlist({ onToggleFavorite })
    fireEvent.click(screen.getByRole('button', { name: 'Pin STK001' }))
    expect(onToggleFavorite).toHaveBeenCalledWith('STK001')

    rerender(
      <Watchlist
        instruments={instruments}
        selected="STK000"
        filter="All"
        onFilter={() => {}}
        onSelect={() => {}}
        onAddStock={() => null}
        favorites={['STK001']}
        onToggleFavorite={onToggleFavorite}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /★ 1/ }))
    expect(screen.getByText('STK001')).toBeTruthy()
    expect(screen.queryByText('STK002')).toBeNull()
  })

  it('moves focus into the rows with the keyboard', () => {
    renderWatchlist()
    const search = screen.getByLabelText('Search instruments')
    search.focus()
    fireEvent.keyDown(search, { key: 'ArrowDown' })
    expect(document.activeElement?.classList.contains('row__main')).toBe(true)
  })
})
