import { optionContractKey, optionStrike, type OptionContract, type OptionType } from './trade'

export const RISK_FREE_RATE = 0.04
const YEAR_MS = 365 * 24 * 60 * 60 * 1000
const MINUTE_TICKS_PER_YEAR = Math.sqrt(365 * 24 * 60)

/**
 * Instruments carry a per-tick volatility. Black-Scholes needs an annualized
 * number, so treat one tick as a minute and clamp the result to a plausible
 * range instead of letting a short simulation window imply a 500% vol.
 */
export function annualVolatility(tickVol: number): number {
  const annual = Number.isFinite(tickVol) ? tickVol * MINUTE_TICKS_PER_YEAR : 0
  return Math.min(2.5, Math.max(0.15, annual))
}

function normalCdf(value: number): number {
  const sign = value < 0 ? -1 : 1
  const x = Math.abs(value) / Math.SQRT2
  const t = 1 / (1 + 0.3275911 * x)
  const erf =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-x * x)
  return 0.5 * (1 + sign * erf)
}

export function optionIntrinsic(spot: number, strike: number, type: OptionType): number {
  return type === 'call' ? Math.max(0, spot - strike) : Math.max(0, strike - spot)
}

/** Black-Scholes premium for one unit of the underlying. */
export function optionPremium(
  spot: number,
  strike: number,
  years: number,
  volatility: number,
  type: OptionType,
  rate = RISK_FREE_RATE,
): number {
  if (!(spot > 0) || !(strike > 0)) return 0
  if (!(years > 0)) return optionIntrinsic(spot, strike, type)
  const vol = Math.max(0.0001, volatility)
  const sqrtT = Math.sqrt(years)
  const d1 = (Math.log(spot / strike) + (rate + (vol * vol) / 2) * years) / (vol * sqrtT)
  const d2 = d1 - vol * sqrtT
  const discount = Math.exp(-rate * years)
  if (type === 'call') return spot * normalCdf(d1) - strike * discount * normalCdf(d2)
  return strike * discount * normalCdf(-d2) - spot * normalCdf(-d1)
}

export function yearsToExpiry(expiry: number, now = Date.now()): number {
  return Math.max(0, (expiry - now) / YEAR_MS)
}

export interface OptionGreeks {
  delta: number
  gamma: number
  /** Per calendar day, per one unit of underlying. */
  theta: number
  /** Per one volatility point (1%). */
  vega: number
}

function normalPdf(value: number): number {
  return Math.exp(-0.5 * value * value) / Math.sqrt(2 * Math.PI)
}

/** Black-Scholes delta, gamma, theta and vega for one underlying unit. */
export function optionGreeks(
  spot: number,
  strike: number,
  years: number,
  volatility: number,
  type: OptionType,
  rate = RISK_FREE_RATE,
): OptionGreeks {
  if (!(spot > 0) || !(strike > 0) || !(years > 0)) {
    return { delta: 0, gamma: 0, theta: 0, vega: 0 }
  }
  const vol = Math.max(0.0001, volatility)
  const sqrtT = Math.sqrt(years)
  const d1 = (Math.log(spot / strike) + (rate + (vol * vol) / 2) * years) / (vol * sqrtT)
  const d2 = d1 - vol * sqrtT
  const pdf = normalPdf(d1)
  const discount = Math.exp(-rate * years)
  const delta = type === 'call' ? normalCdf(d1) : normalCdf(d1) - 1
  const gamma = pdf / (spot * vol * sqrtT)
  const theta =
    (-spot * pdf * vol) / (2 * sqrtT) / 365 +
    (type === 'call'
      ? (-rate * strike * discount * normalCdf(d2)) / 365
      : (rate * strike * discount * normalCdf(-d2)) / 365)
  const vega = (spot * pdf * sqrtT) / 100
  return { delta, gamma, theta, vega }
}

/** Provider IVs are already annualized; keep them inside a plausible band. */
export function annualImpliedVolatility(value: number): number {
  return Math.min(5, Math.max(0.01, value))
}

/** Greeks for a contract, preferring provider IV when the chain supplies it. */
export function optionGreeksFor(
  contract: Pick<OptionContract, 'strike' | 'expiry' | 'type'>,
  spot: number,
  tickVol: number,
  now = Date.now(),
  impliedVolatility?: number,
): OptionGreeks {
  const volatility =
    impliedVolatility && impliedVolatility > 0
      ? annualImpliedVolatility(impliedVolatility)
      : annualVolatility(tickVol)
  return optionGreeks(
    spot,
    contract.strike,
    yearsToExpiry(contract.expiry, now),
    volatility,
    contract.type,
  )
}

/** Marks a contract from the live underlying and its current volatility. */
export function optionMark(
  contract: Pick<OptionContract, 'strike' | 'expiry' | 'type'>,
  spot: number,
  tickVol: number,
  now = Date.now(),
): number {
  return optionPremium(
    spot,
    contract.strike,
    yearsToExpiry(contract.expiry, now),
    annualVolatility(tickVol),
    contract.type,
  )
}

export function optionKey(
  contract: Pick<OptionContract, 'underlying' | 'type' | 'strike' | 'expiry'>,
): string {
  return optionContractKey(contract)
}

/** Stable contract label; the expiry keeps equal strikes from different months distinct. */
export function optionContractLabel(
  contract: Pick<OptionContract, 'underlying' | 'type' | 'strike' | 'expiry'>,
): string {
  const suffix = contract.type === 'call' ? 'C' : 'P'
  const date = new Date(contract.expiry)
  const expiry = Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : '—'
  return `${contract.underlying} ${optionStrike(contract.strike)}${suffix} ${expiry}`
}
