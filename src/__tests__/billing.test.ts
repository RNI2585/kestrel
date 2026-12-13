/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it } from 'vitest'
import {
  activateMockPlan,
  cancelBilling,
  checkoutReady,
  defaultBilling,
  loadBilling,
  saveBilling,
} from '../billing'

beforeEach(() => localStorage.clear())

describe('billing', () => {
  it('starts on the free plan in local test mode', () => {
    const billing = loadBilling()
    expect(billing.provider).toBe('mock')
    expect(billing.plan).toBe('scout')
    expect(billing.status).toBe('active')
  })

  it('activates a paid plan with a period end', () => {
    const before = Date.now()
    const billing = activateMockPlan('trader', 'monthly', 'mock')
    expect(billing.plan).toBe('trader')
    expect(billing.status).toBe('active')
    expect(billing.currentPeriodEnd).toBeGreaterThan(before)
    expect(billing.currentPeriodEnd).toBeLessThan(before + 32 * 24 * 60 * 60 * 1000)
  })

  it('persists and reloads the selected plan', () => {
    saveBilling(activateMockPlan('desk', 'annual', 'mock'))
    const loaded = loadBilling()
    expect(loaded.plan).toBe('desk')
    expect(loaded.cycle).toBe('annual')
  })

  it('cancels back to the free plan', () => {
    const billing = cancelBilling('mock')
    expect(billing.plan).toBe('scout')
    expect(billing.status).toBe('canceled')
    expect(billing.currentPeriodEnd).toBeNull()
  })

  it('only allows checkout for paid plans', () => {
    expect(checkoutReady('mock', 'scout', 'monthly')).toBe(true)
    expect(checkoutReady('mock', 'trader', 'monthly')).toBe(true)
    expect(checkoutReady('paddle', 'scout', 'monthly')).toBe(false)
  })

  it('ignores malformed stored state', () => {
    localStorage.setItem('kestrel.billing.v1', JSON.stringify({ plan: 'nope', cycle: 'weekly' }))
    const billing = loadBilling()
    expect(billing.plan).toBe('scout')
    expect(billing.cycle).toBe('monthly')
  })

  it('exposes a default shape for tests and callers', () => {
    expect(defaultBilling('paystack')).toMatchObject({
      provider: 'paystack',
      plan: 'scout',
      cycle: 'monthly',
    })
  })
})
