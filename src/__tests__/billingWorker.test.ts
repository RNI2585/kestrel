import { describe, expect, it } from 'vitest'
import worker from '../../billing/worker'

const env = {
  BILLING_DB: {},
  PADDLE_WEBHOOK_SECRET: 'paddle-secret',
  PADDLE_API_KEY: 'paddle-api-key',
  PADDLE_PRICE_TRADER_MONTHLY: 'pri_trader_monthly',
  PAYSTACK_SECRET_KEY: 'paystack-secret',
  PAYSTACK_PLAN_TRADER_MONTHLY: 'PLN_trader_monthly',
} as unknown as Parameters<typeof worker.fetch>[1]

describe('Cloudflare billing worker', () => {
  it('reports a degraded health check without a D1 binding', async () => {
    const response = await worker.fetch(new Request('https://billing.test/health'), {})
    expect(response.status).toBe(503)
    await expect(response.json()).resolves.toMatchObject({
      status: 'degraded',
      service: 'kestrel-billing',
      configured: { database: false },
    })
  })

  it('reports a degraded health check without a payment provider', async () => {
    const response = await worker.fetch(new Request('https://billing.test/health'), {
      BILLING_DB: {},
    } as unknown as Parameters<typeof worker.fetch>[1])
    expect(response.status).toBe(503)
    await expect(response.json()).resolves.toMatchObject({ status: 'degraded' })
  })

  it('does not call a provider ready without a price or plan mapping', async () => {
    const response = await worker.fetch(new Request('https://billing.test/health'), {
      BILLING_DB: {},
      PADDLE_WEBHOOK_SECRET: 'paddle-secret',
      PADDLE_API_KEY: 'paddle-api-key',
      PAYSTACK_SECRET_KEY: 'paystack-secret',
    } as unknown as Parameters<typeof worker.fetch>[1])
    expect(response.status).toBe(503)
    await expect(response.json()).resolves.toMatchObject({
      status: 'degraded',
      configured: { paddle: false, paystack: false },
    })
  })

  it('reports configured providers without exposing secrets', async () => {
    const response = await worker.fetch(new Request('https://billing.test/health'), env)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body).toMatchObject({
      status: 'ok',
      configured: { database: true, paddle: true, paystack: true },
    })
    expect(JSON.stringify(body)).not.toContain('paddle-secret')
  })

  it('rejects unknown webhook providers and unsigned requests', async () => {
    const unknown = await worker.fetch(
      new Request('https://billing.test/webhook?provider=stripe', { method: 'POST' }),
      env,
    )
    expect(unknown.status).toBe(400)

    const unsigned = await worker.fetch(
      new Request('https://billing.test/webhook?provider=paddle', {
        method: 'POST',
        body: '{}',
      }),
      env,
    )
    expect(unsigned.status).toBe(401)
  })

  it('rejects a malformed claim request', async () => {
    const response = await worker.fetch(
      new Request('https://billing.test/claim', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider: 'paddle' }),
      }),
      env,
    )
    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toMatchObject({ error: 'reference is required' })
  })

  it('only allows the configured claim origin', async () => {
    const configured = {
      ...env,
      ALLOWED_ORIGIN: 'https://app.example.test',
    } as Parameters<typeof worker.fetch>[1]

    const allowed = await worker.fetch(
      new Request('https://billing.test/claim', {
        method: 'OPTIONS',
        headers: { origin: 'https://app.example.test' },
      }),
      configured,
    )
    expect(allowed.headers.get('access-control-allow-origin')).toBe('https://app.example.test')

    const blocked = await worker.fetch(
      new Request('https://billing.test/claim', {
        method: 'OPTIONS',
        headers: { origin: 'https://evil.example.test' },
      }),
      configured,
    )
    expect(blocked.headers.get('access-control-allow-origin')).toBeNull()

    const wildcard = await worker.fetch(
      new Request('https://billing.test/claim', {
        method: 'OPTIONS',
        headers: { origin: 'https://evil.example.test' },
      }),
      { ...configured, ALLOWED_ORIGIN: '*' } as Parameters<typeof worker.fetch>[1],
    )
    expect(wildcard.headers.get('access-control-allow-origin')).toBeNull()
  })
})

describe('Cloudflare desk state endpoint', () => {
  function stateDb() {
    let row: { payload: string; updated_at: string } | null = null
    return {
      prepare(query: string) {
        return {
          bind(...values: unknown[]) {
            return {
              async first() {
                if (query.includes('SELECT payload')) return row
                return null
              },
              async run() {
                if (query.includes('INSERT INTO desk_state')) {
                  row = { payload: String(values[1]), updated_at: String(values[2]) }
                }
                return { success: true }
              },
            }
          },
        }
      },
    }
  }

  const stateEnv = () =>
    ({ BILLING_DB: stateDb() }) as unknown as Parameters<typeof worker.fetch>[1]
  const key = 'a'.repeat(24)
  const headers = { authorization: `Bearer ${key}`, 'content-type': 'application/json' }

  it('rejects requests without a long sync key', async () => {
    const response = await worker.fetch(new Request('https://billing.test/state'), stateEnv())
    expect(response.status).toBe(401)
  })

  it('stores and returns a secret-free snapshot for the same key', async () => {
    const env = stateEnv()
    const payload = {
      version: 2,
      state: { version: 2, portfolio: { cash: 100_000, holdings: {}, realized: 0 } },
    }
    const put = await worker.fetch(
      new Request('https://billing.test/state', {
        method: 'PUT',
        headers,
        body: JSON.stringify(payload),
      }),
      env,
    )
    expect(put.status).toBe(200)

    const get = await worker.fetch(
      new Request('https://billing.test/state', { headers: { authorization: `Bearer ${key}` } }),
      env,
    )
    expect(get.status).toBe(200)
    await expect(get.json()).resolves.toMatchObject({ ok: true, payload })
  })

  it('returns 404 before a key has a snapshot', async () => {
    const response = await worker.fetch(
      new Request('https://billing.test/state', {
        headers: { authorization: `Bearer ${'b'.repeat(24)}` },
      }),
      stateEnv(),
    )
    expect(response.status).toBe(404)
  })

  it('rejects a snapshot without a state object', async () => {
    const response = await worker.fetch(
      new Request('https://billing.test/state', {
        method: 'PUT',
        headers,
        body: JSON.stringify({ version: 2 }),
      }),
      stateEnv(),
    )
    expect(response.status).toBe(400)
  })
})
