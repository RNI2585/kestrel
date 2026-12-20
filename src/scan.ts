import {
  STRATEGIES,
  marketCondition,
  matchStrategyFromSignals,
  signalFor,
  tradesClass,
  type BotConfig,
  type MarketRegime,
  type Signal,
  type StrategyMatch,
  type StrategyId,
} from './bot'
import { changePct, pipSize, type AssetClass, type Instrument } from './market'

/** One strategy's read on one instrument, kept for the scan's vote column. */
export interface Vote {
  strategy: StrategyId
  name: string
  dir: -1 | 0 | 1
  note: string
}

export interface ScanRow {
  instrument: Instrument
  /** Null until a provider supplies a real previous close. */
  change: number | null
  votes: Vote[]
  bulls: number
  bears: number
  /** 0–100: 50 is a dead split, 100 is every strategy pointing up. */
  score: number
  bias: 'Bullish' | 'Bearish' | 'Mixed'
  regime: MarketRegime
  /** Average absolute move per tick, in percent — how much room a stop needs. */
  atrPct: number
  recommendation: StrategyMatch
}

/**
 * Runs every strategy over every instrument in the enabled classes and ranks
 * them by agreement. This is the desk's decision engine: the bot itself trades
 * one strategy, while the scan shows where the whole toolbox points.
 */
export function scanMarkets(
  instruments: Instrument[],
  bot: BotConfig,
  filter: AssetClass | 'All',
  options: { requireVerified?: boolean } = {},
): ScanRow[] {
  const rows: ScanRow[] = []

  for (const instrument of instruments) {
    if (filter !== 'All' && instrument.cls !== filter) continue
    if (options.requireVerified && !instrument.historyVerified) continue
    const pip = pipSize(instrument.price, instrument.cls)
    // The pip model only reads FX and crypto, so it stays out of the vote on
    // markets it cannot trade rather than counting as a flat opinion.
    const signals: Partial<Record<StrategyId, Pick<Signal, 'dir' | 'note'>>> = {}
    const votes: Vote[] = STRATEGIES.filter((s) => tradesClass(s.id, instrument.cls)).map((s) => {
      const signal = signalFor(
        s.id,
        instrument.history,
        bot.params[s.id],
        pip,
        instrument.historyBars,
      )
      signals[s.id] = signal
      return { strategy: s.id, name: s.name, dir: signal.dir, note: signal.note }
    })
    const condition = marketCondition(instrument.history)
    const recommendation = matchStrategyFromSignals(instrument, condition, signals)
    const bulls = votes.filter((v) => v.dir > 0).length
    const bears = votes.filter((v) => v.dir < 0).length
    const totalVotes = Math.max(1, votes.length)
    const score = Math.round(50 + ((bulls - bears) / totalVotes) * 50)
    rows.push({
      instrument,
      change: changePct(instrument),
      votes,
      bulls,
      bears,
      score,
      bias: bulls > bears ? 'Bullish' : bears > bulls ? 'Bearish' : 'Mixed',
      regime: condition.regime,
      atrPct: condition.volatilityPct,
      recommendation,
    })
  }

  rows.sort((a, b) => b.score - a.score || Math.abs(b.change ?? 0) - Math.abs(a.change ?? 0))
  return rows
}
