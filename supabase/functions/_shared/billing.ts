/**
 * Pure billing parsing shared by the Supabase webhook and claim functions.
 *
 * Provider payloads are deliberately treated as `unknown`: a webhook is an
 * untrusted boundary, and an older/newer provider event must not be able to
 * crash the function or write an unvalidated plan.
 */

export type BillingProvider = 'paddle' | 'paystack'
export type PlanId = 'scout' | 'trader' | 'desk'
export type PaidPlanId = Exclude<PlanId, 'scout'>
export type BillingCycle = 'monthly' | 'annual'
export type BillingStatus = 'active' | 'trialing' | 'past_due' | 'canceled'

export interface PriceMapping {
  plan: PaidPlanId
  cycle: BillingCycle
}

export interface EntitlementRecord {
  provider: BillingProvider
  email: string
  providerCustomerId: string | null
  providerSubscriptionId: string
  plan: PlanId
  cycle: BillingCycle
  status: BillingStatus
  currentPeriodEnd: number | null
  updatedAt: number
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function dateMs(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value !== 'string' || !value.trim()) return null
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : null
}

export function normalizeEmail(value: unknown): string {
  return text(value).toLowerCase().slice(0, 320)
}

export function asPlan(value: unknown): PlanId {
  return value === 'trader' || value === 'desk' ? value : 'scout'
}

export function asCycle(value: unknown): BillingCycle {
  return value === 'annual' ? 'annual' : 'monthly'
}

export function paddleStatus(value: unknown): BillingStatus {
  if (value === 'active' || value === 'trialing' || value === 'past_due') return value
  return 'canceled'
}

export function paystackStatus(value: unknown): BillingStatus {
  if (value === 'active' || value === 'non-renewing') return 'active'
  if (value === 'attention' || value === 'past_due') return 'past_due'
  if (value === 'completed' || value === 'cancelled' || value === 'canceled') return 'canceled'
  return 'past_due'
}

function envValue(env: Record<string, string | undefined>, key: string): string {
  return text(env[key])
}

export function paddlePriceMap(
  env: Record<string, string | undefined>,
): Record<string, PriceMapping> {
  const map: Record<string, PriceMapping> = {}
  const plans: PaidPlanId[] = ['trader', 'desk']
  const cycles: BillingCycle[] = ['monthly', 'annual']
  for (const plan of plans) {
    for (const cycle of cycles) {
      const priceId = envValue(env, `PADDLE_PRICE_${plan.toUpperCase()}_${cycle.toUpperCase()}`)
      if (priceId) map[priceId] = { plan, cycle }
    }
  }
  return map
}

export function paystackPlanMap(
  env: Record<string, string | undefined>,
): Record<string, PriceMapping> {
  const map: Record<string, PriceMapping> = {}
  const plans: PaidPlanId[] = ['trader', 'desk']
  const cycles: BillingCycle[] = ['monthly', 'annual']
  for (const plan of plans) {
    for (const cycle of cycles) {
      const planCode = envValue(env, `PAYSTACK_PLAN_${plan.toUpperCase()}_${cycle.toUpperCase()}`)
      if (planCode) map[planCode] = { plan, cycle }
    }
  }
  return map
}

function planFromItems(items: unknown, prices: Record<string, PriceMapping>): PriceMapping | null {
  if (!Array.isArray(items)) return null
  for (const item of items) {
    const row = record(item)
    const price = record(row?.price)
    const priceId = text(price?.id)
    if (priceId && prices[priceId]) return prices[priceId]
  }
  return null
}

function planFromMetadata(
  metadata: Record<string, unknown> | null,
  fallback: PriceMapping | null,
): { plan: PlanId; cycle: BillingCycle } {
  return {
    plan: asPlan(metadata?.plan ?? fallback?.plan),
    cycle: asCycle(metadata?.cycle ?? fallback?.cycle),
  }
}

/** Parses the `data` object from a Paddle subscription webhook. */
export function parsePaddleSubscription(
  data: unknown,
  prices: Record<string, PriceMapping>,
  now = Date.now(),
): EntitlementRecord | null {
  const source = record(data)
  if (!source) return null
  const subscriptionId = text(source.id)
  const metadata = record(source.custom_data)
  const fallback = planFromItems(source.items, prices)
  const email = normalizeEmail(metadata?.email)
  if (!subscriptionId || !email) return null
  const { plan, cycle } = planFromMetadata(metadata, fallback)
  return {
    provider: 'paddle',
    email,
    providerCustomerId: text(source.customer_id) || null,
    providerSubscriptionId: subscriptionId,
    plan,
    cycle,
    status: paddleStatus(source.status),
    currentPeriodEnd: dateMs(record(source.current_billing_period)?.ends_at),
    updatedAt: now,
  }
}

/** Parses the `data` object from a Paddle transaction webhook or API response. */
export function parsePaddleTransaction(
  data: unknown,
  prices: Record<string, PriceMapping>,
  now = Date.now(),
): EntitlementRecord | null {
  const source = record(data)
  if (!source) return null
  const status = text(source.status)
  if (status !== 'completed' && status !== 'paid') return null
  const metadata = record(source.custom_data)
  const fallback = planFromItems(source.items, prices)
  const email = normalizeEmail(metadata?.email)
  const subscriptionId = text(source.subscription_id) || text(source.id)
  if (!email || !subscriptionId) return null
  const { plan, cycle } = planFromMetadata(metadata, fallback)
  return {
    provider: 'paddle',
    email,
    providerCustomerId: text(source.customer_id) || null,
    providerSubscriptionId: subscriptionId,
    plan,
    cycle,
    status: 'active',
    currentPeriodEnd: dateMs(record(source.billing_period)?.ends_at),
    updatedAt: now,
  }
}

/** Parses the `data` object from a Paystack subscription webhook. */
export function parsePaystackSubscription(
  data: unknown,
  plans: Record<string, PriceMapping>,
  now = Date.now(),
): EntitlementRecord | null {
  const source = record(data)
  if (!source) return null
  const customer = record(source.customer)
  const metadata = record(source.metadata)
  const planCode = text(record(source.plan)?.plan_code)
  const fallback = plans[planCode] ?? null
  const subscriptionId = text(source.subscription_code) || text(source.id)
  const email = normalizeEmail(customer?.email ?? metadata?.email)
  if (!subscriptionId || !email) return null
  const { plan, cycle } = planFromMetadata(metadata, fallback)
  return {
    provider: 'paystack',
    email,
    providerCustomerId: text(customer?.customer_code) || null,
    providerSubscriptionId: subscriptionId,
    plan,
    cycle,
    status: paystackStatus(source.status),
    currentPeriodEnd: dateMs(source.next_payment_date),
    updatedAt: now,
  }
}

/** Parses a Paystack transaction-verify response, used by the claim endpoint. */
export function parsePaystackTransaction(
  data: unknown,
  plans: Record<string, PriceMapping>,
  now = Date.now(),
): EntitlementRecord | null {
  const source = record(data)
  if (!source || text(source.status) !== 'success') return null
  const customer = record(source.customer)
  const metadata = record(source.metadata)
  const subscription = record(source.subscription)
  const planCode = text(record(source.plan)?.plan_code)
  const fallback = plans[planCode] ?? null
  const subscriptionId =
    text(subscription?.subscription_code) || text(source.reference) || text(source.id)
  const email = normalizeEmail(customer?.email ?? metadata?.email)
  if (!subscriptionId || !email) return null
  const { plan, cycle } = planFromMetadata(metadata, fallback)
  return {
    provider: 'paystack',
    email,
    providerCustomerId: text(customer?.customer_code) || null,
    providerSubscriptionId: subscriptionId,
    plan,
    cycle,
    status: 'active',
    currentPeriodEnd: dateMs(subscription?.next_payment_date ?? source.next_payment_date),
    updatedAt: now,
  }
}
