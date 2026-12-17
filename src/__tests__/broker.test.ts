import { describe, expect, it, vi } from 'vitest'
import {
  closeVenuePosition,
  parseBrokerOrderAck,
  probeBridge,
  readVenuePositions,
  submitBrokerOrder,
  venueFillPrice,
  type BrokerConnection,
} from '../brokers'

describe('insecure bridge endpoints', () => {
  const conn: BrokerConnection = {
    id: 'custom-1',
    kind: 'custom',
    label: 'Bridge',
    endpoint: 'http://broker.example',
    key: 'token',
    secret: '',
    status: 'linked',
    message: '',
  }

  it('never sends the bearer token to a plaintext remote endpoint', async () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error('must not be called')))
    vi.stubGlobal('fetch', fetchSpy)
    try {
      expect(await probeBridge(conn)).toMatch(/https/i)
      expect(await readVenuePositions(conn)).toEqual([])
      expect(
        await closeVenuePosition(conn, { id: 'p1', symbol: 'XAU', side: 'long', qty: 1 }),
      ).toMatchObject({ ok: false })
      expect(await venueFillPrice(conn, 'XAU')).toBeNull()
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('broker order configuration failures', () => {
  it('rejects a missing credential without calling the venue', async () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error('must not be called')))
    vi.stubGlobal('fetch', fetchSpy)
    try {
      const result = await submitBrokerOrder(
        {
          id: 'alpaca-1',
          kind: 'alpaca',
          label: 'Alpaca',
          endpoint: 'https://paper-api.alpaca.markets',
          key: '',
          secret: '',
          status: 'linked',
          message: '',
        },
        { symbol: 'AAPL', side: 'buy', qty: 1, price: 100 },
      )
      expect(result).toMatchObject({ ok: false, status: 'rejected' })
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('broker order acknowledgements', () => {
  it('does not call an accepted order a fill', () => {
    expect(parseBrokerOrderAck({ status: 'NEW', orderId: 'venue-123' }, 2)).toEqual({
      status: 'accepted',
      orderId: 'venue-123',
    })
  })

  it('computes a confirmed average price and recognizes partial fills', () => {
    expect(
      parseBrokerOrderAck(
        {
          status: 'PARTIALLY_FILLED',
          orderId: 123,
          executedQty: '0.5',
          cummulativeQuoteQty: '125',
        },
        1,
      ),
    ).toEqual({
      status: 'partial',
      orderId: '123',
      filledQty: 0.5,
      averagePrice: 250,
    })
  })

  it('recognizes complete fills only when execution quantity and price are present', () => {
    expect(
      parseBrokerOrderAck({ status: 'FILLED', executedQty: '2', avgPrice: '101.25' }, 2),
    ).toEqual({
      status: 'filled',
      orderId: undefined,
      filledQty: 2,
      averagePrice: 101.25,
    })
    expect(parseBrokerOrderAck({ status: 'FILLED' }, 2)).toEqual({
      status: 'accepted',
      orderId: undefined,
    })
  })
})
