import { ASSET_CLASSES, type AssetClass } from './market'
import { readScopedItem, writeScopedItem } from './localScope'

/** A venue sell that may still be working; the local position stays guarded. */
export interface PendingBrokerExit {
  symbol: string
  at: number
}

/** Risk capacity held for a venue buy whose fill is not confirmed. */
export interface PendingBrokerReservation {
  id: string
  assetClass: AssetClass
  symbol: string
  notional: number
  opensPosition: boolean
  expiresAt: number
  at: number
}

export interface BrokerReconciliationState {
  exits: PendingBrokerExit[]
  reservations: PendingBrokerReservation[]
}

const KEY = 'kestrel.reconciliation.v1'
const MAX_ITEMS = 80
const SYMBOL = /^[A-Z][A-Z0-9.-]{0,15}$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function parseExit(raw: unknown): PendingBrokerExit | null {
  if (!isRecord(raw) || typeof raw.symbol !== 'string' || !SYMBOL.test(raw.symbol)) return null
  return {
    symbol: raw.symbol,
    at: typeof raw.at === 'number' && Number.isFinite(raw.at) ? raw.at : Date.now(),
  }
}

function parseReservation(raw: unknown): PendingBrokerReservation | null {
  if (
    !isRecord(raw) ||
    typeof raw.id !== 'string' ||
    raw.id.length === 0 ||
    raw.id.length > 200 ||
    typeof raw.symbol !== 'string' ||
    !SYMBOL.test(raw.symbol) ||
    !ASSET_CLASSES.includes(raw.assetClass as AssetClass) ||
    typeof raw.notional !== 'number' ||
    !Number.isFinite(raw.notional) ||
    raw.notional <= 0 ||
    typeof raw.opensPosition !== 'boolean' ||
    typeof raw.expiresAt !== 'number' ||
    !Number.isFinite(raw.expiresAt)
  ) {
    return null
  }
  return {
    id: raw.id,
    assetClass: raw.assetClass as AssetClass,
    symbol: raw.symbol,
    notional: raw.notional,
    opensPosition: raw.opensPosition,
    expiresAt: raw.expiresAt,
    at: typeof raw.at === 'number' && Number.isFinite(raw.at) ? raw.at : Date.now(),
  }
}

export function emptyBrokerReconciliation(): BrokerReconciliationState {
  return { exits: [], reservations: [] }
}

export function loadBrokerReconciliation(): BrokerReconciliationState {
  const raw = readScopedItem(KEY)
  if (!raw) return emptyBrokerReconciliation()
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!isRecord(parsed)) return emptyBrokerReconciliation()
    return {
      exits: Array.isArray(parsed.exits)
        ? parsed.exits
            .slice(0, MAX_ITEMS)
            .map(parseExit)
            .filter((entry): entry is PendingBrokerExit => entry !== null)
        : [],
      reservations: Array.isArray(parsed.reservations)
        ? parsed.reservations
            .slice(0, MAX_ITEMS)
            .map(parseReservation)
            .filter((entry): entry is PendingBrokerReservation => entry !== null)
        : [],
    }
  } catch {
    return emptyBrokerReconciliation()
  }
}

export function saveBrokerReconciliation(state: BrokerReconciliationState): void {
  writeScopedItem(
    KEY,
    JSON.stringify({
      exits: state.exits.slice(0, MAX_ITEMS),
      reservations: state.reservations.slice(0, MAX_ITEMS),
    }),
  )
}
