/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'

/** A small in-memory Storage, so the test does not depend on the host's. */
class MemoryStorage implements Storage {
  private map = new Map<string, string>()
  get length() {
    return this.map.size
  }
  clear() {
    this.map.clear()
  }
  getItem(key: string) {
    return this.map.get(key) ?? null
  }
  key(index: number) {
    return [...this.map.keys()][index] ?? null
  }
  removeItem(key: string) {
    this.map.delete(key)
  }
  setItem(key: string, value: string) {
    this.map.set(key, String(value))
  }
}

beforeEach(() => {
  vi.stubGlobal('localStorage', new MemoryStorage())
  // No network and no sockets in a unit test: the desk has to survive a dead
  // feed, which is exactly what the simulated tape and the badge are for.
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new Error('offline'))),
  )
  vi.stubGlobal('WebSocket', undefined)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const openDesk = () => fireEvent.click(screen.getByRole('button', { name: 'Desk' }))
const openMore = () => fireEvent.click(screen.getByRole('button', { name: 'More sections' }))

describe('the terminal shell', () => {
  it('signs in and moves between the views without throwing', () => {
    render(<App />)

    expect(screen.getByRole('heading', { name: 'Sign in to your desk' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Continue as guest' }))

    expect(screen.getByText('RAHADESK')).toBeTruthy()
    const autoToggle = screen.getByRole('button', { name: /Auto execute/ })
    expect(autoToggle).toBeTruthy()
    expect(autoToggle.textContent).toContain('paused')

    fireEvent.click(screen.getByRole('button', { name: 'Trades' }))
    expect(screen.getByRole('heading', { name: 'Current trades' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'No trades yet' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Portfolio risk' })).toBeTruthy()

    openMore()
    fireEvent.click(screen.getByRole('button', { name: /Brokers/ }))
    expect(screen.getByRole('heading', { name: 'Costs & reconciliation' })).toBeTruthy()

    openMore()
    fireEvent.click(screen.getByRole('button', { name: /Setup/ }))
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeTruthy()
    expect(screen.getByText('Quote stream URL')).toBeTruthy()
    expect(screen.getByText('Agent & risk thresholds')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Desk' }))
    expect(screen.getByRole('heading', { name: 'XAU' })).toBeTruthy()
  }, 30_000)

  it('arms auto execution and reflects it in the chrome', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Continue as guest' }))

    const toggle = screen.getByRole('button', { name: /Auto execute/ })
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    expect(toggle.textContent).toContain('scanning')
  }, 30_000)

  it('offers explicit choices when another tab changes the desk', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Continue as guest' }))

    fireEvent(window, new StorageEvent('storage', { key: null }))

    expect(screen.getByText(/Another tab changed this desk/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Reload latest' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Keep this tab' })).toBeTruthy()
  }, 30_000)

  it('opens the desk from a restored profile without a sign-in screen', () => {
    localStorage.setItem(
      'kestrel.profile.v1',
      JSON.stringify({ name: 'Alex Mercer', email: '', since: Date.now() }),
    )
    render(<App />)
    expect(screen.queryByRole('heading', { name: 'Sign in to your desk' })).toBeNull()
    expect(screen.getByText('Alex')).toBeTruthy()
  }, 30_000)

  it('keeps a saved catalog symbol once the directory loads', async () => {
    localStorage.setItem(
      'kestrel.profile.v1',
      JSON.stringify({ name: 'Alex Mercer', email: '', since: Date.now() }),
    )
    localStorage.setItem(
      'kestrel.chart.v1',
      JSON.stringify({ symbol: 'AAPL', range: '1D', mode: 'candles', studies: {} }),
    )
    localStorage.setItem(
      'kestrel.catalog.v1',
      JSON.stringify({
        at: Date.now(),
        assets: [
          {
            symbol: 'AAPL',
            name: 'Apple',
            cls: 'Stocks',
            price: 230,
            source: 'NYSE',
            rank: 0,
          },
        ],
        sources: [{ name: 'NYSE', detail: '1 listed' }],
        failed: [],
        krakenPairs: [],
      }),
    )

    render(<App />)
    openDesk()
    await waitFor(() => expect(screen.getByRole('heading', { name: 'AAPL' })).toBeTruthy())
  }, 30_000)

  it('keeps a saved symbol while a partial catalog retries its failed venue', async () => {
    localStorage.setItem(
      'kestrel.profile.v1',
      JSON.stringify({ name: 'Alex Mercer', email: '', since: Date.now() }),
    )
    localStorage.setItem(
      'kestrel.chart.v1',
      JSON.stringify({ symbol: 'AAPL', range: '1D', mode: 'candles', studies: {} }),
    )
    localStorage.setItem(
      'kestrel.catalog.v1',
      JSON.stringify({
        at: Date.now(),
        assets: [
          {
            symbol: 'MSFT',
            name: 'Microsoft',
            cls: 'Stocks',
            price: 420,
            source: 'NYSE',
            rank: 0,
          },
        ],
        sources: [{ name: 'NYSE', detail: '1 listed' }],
        failed: ['Coinbase unavailable'],
        krakenPairs: [],
      }),
    )
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        const body = url.includes('provider=nasdaq')
          ? {
              data: {
                table: {
                  rows: [{ symbol: 'AAPL', name: 'Apple', lastsale: '$230', netchange: '1' }],
                },
              },
            }
          : {}
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }),
    )

    render(<App />)
    openDesk()
    await waitFor(() => expect(screen.getByRole('heading', { name: 'AAPL' })).toBeTruthy())
  }, 30_000)

  it('moves the day anchor with a deposit so "today" stays flat', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Continue as guest' }))
    fireEvent.click(screen.getByRole('button', { name: 'Trades' }))

    fireEvent.change(screen.getByLabelText('Paper capital'), { target: { value: '5000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Deposit' }))

    expect(screen.getByText('0.00% today')).toBeTruthy()
    expect(screen.getAllByText('$105,000.00').length).toBeGreaterThan(0)
    expect(screen.getByText('Capital flows')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'No trades yet' })).toBeTruthy()
    expect(screen.getByText('+$5,000.00')).toBeTruthy()
  }, 30_000)

  it('fires an armed price alert on the next scan', async () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Continue as guest' }))
    openDesk()

    fireEvent.change(screen.getByLabelText('Price'), { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Arm alert' }))

    await waitFor(() => expect(screen.getByText(/^hit /)).toBeTruthy(), { timeout: 5_000 })
    fireEvent.click(screen.getByRole('button', { name: 'Trades' }))
    expect(screen.getByText(/Crossed above/)).toBeTruthy()
  }, 30_000)
})
