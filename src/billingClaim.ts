import type { BillingCycle, BillingProviderId, BillingState, BillingStatus } from './billing'
import type { PlanId } from './plans'

function envValue(key: string): string {
  return (import.meta.env[key] as string | undefined)?.trim() ?? ''
}

/**
 * The optional claim endpoint turns a completed checkout into an entitlement
 * immediately. The signed webhook remains the durable source of truth; this
 * path only avoids making a paying customer wait for webhook delivery.
 */
export function billingClaimUrl(): string {
  const explicit = envValue('VITE_BILLING_CLAIM_URL')
  if (explicit) return explicit
  const supabase = envValue('VITE_SUPABASE_URL')
  return supabase ? `${supabase.replace(/\/+$/, '')}/functions/v1/billing-claim` : ''
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isPlan(value: unknown): value is PlanId {
  return value === 'scout' || value === 'trader' || value === 'desk'
}

function isCycle(value: unknown): value is BillingCycle {
  return value === 'monthly' || value === 'annual'
}

function isStatus(value: unknown): value is BillingStatus {
  return value === 'active' || value === 'trialing' || value === 'past_due' || value === 'canceled'
}

function messageFrom(body: unknown): string {
  return isRecord(body) && typeof body.error === 'string' ? body.error : ''
}

export async function claimBilling(
  provider: BillingProviderId,
  reference: string,
  email: string,
): Promise<BillingState | null> {
  if (provider === 'mock' || !reference.trim()) return null
  const url = billingClaimUrl()
  if (!url) return null

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ provider, reference: reference.trim(), email: email.trim() }),
  })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(messageFrom(body) || `Payment verification failed (${response.status})`)
  }
  if (
    !isRecord(body) ||
    body.provider !== provider ||
    !isPlan(body.plan) ||
    !isCycle(body.cycle) ||
    !isStatus(body.status) ||
    !(
      body.currentPeriodEnd === null ||
      (typeof body.currentPeriodEnd === 'number' && Number.isFinite(body.currentPeriodEnd))
    ) ||
    typeof body.updatedAt !== 'number' ||
    !Number.isFinite(body.updatedAt)
  ) {
    throw new Error('Payment verification returned an invalid entitlement')
  }

  return {
    provider,
    plan: body.plan,
    cycle: body.cycle,
    status: body.status,
    currentPeriodEnd: body.currentPeriodEnd,
    updatedAt: body.updatedAt,
  }
}
