import { ASSET_CLASSES, type AssetClass } from './market'
import {
  BROKER_DEFS,
  PAPER_BROKER_ID,
  defaultConnections,
  paperConnection,
  type BrokerConnection,
} from './brokers'
import {
  OPTION_MULTIPLIER,
  START_CASH,
  optionContractKey,
  optionStrike,
  startingPortfolio,
  type CashFlow,
  type Fill,
  type Holding,
  type OptionHolding,
  type Portfolio,
  type ShortHolding,
  type WorkingOrder,
} from './trade'
import { parseEquity, type EquityPoint } from './timeline'
import { AUDIT_LIMIT, type AuditEvent, type AuditKind } from './audit'
import type { ExitBook, PositionExit } from './exits'
import type { FillMatch } from './match'
import {
  DEFAULT_BOT,
  DEFAULT_RISK,
  PARAM_DEFS,
  STRATEGIES,
  type BotConfig,
  type RiskSettings,
  type StrategyId,
  type StrategyParams,
} from './bot'
import { newDayAnchor, type DayAnchor } from './risk'
import { readScopedItem, scopedStorageKey, writeScopedItem } from './localScope'

/**
 * Everything the desk saves, and the rules for reading it back.
 *
 * The save is deliberately defensive: an account is worth more than any one
 * field in it, so a half-written or older file loses only the parts that
 * cannot be understood. A rolling copy of the previous save sits beside the
 * current one so a browser that loses a write can still be recovered.
 */

export interface StoredState {
  portfolio: Portfolio
  fills: Fill[]
  /** A longer archive behind the trade log, so closed trades survive reloads. */
  history: Fill[]
  bot: BotConfig
  orders: WorkingOrder[]
  /** Equity samples with the moment each was taken, for the session chart. */
  equity: EquityPoint[]
  brokers: BrokerConnection[]
  activeBroker: string
  /** Venue the ticket picks for each asset class. */
  routes: Partial<Record<AssetClass, string>>
  /** The stop and target each open position was taken with. */
  exits: ExitBook
  /** Why the bot did or did not act, newest first. */
  audit: AuditEvent[]
  /** The equity the current trading day opened at, for the daily loss limit. */
  governor: DayAnchor
  /** Deposits and withdrawals, so the equity chart can tell capital from P&L. */
  flows: CashFlow[]
}

export type BackupState = Omit<StoredState, 'brokers'> & {
  brokers: Array<Omit<BrokerConnection, 'key' | 'secret'>>
}

/**
 * Bump when the saved shape changes. Saves without a version are version 1;
 * a save from a newer build is refused rather than half-read.
 */
export const SCHEMA_VERSION = 2

export const DESK_STORAGE_KEY = 'kestrel.terminal.v1'
/** A rolling snapshot, kept so a corrupt or half-written save cannot lose the desk. */
const STORAGE_BACKUP_KEY = 'kestrel.terminal.backup.v1'
/** The key written before the rename, read once so the account survives it. */
const LEGACY_STORAGE_KEY = 'meridian.terminal.v1'
export const MAX_BACKUP_SIZE = 5_000_000
const MAX_SAVE_CHARS = MAX_BACKUP_SIZE

function emptyState(): StoredState {
  return {
    portfolio: startingPortfolio(),
    fills: [],
    history: [],
    bot: DEFAULT_BOT,
    orders: [],
    equity: [],
    brokers: defaultConnections(),
    activeBroker: PAPER_BROKER_ID,
    routes: {},
    exits: {},
    audit: [],
    governor: newDayAnchor(START_CASH, Date.now()),
    flows: [],
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function boundedNumber(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback
}

function parseIndicators(raw: unknown): Fill['indicators'] {
  if (!Array.isArray(raw)) return undefined
  const readings = raw
    .slice(0, 32)
    .filter(
      (item): item is { label: string; value: string } =>
        isRecord(item) &&
        typeof item.label === 'string' &&
        item.label.length <= 100 &&
        typeof item.value === 'string' &&
        item.value.length <= 200,
    )
  return readings
}

function parseFill(raw: unknown): Fill | null {
  if (
    !isRecord(raw) ||
    typeof raw.id !== 'string' ||
    raw.id.length === 0 ||
    raw.id.length > 200 ||
    typeof raw.ts !== 'number' ||
    !Number.isFinite(raw.ts) ||
    typeof raw.symbol !== 'string' ||
    raw.symbol.length === 0 ||
    raw.symbol.length > 32 ||
    (raw.side !== 'buy' && raw.side !== 'sell') ||
    typeof raw.qty !== 'number' ||
    !Number.isFinite(raw.qty) ||
    raw.qty <= 0 ||
    typeof raw.price !== 'number' ||
    !Number.isFinite(raw.price) ||
    raw.price < 0 ||
    (raw.source !== 'bot' && raw.source !== 'manual') ||
    typeof raw.reason !== 'string' ||
    raw.reason.length > 2000
  ) {
    return null
  }
  const fill: Fill = {
    id: raw.id,
    ts: raw.ts,
    symbol: raw.symbol,
    side: raw.side,
    qty: raw.qty,
    price: raw.price,
    source: raw.source,
    reason: raw.reason,
  }
  if (typeof raw.pnl === 'number' && Number.isFinite(raw.pnl)) fill.pnl = raw.pnl
  if (
    typeof raw.proposalId === 'string' &&
    raw.proposalId.length > 0 &&
    raw.proposalId.length <= 120
  ) {
    fill.proposalId = raw.proposalId
  }
  if (typeof raw.stopLoss === 'number' && Number.isFinite(raw.stopLoss) && raw.stopLoss > 0) {
    fill.stopLoss = raw.stopLoss
  }
  if (typeof raw.takeProfit === 'number' && Number.isFinite(raw.takeProfit) && raw.takeProfit > 0) {
    fill.takeProfit = raw.takeProfit
  }
  if (STRATEGIES.some((strategy) => strategy.id === raw.strategy)) {
    fill.strategy = raw.strategy as StrategyId
  }
  if (raw.direction === 'long' || raw.direction === 'short') fill.direction = raw.direction
  if (raw.action === 'open' || raw.action === 'close') fill.action = raw.action
  if (
    isRecord(raw.option) &&
    typeof raw.option.underlying === 'string' &&
    raw.option.underlying.length > 0 &&
    raw.option.underlying.length <= 40 &&
    (raw.option.type === 'call' || raw.option.type === 'put') &&
    typeof raw.option.strike === 'number' &&
    Number.isFinite(raw.option.strike) &&
    raw.option.strike > 0 &&
    typeof raw.option.expiry === 'number' &&
    Number.isFinite(raw.option.expiry) &&
    raw.option.expiry > 0
  ) {
    fill.option = {
      underlying: raw.option.underlying,
      type: raw.option.type,
      strike: raw.option.strike,
      expiry: raw.option.expiry,
    }
  }
  fill.indicators = parseIndicators(raw.indicators)

  const match = raw.match
  if (
    isRecord(match) &&
    STRATEGIES.some((strategy) => strategy.id === match.strategy) &&
    typeof match.name === 'string' &&
    match.name.length <= 100 &&
    typeof match.score === 'number' &&
    Number.isFinite(match.score) &&
    match.score >= 0 &&
    match.score <= 100 &&
    (match.verdict === 'Profitable' ||
      match.verdict === 'Minor loss' ||
      match.verdict === 'Risky') &&
    typeof match.note === 'string' &&
    match.note.length <= 2000
  ) {
    const safeMatch: FillMatch = {
      strategy: match.strategy as StrategyId,
      name: match.name,
      score: match.score,
      verdict: match.verdict,
      note: match.note,
      indicators: parseIndicators(match.indicators),
    }
    fill.match = safeMatch
  }
  return fill
}

function parseFills(raw: unknown, limit: number): Fill[] {
  if (!Array.isArray(raw)) return []
  return raw
    .slice(0, limit)
    .map(parseFill)
    .filter((fill): fill is Fill => fill !== null)
}

function parseOrders(raw: unknown): WorkingOrder[] {
  if (!Array.isArray(raw)) return []
  const orders: WorkingOrder[] = []
  for (const item of raw.slice(0, 40)) {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      item.id.length === 0 ||
      item.id.length > 200 ||
      typeof item.ts !== 'number' ||
      !Number.isFinite(item.ts) ||
      typeof item.symbol !== 'string' ||
      item.symbol.length === 0 ||
      item.symbol.length > 32 ||
      (item.side !== 'buy' && item.side !== 'sell') ||
      typeof item.qty !== 'number' ||
      !Number.isFinite(item.qty) ||
      item.qty <= 0 ||
      typeof item.limit !== 'number' ||
      !Number.isFinite(item.limit) ||
      item.limit <= 0 ||
      (item.status !== 'working' && item.status !== 'filled' && item.status !== 'cancelled') ||
      (item.broker !== undefined &&
        (typeof item.broker !== 'string' || item.broker.length > 100)) ||
      (item.note !== undefined && (typeof item.note !== 'string' || item.note.length > 2000))
    ) {
      continue
    }
    const order: WorkingOrder = {
      id: item.id,
      ts: item.ts,
      symbol: item.symbol,
      side: item.side,
      qty: item.qty,
      limit: item.limit,
      status: item.status,
      broker: typeof item.broker === 'string' ? item.broker : 'Paper ledger',
      note: typeof item.note === 'string' ? item.note : '',
    }
    if (typeof item.stopLoss === 'number' && Number.isFinite(item.stopLoss) && item.stopLoss > 0) {
      order.stopLoss = item.stopLoss
    }
    if (
      typeof item.takeProfit === 'number' &&
      Number.isFinite(item.takeProfit) &&
      item.takeProfit > 0
    ) {
      order.takeProfit = item.takeProfit
    }
    if (STRATEGIES.some((strategy) => strategy.id === item.strategy)) {
      order.strategy = item.strategy as StrategyId
    }
    const indicators = parseIndicators(item.indicators)
    if (indicators) order.indicators = indicators
    if (
      typeof item.proposalId === 'string' &&
      item.proposalId.length > 0 &&
      item.proposalId.length <= 120
    ) {
      order.proposalId = item.proposalId
    }
    if (item.direction === 'short') order.direction = 'short'
    if (
      isRecord(item.option) &&
      typeof item.option.underlying === 'string' &&
      item.option.underlying.length > 0 &&
      item.option.underlying.length <= 40 &&
      (item.option.type === 'call' || item.option.type === 'put') &&
      typeof item.option.strike === 'number' &&
      Number.isFinite(item.option.strike) &&
      item.option.strike > 0 &&
      typeof item.option.expiry === 'number' &&
      Number.isFinite(item.option.expiry) &&
      item.option.expiry > 0
    ) {
      order.option = {
        underlying: item.option.underlying,
        type: item.option.type,
        strike: item.option.strike,
        expiry: item.option.expiry,
      }
    }
    orders.push(order)
  }
  return orders
}

/**
 * Rebuilds the bot config. Saves from before per-strategy exits held one shared
 * set, which is kept with the strategy that was armed at the time.
 */
export function loadBot(raw: unknown): BotConfig {
  const stored = (isRecord(raw) ? raw : {}) as Partial<BotConfig> & Partial<RiskSettings>
  const strategy = STRATEGIES.some((s) => s.id === stored.strategy)
    ? (stored.strategy as StrategyId)
    : DEFAULT_BOT.strategy
  const migratedRisk = stored.riskSizingVersion !== 1

  const riskPrefs: Partial<Record<StrategyId, RiskSettings>> = {}
  const savedPrefs = isRecord(stored.riskPrefs) ? stored.riskPrefs : {}
  if (Object.keys(savedPrefs).length > 0) {
    for (const s of STRATEGIES) {
      const saved = savedPrefs[s.id]
      if (!isRecord(saved)) continue
      const defaults = DEFAULT_RISK[s.id]
      const stopLossPct = boundedNumber(saved.stopLossPct, defaults.stopLossPct, 1, 10)
      const hasSavedRisk = typeof saved.riskPct === 'number' && Number.isFinite(saved.riskPct)
      const previousSizingPct = boundedNumber(saved.riskPct, defaults.riskPct, 1, 10)
      const trailPct =
        typeof saved.trailPct === 'number' &&
        Number.isFinite(saved.trailPct) &&
        saved.trailPct > 0 &&
        saved.trailPct <= 50
          ? saved.trailPct
          : undefined
      riskPrefs[s.id] = {
        riskPct:
          migratedRisk && hasSavedRisk
            ? boundedNumber((previousSizingPct * stopLossPct) / 100, defaults.riskPct, 0.01, 3)
            : boundedNumber(saved.riskPct, defaults.riskPct, 0.01, 3),
        stopLossPct,
        takeProfitPct: boundedNumber(saved.takeProfitPct, defaults.takeProfitPct, 2, 25),
        ...(trailPct ? { trailPct } : {}),
      }
    }
  }
  if (
    !riskPrefs[strategy] &&
    (stored.riskPct !== undefined ||
      stored.stopLossPct !== undefined ||
      stored.takeProfitPct !== undefined ||
      stored.trailPct !== undefined)
  ) {
    const stopLossPct = boundedNumber(stored.stopLossPct, DEFAULT_RISK[strategy].stopLossPct, 1, 10)
    const previousSizingPct = boundedNumber(stored.riskPct, DEFAULT_RISK[strategy].riskPct, 1, 10)
    const hasSavedRisk = typeof stored.riskPct === 'number' && Number.isFinite(stored.riskPct)
    const trailPct =
      typeof stored.trailPct === 'number' &&
      Number.isFinite(stored.trailPct) &&
      stored.trailPct > 0 &&
      stored.trailPct <= 50
        ? stored.trailPct
        : undefined
    riskPrefs[strategy] = {
      ...DEFAULT_RISK[strategy],
      ...(trailPct ? { trailPct } : {}),
      riskPct:
        migratedRisk && hasSavedRisk
          ? boundedNumber(
              (previousSizingPct * stopLossPct) / 100,
              DEFAULT_RISK[strategy].riskPct,
              0.01,
              3,
            )
          : boundedNumber(stored.riskPct, DEFAULT_RISK[strategy].riskPct, 0.01, 3),
      stopLossPct,
      takeProfitPct: boundedNumber(
        stored.takeProfitPct,
        DEFAULT_RISK[strategy].takeProfitPct,
        2,
        25,
      ),
    }
  }

  const params: StrategyParams = {}
  const savedParams = isRecord(stored.params) ? stored.params : {}
  for (const s of STRATEGIES) {
    const values = savedParams[s.id]
    if (!isRecord(values)) continue
    const safe: Record<string, number> = {}
    for (const def of PARAM_DEFS[s.id]) {
      const value = values[def.key]
      if (typeof value === 'number' && Number.isFinite(value)) {
        safe[def.key] = Math.min(def.max, Math.max(def.min, value))
      }
    }
    if (Object.keys(safe).length > 0) params[s.id] = safe
  }

  return {
    ...DEFAULT_BOT,
    running: stored.running === true,
    strategy,
    strategyMode: stored.strategyMode === 'market-fit' ? 'market-fit' : 'fixed',
    maxAllocPct: boundedNumber(stored.maxAllocPct, DEFAULT_BOT.maxAllocPct, 20, 100),
    classes: Array.isArray(stored.classes)
      ? stored.classes.filter((c): c is AssetClass => ASSET_CLASSES.includes(c))
      : DEFAULT_BOT.classes,
    params,
    routeToBroker: stored.routeToBroker === true,
    riskPrefs,
  }
}

function parseFlows(raw: unknown): CashFlow[] {
  if (!Array.isArray(raw)) return []
  const flows: CashFlow[] = []
  for (const entry of raw) {
    if (
      !isRecord(entry) ||
      typeof entry.id !== 'string' ||
      entry.id.length === 0 ||
      entry.id.length > 200 ||
      typeof entry.ts !== 'number' ||
      !Number.isFinite(entry.ts) ||
      typeof entry.amount !== 'number' ||
      !Number.isFinite(entry.amount) ||
      entry.amount === 0 ||
      Math.abs(entry.amount) > 1e12
    ) {
      continue
    }
    flows.push({ id: entry.id, ts: entry.ts, amount: entry.amount })
  }
  return flows.slice(-500)
}

/**
 * Reads a saved terminal, used both for this browser's storage and for a
 * backup file. Returns null when the text is not a usable save.
 */
export function parseState(raw: string | null): StoredState | null {
  if (!raw || raw.length > MAX_SAVE_CHARS) return null
  try {
    const parsed = JSON.parse(raw) as Partial<StoredState> & { version?: unknown }
    if (
      parsed.version !== undefined &&
      (typeof parsed.version !== 'number' ||
        !Number.isInteger(parsed.version) ||
        parsed.version < 1 ||
        parsed.version > SCHEMA_VERSION)
    ) {
      return null
    }
    const portfolio = parsed.portfolio
    if (
      !portfolio ||
      typeof portfolio.cash !== 'number' ||
      !Number.isFinite(portfolio.cash) ||
      portfolio.cash < -1e12 ||
      !portfolio.holdings ||
      typeof portfolio.holdings !== 'object' ||
      Array.isArray(portfolio.holdings)
    ) {
      return null
    }
    const holdings: Record<string, Holding> = Object.create(null)
    for (const [symbol, rawHolding] of Object.entries(portfolio.holdings)) {
      if (
        !rawHolding ||
        typeof rawHolding !== 'object' ||
        typeof rawHolding.qty !== 'number' ||
        !Number.isFinite(rawHolding.qty) ||
        rawHolding.qty <= 0 ||
        typeof rawHolding.avgCost !== 'number' ||
        !Number.isFinite(rawHolding.avgCost) ||
        rawHolding.avgCost <= 0
      ) {
        return null
      }
      holdings[symbol] = { qty: rawHolding.qty, avgCost: rawHolding.avgCost }
    }
    const shorts: Record<string, ShortHolding> = Object.create(null)
    if (
      portfolio.shorts &&
      typeof portfolio.shorts === 'object' &&
      !Array.isArray(portfolio.shorts)
    ) {
      for (const [symbol, rawShort] of Object.entries(portfolio.shorts)) {
        if (
          !rawShort ||
          typeof rawShort !== 'object' ||
          typeof rawShort.qty !== 'number' ||
          !Number.isFinite(rawShort.qty) ||
          rawShort.qty <= 0 ||
          typeof rawShort.avgPrice !== 'number' ||
          !Number.isFinite(rawShort.avgPrice) ||
          rawShort.avgPrice <= 0
        ) {
          continue
        }
        shorts[symbol] = { qty: rawShort.qty, avgPrice: rawShort.avgPrice }
      }
    }
    const options: Record<string, OptionHolding> = Object.create(null)
    if (
      portfolio.options &&
      typeof portfolio.options === 'object' &&
      !Array.isArray(portfolio.options)
    ) {
      for (const rawOption of Object.values(portfolio.options)) {
        if (
          !rawOption ||
          typeof rawOption !== 'object' ||
          typeof rawOption.underlying !== 'string' ||
          rawOption.underlying.length === 0 ||
          rawOption.underlying.length > 40 ||
          (rawOption.type !== 'call' && rawOption.type !== 'put') ||
          typeof rawOption.strike !== 'number' ||
          !Number.isFinite(rawOption.strike) ||
          rawOption.strike <= 0 ||
          typeof rawOption.expiry !== 'number' ||
          !Number.isFinite(rawOption.expiry) ||
          rawOption.expiry <= 0 ||
          typeof rawOption.qty !== 'number' ||
          !Number.isFinite(rawOption.qty) ||
          rawOption.qty <= 0 ||
          typeof rawOption.avgPremium !== 'number' ||
          !Number.isFinite(rawOption.avgPremium) ||
          rawOption.avgPremium < 0 ||
          (rawOption.side !== 'long' && rawOption.side !== 'short')
        ) {
          continue
        }
        const canonicalKey = optionContractKey(rawOption)
        const next: OptionHolding = {
          underlying: rawOption.underlying.trim().toUpperCase(),
          type: rawOption.type,
          strike: optionStrike(rawOption.strike),
          expiry: Math.round(rawOption.expiry),
          qty: rawOption.qty,
          avgPremium: rawOption.avgPremium,
          side: rawOption.side,
        }
        const prior = options[canonicalKey]
        if (!prior) {
          options[canonicalKey] = next
          continue
        }
        if (prior.side === next.side) {
          const qty = prior.qty + next.qty
          options[canonicalKey] = {
            ...next,
            qty,
            avgPremium: (prior.avgPremium * prior.qty + next.avgPremium * next.qty) / qty,
          }
          continue
        }
        const longQty =
          (prior.side === 'long' ? prior.qty : 0) + (next.side === 'long' ? next.qty : 0)
        const shortQty =
          (prior.side === 'short' ? prior.qty : 0) + (next.side === 'short' ? next.qty : 0)
        const net = longQty - shortQty
        if (Math.abs(net) < 1e-9) {
          delete options[canonicalKey]
        } else {
          options[canonicalKey] = {
            ...next,
            side: net > 0 ? 'long' : 'short',
            qty: Math.abs(net),
            avgPremium:
              net > 0
                ? prior.side === 'long'
                  ? prior.avgPremium
                  : next.avgPremium
                : prior.side === 'short'
                  ? prior.avgPremium
                  : next.avgPremium,
          }
        }
      }
    }
    const realized = portfolio.realized ?? 0
    const deposited = portfolio.deposited ?? START_CASH
    if (
      typeof realized !== 'number' ||
      !Number.isFinite(realized) ||
      typeof deposited !== 'number' ||
      !Number.isFinite(deposited) ||
      deposited < 0
    ) {
      return null
    }
    const safePortfolio: Portfolio = {
      ...startingPortfolio(),
      cash: portfolio.cash,
      holdings,
      shorts,
      options,
      realized,
      deposited,
    }
    const brokers: BrokerConnection[] = [paperConnection()]
    const brokerKinds = new Set<string>(['paper'])
    const brokerIds = new Set<string>([PAPER_BROKER_ID])
    if (Array.isArray(parsed.brokers)) {
      for (const rawBroker of parsed.brokers) {
        if (!isRecord(rawBroker)) continue
        const def = BROKER_DEFS.find((candidate) => candidate.kind === rawBroker.kind)
        if (
          !def ||
          def.kind === 'paper' ||
          brokerKinds.has(def.kind) ||
          typeof rawBroker.id !== 'string' ||
          rawBroker.id.length === 0 ||
          rawBroker.id.length > 120 ||
          brokerIds.has(rawBroker.id) ||
          typeof rawBroker.label !== 'string' ||
          rawBroker.label.length > 100 ||
          typeof rawBroker.endpoint !== 'string' ||
          rawBroker.endpoint.length > 2048 ||
          (rawBroker.key !== undefined &&
            (typeof rawBroker.key !== 'string' || rawBroker.key.length > 4096)) ||
          (rawBroker.secret !== undefined &&
            (typeof rawBroker.secret !== 'string' || rawBroker.secret.length > 4096)) ||
          typeof rawBroker.message !== 'string' ||
          rawBroker.message.length > 1000
        ) {
          continue
        }
        const broker: BrokerConnection = {
          id: rawBroker.id,
          kind: def.kind,
          label: rawBroker.label,
          endpoint: rawBroker.endpoint,
          key: '',
          secret: '',
          status: 'error',
          message: 'Keys are not part of a backup — re-enter them',
        }
        if (typeof rawBroker.accountPath === 'string' && rawBroker.accountPath.length <= 512) {
          broker.accountPath = rawBroker.accountPath
        }
        if (typeof rawBroker.orderPath === 'string' && rawBroker.orderPath.length <= 512) {
          broker.orderPath = rawBroker.orderPath
        }
        if (typeof rawBroker.checkedAt === 'number' && Number.isFinite(rawBroker.checkedAt)) {
          broker.checkedAt = rawBroker.checkedAt
        }
        brokers.push(broker)
        brokerKinds.add(def.kind)
        brokerIds.add(broker.id)
      }
    }
    const activeBroker = brokers.some((b) => b.id === parsed.activeBroker)
      ? (parsed.activeBroker as string)
      : PAPER_BROKER_ID
    const routes: Partial<Record<AssetClass, string>> = {}
    const storedRoutes = parsed.routes
    if (isRecord(storedRoutes)) {
      for (const cls of ASSET_CLASSES) {
        const id = (storedRoutes as Record<string, unknown>)[cls]
        if (typeof id === 'string' && brokers.some((b) => b.id === id)) routes[cls] = id
      }
    }
    const exits: ExitBook = {}
    const storedExits = parsed.exits
    if (storedExits && typeof storedExits === 'object') {
      for (const [key, raw] of Object.entries(storedExits as Record<string, unknown>)) {
        const level = isRecord(raw) ? raw : null
        if (
          key.length > 0 &&
          key.length <= 200 &&
          level &&
          typeof level.stopLoss === 'number' &&
          typeof level.takeProfit === 'number' &&
          Number.isFinite(level.stopLoss) &&
          Number.isFinite(level.takeProfit) &&
          level.stopLoss > 0 &&
          level.takeProfit > 0
        ) {
          // A trailing stop may ratchet above the target, so stop < target is
          // not an invariant worth dropping the exit over; exitHit checks the
          // stop first, which keeps the position protected either way.
          const exit: PositionExit = { stopLoss: level.stopLoss, takeProfit: level.takeProfit }
          if (level.side === 'sell' || key.startsWith('short:')) exit.side = 'sell'
          if (
            typeof level.entry === 'number' &&
            Number.isFinite(level.entry) &&
            level.entry > 0 &&
            typeof level.trailPct === 'number' &&
            Number.isFinite(level.trailPct) &&
            level.trailPct > 0 &&
            level.trailPct <= 50
          ) {
            exit.entry = level.entry
            exit.trailPct = level.trailPct
          }
          if (
            typeof level.proposalId === 'string' &&
            level.proposalId.length > 0 &&
            level.proposalId.length <= 120
          ) {
            exit.proposalId = level.proposalId
          }
          exits[key] = exit
        }
      }
    }

    const auditKinds: AuditKind[] = [
      'trade',
      'block',
      'streak',
      'graduation',
      'session',
      'stale',
      'feed',
      'order',
      'halt',
      'resume',
      'alert',
    ]
    const audit = Array.isArray(parsed.audit)
      ? parsed.audit
          .slice(0, AUDIT_LIMIT)
          .filter(
            (event): event is AuditEvent =>
              isRecord(event) &&
              typeof event.id === 'string' &&
              event.id.length <= 200 &&
              typeof event.ts === 'number' &&
              Number.isFinite(event.ts) &&
              typeof event.kind === 'string' &&
              auditKinds.includes(event.kind as AuditKind) &&
              typeof event.detail === 'string' &&
              event.detail.length <= 2000 &&
              (event.subject === undefined ||
                (typeof event.subject === 'string' && event.subject.length <= 100)),
          )
      : []
    const storedGovernor = parsed.governor
    const bookValue =
      Object.values(safePortfolio.holdings).reduce(
        (sum, held) => sum + (held?.qty ?? 0) * (held?.avgCost ?? 0),
        safePortfolio.cash,
      ) -
      Object.values(shorts).reduce((sum, short) => sum + short.qty * short.avgPrice, 0) +
      Object.values(options).reduce(
        (sum, option) =>
          sum +
          (option.side === 'long' ? 1 : -1) * option.qty * option.avgPremium * OPTION_MULTIPLIER,
        0,
      )
    if (!Number.isFinite(bookValue)) return null
    const governor: DayAnchor =
      storedGovernor &&
      typeof storedGovernor.day === 'string' &&
      storedGovernor.day.length <= 16 &&
      typeof storedGovernor.startEquity === 'number' &&
      Number.isFinite(storedGovernor.startEquity) &&
      storedGovernor.startEquity > 0
        ? { day: storedGovernor.day, startEquity: storedGovernor.startEquity }
        : newDayAnchor(bookValue, Date.now())

    return {
      portfolio: safePortfolio,
      fills: parseFills(parsed.fills, 160),
      history: parseFills(parsed.history, 1200),
      bot: loadBot(parsed.bot),
      orders: parseOrders(parsed.orders),
      equity: parseEquity(parsed.equity),
      brokers,
      activeBroker,
      routes,
      exits,
      audit,
      governor,
      flows: parseFlows(parsed.flows),
    }
  } catch {
    return null
  }
}

export function deskStorageKey(): string {
  return scopedStorageKey(DESK_STORAGE_KEY)
}

export function loadState(): StoredState {
  try {
    const stored = readScopedItem(DESK_STORAGE_KEY) ?? readScopedItem(LEGACY_STORAGE_KEY)
    expectedPrimary = stored
    const primary = parseState(stored)
    if (primary) return primary
    const backup = parseState(readScopedItem(STORAGE_BACKUP_KEY))
    if (backup) return backup
  } catch {
    // Storage can be disabled or unavailable; the desk still works in memory.
    expectedPrimary = null
  }
  return emptyState()
}

function brokerWithoutSecrets(broker: BrokerConnection): Omit<BrokerConnection, 'key' | 'secret'> {
  return {
    id: broker.id,
    kind: broker.kind,
    label: broker.label,
    endpoint: broker.endpoint,
    ...(broker.accountPath !== undefined ? { accountPath: broker.accountPath } : {}),
    ...(broker.orderPath !== undefined ? { orderPath: broker.orderPath } : {}),
    status: broker.kind === 'paper' ? broker.status : 'error',
    message:
      broker.kind === 'paper' ? broker.message : 'Keys are not part of a backup — re-enter them',
    ...(broker.checkedAt !== undefined ? { checkedAt: broker.checkedAt } : {}),
  }
}

/** Backups never carry broker keys, so restored venues ask for them again. */
export function withoutSecrets(state: StoredState): BackupState {
  return {
    portfolio: state.portfolio,
    fills: state.fills,
    history: state.history,
    bot: state.bot,
    orders: state.orders,
    equity: state.equity,
    brokers: state.brokers.map(brokerWithoutSecrets),
    activeBroker: state.activeBroker,
    routes: state.routes,
    exits: state.exits,
    audit: state.audit,
    governor: state.governor,
    flows: state.flows,
  }
}

interface SaveCaps {
  fills: number
  history: number
  orders: number
  equity: number
  audit: number
  flows: number
}

const DEFAULT_SAVE_CAPS: SaveCaps = {
  fills: 80,
  history: 1200,
  orders: 40,
  equity: 1200,
  audit: 200,
  flows: 500,
}

/** What actually goes to storage: trimmed, newest-first, no secrets. */
function serialise(state: StoredState, caps: SaveCaps = DEFAULT_SAVE_CAPS): string {
  return JSON.stringify({
    version: SCHEMA_VERSION,
    portfolio: state.portfolio,
    fills: state.fills.slice(0, caps.fills),
    history: state.history.slice(0, caps.history),
    bot: state.bot,
    orders: state.orders.slice(0, caps.orders),
    equity: state.equity.slice(-caps.equity),
    brokers: state.brokers.map(brokerWithoutSecrets),
    activeBroker: state.activeBroker,
    routes: state.routes,
    exits: state.exits,
    audit: state.audit.slice(0, caps.audit),
    governor: state.governor,
    flows: state.flows.slice(-caps.flows),
  })
}

/**
 * Keeps a long archive from producing a document the loader would reject.
 * Older history is the first thing to go; account state and exits are never
 * trimmed.
 */
function serialiseBounded(state: StoredState): string | null {
  const capSets: SaveCaps[] = [
    DEFAULT_SAVE_CAPS,
    { fills: 40, history: 400, orders: 20, equity: 600, audit: 100, flows: 200 },
    { fills: 10, history: 100, orders: 5, equity: 200, audit: 20, flows: 50 },
  ]
  for (const caps of capSets) {
    const next = serialise(state, caps)
    if (next.length <= MAX_SAVE_CHARS) return next
  }
  return null
}

let lastBackupAt = 0
let expectedPrimary: string | null = null
const BACKUP_EVERY_MS = 5 * 60_000

/**
 * Explicitly accepts the current stored snapshot as the base after another tab
 * changed it. The caller then writes this tab's state, overwriting that change.
 */
export function acknowledgeStorageConflict(): void {
  try {
    expectedPrimary = localStorage.getItem(deskStorageKey())
  } catch {
    expectedPrimary = null
  }
}

/**
 * Writes the desk to this browser, keeping a known-good copy of the previous
 * save every few minutes. Storage is a convenience: a browser with it turned
 * off keeps running, just without the account surviving a reload.
 */
export function saveDesk(state: StoredState, now = Date.now()): boolean {
  try {
    const current = localStorage.getItem(deskStorageKey())
    if (current !== expectedPrimary) return false
    if (now - lastBackupAt > BACKUP_EVERY_MS) {
      const previous = current ? parseState(current) : null
      if (previous) {
        writeScopedItem(STORAGE_BACKUP_KEY, serialise(previous))
        lastBackupAt = now
      }
    }
    const next = serialiseBounded(state)
    if (!next) return false
    if (!writeScopedItem(DESK_STORAGE_KEY, next)) return false
    expectedPrimary = next
    return true
  } catch {
    return false
  }
}
