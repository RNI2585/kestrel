import { describe, expect, it } from 'vitest'
import {
  DEFAULT_BOT,
  STRATEGIES,
  indicatorReadings,
  runBotStep,
  signalFor,
  type StrategyId,
} from '../bot'
import type { Instrument } from '../market'
import { startingPortfolio } from '../trade'
import { PAPER_STRATEGIES } from '../paperStrategies'
import type { OHLCV } from '@luxalgo/vela'

const rising = Array.from({ length: 160 }, (_, index) => 100 * 1.003 ** index)
const falling = Array.from({ length: 160 }, (_, index) => 100 * 0.997 ** index)

function bars(closes: number[], volumes: number[]): OHLCV[] {
  return closes.map((close, index) => ({
    time: index as OHLCV['time'],
    open: close,
    high: close * 1.002,
    low: close * 0.998,
    close,
    volume: volumes[index],
  }))
}

function instrument(): Instrument {
  return {
    symbol: 'PAPER',
    name: 'Paper model test',
    cls: 'Stocks',
    dp: 2,
    price: rising[rising.length - 1],
    prevClose: rising[rising.length - 2],
    history: rising,
    vol: 0.002,
    base: 100,
    live: false,
    source: 'Test',
    liveAt: 0,
    historyVerified: true,
  }
}

const newModels: StrategyId[] = [
  'sma',
  'tma',
  'channel',
  'pricemom',
  'multimean',
  'knn',
  'alphacombo',
  'rsq',
  'hp',
  'volrev',
]

describe('paper strategy catalog', () => {
  it('lists every strategy heading once', () => {
    const sections = PAPER_STRATEGIES.map((item) => item.section)
    expect(new Set(sections).size).toBe(sections.length)
    expect(PAPER_STRATEGIES.length).toBeGreaterThanOrEqual(150)
  })

  it('maps every executable entry to a model in the book', () => {
    const ids = new Set(STRATEGIES.map((item) => item.id))
    for (const item of PAPER_STRATEGIES) {
      if (item.status === 'existing' || item.status === 'implemented') {
        expect(item.strategyId).toBeTruthy()
        expect(ids.has(item.strategyId!)).toBe(true)
      } else {
        expect(item.strategyId).toBeUndefined()
        expect(item.note.length).toBeGreaterThan(0)
      }
    }
  })

  it('marks the three illegal or non-market cash strategies as out of scope', () => {
    const excluded = PAPER_STRATEGIES.filter((item) => item.status === 'excluded')
    expect(excluded.map((item) => item.title)).toEqual(
      expect.arrayContaining([
        'Money laundering - the dark side of cash',
        'Pawnbroking',
        'Loan sharking',
      ]),
    )
  })
})

describe('paper models', () => {
  it('registers every new model with a card and defaults', () => {
    for (const id of newModels) {
      expect(STRATEGIES.some((item) => item.id === id)).toBe(true)
      expect(indicatorReadings(id, rising).length).toBeGreaterThan(0)
    }
  })

  it('reads a three-average stack in both directions', () => {
    expect(signalFor('tma', rising).dir).toBe(1)
    expect(signalFor('tma', falling).dir).toBe(-1)
  })

  it('trades a channel break', () => {
    const base = Array.from({ length: 50 }, (_, index) => 100 + (index % 3) * 0.1)
    expect(signalFor('channel', [...base, 105]).dir).toBe(1)
    expect(signalFor('channel', [...base, 95]).dir).toBe(-1)
  })

  it('reads price momentum in both directions', () => {
    expect(signalFor('pricemom', rising).dir).toBe(1)
    expect(signalFor('pricemom', falling).dir).toBe(-1)
  })

  it('requires both mean clusters to agree', () => {
    const stretched = [...Array(80).fill(100), 92]
    expect(signalFor('multimean', stretched).dir).toBe(1)
    const elevated = [...Array(80).fill(100), 108]
    expect(signalFor('multimean', elevated).dir).toBe(-1)
  })

  it('uses a finite KNN forecast', () => {
    const signal = signalFor('knn', rising)
    expect(signal.note).toMatch(/KNN forecast/)
    expect(Number.isFinite(Number(signal.note.match(/-?\d+(?:\.\d+)?/)?.[0]))).toBe(true)
  })

  it('combines aligned price models', () => {
    expect(signalFor('alphacombo', rising).dir).toBe(1)
    expect(signalFor('alphacombo', falling).dir).toBe(-1)
  })

  it('filters a trend by R-squared', () => {
    expect(signalFor('rsq', rising).dir).toBe(1)
    expect(signalFor('rsq', falling).dir).toBe(-1)
  })

  it('reads an HP-filter trend', () => {
    const stepUp = [...Array(80).fill(100), ...Array(20).fill(104)]
    const stepDown = [...Array(80).fill(100), ...Array(20).fill(96)]
    expect(signalFor('hp', stepUp).dir).toBe(1)
    expect(signalFor('hp', stepDown).dir).toBe(-1)
  })

  it('fades a volume spike when bars carry volume', () => {
    const closes = [...Array(60).fill(100), 96]
    const volumes = [...Array(60).fill(100), 400]
    expect(signalFor('volrev', closes, undefined, undefined, bars(closes, volumes)).dir).toBe(1)
    expect(signalFor('volrev', closes, undefined, undefined, bars(closes, volumes)).note).toMatch(
      /Volume 4.0× average/,
    )
  })

  it('falls back to a close-only proxy without bars', () => {
    const closes = [...Array(80).fill(100), 98, 99]
    expect(signalFor('volrev', closes).note).toMatch(/Close-only proxy/)
  })

  it('runs each new model through the bot entry path', () => {
    for (const id of newModels) {
      const result = runBotStep(
        [instrument()],
        startingPortfolio(),
        { ...DEFAULT_BOT, strategy: id, classes: ['Stocks'] },
        {},
        100,
      )
      expect(Array.isArray(result.intents)).toBe(true)
    }
  })
})
