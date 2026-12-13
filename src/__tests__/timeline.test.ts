import { describe, expect, it } from 'vitest'
import { positionOf, timeAtPosition, timeTicks } from '../timeline'

describe('the stepped session clock', () => {
  it('round-trips a moment through position and back', () => {
    const ticks = timeTicks(2 * 60 * 60_000)
    const start = 1_700_000_000_000
    for (const offset of [0, 15_000, 60_000, 90 * 60_000, 2 * 60 * 60_000]) {
      const position = positionOf(start + offset, start, ticks)
      expect(timeAtPosition(position, start, ticks)).toBeCloseTo(start + offset, -1)
    }
  })

  it('clamps positions outside the axis', () => {
    const ticks = timeTicks(60 * 60_000)
    expect(timeAtPosition(-1, 0, ticks)).toBe(0)
    expect(timeAtPosition(2, 0, ticks)).toBe(ticks[ticks.length - 1].ms)
  })
})
