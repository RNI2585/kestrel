/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it } from 'vitest'
import { loadViewport, saveViewport } from '../chartViewportStore'

beforeEach(() => localStorage.clear())

describe('chart viewport persistence', () => {
  it('stores a view per symbol and range', () => {
    expect(saveViewport('AAPL', '1D', { from: 100, to: 200 })).toBe(true)
    expect(loadViewport('AAPL', '1D')).toEqual({ from: 100, to: 200 })
    expect(loadViewport('AAPL', '1W')).toBeNull()
    expect(loadViewport('BTC', '1D')).toBeNull()
  })

  it('rejects malformed views', () => {
    expect(saveViewport('AAPL', '1D', { from: 200, to: 100 })).toBe(false)
    localStorage.setItem('kestrel.chart.viewport.v1', '{bad')
    expect(loadViewport('AAPL', '1D')).toBeNull()
  })
})
