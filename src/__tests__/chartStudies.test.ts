import { describe, expect, it } from 'vitest'
import { exponentialMovingAverage, simpleMovingAverage, studyPath } from '../chartStudies'

describe('chart studies', () => {
  it('warms up a simple moving average over the requested window', () => {
    expect(simpleMovingAverage([1, 2, 3, 4, 5], 3)).toEqual([null, null, 2, 3, 4])
  })

  it('seeds an exponential average with the first full window', () => {
    expect(exponentialMovingAverage([1, 2, 3, 4, 5], 3)).toEqual([null, null, 2, 3, 4])
  })

  it('returns an empty line when the series is shorter than the window', () => {
    expect(simpleMovingAverage([1, 2], 5)).toEqual([null, null])
    expect(exponentialMovingAverage([1, 2], 5)).toEqual([null, null])
  })

  it('breaks the SVG path across warm-up gaps', () => {
    const path = studyPath(
      [null, 2, 3, null, 5],
      (i) => i * 10,
      (value) => 100 - value,
    )
    expect(path).toBe('M10.00,98.00 L20.00,97.00 M40.00,95.00')
  })
})
