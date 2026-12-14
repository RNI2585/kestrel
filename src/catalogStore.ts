import type { KrakenPair } from './assetCatalog'
import { ASSET_CLASSES, type CatalogAsset } from './market'

/** A local copy of the venue directories so a reload starts with a full desk. */
export interface CatalogCache {
  at: number
  assets: CatalogAsset[]
  sources: { name: string; detail: string }[]
  failed: string[]
  krakenPairs: KrakenPair[]
  stale: boolean
}

const KEY = 'kestrel.catalog.v1'
const TTL_MS = 6 * 60 * 60 * 1000
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
const MAX_ASSETS = 8000
const SYMBOL = /^[A-Z][A-Z0-9.-]{0,11}$/
const PAIR = /^[A-Z0-9.]{1,24}$/

function isAsset(value: unknown): value is CatalogAsset {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return (
    typeof item.symbol === 'string' &&
    SYMBOL.test(item.symbol) &&
    typeof item.name === 'string' &&
    item.name.length > 0 &&
    item.name.length <= 120 &&
    typeof item.cls === 'string' &&
    ASSET_CLASSES.includes(item.cls as CatalogAsset['cls']) &&
    typeof item.price === 'number' &&
    Number.isFinite(item.price) &&
    item.price >= 0 &&
    typeof item.source === 'string' &&
    item.source.length > 0 &&
    (item.rank === undefined || (typeof item.rank === 'number' && Number.isFinite(item.rank)))
  )
}

function isKrakenPair(value: unknown): value is KrakenPair {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return (
    typeof item.symbol === 'string' &&
    SYMBOL.test(item.symbol) &&
    typeof item.pair === 'string' &&
    PAIR.test(item.pair)
  )
}

function isSource(value: unknown): value is { name: string; detail: string } {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return typeof item.name === 'string' && typeof item.detail === 'string'
}

/** Returns a validated cache, or null when it is missing, corrupt or too old. */
export function loadCatalogCache(now = Date.now()): CatalogCache | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as {
      at?: unknown
      assets?: unknown
      sources?: unknown
      failed?: unknown
      krakenPairs?: unknown
    }
    if (typeof parsed.at !== 'number' || !Number.isFinite(parsed.at)) return null
    if (now - parsed.at > MAX_AGE_MS) return null
    if (!Array.isArray(parsed.assets) || !Array.isArray(parsed.krakenPairs)) return null
    const assets = parsed.assets.filter(isAsset).slice(0, MAX_ASSETS)
    if (assets.length === 0) return null
    const failed = Array.isArray(parsed.failed)
      ? parsed.failed.filter((item): item is string => typeof item === 'string')
      : []
    return {
      at: parsed.at,
      assets,
      sources: Array.isArray(parsed.sources) ? parsed.sources.filter(isSource) : [],
      failed,
      krakenPairs: parsed.krakenPairs.filter(isKrakenPair).slice(0, 2000),
      // A partial directory is useful for an instant start, but it must be
      // refreshed on the next load so the failed venue gets another chance.
      stale: now - parsed.at > TTL_MS || failed.length > 0,
    }
  } catch {
    return null
  }
}

export function saveCatalogCache(
  assets: CatalogAsset[],
  sources: { name: string; detail: string }[],
  failed: string[],
  at = Date.now(),
  krakenPairs: KrakenPair[] = [],
): boolean {
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        at,
        assets: assets.slice(0, MAX_ASSETS),
        sources,
        failed,
        krakenPairs: krakenPairs.slice(0, 2000),
      }),
    )
    return true
  } catch {
    return false
  }
}

export function clearCatalogCache(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // storage unavailable
  }
}
