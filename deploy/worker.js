const SECURITY_HEADERS = {
  'content-security-policy':
    "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self' https: wss: http://localhost:* http://127.0.0.1:* http://[::1]:*; manifest-src 'self'",
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
}

const HISTORY_HOSTS = new Set(['query1.finance.yahoo.com', 'query2.finance.yahoo.com'])

async function historyProxy(request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 })
  }
  const requestUrl = new URL(request.url)
  const target = requestUrl.searchParams.get('url')
  let upstreamUrl = null
  try {
    upstreamUrl = target ? new URL(target) : null
  } catch {
    upstreamUrl = null
  }
  if (
    !upstreamUrl ||
    upstreamUrl.protocol !== 'https:' ||
    !HISTORY_HOSTS.has(upstreamUrl.hostname)
  ) {
    return Response.json({ error: 'Unsupported history URL' }, { status: 400 })
  }
  const upstream = await fetch(upstreamUrl, {
    headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0' },
    cf: { cacheTtl: 30, cacheEverything: true },
  })
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      'content-type': upstream.headers.get('content-type') ?? 'application/json',
      'cache-control': 'public, max-age=30',
      'access-control-allow-origin': '*',
    },
  })
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname === '/api/history') {
      return historyProxy(request)
    }
    const response = await env.ASSETS.fetch(request)
    const secured = new Response(response.body, response)
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      secured.headers.set(name, value)
    }
    return secured
  },
}
