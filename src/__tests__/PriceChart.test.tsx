/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import PriceChart from '../components/PriceChart'

afterEach(cleanup)

const data = Array.from({ length: 60 }, (_, i) => 100 + Math.sin(i / 4) * 3)

describe('PriceChart interaction', () => {
  it('renders moving averages and exposes an accessible price table', () => {
    render(<PriceChart data={data} color="#00c46a" label="1D" studies={{ sma: true }} />)

    expect(screen.getByText(/SMA 20/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Table' }))
    expect(screen.getByRole('table')).toBeTruthy()
    expect(screen.getByRole('columnheader', { name: 'Price' })).toBeTruthy()
  })

  it('zooms with the controls and moves the keyboard crosshair', () => {
    render(<PriceChart data={data} color="#00c46a" label="1D" />)
    const plot = screen.getByLabelText('Interactive price chart')

    expect((screen.getByLabelText('Reset zoom') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByLabelText('Zoom in'))
    expect((screen.getByLabelText('Reset zoom') as HTMLButtonElement).disabled).toBe(false)

    fireEvent.keyDown(plot, { key: 'ArrowRight' })
    expect(screen.getByText(/of 1D/)).toBeTruthy()
  })
})
