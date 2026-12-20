import { afterEach, describe, expect, it, vi } from 'vitest'
// @ts-expect-error the Cloudflare Worker is plain JavaScript with no declarations
import worker from '../../deploy/worker.js'

const env = {
  ASSETS: {
    fetch: async () => new Response('<html>kestrel</html>', { status: 200 }),
  },
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('deploy worker', () => {
  it('serves a health check without touching the asset binding', async () => {
    const response = await worker.fetch(new Request('https://app.test/api/health'), env)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    await expect(response.json()).resolves.toEqual({ status: 'ok', service: 'kestrel' })
  })

  it('allows the checkout scripts and frames while keeping the CSP strict elsewhere', async () => {
    const response = await worker.fetch(new Request('https://app.test/'), env)
    const csp = response.headers.get('content-security-policy') ?? ''
    expect(csp).toContain('https://cdn.paddle.com')
    expect(csp).toContain('https://js.paystack.co')
    expect(csp).toContain("frame-src 'self' https:")
    expect(csp).toContain("object-src 'none'")
    expect(csp).toContain("frame-ancestors 'none'")
    expect(response.headers.get('strict-transport-security')).toContain('max-age=31536000')
    expect(response.headers.get('cross-origin-opener-policy')).toBe('same-origin-allow-popups')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('x-frame-options')).toBe('DENY')
  })

  it('returns a gateway error when a history provider request throws', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline')
      }),
    )
    const response = await worker.fetch(
      new Request(
        'https://app.test/api/history?url=https%3A%2F%2Fquery1.finance.yahoo.com%2Fv8%2Ffinance%2Fchart%2FBTC',
      ),
      env,
    )
    expect(response.status).toBe(502)
    await expect(response.json()).resolves.toEqual({ error: 'History provider unavailable' })
  })

  it('answers the short health route too', async () => {
    const response = await worker.fetch(new Request('https://app.test/health'), env)
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ status: 'ok', service: 'kestrel' })
  })

  it('proxies Yahoo news for a validated symbol', async () => {
    const upstream = vi.fn(async (_url: RequestInfo | URL) =>
      Response.json({ news: [{ title: 'Test headline' }] }),
    )
    vi.stubGlobal('fetch', upstream)
    const response = await worker.fetch(
      new Request('https://app.test/api/news?symbol=BTC-USD'),
      env,
    )
    expect(response.status).toBe(200)
    expect(response.headers.get('access-control-allow-origin')).toBe('*')
    expect(response.headers.get('cache-control')).toContain('max-age=300')
    await expect(response.json()).resolves.toEqual({ news: [{ title: 'Test headline' }] })
    expect(String(upstream.mock.calls[0][0])).toContain('query1.finance.yahoo.com')
    expect(String(upstream.mock.calls[0][0])).toContain('q=BTC')
  })

  it('rejects unsupported news symbols before calling upstream', async () => {
    const upstream = vi.fn()
    vi.stubGlobal('fetch', upstream)
    const response = await worker.fetch(
      new Request('https://app.test/api/news?symbol=<script>'),
      env,
    )
    expect(response.status).toBe(400)
    expect(upstream).not.toHaveBeenCalled()
  })

  it('proxies a Yahoo option chain with a cached cookie and crumb', async () => {
    const upstream = vi.fn(async (url: RequestInfo | URL) => {
      const href = String(url)
      if (href.startsWith('https://fc.yahoo.com')) {
        return new Response('', {
          status: 404,
          headers: { 'set-cookie': 'A3=test-cookie; Path=/; Domain=.yahoo.com' },
        })
      }
      if (href.includes('/v1/test/getcrumb')) return new Response('testcrumb')
      return Response.json({ optionChain: { result: [{ expirationDates: [1_797_984_000] }] } })
    })
    vi.stubGlobal('fetch', upstream)
    const response = await worker.fetch(
      new Request('https://app.test/api/options?symbol=AAPL&expiry=1797984000'),
      env,
    )
    expect(response.status).toBe(200)
    expect(response.headers.get('access-control-allow-origin')).toBe('*')
    await expect(response.json()).resolves.toEqual({
      optionChain: { result: [{ expirationDates: [1_797_984_000] }] },
    })
    const optionsCall = String(upstream.mock.calls[upstream.mock.calls.length - 1]?.[0])
    expect(optionsCall).toContain('query2.finance.yahoo.com/v7/finance/options/AAPL')
    expect(optionsCall).toContain('crumb=testcrumb')
    expect(optionsCall).toContain('date=1797984000')
  })

  it('rejects an invalid options symbol before calling upstream', async () => {
    const upstream = vi.fn()
    vi.stubGlobal('fetch', upstream)
    const response = await worker.fetch(
      new Request('https://app.test/api/options?symbol=<script>'),
      env,
    )
    expect(response.status).toBe(400)
    expect(upstream).not.toHaveBeenCalled()
  })

  it('proxies the billing paths through the service binding', async () => {
    const billing = {
      fetch: vi.fn(async (request: Request) => {
        const url = new URL(request.url)
        return Response.json({ path: url.pathname, method: request.method })
      }),
    }
    const response = await worker.fetch(
      new Request('https://app.test/api/billing/claim', { method: 'POST', body: '{}' }),
      { ...env, BILLING: billing },
    )
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ path: '/claim', method: 'POST' })
  })

  it('reports an unrouted billing backend without exposing details', async () => {
    const response = await worker.fetch(new Request('https://app.test/api/billing/claim'), env)
    expect(response.status).toBe(503)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    await expect(response.json()).resolves.toEqual({
      error: 'Billing backend is not routed on this hostname',
    })
  })
})
