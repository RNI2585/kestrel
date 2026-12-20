/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import FeedHealthPanel from '../components/FeedHealthPanel'
import type { FeedHealth } from '../feedHealth'
import { clockTime } from '../format'

afterEach(cleanup)

function health(overrides: Partial<FeedHealth> = {}): FeedHealth {
  return {
    at: 1_700_000_000_000,
    live: 12,
    stale: 0,
    sources: [{ name: 'Coinbase', detail: '7 crypto pairs', at: 1_700_000_060_000 }],
    failed: [],
    stream: { state: 'live', detail: 'Streaming 7 crypto pairs', at: 1_700_000_000_000 },
    equities: { state: 'live', detail: 'Streaming 20 stock symbols', at: 1_700_000_000_000 },
    bridge: { state: 'idle', detail: 'No bridge configured', at: 0 },
    bridgeConfigured: false,
    ...overrides,
  }
}

describe('FeedHealthPanel', () => {
  it('shows a healthy tape with sources and no bridge row', () => {
    render(<FeedHealthPanel health={health()} />)

    expect(screen.getByText('Tape healthy')).toBeTruthy()
    expect(screen.getByText('12')).toBeTruthy()
    expect(screen.getByText('Coinbase')).toBeTruthy()
    expect(screen.getByText(clockTime(1_700_000_060_000))).toBeTruthy()
    expect(screen.queryByText('Your bridge')).toBeNull()
  })

  it('surfaces stale quotes, feed errors and bridge state', () => {
    render(
      <FeedHealthPanel
        health={health({
          stale: 2,
          failed: ['gold-api missed 1 of 3 metals'],
          stream: { state: 'error', detail: 'Coinbase stream dropped', at: 1 },
          bridge: { state: 'live', detail: 'Streaming your bridge', at: 1 },
          bridgeConfigured: true,
        })}
      />,
    )

    expect(screen.getByText('Attention needed')).toBeTruthy()
    expect(screen.getByText('gold-api missed 1 of 3 metals')).toBeTruthy()
    expect(screen.getByText('Your bridge')).toBeTruthy()
    expect(screen.getByText('Streaming your bridge')).toBeTruthy()
  })

  it('refreshes the poll on demand', () => {
    const onRefresh = vi.fn()
    render(<FeedHealthPanel health={health()} onRefresh={onRefresh} />)
    fireEvent.click(screen.getByRole('button', { name: 'Refresh now' }))
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })
})
