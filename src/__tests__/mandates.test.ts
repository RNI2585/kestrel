import { describe, expect, it } from 'vitest'
import { clampMandates, DEFAULT_AGENT_MANDATES } from '../mandates'
import { DEFAULT_SETTINGS, parseSettings } from '../settings'

describe('agent mandates', () => {
  it('keeps defaults when nothing is stored', () => {
    expect(clampMandates(null)).toEqual(DEFAULT_AGENT_MANDATES)
    expect(clampMandates({})).toEqual(DEFAULT_AGENT_MANDATES)
  })

  it('clamps each threshold to its supported range', () => {
    const mandates = clampMandates({
      atlasRangePct: -10,
      atlasTrendRangePct: 999,
      voltMinRr: 0,
      deltaMaxRiskPct: 99,
      sentimentThreshold: 4,
    })

    expect(mandates.atlasRangePct).toBe(1)
    expect(mandates.atlasTrendRangePct).toBe(150)
    expect(mandates.voltMinRr).toBe(0.5)
    expect(mandates.deltaMaxRiskPct).toBe(20)
    expect(mandates.sentimentThreshold).toBe(1)
    expect(mandates.voltMinStopPct).toBe(DEFAULT_AGENT_MANDATES.voltMinStopPct)
  })

  it('survives settings parsing and fills missing fields', () => {
    const settings = parseSettings({ mandates: { voltMinRr: 2.5 } })
    expect(settings.mandates.voltMinRr).toBe(2.5)
    expect(settings.mandates.deltaMaxRiskPct).toBe(DEFAULT_AGENT_MANDATES.deltaMaxRiskPct)
    expect(DEFAULT_SETTINGS.mandates).toEqual(DEFAULT_AGENT_MANDATES)
  })

  it('defaults real-data mode on and preserves an explicit opt-out', () => {
    expect(DEFAULT_SETTINGS.requireRealData).toBe(true)
    expect(parseSettings({}).requireRealData).toBe(true)
    expect(parseSettings({ requireRealData: false }).requireRealData).toBe(false)
  })
})
