import type { BillingCycle, BillingProviderId, BillingState, BillingStatus } from './billing'
import type { PlanId } from './plans'
import { readScopedItem, removeScopedItem, writeScopedItem } from './localScope'

function envValue(key: string): string {
  return (import.meta.env[key] as string | undefined)?.trim() ?? ''
}

/**
 * The optional claim endpoint turns a completed checkout into an entitlement
 * immediately. The signed webhook remains the durable source of truth; this
 * path only avoids making a paying customer wait for webhook delivery.
 */
function secureClaimEndpoint(value: string): boolean {
  if (!value) return true
  try {
    const url = new URL(
      value,
      typeof window === 'undefined' ? 'https://localhost' : window.location.origin,
    )
    if (url.protocol === 'https:') return true
    return (
      url.protocol === 'http:' &&
      (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]')
    )
  } catch {
    return false
  }
}

export function billingClaimUrl(): string {
  const explicit = envValue('VITE_BILLING_CLAIM_URL')
  if (explicit) return secureClaimEndpoint(explicit) ? explicit : ''
  const provider = envValue('VITE_BILLING_PROVIDER').toLowerCase()
  if (provider !== 'paddle' && provider !== 'paystack') return ''
  const fallback = '/api/billing/claim'
  return secureClaimEndpoint(fallback) ? fallback : ''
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
  if (provider === 'mock' || !reference.trim() || !email.trim()) return null
  const url = billingClaimUrl()
  if (!url) return null

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ provider, reference: reference.trim(), email: email.trim() }),
    signal: AbortSignal.timeout(15_000),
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

const PENDING_CLAIM_KEY = 'kestrel.billing.claim.v1'

export interface PendingBillingClaim {
  provider: BillingProviderId
  reference: string
  email: string
}

export function savePendingBillingClaim(claim: PendingBillingClaim): void {
  writeScopedItem(
    PENDING_CLAIM_KEY,
    JSON.stringify({
      provider: claim.provider,
      reference: claim.reference.trim().slice(0, 300),
      email: claim.email.trim().toLowerCase().slice(0, 120),
    }),
  )
}

export function loadPendingBillingClaim(): PendingBillingClaim | null {
  const raw = readScopedItem(PENDING_CLAIM_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<PendingBillingClaim>
    if (
      (parsed.provider !== 'paddle' && parsed.provider !== 'paystack') ||
      typeof parsed.reference !== 'string' ||
      !parsed.reference.trim() ||
      typeof parsed.email !== 'string' ||
      !parsed.email.trim()
    ) {
      return null
    }
    return {
      provider: parsed.provider,
      reference: parsed.reference.trim(),
      email: parsed.email.trim().toLowerCase(),
    }
  } catch {
    return null
  }
}

export function clearPendingBillingClaim(): void {
  removeScopedItem(PENDING_CLAIM_KEY)
}
