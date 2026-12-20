import type { OHLCV } from '@luxalgo/vela'
import type { HistoryResult } from './historicalBars'
import type { Instrument, MarketEngine } from './market'
import { MAX_BOT_BARS, applyVerifiedHistory, validBars } from './verifiedHistory'

const KEY = 'kestrel.verifiedHistory.v1'
const DB_NAME = 'kestrel.verifiedHistory'
const DB_STORE = 'series'
const DB_VERSION = 1
// localStorage is the synchronous mirror for the first paint. IndexedDB is the
// primary store and is not limited by the ~5 MB localStorage quota.
const MAX_BYTES = 3_500_000
const MAX_AGE_MS = 12 * 60 * 60 * 1000
/** Keep the newest series in the synchronous localStorage mirror. */
export const MAX_STORED_SERIES = 80
/** IndexedDB can hold the wider verified universe without the localStorage cap. */
const MAX_IDB_SERIES = 500

interface StoredEntry {
  source: string
  at: number
  bars: OHLCV[]
}

interface IdbEntry extends StoredEntry {
  symbol: string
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

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined'
}

function openDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null)
  return new Promise((resolve) => {
    let request: IDBOpenDBRequest
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION)
    } catch {
      resolve(null)
      return
    }
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(DB_STORE)) {
        db.createObjectStore(DB_STORE, { keyPath: 'symbol' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => resolve(null)
    request.onblocked = () => resolve(null)
  })
}

function idbAll(): Promise<IdbEntry[]> {
  return openDb().then(
    (db) =>
      new Promise((resolve) => {
        if (!db) {
          resolve([])
          return
        }
        let transaction: IDBTransaction
        try {
          transaction = db.transaction(DB_STORE, 'readonly')
        } catch {
          db.close()
          resolve([])
          return
        }
        const request = transaction.objectStore(DB_STORE).getAll()
        request.onsuccess = () => {
          db.close()
          resolve(Array.isArray(request.result) ? (request.result as IdbEntry[]) : [])
        }
        request.onerror = () => {
          db.close()
          resolve([])
        }
      }),
  )
}

function idbPut(entry: IdbEntry): Promise<void> {
  return openDb().then(
    (db) =>
      new Promise((resolve) => {
        if (!db) {
          resolve()
          return
        }
        let transaction: IDBTransaction
        try {
          transaction = db.transaction(DB_STORE, 'readwrite')
        } catch {
          db.close()
          resolve()
          return
        }
        transaction.oncomplete = () => {
          db.close()
          resolve()
        }
        transaction.onerror = () => {
          db.close()
          resolve()
        }
        transaction.onabort = () => {
          db.close()
          resolve()
        }
        transaction.objectStore(DB_STORE).put(entry)
      }),
  )
}

function idbTrim(): Promise<void> {
  return idbAll().then(async (entries) => {
    if (entries.length <= MAX_IDB_SERIES) return
    const stale = entries.sort((a, b) => a.at - b.at).slice(0, entries.length - MAX_IDB_SERIES)
    const db = await openDb()
    if (!db) return
    const transaction = db.transaction(DB_STORE, 'readwrite')
    const store = transaction.objectStore(DB_STORE)
    for (const entry of stale) store.delete(entry.symbol)
    await new Promise<void>((resolve) => {
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => resolve()
      transaction.onabort = () => resolve()
    })
    db.close()
  })
}

let idbWrites = 0

function persistIdb(entry: IdbEntry): void {
  if (!hasIndexedDb()) return
  idbWrites += 1
  void idbPut(entry)
    .then(() => (idbWrites % 25 === 0 ? idbTrim() : undefined))
    .catch(() => {
      // IndexedDB can be unavailable in private or sandboxed contexts
    })
}

/** Persists a validated provider series for the next reload. */
export function saveVerifiedHistory(
  instrument: Instrument,
  result: HistoryResult,
  at = Date.now(),
): boolean {
  // The store is restored as a daily series; never persist intraday bars.
  if (!validBars(result.bars) || result.timeframe !== '1D') return false
  try {
    const entry: StoredEntry = {
      source: result.source,
      at,
      bars: result.bars.slice(-MAX_BOT_BARS),
    }
    const store = read()
    store.entries[instrument.symbol] = entry
    persistIdb({ symbol: instrument.symbol, ...entry })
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

/**
 * Restores the wider IndexedDB set after the synchronous localStorage mirror.
 * This is what keeps the persisted universe beyond the localStorage cap.
 */
export async function restoreVerifiedHistoryAsync(
  engine: MarketEngine,
  now = Date.now(),
): Promise<number> {
  if (!hasIndexedDb()) return 0
  const entries = await idbAll()
  let restored = 0
  for (const entry of entries) {
    const instrument = engine.get(entry.symbol)
    if (!instrument || instrument.historyVerified) continue
    if (!Number.isFinite(entry.at) || now - entry.at > MAX_AGE_MS) continue
    if (!validBars(entry.bars)) continue
    if (
      applyVerifiedHistory(
        instrument,
        { bars: entry.bars.slice(-MAX_BOT_BARS), source: entry.source, timeframe: '1D' },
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
  if (!hasIndexedDb()) return
  void openDb().then((db) => {
    if (!db) return
    const transaction = db.transaction(DB_STORE, 'readwrite')
    transaction.objectStore(DB_STORE).clear()
    transaction.oncomplete = () => db.close()
    transaction.onerror = () => db.close()
  })
}
