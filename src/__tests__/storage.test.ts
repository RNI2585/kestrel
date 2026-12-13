import { afterEach, describe, expect, it, vi } from 'vitest'
import { START_CASH } from '../trade'
import { paperConnection } from '../brokers'
import { loadSettings } from '../settings'
import {
  DESK_STORAGE_KEY,
  SCHEMA_VERSION,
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
    expect(
      parseState('{"portfolio":{"cash":1e309,"holdings":{}}}'),
    ).toBeNull()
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

  it('fills missing legacy account totals from the original defaults', () => {
    const parsed = parseState(
      JSON.stringify({ portfolio: { cash: 500, holdings: { BTC: { qty: 1, avgCost: 10 } } } }),
    )

    expect(parsed?.portfolio).toEqual({
      cash: 500,
      holdings: { BTC: { qty: 1, avgCost: 10 } },
      realized: 0,
      deposited: START_CASH,
    })
  })

  it('keeps a trailing stop on saved exits and drops an out-of-range one', () => {
    const parsed = parseState(
      JSON.stringify({
        portfolio: { cash: 100, holdings: { XAU: { qty: 1, avgCost: 100 } } },
        exits: {
          XAU: { stopLoss: 98, takeProfit: 106, entry: 100, trailPct: 2 },
          BTC: { stopLoss: 90, takeProfit: 120, entry: 100, trailPct: 99 },
          ETH: { stopLoss: 110, takeProfit: 106, entry: 100, trailPct: 2 },
        },
      }),
    )
    expect(parsed?.exits.XAU).toEqual({ stopLoss: 98, takeProfit: 106, entry: 100, trailPct: 2 })
    expect(parsed?.exits.BTC).toEqual({ stopLoss: 90, takeProfit: 120 })
    // A ratcheted trail can sit above the original target; keep the stop.
    expect(parsed?.exits.ETH).toEqual({ stopLoss: 110, takeProfit: 106, entry: 100, trailPct: 2 })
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
    const legacy = parseState(
      JSON.stringify({ portfolio: { cash: 100, holdings: {} } }),
    )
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
      parseState(
        JSON.stringify({ version: '2', portfolio: { cash: 100, holdings: {} } }),
      ),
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
