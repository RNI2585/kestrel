import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  paddlePriceMap,
  parsePaddleSubscription,
  parsePaystackSubscription,
  paystackPlanMap,
  type EntitlementRecord,
} from '../_shared/billing.ts'

const encoder = new TextEncoder()

const PADDLE_EVENTS = new Set([
  'subscription.created',
  'subscription.updated',
  'subscription.canceled',
  'subscription.past_due',
  'subscription.paused',
  'subscription.resumed',
])

const PAYSTACK_EVENTS = new Set([
  'subscription.create',
  'subscription.disable',
  'subscription.not_renew',
  'subscription.enable',
])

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
  const a = left.toLowerCase()
  const b = right.toLowerCase()
  if (a.length !== b.length) return false
  let diff = 0
  for (let index = 0; index < a.length; index += 1) {
    diff |= a.charCodeAt(index) ^ b.charCodeAt(index)
  }
  return diff === 0
}

function eventTypeOf(event: Record<string, unknown>): string {
  return String(event.event_type ?? event.eventType ?? event.event ?? '').trim()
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
  const timestamp = Number(parts.ts)
  if (!Number.isFinite(timestamp) || Math.abs(Date.now() / 1000 - timestamp) > 300) return false
  const expected = await hmac('SHA-256', secret, `${parts.ts}:${raw}`)
  return safeEqual(expected, parts.h1)
}

async function verifyPaystack(headers: Headers, raw: string): Promise<boolean> {
  const secret = Deno.env.get('PAYSTACK_SECRET_KEY')
  const signature = headers.get('x-paystack-signature')
  if (!secret || !signature) return false
  return safeEqual(await hmac('SHA-512', secret, raw), signature)
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

async function persist(entry: EntitlementRecord): Promise<Response> {
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false } },
  )

  const customer = await supabase
    .from('billing_customers')
    .upsert({ email: entry.email }, { onConflict: 'email' })
    .select('id')
    .single()
  if (customer.error || !customer.data) {
    return json({ error: 'Customer write failed' }, 500)
  }

  const subscription = await supabase.from('billing_subscriptions').upsert(
    {
      customer_id: customer.data.id,
      provider: entry.provider,
      provider_customer_id: entry.providerCustomerId,
      provider_subscription_id: entry.providerSubscriptionId,
      plan: entry.plan,
      cycle: entry.cycle,
      status: entry.status,
      current_period_end:
        entry.currentPeriodEnd === null ? null : new Date(entry.currentPeriodEnd).toISOString(),
      updated_at: new Date(entry.updatedAt).toISOString(),
    },
    { onConflict: 'provider,provider_subscription_id' },
  )
  if (subscription.error) return json({ error: 'Subscription write failed' }, 500)
  return json({ ok: true }, 200)
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 })

  const url = new URL(request.url)
  const provider = url.searchParams.get('provider')
  if (provider !== 'paddle' && provider !== 'paystack') {
    return json({ error: 'Unknown provider' }, 400)
  }

  const raw = await request.text()
  const valid =
    provider === 'paddle'
      ? await verifyPaddle(request.headers, raw)
      : await verifyPaystack(request.headers, raw)
  if (!valid) return json({ error: 'Invalid signature' }, 401)

  let event: Record<string, unknown>
  try {
    const parsed = JSON.parse(raw) as unknown
    const row = record(parsed)
    if (!row) return json({ error: 'Invalid JSON' }, 400)
    event = row
  } catch {
    return json({ error: 'Invalid JSON' }, 400)
  }

  const eventType = eventTypeOf(event)
  const supported = provider === 'paddle' ? PADDLE_EVENTS : PAYSTACK_EVENTS
  if (!eventType || !supported.has(eventType)) return json({ ok: true, ignored: true }, 200)

  const data = record(event.data)
  if (!data) return json({ error: 'Missing event data' }, 400)

  const entry =
    provider === 'paddle'
      ? parsePaddleSubscription(data, paddlePriceMap(Deno.env.toObject()))
      : parsePaystackSubscription(data, paystackPlanMap(Deno.env.toObject()))
  if (!entry) return json({ error: 'Unsupported subscription payload' }, 400)

  const eventId =
    text(event.event_id) ||
    `${eventType}:${entry.providerSubscriptionId}:${text(data.status) || entry.status}`
  if (!eventId) return json({ error: 'Missing event id' }, 400)

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false } },
  )

  const existing = await supabase
    .from('billing_events')
    .select('id')
    .eq('id', eventId)
    .maybeSingle()
  if (existing.error) return json({ error: 'Event read failed' }, 500)
  if (existing.data) return json({ ok: true, duplicate: true }, 200)

  const written = await persist(entry)
  if (!written.ok) return written

  const inserted = await supabase
    .from('billing_events')
    .insert({ id: eventId, provider })
    .select('id')
    .maybeSingle()
  if (inserted.error?.code === '23505') return json({ ok: true, duplicate: true }, 200)
  if (inserted.error) return json({ error: 'Event write failed' }, 500)

  return json({ ok: true }, 200)
})
