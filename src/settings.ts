import type { MarketRegime, StrategyId } from './bot'
import type { IndicatorReading, OptionContract, PositionSide } from './trade'
import type { ProposalReview } from './agents'
import { clampLimits, DEFAULT_RISK_LIMITS, type RiskLimits } from './risk'
import { clampMandates, DEFAULT_AGENT_MANDATES, type AgentMandates } from './mandates'
import { clearActiveScope, readScopedItem, setActiveScope, writeScopedItem } from './localScope'

export type ProfileProvider = 'password' | 'google' | 'apple' | 'github' | 'guest'
export type ProfileRole = 'admin' | 'trader'

/** The local profile the login screen creates. Nothing leaves the browser. */
export interface Profile {
  name: string
  email: string
  since: number
  /** How this local profile was created. */
  provider?: ProfileProvider
  /** Admin access is local to this browser and its account store. */
  role?: ProfileRole
}

export interface Settings {
  /**
   * When on, the bot only proposes trades and waits for you to approve them.
   * When off it fills in the paper ledger as soon as a signal fires.
   */
  requireApproval: boolean
  /** How far price may drift before a queued proposal is stale, in percent. */
  maxDriftPct: number
  /** The limits that guard an unattended bot. */
  limits: RiskLimits
  /** Tunable thresholds for the five-agent review. */
  mandates: AgentMandates
  /**
   * An SSE bridge that streams quotes for markets with no key-less feed.
   * Empty means provider snapshots where available and the simulated tape elsewhere.
   */
  streamUrl: string
  /**
   * When on, new entries require validated provider bars and a real provider
   * quote. Simulated markets remain visible for research but cannot be traded.
   */
  requireRealData: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  requireApproval: true,
  maxDriftPct: 0.4,
  limits: DEFAULT_RISK_LIMITS,
  mandates: DEFAULT_AGENT_MANDATES,
  streamUrl: '',
  requireRealData: true,
}

const SETTINGS_KEY = 'kestrel.settings.v1'
const PROFILE_KEY = 'kestrel.profile.v1'
/** Keys written before the rename, read once so a saved profile survives it. */
const LEGACY_SETTINGS_KEY = 'meridian.settings.v1'
const LEGACY_PROFILE_KEY = 'meridian.profile.v1'

function read(key: string): unknown {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function readScoped(key: string): unknown {
  try {
    const raw = readScopedItem(key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function parseSettings(stored: unknown): Settings {
  const source = stored && typeof stored === 'object' ? (stored as Partial<Settings>) : {}
  return {
    requireApproval:
      typeof source.requireApproval === 'boolean'
        ? source.requireApproval
        : DEFAULT_SETTINGS.requireApproval,
    maxDriftPct:
      typeof source.maxDriftPct === 'number' && Number.isFinite(source.maxDriftPct)
        ? Math.min(2, Math.max(0.1, source.maxDriftPct))
        : DEFAULT_SETTINGS.maxDriftPct,
    limits: clampLimits(source.limits),
    mandates: clampMandates(source.mandates),
    streamUrl: typeof source.streamUrl === 'string' ? source.streamUrl.trim().slice(0, 400) : '',
    requireRealData:
      typeof source.requireRealData === 'boolean'
        ? source.requireRealData
        : DEFAULT_SETTINGS.requireRealData,
  }
}

export function loadSettings(): Settings {
  return parseSettings(readScoped(SETTINGS_KEY) ?? readScoped(LEGACY_SETTINGS_KEY))
}

export function saveSettings(settings: Settings): void {
  writeScopedItem(SETTINGS_KEY, JSON.stringify(settings))
}

export function loadProfile(): Profile | null {
  const stored = read(PROFILE_KEY) ?? read(LEGACY_PROFILE_KEY)
  if (!stored || typeof stored !== 'object') return null
  const source = stored as Partial<Profile>
  const name = typeof source.name === 'string' ? source.name.trim() : ''
  if (!name) return null
  const providers: ProfileProvider[] = ['password', 'google', 'apple', 'github', 'guest']
  const provider = providers.includes(source.provider as ProfileProvider)
    ? (source.provider as ProfileProvider)
    : undefined
  const role =
    source.role === 'admin' || source.role === 'trader' ? (source.role as ProfileRole) : undefined
  return {
    name: name.slice(0, 40),
    email: typeof source.email === 'string' ? source.email.trim().toLowerCase().slice(0, 120) : '',
    since:
      typeof source.since === 'number' && Number.isFinite(source.since) ? source.since : Date.now(),
    ...(provider ? { provider } : {}),
    ...(role ? { role } : {}),
  }
}

export function saveProfile(profile: Profile): void {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile))
    setActiveScope(profile)
  } catch {
    // the session works without persistence
  }
}

export function clearProfile(): void {
  try {
    localStorage.removeItem(PROFILE_KEY)
    localStorage.removeItem(LEGACY_PROFILE_KEY)
    clearActiveScope()
  } catch {
    // nothing to clear
  }
}

/** A trade the bot wants to place, waiting on the trader's decision. */
export interface Proposal {
  id: string
  ts: number
  symbol: string
  side: 'buy' | 'sell'
  qty: number
  /** Price when the signal fired, kept to detect a faded setup. */
  price: number
  /** Long or short for spot and options; defaults from `side` when omitted. */
  direction?: PositionSide
  /** Contract multiplier, 100 for listed equity options. */
  multiplier?: number
  /** The option contract when this proposal is an option entry. */
  option?: OptionContract
  reason: string
  status: 'pending' | 'accepted' | 'approved' | 'skipped' | 'expired'
  note?: string
  /** The strategy and its indicator readings when the signal fired. */
  strategy?: StrategyId
  /** The market regime the setup was reviewed in. */
  regime?: MarketRegime
  indicators?: IndicatorReading[]
  /** Agent-derived stop and target, stored with the proposal for review. */
  stopLoss?: number
  takeProfit?: number
  /** Reward-to-risk ratio implied by the stop and target. */
  rr?: number
  /** Which tape the auto desk used to build this setup. */
  historySource?: 'verified' | 'simulated'
  /** The five independent desk opinions collected before approval. */
  reviews?: ProposalReview[]
}
