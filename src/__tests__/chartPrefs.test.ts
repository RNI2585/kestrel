/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it } from 'vitest'
import {
  CHART_RANGES,
  DEFAULT_CHART_PREFS,
  STUDY_DEFS,
  loadChartPrefs,
  saveChartPrefs,
} from '../chartPrefs'

const KEY = 'kestrel.chart.v1'

describe('chart preferences', () => {
  beforeEach(() => localStorage.clear())

  it('returns defaults without a saved document', () => {
    expect(loadChartPrefs()).toEqual(DEFAULT_CHART_PREFS)
  })

  it('round-trips a saved setup', () => {
    const prefs = {
      symbol: 'AAPL',
      range: '4H' as const,
      mode: 'candles' as const,
      studies: { sma: true, rsi: true, macd: false },
    }
    expect(saveChartPrefs(prefs)).toBe(true)
    expect(loadChartPrefs()).toEqual(prefs)
  })

  it('normalizes saved symbols to upper case', () => {
    saveChartPrefs({ ...DEFAULT_CHART_PREFS, symbol: ' aapl ' })
    expect(loadChartPrefs().symbol).toBe('AAPL')
    expect(localStorage.getItem(KEY)).toContain('"symbol":"AAPL"')
  })
  it('drops unknown ranges, modes and studies', () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        symbol: 'NVDA',
        range: '2D',
        mode: 'heikin',
        studies: { sma: false, ema: 'yes', nope: true },
      }),
    )
    const loaded = loadChartPrefs()
    expect(loaded.symbol).toBe('NVDA')
    expect(loaded.range).toBe(DEFAULT_CHART_PREFS.range)
    expect(loaded.mode).toBe('line')
    expect(loaded.studies).toEqual({ sma: false })
  })

  it('falls back safely when storage holds malformed JSON', () => {
    localStorage.setItem(KEY, '{not json')
    expect(loadChartPrefs()).toEqual(DEFAULT_CHART_PREFS)
  })

  it('publishes a non-overlapping range and study catalog', () => {
    expect(new Set(CHART_RANGES.map((range) => range.id)).size).toBe(CHART_RANGES.length)
    expect(new Set(STUDY_DEFS.map((study) => study.id)).size).toBe(STUDY_DEFS.length)
    expect(CHART_RANGES.every((range) => range.points > 0 && range.ms > 0)).toBe(true)
  })
})
