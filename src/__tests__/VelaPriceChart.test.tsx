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
})
