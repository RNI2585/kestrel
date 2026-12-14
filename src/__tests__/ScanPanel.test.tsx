/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ScanPanel from '../components/ScanPanel'
import { DEFAULT_BOT } from '../bot'
import type { Instrument } from '../market'

afterEach(cleanup)

function instrument(index: number): Instrument {
  return {
    symbol: `T${index}`,
    name: `Test ${index}`,
    cls: 'Stocks',
    dp: 2,
    price: 20 + index,
    prevClose: 19 + index,
    history: Array.from({ length: 400 }, (_, bar) => 20 + index + Math.sin(bar / 10)),
    vol: 0.001,
    base: 20 + index,
  }
}

describe('ScanPanel', () => {
  it('renders at most 250 ranked rows and reports the hidden remainder', () => {
    const { container } = render(
      <ScanPanel
        instruments={Array.from({ length: 260 }, (_, index) => instrument(index))}
        bot={DEFAULT_BOT}
        onOpen={vi.fn()}
      />,
    )
    expect(container.querySelectorAll('.scan__row')).toHaveLength(250)
    expect(screen.getByText(/250 of 260 markets/)).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Search scanned markets'), {
      target: { value: 'T259' },
    })
    expect(container.querySelectorAll('.scan__row')).toHaveLength(1)
    expect(screen.getByText('T259')).toBeTruthy()
  })
})
