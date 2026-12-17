import { describe, expect, it } from 'vitest'
import { applyPlanExits, planFromChart } from '../chartPlan'
import type { Instrument } from '../market'

function instrument(history: number[]): Instrument {
  const price = history[history.length - 1]
  return {
    symbol: 'XAU',
    name: 'Gold spot',
    cls: 'Metals',
    dp: 2,
    price,
    prevClose: history[0],
    history,
    vol: 0.001,
    base: history[0],
  }
}

const rising = Array.from({ length: 120 }, (_, i) => 100 + i)
const falling = Array.from({ length: 120 }, (_, i) => 220 - i)

describe('chart plans', () => {
  it('sizes a long plan with an entry, stop and target below/above it', () => {
    const plan = planFromChart(instrument(rising), { equity: 100_000, cash: 100_000 })

    expect(plan.read.bias).toBe('bullish')
    expect(plan.entry).not.toBeNull()
    expect(plan.stop).not.toBeNull()
    expect(plan.target).not.toBeNull()
    expect(plan.stop!).toBeLessThan(plan.entry!)
    expect(plan.target!).toBeGreaterThan(plan.entry!)
    expect(plan.qty).toBeGreaterThan(0)
    expect(plan.levels.map((level) => level.tone)).toEqual(['entry', 'stop', 'target'])
    expect(plan.steps.map((step) => step.kind)).toContain('order')
    expect(plan.exitsFrom).toBe('chart')
  })

  it('does not short a falling chart: it plans an exit and arms the model', () => {
    const plan = planFromChart(instrument(falling), {
      equity: 100_000,
      cash: 100_000,
      holdingQty: 3,
    })

    expect(plan.read.bias).toBe('bearish')
    expect(plan.entry).toBeNull()
    expect(plan.qty).toBe(0)
    expect(plan.levels).toEqual([])
    expect(plan.steps[0]).toEqual({ kind: 'close', symbol: 'XAU' })
    expect(plan.steps.map((step) => step.kind)).not.toContain('order')
  })

  it('flags a live price that is far from the last chart close', () => {
    const ins = instrument(rising)
    ins.price = ins.history[ins.history.length - 1] * 1.2
    const plan = planFromChart(ins, { equity: 100_000, cash: 100_000 })
    expect(plan.read.historyGapPct).toBeGreaterThan(19)
    expect(plan.read.notes.some((note) => /stale|away from the last chart close/i.test(note))).toBe(
      true,
    )
  })

  it('rebuilds exits and sizing from a sweep result without moving the entry', () => {
    const plan = planFromChart(instrument(rising), { equity: 100_000, cash: 100_000 })
    const next = applyPlanExits(
      plan,
      { stopLossPct: 1, takeProfitPct: 2, riskPct: 1 },
      { equity: 100_000, cash: 100_000 },
    )

    expect(next.entry).toBe(plan.entry)
    expect(next.exitsFrom).toBe('sweep')
    expect(next.stop).toBeCloseTo(Number((plan.entry! * 0.99).toFixed(plan.read.dp)), 2)
    expect(next.target).toBeCloseTo(Number((plan.entry! * 1.02).toFixed(plan.read.dp)), 2)
    expect(next.summary).toMatch(/selected sweep combo/i)
  })
})
