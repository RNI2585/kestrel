/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TradeCharts from '../components/TradeCharts'
import type { Instrument } from '../market'

afterEach(cleanup)

function instrument(
  symbol: string,
  cls: Instrument['cls'],
  entry: number,
  price: number,
): Instrument {
  const history = Array.from({ length: 60 }, (_, i) => entry + Math.sin(i / 5) * 0.5)
  history[history.length - 1] = price
  return {
    symbol,
    name: symbol,
    cls,
    dp: 2,
    price,
    prevClose: price,
    history,
    vol: 0.002,
    base: entry,
    live: true,
    source: 'Test',
    liveAt: Date.now(),
    historyVerified: true,
  }
}

describe('TradeCharts', () => {
  it('puts instruments of the same class on one chart and separates classes', () => {
    const onSelect = vi.fn()
    render(
      <TradeCharts
        onSelect={onSelect}
        rows={[
          {
            instrument: instrument('BTC', 'Crypto', 100, 103),
            holding: { qty: 1, avgCost: 100 },
            value: 103,
          },
          {
            instrument: instrument('ETH', 'Crypto', 50, 48),
            holding: { qty: 2, avgCost: 50 },
            value: 96,
          },
          {
            instrument: instrument('AAPL', 'Stocks', 200, 205),
            holding: { qty: 1, avgCost: 200 },
            value: 205,
          },
        ]}
      />,
    )

    expect(screen.getByRole('img', { name: /Crypto open-trade/ })).toBeTruthy()
    expect(screen.getByRole('img', { name: /Stocks open-trade/ })).toBeTruthy()
    expect(screen.getByText('BTC')).toBeTruthy()
    expect(screen.getByText('ETH')).toBeTruthy()
    expect(screen.getByText('AAPL')).toBeTruthy()

    fireEvent.click(screen.getByText('ETH'))
    expect(onSelect).toHaveBeenCalledWith('ETH')
  })
})
