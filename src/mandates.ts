/** Tunable thresholds for the five-agent review. */
export interface AgentMandates {
  /** ATLAS revises a range wider than this for a mean-reversion setup. */
  atlasRangePct: number
  /** ATLAS allows a wider range for a trend-following setup. */
  atlasTrendRangePct: number
  /** VOLT's minimum reward-to-risk. */
  voltMinRr: number
  /** VOLT's minimum stop distance as a percent of entry. */
  voltMinStopPct: number
  /** How far a proposal's R:R may drift from the armed model. */
  voltRrTolerance: number
  /** How far a proposal's stop may drift from the armed model, in points. */
  voltStopTolerancePct: number
  /** DELTA's hard ceiling for the model's per-trade risk budget. */
  deltaMaxRiskPct: number
  /** DELTA's ceiling for worst-case loss on one leg, as a percent of equity. */
  deltaMaxTradeLossPct: number
  /** DELTA's concentration ceiling for one position, as a percent of equity. */
  deltaMaxPositionPct: number
  /** TAURUS revises when the day move is larger than this. */
  taurusMaxDayMovePct: number
  /** TAURUS treats a trend entry above this range position as continuation. */
  taurusTrendMinRangePct: number
  /** TAURUS still caps that continuation exception at this day move. */
  taurusTrendMaxDayMovePct: number
  /** TAURUS's general range-edge warning threshold. */
  taurusRangeEdgePct: number
  /** TAURUS uses a news score once its absolute value reaches this. */
  sentimentThreshold: number
}

export const DEFAULT_AGENT_MANDATES: AgentMandates = {
  atlasRangePct: 8,
  atlasTrendRangePct: 15,
  voltMinRr: 1.2,
  voltMinStopPct: 0.4,
  voltRrTolerance: 0.05,
  voltStopTolerancePct: 0.25,
  deltaMaxRiskPct: 3,
  deltaMaxTradeLossPct: 3,
  deltaMaxPositionPct: 12,
  taurusMaxDayMovePct: 4,
  taurusTrendMinRangePct: 92,
  taurusTrendMaxDayMovePct: 4,
  taurusRangeEdgePct: 92,
  sentimentThreshold: 0.25,
}

const MANDATE_LIMITS: Record<keyof AgentMandates, { min: number; max: number }> = {
  atlasRangePct: { min: 1, max: 100 },
  atlasTrendRangePct: { min: 1, max: 150 },
  voltMinRr: { min: 0.5, max: 10 },
  voltMinStopPct: { min: 0.01, max: 10 },
  voltRrTolerance: { min: 0, max: 2 },
  voltStopTolerancePct: { min: 0, max: 5 },
  deltaMaxRiskPct: { min: 0.1, max: 20 },
  deltaMaxTradeLossPct: { min: 0.1, max: 20 },
  deltaMaxPositionPct: { min: 1, max: 100 },
  taurusMaxDayMovePct: { min: 0.5, max: 50 },
  taurusTrendMinRangePct: { min: 50, max: 100 },
  taurusTrendMaxDayMovePct: { min: 0.5, max: 50 },
  taurusRangeEdgePct: { min: 50, max: 100 },
  sentimentThreshold: { min: 0, max: 1 },
}

/** Coerces a stored or partially edited mandate object field by field. */
export function clampMandates(source: Partial<AgentMandates> | undefined | null): AgentMandates {
  const mandates: AgentMandates = { ...DEFAULT_AGENT_MANDATES }
  if (!source || typeof source !== 'object') return mandates
  for (const key of Object.keys(MANDATE_LIMITS) as (keyof AgentMandates)[]) {
    const value = source[key]
    if (typeof value === 'number' && Number.isFinite(value)) {
      const limit = MANDATE_LIMITS[key]
      mandates[key] = Math.min(limit.max, Math.max(limit.min, value))
    }
  }
  return mandates
}
