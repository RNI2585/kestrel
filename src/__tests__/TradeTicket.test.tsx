/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import type { Instrument } from '../market'
import { paperConnection, type BrokerConnection } from '../brokers'
import TradeTicket from '../components/TradeTicket'
import type { StrategyId } from '../bot'
import type { IndicatorReading } from '../trade'

type Recommendation = {
  strategy: StrategyId | null
  dir: -1 | 0 | 1
  reason: string
  regime: string
  verifiedHistory: boolean
  indicators: IndicatorReading[]
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const instrument = (liveAt: number, live = true): Instrument => ({
  symbol: 'AAPL',
  name: 'Apple',
  cls: 'Stocks',
  dp: 2,
  price: 200,
  prevClose: 199,
  history: [199, 200],
  vol: 0.001,
  base: 200,
  live,
  source: 'Test feed',
  liveAt,
})

const bridge: BrokerConnection = {
  id: 'custom-1',
  kind: 'custom',
  label: 'My bridge',
  endpoint: 'https://bridge.example',
  key: '',
  secret: '',
  status: 'linked',
  message: '',
}

function renderTicket(
  ins: Instrument,
  pickedPrice: { price: number; at: number } | null = null,
  recommendation: Recommendation = {
    strategy: null,
    dir: 0,
    reason: 'Warming up',
    regime: 'Warming up',
    verifiedHistory: false,
    indicators: [],
  },
  onSubmit: ComponentProps<typeof TradeTicket>['onSubmit'] = vi.fn(async () => ({
    ok: true as const,
  })),
  activeBrokerId = bridge.id,
) {
  return render(
    <TradeTicket
      instrument={ins}
      cash={1000}
      connections={[paperConnection(), bridge]}
      activeBrokerId={activeBrokerId}
      maxQuoteAgeSec={180}
      remembered={false}
      pickedPrice={pickedPrice}
      recommendation={recommendation}
      onRoute={vi.fn()}
      onSubmit={onSubmit}
    />,
  )
}

describe('broker order quote safeguards', () => {
  it('disables external market orders for stale live prices', () => {
    const { container } = renderTicket(instrument(Date.now() - 181_000))

    expect(screen.getByText(/Market fill.*stale quote/)).toBeTruthy()
    expect((container.querySelector('.submit') as HTMLButtonElement).disabled).toBe(true)
  })

  it('disables external market orders for simulated prices', () => {
    const { container } = renderTicket(instrument(0, false))

    expect(screen.getByText(/Market fill.*simulated quote/)).toBeTruthy()
    expect((container.querySelector('.submit') as HTMLButtonElement).disabled).toBe(true)
  })

  it('labels a delayed provider print as a snapshot, not a live quote', () => {
    const snapshot = { ...instrument(Date.now()), quoteKind: 'snapshot' as const }
    renderTicket(snapshot, null, {
      strategy: null,
      dir: 0,
      reason: 'Warming up',
      regime: 'Warming up',
      verifiedHistory: true,
      indicators: [],
    })

    expect(screen.getByText(/Market fill.*snapshot/)).toBeTruthy()
    expect(screen.queryByText(/Market fill.*live quote/)).toBeNull()
  })

  it('blocks a written option without verified provider data', () => {
    const paper = paperConnection()
    const { container } = render(
      <TradeTicket
        instrument={instrument(Date.now())}
        cash={1000}
        connections={[paper]}
        activeBrokerId={paper.id}
        maxQuoteAgeSec={180}
        remembered={false}
        requireRealData
        recommendation={{
          strategy: null,
          dir: 0,
          reason: 'Warming up',
          regime: 'Warming up',
          verifiedHistory: false,
          indicators: [],
        }}
        onRoute={vi.fn()}
        onSubmit={vi.fn(async () => ({ ok: true as const }))}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Call' }))
    fireEvent.click(screen.getByRole('button', { name: 'Write' }))
    expect(screen.getByText(/Real-data mode is on/)).toBeTruthy()
    expect((container.querySelector('.submit') as HTMLButtonElement).disabled).toBe(true)
  })

  it('blocks paper entries without provider data in real-data mode', () => {
    const paper = paperConnection()
    const { container } = render(
      <TradeTicket
        instrument={instrument(0, false)}
        cash={1000}
        connections={[paper]}
        activeBrokerId={paper.id}
        maxQuoteAgeSec={180}
        remembered={false}
        requireRealData
        recommendation={{
          strategy: null,
          dir: 0,
          reason: 'Warming up',
          regime: 'Warming up',
          verifiedHistory: false,
          indicators: [],
        }}
        onRoute={vi.fn()}
        onSubmit={vi.fn(async () => ({ ok: true as const }))}
      />,
    )

    expect(screen.getByText(/Real-data mode is on/)).toBeTruthy()
    expect((container.querySelector('.submit') as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('order ticket summary', () => {
  it('shows cash as buying power, not a unit count formatted as dollars', () => {
    renderTicket(instrument(Date.now()))

    // cash is $1,000; the ticket must not present the number of units it can
    // afford (5 at $200) as a dollar amount.
    expect(screen.getByText('$1,000.00')).toBeTruthy()
    expect(screen.queryByText('$5.00')).toBeNull()
  })

  it('stamps the ticket model even when market fit is flat', async () => {
    const onSubmit = vi.fn(
      async (..._args: Parameters<ComponentProps<typeof TradeTicket>['onSubmit']>) => ({
        ok: true as const,
      }),
    )
    renderTicket(
      instrument(Date.now()),
      null,
      {
        strategy: 'momentum',
        dir: 0,
        reason: 'Armed model',
        regime: 'Ranging',
        verifiedHistory: true,
        indicators: [],
      },
      onSubmit,
    )

    fireEvent.change(screen.getByLabelText('Quantity of AAPL'), { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: /Buy 1 AAPL/ }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][4]).toMatchObject({ strategy: 'momentum' })
  })

  it('shows the agent-proposed stop and target before and after submission', async () => {
    const onSubmit = vi.fn(async () => ({
      ok: true as const,
      levels: { stopLoss: 190, takeProfit: 220, rr: 3 },
    }))
    render(
      <TradeTicket
        instrument={instrument(Date.now())}
        cash={1000}
        connections={[paperConnection(), bridge]}
        activeBrokerId={bridge.id}
        maxQuoteAgeSec={180}
        remembered={false}
        pickedPrice={null}
        recommendation={{
          strategy: 'momentum',
          dir: 1,
          reason: 'Armed model',
          regime: 'Trending',
          verifiedHistory: true,
          indicators: [],
        }}
        onRoute={vi.fn()}
        onPropose={() => ({ stopLoss: 190, takeProfit: 220, rr: 3 })}
        onSubmit={onSubmit}
      />,
    )

    expect(screen.getByText('Agent stop 190.00')).toBeTruthy()
    expect(screen.getByText('Agent target 220.00')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Quantity of AAPL'), { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: /Buy 1 AAPL/ }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(screen.getByText('Agent stop 190.00')).toBeTruthy()
  })

  it('confirms a placed order instead of silently clearing the quantity', async () => {
    renderTicket(instrument(Date.now()))
    fireEvent.change(screen.getByLabelText('Quantity of AAPL'), { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: /Buy 1 AAPL/ }))
    expect((await screen.findByRole('status')).textContent).toContain('Order placed for 1 AAPL')
  })

  it('opens a limit order at a price picked on the chart', () => {
    renderTicket(instrument(Date.now()), { price: 187.25, at: 1 })

    expect(screen.getByDisplayValue('187.25')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Limit' }).getAttribute('aria-pressed')).toBe('true')
  })
})

describe('multi-method ticket', () => {
  it('sends an explicit short intent and allows limit orders', async () => {
    const onSubmit = vi.fn(async () => ({ ok: true as const }))
    renderTicket(instrument(Date.now()), null, undefined, onSubmit, paperConnection().id)

    fireEvent.click(screen.getByRole('button', { name: 'Short' }))
    expect((screen.getByRole('button', { name: 'Limit' }) as HTMLButtonElement).disabled).toBe(
      false,
    )
    fireEvent.change(screen.getByLabelText('Quantity of AAPL'), { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: /Short 1 AAPL/ }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect((onSubmit.mock.calls[0] as unknown as unknown[])[5]).toEqual({
      kind: 'spot',
      direction: 'short',
    })
  })

  it('sends a call contract with strike and expiry', async () => {
    const onSubmit = vi.fn(async () => ({ ok: true as const }))
    renderTicket(instrument(Date.now()), null, undefined, onSubmit, paperConnection().id)

    fireEvent.click(screen.getByRole('button', { name: 'Call' }))
    fireEvent.change(screen.getByLabelText('Option strike'), { target: { value: '210' } })
    fireEvent.change(screen.getByLabelText('Days to expiry'), { target: { value: '14' } })
    fireEvent.change(screen.getByLabelText('Quantity of AAPL'), { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: /Buy 1 AAPL .*C/ }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    const intent = (onSubmit.mock.calls[0] as unknown as unknown[])[5] as {
      kind: string
      optionType: string
      strike: number
      expiry: number
    }
    expect(intent).toMatchObject({ kind: 'option', optionType: 'call', strike: 210 })
    expect(intent.expiry).toBeGreaterThan(Date.now())
  })

  it('keeps the write side when switching between calls and puts', () => {
    renderTicket(instrument(Date.now()), null, undefined, vi.fn(), paperConnection().id)
    fireEvent.click(screen.getByRole('button', { name: 'Call' }))
    fireEvent.click(screen.getByRole('button', { name: 'Write' }))
    fireEvent.click(screen.getByRole('button', { name: 'Put' }))
    expect(screen.getByRole('button', { name: 'Write' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('uses a matching Yahoo chain mark for the premium', async () => {
    const dayMs = 24 * 60 * 60 * 1000
    const expiry = Math.floor(Date.now() / dayMs) * dayMs + 7 * dayMs
    const upstream = vi.fn(async () =>
      Response.json({
        optionChain: {
          result: [
            {
              expirationDates: [expiry / 1000],
              options: [
                {
                  expirationDate: expiry / 1000,
                  calls: [
                    {
                      strike: 200,
                      bid: 1,
                      ask: 1.2,
                      lastPrice: 1.1,
                      impliedVolatility: 0.32,
                      volume: 10,
                      openInterest: 20,
                    },
                  ],
                  puts: [{ strike: 200, bid: 0.8, ask: 1, lastPrice: 0.9 }],
                },
              ],
            },
          ],
        },
      }),
    )
    vi.stubGlobal('fetch', upstream)
    renderTicket(instrument(Date.now()))
    fireEvent.click(screen.getByRole('button', { name: 'Call' }))
    await screen.findByText(/Yahoo Finance chain/)
    expect(screen.getByText(/Paper call premium 1.1000/)).toBeTruthy()
    expect(screen.getByText(/IV 32.0% from Yahoo/)).toBeTruthy()
  })

  it('snaps the default strike to the nearest listed strike', async () => {
    const dayMs = 24 * 60 * 60 * 1000
    const expiry = Math.floor(Date.now() / dayMs) * dayMs + 7 * dayMs
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          optionChain: {
            result: [
              {
                expirationDates: [expiry / 1000],
                options: [
                  {
                    expirationDate: expiry / 1000,
                    calls: [{ strike: 202.5, bid: 1, ask: 1.2, lastPrice: 1.1 }],
                    puts: [{ strike: 202.5, bid: 0.8, ask: 1, lastPrice: 0.9 }],
                  },
                ],
              },
            ],
          },
        }),
      ),
    )
    renderTicket(instrument(Date.now()))
    fireEvent.click(screen.getByRole('button', { name: 'Call' }))
    await screen.findByText(/Yahoo Finance chain/)
    await waitFor(() =>
      expect((screen.getByLabelText('Option strike') as HTMLInputElement).value).toBe('202.5'),
    )
    expect(screen.getByText(/Paper call premium 1.1000/)).toBeTruthy()
  })

  it('selects a listed expiry from the provider chain', async () => {
    const dayMs = 24 * 60 * 60 * 1000
    const first = Math.floor(Date.now() / dayMs) * dayMs + 7 * dayMs
    const second = first + 7 * dayMs
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          optionChain: {
            result: [
              {
                expirationDates: [first / 1000, second / 1000],
                options: [
                  {
                    expirationDate: first / 1000,
                    calls: [{ strike: 200, bid: 1, ask: 1.2, lastPrice: 1.1 }],
                    puts: [{ strike: 200, bid: 0.8, ask: 1, lastPrice: 0.9 }],
                  },
                ],
              },
            ],
          },
        }),
      ),
    )
    const onSubmit = vi.fn(async () => ({ ok: true as const }))
    renderTicket(instrument(Date.now()), null, undefined, onSubmit, paperConnection().id)
    fireEvent.click(screen.getByRole('button', { name: 'Call' }))
    const picker = await screen.findByLabelText('Listed option expiry')
    fireEvent.change(picker, { target: { value: String(second) } })
    fireEvent.change(screen.getByLabelText('Quantity of AAPL'), { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: /Buy 1 AAPL .*C/ }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    const intent = (onSubmit.mock.calls[0] as unknown as unknown[])[5] as { expiry: number }
    expect(intent.expiry).toBe(second)
  })

  it('blocks an option order with a very wide provider spread', async () => {
    const dayMs = 24 * 60 * 60 * 1000
    const expiry = Math.floor(Date.now() / dayMs) * dayMs + 7 * dayMs
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          optionChain: {
            result: [
              {
                expirationDates: [expiry / 1000],
                options: [
                  {
                    expirationDate: expiry / 1000,
                    calls: [{ strike: 200, bid: 1, ask: 3, lastPrice: 2 }],
                  },
                ],
              },
            ],
          },
        }),
      ),
    )
    const onSubmit = vi.fn(async () => ({ ok: true as const }))
    renderTicket(instrument(Date.now()), null, undefined, onSubmit, paperConnection().id)
    fireEvent.click(screen.getByRole('button', { name: 'Call' }))
    await screen.findByText(/spread exceeds 100%/)
    fireEvent.change(screen.getByLabelText('Quantity of AAPL'), { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: /Buy 1 AAPL .*C/ }))
    await waitFor(() => expect(onSubmit).not.toHaveBeenCalled())
    expect(screen.getAllByText(/spread exceeds 100%/).length).toBeGreaterThan(0)
  })

  it('skips provider chains for non-stock underlyings', () => {
    const upstream = vi.fn()
    vi.stubGlobal('fetch', upstream)
    const metals = {
      ...instrument(Date.now()),
      symbol: 'XAU',
      name: 'Gold spot',
      cls: 'Metals' as const,
    }
    renderTicket(metals)
    fireEvent.click(screen.getByRole('button', { name: 'Call' }))
    expect(screen.getByText(/stocks only/)).toBeTruthy()
    expect(upstream).not.toHaveBeenCalled()
  })

  it('shows an option chain and sends a limit premium for an option', async () => {
    const onSubmit = vi.fn(async () => ({ ok: true as const }))
    renderTicket(instrument(Date.now()), null, undefined, onSubmit, paperConnection().id)

    fireEvent.click(screen.getByRole('button', { name: 'Call' }))
    expect(screen.getByLabelText('Option chain')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Limit' }))
    expect(screen.getByText('Limit premium')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Quantity of AAPL'), { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: /Buy 1 AAPL .* at limit/ }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    const args = onSubmit.mock.calls[0] as unknown as unknown[]
    expect(args[2]).toBe('limit')
    expect(Number(args[3])).toBeGreaterThan(0)
    expect(args[5]).toMatchObject({ kind: 'option', optionType: 'call' })
  })

  it('sends a short limit order', async () => {
    const onSubmit = vi.fn(async () => ({ ok: true as const }))
    renderTicket(instrument(Date.now()), null, undefined, onSubmit, paperConnection().id)

    fireEvent.click(screen.getByRole('button', { name: 'Short' }))
    fireEvent.click(screen.getByRole('button', { name: 'Limit' }))
    fireEvent.change(screen.getByLabelText('Quantity of AAPL'), { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: /Short 1 AAPL at limit/ }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    const args = onSubmit.mock.calls[0] as unknown as unknown[]
    expect(args[2]).toBe('limit')
    expect(args[5]).toEqual({ kind: 'spot', direction: 'short' })
  })
})
