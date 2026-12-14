/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PositionCard from '../components/PositionCard'
import type { Instrument } from '../market'

afterEach(cleanup)

const instrument: Instrument = {
  symbol: 'XAU',
  name: 'Gold spot',
  cls: 'Metals',
  dp: 2,
  price: 100,
  prevClose: 99,
  history: [99, 100],
  vol: 0.01,
  base: 100,
}

describe('PositionCard', () => {
  it('shows the attached stop, target and trail label', () => {
    render(
      <PositionCard
        instrument={instrument}
        holding={{ qty: 2, avgCost: 90 }}
        exit={{ stopLoss: 95, takeProfit: 110, entry: 90, trailPct: 2 }}
        onClose={vi.fn()}
      />,
    )
    expect(screen.getByText('XAU · trail 2%')).toBeTruthy()
    expect(screen.getByText('Trailing stop')).toBeTruthy()
    expect(screen.getByText('Target')).toBeTruthy()
    expect(screen.getByText('5.00% away')).toBeTruthy()
    expect(screen.getByText('10.00% away')).toBeTruthy()
  })
})
