import { describe, expect, it } from 'vitest'
import { MarketEngine } from '../market'
import { closedNote, marketState, quoteAgeLabel, quoteStale } from '../session'
import { AUDIT_DEDUPE_MS, AUDIT_LIMIT, noteOnce, pushAudit } from '../audit'
import { timeTicks, positionOf } from '../timeline'
import { strategyRecords } from '../match'
import { monteCarlo, runBacktest, walkForward } from '../backtest'
import { DEFAULT_BOT } from '../bot'
import type { Fill } from '../trade'
import type { Instrument } from '../market'

const utc = (iso: string) => new Date(iso)

describe('market sessions', () => {
  it('runs crypto around the clock', () => {
    expect(marketState('Crypto', utc('2026-11-28T03:00:00Z'))).toBe('open')
  })

  describe('live price handling', () => {
    it('does not invent simulated ticks between live quote updates', () => {
      const engine = new MarketEngine()
      engine.applyLive({
        BTC: { price: 64_000, source: 'test feed', at: Date.now() },
      })

      engine.tick()

      expect(engine.get('BTC')?.price).toBe(64_000)
    })

    it('appends later live quotes instead of rescaling the whole history', () => {
      const engine = new MarketEngine()
      engine.applyLive({
        BTC: { price: 64_000, source: 'test feed', at: Date.now() },
      })
      const anchoredLength = engine.get('BTC')!.history.length

      engine.applyLive({
        BTC: { price: 65_000, source: 'test feed', at: Date.now() + 1 },
      })

      const history = engine.get('BTC')!.history
      expect(history.length).toBeLessThanOrEqual(anchoredLength)
      expect(history[history.length - 2]).toBeCloseTo(64_000, 6)
      expect(history[history.length - 1]).toBe(65_000)
    })
  })

  it('follows the New York cash session in winter and summer', () => {
    // November is EST (UTC-5): 09:30 ET is 14:30 UTC, 16:00 ET is 21:00 UTC.
    expect(marketState('Stocks', utc('2026-11-24T14:29:00Z'))).toBe('closed')
    expect(marketState('Stocks', utc('2026-11-24T14:30:00Z'))).toBe('open')
    expect(marketState('Stocks', utc('2026-11-24T20:59:00Z'))).toBe('open')
    expect(marketState('Stocks', utc('2026-11-24T21:00:00Z'))).toBe('closed')
    expect(marketState('Stocks', utc('2026-11-28T15:00:00Z'))).toBe('closed')
    // July is EDT (UTC-4): 09:30 ET is 13:30 UTC, 16:00 ET is 20:00 UTC.
    expect(marketState('Stocks', utc('2026-07-14T13:29:00Z'))).toBe('closed')
    expect(marketState('Stocks', utc('2026-07-14T13:30:00Z'))).toBe('open')
    expect(marketState('Stocks', utc('2026-07-14T19:59:00Z'))).toBe('open')
    expect(marketState('Stocks', utc('2026-07-14T20:00:00Z'))).toBe('closed')
  })

  it('closes for NYSE holidays and the common 13:00 ET half-days', () => {
    expect(marketState('Stocks', utc('2026-01-01T15:00:00Z'))).toBe('closed')
    expect(marketState('Stocks', utc('2026-01-19T15:00:00Z'))).toBe('closed')
    expect(marketState('Stocks', utc('2026-04-03T15:00:00Z'))).toBe('closed')
    expect(marketState('Stocks', utc('2026-07-03T15:00:00Z'))).toBe('closed')
    expect(marketState('Stocks', utc('2026-11-26T15:00:00Z'))).toBe('closed')
    expect(marketState('Stocks', utc('2026-12-25T15:00:00Z'))).toBe('closed')
    expect(marketState('Stocks', utc('2027-12-31T15:00:00Z'))).toBe('closed')

    // Day after Thanksgiving and Christmas Eve close at 13:00 ET.
    expect(marketState('Stocks', utc('2026-11-27T17:59:00Z'))).toBe('open')
    expect(marketState('Stocks', utc('2026-11-27T18:00:00Z'))).toBe('closed')
    expect(marketState('Stocks', utc('2026-12-24T17:59:00Z'))).toBe('open')
    expect(marketState('Stocks', utc('2026-12-24T18:00:00Z'))).toBe('closed')
    // July 4 2030 is a Thursday, so July 3 closes at 13:00 EDT.
    expect(marketState('Stocks', utc('2030-07-03T16:59:00Z'))).toBe('open')
    expect(marketState('Stocks', utc('2030-07-03T17:00:00Z'))).toBe('closed')
    expect(closedNote('Stocks', utc('2026-11-26T15:00:00Z'))).toContain('Thanksgiving')
    expect(closedNote('Stocks', utc('2026-11-27T18:00:00Z'))).toContain('early close')
  })

  it('trades FX and metals between the Sunday open and the Friday close', () => {
    // Sunday 17:00 ET is 22:00 UTC in winter and 21:00 UTC in summer.
    expect(marketState('Fx', utc('2026-11-29T21:00:00Z'))).toBe('closed')
    expect(marketState('Fx', utc('2026-11-29T22:00:00Z'))).toBe('open')
    expect(marketState('Metals', utc('2026-11-27T21:59:00Z'))).toBe('open')
    expect(marketState('Metals', utc('2026-11-27T22:00:00Z'))).toBe('closed')
  })
})

describe('quote freshness', () => {
  it('never calls a simulated instrument stale', () => {
    expect(quoteStale({ live: false } as Instrument, 10_000_000, 1000)).toBe(false)
  })

  it('treats an untimestamped or old live quote as stale', () => {
    expect(quoteStale({ live: true } as Instrument, 1000, 180_000)).toBe(true)
    expect(quoteStale({ live: true, liveAt: 0 } as Instrument, 1000, 180_000)).toBe(true)
    expect(quoteStale({ live: true, liveAt: 990_000 } as Instrument, 1_000_000, 180_000)).toBe(
      false,
    )
    expect(quoteStale({ live: true, liveAt: 800_000 } as Instrument, 1_000_000, 180_000)).toBe(true)
  })

  it('labels a quote age without making a snapshot look live', () => {
    expect(quoteAgeLabel(undefined, 1_000_000)).toBe('age unknown')
    expect(quoteAgeLabel(999_000, 1_000_000)).toBe('just now')
    expect(quoteAgeLabel(970_000, 1_000_000)).toBe('30s ago')
    expect(quoteAgeLabel(700_000, 1_000_000)).toBe('5m ago')
    expect(quoteAgeLabel(1_000_000 - 7_200_000, 1_000_000)).toBe('2h ago')
  })
})

describe('the desk log', () => {
  it('keeps the newest event first and trims to its limit', () => {
    let log = pushAudit([], { kind: 'feed', detail: 'first' })
    log = pushAudit(log, { kind: 'feed', detail: 'second' })
    expect(log[0].detail).toBe('second')

    let full = [] as typeof log
    for (let i = 0; i < AUDIT_LIMIT + 12; i += 1) {
      full = pushAudit(full, { kind: 'session', detail: `event ${i}` })
    }
    expect(full).toHaveLength(AUDIT_LIMIT)
  })

  it('collapses a condition that merely persists, then logs it again later', () => {
    const start = 1_000_000
    const log = pushAudit([], { kind: 'session', detail: 'shut', ts: start })
    expect(noteOnce(log, { kind: 'session', detail: 'shut', ts: start + 1000 })).toBe(log)
    expect(
      noteOnce(log, { kind: 'session', detail: 'shut', ts: start + AUDIT_DEDUPE_MS + 1 }),
    ).toHaveLength(2)
  })
})

describe('the session clock', () => {
  it('builds the 15s → 4h ladder', () => {
    const labels = timeTicks(4 * 3600_000).map((t) => t.label)
    expect(labels.slice(0, 9)).toEqual(['15s', '30s', '45s', '1m', '15m', '30m', '45m', '1h', '4h'])
  })

  it('places a moment inside the stretch it belongs to', () => {
    const ticks = timeTicks(3600_000)
    expect(positionOf(0, 0, ticks)).toBe(0)
    const midway = positionOf(30_000, 0, ticks)
    expect(midway).toBeGreaterThan(0)
    expect(midway).toBeLessThan(positionOf(45_000, 0, ticks))
  })
})

describe('strategy records', () => {
  const fill = (over: Partial<Fill>): Fill => ({
    id: Math.random().toString(36).slice(2),
    ts: 0,
    symbol: 'BTC',
    side: 'buy',
    qty: 1,
    price: 100,
    source: 'bot',
    reason: 'test',
    ...over,
  })

  it('credits a round trip to the strategy that opened it', () => {
    const records = strategyRecords([
      fill({ ts: 1, side: 'buy', price: 100, strategy: 'momentum' }),
      fill({ ts: 2, side: 'sell', price: 110 }),
    ])
    expect(records.momentum).toEqual({ trades: 1, wins: 1, pnl: 10 })
  })

  it('does not reassign a winner to whichever model fired the exit', () => {
    const records = strategyRecords([
      fill({ ts: 1, side: 'buy', price: 100, strategy: 'momentum' }),
      fill({ ts: 2, side: 'sell', price: 110, strategy: 'rsi' }),
    ])
    expect(records.momentum).toEqual({ trades: 1, wins: 1, pnl: 10 })
    expect(records.rsi).toBeUndefined()
  })

  it('leaves an open position uncounted', () => {
    const records = strategyRecords([fill({ ts: 1, side: 'buy', strategy: 'rsi' })])
    expect(records.rsi).toBeUndefined()
  })
})

describe('backtests', () => {
  const opts = {
    symbol: 'BTC',
    vol: 0.004,
    startPrice: 60_000,
    cfg: { ...DEFAULT_BOT, strategy: 'momentum' as const },
    seed: 7,
    ticks: 400,
  }

  it('replays the same seed to the same result', () => {
    const a = runBacktest(opts)
    const b = runBacktest(opts)
    expect(b.endEquity).toBe(a.endEquity)
    expect(b.trades).toBe(a.trades)
    expect(b.maxDrawdownPct).toBe(a.maxDrawdownPct)
  })

  it('produces a different tape for a different seed', () => {
    const a = runBacktest(opts)
    const b = runBacktest({ ...opts, seed: 99 })
    expect(b.endEquity).not.toBe(a.endEquity)
  })

  it('replays supplied market bars instead of a synthetic tape', () => {
    const series = Array.from({ length: 300 }, (_, index) => 60_000 + Math.sin(index / 8) * 900)
    const result = runBacktest({ ...opts, series })
    expect(result.source).toBe('real')
    expect(result.ticks).toBe(series.length)
    expect(result.buyHoldPct).toBeCloseTo(
      ((series[series.length - 1] - series[60]) / series[60]) * 100,
      8,
    )
  })

  it('falls back to a synthetic tape when the real series is too short', () => {
    const result = runBacktest({ ...opts, series: Array.from({ length: 50 }, () => 60_000) })
    expect(result.source).toBe('synthetic')
  })

  it('reports a closed-trade win rate bounded by the round-trip count', () => {
    const result = runBacktest(opts)
    expect(result.wins).toBeLessThanOrEqual(result.trades)
    if (result.trades > 0) {
      expect(result.winRate).not.toBeNull()
      expect(result.winRate!).toBeGreaterThanOrEqual(0)
      expect(result.winRate!).toBeLessThanOrEqual(100)
    }
  })

  it('exposes downside, payoff and significance diagnostics', () => {
    const result = runBacktest(opts)
    expect(result.equityReturns.length).toBeGreaterThan(0)
    expect(result.sortino === null || Number.isFinite(result.sortino)).toBe(true)
    expect(result.kellyPct === null || result.kellyPct >= 0).toBe(true)
    expect(result.pValue === null || (result.pValue >= 0 && result.pValue <= 1)).toBe(true)
    expect(result.volatilityClustering === null || Math.abs(result.volatilityClustering) <= 1).toBe(
      true,
    )
  })

  it('bootstraps a deterministic range of alternate paths', () => {
    const result = runBacktest(opts)
    const a = monteCarlo(result, { runs: 200, seed: 5 })
    const b = monteCarlo(result, { runs: 200, seed: 5 })
    expect(a).not.toBeNull()
    expect(b).toEqual(a)
    expect(a!.runs).toBe(200)
    expect(a!.p05ReturnPct).toBeLessThanOrEqual(a!.medianReturnPct)
    expect(a!.medianReturnPct).toBeLessThanOrEqual(a!.p95ReturnPct)
    expect(a!.profitProbability).toBeGreaterThanOrEqual(0)
    expect(a!.profitProbability).toBeLessThanOrEqual(100)
  })
})

describe('walk-forward validation', () => {
  const args = {
    symbol: 'BTC',
    vol: 0.004,
    startPrice: 60_000,
    baseCfg: { ...DEFAULT_BOT, strategy: 'momentum' as const },
    stopPcts: [1.5, 2.5],
    takeProfitPcts: [4, 8],
    riskPcts: [2],
    trainSeeds: [11, 12],
    testSeeds: [91, 92],
    ticks: 300,
  }

  it('fits a combination from the grid and scores it twice', () => {
    const result = walkForward(args)
    expect(args.stopPcts).toContain(result.fitted.stopPct)
    expect(args.takeProfitPcts).toContain(result.fitted.takeProfitPct)
    expect(result.inSample.runs).toBe(args.trainSeeds.length)
    expect(result.outOfSample.runs).toBe(args.testSeeds.length)
    expect(result.decayPct).toBeCloseTo(result.outOfSample.returnPct - result.inSample.returnPct, 8)
    expect(result.survives).toBe(result.outOfSample.returnPct > 0)
    expect(result.trials).toBe(4)
  })

  it('is deterministic for fixed seeds', () => {
    const a = walkForward(args)
    const b = walkForward(args)
    expect(b).toEqual(a)
  })

  it('fits on the first 70% of real bars and scores the rest', () => {
    const series = Array.from({ length: 300 }, (_, index) => 60_000 + Math.sin(index / 8) * 900)
    const result = walkForward({ ...args, series })
    expect(result.inSample.runs).toBe(1)
    expect(result.outOfSample.runs).toBe(1)
    expect(result.inSample.trades).toBeGreaterThanOrEqual(0)
  })

  it('keeps both slices real for a year of daily bars', () => {
    const series = Array.from({ length: 250 }, (_, index) => 60_000 + Math.sin(index / 8) * 900)
    const result = walkForward({ ...args, series })
    expect(result.inSample.runs).toBe(1)
    expect(result.outOfSample.runs).toBe(1)
  })
})
