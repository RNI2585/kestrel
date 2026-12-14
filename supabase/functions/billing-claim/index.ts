import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  normalizeEmail,
  paddlePriceMap,
  parsePaddleTransaction,
  parsePaystackTransaction,
  paystackPlanMap,
  type EntitlementRecord,
} from '../_shared/billing.ts'

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function corsHeaders(request: Request): Record<string, string> {
  const configured = Deno.env.get('ALLOWED_ORIGIN')?.trim()
  const origin = request.headers.get('origin')
  return {
    'access-control-allow-origin': configured ? (origin === configured ? origin : configured) : '*',
    'access-control-allow-headers': 'content-type',
    'access-control-allow-methods': 'POST, OPTIONS',
    vary: 'Origin',
  }
}

function json(body: unknown, status: number, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
  })
}

async function paddleTransaction(reference: string): Promise<unknown> {
  const apiKey = Deno.env.get('PADDLE_API_KEY')
  if (!apiKey) throw new Error('PADDLE_API_KEY is not configured')
  const base =
    Deno.env.get('PADDLE_ENVIRONMENT') === 'production'
      ? 'https://api.paddle.com'
      : 'https://sandbox-api.paddle.com'
  const response = await fetch(`${base}/transactions/${encodeURIComponent(reference)}`, {
    headers: { authorization: `Bearer ${apiKey}`, accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) throw new Error(`Paddle transaction lookup failed (${response.status})`)
  return response.json()
}

async function paystackTransaction(reference: string): Promise<unknown> {
  const secret = Deno.env.get('PAYSTACK_SECRET_KEY')
  if (!secret) throw new Error('PAYSTACK_SECRET_KEY is not configured')
  const response = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    {
      headers: { authorization: `Bearer ${secret}`, accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    },
  )
  if (!response.ok) throw new Error(`Paystack verification failed (${response.status})`)
  return response.json()
}

async function persist(entry: EntitlementRecord): Promise<void> {
  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) return
  const supabase = createClient(url, key, { auth: { persistSession: false } })
  const customer = await supabase
    .from('billing_customers')
    .upsert({ email: entry.email }, { onConflict: 'email' })
    .select('id')
    .single()
  if (customer.error || !customer.data) throw new Error('Customer write failed')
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
  if (subscription.error) throw new Error('Subscription write failed')
}

Deno.serve(async (request) => {
  const cors = corsHeaders(request)
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405, cors)

  let body: Record<string, unknown>
  try {
    const parsed = record(await request.json())
    if (!parsed) return json({ error: 'Body must be a JSON object' }, 400, cors)
    body = parsed
  } catch {
    return json({ error: 'Body must be JSON' }, 400, cors)
  }

  const provider = text(body.provider)
  const reference = text(body.reference)
  const email = normalizeEmail(body.email)
  if (provider !== 'paddle' && provider !== 'paystack') {
    return json({ error: 'provider must be paddle or paystack' }, 400, cors)
  }
  if (!reference || reference.length > 200) {
    return json({ error: 'reference is required' }, 400, cors)
  }

  let payload: unknown
  try {
    payload =
      provider === 'paddle'
        ? await paddleTransaction(reference)
        : await paystackTransaction(reference)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Provider lookup failed'
    return json({ error: message }, 502, cors)
  }

  const data = record(payload)?.data
  const entry =
    provider === 'paddle'
      ? parsePaddleTransaction(data, paddlePriceMap(Deno.env.toObject()))
      : parsePaystackTransaction(data, paystackPlanMap(Deno.env.toObject()))
  if (!entry) return json({ error: 'Payment is not a completed subscription' }, 400, cors)
  if (email && entry.email !== email) {
    return json({ error: 'Payment does not belong to this account' }, 403, cors)
  }

  try {
    await persist(entry)
  } catch (error) {
    // The provider has confirmed the payment. Do not deny the customer access
    // just because the optional bookkeeping write failed; the signed webhook
    // remains the durable source of truth.
    console.error('billing-claim persist failed', error)
  }

  return json(
    {
      provider: entry.provider,
      plan: entry.plan,
      cycle: entry.cycle,
      status: entry.status,
      currentPeriodEnd: entry.currentPeriodEnd,
      updatedAt: entry.updatedAt,
    },
    200,
    cors,
  )
})
