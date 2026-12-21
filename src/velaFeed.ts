import type { DataProvider, OHLCV } from '@luxalgo/vela'

/**
 * A Vela data provider backed by the terminal's in-memory tape. It serves the
 * initial history and pushes the forming bar to the chart on each tick, so live
 * updates do not reload the whole market and reset the user's viewport.
 */
export class KestrelFeed implements DataProvider {
  private readonly bars = new Map<string, OHLCV[]>()
  private readonly listeners = new Map<string, Set<(bar: OHLCV) => void>>()

  setBars(ticker: string, bars: OHLCV[]): void {
    this.bars.set(
      ticker,
      bars.map((bar) => ({ ...bar })),
    )
  }

  getBars(ticker: string): Promise<OHLCV[]> {
    return Promise.resolve((this.bars.get(ticker) ?? []).map((bar) => ({ ...bar })))
  }

  /** True when the supplied series was rescaled (e.g. a live quote anchored the history). */
  needsRebase(ticker: string, first: number): boolean {
    const bars = this.bars.get(ticker)
    if (!bars || bars.length === 0) return true
    if (!Number.isFinite(first) || first <= 0) return false
    return Math.abs(bars[0].close - first) / first > 0.002
  }

  subscribe(ticker: string, _timeframe: string, onBar: (bar: OHLCV) => void): () => void {
    const set = this.listeners.get(ticker) ?? new Set()
    set.add(onBar)
    this.listeners.set(ticker, set)

    const bars = this.bars.get(ticker)
    const last = bars ? bars[bars.length - 1] : undefined
    if (last) onBar({ ...last })

    return () => {
      set.delete(onBar)
      if (set.size === 0) this.listeners.delete(ticker)
    }
  }

  info() {
    return {
      name: 'kestrel',
      displayName: 'RAHADESK paper feed',
      capabilities: { enumerate: false, stream: true, symbolInfo: false },
    }
  }

  /** Apply one live price to the forming bar, rolling to a new bar on the interval. */
  push(ticker: string, price: number, now = Date.now()): OHLCV | null {
    if (!Number.isFinite(price) || price <= 0) return null
    const list = this.bars.get(ticker)
    const last = list ? list[list.length - 1] : undefined
    if (!list || !last) return null

    const previous = list[list.length - 2]
    const interval = previous ? Math.max(1, last.time - previous.time) : 60_000
    const slot = Math.floor(now / interval) * interval
    let next: OHLCV

    if (slot > last.time) {
      next = {
        time: slot,
        open: last.close,
        high: Math.max(last.close, price),
        low: Math.min(last.close, price),
        close: price,
      }
      list.push(next)
      if (list.length > 600) list.shift()
    } else {
      next = {
        ...last,
        high: Math.max(last.high, price),
        low: Math.min(last.low, price),
        close: price,
      }
      list[list.length - 1] = next
    }

    for (const listener of this.listeners.get(ticker) ?? []) listener({ ...next })
    return next
  }
}
