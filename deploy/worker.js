// Checkout iframes can navigate to issuer/3-D Secure pages after they load, so
// frame-src permits HTTPS while scripts stay allowlisted to the two providers.
const SECURITY_HEADERS = {
  'content-security-policy':
    "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self' https://*.paddle.com https://*.paystack.co; script-src 'self' https://cdn.paddle.com https://*.paddle.com https://js.paystack.co https://*.paystack.co; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self' https: wss: http://localhost:* http://127.0.0.1:* http://[::1]:*; frame-src 'self' https:; worker-src 'self' blob:; manifest-src 'self'",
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

async function nyseProxy(request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 })
  }
  const requestUrl = new URL(request.url)
  const symbol = (requestUrl.searchParams.get('symbol') || '').trim().toUpperCase()
  if (!/^[A-Z][A-Z0-9.-]{0,9}$/.test(symbol)) {
    return Response.json({ error: 'Unsupported NYSE symbol' }, { status: 400 })
  }
  let upstream
  try {
    upstream = await fetch(`https://www.nyse.com/api/quotes?symbol=${encodeURIComponent(symbol)}`, {
      headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0' },
      cf: { cacheTtl: 20, cacheEverything: true },
    })
  } catch {
    return Response.json({ error: 'NYSE provider unavailable' }, { status: 502 })
  }
  const headers = {
    'content-type': upstream.headers.get('content-type') ?? 'application/json',
    'cache-control': 'public, max-age=20',
    'access-control-allow-origin': '*',
  }
  if (requestUrl.searchParams.get('compact') === '1') {
    const text = await upstream.text()
    try {
      const raw = JSON.parse(text)
      const history = raw?.quoteHistory?.historyList
      return new Response(
        JSON.stringify({
          quote: raw?.quote,
          quoteHistory: Array.isArray(history)
            ? { historyList: history.slice(-2) }
            : raw?.quoteHistory,
        }),
        { status: upstream.status, headers },
      )
    } catch {
      return new Response(text, { status: upstream.status, headers })
    }
  }
  return new Response(upstream.body, { status: upstream.status, headers })
}

async function feedProxy(request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 })
  }
  const requestUrl = new URL(request.url)
  const provider = requestUrl.searchParams.get('provider') || ''
  let upstream = ''
  if (provider === 'nasdaq') {
    upstream =
      'https://api.nasdaq.com/api/screener/stocks?tableonly=true&limit=10000&offset=0&exchange=nyse'
  } else if (provider === 'kraken') {
    const kind = requestUrl.searchParams.get('kind') || 'pairs'
    if (kind === 'pairs') {
      upstream = 'https://api.kraken.com/0/public/AssetPairs'
    } else if (kind === 'ticker') {
      const pairs = requestUrl.searchParams.get('pairs') || ''
      if (!/^[A-Z0-9,.]{1,4000}$/.test(pairs)) {
        return Response.json({ error: 'Unsupported Kraken pairs' }, { status: 400 })
      }
      upstream = `https://api.kraken.com/0/public/Ticker?pair=${pairs}`
    }
  }
  if (!upstream) {
    return Response.json({ error: 'Unsupported feed provider' }, { status: 400 })
  }
  let response
  try {
    response = await fetch(upstream, {
      headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0' },
      cf: { cacheTtl: 30, cacheEverything: true },
    })
  } catch {
    return Response.json({ error: 'Feed directory unavailable' }, { status: 502 })
  }
  return new Response(response.body, {
    status: response.status,
    headers: {
      'content-type': response.headers.get('content-type') ?? 'application/json',
      'cache-control': 'public, max-age=30',
      'access-control-allow-origin': '*',
    },
  })
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname === '/api/feed') {
      return feedProxy(request)
    }
    if (url.pathname === '/api/history') {
      return historyProxy(request)
    }
    if (url.pathname === '/api/nyse') {
      return nyseProxy(request)
    }
    if (url.pathname === '/api/health') {
      return new Response(JSON.stringify({ status: 'ok', service: 'kestrel' }), {
        status: 200,
        headers: {
          ...SECURITY_HEADERS,
          'content-type': 'application/json',
          'cache-control': 'no-store',
        },
      })
    }
    const response = await env.ASSETS.fetch(request)
    const secured = new Response(response.body, response)
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      secured.headers.set(name, value)
    }
    return secured
  },
}
