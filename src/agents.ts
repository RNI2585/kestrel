import { pipSize, type Instrument } from './market'
import { DEFAULT_AGENT_MANDATES, type AgentMandates } from './mandates'
import type { SentimentSnapshot } from './sentiment'
import type { Proposal } from './settings'
import type { Portfolio } from './trade'
import {
  STRATEGIES,
  defaultParams,
  indicatorReadings,
  marketCondition,
  riskFor,
  signalFor,
  sizeForStopRisk,
  tradesClass,
  type BotConfig,
  type MarketRegime,
  type RiskSettings,
  type StrategyId,
} from './bot'
import { runBacktest } from './backtest'
import { scanMarkets, type ScanRow } from './scan'
import { quoteTimestamp } from './session'

export type ReviewVerdict = 'approve' | 'revise' | 'reject'

/** The five independent desks that must review a proposal before execution. */
export interface AgentDef {
  id: string
  name: string
  role: string
  tagline: string
  lens: string
  accent: string
}

export const AGENTS: AgentDef[] = [
  {
    id: 'atlas',
    name: 'ATLAS',
    role: 'Research',
    tagline: 'The Researcher',
    lens: 'Checks the thesis against the tape and the instrument universe.',
    accent: '#22d3ee',
  },
  {
    id: 'volt',
    name: 'VOLT',
    role: 'Trade design',
    tagline: 'The Designer',
    lens: 'Checks entry, stop, target geometry and sizing coherence.',
    accent: '#a78bfa',
  },
  {
    id: 'delta',
    name: 'DELTA',
    role: 'Risk',
    tagline: 'The Risk Manager',
    lens: 'Stress-tests stop integrity, concentration and the desk budget.',
    accent: '#fb7185',
  },
  {
    id: 'taurus',
    name: 'TAURUS',
    role: 'Sentiment',
    tagline: 'The Psychologist',
    lens: 'Reads crowd positioning and whether the entry is late or early.',
    accent: '#fbbf24',
  },
  {
    id: 'meridian',
    name: 'MERIDIAN',
    role: 'Execution',
    tagline: 'The Executor',
    lens: 'Checks whether the order can be routed cleanly and tracked.',
    accent: '#34d399',
  },
]

export interface StrategyCandidate {
  strategy: StrategyId
  name: string
  dir: -1 | 0 | 1
  regime: MarketRegime
  signal: string
  backtestPct: number
  trades: number
  score: number
  /** Set when the candidate came from a universe scan rather than one market. */
  symbol?: string
}

const TREND_STRATEGIES: StrategyId[] = ['ict', 'momentum', 'breakout', 'macd', 'dip']
const RANGE_STRATEGIES: StrategyId[] = ['support', 'meanrev', 'rsi', 'scalp', 'pips']

/**
 * Scores every strategy that trades the instrument's class and returns the
 * candidates from best to worst. A current long signal is required; the score
 * uses the model's return on the instrument's recent series plus a small bonus
 * when its style fits the current regime.
 */
export function rankStrategyCandidates(
  instrument: Instrument,
  cfg: BotConfig,
): StrategyCandidate[] {
  const condition = marketCondition(instrument.history)
  const preferred = new Set(
    condition.regime === 'Uptrend' || condition.regime === 'Downtrend'
      ? TREND_STRATEGIES
      : RANGE_STRATEGIES,
  )
  return STRATEGIES.filter((strategy) => tradesClass(strategy.id, instrument.cls))
    .map((strategy) => {
      const tuning = { ...defaultParams(strategy.id), ...(cfg.params[strategy.id] ?? {}) }
      const signal = signalFor(
        strategy.id,
        instrument.history,
        tuning,
        pipSize(instrument.price, instrument.cls),
        instrument.historyBars,
      )
      const result = runBacktest({
        symbol: instrument.symbol,
        assetClass: instrument.cls,
        vol: instrument.vol,
        startPrice: instrument.base,
        cfg: { ...cfg, strategy: strategy.id, strategyMode: 'fixed' },
        seed: 17,
        series: instrument.history,
        spreadBps: 5,
        slippageBps: 5,
      })
      const fit = preferred.has(strategy.id) ? 2 : 0
      const score =
        signal.dir === 1 ? result.returnPct + fit + (result.trades > 0 ? 0.5 : -0.5) : -100
      return {
        strategy: strategy.id,
        name: strategy.name,
        dir: signal.dir,
        regime: condition.regime,
        signal: signal.note,
        backtestPct: result.returnPct,
        trades: result.trades,
        score,
      }
    })
    .sort((a, b) => b.score - a.score || b.backtestPct - a.backtestPct)
}

export interface UniverseSetup {
  instrument: Instrument
  candidate: StrategyCandidate
  /** The broad scan's agreement score, used as a tie-breaker. */
  scanScore: number
}

export interface UniverseScanOptions {
  /** Restrict the scan to one market. Empty scans the whole enabled universe. */
  symbol?: string
  /** Number of setups to return. */
  limit?: number
  /** Only include markets with validated history. */
  requireVerified?: boolean
  /** Sort validated histories ahead of simulated ones before applying the limit. */
  preferVerified?: boolean
  /** Reuse a broad scan when the caller already ran one. */
  rows?: ScanRow[]
}

/**
 * Finds the best long setup across the enabled universe. The broad scan is
 * signal-only and cheap; the backtest is reserved for the strongest rows, so
 * "any market" does not turn a click into thousands of replays.
 */
export function rankUniverseSetups(
  instruments: Instrument[],
  cfg: BotConfig,
  options: UniverseScanOptions = {},
): UniverseSetup[] {
  const symbol = options.symbol?.trim().toUpperCase() ?? ''
  const limit = Math.max(1, Math.min(300, Math.round(options.limit ?? 10)))
  const pool = instruments.filter(
    (instrument) =>
      cfg.classes.includes(instrument.cls) &&
      instrument.price > 0 &&
      (!options.requireVerified || instrument.historyVerified) &&
      (!symbol || instrument.symbol === symbol),
  )
  if (pool.length === 0) return []

  const allowed = new Set(pool)
  const rows = (options.rows ?? scanMarkets(pool, cfg, 'All')).filter(
    (row) =>
      allowed.has(row.instrument) &&
      row.regime !== 'Warming up' &&
      row.regime !== 'High volatility' &&
      row.votes.some((vote) => vote.dir === 1),
  )
  // Keep every asset class represented before the global score cut. A single
  // hot sector must not crowd out crypto or FX when the stock session is shut.
  const shortlistSize = Math.min(240, Math.max(limit * 4, 60))
  const perClass = Math.max(8, Math.ceil(shortlistSize / Math.max(1, cfg.classes.length)))
  const byClass = new Map<string, typeof rows>()
  for (const row of rows) {
    const bucket = byClass.get(row.instrument.cls) ?? []
    if (bucket.length < perClass) bucket.push(row)
    byClass.set(row.instrument.cls, bucket)
  }
  const shortlist = [...byClass.values()]
    .flat()
    .sort((a, b) => b.score - a.score)
    .slice(0, shortlistSize)

  const setups: UniverseSetup[] = []
  for (const row of shortlist) {
    const ranked = rankStrategyCandidates(row.instrument, cfg)
    const best = ranked.find((candidate) => candidate.dir === 1)
    if (!best) continue
    setups.push({
      instrument: row.instrument,
      candidate: { ...best, symbol: row.instrument.symbol },
      scanScore: row.score,
    })
  }

  const ordered = options.preferVerified
    ? setups.sort(
        (a, b) =>
          Number(b.instrument.historyVerified) - Number(a.instrument.historyVerified) ||
          b.candidate.score - a.candidate.score ||
          b.scanScore - a.scanScore,
      )
    : setups.sort((a, b) => b.candidate.score - a.candidate.score || b.scanScore - a.scanScore)
  return ordered.slice(0, limit)
}

export interface DeskProposalInput {
  instrument: Instrument
  candidate: StrategyCandidate
  cfg: BotConfig
  portfolio: Portfolio
  equity: number
  instruments: Instrument[]
  /** Cash room for this leg; batch launches divide the desk budget by the target. */
  allocationRoom?: number
  /** Hard cap for one leg as a share of equity. */
  maxPositionPct?: number
  id?: string
  /** Paper execution can fill the simulated tape; broker routing cannot. */
  paperExecution?: boolean
  /** Tunable five-agent thresholds. */
  mandates?: AgentMandates
  /** Recent news sentiment, when a provider has returned it. */
  sentiment?: SentimentSnapshot | null
}

/**
 * Builds one reviewed auto-desk entry. The first pass uses structure-aware
 * exits; when the agents only ask for a revision, the builder retries with the
 * armed model's exact risk geometry before giving up.
 */
export function buildDeskProposal(input: DeskProposalInput): Proposal | null {
  const { instrument, candidate, cfg, portfolio, equity, instruments } = input
  if (candidate.dir !== 1 || !(instrument.price > 0)) return null
  if ((portfolio.holdings[instrument.symbol]?.qty ?? 0) > 1e-8) return null

  const risk = riskFor(cfg, candidate.strategy)
  const positionCap = equity * (Math.min(12, input.maxPositionPct ?? 12) / 100)
  const allocationRoom = Math.min(
    input.allocationRoom ?? equity * (cfg.maxAllocPct / 100),
    positionCap,
  )
  if (!(allocationRoom > 0) || !(instrument.price > 0)) return null

  const tuning = {
    ...defaultParams(candidate.strategy),
    ...(cfg.params[candidate.strategy] ?? {}),
  }
  const indicators = indicatorReadings(
    candidate.strategy,
    instrument.history,
    tuning,
    pipSize(instrument.price, instrument.cls),
    instrument.historyBars,
  )

  const make = (levels: {
    stopLoss: number
    takeProfit: number
    stopLossPct: number
    takeProfitPct: number
    rr: number
  }): Proposal | null => {
    if (
      !(levels.stopLoss > 0) ||
      !(levels.stopLoss < instrument.price) ||
      !(levels.takeProfit > instrument.price)
    ) {
      return null
    }
    const notional = sizeForStopRisk(
      equity,
      risk.riskPct,
      levels.stopLossPct,
      allocationRoom,
      portfolio.cash,
      marketCondition(instrument.history).volatilityPct,
    )
    const qty = instrument.price > 0 ? notional / instrument.price : 0
    if (!Number.isFinite(qty) || qty <= 0) return null
    const proposal: Proposal = {
      id:
        input.id ??
        `auto-${Date.now()}-${candidate.strategy}-${instrument.symbol}-${Math.random().toString(36).slice(2, 6)}`,
      ts: Date.now(),
      symbol: instrument.symbol,
      side: 'buy',
      qty,
      price: instrument.price,
      reason: `Auto desk picked ${candidate.name} on ${instrument.symbol} (${candidate.backtestPct >= 0 ? '+' : ''}${candidate.backtestPct.toFixed(2)}% backtest): ${candidate.signal}`,
      status: 'pending',
      strategy: candidate.strategy,
      regime: candidate.regime,
      indicators,
      stopLoss: levels.stopLoss,
      takeProfit: levels.takeProfit,
      rr: levels.rr,
      historySource: instrument.historyVerified ? 'verified' : 'simulated',
    }
    proposal.reviews = buildProposalReviews(proposal, {
      instruments,
      portfolio,
      equity,
      risk,
      paperExecution: input.paperExecution ?? true,
      mandates: input.mandates,
      sentiment: input.sentiment,
    })
    return proposal
  }

  const proposed = proposeExitLevels({
    side: 'buy',
    entry: instrument.price,
    instrument,
    risk,
    strategyName: candidate.name,
  })
  const first = make(proposed)
  if (!first) return null
  if (deskIsGreen(first.reviews) || reviewSummary(first.reviews).blocked) return first

  const exactDp = instrument.price < 1 ? Math.max(instrument.dp, 4) : instrument.dp
  const exact = make({
    stopLoss: roundTo(instrument.price * (1 - risk.stopLossPct / 100), exactDp),
    takeProfit: roundTo(instrument.price * (1 + risk.takeProfitPct / 100), exactDp),
    stopLossPct: risk.stopLossPct,
    takeProfitPct: risk.takeProfitPct,
    rr: risk.stopLossPct > 0 ? risk.takeProfitPct / risk.stopLossPct : 0,
  })
  if (!exact) return first
  return reviewSummary(exact.reviews).approve > reviewSummary(first.reviews).approve ? exact : first
}

export interface ProposalReview {
  agentId: string
  agentName: string
  role: string
  verdict: ReviewVerdict
  confidence: number
  comment: string
  createdAt: string
}

export interface ReviewContext {
  instruments: Instrument[]
  portfolio: Portfolio
  equity: number
  /** The armed strategy's risk profile, when the caller has one. */
  risk?: RiskSettings
  /** Paper fills may use the simulated tape; external routing may not. */
  paperExecution?: boolean
  /** Tunable five-agent thresholds. */
  mandates?: AgentMandates
  /** Recent news sentiment, when a provider has returned it. */
  sentiment?: SentimentSnapshot | null
}

const pct = (value: number, total: number) => (total > 0 ? (value / total) * 100 : 0)
const usd = (value: number) => `$${Math.round(value).toLocaleString()}`

function instrumentFor(proposal: Proposal, instruments: Instrument[]): Instrument | undefined {
  return instruments.find((item) => item.symbol === proposal.symbol)
}

function dayChangeKnown(instrument: Instrument | undefined): boolean {
  return Boolean(instrument && instrument.prevCloseKnown !== false && instrument.prevClose > 0)
}

function dayChangePct(instrument: Instrument | undefined): number {
  if (!dayChangeKnown(instrument) || !instrument) return 0
  return ((instrument.price - instrument.prevClose) / instrument.prevClose) * 100
}

function dayMoveText(instrument: Instrument | undefined, change: number): string {
  return dayChangeKnown(instrument)
    ? `${change >= 0 ? '+' : ''}${change.toFixed(1)}% today`
    : 'no verified prior close'
}

function dayRangePosition(instrument: Instrument | undefined): number {
  if (!instrument || instrument.history.length < 2) return 50
  const recent = instrument.history.slice(-60)
  const high = Math.max(...recent)
  const low = Math.min(...recent)
  if (high <= low) return 50
  return Math.min(100, Math.max(0, ((instrument.price - low) / (high - low)) * 100))
}

function review(
  agent: AgentDef,
  verdict: ReviewVerdict,
  confidence: number,
  comment: string,
  createdAt: string,
): ProposalReview {
  return {
    agentId: agent.id,
    agentName: agent.name,
    role: agent.role,
    verdict,
    confidence,
    comment,
    createdAt,
  }
}

/**
 * Builds one deterministic opinion per desk agent. The opinions use only the
 * proposal and the current desk snapshot, so they are reproducible and cannot
 * hallucinate a reason to execute. A reject is a hard stop for approval.
 */
export function buildProposalReviews(proposal: Proposal, ctx: ReviewContext): ProposalReview[] {
  const now = new Date(proposal.ts).toISOString()
  const instrument = instrumentFor(proposal, ctx.instruments)
  const entry = proposal.price
  const qty = Math.abs(proposal.qty)
  const multiplier = proposal.multiplier ?? 1
  const notional = entry * qty * multiplier
  const stop = proposal.stopLoss ?? 0
  const target = proposal.takeProfit ?? 0
  const stopDistance = stop > 0 ? Math.abs(entry - stop) / Math.max(entry, 0.0001) : 0
  const rr =
    proposal.rr ?? (stop > 0 && target > 0 ? Math.abs(target - entry) / Math.abs(entry - stop) : 0)
  const worstLoss = stop > 0 ? Math.abs(entry - stop) * qty * multiplier : notional
  const worstPct = pct(worstLoss, ctx.equity)
  const exposurePct = pct(notional, ctx.equity)
  const direction = proposal.direction ?? (proposal.side === 'buy' ? 'long' : 'short')
  const held = ctx.portfolio.holdings[proposal.symbol]
  const strategy = proposal.strategy
    ? STRATEGIES.find((item) => item.id === proposal.strategy)
    : undefined
  const trendStrategy = Boolean(proposal.strategy && TREND_STRATEGIES.includes(proposal.strategy))
  const mandates = ctx.mandates ?? DEFAULT_AGENT_MANDATES

  const opinions: ProposalReview[] = []

  // ATLAS — research and signal quality.
  {
    const agent = AGENTS[0]
    if (!instrument) {
      opinions.push(
        review(
          agent,
          'reject',
          92,
          `${proposal.symbol} is not in the instrument universe. There is no data to support this signal.`,
          now,
        ),
      )
    } else if (strategy && !tradesClass(strategy.id, instrument.cls)) {
      opinions.push(
        review(
          agent,
          'reject',
          90,
          `${strategy.name} does not trade ${instrument.cls}. Arm a model that covers this market before sending the order.`,
          now,
        ),
      )
    } else if (instrument.history.length < 20) {
      opinions.push(
        review(
          agent,
          'revise',
          78,
          `Only ${instrument.history.length} observations for ${proposal.symbol}; the signal needs more history before research can confirm it.`,
          now,
        ),
      )
    } else {
      const rangePct =
        instrument.price > 0
          ? ((Math.max(...instrument.history.slice(-60)) -
              Math.min(...instrument.history.slice(-60))) /
              instrument.price) *
            100
          : 0
      if (rangePct > (trendStrategy ? mandates.atlasTrendRangePct : mandates.atlasRangePct)) {
        opinions.push(
          review(
            agent,
            'revise',
            72,
            `${proposal.symbol} is trading a ${rangePct.toFixed(1)}% recent range. This may be volatility rather than a durable ${direction} signal.`,
            now,
          ),
        )
      } else {
        opinions.push(
          review(
            agent,
            'approve',
            82,
            `The ${direction} thesis is consistent with the tape: last ${instrument.price.toFixed(2)}${
              instrument.prevCloseKnown === false
                ? ' with no verified prior close'
                : ` vs prior close ${instrument.prevClose.toFixed(2)}`
            }${strategy ? ` under ${strategy.name}` : ''}.`,
            now,
          ),
        )
      }
    }
  }

  // VOLT — trade geometry and sizing.
  {
    const agent = AGENTS[1]
    if (stop <= 0 || target <= 0) {
      opinions.push(
        review(
          agent,
          'reject',
          88,
          `This proposal has no complete stop/target geometry. A trade without both levels cannot be approved.`,
          now,
        ),
      )
    } else if (rr < mandates.voltMinRr) {
      opinions.push(
        review(
          agent,
          'revise',
          76,
          `Reward-to-risk is 1:${rr.toFixed(2)}, below the desk minimum 1:${mandates.voltMinRr.toFixed(2)}. The target is too close to the stop for a coherent ${direction}; widen the target or tighten the entry.`,
          now,
        ),
      )
    } else if (stopDistance * 100 < mandates.voltMinStopPct) {
      opinions.push(
        review(
          agent,
          'revise',
          70,
          `The stop is only ${(stopDistance * 100).toFixed(2)}% from entry, inside normal noise. Give the idea room to breathe.`,
          now,
        ),
      )
    } else if (
      ctx.risk &&
      Math.abs(rr - ctx.risk.takeProfitPct / ctx.risk.stopLossPct) > mandates.voltRrTolerance
    ) {
      opinions.push(
        review(
          agent,
          'revise',
          74,
          `This proposal's 1:${rr.toFixed(2)} geometry does not match the armed strategy profile (1:${(ctx.risk.takeProfitPct / ctx.risk.stopLossPct).toFixed(2)}). Rebuild the order from the model's exits.`,
          now,
        ),
      )
    } else if (
      ctx.risk &&
      Math.abs(stopDistance * 100 - ctx.risk.stopLossPct) > mandates.voltStopTolerancePct
    ) {
      opinions.push(
        review(
          agent,
          'revise',
          72,
          `The stop is ${(stopDistance * 100).toFixed(2)}% from entry, but the armed strategy uses ${ctx.risk.stopLossPct}%. Keep the ticket in sync with the model's risk profile.`,
          now,
        ),
      )
    } else {
      opinions.push(
        review(
          agent,
          'approve',
          84,
          `Geometry is coherent: entry ${entry.toFixed(2)}, stop ${stop.toFixed(2)}, target ${target.toFixed(2)}, R:R 1:${rr.toFixed(2)}, size ${qty.toFixed(4)}${strategy ? ` under ${strategy.name}` : ''}.`,
          now,
        ),
      )
    }
  }

  // DELTA — hard risk limits.
  {
    const agent = AGENTS[2]
    if (stop <= 0) {
      opinions.push(
        review(
          agent,
          'reject',
          96,
          `No stop-loss attached. Worst case is the full ${usd(notional)} notional; a design without invalidation never passes risk.`,
          now,
        ),
      )
    } else if (ctx.risk && ctx.risk.riskPct > mandates.deltaMaxRiskPct) {
      opinions.push(
        review(
          agent,
          'reject',
          92,
          `${strategy?.name ?? 'This strategy'} asks for ${ctx.risk.riskPct}% risk per trade, above the ${mandates.deltaMaxRiskPct}% desk ceiling. Lower the model's risk budget before sending the order.`,
          now,
        ),
      )
    } else if (worstPct > mandates.deltaMaxTradeLossPct) {
      opinions.push(
        review(
          agent,
          'revise',
          88,
          `Max loss at stop is ${usd(worstLoss)} (${worstPct.toFixed(1)}% of equity), above the ${mandates.deltaMaxTradeLossPct}% single-trade ceiling. Cut size.`,
          now,
        ),
      )
    } else if (exposurePct > mandates.deltaMaxPositionPct) {
      opinions.push(
        review(
          agent,
          'revise',
          80,
          `This leg is ${exposurePct.toFixed(1)}% of equity. Concentration above ${mandates.deltaMaxPositionPct}% in one idea is outside the desk risk budget.`,
          now,
        ),
      )
    } else if (held && held.qty > 0) {
      opinions.push(
        review(
          agent,
          'revise',
          68,
          `The desk already holds ${held.qty.toFixed(4)} ${proposal.symbol}. Check that this is an intentional add, not accidental stacking.`,
          now,
        ),
      )
    } else {
      opinions.push(
        review(
          agent,
          'approve',
          90,
          `Stop integrity checks out: ${usd(worstLoss)} worst case (${worstPct.toFixed(1)}% of equity), R:R 1:${rr.toFixed(2)}${ctx.risk ? `, model budget ${ctx.risk.riskPct}%` : ''}. Within the desk budget.`,
          now,
        ),
      )
    }
  }

  // TAURUS — crowd positioning and entry timing.
  {
    const agent = AGENTS[3]
    const change = dayChangePct(instrument)
    const changeKnown = dayChangeKnown(instrument)
    const rangePos = dayRangePosition(instrument)
    const crowding = direction === 'long' ? change : -change
    const trendContinuation =
      trendStrategy &&
      changeKnown &&
      rangePos > mandates.taurusTrendMinRangePct &&
      change > -1 &&
      change <= mandates.taurusTrendMaxDayMovePct
    const newsScore = ctx.sentiment
      ? direction === 'long'
        ? ctx.sentiment.score
        : -ctx.sentiment.score
      : 0
    const newsHeadline = ctx.sentiment?.headlines[0]?.title
    if (changeKnown && Math.abs(change) > mandates.taurusMaxDayMovePct) {
      opinions.push(
        review(
          agent,
          'revise',
          68,
          `${proposal.symbol} already moved ${change.toFixed(1)}% today. The crowd is heavily ${crowding > 0 ? 'long' : 'short'}; entering at the extreme is late.`,
          now,
        ),
      )
    } else if (ctx.sentiment && Math.abs(ctx.sentiment.score) >= mandates.sentimentThreshold) {
      const source = ctx.sentiment.source
      const label = ctx.sentiment.label
      const score = ctx.sentiment.score.toFixed(2)
      if (newsScore < 0) {
        opinions.push(
          review(
            agent,
            'revise',
            70,
            `${source} headlines are ${label} (${score}) and lean against this ${direction}: ${newsHeadline ? `“${newsHeadline}”` : 'the news tone is negative'}. Wait for the tape or the headlines to turn.`,
            now,
          ),
        )
      } else {
        opinions.push(
          review(
            agent,
            'approve',
            66,
            `${source} headlines are ${label} (${score}) and support this ${direction}: ${newsHeadline ? `“${newsHeadline}”` : 'the news tone is positive'}.`,
            now,
          ),
        )
      }
    } else if (trendContinuation) {
      opinions.push(
        review(
          agent,
          'approve',
          60,
          `Price is at the top of the recent range (${rangePos.toFixed(0)}%), but this is a trend-following entry and the day move is only ${change >= 0 ? '+' : ''}${change.toFixed(1)}%. Treat it as continuation, not a mean-reversion chase.`,
          now,
        ),
      )
    } else if (
      rangePos > mandates.taurusRangeEdgePct ||
      rangePos < 100 - mandates.taurusRangeEdgePct
    ) {
      opinions.push(
        review(
          agent,
          'revise',
          64,
          `Price is pinned at the ${rangePos > 50 ? 'high' : 'low'} of the recent range (${rangePos.toFixed(0)}%). Sentiment is one-sided and the entry is late.`,
          now,
        ),
      )
    } else {
      opinions.push(
        review(
          agent,
          'approve',
          62,
          `Crowd positioning is balanced (${rangePos.toFixed(0)}% of range, ${dayMoveText(instrument, change)}). Nothing contradicts the ${direction}.`,
          now,
        ),
      )
    }
  }

  // MERIDIAN — execution feasibility.
  {
    const agent = AGENTS[4]
    if (qty <= 0 || entry <= 0) {
      opinions.push(
        review(
          agent,
          'reject',
          94,
          `Quantity and entry must both be positive before an order can be routed.`,
          now,
        ),
      )
    } else if (!instrument?.live) {
      if (ctx.paperExecution) {
        opinions.push(
          review(
            agent,
            'approve',
            58,
            `Paper execution can fill this simulated or snapshot market. Broker routing would require a streaming live quote.`,
            now,
          ),
        )
      } else {
        opinions.push(
          review(
            agent,
            'revise',
            60,
            `This market is snapshot or simulated. Paper execution is available, but broker routing will require a streaming live quote.`,
            now,
          ),
        )
      }
    } else {
      opinions.push(
        review(
          agent,
          'approve',
          86,
          `Executable: ${proposal.side} ${qty.toFixed(4)} ${proposal.symbol} at the market. I can track the fill through entry and exits.`,
          now,
        ),
      )
    }
  }

  return opinions
}

/** A short operator-facing reason when the five-agent desk blocks an order. */
export function reviewBlockReason(reviews: ProposalReview[] | undefined): string {
  const list = reviews ?? []
  const rejected = list.filter((item) => item.verdict === 'reject')
  if (rejected.length > 0) {
    return `Desk rejected: ${rejected.map((item) => `${item.agentName} — ${item.comment}`).join(' ')}`
  }
  if (list.length < AGENTS.length) {
    return `Desk review is incomplete: ${list.length}/${AGENTS.length} opinions returned.`
  }
  return ''
}

export function reviewSummary(reviews: ProposalReview[] | undefined): {
  total: number
  approve: number
  revise: number
  reject: number
  blocked: boolean
  complete: boolean
} {
  const list = reviews ?? []
  const approve = list.filter((item) => item.verdict === 'approve').length
  const revise = list.filter((item) => item.verdict === 'revise').length
  const reject = list.filter((item) => item.verdict === 'reject').length
  return {
    total: list.length,
    approve,
    revise,
    reject,
    blocked: reject > 0,
    complete: list.length === AGENTS.length,
  }
}

/** Auto execution only fires when every agent approves the setup. */
export function deskIsGreen(reviews: ProposalReview[] | undefined): boolean {
  const summary = reviewSummary(reviews)
  return summary.complete && summary.approve === AGENTS.length
}

export interface AgentFact {
  label: string
  value: string
}

export interface AgentQuestionContext {
  instruments: Instrument[]
  instrument: Instrument
  portfolio: Portfolio
  equity: number
  strategy: StrategyId
  risk: RiskSettings
  maxQuoteAgeSec: number
  brokerLabel?: string
  mandates?: AgentMandates
  sentiment?: SentimentSnapshot | null
}

export interface AgentAnswer {
  agentId: string
  agentName: string
  symbol: string
  strategy: StrategyId
  question: string
  answer: string
  confidence: number
  facts: AgentFact[]
  createdAt: string
}

/** Short prompts each agent can answer from its own mandate. */
export const AGENT_PROMPTS: Record<string, string[]> = {
  atlas: [
    'What is the trend on {symbol}?',
    'Is the tape confirming the model?',
    'How wide is the recent range?',
  ],
  volt: [
    'Where are the stop and target on {symbol}?',
    'Is this entry late?',
    'What is the reward-to-risk?',
  ],
  delta: ['How much can I risk on {symbol}?', 'What size fits the budget?', 'Am I overexposed?'],
  taurus: [
    'Is the crowd stretched on {symbol}?',
    'Is this a late entry?',
    'What does sentiment say?',
  ],
  meridian: ['Can I route {symbol} now?', 'Is the quote live?', 'Which venue should I use?'],
}

function pickQuestionInstrument(question: string, ctx: AgentQuestionContext): Instrument {
  const tokens: string[] = question.toUpperCase().match(/[A-Z]{2,6}/g) ?? []
  if (tokens.includes(ctx.instrument.symbol)) return ctx.instrument
  return ctx.instruments.find((item) => tokens.includes(item.symbol)) ?? ctx.instrument
}

/**
 * Answers a market question from one agent's mandate. The answer is
 * deterministic and uses the same desk snapshot as the review pipeline, so it
 * works offline and can be tested without a model provider.
 */
export function answerAgentQuestion(
  agentId: string,
  question: string,
  ctx: AgentQuestionContext,
): AgentAnswer {
  const agent = AGENTS.find((item) => item.id === agentId) ?? AGENTS[0]
  const mandates = ctx.mandates ?? DEFAULT_AGENT_MANDATES
  const instrument = pickQuestionInstrument(question, ctx)
  const strategy = STRATEGIES.find((item) => item.id === ctx.strategy) ?? STRATEGIES[0]
  const entry = instrument.price
  const stop = entry * (1 - ctx.risk.stopLossPct / 100)
  const target = entry * (1 + ctx.risk.takeProfitPct / 100)
  const rr = ctx.risk.stopLossPct > 0 ? ctx.risk.takeProfitPct / ctx.risk.stopLossPct : 0
  const change = dayChangePct(instrument)
  const changeKnown = dayChangeKnown(instrument)
  const rangePos = dayRangePosition(instrument)
  const recent = instrument.history.slice(-60)
  const rangePct =
    entry > 0 && recent.length > 1 ? ((Math.max(...recent) - Math.min(...recent)) / entry) * 100 : 0
  const held = ctx.portfolio.holdings[instrument.symbol]
  const classFit = tradesClass(strategy.id, instrument.cls)
  const budget = (ctx.equity * ctx.risk.riskPct) / 100
  const riskDistance = Math.abs(entry - stop)
  const size = riskDistance > 0 ? budget / riskDistance : 0
  const age = instrument.live
    ? Math.max(0, Math.round((Date.now() - (quoteTimestamp(instrument) ?? 0)) / 1000))
    : null
  const fresh = instrument.live && age !== null && age <= ctx.maxQuoteAgeSec
  const price = entry.toFixed(instrument.dp)
  const fmt = (value: number) => value.toFixed(instrument.dp)
  const baseFacts: AgentFact[] = [
    { label: 'Symbol', value: instrument.symbol },
    { label: 'Price', value: price },
    { label: 'Model', value: strategy.name },
  ]
  const build = (
    confidence: number,
    answer: string,
    facts: AgentFact[] = baseFacts,
  ): AgentAnswer => ({
    agentId: agent.id,
    agentName: agent.name,
    symbol: instrument.symbol,
    strategy: strategy.id,
    question: question.trim(),
    answer,
    confidence,
    facts,
    createdAt: new Date().toISOString(),
  })

  if (agent.id === 'atlas') {
    if (!classFit) {
      return build(
        92,
        `${strategy.name} does not trade ${instrument.cls}. ${instrument.symbol} is ${instrument.name}; arm a model that covers ${instrument.cls} before asking me to confirm the tape.`,
        [...baseFacts, { label: 'Class', value: instrument.cls }],
      )
    }
    if (instrument.history.length < 20) {
      return build(
        55,
        `I only have ${instrument.history.length} observations for ${instrument.symbol}. That is not enough to confirm a ${strategy.name} signal; wait for more verified history.`,
        [...baseFacts, { label: 'Observations', value: String(instrument.history.length) }],
      )
    }
    const direction = changeKnown ? (change >= 0 ? 'up' : 'down') : 'flat'
    const tone =
      rangePct > 8
        ? `The ${rangePct.toFixed(1)}% recent range is wide, so this is volatility rather than a clean trend.`
        : `The ${rangePct.toFixed(1)}% recent range is contained enough to read.`
    const move = changeKnown
      ? `${instrument.symbol} is ${direction} ${Math.abs(change).toFixed(1)}% today at ${price}.`
      : `${instrument.symbol} is at ${price}; I cannot quote a day move without a verified prior close.`
    return build(
      rangePct > 8 ? 62 : 82,
      `${move} ${tone} ${strategy.name} covers ${instrument.cls}, and the history is ${instrument.historyVerified ? 'verified' : 'simulated'}.`,
      [
        ...baseFacts,
        {
          label: 'Day',
          value: changeKnown ? `${change >= 0 ? '+' : ''}${change.toFixed(2)}%` : 'Unavailable',
        },
        { label: 'Range', value: `${rangePct.toFixed(1)}%` },
        {
          label: 'History',
          value: instrument.historyVerified ? 'Verified' : 'Simulated',
        },
      ],
    )
  }

  if (agent.id === 'volt') {
    if (!classFit) {
      return build(
        90,
        `I cannot design a ${strategy.name} trade on ${instrument.symbol} because that model does not cover ${instrument.cls}.`,
        [...baseFacts, { label: 'Class', value: instrument.cls }],
      )
    }
    if (ctx.risk.stopLossPct <= 0 || ctx.risk.takeProfitPct <= 0) {
      return build(
        88,
        `${strategy.name} has no complete stop and target, so there is no trade design to approve.`,
        baseFacts,
      )
    }
    const stretch =
      changeKnown && change > mandates.taurusMaxDayMovePct
        ? `The +${change.toFixed(1)}% move is extended; a limit near ${fmt(entry - (entry - stop) * 0.35)} or a pullback is cleaner than chasing.`
        : `A market entry is coherent if you accept the ${ctx.risk.stopLossPct}% stop.`
    return build(
      84,
      `For a long, ${instrument.symbol} at ${price} uses a stop at ${fmt(stop)} and a target at ${fmt(target)}, or 1:${rr.toFixed(2)}. ${stretch}`,
      [
        ...baseFacts,
        { label: 'Entry', value: price },
        { label: 'Stop', value: fmt(stop) },
        { label: 'Target', value: fmt(target) },
        { label: 'R:R', value: `1:${rr.toFixed(2)}` },
      ],
    )
  }

  if (agent.id === 'delta') {
    if (ctx.risk.riskPct > mandates.deltaMaxRiskPct) {
      return build(
        92,
        `${strategy.name} asks for ${ctx.risk.riskPct}% risk per trade, above the ${mandates.deltaMaxRiskPct}% desk ceiling. Lower the model budget before sizing a ${instrument.symbol} order.`,
        [...baseFacts, { label: 'Risk budget', value: `${ctx.risk.riskPct}%` }],
      )
    }
    if (!Number.isFinite(ctx.equity) || ctx.equity <= 0) {
      return build(
        94,
        `Equity is ${usd(ctx.equity)}, so there is no risk budget to size a ${instrument.symbol} trade.`,
        baseFacts,
      )
    }
    const exposure = held ? held.qty * entry : 0
    const plannedExposure = size * entry
    const exposurePct = ctx.equity > 0 ? (plannedExposure / ctx.equity) * 100 : 0
    const concentration =
      exposurePct > mandates.deltaMaxPositionPct
        ? ` That is ${exposurePct.toFixed(0)}% of equity, above the ${mandates.deltaMaxPositionPct}% concentration guide; cut the size.`
        : ''
    const heldText = held
      ? `You already hold ${held.qty.toFixed(4)} ${instrument.symbol} (${usd(exposure)} at the last price), so treat this as an add.`
      : `You have no ${instrument.symbol} position, so the full budget is available.`
    return build(
      88,
      `The ${ctx.risk.riskPct}% budget on ${usd(ctx.equity)} equity is ${usd(budget)}. With a ${ctx.risk.stopLossPct}% stop, that sizes about ${size.toFixed(4)} units (${usd(plannedExposure)} notional).${concentration} ${heldText}`,
      [
        ...baseFacts,
        { label: 'Budget', value: usd(budget) },
        { label: 'Size', value: `${size.toFixed(4)} units` },
        { label: 'Concentration', value: `${exposurePct.toFixed(0)}%` },
        { label: 'Held', value: usd(exposure) },
      ],
    )
  }

  if (agent.id === 'taurus') {
    const dayText = changeKnown
      ? `${change >= 0 ? '+' : ''}${change.toFixed(1)}% day`
      : 'no verified prior close'
    const stretched =
      (changeKnown && Math.abs(change) > mandates.taurusMaxDayMovePct) ||
      rangePos > mandates.taurusRangeEdgePct ||
      rangePos < 100 - mandates.taurusRangeEdgePct
    if (ctx.sentiment && Math.abs(ctx.sentiment.score) >= mandates.sentimentThreshold) {
      const headline = ctx.sentiment.headlines[0]?.title
      return build(
        Math.abs(ctx.sentiment.score) >= 0.6 ? 72 : 64,
        `${ctx.sentiment.source} reads ${ctx.sentiment.label} (${ctx.sentiment.score.toFixed(2)})${headline ? `: “${headline}”` : ''}. Price is at ${rangePos.toFixed(0)}% of its range with ${dayText}, so the headline tone and the tape ${stretched ? 'are in tension' : 'broadly agree'}.`,
        [
          ...baseFacts,
          {
            label: 'Day',
            value: changeKnown ? `${change >= 0 ? '+' : ''}${change.toFixed(2)}%` : 'Unavailable',
          },
          { label: 'Range position', value: `${rangePos.toFixed(0)}%` },
          { label: 'News tone', value: `${ctx.sentiment.label} ${ctx.sentiment.score.toFixed(2)}` },
        ],
      )
    }
    if (stretched) {
      const crowd = changeKnown ? (change > 0 ? 'long' : 'short') : 'unknown'
      return build(
        68,
        `${instrument.symbol} sits at ${rangePos.toFixed(0)}% of its recent range with ${dayText}. ${
          changeKnown
            ? `The crowd is one-sided ${crowd}; a fresh long is late.`
            : 'Without a verified prior close I cannot read the day crowd; the range edge alone makes a fresh long late.'
        } No current headline feed is available, so this is a price-only read.`,
        [
          ...baseFacts,
          {
            label: 'Day',
            value: changeKnown ? `${change >= 0 ? '+' : ''}${change.toFixed(2)}%` : 'Unavailable',
          },
          { label: 'Range position', value: `${rangePos.toFixed(0)}%` },
          { label: 'Crowding', value: crowd },
        ],
      )
    }
    return build(
      62,
      `${instrument.symbol} is at ${rangePos.toFixed(0)}% of its recent range with ${dayText}. Crowd positioning is balanced; nothing contradicts a long. No current headline feed is available, so this is a price-only read.`,
      [
        ...baseFacts,
        {
          label: 'Day',
          value: changeKnown ? `${change >= 0 ? '+' : ''}${change.toFixed(2)}%` : 'Unavailable',
        },
        { label: 'Range position', value: `${rangePos.toFixed(0)}%` },
        { label: 'Crowding', value: 'Balanced' },
      ],
    )
  }

  if (!instrument.live) {
    return build(
      60,
      `${instrument.symbol} is on ${instrument.source ?? 'a simulated feed'} and is not streaming live. Paper execution is available; broker routing needs a live quote.`,
      [
        ...baseFacts,
        { label: 'Quote', value: 'Snapshot / simulated' },
        { label: 'Venue', value: ctx.brokerLabel ?? 'Paper ledger' },
      ],
    )
  }
  if (!fresh) {
    return build(
      62,
      `${instrument.symbol}'s last quote is ${age ?? 0}s old, older than the ${ctx.maxQuoteAgeSec}s routing window. Refresh the quote before sending a market order.`,
      [
        ...baseFacts,
        { label: 'Quote age', value: `${age ?? 0}s` },
        { label: 'Venue', value: ctx.brokerLabel ?? 'Paper ledger' },
      ],
    )
  }
  return build(
    86,
    `${instrument.symbol} is live via ${instrument.source ?? 'the quote feed'} with a ${age ?? 0}s-old quote. A market order is executable; route it through ${ctx.brokerLabel ?? 'the paper ledger'}.`,
    [
      ...baseFacts,
      { label: 'Quote', value: `Live · ${age ?? 0}s` },
      { label: 'Venue', value: ctx.brokerLabel ?? 'Paper ledger' },
    ],
  )
}

export interface ExitProposal {
  stopLoss: number
  takeProfit: number
  stopLossPct: number
  takeProfitPct: number
  rr: number
  rationale: string
  confidence: number
}

function roundTo(value: number, dp: number): number {
  return Number(value.toFixed(dp))
}

/**
 * The desk's proposed stop and target for a trade. The risk profile supplies
 * the baseline; ATLAS adds recent structure, VOLT enforces a minimum R:R,
 * DELTA caps the stop inside the desk limit and TAURUS keeps it outside normal
 * bar noise. Callers with an explicit, user-chosen setup can pass those levels
 * instead.
 */
export function proposeExitLevels(input: {
  side: 'buy' | 'sell'
  entry: number
  instrument: Instrument
  risk: RiskSettings
  strategyName?: string
}): ExitProposal {
  const { side, entry, instrument, risk } = input
  if (!Number.isFinite(entry) || entry <= 0) {
    return {
      stopLoss: 0,
      takeProfit: 0,
      stopLossPct: 0,
      takeProfitPct: 0,
      rr: 0,
      rationale: 'No valid entry price, so the desk cannot place a stop or target.',
      confidence: 90,
    }
  }

  const recent = instrument.history.slice(-60)
  const high = recent.length > 0 ? Math.max(...recent) : entry
  const low = recent.length > 0 ? Math.min(...recent) : entry
  const structural =
    side === 'buy'
      ? low < entry
        ? ((entry - low * 0.997) / entry) * 100
        : 0
      : high > entry
        ? ((high * 1.003 - entry) / entry) * 100
        : 0

  let noise = 0
  const moves = Math.min(20, recent.length - 1)
  if (moves > 0) {
    for (let i = recent.length - moves; i < recent.length; i++) {
      noise += Math.abs(recent[i] - recent[i - 1]) / Math.max(recent[i - 1], 0.0001)
    }
    noise = (noise / moves) * 100
  }

  const baseline = risk.stopLossPct > 0 ? risk.stopLossPct : 2
  const stopPct = Math.min(
    8,
    Math.max(0.8, Math.max(baseline, Math.min(structural, baseline * 1.5), noise * 0.9)),
  )
  const targetPct = Math.min(
    25,
    Math.max(risk.takeProfitPct > 0 ? risk.takeProfitPct : stopPct * 2, stopPct * 1.8),
  )
  const stopLossPct = roundTo(stopPct, 2)
  const takeProfitPct = roundTo(targetPct, 2)
  const dp = instrument.price < 1 ? Math.max(instrument.dp, 4) : instrument.dp
  const stopLoss = roundTo(
    side === 'buy' ? entry * (1 - stopLossPct / 100) : entry * (1 + stopLossPct / 100),
    dp,
  )
  const takeProfit = roundTo(
    side === 'buy' ? entry * (1 + takeProfitPct / 100) : entry * (1 - takeProfitPct / 100),
    dp,
  )
  const rr = stopLossPct > 0 ? takeProfitPct / stopLossPct : 0

  return {
    stopLoss,
    takeProfit,
    stopLossPct,
    takeProfitPct,
    rr,
    rationale: `ATLAS anchors the stop ${stopLossPct.toFixed(2)}% from entry, VOLT keeps R:R at 1:${rr.toFixed(2)}, DELTA caps it inside the 8% desk limit, and TAURUS keeps it outside normal ${noise.toFixed(2)}% bar noise.`,
    confidence: 82,
  }
}
