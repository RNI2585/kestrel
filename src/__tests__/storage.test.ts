import { afterEach, describe, expect, it, vi } from 'vitest'
import { START_CASH } from '../trade'
import { paperConnection } from '../brokers'
import { clearProfile, loadProfile, loadSettings, saveProfile } from '../settings'
import {
  DESK_STORAGE_KEY,
  SCHEMA_VERSION,
  acknowledgeStorageConflict,
  loadBot,
  loadState,
  parseState,
  saveDesk,
} from '../storage'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('saved portfolio validation', () => {
  it('rejects non-finite cash and malformed holdings', () => {
    expect(parseState('{"portfolio":{"cash":1e309,"holdings":{}}}')).toBeNull()
    expect(
      parseState(
        JSON.stringify({
          portfolio: { cash: 100, holdings: { BTC: { qty: '1', avgCost: 10 } } },
        }),
      ),
    ).toBeNull()
    expect(
      parseState(
        JSON.stringify({
          portfolio: { cash: 0, holdings: { BTC: { qty: 1e308, avgCost: 1e308 } } },
        }),
      ),
    ).toBeNull()
  })

  it('keeps an account whose deposited baseline has been fully withdrawn', () => {
    const parsed = parseState(
      JSON.stringify({
        portfolio: { cash: 0, holdings: {}, realized: 0, deposited: 0 },
      }),
    )
    expect(parsed?.portfolio).toMatchObject({ cash: 0, realized: 0, deposited: 0 })
  })

  it('fills missing legacy account totals from the original defaults', () => {
    const parsed = parseState(
      JSON.stringify({ portfolio: { cash: 500, holdings: { BTC: { qty: 1, avgCost: 10 } } } }),
    )

    expect(parsed?.portfolio).toEqual({
      cash: 500,
      holdings: { BTC: { qty: 1, avgCost: 10 } },
      shorts: {},
      options: {},
      realized: 0,
      deposited: START_CASH,
    })
  })

  it('keeps an expired worthless option fill priced at zero', () => {
    const parsed = parseState(
      JSON.stringify({
        portfolio: { cash: 100, holdings: {} },
        fills: [
          {
            id: 'expiry-1',
            ts: 1,
            symbol: 'AAPL',
            side: 'sell',
            qty: 1,
            price: 0,
            source: 'manual',
            reason: 'Expired option settled at intrinsic 0.0000',
            action: 'close',
            option: { underlying: 'AAPL', type: 'call', strike: 200, expiry: 1 },
          },
        ],
      }),
    )
    expect(parsed?.fills[0]?.price).toBe(0)
  })

  it('restores a negative paper cash balance left by a forced liquidation', () => {
    const parsed = parseState(
      JSON.stringify({
        portfolio: {
          cash: -250,
          holdings: {},
          shorts: {},
          options: {},
          realized: 0,
          deposited: 1000,
        },
      }),
    )
    expect(parsed?.portfolio.cash).toBe(-250)
  })

  it('keeps a trailing stop on saved exits and drops an out-of-range one', () => {
    const parsed = parseState(
      JSON.stringify({
        portfolio: { cash: 100, holdings: { XAU: { qty: 1, avgCost: 100 } } },
        exits: {
          XAU: {
            stopLoss: 98,
            takeProfit: 106,
            entry: 100,
            trailPct: 2,
            proposalId: 'manual-1-XAU',
          },
          BTC: { stopLoss: 90, takeProfit: 120, entry: 100, trailPct: 99 },
          ETH: { stopLoss: 110, takeProfit: 106, entry: 100, trailPct: 2 },
          'short:BTC': { stopLoss: 120, takeProfit: 80, entry: 100, trailPct: 2 },
        },
      }),
    )
    expect(parsed?.exits.XAU).toEqual({
      stopLoss: 98,
      takeProfit: 106,
      entry: 100,
      trailPct: 2,
      proposalId: 'manual-1-XAU',
    })
    expect(parsed?.exits.BTC).toEqual({ stopLoss: 90, takeProfit: 120 })
    // A ratcheted trail can sit above the original target; keep the stop.
    expect(parsed?.exits.ETH).toEqual({ stopLoss: 110, takeProfit: 106, entry: 100, trailPct: 2 })
    expect(parsed?.exits['short:BTC']).toEqual({
      stopLoss: 120,
      takeProfit: 80,
      entry: 100,
      trailPct: 2,
      side: 'sell',
    })
  })

  it('keeps attached exits on restored fills and working orders', () => {
    const parsed = parseState(
      JSON.stringify({
        portfolio: { cash: 100, holdings: {} },
        fills: [
          {
            id: 'f1',
            ts: 1,
            symbol: 'BTC',
            side: 'buy',
            qty: 1,
            price: 100,
            source: 'manual',
            reason: 'Entry',
            stopLoss: 95,
            takeProfit: 110,
            proposalId: 'manual-1-BTC',
          },
        ],
        orders: [
          {
            id: 'o1',
            ts: 1,
            symbol: 'BTC',
            side: 'buy',
            qty: 1,
            limit: 90,
            status: 'working',
            broker: 'paper',
            note: '',
            stopLoss: 85,
            takeProfit: 120,
            proposalId: 'sweep-1-BTC',
          },
          {
            id: 'o2',
            ts: 1,
            symbol: 'BTC',
            side: 'buy',
            qty: 1,
            limit: 90,
            status: 'working',
            broker: 'paper',
            note: '',
            stopLoss: 'bad',
          },
        ],
      }),
    )

    expect(parsed?.fills[0]).toMatchObject({
      stopLoss: 95,
      takeProfit: 110,
      proposalId: 'manual-1-BTC',
    })
    expect(parsed?.orders[0]).toMatchObject({
      stopLoss: 85,
      takeProfit: 120,
      proposalId: 'sweep-1-BTC',
    })
    expect(parsed?.orders[1]?.stopLoss).toBeUndefined()
  })

  it('keeps legacy working orders that predate broker and note fields', () => {
    const parsed = parseState(
      JSON.stringify({
        portfolio: { cash: 100, holdings: {} },
        orders: [
          { id: 'old', ts: 1, symbol: 'BTC', side: 'buy', qty: 1, limit: 90, status: 'working' },
        ],
      }),
    )
    expect(parsed?.orders[0]).toMatchObject({ id: 'old', broker: 'Paper ledger', note: '' })
  })

  it('filters malformed fills and orders and bounds imported bot settings', () => {
    const parsed = parseState(
      JSON.stringify({
        portfolio: { cash: 100, holdings: {} },
        fills: [null, { side: 'buy', qty: 1 }],
        orders: [{ status: 'working', qty: 'many' }],
      }),
    )
    expect(parsed?.fills).toEqual([])
    expect(parsed?.orders).toEqual([])

    const bot = loadBot({
      maxAllocPct: 500,
      riskPrefs: { momentum: { riskPct: 500, stopLossPct: 50, takeProfitPct: 0 } },
      params: { momentum: { fast: 500, slow: 1 } },
    })
    expect(bot.maxAllocPct).toBe(100)
    expect(bot.riskPrefs.momentum).toEqual({
      riskPct: 1,
      stopLossPct: 10,
      takeProfitPct: 2,
    })
    expect(bot.params.momentum).toEqual({ fast: 40, slow: 20 })
  })

  it('preserves stop-risk settings already written by the current schema', () => {
    const bot = loadBot({
      strategyMode: 'market-fit',
      riskSizingVersion: 1,
      riskPrefs: { momentum: { riskPct: 2.5, stopLossPct: 2, takeProfitPct: 6 } },
    })

    expect(bot.strategyMode).toBe('market-fit')
    expect(bot.riskPrefs.momentum).toEqual({
      riskPct: 2.5,
      stopLossPct: 2,
      takeProfitPct: 6,
    })
  })

  it('keeps a valid trailing stop and drops an out-of-range one', () => {
    const bot = loadBot({
      riskSizingVersion: 1,
      riskPrefs: {
        momentum: { riskPct: 2, stopLossPct: 2, takeProfitPct: 6, trailPct: 1.5 },
        meanrev: { riskPct: 2, stopLossPct: 2, takeProfitPct: 6, trailPct: 99 },
      },
    })

    expect(bot.riskPrefs.momentum?.trailPct).toBe(1.5)
    expect(bot.riskPrefs.meanrev).not.toHaveProperty('trailPct')
  })

  it('migrates legacy allocation risk without overstating or inventing a saved risk value', () => {
    expect(
      loadBot({
        riskPrefs: { momentum: { riskPct: 2, stopLossPct: 2, takeProfitPct: 6 } },
      }).riskPrefs.momentum?.riskPct,
    ).toBe(0.04)

    expect(
      loadBot({
        riskPrefs: { momentum: { stopLossPct: 2, takeProfitPct: 6 } },
      }).riskPrefs.momentum?.riskPct,
    ).toBe(1)
  })

  it('bounds restored proposal drift settings', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => JSON.stringify({ maxDriftPct: 500 }),
    })

    expect(loadSettings().maxDriftPct).toBe(2)
  })

  it('keeps a known sign-in provider on a saved profile', () => {
    const values = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, String(value)),
      removeItem: (key: string) => values.delete(key),
    })

    saveProfile({
      name: 'Alex',
      email: 'alex@example.com',
      since: 1_000,
      provider: 'google',
      role: 'admin',
    })
    expect(loadProfile()).toMatchObject({ name: 'Alex', provider: 'google', role: 'admin' })
  })

  it('keeps a local account email longer than the old 80 character cap', () => {
    const values = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, String(value)),
      removeItem: (key: string) => values.delete(key),
    })
    const email = `${'a'.repeat(100)}@example.com`

    saveProfile({ name: 'Long email', email, since: 1_000, provider: 'password' })
    expect(loadProfile()?.email).toBe(email)
  })

  it('clears both the current and legacy profile keys on sign out', () => {
    const values = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, String(value)),
      removeItem: (key: string) => values.delete(key),
    })
    saveProfile({ name: 'Alex', email: 'alex@example.com', since: 1_000 })
    values.set('meridian.profile.v1', JSON.stringify({ name: 'Legacy', email: '', since: 1_000 }))

    clearProfile()
    expect(loadProfile()).toBeNull()
    expect(values.has('kestrel.profile.v1')).toBe(false)
    expect(values.has('meridian.profile.v1')).toBe(false)
  })

  it('starts in memory when browser storage is unavailable', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('storage disabled')
      },
    })

    expect(loadState().portfolio.cash).toBe(START_CASH)
  })

  it('refuses to overwrite a desk changed in another tab', () => {
    const values = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, String(value)),
    })
    const state = loadState()

    expect(saveDesk(state)).toBe(true)
    values.set(DESK_STORAGE_KEY, 'updated elsewhere')
    expect(saveDesk(state)).toBe(false)

    acknowledgeStorageConflict()
    expect(saveDesk(state)).toBe(true)
  })

  it('reads cash flows and drops malformed ones', () => {
    const parsed = parseState(
      JSON.stringify({
        portfolio: { cash: 100, holdings: {} },
        flows: [
          { id: 'flow-1', ts: 1_000, amount: 5_000 },
          { id: 'flow-2', ts: 2_000, amount: -2_500 },
          { id: 'bad-zero', ts: 3_000, amount: 0 },
          { id: 'bad-ts', ts: 'soon', amount: 10 },
          { amount: 10 },
        ],
      }),
    )
    expect(parsed?.flows).toEqual([
      { id: 'flow-1', ts: 1_000, amount: 5_000 },
      { id: 'flow-2', ts: 2_000, amount: -2_500 },
    ])
  })

  it('refuses a save from a newer schema and migrates a versionless one', () => {
    const legacy = parseState(JSON.stringify({ portfolio: { cash: 100, holdings: {} } }))
    expect(legacy?.flows).toEqual([])

    expect(
      parseState(
        JSON.stringify({
          version: SCHEMA_VERSION + 1,
          portfolio: { cash: 100, holdings: {} },
        }),
      ),
    ).toBeNull()
    expect(
      parseState(JSON.stringify({ version: '2', portfolio: { cash: 100, holdings: {} } })),
    ).toBeNull()
  })

  it('stamps the schema version and cash flows on every write', () => {
    const values = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, String(value)),
    })
    const state = loadState()
    state.flows = [{ id: 'flow-1', ts: 1_000, amount: 5_000 }]

    expect(saveDesk(state)).toBe(true)
    const saved = JSON.parse(values.get(DESK_STORAGE_KEY) ?? 'null')
    expect(saved.version).toBe(SCHEMA_VERSION)
    expect(saved.flows).toEqual(state.flows)
    expect(parseState(values.get(DESK_STORAGE_KEY) ?? null)?.flows).toEqual(state.flows)
  })

  it('never persists broker credentials, even on a paper connection', () => {
    const values = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, String(value)),
    })
    const state = loadState()
    state.brokers = [
      { ...paperConnection(), key: 'sensitive-key', secret: 'sensitive-secret' },
      {
        ...paperConnection(),
        id: 'custom',
        kind: 'custom',
        label: 'Custom bridge',
        endpoint: 'https://bridge.example',
        key: 'bridge-key',
        secret: 'bridge-secret',
      },
    ]

    expect(saveDesk(state)).toBe(true)
    const saved = JSON.parse(values.get(DESK_STORAGE_KEY) ?? 'null')
    expect(saved.brokers[0]).not.toHaveProperty('key')
    expect(saved.brokers[0]).not.toHaveProperty('secret')
    expect(JSON.stringify(saved)).not.toContain('sensitive-')
    expect(JSON.stringify(saved)).not.toContain('bridge-')
    expect(parseState(values.get(DESK_STORAGE_KEY) ?? null)?.brokers[1]).toMatchObject({
      key: '',
      secret: '',
      status: 'error',
    })
  })
})

describe('short and option books', () => {
  it('restores valid positions and canonicalizes option contract keys', () => {
    const expiry = Date.now() + 7 * 24 * 60 * 60 * 1000
    const parsed = parseState(
      JSON.stringify({
        portfolio: {
          cash: 1000,
          holdings: {},
          shorts: { AAPL: { qty: 2, avgPrice: 100 } },
          options: {
            'not-the-canonical-key': {
              underlying: 'AAPL',
              type: 'call',
              strike: 200,
              expiry,
              qty: 1,
              avgPremium: 5,
              side: 'long',
            },
          },
        },
      }),
    )

    expect(parsed?.portfolio.shorts).toEqual({ AAPL: { qty: 2, avgPrice: 100 } })
    expect(parsed?.portfolio.options?.[`AAPL|call|200|${expiry}`]).toMatchObject({
      qty: 1,
      side: 'long',
    })
  })

  it('merges duplicate canonical option keys instead of overwriting them', () => {
    const expiry = Date.now() + 7 * 24 * 60 * 60 * 1000
    const parsed = parseState(
      JSON.stringify({
        portfolio: {
          cash: 1000,
          holdings: {},
          options: {
            a: {
              underlying: ' aapl ',
              type: 'call',
              strike: 200.000000001,
              expiry,
              qty: 1,
              avgPremium: 5,
              side: 'long',
            },
            b: {
              underlying: 'AAPL',
              type: 'call',
              strike: 199.999999999,
              expiry,
              qty: 3,
              avgPremium: 7,
              side: 'long',
            },
          },
        },
      }),
    )
    expect(parsed?.portfolio.options?.[`AAPL|call|200|${expiry}`]).toMatchObject({
      underlying: 'AAPL',
      strike: 200,
      qty: 4,
      avgPremium: 6.5,
      side: 'long',
    })
  })

  it('drops malformed short and option records without losing the account', () => {
    const parsed = parseState(
      JSON.stringify({
        portfolio: {
          cash: 1000,
          holdings: { AAPL: { qty: 1, avgCost: 100 } },
          shorts: { BAD: { qty: -1, avgPrice: 100 } },
          options: {
            BAD: {
              underlying: 'AAPL',
              type: 'straddle',
              strike: 0,
              expiry: 0,
              qty: 0,
              avgPremium: -1,
              side: 'long',
            },
          },
        },
      }),
    )

    expect(parsed?.portfolio.holdings.AAPL).toEqual({ qty: 1, avgCost: 100 })
    expect(parsed?.portfolio.shorts).toEqual({})
    expect(parsed?.portfolio.options).toEqual({})
  })

  it('keeps the short and option metadata on saved fills', () => {
    const expiry = Date.now() + 7 * 24 * 60 * 60 * 1000
    const parsed = parseState(
      JSON.stringify({
        portfolio: { cash: 1000, holdings: {} },
        fills: [
          {
            id: 'option-fill',
            ts: 1,
            symbol: 'AAPL',
            side: 'buy',
            qty: 1,
            price: 5,
            source: 'manual',
            reason: 'Bought a call',
            action: 'open',
            option: { underlying: 'AAPL', type: 'call', strike: 200, expiry },
          },
        ],
      }),
    )

    expect(parsed?.fills[0]).toMatchObject({
      action: 'open',
      option: { underlying: 'AAPL', type: 'call', strike: 200, expiry },
    })
  })
})
