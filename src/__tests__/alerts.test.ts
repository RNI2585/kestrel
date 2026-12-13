/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it } from 'vitest'
import {
  alertDistance,
  alertHit,
  evaluateAlerts,
  loadAlerts,
  newAlert,
  rearmAlert,
  saveAlerts,
  snoozeAlert,
} from '../alerts'

beforeEach(() => localStorage.clear())

describe('price alerts', () => {
  it('fires when the tape crosses the level, once', () => {
    const above = newAlert('XAU', 'above', 2000)
    expect(alertHit(above, 1999)).toBe(false)
    expect(alertHit(above, 2000)).toBe(true)

    const below = newAlert('XAU', 'below', 1900)
    expect(alertHit(below, 1901)).toBe(false)
    expect(alertHit(below, 1900)).toBe(true)

    expect(alertHit({ ...above, triggeredAt: 1 }, 5000)).toBe(false)
  })

  it('marks every crossed alert in one pass', () => {
    const alerts = [
      newAlert('A', 'above', 10),
      newAlert('B', 'below', 10),
      newAlert('C', 'above', 99),
    ]
    const pass = evaluateAlerts(alerts, { A: 10, B: 10, C: 50 }, 1234)
    expect(pass.triggered.map((alert) => alert.symbol)).toEqual(['A', 'B'])
    expect(pass.alerts[0].triggeredAt).toBe(1234)
    expect(pass.alerts[1].triggeredAt).toBe(1234)
    expect(pass.alerts[2].triggeredAt).toBeUndefined()
  })

  it('ignores markets with no price and malformed levels', () => {
    const alerts = [newAlert('A', 'above', 10), newAlert('B', 'below', -5)]
    expect(evaluateAlerts(alerts, {}, 1).triggered).toEqual([])
    expect(alertHit(alerts[1], 0)).toBe(false)
  })

  it('snoozes a level without firing it, then resumes watching', () => {
    const alert = snoozeAlert(newAlert('XAU', 'above', 2000), 5_000)
    const pass = evaluateAlerts([alert], { XAU: 2500 }, 1_000)
    expect(pass.triggered).toEqual([])
    expect(pass.alerts[0].snoozedUntil).toBe(5_000)

    const later = evaluateAlerts(pass.alerts, { XAU: 2500 }, 6_000)
    expect(later.triggered).toHaveLength(1)
    expect(later.alerts[0].snoozedUntil).toBeUndefined()
    expect(later.alerts[0].triggeredAt).toBe(6_000)
  })

  it('re-arms a hit and measures the distance to the level', () => {
    const alert = { ...newAlert('XAU', 'above', 2100), triggeredAt: 1 }
    expect(alertDistance(alert, 2000)).toBeCloseTo(5)
    expect(alertDistance(alert, 2200)).toBeCloseTo(-4.545, 2)
    expect(alertDistance(alert, NaN)).toBeNull()

    const again = rearmAlert(alert)
    expect(again.triggeredAt).toBeUndefined()
    expect(alertHit(again, 2100)).toBe(true)
  })

  it('round-trips through storage and drops malformed entries', () => {
    saveAlerts([
      newAlert('XAU', 'above', 2000, 'Breakout'),
      { ...newAlert('BTC', 'below', 40_000), snoozedUntil: 9_000 },
      newAlert('BAD', 'above', -1),
    ])
    const loaded = loadAlerts()
    expect(loaded).toHaveLength(2)
    expect(loaded[0]).toMatchObject({
      symbol: 'XAU',
      direction: 'above',
      price: 2000,
      note: 'Breakout',
    })
    expect(loaded[1]).toMatchObject({ symbol: 'BTC', snoozedUntil: 9_000 })
  })
})
