import { readScopedItem, writeScopedItem } from './localScope'

const KEY = 'kestrel.chart.viewport.v1'
const MAX_BYTES = 200_000

export interface StoredViewport {
  from: number
  to: number
}

interface Store {
  version: 1
  views: Record<string, StoredViewport>
}

function read(): Store {
  try {
    const raw = readScopedItem(KEY)
    if (!raw || raw.length > MAX_BYTES) return { version: 1, views: {} }
    const parsed = JSON.parse(raw) as Partial<Store>
    return parsed?.version === 1 && parsed.views && typeof parsed.views === 'object'
      ? { version: 1, views: parsed.views }
      : { version: 1, views: {} }
  } catch {
    return { version: 1, views: {} }
  }
}

function key(symbol: string, range: string): string {
  return `${symbol}:${range}`
}

export function loadViewport(symbol: string, range: string): StoredViewport | null {
  const view = read().views[key(symbol, range)]
  return view && Number.isFinite(view.from) && Number.isFinite(view.to) && view.to > view.from
    ? view
    : null
}

export function saveViewport(symbol: string, range: string, view: StoredViewport): boolean {
  if (!Number.isFinite(view.from) || !Number.isFinite(view.to) || view.to <= view.from) return false
  try {
    const store = read()
    store.views[key(symbol, range)] = { from: view.from, to: view.to }
    const next = JSON.stringify(store)
    if (next.length > MAX_BYTES) return false
    return writeScopedItem(KEY, next)
  } catch {
    return false
  }
}
