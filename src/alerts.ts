import { readScopedItem, writeScopedItem } from './localScope'
/**
 * Price alerts: a level the trader wants to know about, independent of any
 * position or strategy. They live in their own storage key so a desk backup
 * never carries a stale watch list by accident.
 */

export type AlertDirection = 'above' | 'below'

export interface PriceAlert {
  id: string
  symbol: string
  direction: AlertDirection
  price: number
  createdAt: number
  /** Free text shown beside the level, so a list of levels stays readable. */
  note?: string
  /** Set once the tape crosses the level; a triggered alert stops watching. */
  triggeredAt?: number
  /** While this is in the future the level is watched but not fired. */
  snoozedUntil?: number
}

const ALERTS_KEY = 'kestrel.alerts.v1'
const MAX_ALERTS = 50

let counter = 0

export function newAlert(
  symbol: string,
  direction: AlertDirection,
  price: number,
  note?: string,
): PriceAlert {
  counter = (counter + 1) % 1_000_000
  const alert: PriceAlert = {
    id: `alert-${Date.now().toString(36)}-${counter.toString(36)}`,
    symbol,
    direction,
    price,
    createdAt: Date.now(),
  }
  const trimmed = note?.trim().slice(0, 120)
  if (trimmed) alert.note = trimmed
  return alert
}

/** True when a live price has crossed an armed alert. */
export function alertHit(alert: PriceAlert, price: number): boolean {
  if (alert.triggeredAt) return false
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(alert.price) || alert.price <= 0) {
    return false
  }
  return alert.direction === 'above' ? price >= alert.price : price <= alert.price
}

/**
 * How far the tape still has to move to reach the level, in percent of the
 * live price. Positive is distance left, negative means the level is already
 * through (a snoozed alert, for example). Null without a usable price.
 */
export function alertDistance(alert: PriceAlert, price: number): number | null {
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(alert.price) || alert.price <= 0) {
    return null
  }
  return alert.direction === 'above'
    ? ((alert.price - price) / price) * 100
    : ((price - alert.price) / price) * 100
}

/** Clears the fired state so the level can watch the tape again. */
export function rearmAlert(alert: PriceAlert): PriceAlert {
  const next = { ...alert }
  delete next.triggeredAt
  delete next.snoozedUntil
  return next
}

/** Mutes the alert until `until`; a snoozed alert never fires in the meantime. */
export function snoozeAlert(alert: PriceAlert, until: number): PriceAlert {
  return { ...alert, snoozedUntil: until }
}

/**
 * Marks every alert the current prices have crossed. Returns the new list and
 * the alerts that fired in this pass, so the caller can log and notify once.
 */
export function evaluateAlerts(
  alerts: PriceAlert[],
  prices: Record<string, number>,
  now: number,
): { alerts: PriceAlert[]; triggered: PriceAlert[] } {
  const triggered: PriceAlert[] = []
  const next = alerts.map((alert) => {
    if (alert.snoozedUntil && now < alert.snoozedUntil) return alert
    if (!alertHit(alert, prices[alert.symbol] ?? NaN)) return alert
    const fired = { ...alert, triggeredAt: now }
    delete fired.snoozedUntil
    triggered.push(fired)
    return fired
  })
  return { alerts: triggered.length > 0 ? next : alerts, triggered }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** Validates alert entries from storage or a backup. */
export function parseAlerts(parsed: unknown): PriceAlert[] {
  if (!Array.isArray(parsed)) return []
  const alerts: PriceAlert[] = []
  for (const entry of parsed) {
    if (!isRecord(entry)) continue
    const { id, symbol, direction, price, createdAt, triggeredAt, snoozedUntil, note } = entry
    if (
      typeof id !== 'string' ||
      typeof symbol !== 'string' ||
      symbol.length === 0 ||
      symbol.length > 32 ||
      (direction !== 'above' && direction !== 'below') ||
      typeof price !== 'number' ||
      !Number.isFinite(price) ||
      price <= 0 ||
      typeof createdAt !== 'number' ||
      !Number.isFinite(createdAt)
    ) {
      continue
    }
    const alert: PriceAlert = { id, symbol, direction, price, createdAt }
    if (typeof triggeredAt === 'number' && Number.isFinite(triggeredAt)) {
      alert.triggeredAt = triggeredAt
    }
    if (typeof snoozedUntil === 'number' && Number.isFinite(snoozedUntil)) {
      alert.snoozedUntil = snoozedUntil
    }
    if (typeof note === 'string' && note.trim().length > 0) {
      alert.note = note.trim().slice(0, 120)
    }
    alerts.push(alert)
    if (alerts.length >= MAX_ALERTS) break
  }
  return alerts
}

/** Reads a saved watch list, dropping anything that cannot be trusted. */
export function loadAlerts(): PriceAlert[] {
  const raw = readScopedItem(ALERTS_KEY)
  if (!raw) return []
  try {
    return parseAlerts(JSON.parse(raw))
  } catch {
    return []
  }
}

export function saveAlerts(alerts: PriceAlert[]): void {
  try {
    writeScopedItem(ALERTS_KEY, JSON.stringify(alerts.slice(0, MAX_ALERTS)))
  } catch {
    // alerts are a convenience; they stay in memory without storage
  }
}
