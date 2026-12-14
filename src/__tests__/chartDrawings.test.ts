/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it } from 'vitest'
import { clearChartDrawings, loadChartDrawings, saveChartDrawings } from '../chartDrawings'

const doc = { version: 1 as const, drawings: [] }

beforeEach(() => localStorage.clear())

describe('chart drawing persistence', () => {
  it('stores drawings per symbol', () => {
    expect(saveChartDrawings('AAPL', doc)).toBe(true)
    expect(loadChartDrawings('AAPL')).toEqual(doc)
    expect(loadChartDrawings('BTC')).toBeNull()
  })

  it('clears only the requested symbol', () => {
    saveChartDrawings('AAPL', doc)
    saveChartDrawings('BTC', doc)
    clearChartDrawings('AAPL')
    expect(loadChartDrawings('AAPL')).toBeNull()
    expect(loadChartDrawings('BTC')).toEqual(doc)
  })

  it('ignores malformed stored documents', () => {
    localStorage.setItem('kestrel.chart.drawings.v1', '{not json')
    expect(loadChartDrawings('AAPL')).toBeNull()
  })
})
