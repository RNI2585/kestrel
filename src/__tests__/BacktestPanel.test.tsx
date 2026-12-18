/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_BOT } from '../bot'
import BacktestPanel from '../components/BacktestPanel'
import type { Instrument } from '../market'

afterEach(cleanup)

function instrument(): Instrument {
  const history = Array.from({ length: 140 }, (_, i) => 100 + Math.sin(i / 9) * 2 + i * 0.03)
  return {
    symbol: 'XAU',
    name: 'Gold spot',
    cls: 'Metals',
    dp: 2,
    price: history[history.length - 1],
    prevClose: history[history.length - 2],
    history,
    vol: 0.002,
    base: 100,
    live: true,
    source: 'Test feed',
    liveAt: Date.now(),
    historyVerified: true,
  }
}

describe('backtest execution', () => {
  it('starts the tested model on the paper ledger', async () => {
    const onExecute = vi.fn()
    render(
      <BacktestPanel
        instrument={instrument()}
        bot={DEFAULT_BOT}
        history={instrument().history}
        onExecute={onExecute}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Run backtest' }))
    await waitFor(() => expect(screen.getByText('Bot return')).toBeTruthy(), { timeout: 4000 })
    expect(screen.getByText('Execute backtested strategy')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Execute paper' }))
    expect(onExecute).toHaveBeenCalledWith(DEFAULT_BOT, 'auto', 'Tested setup')
  })

  it('can queue the tested model for approval instead', async () => {
    const onExecute = vi.fn()
    render(
      <BacktestPanel
        instrument={instrument()}
        bot={DEFAULT_BOT}
        history={instrument().history}
        onExecute={onExecute}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Run backtest' }))
    await waitFor(() => expect(screen.getByText('Bot return')).toBeTruthy(), { timeout: 4000 })

    fireEvent.click(screen.getByRole('button', { name: 'Queue approval' }))
    expect(onExecute).toHaveBeenCalledWith(DEFAULT_BOT, 'approval', 'Tested setup')
  })

  it('bootstraps the tested curve on demand', async () => {
    render(
      <BacktestPanel
        instrument={instrument()}
        bot={DEFAULT_BOT}
        history={instrument().history}
        onExecute={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Run backtest' }))
    await waitFor(() => expect(screen.getByText('Bot return')).toBeTruthy(), { timeout: 4000 })

    fireEvent.click(screen.getByRole('button', { name: 'Monte Carlo' }))
    await waitFor(() => expect(screen.getByText('Monte Carlo bootstrap')).toBeTruthy(), {
      timeout: 4000,
    })
    expect(screen.getByText('P(profit)')).toBeTruthy()
  })
})
