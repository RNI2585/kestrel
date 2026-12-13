import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const encoder = new TextEncoder()

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function hmac(algorithm: 'SHA-256' | 'SHA-512', secret: string, body: string) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: algorithm },
    false,
    ['sign'],
  )
  return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(body)))
}

function safeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false
  let diff = 0
  for (let index = 0; index < left.length; index += 1) {
    diff |= left.charCodeAt(index) ^ right.charCodeAt(index)
  }
  return diff === 0
}

async function verifyPaddle(headers: Headers, raw: string): Promise<boolean> {
  const secret = Deno.env.get('PADDLE_WEBHOOK_SECRET')
  const signature = headers.get('paddle-signature')
  if (!secret || !signature) return false
  const parts = Object.fromEntries(
    signature.split(';').map((part) => {
      const [key, value] = part.split('=')
      return [key, value]
    }),
  )
  if (!parts.ts || !parts.h1) return false
  const expected = await hmac('SHA-256', secret, `${parts.ts}:${raw}`)
  return safeEqual(expected, parts.h1)
}

async function verifyPaystack(headers: Headers, raw: string): Promise<boolean> {
  const secret = Deno.env.get('PAYSTACK_SECRET_KEY')
  const signature = headers.get('x-paystack-signature')
  if (!secret || !signature) return false
  return safeEqual(await hmac('SHA-512', secret, raw), signature)
}

function paddleStatus(value: unknown): string {
  if (value === 'active' || value === 'trialing' || value === 'past_due') return value
  return 'canceled'
}

function paystackStatus(value: unknown): string {
  if (value === 'active' || value === 'attention' || value === 'non-renewing') return 'active'
  if (value === 'completed') return 'canceled'
  return 'past_due'
}

function paystackPlan(code: string): string {
  const pairs: [string, string][] = [
    [Deno.env.get('PAYSTACK_PLAN_TRADER_MONTHLY') ?? '', 'trader'],
    [Deno.env.get('PAYSTACK_PLAN_TRADER_ANNUAL') ?? '', 'trader'],
    [Deno.env.get('PAYSTACK_PLAN_DESK_MONTHLY') ?? '', 'desk'],
    [Deno.env.get('PAYSTACK_PLAN_DESK_ANNUAL') ?? '', 'desk'],
  ]
  const map = Object.fromEntries(pairs.filter(([planCode]) => planCode))
  return map[code] ?? 'scout'
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 })

  const url = new URL(request.url)
  const provider = url.searchParams.get('provider')
  if (provider !== 'paddle' && provider !== 'paystack') {
    return new Response('Unknown provider', { status: 400 })
  }

  const raw = await request.text()
  const valid = provider === 'paddle'
    ? await verifyPaddle(request.headers, raw)
    : await verifyPaystack(request.headers, raw)
  if (!valid) return new Response('Invalid signature', { status: 401 })

  const event = JSON.parse(raw) as Record<string, any>
  const eventId = String(event.event_id ?? event.id ?? event.data?.id ?? '')
  if (!eventId) return new Response('Missing event id', { status: 400 })

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false } },
  )

  const inserted = await supabase
    .from('billing_events')
    .insert({ id: `${provider}:${eventId}`, provider })
    .select('id')
    .maybeSingle()
  if (inserted.error?.code === '23505') return new Response('Duplicate', { status: 200 })
  if (inserted.error) return new Response('Event write failed', { status: 500 })

  const data = event.data ?? {}
  const email = String(
    provider === 'paddle'
      ? data.custom_data?.email ?? data.customer?.email ?? ''
      : data.customer?.email ?? '',
  ).trim().toLowerCase()
  if (!email) return new Response('No customer email', { status: 400 })

  const providerCustomerId = String(
    provider === 'paddle' ? data.customer_id ?? '' : data.customer?.customer_code ?? '',
  )
  const providerSubscriptionId = String(
    provider === 'paddle' ? data.id ?? '' : data.subscription_code ?? '',
  )
  if (!providerSubscriptionId) return new Response('No subscription id', { status: 400 })

  const plan = provider === 'paddle'
    ? String(data.custom_data?.plan ?? 'scout')
    : data.metadata?.plan
      ? String(data.metadata.plan)
      : paystackPlan(String(data.plan?.plan_code ?? ''))
  const status = provider === 'paddle'
    ? paddleStatus(data.status)
    : paystackStatus(data.status)
  const periodEnd = provider === 'paddle'
    ? data.current_billing_period?.ends_at ?? null
    : data.next_payment_date ?? null

  const customer = await supabase
    .from('billing_customers')
    .upsert({ email }, { onConflict: 'email' })
    .select('id')
    .single()
  if (customer.error || !customer.data) {
    return new Response('Customer write failed', { status: 500 })
  }

  const subscription = await supabase.from('billing_subscriptions').upsert(
    {
      customer_id: customer.data.id,
      provider,
      provider_customer_id: providerCustomerId || null,
      provider_subscription_id: providerSubscriptionId,
      plan: ['scout', 'trader', 'desk'].includes(plan) ? plan : 'scout',
      status,
      current_period_end: periodEnd,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'provider,provider_subscription_id' },
  )
  if (subscription.error) return new Response('Subscription write failed', { status: 500 })

  return new Response('ok', { status: 200 })
})
