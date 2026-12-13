import { describe, expect, it } from 'vitest'
import { BETA_ACCESS, PLANS, priceFor } from '../plans'

describe('plans', () => {
  it('keeps every plan free while beta access is active', () => {
    expect(BETA_ACCESS.active).toBe(true)
    expect(PLANS.every((plan) => priceFor(plan) === 0)).toBe(true)
  })

  it('publishes a zero-price entry plan and two paid tiers', () => {
    expect(PLANS.map((plan) => plan.id)).toEqual(['scout', 'trader', 'desk'])
    expect(PLANS[0].monthly).toBe(0)
    expect(PLANS[1].monthly).toBeGreaterThan(0)
    expect(PLANS[2].monthly).toBeGreaterThan(PLANS[1].monthly)
  })
})
