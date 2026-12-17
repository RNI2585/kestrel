import type { OHLCV } from '@luxalgo/vela'
import type { HistoryResult } from './historicalBars'
import type { Instrument, MarketEngine } from './market'
import { MAX_BOT_BARS, applyVerifiedHistory, validBars } from './verifiedHistory'

const KEY = 'kestrel.verifiedHistory.v1'
const MAX_BYTES = 2_000_000
const MAX_AGE_MS = 12 * 60 * 60 * 1000
/** Keep the newest series; older ones are re-fetched when needed. */
export const MAX_STORED_SERIES = 80

interface StoredEntry {
  source: string
  at: number
  bars: OHLCV[]
}

interface Store {
  version: 1
  entries: Record<string, StoredEntry>
}

function empty(): Store {
  return { version: 1, entries: {} }
}

function read(): Store {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw || raw.length > MAX_BYTES) return empty()
    const parsed = JSON.parse(raw) as Partial<Store>
    if (parsed?.version !== 1 || !parsed.entries || typeof parsed.entries !== 'object') {
      return empty()
    }
    const entries: Record<string, StoredEntry> = Object.create(null)
    for (const [symbol, value] of Object.entries(parsed.entries)) {
      if (!value || typeof value !== 'object') continue
      const source = typeof value.source === 'string' ? value.source : ''
      const at = Number(value.at)
      const bars = Array.isArray(value.bars) ? value.bars : null
      if (!source || !Number.isFinite(at) || at <= 0 || !bars || !validBars(bars)) continue
      entries[symbol] = { source, at, bars: bars.slice(-MAX_BOT_BARS) }
    }
    const newest = Object.entries(entries)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, MAX_STORED_SERIES)
    return { version: 1, entries: Object.fromEntries(newest) }
  } catch {
    return empty()
  }
}

function trim(store: Store): void {
  const entries = Object.entries(store.entries)
  if (entries.length > MAX_STORED_SERIES) {
    entries
      .sort((a, b) => a[1].at - b[1].at)
      .slice(0, entries.length - MAX_STORED_SERIES)
      .forEach(([symbol]) => delete store.entries[symbol])
  }
  let raw = JSON.stringify(store)
  while (raw.length > MAX_BYTES) {
    const oldest = Object.entries(store.entries).sort((a, b) => a[1].at - b[1].at)[0]
    if (!oldest) return
    delete store.entries[oldest[0]]
    raw = JSON.stringify(store)
  }
}

function write(store: Store): boolean {
  try {
    trim(store)
    localStorage.setItem(KEY, JSON.stringify(store))
    return true
  } catch {
    return false
  }
}

/** Persists a validated provider series for the next reload. */
export function saveVerifiedHistory(
  instrument: Instrument,
  result: HistoryResult,
  at = Date.now(),
): boolean {
  if (!validBars(result.bars)) return false
  try {
    const store = read()
    store.entries[instrument.symbol] = {
      source: result.source,
      at,
      bars: result.bars.slice(-MAX_BOT_BARS),
    }
    return write(store)
  } catch {
    return false
  }
}

/** Restores fresh, validated series onto the engine. Returns how many were restored. */
export function restoreVerifiedHistory(engine: MarketEngine, now = Date.now()): number {
  const store = read()
  let restored = 0
  for (const instrument of engine.instruments) {
    if (instrument.historyVerified) continue
    const entry = store.entries[instrument.symbol]
    if (!entry || now - entry.at > MAX_AGE_MS) continue
    if (
      applyVerifiedHistory(
        instrument,
        { bars: entry.bars, source: entry.source, timeframe: '1D' },
        entry.at,
      )
    ) {
      restored += 1
    }
  }
  return restored
}

export function clearVerifiedHistory(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // storage can be unavailable in private or sandboxed contexts
  }
}
