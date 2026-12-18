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

  it('shows long and short books together instead of hiding one', () => {
    const onClose = vi.fn()
    const onCloseShort = vi.fn()
    render(
      <PositionCard
        instrument={instrument}
        holding={{ qty: 2, avgCost: 90 }}
        short={{ qty: 1, avgPrice: 110 }}
        exit={{ stopLoss: 95, takeProfit: 110 }}
        shortExit={{ stopLoss: 115, takeProfit: 100 }}
        onClose={onClose}
        onCloseShort={onCloseShort}
      />,
    )
    expect(screen.getByText('Units')).toBeTruthy()
    expect(screen.getByText('Short units')).toBeTruthy()
    expect(screen.getByText('115.00')).toBeTruthy()
    screen.getByRole('button', { name: 'Close position at market' }).click()
    screen.getByRole('button', { name: 'Cover short at market' }).click()
    expect(onClose).toHaveBeenCalled()
    expect(onCloseShort).toHaveBeenCalled()
  })

  it('offers half closes for long, short and option positions', () => {
    const onCloseQty = vi.fn()
    const onCloseShortQty = vi.fn()
    const onCloseOptionQty = vi.fn()
    render(
      <PositionCard
        instrument={instrument}
        holding={{ qty: 4, avgCost: 90 }}
        short={{ qty: 3, avgPrice: 110 }}
        options={[
          {
            key: 'XAU|call|100|4000000000000',
            label: 'XAU 100C 7D',
            side: 'long',
            qty: 2,
            avgPremium: 4,
            mark: 6,
          },
        ]}
        onClose={vi.fn()}
        onCloseQty={onCloseQty}
        onCloseShort={vi.fn()}
        onCloseShortQty={onCloseShortQty}
        onCloseOption={vi.fn()}
        onCloseOptionQty={onCloseOptionQty}
      />,
    )
    screen.getByRole('button', { name: 'Close half at market' }).click()
    screen.getByRole('button', { name: 'Cover half at market' }).click()
    screen.getByRole('button', { name: 'Close half XAU 100C 7D at mark' }).click()
    expect(onCloseQty).toHaveBeenCalledWith(2)
    expect(onCloseShortQty).toHaveBeenCalledWith(1.5)
    expect(onCloseOptionQty).toHaveBeenCalledWith('XAU|call|100|4000000000000', 1)
  })

  it('offers exercise only for long option positions', () => {
    const onExerciseOption = vi.fn()
    render(
      <PositionCard
        instrument={instrument}
        options={[
          {
            key: 'XAU|call|100|4000000000000',
            label: 'XAU 100C 7D',
            side: 'long',
            qty: 2,
            avgPremium: 4,
            mark: 6,
          },
          {
            key: 'XAU|put|100|4000000000000',
            label: 'XAU 100P 7D',
            side: 'short',
            qty: 1,
            avgPremium: 4,
            mark: 3,
          },
        ]}
        onClose={vi.fn()}
        onExerciseOption={onExerciseOption}
      />,
    )
    screen.getByRole('button', { name: 'Exercise XAU 100C 7D at intrinsic' }).click()
    expect(onExerciseOption).toHaveBeenCalledWith('XAU|call|100|4000000000000')
    expect(screen.queryByRole('button', { name: 'Exercise XAU 100P 7D at intrinsic' })).toBeNull()
  })

  it('shows a paper option position and its close action', () => {
    const onCloseOption = vi.fn()
    render(
      <PositionCard
        instrument={instrument}
        options={[
          {
            key: 'XAU|call|100|4000000000000',
            label: 'XAU 100C 7D',
            side: 'long',
            qty: 2,
            avgPremium: 4,
            mark: 6,
          },
        ]}
        onClose={vi.fn()}
        onCloseOption={onCloseOption}
      />,
    )
    expect(screen.getByText('XAU 100C 7D')).toBeTruthy()
    expect(screen.getByText(/\+\$400\.00/)).toBeTruthy()
    screen.getByRole('button', { name: 'Close XAU 100C 7D at mark' }).click()
    expect(onCloseOption).toHaveBeenCalledWith('XAU|call|100|4000000000000')
  })
})
