/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import HelpPanel from '../components/HelpPanel'
import type { FeedHealth } from '../feedHealth'
import type { Profile } from '../settings'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const profile: Profile = {
  name: 'Alex Mercer',
  email: 'alex@example.com',
  since: Date.now(),
  role: 'trader',
}

const health: FeedHealth = {
  at: Date.now(),
  live: 12,
  stale: 1,
  sources: [],
  failed: ['Kraken timeout'],
  stream: { state: 'live', detail: 'Coinbase connected', at: Date.now() },
  equities: { state: 'live', detail: 'Yahoo connected', at: Date.now() },
  bridge: { state: 'idle', detail: 'No bridge configured', at: 0 },
  bridgeConfigured: false,
}

describe('HelpPanel', () => {
  it('explains paper mode, data labels and shortcuts', () => {
    render(<HelpPanel profile={profile} feedHealth={health} equity={101_000} />)
    expect(screen.getByRole('heading', { name: 'Help & diagnostics' })).toBeTruthy()
    expect(screen.getByText(/RAHADESK is a paper terminal/)).toBeTruthy()
    expect(screen.getByText(/Live/)).toBeTruthy()
    expect(screen.getByText(/Ctrl\/Cmd K/)).toBeTruthy()
  })

  it('copies a diagnostic snapshot for support', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { userAgent: 'KestrelTest/1.0', clipboard: { writeText } })
    render(<HelpPanel profile={profile} feedHealth={health} equity={101_000} />)

    fireEvent.click(screen.getByRole('button', { name: 'Copy diagnostics' }))
    expect(await screen.findByText('Copied')).toBeTruthy()
    expect(writeText).toHaveBeenCalledOnce()
    expect(writeText.mock.calls[0][0]).toContain('KestrelTest/1.0')
    expect(writeText.mock.calls[0][0]).toContain('Kraken timeout')
  })
})
