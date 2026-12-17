import type { PlanId } from './plans'
import { readScopedItem, writeScopedItem } from './localScope'

export type BillingProviderId = 'mock' | 'paddle' | 'paystack'
export type BillingCycle = 'monthly' | 'annual'
export type BillingStatus = 'active' | 'trialing' | 'past_due' | 'canceled'
export type PaidPlanId = Exclude<PlanId, 'scout'>

export interface BillingState {
  provider: BillingProviderId
  plan: PlanId
  cycle: BillingCycle
  status: BillingStatus
  currentPeriodEnd: number | null
  updatedAt: number
}

const SUBSCRIPTION_KEY = 'kestrel.billing.v1'
const DAY = 24 * 60 * 60 * 1000

function envValue(key: string): string {
  return (import.meta.env[key] as string | undefined)?.trim() ?? ''
}

export function providerFromEnv(): BillingProviderId {
  const provider = envValue('VITE_BILLING_PROVIDER').toLowerCase()
  return provider === 'paddle' || provider === 'paystack' ? provider : 'mock'
}

function isPlanId(value: unknown): value is PlanId {
  return value === 'scout' || value === 'trader' || value === 'desk'
}

function isCycle(value: unknown): value is BillingCycle {
  return value === 'monthly' || value === 'annual'
}

function isStatus(value: unknown): value is BillingStatus {
  return value === 'active' || value === 'trialing' || value === 'past_due' || value === 'canceled'
}

function read(): Partial<BillingState> | null {
  try {
    const raw = readScopedItem(SUBSCRIPTION_KEY)
    if (!raw) return null
    if (raw.startsWith('{')) return JSON.parse(raw) as Partial<BillingState>
    const [plan, cycle, status, periodEnd] = raw.split('|')
    const parsedPeriodEnd = Number(periodEnd)
    return {
      plan: plan as PlanId,
      cycle: cycle as BillingCycle,
      status: status as BillingStatus,
      ...(Number.isFinite(parsedPeriodEnd) && parsedPeriodEnd > 0
        ? { currentPeriodEnd: parsedPeriodEnd }
        : {}),
    }
  } catch {
    return null
  }
}

export function defaultSubscription(provider = providerFromEnv()): BillingState {
  return {
    provider,
    plan: 'scout',
    cycle: 'monthly',
    status: 'active',
    currentPeriodEnd: null,
    updatedAt: Date.now(),
  }
}

export function loadSubscription(): BillingState {
  const source = read() ?? {}
  const storedPlan = isPlanId(source.plan) ? source.plan : 'scout'
  const cycle = isCycle(source.cycle) ? source.cycle : 'monthly'
  const canceledWithoutEnd =
    storedPlan !== 'scout' &&
    source.status === 'canceled' &&
    typeof source.currentPeriodEnd !== 'number'
  const expired =
    storedPlan !== 'scout' &&
    (canceledWithoutEnd ||
      (typeof source.currentPeriodEnd === 'number' && source.currentPeriodEnd <= Date.now()))
  const plan = expired ? 'scout' : storedPlan
  return {
    provider: providerFromEnv(),
    plan,
    cycle,
    status: expired ? 'canceled' : isStatus(source.status) ? source.status : 'active',
    currentPeriodEnd:
      !expired &&
      typeof source.currentPeriodEnd === 'number' &&
      Number.isFinite(source.currentPeriodEnd)
        ? source.currentPeriodEnd
        : plan === 'scout'
          ? null
          : Date.now() + (cycle === 'annual' ? 365 : 30) * DAY,
    updatedAt:
      typeof source.updatedAt === 'number' && Number.isFinite(source.updatedAt)
        ? source.updatedAt
        : Date.now(),
  }
}

function encodePlan(value: PlanId): PlanId {
  if (value === 'desk') return 'desk'
  if (value === 'trader') return 'trader'
  return 'scout'
}

function encodeCycle(value: BillingCycle): BillingCycle {
  return value === 'annual' ? 'annual' : 'monthly'
}

function encodeStatus(value: BillingStatus): BillingStatus {
  if (value === 'trialing') return 'trialing'
  if (value === 'past_due') return 'past_due'
  if (value === 'canceled') return 'canceled'
  return 'active'
}

export function saveSubscription(state: BillingState): void {
  // Persist only public plan labels and the renewal date. Card data, email and
  // provider identifiers stay out of storage.
  const periodEnd =
    state.currentPeriodEnd !== null && Number.isFinite(state.currentPeriodEnd)
      ? Math.round(state.currentPeriodEnd)
      : ''
  const snapshot = `${encodePlan(state.plan)}|${encodeCycle(state.cycle)}|${encodeStatus(state.status)}|${periodEnd}`
  writeScopedItem(SUBSCRIPTION_KEY, snapshot)
}

export function activateMockPlan(
  plan: PaidPlanId,
  cycle: BillingCycle,
  provider = providerFromEnv(),
): BillingState {
  const days = cycle === 'annual' ? 365 : 30
  return {
    provider,
    plan,
    cycle,
    status: 'active',
    currentPeriodEnd: Date.now() + days * DAY,
    updatedAt: Date.now(),
  }
}

export function cancelSubscription(provider = providerFromEnv()): BillingState {
  return {
    ...defaultSubscription(provider),
    status: 'canceled',
    updatedAt: Date.now(),
  }
}

export function isPaidPlan(plan: PlanId): plan is PaidPlanId {
  return plan !== 'scout'
}

export function billingProviderLabel(provider: BillingProviderId): string {
  if (provider === 'paddle') return 'Paddle'
  if (provider === 'paystack') return 'Paystack'
  return 'Test mode'
}

export function billingStatusLabel(status: BillingStatus): string {
  if (status === 'trialing') return 'Trialing'
  if (status === 'past_due') return 'Past due'
  if (status === 'canceled') return 'Canceled'
  return 'Active'
}

interface PaddleConfig {
  clientToken: string
  environment: 'sandbox' | 'production'
  prices: Record<PaidPlanId, Record<BillingCycle, string>>
}

interface PaystackConfig {
  publicKey: string
  plans: Record<PaidPlanId, Record<BillingCycle, string>>
}

function paddleConfig(): PaddleConfig | null {
  const clientToken = envValue('VITE_PADDLE_CLIENT_TOKEN')
  if (!clientToken) return null
  return {
    clientToken,
    environment: envValue('VITE_PADDLE_ENV') === 'production' ? 'production' : 'sandbox',
    prices: {
      trader: {
        monthly: envValue('VITE_PADDLE_PRICE_TRADER_MONTHLY'),
        annual: envValue('VITE_PADDLE_PRICE_TRADER_ANNUAL'),
      },
      desk: {
        monthly: envValue('VITE_PADDLE_PRICE_DESK_MONTHLY'),
        annual: envValue('VITE_PADDLE_PRICE_DESK_ANNUAL'),
      },
    },
  }
}

function paystackConfig(): PaystackConfig | null {
  const publicKey = envValue('VITE_PAYSTACK_PUBLIC_KEY')
  if (!publicKey) return null
  return {
    publicKey,
    plans: {
      trader: {
        monthly: envValue('VITE_PAYSTACK_PLAN_TRADER_MONTHLY'),
        annual: envValue('VITE_PAYSTACK_PLAN_TRADER_ANNUAL'),
      },
      desk: {
        monthly: envValue('VITE_PAYSTACK_PLAN_DESK_MONTHLY'),
        annual: envValue('VITE_PAYSTACK_PLAN_DESK_ANNUAL'),
      },
    },
  }
}

export function checkoutReady(
  provider: BillingProviderId,
  plan: PlanId,
  cycle: BillingCycle,
): boolean {
  if (provider === 'mock') return true
  if (!isPaidPlan(plan)) return false
  if (provider === 'paddle') return Boolean(paddleConfig()?.prices[plan][cycle])
  return Boolean(paystackConfig()?.plans[plan][cycle])
}

export function providerReady(provider: BillingProviderId): boolean {
  if (provider === 'mock') return true
  if (provider === 'paddle') {
    const config = paddleConfig()
    return Boolean(
      config &&
      config.prices.trader.monthly &&
      config.prices.trader.annual &&
      config.prices.desk.monthly &&
      config.prices.desk.annual,
    )
  }
  const config = paystackConfig()
  return Boolean(
    config &&
    config.plans.trader.monthly &&
    config.plans.trader.annual &&
    config.plans.desk.monthly &&
    config.plans.desk.annual,
  )
}

const scripts = new Map<string, Promise<void>>()

function loadScript(src: string, id: string): Promise<void> {
  const existing = scripts.get(id)
  if (existing) return existing
  const promise = new Promise<void>((resolve, reject) => {
    const current = document.getElementById(id) as HTMLScriptElement | null
    if (current) {
      if (current.dataset.loaded === 'true') resolve()
      else {
        current.addEventListener('load', () => resolve(), { once: true })
        current.addEventListener('error', () => reject(new Error(`Could not load ${src}`)), {
          once: true,
        })
      }
      return
    }
    const script = document.createElement('script')
    script.id = id
    script.src = src
    script.async = true
    script.addEventListener(
      'load',
      () => {
        script.dataset.loaded = 'true'
        resolve()
      },
      { once: true },
    )
    script.addEventListener('error', () => reject(new Error(`Could not load ${src}`)), {
      once: true,
    })
    document.head.appendChild(script)
  })
  promise.catch(() => {
    if (scripts.get(id) === promise) scripts.delete(id)
    document.getElementById(id)?.remove()
  })
  scripts.set(id, promise)
  return promise
}

export interface CheckoutCompletion {
  reference?: string
  sandbox: boolean
}

interface PaddleCheckoutOptions {
  items: { priceId: string; quantity: number }[]
  customer?: { email?: string }
  customData?: Record<string, string>
  settings?: { displayMode?: 'overlay' | 'inline'; successUrl?: string }
  eventCallback?: (event: { name?: string; data?: Record<string, unknown> }) => void
}

interface PaddleGlobal {
  Environment: { set: (environment: 'sandbox' | 'production') => void }
  Initialize: (options: { token: string }) => void
  Checkout: { open: (options: PaddleCheckoutOptions) => void }
}

interface PaystackHandler {
  openIframe: () => void
}

interface PaystackPopGlobal {
  setup: (options: Record<string, unknown>) => PaystackHandler
}

declare global {
  interface Window {
    Paddle?: PaddleGlobal
    PaystackPop?: PaystackPopGlobal
  }
}

export async function openPaddleCheckout(
  plan: PaidPlanId,
  cycle: BillingCycle,
  email: string,
  onCompleted?: (completion: CheckoutCompletion) => void,
): Promise<void> {
  const config = paddleConfig()
  if (!config) throw new Error('Paddle is not configured. Add VITE_PADDLE_CLIENT_TOKEN.')
  if (!email.trim()) throw new Error('Add an email to your profile before using Paddle.')
  const priceId = config.prices[plan][cycle]
  if (!priceId) throw new Error(`No Paddle price ID configured for ${plan} ${cycle}.`)
  await loadScript('https://cdn.paddle.com/paddle/v2/paddle.js', 'paddle-js')
  const paddle = window.Paddle
  if (!paddle) throw new Error('Paddle.js did not load.')
  paddle.Environment.set(config.environment)
  paddle.Initialize({ token: config.clientToken })
  paddle.Checkout.open({
    items: [{ priceId, quantity: 1 }],
    customer: email ? { email } : undefined,
    customData: { plan, cycle, email },
    settings: {
      displayMode: 'overlay',
      successUrl: `${window.location.origin}${import.meta.env.BASE_URL}?billing=success`,
    },
    eventCallback: (event) => {
      if (event.name !== 'checkout.completed') return
      const data = event.data ?? {}
      const reference = data.transaction_id ?? data.id
      onCompleted?.({
        reference: typeof reference === 'string' ? reference : undefined,
        sandbox: config.environment === 'sandbox',
      })
    },
  })
}

export async function openPaystackCheckout(
  plan: PaidPlanId,
  cycle: BillingCycle,
  email: string,
  onCompleted?: (completion: CheckoutCompletion) => void,
): Promise<void> {
  const config = paystackConfig()
  if (!config) throw new Error('Paystack is not configured. Add VITE_PAYSTACK_PUBLIC_KEY.')
  if (!email.trim()) throw new Error('Add an email to your profile before using Paystack.')
  const planCode = config.plans[plan][cycle]
  if (!planCode) throw new Error(`No Paystack plan code configured for ${plan} ${cycle}.`)
  await loadScript('https://js.paystack.co/v1/inline.js', 'paystack-js')
  const paystack = window.PaystackPop
  if (!paystack) throw new Error('Paystack Inline did not load.')
  const handler = paystack.setup({
    key: config.publicKey,
    email: email.trim(),
    plan: planCode,
    metadata: { plan, cycle },
    callback: (response: { reference?: string }) => {
      onCompleted?.({
        reference: response.reference,
        sandbox: config.publicKey.startsWith('pk_test_'),
      })
    },
    onClose: () => undefined,
  })
  handler.openIframe()
}

export interface BillingReturn {
  reference: string
}

/** Reads the provider's return query without trusting it as an entitlement. */
export function readBillingReturn(): BillingReturn | null {
  if (typeof window === 'undefined') return null
  const params = new URLSearchParams(window.location.search)
  if (params.get('billing') !== 'success') return null
  return {
    reference: (params.get('reference') ?? params.get('transaction_id') ?? '').trim(),
  }
}

export function clearBillingReturn(): void {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  for (const key of ['billing', 'reference', 'transaction_id']) url.searchParams.delete(key)
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
}
