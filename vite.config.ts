import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// Hosts allowed to reach the dev server, supplied per-run by the environment.
const extraHosts = (process.env.VITE_ALLOWED_HOSTS ?? '')
  .split(',')
  .map((host) => host.trim())
  .filter(Boolean)

let devOptionsAuth: { cookie: string; crumb: string; at: number } | null = null

async function fetchDevYahooOptions(symbol: string, expiry: string): Promise<Response> {
  if (!devOptionsAuth || Date.now() - devOptionsAuth.at > 30 * 60_000) {
    const cookieResponse = await fetch('https://fc.yahoo.com', {
      headers: { accept: 'text/html', 'user-agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(10_000),
    })
    const cookie = (cookieResponse.headers.get('set-cookie') ?? '').match(/A3=[^;]+/)?.[0]
    if (!cookie) throw new Error('Yahoo cookie missing')
    const crumbResponse = await fetch('https://query1.finance.yahoo.com/v1/test/getcrumb', {
      headers: { accept: 'text/plain', cookie, 'user-agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(10_000),
    })
    const crumb = (await crumbResponse.text()).trim()
    if (!/^[A-Za-z0-9_-]{4,40}$/.test(crumb)) throw new Error('Yahoo crumb missing')
    devOptionsAuth = { cookie, crumb, at: Date.now() }
  }
  const target = new URL(`https://query2.finance.yahoo.com/v7/finance/options/${symbol}`)
  target.searchParams.set('crumb', devOptionsAuth.crumb)
  if (expiry) target.searchParams.set('date', expiry)
  return fetch(target, {
    headers: {
      accept: 'application/json',
      cookie: devOptionsAuth.cookie,
      'user-agent': 'Mozilla/5.0',
    },
    signal: AbortSignal.timeout(10_000),
  })
}

const HISTORY_HOSTS = new Set(['query1.finance.yahoo.com', 'query2.finance.yahoo.com'])

/**
 * Dev and preview only. Production deployments serve /api/history from the
 * Cloudflare Worker in deploy/worker.js.
 */
function historyProxy(): Plugin {
  const middleware = async (req: any, res: any, next: () => void) => {
    const requestUrl = new URL(req.url ?? '', 'http://localhost')
    if (requestUrl.pathname === '/api/options') {
      const symbol = requestUrl.searchParams.get('symbol')?.trim().toUpperCase() ?? ''
      const expiry = requestUrl.searchParams.get('expiry')?.trim() ?? ''
      if (!/^[A-Z][A-Z0-9.-]{0,9}$/.test(symbol) || (expiry && !/^\d{9,12}$/.test(expiry))) {
        res.statusCode = 400
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify({ error: 'Unsupported options request' }))
        return
      }
      try {
        let upstream = await fetchDevYahooOptions(symbol, expiry)
        if (upstream.status === 401) {
          devOptionsAuth = null
          upstream = await fetchDevYahooOptions(symbol, expiry)
        }
        const body = Buffer.from(await upstream.arrayBuffer())
        res.statusCode = upstream.status
        res.setHeader('content-type', upstream.headers.get('content-type') ?? 'application/json')
        res.setHeader('cache-control', 'public, max-age=30')
        res.end(body)
      } catch {
        res.statusCode = 502
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify({ error: 'Options provider unavailable' }))
      }
      return
    }
    if (requestUrl.pathname === '/api/nyse') {
      const symbol = requestUrl.searchParams.get('symbol')?.trim().toUpperCase() ?? ''
      if (!/^[A-Z][A-Z0-9.-]{0,9}$/.test(symbol)) {
        res.statusCode = 400
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify({ error: 'Unsupported NYSE symbol' }))
        return
      }
      try {
        const upstream = await fetch(
          `https://www.nyse.com/api/quotes?symbol=${encodeURIComponent(symbol)}`,
          { headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0' } },
        )
        const text = await upstream.text()
        let body = text
        if (requestUrl.searchParams.get('compact') === '1') {
          try {
            const raw = JSON.parse(text) as {
              quote?: unknown
              quoteHistory?: { historyList?: unknown[] }
            }
            const history = raw.quoteHistory?.historyList
            body = JSON.stringify({
              quote: raw.quote,
              quoteHistory: Array.isArray(history)
                ? { historyList: history.slice(-2) }
                : raw.quoteHistory,
            })
          } catch {
            // A malformed upstream body is passed through so the client sees the failure.
          }
        }
        res.statusCode = upstream.status
        res.setHeader('content-type', upstream.headers.get('content-type') ?? 'application/json')
        res.setHeader('cache-control', 'public, max-age=20')
        res.end(body)
      } catch {
        res.statusCode = 502
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify({ error: 'NYSE provider unavailable' }))
      }
      return
    }
    if (requestUrl.pathname === '/api/feed') {
      const provider = requestUrl.searchParams.get('provider') ?? ''
      let upstream = ''
      if (provider === 'nasdaq') {
        upstream =
          'https://api.nasdaq.com/api/screener/stocks?tableonly=true&limit=10000&offset=0&exchange=nyse'
      } else if (provider === 'kraken') {
        const kind = requestUrl.searchParams.get('kind') ?? 'pairs'
        if (kind === 'pairs') {
          upstream = 'https://api.kraken.com/0/public/AssetPairs'
        } else if (kind === 'ticker') {
          const pairs = requestUrl.searchParams.get('pairs') ?? ''
          if (!/^[A-Z0-9,.]{1,4000}$/.test(pairs)) {
            res.statusCode = 400
            res.setHeader('content-type', 'application/json')
            res.end(JSON.stringify({ error: 'Unsupported Kraken pairs' }))
            return
          }
          upstream = `https://api.kraken.com/0/public/Ticker?pair=${pairs}`
        }
      }
      if (!upstream) {
        res.statusCode = 400
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify({ error: 'Unsupported feed provider' }))
        return
      }
      try {
        const response = await fetch(upstream, {
          headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0' },
        })
        const body = Buffer.from(await response.arrayBuffer())
        res.statusCode = response.status
        res.setHeader('content-type', response.headers.get('content-type') ?? 'application/json')
        res.setHeader('cache-control', 'public, max-age=30')
        res.end(body)
      } catch {
        res.statusCode = 502
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify({ error: 'Feed directory unavailable' }))
      }
      return
    }
    if (requestUrl.pathname !== '/api/history') {
      next()
      return
    }
    const target = requestUrl.searchParams.get('url')
    let upstreamUrl: URL | null = null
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
      res.statusCode = 400
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ error: 'Unsupported history URL' }))
      return
    }
    try {
      const upstream = await fetch(upstreamUrl, {
        headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0' },
      })
      const body = Buffer.from(await upstream.arrayBuffer())
      res.statusCode = upstream.status
      res.setHeader('content-type', upstream.headers.get('content-type') ?? 'application/json')
      res.setHeader('cache-control', 'public, max-age=30')
      res.end(body)
    } catch {
      res.statusCode = 502
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ error: 'History provider unavailable' }))
    }
  }
  return {
    name: 'kestrel-history-proxy',
    configureServer(server) {
      server.middlewares.use(middleware)
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware)
    },
  }
}

export default defineConfig({
  appType: 'mpa',
  plugins: [react(), historyProxy()],
  server: extraHosts.length > 0 ? { allowedHosts: extraHosts } : {},
  preview: extraHosts.length > 0 ? { allowedHosts: extraHosts } : {},
  build: {
    // Vela is a large canvas charting engine and is deliberately lazy-loaded.
    // Keeping it in its own named chunk makes that boundary visible and avoids
    // re-downloading it when only application code changes.
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      output: {
        manualChunks: { vela: ['@luxalgo/vela'] },
      },
    },
  },
})
