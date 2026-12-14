import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// Hosts allowed to reach the dev server, supplied per-run by the environment.
const extraHosts = (process.env.VITE_ALLOWED_HOSTS ?? '')
  .split(',')
  .map((host) => host.trim())
  .filter(Boolean)

const HISTORY_HOSTS = new Set(['query1.finance.yahoo.com', 'query2.finance.yahoo.com'])

/**
 * Dev and preview only. Production deployments serve /api/history from the
 * Cloudflare Worker in deploy/worker.js.
 */
function historyProxy(): Plugin {
  const middleware = async (req: any, res: any, next: () => void) => {
    const requestUrl = new URL(req.url ?? '', 'http://localhost')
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
