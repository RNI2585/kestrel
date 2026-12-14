import { describe, expect, it } from 'vitest'
// @ts-expect-error the Cloudflare Worker is plain JavaScript with no declarations
import worker from '../../deploy/worker.js'

const env = {
  ASSETS: {
    fetch: async () => new Response('<html>kestrel</html>', { status: 200 }),
  },
}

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
  })
})
