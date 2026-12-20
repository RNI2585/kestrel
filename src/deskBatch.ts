import {
  buildDeskProposal,
  deskIsGreen,
  rankUniverseSetups,
  type ProposalReview,
  type StrategyCandidate,
} from './agents'
import { recordAgentOpinion } from './agentHistory'
import type { AgentMandates } from './mandates'
import type { SentimentSnapshot } from './sentiment'
import type { BotConfig } from './bot'
import type { Instrument } from './market'
import { checkBotEntry, entriesToday, type RiskBlock, type RiskLimits } from './risk'
import { scanMarkets } from './scan'
import { marketState } from './session'
import type { Proposal } from './settings'
import { applyOrder, portfolioEquity, type Fill, type Portfolio } from './trade'
import { optionIntrinsic } from './options'

export interface PrepareDeskBatchInput {
  instruments: Instrument[]
  cfg: BotConfig
  portfolio: Portfolio
  limits: RiskLimits
  riskBlocks?: RiskBlock[]
  tradeHistory?: Fill[]
  /** Requested batch size, before the risk governor caps it. */
  requested?: number
  /** Restrict the scan to one market; empty scans the enabled universe. */
  symbol?: string
  now?: number
  /** Broker routing requires validated bars and a live quote. */
  requiresVerifiedHistory?: boolean
  /** Paper real-data mode accepts a provider snapshot but not a simulated quote. */
  requiresRealQuote?: boolean
  requiresLiveQuote?: boolean
  /** Full instrument list used to value existing holdings; defaults to `instruments`. */
  valuationInstruments?: Instrument[]
  /** Paper execution can fill the simulated tape; broker routing cannot. */
  paperExecution?: boolean
  /** Tunable five-agent thresholds. */
  mandates?: AgentMandates
  /** Optional per-symbol news loader; failures fall back to price-only sentiment. */
  sentimentLoader?: (symbol: string) => Promise<SentimentSnapshot | null>
  /** Accepted venue orders that have not been booked locally yet. */
  reservedPositions?: number
  reservedTradesToday?: number
  reservedExposure?: number
  reservedClassExposure?: Partial<Record<Instrument['cls'], number>>
}

export interface PrepareDeskBatchSuccess {
  ok: true
  proposals: Proposal[]
  candidates: StrategyCandidate[]
  target: number
  /** How many returned setups have five unanimous approvals. */
  green?: number
  scanned: number
  skipped: string[]
}

export interface PrepareDeskBatchFailure {
  ok: false
  error: string
  candidates?: StrategyCandidate[]
}

export type PrepareDeskBatchResult = PrepareDeskBatchSuccess | PrepareDeskBatchFailure

export type DeskProgressPhase = 'scan' | 'rank' | 'review' | 'reviewed' | 'done'

/** One live update while the auto desk scans and deliberates. */
export interface DeskProgress {
  phase: DeskProgressPhase
  message: string
  scanned?: number
  total?: number
  symbol?: string
  reviews?: ProposalReview[]
}

export type DeskProgressHandler = (progress: DeskProgress) => void

function equityOf(portfolio: Portfolio, instruments: Instrument[]): number {
  const prices = new Map(instruments.map((instrument) => [instrument.symbol, instrument.price]))
  return portfolioEquity(
    portfolio,
    (symbol) => prices.get(symbol),
    (contract) =>
      optionIntrinsic(prices.get(contract.underlying) ?? 0, contract.strike, contract.type),
  )
}

/**
 * Builds a reviewed auto-desk batch from the live portfolio snapshot. The scan
 * is run once and reused for the ranking pass, and every proposed leg is
 * replayed against a simulated portfolio so the risk governor sees the whole
 * batch before the operator does.
 */
export async function prepareDeskBatch(
  input: PrepareDeskBatchInput,
  onProgress?: DeskProgressHandler,
): Promise<PrepareDeskBatchResult> {
  const notify = (progress: DeskProgress) => onProgress?.(progress)
  const yieldToUi = async () => {
    if (!onProgress) return
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0)
    })
  }
  const symbol = input.symbol?.trim().toUpperCase() ?? ''
  const now = input.now ?? Date.now()
  const tradeHistory = input.tradeHistory ?? []
  const limits = input.limits

  if (symbol && !input.instruments.some((instrument) => instrument.symbol === symbol)) {
    return { ok: false, error: `${symbol} is not on the desk.` }
  }

  const base = input.portfolio
  const baseHoldings = Object.entries(base.holdings).filter(([, held]) => held.qty > 1e-8)
  const basePositions = baseHoldings.length
  const valuation = input.valuationInstruments ?? input.instruments
  const prices = new Map(valuation.map((instrument) => [instrument.symbol, instrument.price]))
  const baseExposure = baseHoldings.reduce((sum, [heldSymbol, held]) => {
    return sum + held.qty * (prices.get(heldSymbol) ?? 0)
  }, 0)
  const baseClassExposure = new Map<Instrument['cls'], number>()
  for (const [heldSymbol, held] of baseHoldings) {
    const heldInstrument = valuation.find((instrument) => instrument.symbol === heldSymbol)
    if (!heldInstrument) continue
    baseClassExposure.set(
      heldInstrument.cls,
      (baseClassExposure.get(heldInstrument.cls) ?? 0) + held.qty * heldInstrument.price,
    )
  }

  const tradesToday = entriesToday(tradeHistory, now)
  const reservedPositions = Math.max(0, input.reservedPositions ?? 0)
  const reservedTradesToday = Math.max(0, input.reservedTradesToday ?? 0)
  const requested = Math.max(1, Math.round(input.requested ?? 1) || 1)
  const target = Math.max(
    0,
    Math.min(
      requested,
      limits.maxPositions - basePositions - reservedPositions,
      limits.maxTradesPerDay - tradesToday - reservedTradesToday,
    ),
  )
  if (target <= 0) {
    return {
      ok: false,
      error: `No room for another entry: ${basePositions + reservedPositions}/${limits.maxPositions} positions and ${tradesToday + reservedTradesToday}/${limits.maxTradesPerDay} entries today.`,
    }
  }

  const eligible = input.instruments.filter(
    (instrument) =>
      input.cfg.classes.includes(instrument.cls) &&
      instrument.price > 0 &&
      marketState(instrument.cls, new Date(now)) === 'open' &&
      (!symbol || instrument.symbol === symbol),
  )
  if (eligible.length === 0) {
    const closed = input.cfg.classes.filter((cls) => marketState(cls, new Date(now)) !== 'open')
    return {
      ok: false,
      error: symbol
        ? `${symbol} is not open or has no valid price right now.`
        : closed.length === input.cfg.classes.length
          ? `Every enabled asset class is closed right now (${closed.join(', ')}).`
          : 'No open enabled market has a valid price right now.',
    }
  }
  const verifiedEligible = eligible.filter((instrument) => instrument.historyVerified).length
  if (input.requiresVerifiedHistory && verifiedEligible === 0) {
    return {
      ok: false,
      error: `No open enabled market has verified provider bars yet. Let verified-history hydration finish, or turn off real-data mode for research.`,
    }
  }

  // The broad scan is the expensive part; reuse it for both the verified and
  // simulated candidates instead of walking the universe twice.
  notify({
    phase: 'scan',
    message: `Scanning ${eligible.length} enabled market${eligible.length === 1 ? '' : 's'} for long setups…`,
    scanned: 0,
    total: eligible.length,
  })
  await yieldToUi()

  const scanLimit = Math.max(target * 8, 60)
  const rows = scanMarkets(eligible, input.cfg, 'All')
  notify({
    phase: 'rank',
    message: `Scan complete: ${rows.length} market${rows.length === 1 ? '' : 's'} scored. Ranking the strongest setups…`,
    scanned: eligible.length,
    total: eligible.length,
  })
  await yieldToUi()
  const ranked = rankUniverseSetups(eligible, input.cfg, {
    symbol: symbol || undefined,
    limit: Math.min(300, Math.max(scanLimit * 2, 120)),
    requireVerified: Boolean(symbol) || Boolean(input.requiresVerifiedHistory),
    preferVerified: !symbol,
    rows,
  })
  if (ranked.length === 0) {
    return {
      ok: false,
      error: symbol
        ? `No long setup passed the desk filters on ${symbol} right now.`
        : input.requiresVerifiedHistory
          ? `No long setup passed the desk filters across ${verifiedEligible} verified open market${verifiedEligible === 1 ? '' : 's'} right now.`
          : 'No long setup passed the desk filters across the enabled markets right now.',
    }
  }

  notify({
    phase: 'rank',
    message: `${ranked.length} setup${ranked.length === 1 ? '' : 's'} entered the five-agent review queue.`,
    total: ranked.length,
  })
  await yieldToUi()

  const baseEquity = equityOf(base, valuation)
  const perTradeRoom =
    (baseEquity * (input.cfg.maxAllocPct / 100)) / Math.max(1, limits.maxPositions)
  const proposals: Proposal[] = []
  const skipped: string[] = []
  const reservedClass = new Map<Instrument['cls'], number>()
  let simulated = base
  let batchExposure = 0
  let batchPositions = 0
  let batchTrades = 0
  let greenCount = 0
  // Keep looking past the first batch when the requested number of unanimous
  // setups has not been reached, but cap the reviewed list so the UI stays
  // readable and the scan cannot run forever.
  const maxReviewed = Math.min(40, Math.max(target * 4, 24))

  for (const setup of ranked) {
    if (greenCount >= target) break
    if (proposals.length >= maxReviewed) break
    const sentiment = input.sentimentLoader
      ? await input.sentimentLoader(setup.instrument.symbol).catch(() => null)
      : null
    notify({
      phase: 'review',
      symbol: setup.instrument.symbol,
      message: `ATLAS, VOLT, DELTA, TAURUS and MERIDIAN are reviewing ${setup.instrument.symbol}${sentiment ? ` with ${sentiment.source} sentiment` : ''}…`,
    })
    await yieldToUi()
    const proposal = buildDeskProposal({
      instrument: setup.instrument,
      candidate: setup.candidate,
      cfg: input.cfg,
      portfolio: simulated,
      equity: equityOf(simulated, valuation),
      instruments: input.instruments,
      allocationRoom: perTradeRoom,
      id: `auto-${now}-${proposals.length}-${setup.instrument.symbol}`,
      paperExecution: input.paperExecution ?? true,
      mandates: input.mandates,
      sentiment,
    })
    if (!proposal) {
      skipped.push(`${setup.instrument.symbol}: no size`)
      notify({
        phase: 'reviewed',
        symbol: setup.instrument.symbol,
        message: `${setup.instrument.symbol}: no position size fits the current risk budget.`,
      })
      await yieldToUi()
      continue
    }

    const gate = checkBotEntry({
      instrument: setup.instrument,
      proposedNotional: proposal.qty * proposal.price,
      currentClassExposure: baseClassExposure.get(setup.instrument.cls) ?? 0,
      reservedClassExposure:
        (reservedClass.get(setup.instrument.cls) ?? 0) +
        (input.reservedClassExposure?.[setup.instrument.cls] ?? 0),
      currentExposure: baseExposure,
      reservedExposure: batchExposure + (input.reservedExposure ?? 0),
      currentPositions: basePositions,
      reservedPositions: batchPositions + reservedPositions,
      tradesToday,
      reservedTradesToday: batchTrades + reservedTradesToday,
      opensPosition: true,
      equity: baseEquity,
      limits,
      // The operator explicitly asked for this batch, so graduation only gates
      // the unattended bot that starts scanning after execution.
      riskBlocks: (input.riskBlocks ?? []).filter((block) => block.code !== 'graduation'),
      now,
      requiresVerifiedHistory: input.requiresVerifiedHistory ?? false,
      requiresRealQuote: input.requiresRealQuote ?? false,
      requiresLiveQuote: input.requiresLiveQuote ?? false,
    })
    if (gate) {
      skipped.push(`${setup.instrument.symbol}: ${gate.reason}`)
      notify({
        phase: 'reviewed',
        symbol: setup.instrument.symbol,
        message: `${setup.instrument.symbol}: the risk governor blocked the leg — ${gate.reason}`,
        reviews: proposal.reviews,
      })
      await yieldToUi()
      continue
    }

    const booked = applyOrder(simulated, proposal.symbol, proposal.price, 'buy', proposal.qty)
    if (!booked.ok) {
      skipped.push(`${setup.instrument.symbol}: ${booked.error}`)
      continue
    }

    simulated = booked.portfolio
    proposals.push(proposal)
    recordAgentOpinion(proposal)
    const green = deskIsGreen(proposal.reviews)
    if (green) greenCount += 1
    const approveCount = proposal.reviews?.filter((item) => item.verdict === 'approve').length ?? 0
    notify({
      phase: 'reviewed',
      symbol: setup.instrument.symbol,
      message: `${setup.instrument.symbol}: ${approveCount}/5 approve, ${proposal.reviews?.filter((item) => item.verdict === 'revise').length ?? 0} revise, ${proposal.reviews?.filter((item) => item.verdict === 'reject').length ?? 0} reject${green ? ` · ${greenCount}/${target} unanimous` : ''}.`,
      reviews: proposal.reviews,
    })
    await yieldToUi()
    batchExposure += proposal.qty * proposal.price
    reservedClass.set(
      setup.instrument.cls,
      (reservedClass.get(setup.instrument.cls) ?? 0) + proposal.qty * proposal.price,
    )
    batchPositions += 1
    batchTrades += 1
  }

  if (proposals.length === 0) {
    notify({
      phase: 'done',
      message:
        `Desk finished: no reviewed setup could be sized. ${skipped.slice(0, 2).join(' · ')}`.trim(),
    })
    return {
      ok: false,
      error: `The risk governor blocked every candidate. ${skipped.slice(0, 2).join(' · ')}`,
      candidates: ranked.map((setup) => setup.candidate),
    }
  }

  notify({
    phase: 'done',
    message: `Desk finished: ${proposals.length} reviewed setup${proposals.length === 1 ? '' : 's'} prepared for execution${greenCount > 0 ? `, ${greenCount} unanimous` : ''}.`,
  })
  return {
    ok: true,
    proposals,
    candidates: ranked.map((setup) => setup.candidate),
    target,
    green: greenCount,
    scanned: input.instruments.length,
    skipped,
  }
}
