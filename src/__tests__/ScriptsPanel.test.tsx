/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ScriptsPanel from '../components/ScriptsPanel'
import type { Instrument } from '../market'
import type { ScriptStep } from '../scripts'
import { startingPortfolio } from '../trade'

afterEach(cleanup)

function instrument(): Instrument {
  const history = Array.from({ length: 160 }, (_, i) => 100 + i * 0.12 + Math.sin(i / 9) * 0.35)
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

describe('scripts sweep setup ticket', () => {
  it('selects any sweep row, reviews it with all five agents and places the trade', async () => {
    const onRun = vi.fn(async (_steps: ScriptStep[], _prepared?: unknown) => [
      'Bought XAU at the selected setup.',
    ])
    const onLevelsChange = vi.fn()
    const onShowLevels = vi.fn()
    const xau = instrument()

    render(
      <ScriptsPanel
        instruments={[xau]}
        selected="XAU"
        onSelect={vi.fn()}
        equity={100_000}
        cash={100_000}
        holdingQty={0}
        portfolio={startingPortfolio()}
        onRun={onRun}
        onShowLevels={onShowLevels}
        onLevelsChange={onLevelsChange}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Analyse chart & write script' }))
    expect(screen.getByText(/XAU · 160 bars read/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Sweep 32 combos/ }))
    await waitFor(() => expect(screen.getByText(/All 32 combos are selectable/)).toBeTruthy())

    fireEvent.click(screen.getAllByRole('button', { name: 'Use setup' })[0])

    expect(screen.getByText(/Prepared setup · XAU/)).toBeTruthy()
    expect(screen.getByText(/All five agents cleared this setup/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Run script' })).toBeNull()
    expect(document.querySelectorAll('.chartplan__review')).toHaveLength(5)

    fireEvent.click(screen.getByRole('button', { name: 'Place trade' }))
    await waitFor(() => expect(onRun).toHaveBeenCalledTimes(1))

    const steps = onRun.mock.calls[0][0]
    expect(steps.some((step) => step.kind === 'order')).toBe(true)
    const prepared = onRun.mock.calls[0][1] as { id?: string; reviews?: unknown[] } | undefined
    expect(prepared?.id).toContain('sweep-')
    expect(prepared?.reviews).toHaveLength(5)
    expect(onLevelsChange).toHaveBeenCalled()
  })
})
