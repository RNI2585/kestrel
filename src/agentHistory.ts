import type { ProposalReview } from './agents'
import type { Instrument } from './market'
import { readScopedItem, writeScopedItem } from './localScope'
import type { Proposal } from './settings'

export type AgentOutcome = 'pending' | 'filled' | 'win' | 'loss' | 'blocked' | 'skipped' | 'expired'

export interface AgentHistoryRecord {
  /** The proposal id, so a fill can settle the exact review. */
  id: string
  ts: number
  symbol: string
  side: 'buy' | 'sell'
  strategy?: string
  /** The market regime when the setup was reviewed. */
  regime?: string
  entry: number
  qty: number
  stopLoss?: number
  takeProfit?: number
  reviews: ProposalReview[]
  outcome: AgentOutcome
  settledAt?: number
  fillPrice?: number
  movePct?: number
  /** Set when the position is actually closed, not just marked to market. */
  exitPrice?: number
  exitAt?: number
  realizedPnl?: number
  exitReason?: string
}

export interface AgentPerformance {
  agentId: string
  agentName: string
  role: string
  total: number
  approve: number
  revise: number
  reject: number
  filled: number
  wins: number
  losses: number
  /** Wins divided by resolved wins plus losses; null until there is a result. */
  hitRate: number | null
}

const HISTORY_KEY = 'kestrel.agent-history.v1'
const MAX_RECORDS = 600
const RESOLVE_AFTER_MS = 60_000

function isReview(value: unknown): value is ProposalReview {
  if (!value || typeof value !== 'object') return false
  const item = value as Partial<ProposalReview>
  return (
    typeof item.agentId === 'string' &&
    typeof item.agentName === 'string' &&
    typeof item.role === 'string' &&
    (item.verdict === 'approve' || item.verdict === 'revise' || item.verdict === 'reject') &&
    typeof item.comment === 'string' &&
    typeof item.createdAt === 'string'
  )
}

function isOutcome(value: unknown): value is AgentOutcome {
  return (
    value === 'pending' ||
    value === 'filled' ||
    value === 'win' ||
    value === 'loss' ||
    value === 'blocked' ||
    value === 'skipped' ||
    value === 'expired'
  )
}

function parseRecord(value: unknown): AgentHistoryRecord | null {
  if (!value || typeof value !== 'object') return null
  const item = value as Partial<AgentHistoryRecord>
  if (
    typeof item.id !== 'string' ||
    typeof item.ts !== 'number' ||
    !Number.isFinite(item.ts) ||
    typeof item.symbol !== 'string' ||
    (item.side !== 'buy' && item.side !== 'sell') ||
    typeof item.entry !== 'number' ||
    !Number.isFinite(item.entry) ||
    typeof item.qty !== 'number' ||
    !Number.isFinite(item.qty) ||
    !Array.isArray(item.reviews) ||
    !item.reviews.every(isReview) ||
    !isOutcome(item.outcome)
  ) {
    return null
  }
  return {
    id: item.id.slice(0, 120),
    ts: item.ts,
    symbol: item.symbol.slice(0, 30),
    side: item.side,
    ...(typeof item.strategy === 'string' ? { strategy: item.strategy.slice(0, 40) } : {}),
    ...(typeof item.regime === 'string' ? { regime: item.regime.slice(0, 40) } : {}),
    entry: item.entry,
    qty: item.qty,
    ...(typeof item.stopLoss === 'number' ? { stopLoss: item.stopLoss } : {}),
    ...(typeof item.takeProfit === 'number' ? { takeProfit: item.takeProfit } : {}),
    reviews: item.reviews.slice(0, 5),
    outcome: item.outcome,
    ...(typeof item.settledAt === 'number' ? { settledAt: item.settledAt } : {}),
    ...(typeof item.fillPrice === 'number' ? { fillPrice: item.fillPrice } : {}),
    ...(typeof item.movePct === 'number' ? { movePct: item.movePct } : {}),
    ...(typeof item.exitPrice === 'number' ? { exitPrice: item.exitPrice } : {}),
    ...(typeof item.exitAt === 'number' ? { exitAt: item.exitAt } : {}),
    ...(typeof item.realizedPnl === 'number' ? { realizedPnl: item.realizedPnl } : {}),
    ...(typeof item.exitReason === 'string' ? { exitReason: item.exitReason.slice(0, 120) } : {}),
  }
}

export function parseAgentHistory(raw: unknown): AgentHistoryRecord[] {
  if (!Array.isArray(raw)) return []
  const records: AgentHistoryRecord[] = []
  const seen = new Set<string>()
  for (const value of raw) {
    const record = parseRecord(value)
    if (!record || seen.has(record.id)) continue
    seen.add(record.id)
    records.push(record)
    if (records.length >= MAX_RECORDS) break
  }
  return records.sort((a, b) => b.ts - a.ts)
}

export function loadAgentHistory(): AgentHistoryRecord[] {
  try {
    const raw = readScopedItem(HISTORY_KEY)
    return raw ? parseAgentHistory(JSON.parse(raw)) : []
  } catch {
    return []
  }
}

export function saveAgentHistory(records: AgentHistoryRecord[]): boolean {
  return writeScopedItem(HISTORY_KEY, JSON.stringify(records.slice(0, MAX_RECORDS)))
}

/** Records a proposal's five opinions once. */
export function recordAgentOpinion(proposal: Proposal, now = Date.now()): boolean {
  if (!proposal.reviews || proposal.reviews.length === 0) return false
  const records = loadAgentHistory()
  if (records.some((record) => record.id === proposal.id)) return false
  records.unshift({
    id: proposal.id,
    ts: Number.isFinite(proposal.ts) ? proposal.ts : now,
    symbol: proposal.symbol,
    side: proposal.side,
    ...(proposal.strategy ? { strategy: proposal.strategy } : {}),
    ...(proposal.regime ? { regime: proposal.regime } : {}),
    entry: proposal.price,
    qty: Math.abs(proposal.qty),
    ...(proposal.stopLoss ? { stopLoss: proposal.stopLoss } : {}),
    ...(proposal.takeProfit ? { takeProfit: proposal.takeProfit } : {}),
    reviews: proposal.reviews.slice(0, 5),
    outcome: 'pending',
  })
  return saveAgentHistory(records)
}

export function settleAgentOpinion(
  id: string,
  outcome: AgentOutcome,
  details: {
    fillPrice?: number
    now?: number
    exitPrice?: number
    realizedPnl?: number
    exitReason?: string
    movePct?: number
  } = {},
): boolean {
  const records = loadAgentHistory()
  const index = records.findIndex((record) => record.id === id)
  if (index < 0) return false
  const now = details.now ?? Date.now()
  records[index] = {
    ...records[index],
    outcome,
    settledAt: now,
    ...(details.fillPrice && Number.isFinite(details.fillPrice)
      ? { fillPrice: details.fillPrice }
      : {}),
    ...(details.exitPrice && Number.isFinite(details.exitPrice)
      ? { exitPrice: details.exitPrice, exitAt: now }
      : {}),
    ...(typeof details.realizedPnl === 'number' && Number.isFinite(details.realizedPnl)
      ? { realizedPnl: details.realizedPnl }
      : {}),
    ...(typeof details.movePct === 'number' && Number.isFinite(details.movePct)
      ? { movePct: details.movePct }
      : {}),
    ...(details.exitReason ? { exitReason: details.exitReason.slice(0, 120) } : {}),
  }
  return saveAgentHistory(records)
}

/** Resolves the reviewed entry that a closed position belongs to. */
export function settleAgentExit(
  id: string,
  details: { exitPrice: number; realizedPnl?: number; reason?: string; now?: number },
): boolean {
  const records = loadAgentHistory()
  const record = records.find((item) => item.id === id)
  if (!record) return false
  if (record.side !== 'buy') {
    return settleAgentOpinion(id, 'filled', { fillPrice: details.exitPrice, now: details.now })
  }
  const basis = record.fillPrice ?? record.entry
  const move = basis > 0 ? ((details.exitPrice - basis) / basis) * 100 : 0
  return settleAgentOpinion(id, move >= 0 ? 'win' : 'loss', {
    exitPrice: details.exitPrice,
    realizedPnl: details.realizedPnl,
    exitReason: details.reason,
    movePct: move,
    now: details.now,
  })
}

/** Finds the newest open reviewed buy for a symbol after a sell fill. */
export function openReviewForSymbol(symbol: string): AgentHistoryRecord | null {
  return (
    loadAgentHistory().find(
      (record) =>
        record.symbol === symbol &&
        record.side === 'buy' &&
        !record.exitAt &&
        (record.outcome === 'filled' || record.outcome === 'win' || record.outcome === 'loss'),
    ) ?? null
  )
}

/**
 * Turns a filled review into a win or loss once the market has had a minute
 * to move. This is a mark-to-market hit rate, not a claim about a closed P&L.
 */
export function refreshAgentOutcomes(
  records: AgentHistoryRecord[],
  instruments: Instrument[],
  now = Date.now(),
): AgentHistoryRecord[] {
  const prices = new Map(instruments.map((instrument) => [instrument.symbol, instrument.price]))
  let changed = false
  const next = records.map((record) => {
    if (record.outcome === 'pending' && now - record.ts > 24 * 60 * 60_000) {
      changed = true
      return { ...record, outcome: 'expired' as const, settledAt: now }
    }
    if (record.exitAt) return record
    if (record.outcome !== 'filled' || !record.fillPrice || !record.settledAt) return record
    if (now - record.settledAt < RESOLVE_AFTER_MS) return record
    const price = prices.get(record.symbol)
    if (!price || price <= 0) return record
    const rawMove = ((price - record.fillPrice) / record.fillPrice) * 100
    const movePct = record.side === 'buy' ? rawMove : -rawMove
    changed = true
    return {
      ...record,
      outcome: movePct >= 0 ? ('win' as const) : ('loss' as const),
      movePct,
    }
  })
  if (changed) saveAgentHistory(next)
  return next
}

/** Per-agent counts for the accountability panel. */
export function summarizeAgentPerformance(records: AgentHistoryRecord[]): AgentPerformance[] {
  const byAgent = new Map<string, AgentPerformance>()
  for (const record of records) {
    for (const review of record.reviews) {
      const current = byAgent.get(review.agentId) ?? {
        agentId: review.agentId,
        agentName: review.agentName,
        role: review.role,
        total: 0,
        approve: 0,
        revise: 0,
        reject: 0,
        filled: 0,
        wins: 0,
        losses: 0,
        hitRate: null,
      }
      current.total += 1
      current[review.verdict] += 1
      if (record.outcome === 'filled' || record.outcome === 'win' || record.outcome === 'loss') {
        current.filled += 1
      }
      if (record.outcome === 'win') current.wins += 1
      if (record.outcome === 'loss') current.losses += 1
      byAgent.set(review.agentId, current)
    }
  }
  return [...byAgent.values()]
    .map((entry) => ({
      ...entry,
      hitRate: entry.wins + entry.losses > 0 ? entry.wins / (entry.wins + entry.losses) : null,
    }))
    .sort((a, b) => a.agentName.localeCompare(b.agentName))
}
