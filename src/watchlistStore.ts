import { readScopedItem, writeScopedItem } from './localScope'
/** User-added US stock symbols, kept small and validated on every read. */
export interface SavedStock {
  symbol: string
  name: string
}

const KEY = 'kestrel.stocks.v1'
const FAVORITES_KEY = 'kestrel.favorites.v1'
const MAX_STOCKS = 24
const MAX_FAVORITES = 200
const SYMBOL = /^[A-Z][A-Z0-9.-]{0,11}$/

function isSavedStock(value: unknown): value is SavedStock {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return (
    typeof item.symbol === 'string' &&
    /^[A-Z]{1,6}$/.test(item.symbol) &&
    typeof item.name === 'string' &&
    item.name.length > 0 &&
    item.name.length <= 80
  )
}

export function parseExtraStocks(parsed: unknown): SavedStock[] {
  if (!Array.isArray(parsed)) return []
  return parsed.filter(isSavedStock).slice(0, MAX_STOCKS)
}

export function loadExtraStocks(): SavedStock[] {
  const raw = readScopedItem(KEY)
  if (!raw) return []
  try {
    return parseExtraStocks(JSON.parse(raw))
  } catch {
    return []
  }
}

export function saveExtraStocks(stocks: SavedStock[]): boolean {
  try {
    return writeScopedItem(KEY, JSON.stringify(stocks.slice(0, MAX_STOCKS)))
  } catch {
    return false
  }
}

export function parseFavorites(parsed: unknown): string[] {
  if (!Array.isArray(parsed)) return []
  return [
    ...new Set(
      parsed.filter((item): item is string => typeof item === 'string' && SYMBOL.test(item)),
    ),
  ].slice(0, MAX_FAVORITES)
}

export function loadFavorites(): string[] {
  const raw = readScopedItem(FAVORITES_KEY)
  if (!raw) return []
  try {
    return parseFavorites(JSON.parse(raw))
  } catch {
    return []
  }
}

export function saveFavorites(symbols: string[]): boolean {
  try {
    const clean = [...new Set(symbols.filter((symbol) => SYMBOL.test(symbol)))].slice(
      0,
      MAX_FAVORITES,
    )
    return writeScopedItem(FAVORITES_KEY, JSON.stringify(clean))
  } catch {
    return false
  }
}

export function toggleFavorite(symbols: string[], symbol: string): string[] {
  if (!SYMBOL.test(symbol)) return symbols
  return symbols.includes(symbol)
    ? symbols.filter((item) => item !== symbol)
    : [symbol, ...symbols].slice(0, MAX_FAVORITES)
}
