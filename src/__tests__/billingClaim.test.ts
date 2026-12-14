/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { billingClaimUrl, claimBilling } from '../billingClaim'

beforeEach(() => {
  vi.stubEnv('VITE_BILLING_CLAIM_URL', '')
  vi.stubEnv('VITE_SUPABASE_URL', '')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('billing claim client', () => {
  it('stays disabled until a backend URL is configured', async () => {
    expect(billingClaimUrl()).toBe('')
    expect(await claimBilling('paddle', 'txn_123', 'buyer@example.com')).toBeNull()
    expect(await claimBilling('mock', 'txn_123', 'buyer@example.com')).toBeNull()
  })

  it('derives the function URL from the Supabase project URL', () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co/')
    expect(billingClaimUrl()).toBe('https://example.supabase.co/functions/v1/billing-claim')
  })

  it('posts the provider reference and returns a validated entitlement', async () => {
    vi.stubEnv('VITE_BILLING_CLAIM_URL', 'https://example.test/billing-claim')
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        provider: 'paddle',
        plan: 'trader',
        cycle: 'monthly',
        status: 'active',
        currentPeriodEnd: 1_800_000_000_000,
        updatedAt: 1_700_000_000_000,
      }),
    })
    vi.stubGlobal('fetch', fetch)

    const state = await claimBilling('paddle', 'txn_123', 'buyer@example.com')
    expect(fetch).toHaveBeenCalledWith(
      'https://example.test/billing-claim',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          provider: 'paddle',
          reference: 'txn_123',
          email: 'buyer@example.com',
        }),
      }),
    )
    expect(state).toEqual({
      provider: 'paddle',
      plan: 'trader',
      cycle: 'monthly',
      status: 'active',
      currentPeriodEnd: 1_800_000_000_000,
      updatedAt: 1_700_000_000_000,
    })
  })

  it('surfaces a provider or ownership error', async () => {
    vi.stubEnv('VITE_BILLING_CLAIM_URL', 'https://example.test/billing-claim')
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        json: async () => ({ error: 'Payment does not belong to this account' }),
      }),
    )
    await expect(claimBilling('paystack', 'ref_123', 'buyer@example.com')).rejects.toThrow(
      'Payment does not belong to this account',
    )
  })

  it('rejects an invalid entitlement response', async () => {
    vi.stubEnv('VITE_BILLING_CLAIM_URL', 'https://example.test/billing-claim')
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ provider: 'paddle', plan: 'enterprise', cycle: 'weekly' }),
      }),
    )
    await expect(claimBilling('paddle', 'txn_123', 'buyer@example.com')).rejects.toThrow(
      'invalid entitlement',
    )
  })
})
