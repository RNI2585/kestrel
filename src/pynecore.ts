import type { OHLCV } from '@luxalgo/vela'

export interface PynecoreStrategy {
  id: string
  name: string
  description: string
  inputs: Record<string, string | number | boolean>
}

export interface PynecoreTrade {
  entryTime: number
  exitTime: number
  side: 'long' | 'short'
  qty: number
  entryPrice: number
  exitPrice: number
  profit: number
  profitPct: number
  commission: number
  maxDrawdown: number
  entryComment: string
  exitComment: string
}

export interface PynecoreMetrics {
  trades: number
  wins: number
  losses: number
  winRatePct: number | null
  grossProfit: number
  grossLoss: number
  netProfit: number
  profitFactor: number | null
  maxDrawdown: number
  initialCapital: number
  finalEquity: number
  returnPct: number | null
}

export interface PynecoreResult {
  ok: true
  strategy: string
  name: string
  symbol: string
  timeframe: string
  bars: number
  inputs: Record<string, string | number | boolean>
  settings: Record<string, string | number | boolean>
  metrics: PynecoreMetrics
  trades: PynecoreTrade[]
}

export function pynecoreUrl(): string {
  return (import.meta.env.VITE_PYNECORE_URL?.trim() || 'http://127.0.0.1:8765').replace(/\/$/, '')
}

async function request<T>(path: string, init: RequestInit = {}, timeoutMs = 30_000): Promise<T> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  const forwardAbort = () => controller.abort()
  init.signal?.addEventListener('abort', forwardAbort, { once: true })
  try {
    const response = await fetch(`${pynecoreUrl()}${path}`, {
      ...init,
      signal: controller.signal,
      headers: { accept: 'application/json', ...init.headers },
    })
    const body = (await response.json().catch(() => null)) as
      (T & { ok?: boolean; error?: string }) | null
    if (!response.ok || !body || body.ok === false) {
      throw new Error(body?.error || `PyneCore sidecar returned ${response.status}`)
    }
    return body as T
  } catch (error) {
    if (controller.signal.aborted && !init.signal?.aborted) {
      const timeout = new Error('PyneCore sidecar timed out') as Error & { cause?: unknown }
      timeout.cause = error
      throw timeout
    }
    throw error
  } finally {
    window.clearTimeout(timer)
    init.signal?.removeEventListener('abort', forwardAbort)
  }
}

export async function fetchPynecoreHealth(signal?: AbortSignal): Promise<{ strategies: number }> {
  return request<{ ok: true; strategies: number }>('/health', { signal }, 4_000)
}

export async function fetchPynecoreStrategies(signal?: AbortSignal): Promise<PynecoreStrategy[]> {
  const body = await request<{ ok: true; strategies: PynecoreStrategy[] }>(
    '/strategies',
    { signal },
    4_000,
  )
  return body.strategies
}

export async function runPynecoreStrategy(opts: {
  strategy: string
  symbol: string
  timeframe?: string
  bars: OHLCV[]
  inputs?: Record<string, string | number | boolean>
  signal?: AbortSignal
}): Promise<PynecoreResult> {
  return request<PynecoreResult>(
    '/run',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        strategy: opts.strategy,
        symbol: opts.symbol,
        timeframe: opts.timeframe ?? '1D',
        bars: opts.bars.map((bar) => ({
          time: bar.time,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume ?? 0,
        })),
        inputs: opts.inputs,
      }),
      signal: opts.signal,
    },
    45_000,
  )
}
