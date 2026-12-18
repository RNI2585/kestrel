import { describe, expect, it } from 'vitest'
import {
  DEFAULT_BOT,
  indicatorReadings,
  marketCondition,
  matchStrategyToMarket,
  patchRisk,
  runBotStep,
  signalFor,
  sizeForStopRisk,
} from '../bot'
import type { Instrument } from '../market'
import { startingPortfolio } from '../trade'

function risingInstrument(): Instrument {
  const history = Array.from({ length: 100 }, (_, i) => 100 * 1.002 ** i)
  const price = history[history.length - 1]
  return {
    symbol: 'TEST',
    name: 'Test instrument',
    cls: 'Stocks',
    dp: 2,
    price,
    prevClose: history[history.length - 2],
    history,
    vol: 0.002,
    base: 100,
    live: false,
    source: 'Test',
    liveAt: 0,
    historyVerified: false,
  }
}

describe('market-aware bot safeguards', () => {
  it('classifies a steady rising history and selects an aligned strategy', () => {
    const instrument = risingInstrument()
    const condition = marketCondition(instrument.history)
    const match = matchStrategyToMarket(instrument, DEFAULT_BOT)

    expect(condition.regime).toBe('Uptrend')
    expect(match.dir).toBe(1)
    expect(match.strategy).toBeTruthy()
  })

  it('flags a volatility spike after a flat baseline', () => {
    const instrument = risingInstrument()
    const history = [
      ...Array(80).fill(100),
      ...Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? 102 : 100)),
    ]

    expect(marketCondition(history).regime).toBe('High volatility')
    expect(matchStrategyToMarket({ ...instrument, history }, DEFAULT_BOT).strategy).toBeNull()

    const result = runBotStep(
      [{ ...instrument, history }],
      startingPortfolio(),
      { ...DEFAULT_BOT, strategyMode: 'market-fit', classes: ['Stocks'] },
      {},
      100,
      true,
    )
    expect(result.intents).toEqual([])
  })

  it('sizes positions to the smaller of stop risk, allocation room and cash', () => {
    expect(sizeForStopRisk(10_000, 1, 2, 10_000, 10_000)).toBe(5_000)
    expect(sizeForStopRisk(10_000, 1, 2, 10_000, 10_000, 1)).toBeCloseTo(100 / 0.03)
    expect(sizeForStopRisk(10_000, 1, 2, 250, 200)).toBe(200)
    expect(sizeForStopRisk(10_000, 1, 2, 250, 200, -1)).toBe(0)
  })

  it('keeps a flat tape neutral instead of calling it overbought', () => {
    const signal = signalFor(
      'rsi',
      Array.from({ length: 30 }, () => 100),
    )
    expect(signal.dir).toBe(0)
    expect(signal.note).toMatch(/inside the bands/)
  })

  it('shows the fitted half-life beside the mean-reversion z-score', () => {
    const history = Array.from({ length: 100 }, (_, i) => 100 + Math.sin(i / 3) * 2)
    const readings = indicatorReadings('meanrev', history)
    expect(readings.find((item) => item.label === 'Z-score')?.value).toMatch(/σ/)
    expect(readings.find((item) => item.label === 'Half-life')?.value).toMatch(/ticks/)
  })

  it('finds a close-pivot support bounce and exposes its levels', () => {
    const history = [10.5, 11, 12, 11, 10, 11, 12, 11, 10.2, 10, 9.9, 9.92, 9.93, 9.94]
    const signal = signalFor('support', history)
    const readings = indicatorReadings('support', history)

    expect(signal.dir).toBe(1)
    expect(signal.note).toMatch(/support/)
    expect(readings.find((item) => item.label === 'Support')?.value).toBe('9.9000')
    expect(readings.find((item) => item.label === 'Resistance')?.value).not.toBe('—')
  })

  it('detects ICT-style close structure breaks and labels sweep logic as a proxy', () => {
    const bullishHistory = [
      100, 102, 105, 103, 101, 99, 101, 104, 102, 100, 98, 100, 103, 101, 99, 101, 104, 102, 100,
      101, 105,
    ]
    const bearishSweepHistory = [
      100, 102, 105, 103, 101, 99, 101, 104, 102, 100, 98, 100, 103, 101, 99, 101, 104, 102, 100,
      101, 105, 104,
    ]

    expect(signalFor('ict', bullishHistory).dir).toBe(1)
    expect(signalFor('ict', bullishHistory).note).toMatch(/structure break/)
    expect(signalFor('ict', bearishSweepHistory).dir).toBe(-1)
    expect(
      indicatorReadings('ict', bearishSweepHistory).find((item) => item.label === 'Sweep method')
        ?.value,
    ).toBe('Close-only proxy')

    const bars = (closes: number[]) =>
      closes.map((close, index) => ({
        time: 1_700_000_000_000 + index * 60_000,
        open: close,
        high: close + 0.5,
        low: close - 0.5,
        close,
        volume: 1,
      }))
    const bullishBars = bars(bullishHistory)
    bullishBars[bullishBars.length - 1].low = 90
    const bearishBars = bars(bearishSweepHistory)
    bearishBars[bearishBars.length - 1].high = 112

    expect(signalFor('ict', bullishHistory, undefined, undefined, bullishBars).dir).toBe(1)
    expect(signalFor('ict', bullishHistory, undefined, undefined, bullishBars).note).toMatch(
      /wick sweep/,
    )
    expect(signalFor('ict', bearishSweepHistory, undefined, undefined, bearishBars).dir).toBe(-1)
    expect(
      indicatorReadings('ict', bearishSweepHistory, undefined, undefined, bearishBars).find(
        (item) => item.label === 'Sweep method',
      )?.value,
    ).toBe('OHLC wicks')
  })

  it('clamps risk settings written by a script or API call', () => {
    const next = patchRisk(DEFAULT_BOT, {
      riskPct: 500,
      stopLossPct: 0,
      takeProfitPct: 1_000,
      trailPct: 100,
    })
    expect(next.riskPrefs[DEFAULT_BOT.strategy]).toEqual({
      riskPct: 3,
      stopLossPct: 1,
      takeProfitPct: 25,
      trailPct: 50,
    })
  })

  it('records the per-market strategy on a bot intent', () => {
    const instrument = risingInstrument()
    const result = runBotStep(
      [instrument],
      startingPortfolio(),
      { ...DEFAULT_BOT, strategyMode: 'market-fit', classes: ['Stocks'] },
      {},
      100,
      true,
    )

    expect(result.intents).toHaveLength(1)
    expect(result.intents[0].side).toBe('buy')
    expect(result.intents[0].strategy).toBeTruthy()
    expect(result.intents[0].indicators?.some((item) => item.label === 'History source')).toBe(true)
  })

  it('spreads an auto desk across its position slots', () => {
    const instrument = risingInstrument()
    const result = runBotStep(
      [instrument],
      startingPortfolio(),
      { ...DEFAULT_BOT, classes: ['Stocks'] },
      {},
      100,
      true,
      undefined,
      undefined,
      2,
    )

    expect(result.intents).toHaveLength(1)
    expect(result.intents[0].qty * result.intents[0].price).toBeLessThanOrEqual(2_000 + 1e-6)
  })
})
