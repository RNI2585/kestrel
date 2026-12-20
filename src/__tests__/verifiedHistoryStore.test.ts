/** @vitest-environment jsdom */
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { MarketEngine, type Instrument } from '../market'
import {
  MAX_STORED_SERIES,
  clearVerifiedHistory,
  restoreVerifiedHistory,
  restoreVerifiedHistoryAsync,
  saveVerifiedHistory,
} from '../verifiedHistoryStore'
import { MAX_BOT_BARS } from '../verifiedHistory'

function bars(count = 70) {
  return Array.from({ length: count }, (_, index) => {
    const close = 100 + index * 0.1
    return {
      time: Date.UTC(2026, 0, 1) + index * 86_400_000,
      open: close - 0.2,
      high: close + 0.4,
      low: close - 0.5,
      close,
      volume: 100,
    }
  })
}

function instrument(): Instrument {
  return {
    symbol: 'AAPL',
    name: 'Apple',
    cls: 'Stocks',
    dp: 2,
    price: 120,
    prevClose: 119,
    history: Array.from({ length: 400 }, () => 120),
    vol: 0.001,
    base: 120,
    historyVerified: false,
  }
}

beforeEach(() => clearVerifiedHistory())

describe('verified history persistence', () => {
  it('saves a validated series and restores it onto the engine', () => {
    const ins = instrument()
    const series = bars()
    expect(
      saveVerifiedHistory(ins, { bars: series, source: 'Yahoo Finance', timeframe: '1D' }),
    ).toBe(true)

    const target = instrument()
    const engine = { instruments: [target] } as MarketEngine
    expect(restoreVerifiedHistory(engine)).toBe(1)
    expect(target.historyVerified).toBe(true)
    expect(target.historySource).toBe('Yahoo Finance')
    expect(target.history).toHaveLength(series.length)
    expect(target.historyBars).toHaveLength(series.length)
    expect(target.price).toBe(series[series.length - 1].close)
  })

  it('does not overwrite a series that is already verified', () => {
    const ins = instrument()
    saveVerifiedHistory(ins, { bars: bars(), source: 'Yahoo Finance', timeframe: '1D' })

    const target = instrument()
    target.historyVerified = true
    target.historySource = 'Newer feed'
    const engine = { instruments: [target] } as MarketEngine
    expect(restoreVerifiedHistory(engine)).toBe(0)
    expect(target.historySource).toBe('Newer feed')
  })

  it('caps stored bars and rejects stale or malformed documents', () => {
    const ins = instrument()
    expect(
      saveVerifiedHistory(ins, {
        bars: bars(MAX_BOT_BARS + 50),
        source: 'Yahoo Finance',
        timeframe: '1D',
      }),
    ).toBe(true)

    const target = instrument()
    const engine = { instruments: [target] } as MarketEngine
    expect(restoreVerifiedHistory(engine, Date.now() + 13 * 60 * 60 * 1000)).toBe(0)

    localStorage.setItem('kestrel.verifiedHistory.v1', '{bad')
    expect(restoreVerifiedHistory(engine)).toBe(0)
  })

  it('restores the wider IndexedDB set after the localStorage mirror is gone', async () => {
    await new Promise<void>((resolve) => {
      const request = indexedDB.deleteDatabase('kestrel.verifiedHistory')
      request.onsuccess = () => resolve()
      request.onerror = () => resolve()
      request.onblocked = () => resolve()
    })
    const ins = instrument()
    const series = bars()
    saveVerifiedHistory(ins, { bars: series, source: 'Yahoo Finance', timeframe: '1D' })
    await new Promise((resolve) => setTimeout(resolve, 30))
    localStorage.removeItem('kestrel.verifiedHistory.v1')

    const target = instrument()
    const engine = {
      instruments: [target],
      get: (symbol: string) => (symbol === target.symbol ? target : undefined),
    } as MarketEngine
    expect(restoreVerifiedHistory(engine)).toBe(0)
    expect(await restoreVerifiedHistoryAsync(engine)).toBe(1)
    expect(target.historyVerified).toBe(true)
    expect(target.history).toHaveLength(series.length)
  })

  it('keeps only the newest bounded number of series', () => {
    for (let index = 0; index < MAX_STORED_SERIES + 10; index++) {
      saveVerifiedHistory(
        { ...instrument(), symbol: `S${index}` },
        { bars: bars(), source: 'Yahoo Finance', timeframe: '1D' },
        1000 + index,
      )
    }
    const target = instrument()
    target.symbol = 'S0'
    const engine = { instruments: [target] } as MarketEngine
    expect(restoreVerifiedHistory(engine, 2000)).toBe(0)
  })

  it('does not save short or invalid bars', () => {
    expect(
      saveVerifiedHistory(instrument(), {
        bars: bars(10),
        source: 'Yahoo Finance',
        timeframe: '1D',
      }),
    ).toBe(false)
  })

  it('does not persist intraday bars as the daily bot series', () => {
    expect(
      saveVerifiedHistory(instrument(), {
        bars: bars(),
        source: 'Yahoo Finance',
        timeframe: '5m',
      }),
    ).toBe(false)
  })
})
