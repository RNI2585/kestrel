import {
  normalizeEmail,
  paddlePriceMap,
  parsePaddleSubscription,
  parsePaddleTransaction,
  parsePaystackSubscription,
  parsePaystackTransaction,
  paystackPlanMap,
  type EntitlementRecord,
} from './shared'

/**
 * Cloudflare Worker for Kestrel billing.
 *
 * Routes:
 *   POST /webhook?provider=paddle|paystack  signed provider webhook
 *   POST /claim                             provider-verified immediate entitlement
 *   GET/PUT /state                          opt-in secret-free desk snapshot
 *   GET  /health                            configuration probe, no secrets
 *
 * The same handler can be mounted at /api/billing/* by a route, so the browser
 * can use a same-origin claim URL.
 */

interface D1Result {
  success: boolean
}

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement
  first<T = unknown>(): Promise<T | null>
  run(): Promise<D1Result>
}

interface D1Database {
  prepare(query: string): D1PreparedStatement
}

interface Env {
  BILLING_DB?: D1Database
  PADDLE_WEBHOOK_SECRET?: string
  PADDLE_API_KEY?: string
  PADDLE_ENVIRONMENT?: string
  PADDLE_PRICE_TRADER_MONTHLY?: string
  PADDLE_PRICE_TRADER_ANNUAL?: string
  PADDLE_PRICE_DESK_MONTHLY?: string
  PADDLE_PRICE_DESK_ANNUAL?: string
  PAYSTACK_SECRET_KEY?: string
  PAYSTACK_PLAN_TRADER_MONTHLY?: string
  PAYSTACK_PLAN_TRADER_ANNUAL?: string
  PAYSTACK_PLAN_DESK_MONTHLY?: string
  PAYSTACK_PLAN_DESK_ANNUAL?: string
  ALLOWED_ORIGIN?: string
}

const encoder = new TextEncoder()
const MAX_BODY_BYTES = 1_000_000
const MAX_CLAIM_BYTES = 16_384
// D1 caps a row at 1 MB; keep the JSON payload below that bound.
const MAX_STATE_BYTES = 1_000_000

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

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function hmac(
  algorithm: 'SHA-256' | 'SHA-512',
  secret: string,
  body: string,
): Promise<string> {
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

async function verifyPaddle(
  request: Request,
  raw: string,
  secret: string | undefined,
): Promise<boolean> {
  const signature = request.headers.get('paddle-signature')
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
  return safeEqual(await hmac('SHA-256', secret, `${parts.ts}:${raw}`), parts.h1)
}

async function verifyPaystack(
  request: Request,
  raw: string,
  secret: string | undefined,
): Promise<boolean> {
  const signature = request.headers.get('x-paystack-signature')
  if (!secret || !signature) return false
  return safeEqual(await hmac('SHA-512', secret, raw), signature)
}

function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      'strict-transport-security': 'max-age=31536000',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      ...headers,
    },
  })
}

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const configured = text(env.ALLOWED_ORIGIN)
  const origin = request.headers.get('origin') ?? ''
  const headers: Record<string, string> = {
    'access-control-allow-headers': 'content-type',
    'access-control-allow-methods': 'POST, OPTIONS',
    vary: 'Origin',
  }
  // Only echo an explicitly allowed origin. Leaving ALLOWED_ORIGIN unset
  // keeps the claim endpoint same-origin-only; never turn it into an open CORS
  // endpoint for any site that learns a transaction reference.
  if (configured && configured !== '*' && origin === configured) {
    headers['access-control-allow-origin'] = origin
  }
  return headers
}

function providerEnv(env: Env): Record<string, string | undefined> {
  return env as unknown as Record<string, string | undefined>
}

function isUniqueError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /unique|constraint/i.test(message)
}

async function customerId(db: D1Database, email: string): Promise<number> {
  await db
    .prepare('INSERT INTO billing_customers (email) VALUES (?) ON CONFLICT(email) DO NOTHING')
    .bind(email)
    .run()
  const row = await db
    .prepare('SELECT id FROM billing_customers WHERE email = ?')
    .bind(email)
    .first<{ id: number }>()
  if (!row || !Number.isFinite(row.id)) throw new Error('Customer write failed')
  return row.id
}

async function persistEntitlement(db: D1Database, entry: EntitlementRecord): Promise<void> {
  const id = await customerId(db, entry.email)
  await db
    .prepare(
      `INSERT INTO billing_subscriptions
         (customer_id, provider, provider_customer_id, provider_subscription_id, plan, cycle, status, current_period_end, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(provider, provider_subscription_id) DO UPDATE SET
         customer_id = excluded.customer_id,
         provider_customer_id = excluded.provider_customer_id,
         plan = excluded.plan,
         cycle = excluded.cycle,
         status = excluded.status,
         current_period_end = excluded.current_period_end,
         updated_at = excluded.updated_at`,
    )
    .bind(
      id,
      entry.provider,
      entry.providerCustomerId,
      entry.providerSubscriptionId,
      entry.plan,
      entry.cycle,
      entry.status,
      entry.currentPeriodEnd === null ? null : new Date(entry.currentPeriodEnd).toISOString(),
      new Date(entry.updatedAt).toISOString(),
    )
    .run()
}

function entitlement(entry: EntitlementRecord): Record<string, unknown> {
  return {
    provider: entry.provider,
    plan: entry.plan,
    cycle: entry.cycle,
    status: entry.status,
    currentPeriodEnd: entry.currentPeriodEnd,
    updatedAt: entry.updatedAt,
  }
}

async function paddleTransaction(reference: string, env: Env): Promise<unknown> {
  const apiKey = text(env.PADDLE_API_KEY)
  if (!apiKey) throw new Error('PADDLE_API_KEY is not configured')
  const base =
    text(env.PADDLE_ENVIRONMENT) === 'production'
      ? 'https://api.paddle.com'
      : 'https://sandbox-api.paddle.com'
  const response = await fetch(`${base}/transactions/${encodeURIComponent(reference)}`, {
    headers: { authorization: `Bearer ${apiKey}`, accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) throw new Error(`Paddle transaction lookup failed (${response.status})`)
  return response.json()
}

async function paystackTransaction(reference: string, env: Env): Promise<unknown> {
  const secret = text(env.PAYSTACK_SECRET_KEY)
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

async function handleWebhook(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  const url = new URL(request.url)
  const provider = url.searchParams.get('provider')
  if (provider !== 'paddle' && provider !== 'paystack') {
    return json({ error: 'Unknown provider' }, 400)
  }
  const declaredLength = Number(request.headers.get('content-length') ?? 0)
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return json({ error: 'Payload too large' }, 413)
  }
  const raw = await request.text()
  if (raw.length > MAX_BODY_BYTES) return json({ error: 'Payload too large' }, 413)

  const valid =
    provider === 'paddle'
      ? await verifyPaddle(request, raw, text(env.PADDLE_WEBHOOK_SECRET))
      : await verifyPaystack(request, raw, text(env.PAYSTACK_SECRET_KEY))
  if (!valid) return json({ error: 'Invalid signature' }, 401)

  let event: Record<string, unknown>
  try {
    const parsed = record(JSON.parse(raw) as unknown)
    if (!parsed) return json({ error: 'Invalid JSON' }, 400)
    event = parsed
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
      ? parsePaddleSubscription(data, paddlePriceMap(providerEnv(env)))
      : parsePaystackSubscription(data, paystackPlanMap(providerEnv(env)))
  if (!entry) return json({ error: 'Unsupported subscription payload' }, 400)

  const eventId =
    text(event.event_id) ||
    `${eventType}:${entry.providerSubscriptionId}:${text(data.status) || entry.status}:${
      entry.currentPeriodEnd ?? ''
    }`
  if (!eventId) return json({ error: 'Missing event id' }, 400)

  const db = env.BILLING_DB
  if (!db) return json({ error: 'Billing database is not configured' }, 503)

  const existing = await db
    .prepare('SELECT id FROM billing_events WHERE id = ?')
    .bind(eventId)
    .first<{ id: string }>()
  if (existing) return json({ ok: true, duplicate: true }, 200)

  try {
    await persistEntitlement(db, entry)
  } catch {
    return json({ error: 'Subscription write failed' }, 500)
  }
  try {
    await db
      .prepare('INSERT INTO billing_events (id, provider) VALUES (?, ?)')
      .bind(eventId, provider)
      .run()
  } catch (error) {
    if (isUniqueError(error)) return json({ ok: true, duplicate: true }, 200)
    return json({ error: 'Event write failed' }, 500)
  }
  return json({ ok: true }, 200)
}

async function handleClaim(request: Request, env: Env): Promise<Response> {
  const cors = corsHeaders(request, env)
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405, cors)
  const declaredLength = Number(request.headers.get('content-length') ?? 0)
  if (Number.isFinite(declaredLength) && declaredLength > MAX_CLAIM_BYTES) {
    return json({ error: 'Payload too large' }, 413, cors)
  }

  let body: Record<string, unknown>
  try {
    const raw = await request.text()
    if (raw.length > MAX_CLAIM_BYTES) return json({ error: 'Payload too large' }, 413, cors)
    const parsed = record(JSON.parse(raw) as unknown)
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
  if (!email) return json({ error: 'email is required' }, 400, cors)

  let payload: unknown
  try {
    payload =
      provider === 'paddle'
        ? await paddleTransaction(reference, env)
        : await paystackTransaction(reference, env)
  } catch (error) {
    console.error('billing provider lookup failed', error)
    return json({ error: 'Payment provider unavailable' }, 502, cors)
  }

  const data = record(payload)?.data
  const entry =
    provider === 'paddle'
      ? parsePaddleTransaction(data, paddlePriceMap(providerEnv(env)))
      : parsePaystackTransaction(data, paystackPlanMap(providerEnv(env)))
  if (!entry) return json({ error: 'Payment is not a completed subscription' }, 400, cors)
  if (entry.email !== email) {
    return json({ error: 'Payment does not belong to this account' }, 403, cors)
  }

  if (env.BILLING_DB) {
    try {
      await persistEntitlement(env.BILLING_DB, entry)
    } catch (error) {
      // The provider has confirmed the payment. Do not deny the customer access
      // because the optional bookkeeping write failed; the signed webhook is the
      // durable source of truth.
      console.error('billing claim persist failed', error)
    }
  }

  return json(entitlement(entry), 200, cors)
}

function stateCors(request: Request, env: Env): Record<string, string> {
  return {
    ...corsHeaders(request, env),
    'access-control-allow-methods': 'GET, PUT, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type',
  }
}

async function stateKeyHash(key: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(key))
  return hex(digest)
}

/**
 * Opt-in server-side snapshot. The caller supplies a long-lived sync key; only
 * its hash is stored, and the payload is already stripped of broker secrets by
 * the client's export path.
 */
async function handleState(request: Request, env: Env): Promise<Response> {
  const cors = stateCors(request, env)
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  const db = env.BILLING_DB
  if (!db) return json({ error: 'State database is not configured' }, 503, cors)
  const auth = request.headers.get('authorization') ?? ''
  const key = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
  if (key.length < 16 || key.length > 256) {
    return json({ error: 'A sync key of at least 16 characters is required' }, 401, cors)
  }
  const keyHash = await stateKeyHash(key)

  if (request.method === 'GET') {
    let row: { payload: string; updated_at: string } | null
    try {
      row = await db
        .prepare('SELECT payload, updated_at FROM desk_state WHERE key_hash = ?')
        .bind(keyHash)
        .first<{ payload: string; updated_at: string }>()
    } catch {
      return json({ error: 'Could not read the snapshot' }, 500, cors)
    }
    if (!row) return json({ error: 'No snapshot stored for this key' }, 404, cors)
    let payload: unknown
    try {
      payload = JSON.parse(row.payload)
    } catch {
      return json({ error: 'Stored snapshot is corrupt' }, 500, cors)
    }
    return json({ ok: true, savedAt: row.updated_at, payload }, 200, cors)
  }

  if (request.method !== 'PUT') return json({ error: 'Method not allowed' }, 405, cors)
  const declaredLength = Number(request.headers.get('content-length') ?? 0)
  if (Number.isFinite(declaredLength) && declaredLength > MAX_STATE_BYTES) {
    return json({ error: 'Snapshot too large' }, 413, cors)
  }
  let raw: string
  try {
    raw = await request.text()
  } catch {
    return json({ error: 'Could not read snapshot' }, 400, cors)
  }
  if (encoder.encode(raw).byteLength > MAX_STATE_BYTES)
    return json({ error: 'Snapshot too large' }, 413, cors)
  let payload: unknown
  try {
    payload = JSON.parse(raw)
  } catch {
    return json({ error: 'Snapshot must be JSON' }, 400, cors)
  }
  if (!record(payload) || !record((payload as Record<string, unknown>).state)) {
    return json({ error: 'Snapshot must contain a state object' }, 400, cors)
  }
  const updatedAt = new Date().toISOString()
  try {
    await db
      .prepare(
        `INSERT INTO desk_state (key_hash, payload, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key_hash) DO UPDATE SET
           payload = excluded.payload,
           updated_at = excluded.updated_at`,
      )
      .bind(keyHash, raw, updatedAt)
      .run()
  } catch {
    return json({ error: 'Could not store the snapshot' }, 500, cors)
  }
  return json({ ok: true, savedAt: updatedAt }, 200, cors)
}

function health(env: Env): Response {
  const providerVars = providerEnv(env)
  const configured = {
    database: Boolean(env.BILLING_DB),
    paddle: Boolean(
      text(env.PADDLE_WEBHOOK_SECRET) &&
      text(env.PADDLE_API_KEY) &&
      Object.keys(paddlePriceMap(providerVars)).length > 0,
    ),
    paystack: Boolean(
      text(env.PAYSTACK_SECRET_KEY) && Object.keys(paystackPlanMap(providerVars)).length > 0,
    ),
  }
  const ready = configured.database && (configured.paddle || configured.paystack)
  return json(
    {
      status: ready ? 'ok' : 'degraded',
      service: 'kestrel-billing',
      configured,
    },
    ready ? 200 : 503,
  )
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const path = url.pathname.replace(/\/+$/, '') || '/'
    if (path === '/webhook' || path === '/api/billing/webhook') return handleWebhook(request, env)
    if (path === '/claim' || path === '/api/billing/claim') return handleClaim(request, env)
    if (path === '/state' || path === '/api/billing/state') return handleState(request, env)
    if (path === '/health' || path === '/api/billing/health') return health(env)
    if (path === '/' || path === '/api/billing') return health(env)
    return json({ error: 'Not found' }, 404)
  },
}
