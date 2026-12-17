import type { DrawingsDocument } from '@luxalgo/vela'

import { readScopedItem, writeScopedItem } from './localScope'

const KEY = 'kestrel.chart.drawings.v1'
const MAX_BYTES = 500_000

interface StoredDrawings {
  version: 1
  symbols: Record<string, DrawingsDocument>
}

function emptyStore(): StoredDrawings {
  return { version: 1, symbols: {} }
}

function readStore(): StoredDrawings {
  let raw: string | null
  try {
    raw = readScopedItem(KEY)
  } catch {
    return emptyStore()
  }
  if (!raw || raw.length > MAX_BYTES) return emptyStore()
  try {
    const parsed = JSON.parse(raw) as Partial<StoredDrawings>
    if (parsed?.version !== 1 || !parsed.symbols || typeof parsed.symbols !== 'object') {
      return emptyStore()
    }
    return { version: 1, symbols: parsed.symbols as Record<string, DrawingsDocument> }
  } catch {
    return emptyStore()
  }
}

/** Drawings are stored per symbol so switching instruments never mixes them. */
export function loadChartDrawings(symbol: string): DrawingsDocument | null {
  const doc = readStore().symbols[symbol]
  return doc && doc.version === 1 && Array.isArray(doc.drawings) ? doc : null
}

export function saveChartDrawings(symbol: string, doc: DrawingsDocument): boolean {
  try {
    const store = readStore()
    store.symbols[symbol] = doc
    const next = JSON.stringify(store)
    if (next.length > MAX_BYTES) return false
    return writeScopedItem(KEY, next)
  } catch {
    return false
  }
}

export function clearChartDrawings(symbol: string): void {
  try {
    const store = readStore()
    delete store.symbols[symbol]
    writeScopedItem(KEY, JSON.stringify(store))
  } catch {
    // drawings are a convenience; a full or blocked store must not break the chart
  }
}
