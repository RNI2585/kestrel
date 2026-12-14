/** @vitest-environment jsdom */
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import VelaPriceChart from '../components/VelaPriceChart'

describe('VelaPriceChart', () => {
  it('uses the SVG chart when canvas rendering is unavailable', () => {
    render(
      <VelaPriceChart
        data={[100, 101, 102, 103]}
        color="#00c46a"
        label="1D"
        symbol="AAPL"
        mode="line"
        dp={2}
        studies={{ sma: true }}
      />,
    )

    expect(screen.getByLabelText('Interactive price chart')).toBeTruthy()
    expect(screen.getByText(/SMA 20/)).toBeTruthy()
  })

  it('shows the current trade on the chart legend', () => {
    render(
      <VelaPriceChart
        data={[100, 101, 102, 103]}
        color="#00c46a"
        label="1D"
        symbol="BTC"
        mode="line"
        dp={2}
        trade={{
          side: 'long',
          qty: 0.5,
          entry: 100,
          mark: 103,
          pnl: 1.5,
          pnlPct: 3,
          stopLoss: 98,
          takeProfit: 106,
        }}
      />,
    )

    expect(screen.getByLabelText(/Current long 0.5 at 100.00/)).toBeTruthy()
    expect(screen.getByText('LONG 0.5 @ 100.00')).toBeTruthy()
    expect(screen.getByText('SL 98.00')).toBeTruthy()
    expect(screen.getByText('TP 106.00')).toBeTruthy()
  })
})
