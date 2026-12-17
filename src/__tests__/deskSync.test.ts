/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_BOT } from '../bot'
import { PAPER_BROKER_ID, paperConnection } from '../brokers'
import {
  generateSyncKey,
  loadDeskSync,
  pullDeskSync,
  pushDeskSync,
  saveDeskSync,
  testDeskSync,
  validSyncKey,
  validSyncUrl,
} from '../deskSync'
import { newDayAnchor } from '../risk'
import { START_CASH, startingPortfolio } from '../trade'
import type { StoredState } from '../storage'

function state(): StoredState {
  return {
    portfolio: startingPortfolio(),
    fills: [],
    history: [],
    bot: DEFAULT_BOT,
    orders: [],
    equity: [],
    brokers: [
      paperConnection(),
      {
        id: 'venue-1',
        kind: 'alpaca',
        label: 'Venue',
        endpoint: 'https://example.test',
        key: 'should-not-leave',
        secret: 'should-not-leave',
        status: 'linked',
        message: 'Linked',
      },
    ],
    activeBroker: PAPER_BROKER_ID,
    routes: {},
    exits: {},
    audit: [],
    governor: newDayAnchor(START_CASH, Date.now()),
    flows: [],
  }
}

const config = { url: 'https://example.test/api/billing/state', key: 'a'.repeat(24), auto: false }

describe('desk sync', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.unstubAllGlobals())

  it('validates URLs and keys without accepting plain remote HTTP', () => {
    expect(validSyncUrl('https://example.test/state')).toBe(true)
    expect(validSyncUrl('http://localhost:8787/state')).toBe(true)
    expect(validSyncUrl('http://example.test/state')).toBe(false)
    expect(validSyncUrl('https://user:pass@example.test/state')).toBe(false)
    expect(validSyncKey('short')).toBe(false)
    expect(validSyncKey('a'.repeat(16))).toBe(true)
    expect(generateSyncKey()).toHaveLength(48)
  })

  it('round-trips the saved configuration in the local profile scope', () => {
    expect(saveDeskSync(config)).toBe(true)
    expect(loadDeskSync()).toMatchObject(config)
  })

  it('pushes a snapshot without broker keys', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ ok: true, savedAt: '2026-01-01T00:00:00Z' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const result = await pushDeskSync(config, state())
    expect(result.ok).toBe(true)
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${config.key}`)
    const body = JSON.parse(String(init.body)) as {
      version: number
      state: { brokers: Record<string, unknown>[] }
    }
    expect(body.version).toBeGreaterThan(0)
    expect(body.state.brokers[0]).not.toHaveProperty('key')
    expect(body.state.brokers[0]).not.toHaveProperty('secret')
    expect(body.state.brokers[1].message).toMatch(/Keys are not part/)
  })

  it('pulls and parses a stored snapshot', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              ok: true,
              savedAt: '2026-01-01T00:00:00Z',
              payload: {
                version: 2,
                savedAt: '2026-01-01T00:00:00Z',
                state: { version: 2, ...state() },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
      ),
    )
    const result = await pullDeskSync(config)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.portfolio.cash).toBe(START_CASH)
  })

  it('does not mistake a static-host HTML response for a stored snapshot', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('<html>not the worker</html>', {
            status: 200,
            headers: { 'content-type': 'text/html' },
          }),
      ),
    )
    const pushed = await pushDeskSync(config, state())
    expect(pushed.ok).toBe(false)
    const tested = await testDeskSync(config)
    expect(tested.ok).toBe(false)
  })

  it('treats a missing snapshot as a reachable endpoint', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'none' }), { status: 404 })),
    )
    const result = await testDeskSync(config)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.message).toMatch(/no snapshot/i)
  })
})
