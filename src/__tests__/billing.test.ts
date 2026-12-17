/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it } from 'vitest'
import {
  activateMockPlan,
  cancelSubscription,
  checkoutReady,
  clearBillingReturn,
  readBillingReturn,
  defaultSubscription,
  loadSubscription,
  saveSubscription,
} from '../billing'

beforeEach(() => localStorage.clear())

describe('billing', () => {
  it('starts on the free plan in local test mode', () => {
    const billing = loadSubscription()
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

  it('persists and reloads the selected plan and its renewal date', () => {
    const activated = activateMockPlan('desk', 'annual', 'mock')
    saveSubscription(activated)
    const loaded = loadSubscription()
    expect(loaded.plan).toBe('desk')
    expect(loaded.cycle).toBe('annual')
    expect(loaded.currentPeriodEnd).toBe(activated.currentPeriodEnd)
  })

  it('reads and clears a provider return without treating it as an entitlement', () => {
    window.history.replaceState({}, '', '/?billing=success&reference=txn_123&keep=1')
    expect(readBillingReturn()).toEqual({ reference: 'txn_123' })
    clearBillingReturn()
    expect(window.location.search).toBe('?keep=1')
  })

  it('drops a paid plan once its stored renewal date has passed', () => {
    localStorage.setItem('kestrel.billing.v1', `trader|monthly|active|${Date.now() - 1000}`)
    const billing = loadSubscription()
    expect(billing.plan).toBe('scout')
    expect(billing.status).toBe('canceled')
    expect(billing.currentPeriodEnd).toBeNull()
  })

  it('does not invent a renewal period for a canceled plan without an end date', () => {
    localStorage.setItem('kestrel.billing.v1', 'desk|annual|canceled|')
    const billing = loadSubscription()
    expect(billing.plan).toBe('scout')
    expect(billing.status).toBe('canceled')
    expect(billing.currentPeriodEnd).toBeNull()
  })

  it('cancels back to the free plan', () => {
    const billing = cancelSubscription('mock')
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
    const billing = loadSubscription()
    expect(billing.plan).toBe('scout')
    expect(billing.cycle).toBe('monthly')
  })

  it('exposes a default shape for tests and callers', () => {
    expect(defaultSubscription('paystack')).toMatchObject({
      provider: 'paystack',
      plan: 'scout',
      cycle: 'monthly',
    })
  })
})
