import type { OHLCV } from '@luxalgo/vela'
import { pipLabel, pipSize, type AssetClass, type Instrument } from './market'
import {
  applyOrder,
  optionMarketValue,
  portfolioEquity,
  shortLiability,
  type Fill,
  type IndicatorReading,
  type OptionContract,
  type Portfolio,
} from './trade'
import { optionIntrinsic } from './options'
import type { ExitBook } from './exits'

export type StrategyId =
  | 'momentum'
  | 'meanrev'
  | 'breakout'
  | 'rsi'
  | 'macd'
  | 'dip'
  | 'scalp'
  | 'pips'
  | 'support'
  | 'ict'
  | 'sma'
  | 'tma'
  | 'channel'
  | 'pricemom'
  | 'multimean'
  | 'knn'
  | 'alphacombo'
  | 'rsq'
  | 'hp'
  | 'volrev'

/** The money settings that travel with a strategy. */
export interface RiskSettings {
  riskPct: number
  stopLossPct: number
  takeProfitPct: number
  /** Trailing distance in percent. Missing or 0 leaves a fixed stop. */
  trailPct?: number
}

/** One knob a strategy exposes. Values are stored as numbers in the bot config. */
export interface ParamDef {
  key: string
  label: string
  min: number
  max: number
  step: number
  value: number
  unit?: string
}

export type StrategyParams = Partial<Record<StrategyId, Record<string, number>>>

export interface BotConfig {
  running: boolean
  strategy: StrategyId
  /** Keep one armed model, or select a suitable model independently per market. */
  strategyMode: 'fixed' | 'market-fit'
  /** Prevents older allocation-sized risk settings from being reinterpreted. */
  riskSizingVersion: 1
  maxAllocPct: number
  /** Risk, stop and target per strategy, so switching strategies swaps the exits too. */
  riskPrefs: Partial<Record<StrategyId, RiskSettings>>
  classes: AssetClass[]
  /** Per-strategy tuning. Anything missing falls back to the defaults below. */
  params: StrategyParams
  /** Send the bot's orders to the routed venue instead of filling them locally. */
  routeToBroker: boolean
}

export const DEFAULT_BOT: BotConfig = {
  running: false,
  strategy: 'momentum',
  strategyMode: 'fixed',
  riskSizingVersion: 1,
  riskPrefs: {},
  maxAllocPct: 60,
  classes: ['Stocks', 'Metals', 'Crypto', 'Fx', 'Energy'],
  params: {},
  routeToBroker: false,
}

/**
 * Starting exits for each strategy. A trend trade needs room to run, while a
 * scalp is cut quickly, so the numbers travel with the strategy rather than
 * with the terminal.
 */
export const DEFAULT_RISK: Record<StrategyId, RiskSettings> = {
  momentum: { riskPct: 1, stopLossPct: 2.5, takeProfitPct: 6 },
  meanrev: { riskPct: 1, stopLossPct: 2, takeProfitPct: 4 },
  breakout: { riskPct: 1, stopLossPct: 2.5, takeProfitPct: 8 },
  rsi: { riskPct: 1, stopLossPct: 2, takeProfitPct: 5 },
  macd: { riskPct: 1, stopLossPct: 2.5, takeProfitPct: 6 },
  dip: { riskPct: 1, stopLossPct: 3, takeProfitPct: 5 },
  scalp: { riskPct: 0.5, stopLossPct: 1, takeProfitPct: 2 },
  pips: { riskPct: 1, stopLossPct: 1.2, takeProfitPct: 3 },
  support: { riskPct: 0.75, stopLossPct: 2, takeProfitPct: 4 },
  ict: { riskPct: 0.5, stopLossPct: 2.5, takeProfitPct: 5 },
  sma: { riskPct: 0.75, stopLossPct: 2, takeProfitPct: 5 },
  tma: { riskPct: 0.75, stopLossPct: 2.5, takeProfitPct: 6 },
  channel: { riskPct: 0.75, stopLossPct: 2.5, takeProfitPct: 7 },
  pricemom: { riskPct: 0.75, stopLossPct: 2.5, takeProfitPct: 6 },
  multimean: { riskPct: 0.75, stopLossPct: 2, takeProfitPct: 4 },
  knn: { riskPct: 0.5, stopLossPct: 2.5, takeProfitPct: 5 },
  alphacombo: { riskPct: 0.75, stopLossPct: 2.5, takeProfitPct: 6 },
  rsq: { riskPct: 0.75, stopLossPct: 2.5, takeProfitPct: 6 },
  hp: { riskPct: 0.75, stopLossPct: 2.5, takeProfitPct: 6 },
  volrev: { riskPct: 0.5, stopLossPct: 2, takeProfitPct: 4 },
}

export const PARAM_DEFS: Record<StrategyId, ParamDef[]> = {
  momentum: [
    { key: 'fast', label: 'Fast average', min: 4, max: 40, step: 1, value: 12, unit: ' ticks' },
    { key: 'slow', label: 'Slow average', min: 20, max: 120, step: 2, value: 48, unit: ' ticks' },
    {
      key: 'edge',
      label: 'Trigger spread',
      min: 0.05,
      max: 0.6,
      step: 0.05,
      value: 0.15,
      unit: '%',
    },
  ],
  meanrev: [
    { key: 'window', label: 'Mean window', min: 10, max: 90, step: 2, value: 30, unit: ' ticks' },
    { key: 'z', label: 'Entry z-score', min: 0.5, max: 3, step: 0.1, value: 1.1, unit: 'σ' },
  ],
  breakout: [
    { key: 'window', label: 'Range window', min: 12, max: 120, step: 4, value: 40, unit: ' ticks' },
  ],
  rsi: [
    { key: 'period', label: 'RSI period', min: 5, max: 30, step: 1, value: 14, unit: ' ticks' },
    { key: 'low', label: 'Oversold below', min: 10, max: 45, step: 1, value: 30 },
    { key: 'high', label: 'Overbought above', min: 55, max: 90, step: 1, value: 70 },
  ],
  macd: [
    { key: 'fast', label: 'Fast EMA', min: 3, max: 20, step: 1, value: 12 },
    { key: 'slow', label: 'Slow EMA', min: 10, max: 50, step: 1, value: 26 },
    { key: 'signal', label: 'Signal EMA', min: 3, max: 20, step: 1, value: 9 },
  ],
  dip: [
    { key: 'look', label: 'High lookback', min: 20, max: 160, step: 4, value: 80, unit: ' ticks' },
    { key: 'drop', label: 'Dip depth', min: 0.4, max: 4, step: 0.1, value: 1.2, unit: '%' },
    { key: 'turn', label: 'Turn window', min: 2, max: 10, step: 1, value: 3, unit: ' ticks' },
    { key: 'exit', label: 'Exit near high', min: 0.1, max: 1.5, step: 0.1, value: 0.3, unit: '%' },
  ],
  scalp: [
    { key: 'burst', label: 'Burst window', min: 2, max: 8, step: 1, value: 3, unit: ' ticks' },
    {
      key: 'punch',
      label: 'Punch threshold',
      min: 0.04,
      max: 0.5,
      step: 0.01,
      value: 0.12,
      unit: '%',
    },
    {
      key: 'fade',
      label: 'Cut when faded',
      min: 0.2,
      max: 1,
      step: 0.05,
      value: 0.5,
      unit: '× punch',
    },
  ],
  pips: [
    { key: 'window', label: 'Range window', min: 20, max: 160, step: 4, value: 60, unit: ' ticks' },
    { key: 'trigger', label: 'Breakout by', min: 2, max: 30, step: 1, value: 8, unit: ' pips' },
    { key: 'fade', label: 'Cut when faded', min: 2, max: 20, step: 1, value: 6, unit: ' pips' },
  ],
  support: [
    { key: 'look', label: 'Pivot lookback', min: 20, max: 160, step: 4, value: 80, unit: ' ticks' },
    {
      key: 'tolerance',
      label: 'Level proximity',
      min: 0.1,
      max: 1.5,
      step: 0.05,
      value: 0.5,
      unit: '%',
    },
  ],
  ict: [
    {
      key: 'look',
      label: 'Structure lookback',
      min: 20,
      max: 160,
      step: 4,
      value: 80,
      unit: ' ticks',
    },
    {
      key: 'pivot',
      label: 'Pivot confirmation',
      min: 1,
      max: 5,
      step: 1,
      value: 2,
      unit: ' ticks',
    },
  ],
  sma: [
    { key: 'window', label: 'Average window', min: 5, max: 80, step: 1, value: 20, unit: ' ticks' },
    {
      key: 'edge',
      label: 'Cross buffer',
      min: 0,
      max: 0.5,
      step: 0.05,
      value: 0.05,
      unit: '%',
    },
  ],
  tma: [
    { key: 'fast', label: 'Fast average', min: 3, max: 30, step: 1, value: 8, unit: ' ticks' },
    { key: 'mid', label: 'Middle average', min: 8, max: 60, step: 2, value: 21, unit: ' ticks' },
    { key: 'slow', label: 'Slow average', min: 20, max: 120, step: 2, value: 55, unit: ' ticks' },
  ],
  channel: [
    {
      key: 'window',
      label: 'Channel window',
      min: 12,
      max: 120,
      step: 4,
      value: 40,
      unit: ' ticks',
    },
    {
      key: 'edge',
      label: 'Breakout buffer',
      min: 0,
      max: 0.8,
      step: 0.05,
      value: 0.1,
      unit: '%',
    },
  ],
  pricemom: [
    {
      key: 'window',
      label: 'Momentum window',
      min: 5,
      max: 120,
      step: 1,
      value: 20,
      unit: ' ticks',
    },
    {
      key: 'threshold',
      label: 'Entry move',
      min: 0.1,
      max: 5,
      step: 0.1,
      value: 0.6,
      unit: '%',
    },
  ],
  multimean: [
    { key: 'fast', label: 'Short mean', min: 5, max: 40, step: 1, value: 12, unit: ' ticks' },
    { key: 'slow', label: 'Long mean', min: 20, max: 120, step: 2, value: 50, unit: ' ticks' },
    { key: 'z', label: 'Cluster z-score', min: 0.5, max: 3, step: 0.1, value: 1.2, unit: 'σ' },
  ],
  knn: [
    { key: 'window', label: 'Pattern length', min: 3, max: 16, step: 1, value: 6, unit: ' ticks' },
    { key: 'neighbors', label: 'Neighbours', min: 3, max: 30, step: 1, value: 10 },
    {
      key: 'threshold',
      label: 'Forecast edge',
      min: 0.01,
      max: 0.5,
      step: 0.01,
      value: 0.04,
      unit: '%',
    },
  ],
  alphacombo: [{ key: 'min', label: 'Votes needed', min: 1, max: 5, step: 1, value: 3 }],
  rsq: [
    { key: 'window', label: 'Trend window', min: 12, max: 120, step: 2, value: 40, unit: ' ticks' },
    {
      key: 'minR2',
      label: 'Minimum R²',
      min: 0.2,
      max: 0.95,
      step: 0.05,
      value: 0.5,
    },
  ],
  hp: [
    { key: 'window', label: 'HP window', min: 16, max: 80, step: 4, value: 40, unit: ' ticks' },
    {
      key: 'lambda',
      label: 'Smoothing λ',
      min: 10,
      max: 1600,
      step: 10,
      value: 100,
    },
    {
      key: 'edge',
      label: 'Trend buffer',
      min: 0.05,
      max: 1,
      step: 0.05,
      value: 0.15,
      unit: '%',
    },
  ],
  volrev: [
    { key: 'window', label: 'Volume window', min: 12, max: 120, step: 4, value: 40, unit: ' bars' },
    { key: 'spike', label: 'Volume spike', min: 1.2, max: 4, step: 0.1, value: 1.8, unit: '×' },
    {
      key: 'move',
      label: 'Reversal move',
      min: 0.1,
      max: 3,
      step: 0.1,
      value: 0.5,
      unit: '%',
    },
  ],
}

/** The knobs the chosen strategy exposes, for the panel and the backtest label. */
export function paramDefs(strategy: StrategyId): ParamDef[] {
  return PARAM_DEFS[strategy]
}

export function defaultParams(strategy: StrategyId): Record<string, number> {
  const out: Record<string, number> = {}
  for (const def of PARAM_DEFS[strategy]) out[def.key] = def.value
  return out
}

/** The live tuning for a strategy: saved overrides on top of the defaults. */
export function tunedParams(cfg: BotConfig): Record<string, number> {
  return { ...defaultParams(cfg.strategy), ...(cfg.params[cfg.strategy] ?? {}) }
}

/** The risk, stop and target one strategy trades with. */
export function riskFor(cfg: BotConfig, strategy: StrategyId): RiskSettings {
  return { ...DEFAULT_RISK[strategy], ...(cfg.riskPrefs[strategy] ?? {}) }
}

/** The risk, stop and target the chosen strategy trades with. */
export function activeRisk(cfg: BotConfig): RiskSettings {
  return riskFor(cfg, cfg.strategy)
}

/** Stores new exit settings against the chosen strategy. */
export function patchRisk(cfg: BotConfig, patch: Partial<RiskSettings>): BotConfig {
  const current = activeRisk(cfg)
  const next = { ...current, ...patch }
  const clamp = (value: number, fallback: number, min: number, max: number) =>
    Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
  const risk: RiskSettings = {
    riskPct: clamp(next.riskPct, current.riskPct, 0.01, 3),
    stopLossPct: clamp(next.stopLossPct, current.stopLossPct, 1, 10),
    takeProfitPct: clamp(next.takeProfitPct, current.takeProfitPct, 2, 25),
  }
  if (next.trailPct !== undefined) {
    risk.trailPct = clamp(next.trailPct, current.trailPct ?? 0, 0, 50)
  }
  return {
    ...cfg,
    riskPrefs: { ...cfg.riskPrefs, [cfg.strategy]: risk },
  }
}

/** Exits for a replay that should not use the strategy's saved settings. */
export function withRisk(cfg: BotConfig, settings: RiskSettings): BotConfig {
  const riskPrefs =
    cfg.strategyMode === 'market-fit'
      ? Object.fromEntries(STRATEGIES.map(({ id }) => [id, { ...settings }]))
      : { ...cfg.riskPrefs, [cfg.strategy]: { ...settings } }
  return { ...cfg, riskPrefs: { ...cfg.riskPrefs, ...riskPrefs } }
}

export const STRATEGIES: { id: StrategyId; name: string; blurb: string }[] = [
  {
    id: 'momentum',
    name: 'Trend following',
    blurb: 'Buys when the short average lifts above the long average and sells when it falls back.',
  },
  {
    id: 'meanrev',
    name: 'Mean reversion',
    blurb:
      'Statistical mean reversion: buys z-score stretches below the rolling mean and sells stretches above it; the setup log also shows the fitted half-life.',
  },
  {
    id: 'breakout',
    name: 'Breakout',
    blurb: 'Buys a fresh high on the recent range and sells a fresh low.',
  },
  {
    id: 'rsi',
    name: 'RSI reversal',
    blurb: 'Buys when RSI falls under the oversold line and sells it climbing past overbought.',
  },
  {
    id: 'macd',
    name: 'MACD crossover',
    blurb: 'Buys when the MACD line crosses above its signal line and sells the cross back down.',
  },
  {
    id: 'dip',
    name: 'Dip buyer',
    blurb: 'Waits for a dip off the recent high and buys once price turns back up.',
  },
  {
    id: 'scalp',
    name: 'Scalping',
    blurb:
      'Buys a fast punch up over a few ticks and cuts the moment the punch fades, holding moments rather than trends.',
  },
  {
    id: 'pips',
    name: 'Pip breakout',
    blurb:
      'FX and crypto only: buys a fresh high by a set number of pips and leaves once price fades the same way off that high.',
  },
  {
    id: 'support',
    name: 'Support / resistance',
    blurb:
      'Uses confirmed close pivots as levels and looks for a small close-based reversal near support or resistance.',
  },
  {
    id: 'ict',
    name: 'ICT structure (close proxy)',
    blurb:
      'Reads confirmed swing closes, then uses verified OHLC wicks for sweeps and reclaims when the chart has them.',
  },
  {
    id: 'sma',
    name: 'Single moving average',
    blurb: 'Buys a close crossing above one moving average and sells a close crossing below it.',
  },
  {
    id: 'tma',
    name: 'Three moving averages',
    blurb: 'Requires the fast, middle and slow averages to stack in trend order before entry.',
  },
  {
    id: 'channel',
    name: 'Channel breakout',
    blurb: 'Trades a close outside the prior Donchian high or low, with a small buffer.',
  },
  {
    id: 'pricemom',
    name: 'Price momentum',
    blurb: 'Buys when the lookback return clears a positive threshold and sells the negative move.',
  },
  {
    id: 'multimean',
    name: 'Multi-cluster mean reversion',
    blurb: 'Waits for short and long z-score clusters to agree before fading a stretch.',
  },
  {
    id: 'knn',
    name: 'KNN pattern',
    blurb:
      'Matches the latest return window to similar historical windows and trades the average next move.',
  },
  {
    id: 'alphacombo',
    name: 'Alpha combo',
    blurb: 'Counts aligned votes across the price-based model book and enters on agreement.',
  },
  {
    id: 'rsq',
    name: 'R-squared trend',
    blurb: 'Trades a log-price trend only when its R-squared clears a quality threshold.',
  },
  {
    id: 'hp',
    name: 'HP-filter trend',
    blurb: 'Uses a Hodrick-Prescott trend to separate the slow trend from the current stretch.',
  },
  {
    id: 'volrev',
    name: 'Volume reversal',
    blurb:
      'Fades a sharp move when volume spikes; without OHLCV bars it falls back to a close-only proxy.',
  },
]

/**
 * Strategies that only make sense on some markets. The pip model works on
 * currency and crypto quotes, where a pip is a known unit, and the bot skips
 * every other class while it is armed.
 */
export const STRATEGY_CLASSES: Partial<Record<StrategyId, AssetClass[]>> = {
  pips: ['Fx', 'Crypto'],
}

/** Whether a strategy trades this asset class at all. */
export function tradesClass(strategy: StrategyId, cls: AssetClass): boolean {
  const allowed = STRATEGY_CLASSES[strategy]
  return !allowed || allowed.includes(cls)
}

const COOLDOWN_TICKS = 8
/** Scalping is meant to trade often, so it rests a symbol for far fewer scans. */
const SCALP_COOLDOWN_TICKS = 3

function cooldownFor(strategy: StrategyId): number {
  return strategy === 'scalp' ? SCALP_COOLDOWN_TICKS : COOLDOWN_TICKS
}

function sma(history: number[], n: number): number | null {
  if (history.length < n) return null
  let sum = 0
  for (let i = history.length - n; i < history.length; i++) sum += history[i]
  return sum / n
}

/** Ornstein-Uhlenbeck half-life from a lagged price regression, in ticks. */
function meanReversionHalfLife(history: number[], n: number): number | null {
  if (history.length < n + 1 || n < 4) return null
  let sx = 0
  let sy = 0
  let sxx = 0
  let sxy = 0
  let count = 0
  for (let i = history.length - n; i < history.length; i += 1) {
    const x = history[i - 1]
    const y = history[i] - history[i - 1]
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    sx += x
    sy += y
    sxx += x * x
    sxy += x * y
    count += 1
  }
  if (count < 4) return null
  const denominator = count * sxx - sx * sx
  if (!(Math.abs(denominator) > 1e-12)) return null
  const slope = (count * sxy - sx * sy) / denominator
  const phi = 1 + slope
  if (!(phi > 0 && phi < 1)) return null
  return -Math.log(2) / Math.log(phi)
}

export interface Signal {
  dir: -1 | 0 | 1
  note: string
}

export type MarketRegime = 'Uptrend' | 'Downtrend' | 'Ranging' | 'High volatility' | 'Warming up'

export interface MarketCondition {
  regime: MarketRegime
  volatilityPct: number
}

export interface StrategyMatch extends MarketCondition {
  strategy: StrategyId | null
  dir: -1 | 0 | 1
  reason: string
}

interface SwingPoint {
  index: number
  price: number
}

interface SwingLevels {
  highs: SwingPoint[]
  lows: SwingPoint[]
}

function confirmedSwings(history: number[], lookback: number, radius: number): SwingLevels {
  const highs: SwingPoint[] = []
  const lows: SwingPoint[] = []
  const start = Math.max(radius, history.length - lookback - radius)
  const end = history.length - radius

  for (let index = start; index < end; index++) {
    const value = history[index]
    let isHigh = true
    let isLow = true
    for (let offset = 1; offset <= radius; offset++) {
      if (value <= history[index - offset] || value < history[index + offset]) isHigh = false
      if (value >= history[index - offset] || value > history[index + offset]) isLow = false
    }
    if (isHigh) highs.push({ index, price: value })
    if (isLow) lows.push({ index, price: value })
  }
  return { highs, lows }
}

function latestSwing(points: SwingPoint[]): SwingPoint | null {
  return points.length > 0 ? points[points.length - 1] : null
}

function supportResistanceLevels(
  history: number[],
  lookback: number,
  radius = 2,
): { support: number | null; resistance: number | null } {
  const last = history[history.length - 1]
  if (history.length < radius * 2 + 5 || !Number.isFinite(last)) {
    return { support: null, resistance: null }
  }
  const swings = confirmedSwings(history, lookback, radius)
  const supports = swings.lows.filter((point) => point.price <= last)
  const resistances = swings.highs.filter((point) => point.price >= last)
  return {
    support: supports.length > 0 ? Math.max(...supports.map((point) => point.price)) : null,
    resistance:
      resistances.length > 0 ? Math.min(...resistances.map((point) => point.price)) : null,
  }
}

interface IctCloseStructure {
  swingHigh: number
  swingLow: number
  dir: -1 | 0 | 1
  event: string
}

/** ICT structure from full candles: wick sweeps and reclaims, not just closes. */
function ictWickStructure(
  bars: OHLCV[],
  lookback: number,
  radius: number,
): IctCloseStructure | null {
  if (bars.length < radius * 2 + 5) return null
  const start = Math.max(radius, bars.length - lookback - radius)
  const end = bars.length - radius
  let swingHigh = Number.NEGATIVE_INFINITY
  let swingLow = Number.POSITIVE_INFINITY

  for (let index = start; index < end; index += 1) {
    const bar = bars[index]
    let isHigh = true
    let isLow = true
    for (let offset = 1; offset <= radius; offset += 1) {
      if (bar.high <= bars[index - offset].high || bar.high < bars[index + offset].high) {
        isHigh = false
      }
      if (bar.low >= bars[index - offset].low || bar.low > bars[index + offset].low) {
        isLow = false
      }
    }
    if (isHigh) swingHigh = Math.max(swingHigh, bar.high)
    if (isLow) swingLow = Math.min(swingLow, bar.low)
  }

  if (!Number.isFinite(swingHigh) || !Number.isFinite(swingLow)) return null
  const last = bars[bars.length - 1]
  if (!last) return null
  if (last.low < swingLow && last.close > swingLow) {
    return {
      swingHigh,
      swingLow,
      dir: 1,
      event: 'Bullish wick sweep and reclaim',
    }
  }
  if (last.high > swingHigh && last.close < swingHigh) {
    return {
      swingHigh,
      swingLow,
      dir: -1,
      event: 'Bearish wick sweep and rejection',
    }
  }
  if (last.close > swingHigh) {
    return { swingHigh, swingLow, dir: 1, event: 'Bullish structure break' }
  }
  if (last.close < swingLow) {
    return { swingHigh, swingLow, dir: -1, event: 'Bearish structure break' }
  }
  return { swingHigh, swingLow, dir: 0, event: 'No new OHLC structure event' }
}

function ictCloseStructure(
  history: number[],
  lookback: number,
  radius: number,
): IctCloseStructure | null {
  if (
    history.length < radius * 2 + 5 ||
    history.some((value) => !Number.isFinite(value) || value <= 0)
  ) {
    return null
  }
  const swings = confirmedSwings(history, lookback, radius)
  const high = latestSwing(swings.highs)
  const low = latestSwing(swings.lows)
  if (!high || !low || history.length < 2) return null

  const previous = history[history.length - 2]
  const last = history[history.length - 1]
  if (previous < low.price && last >= low.price) {
    return {
      swingHigh: high.price,
      swingLow: low.price,
      dir: 1,
      event: 'Bullish failed-break sweep proxy',
    }
  }
  if (previous > high.price && last <= high.price) {
    return {
      swingHigh: high.price,
      swingLow: low.price,
      dir: -1,
      event: 'Bearish failed-break sweep proxy',
    }
  }
  if (previous <= high.price && last > high.price) {
    return {
      swingHigh: high.price,
      swingLow: low.price,
      dir: 1,
      event: 'Bullish structure break',
    }
  }
  if (previous >= low.price && last < low.price) {
    return {
      swingHigh: high.price,
      swingLow: low.price,
      dir: -1,
      event: 'Bearish structure break',
    }
  }
  return {
    swingHigh: high.price,
    swingLow: low.price,
    dir: 0,
    event: 'No new close-based structure event',
  }
}

function rsi(history: number[], n: number): number | null {
  if (history.length < n + 1) return null
  let gains = 0
  let losses = 0
  for (let i = history.length - n; i < history.length; i++) {
    const diff = history[i] - history[i - 1]
    if (diff >= 0) gains += diff
    else losses -= diff
  }
  if (losses === 0) return gains === 0 ? 50 : 100
  const rs = gains / losses
  return 100 - 100 / (1 + rs)
}

/** Exponential moving averages, each starting at the first full window. */
function emaSeries(values: number[], n: number): number[] {
  if (values.length < n) return []
  const k = 2 / (n + 1)
  let prev = 0
  for (let i = 0; i < n; i++) prev += values[i]
  prev /= n
  const out = [prev]
  for (let i = n; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k)
    out.push(prev)
  }
  return out
}

function macd(
  history: number[],
  fast: number,
  slow: number,
  signal: number,
): { hist: number; prevHist: number } | null {
  if (!(fast > 0) || !(slow > fast) || !(signal > 0)) return null
  const fastEma = emaSeries(history, fast)
  const slowEma = emaSeries(history, slow)
  if (slowEma.length < signal + 1) return null
  const offset = slow - fast
  const line: number[] = []
  for (let i = 0; i < slowEma.length; i++) line.push(fastEma[i + offset] - slowEma[i])
  const signalEma = emaSeries(line, signal)
  if (signalEma.length < 2) return null
  return {
    hist: line[line.length - 1] - signalEma[signalEma.length - 1],
    prevHist: line[line.length - 2] - signalEma[signalEma.length - 2],
  }
}

function zScore(history: number[], n: number): { z: number; mean: number; sd: number } | null {
  if (history.length < n || n < 2) return null
  const mean = sma(history, n)
  if (mean === null) return null
  let variance = 0
  for (let i = history.length - n; i < history.length; i++) variance += (history[i] - mean) ** 2
  const sd = Math.sqrt(variance / n) || 1e-9
  return { z: (history[history.length - 1] - mean) / sd, mean, sd }
}

/** Least-squares fit of log price against time, with the R-squared of that fit. */
function linearTrend(values: number[]): { slope: number; r2: number } | null {
  const n = values.length
  if (n < 3 || values.some((value) => !Number.isFinite(value) || value <= 0)) return null
  const y = values.map((value) => Math.log(value))
  const xMean = (n - 1) / 2
  const yMean = y.reduce((sum, value) => sum + value, 0) / n
  let sxx = 0
  let sxy = 0
  let syy = 0
  for (let i = 0; i < n; i++) {
    const dx = i - xMean
    const dy = y[i] - yMean
    sxx += dx * dx
    sxy += dx * dy
    syy += dy * dy
  }
  if (!(sxx > 1e-12) || !(syy > 1e-12)) return null
  const slope = sxy / sxx
  const r2 = Math.max(0, Math.min(1, (sxy * sxy) / (sxx * syy)))
  return { slope, r2 }
}

function solveLinear(matrix: number[][], vector: number[]): number[] {
  const n = vector.length
  const rows = matrix.map((row, i) => [...row, vector[i]])
  for (let col = 0; col < n; col++) {
    let pivot = col
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(rows[row][col]) > Math.abs(rows[pivot][col])) pivot = row
    }
    if (Math.abs(rows[pivot][col]) < 1e-12) return vector.slice()
    if (pivot !== col) [rows[col], rows[pivot]] = [rows[pivot], rows[col]]
    const divisor = rows[col][col]
    for (let c = col; c <= n; c++) rows[col][c] /= divisor
    for (let row = 0; row < n; row++) {
      if (row === col) continue
      const factor = rows[row][col]
      if (factor === 0) continue
      for (let c = col; c <= n; c++) rows[row][c] -= factor * rows[col][c]
    }
  }
  return rows.map((row) => row[n])
}

/** Hodrick-Prescott trend for the supplied window. */
function hpTrend(values: number[], lambda: number): number[] {
  const n = values.length
  if (n < 3) return values.slice()
  const matrix = Array.from({ length: n }, () => Array<number>(n).fill(0))
  for (let i = 0; i < n; i++) matrix[i][i] = 1
  for (let i = 0; i < n - 2; i++) {
    const index = [i, i + 1, i + 2]
    const coef = [1, -2, 1]
    for (let a = 0; a < 3; a++) {
      for (let b = 0; b < 3; b++) matrix[index[a]][index[b]] += lambda * coef[a] * coef[b]
    }
  }
  return solveLinear(matrix, values.slice())
}

/** Nearest-neighbour forecast from the latest return window. */
function knnForecast(
  history: number[],
  window: number,
  neighbors: number,
): { forecast: number; distance: number } | null {
  if (history.length < window * 3 || history.some((value) => !(value > 0))) return null
  const returns: number[] = []
  for (let i = 1; i < history.length; i++) returns.push(Math.log(history[i] / history[i - 1]))
  if (returns.length < window * 2 + 1) return null
  const current = returns.slice(-window)
  const candidates: { distance: number; forward: number }[] = []
  for (let end = window; end < returns.length - 1; end++) {
    let distance = 0
    for (let j = 0; j < window; j++) {
      const diff = returns[end - window + j] - current[j]
      distance += diff * diff
    }
    candidates.push({ distance, forward: returns[end] })
  }
  if (candidates.length === 0) return null
  candidates.sort((a, b) => a.distance - b.distance)
  const chosen = candidates.slice(0, Math.max(1, Math.min(neighbors, candidates.length)))
  const average = chosen.reduce((sum, item) => sum + item.forward, 0) / chosen.length
  return { forecast: (Math.exp(average) - 1) * 100, distance: chosen[0].distance }
}

/** Volume-spike reversal; null when the feed has no usable volume. */
function volumeReversal(
  bars: OHLCV[],
  look: number,
  spike: number,
  movePct: number,
): Signal | null {
  if (bars.length < look + 2) return null
  const window = bars.slice(-look - 1, -1)
  const volumes = window
    .map((bar) => bar.volume)
    .filter((value): value is number => value !== undefined)
  if (volumes.length < Math.max(5, Math.floor(look / 2))) return null
  const average = volumes.reduce((sum, value) => sum + value, 0) / volumes.length
  const last = bars[bars.length - 1]
  const previous = bars[bars.length - 2]
  if (!(average > 0) || !last.volume) return null
  const ratio = last.volume / average
  const move = (last.close / previous.close - 1) * 100
  if (ratio >= spike && move <= -movePct) {
    return {
      dir: 1,
      note: `Volume ${ratio.toFixed(1)}× average after a ${move.toFixed(2)}% drop`,
    }
  }
  if (ratio >= spike && move >= movePct) {
    return {
      dir: -1,
      note: `Volume ${ratio.toFixed(1)}× average after a +${move.toFixed(2)}% pop`,
    }
  }
  return { dir: 0, note: `Volume ${ratio.toFixed(1)}× average; no reversal yet` }
}

export function signalFor(
  strategy: StrategyId,
  history: number[],
  tuning?: Record<string, number>,
  /** The instrument's pip, so pip-denominated rules read the right unit. */
  pip?: number,
  /** Verified OHLC bars, when available, so ICT rules can read wicks. */
  bars?: OHLCV[],
): Signal {
  const p = { ...defaultParams(strategy), ...(tuning ?? {}) }
  const last = history[history.length - 1]

  if (strategy === 'momentum') {
    const fastN = Math.max(2, Math.round(p.fast))
    const slowN = Math.max(3, Math.round(p.slow))
    if (fastN >= slowN) {
      return { dir: 0, note: 'Set the fast average shorter than the slow average' }
    }
    const fast = sma(history, fastN)
    const slow = sma(history, slowN)
    if (fast === null || slow === null) return { dir: 0, note: 'Warming up' }
    const spread = ((fast - slow) / slow) * 100
    if (spread > p.edge) {
      return {
        dir: 1,
        note: `Short average ${spread.toFixed(2)}% above the long average`,
      }
    }
    if (spread < -p.edge) {
      return {
        dir: -1,
        note: `Short average ${Math.abs(spread).toFixed(2)}% below the long average`,
      }
    }
    return { dir: 0, note: 'Averages flat' }
  }

  if (strategy === 'meanrev') {
    const n = Math.max(5, Math.round(p.window))
    const mean = sma(history, n)
    if (mean === null) return { dir: 0, note: 'Warming up' }
    let variance = 0
    for (let i = history.length - n; i < history.length; i++) {
      variance += (history[i] - mean) ** 2
    }
    const sd = Math.sqrt(variance / n) || 1e-9
    const z = (last - mean) / sd
    if (z < -p.z) return { dir: 1, note: `Stretched ${z.toFixed(2)}σ below the ${n}-tick mean` }
    if (z > p.z) return { dir: -1, note: `Stretched +${z.toFixed(2)}σ above the ${n}-tick mean` }
    return { dir: 0, note: `Price ${z >= 0 ? '+' : ''}${z.toFixed(2)}σ from the mean` }
  }

  if (strategy === 'rsi') {
    const period = Math.max(2, Math.round(p.period))
    const value = rsi(history, period)
    if (value === null) return { dir: 0, note: 'Warming up' }
    if (value < p.low) return { dir: 1, note: `RSI ${value.toFixed(1)} — oversold` }
    if (value > p.high) return { dir: -1, note: `RSI ${value.toFixed(1)} — overbought` }
    return { dir: 0, note: `RSI ${value.toFixed(1)} — inside the bands` }
  }

  if (strategy === 'macd') {
    const fastN = Math.max(2, Math.round(p.fast))
    const slowN = Math.max(3, Math.round(p.slow))
    const signalN = Math.max(2, Math.round(p.signal))
    if (fastN >= slowN) {
      return { dir: 0, note: 'Set the fast EMA shorter than the slow EMA' }
    }
    const m = macd(history, fastN, slowN, signalN)
    if (!m) return { dir: 0, note: 'Warming up' }
    if (m.hist > 0 && m.prevHist <= 0) {
      return { dir: 1, note: 'MACD crossed above its signal line' }
    }
    if (m.hist < 0 && m.prevHist >= 0) {
      return { dir: -1, note: 'MACD crossed below its signal line' }
    }
    return {
      dir: 0,
      note: `MACD histogram ${m.hist >= 0 ? '+' : ''}${m.hist.toFixed(4)}`,
    }
  }

  if (strategy === 'dip') {
    const look = Math.max(8, Math.round(p.look))
    const back = Math.max(1, Math.round(p.turn))
    if (history.length < look + back + 1) return { dir: 0, note: 'Warming up' }
    const high = Math.max(...history.slice(-look))
    const drop = ((high - last) / high) * 100
    const turning = last > history[history.length - 1 - back]
    if (drop >= p.drop && turning) {
      return { dir: 1, note: `${drop.toFixed(1)}% dip off the ${look}-tick high, turning up` }
    }
    if (drop <= p.exit) return { dir: -1, note: 'Back at the recent high' }
    return { dir: 0, note: `${drop.toFixed(1)}% below the ${look}-tick high` }
  }

  if (strategy === 'scalp') {
    const burst = Math.max(2, Math.round(p.burst))
    if (history.length < burst + 1) return { dir: 0, note: 'Warming up' }
    const move = (last / history[history.length - 1 - burst] - 1) * 100
    if (move >= p.punch) {
      return { dir: 1, note: `Scalp punch ${move.toFixed(2)}% in ${burst} ticks` }
    }
    if (move <= -p.punch * p.fade) {
      return { dir: -1, note: `Punch faded ${move.toFixed(2)}% — cutting the scalp` }
    }
    return { dir: 0, note: `Tape ${move >= 0 ? '+' : ''}${move.toFixed(2)}% in ${burst} ticks` }
  }

  if (strategy === 'pips') {
    const look = Math.max(8, Math.round(p.window))
    const step = pip && pip > 0 ? pip : pipSize(last)
    if (history.length < look + 1) return { dir: 0, note: 'Warming up' }
    const window = history.slice(-look - 1, -1)
    const high = Math.max(...window)
    const low = Math.min(...window)
    const above = (last - high) / step
    const below = (low - last) / step
    if (above >= p.trigger) {
      return { dir: 1, note: `Pushed ${above.toFixed(1)} pips over the ${look}-tick high` }
    }
    if (below >= p.trigger) {
      return { dir: -1, note: `Broke ${below.toFixed(1)} pips under the ${look}-tick low` }
    }
    const faded = (high - last) / step
    if (faded >= p.fade) {
      return { dir: -1, note: `Faded ${faded.toFixed(1)} pips off the ${look}-tick high` }
    }
    return {
      dir: 0,
      note: `${((last - low) / step).toFixed(1)} pips inside the ${look}-tick range`,
    }
  }

  if (strategy === 'support') {
    const look = Math.max(12, Math.round(p.look))
    if (history.length < 12 || !Number.isFinite(history[history.length - 2])) {
      return { dir: 0, note: 'Warming up' }
    }
    const levels = supportResistanceLevels(history, look)
    if (levels.support === null && levels.resistance === null) {
      return { dir: 0, note: 'Waiting for confirmed close pivots' }
    }
    const previous = history[history.length - 2]
    const supportDistance =
      levels.support === null
        ? Number.POSITIVE_INFINITY
        : ((last - levels.support) / levels.support) * 100
    const resistanceDistance =
      levels.resistance === null
        ? Number.POSITIVE_INFINITY
        : ((levels.resistance - last) / levels.resistance) * 100
    const atSupport = supportDistance >= 0 && supportDistance <= p.tolerance
    const atResistance = resistanceDistance >= 0 && resistanceDistance <= p.tolerance

    if (atSupport && last > previous && (!atResistance || supportDistance <= resistanceDistance)) {
      return { dir: 1, note: `Close turned up near support ${levels.support?.toFixed(4)}` }
    }
    if (atResistance && last < previous) {
      return { dir: -1, note: `Close turned down near resistance ${levels.resistance?.toFixed(4)}` }
    }
    if (atSupport)
      return {
        dir: 0,
        note: `Near support ${levels.support?.toFixed(4)}; waiting for a close reversal`,
      }
    if (atResistance) {
      return {
        dir: 0,
        note: `Near resistance ${levels.resistance?.toFixed(4)}; waiting for a close reversal`,
      }
    }
    return { dir: 0, note: 'Price is between the nearest confirmed levels' }
  }

  if (strategy === 'ict') {
    const look = Math.max(12, Math.round(p.look))
    const radius = Math.max(1, Math.round(p.pivot))
    const structure =
      (bars ? ictWickStructure(bars, look, radius) : null) ??
      ictCloseStructure(history, look, radius)
    if (!structure) return { dir: 0, note: 'Warming up: waiting for confirmed swing closes' }
    return { dir: structure.dir, note: structure.event }
  }

  if (strategy === 'sma') {
    const n = Math.max(5, Math.round(p.window))
    if (history.length < n + 1) return { dir: 0, note: 'Warming up' }
    const ma = sma(history, n)
    const previousMa = sma(history.slice(0, -1), n)
    if (ma === null || previousMa === null) return { dir: 0, note: 'Warming up' }
    const previous = history[history.length - 2]
    const edge = Math.max(0, p.edge) / 100
    if (last > ma * (1 + edge) && previous <= previousMa * (1 + edge)) {
      return { dir: 1, note: `Close crossed above SMA(${n}) at ${ma.toFixed(4)}` }
    }
    if (last < ma * (1 - edge) && previous >= previousMa * (1 - edge)) {
      return { dir: -1, note: `Close crossed below SMA(${n}) at ${ma.toFixed(4)}` }
    }
    return {
      dir: 0,
      note: `Close ${last >= ma ? 'above' : 'below'} SMA(${n}) at ${ma.toFixed(4)}`,
    }
  }

  if (strategy === 'tma') {
    const fastN = Math.max(3, Math.round(p.fast))
    const midN = Math.max(fastN + 1, Math.round(p.mid))
    const slowN = Math.max(midN + 1, Math.round(p.slow))
    if (history.length < slowN) return { dir: 0, note: 'Warming up' }
    const fast = sma(history, fastN)
    const mid = sma(history, midN)
    const slow = sma(history, slowN)
    if (fast === null || mid === null || slow === null) return { dir: 0, note: 'Warming up' }
    if (fast > mid && mid > slow) {
      return { dir: 1, note: `Averages stacked up: ${fastN} > ${midN} > ${slowN}` }
    }
    if (fast < mid && mid < slow) {
      return { dir: -1, note: `Averages stacked down: ${fastN} < ${midN} < ${slowN}` }
    }
    return { dir: 0, note: 'Moving averages are not stacked in trend order' }
  }

  if (strategy === 'channel') {
    const look = Math.max(12, Math.round(p.window))
    if (history.length < look + 1) return { dir: 0, note: 'Warming up' }
    const window = history.slice(-look - 1, -1)
    const high = Math.max(...window)
    const low = Math.min(...window)
    const edge = Math.max(0, p.edge) / 100
    if (last > high * (1 + edge)) {
      return { dir: 1, note: `Close cleared the ${look}-tick channel high` }
    }
    if (last < low * (1 - edge)) {
      return { dir: -1, note: `Close broke the ${look}-tick channel low` }
    }
    return { dir: 0, note: `Inside the ${look}-tick channel` }
  }

  if (strategy === 'pricemom') {
    const look = Math.max(5, Math.round(p.window))
    if (history.length < look + 1) return { dir: 0, note: 'Warming up' }
    const move = (last / history[history.length - 1 - look] - 1) * 100
    if (move >= p.threshold) {
      return { dir: 1, note: `Price momentum +${move.toFixed(2)}% over ${look} ticks` }
    }
    if (move <= -p.threshold) {
      return { dir: -1, note: `Price momentum ${move.toFixed(2)}% over ${look} ticks` }
    }
    return { dir: 0, note: `Price momentum ${move >= 0 ? '+' : ''}${move.toFixed(2)}%` }
  }

  if (strategy === 'multimean') {
    const fastN = Math.max(5, Math.round(p.fast))
    const slowN = Math.max(fastN + 1, Math.round(p.slow))
    if (history.length < slowN) return { dir: 0, note: 'Warming up' }
    const short = zScore(history, fastN)
    const long = zScore(history, slowN)
    if (!short || !long) return { dir: 0, note: 'Warming up' }
    if (short.z <= -p.z && long.z <= -p.z) {
      return {
        dir: 1,
        note: `Short ${short.z.toFixed(2)}σ and long ${long.z.toFixed(2)}σ below their means`,
      }
    }
    if (short.z >= p.z && long.z >= p.z) {
      return {
        dir: -1,
        note: `Short ${short.z.toFixed(2)}σ and long ${long.z.toFixed(2)}σ above their means`,
      }
    }
    return {
      dir: 0,
      note: `Clusters disagree: short ${short.z.toFixed(2)}σ, long ${long.z.toFixed(2)}σ`,
    }
  }

  if (strategy === 'knn') {
    const forecast = knnForecast(
      history,
      Math.max(3, Math.round(p.window)),
      Math.max(3, Math.round(p.neighbors)),
    )
    if (!forecast) return { dir: 0, note: 'Warming up: not enough return history' }
    if (forecast.forecast >= p.threshold) {
      return { dir: 1, note: `KNN forecast +${forecast.forecast.toFixed(3)}%` }
    }
    if (forecast.forecast <= -p.threshold) {
      return { dir: -1, note: `KNN forecast ${forecast.forecast.toFixed(3)}%` }
    }
    return { dir: 0, note: `KNN forecast ${forecast.forecast.toFixed(3)}%` }
  }

  if (strategy === 'alphacombo') {
    const members: StrategyId[] = ['momentum', 'pricemom', 'channel', 'tma', 'sma', 'rsq']
    let score = 0
    let votes = 0
    for (const member of members) {
      const signal = signalFor(member, history, undefined, pip, bars)
      if (signal.dir !== 0) {
        score += signal.dir
        votes += 1
      }
    }
    const needed = Math.max(1, Math.round(p.min))
    if (score >= needed) return { dir: 1, note: `${votes} models vote bullish (${score})` }
    if (score <= -needed) return { dir: -1, note: `${votes} models vote bearish (${score})` }
    return { dir: 0, note: `Combo score ${score >= 0 ? '+' : ''}${score} from ${votes} votes` }
  }

  if (strategy === 'rsq') {
    const look = Math.max(12, Math.round(p.window))
    if (history.length < look) return { dir: 0, note: 'Warming up' }
    const fit = linearTrend(history.slice(-look))
    if (!fit) return { dir: 0, note: 'Warming up' }
    const slopePct = (Math.exp(fit.slope) - 1) * 100
    if (fit.r2 >= p.minR2 && slopePct > 0) {
      return {
        dir: 1,
        note: `R² ${fit.r2.toFixed(2)} uptrend at ${slopePct.toFixed(3)}% per tick`,
      }
    }
    if (fit.r2 >= p.minR2 && slopePct < 0) {
      return {
        dir: -1,
        note: `R² ${fit.r2.toFixed(2)} downtrend at ${slopePct.toFixed(3)}% per tick`,
      }
    }
    return { dir: 0, note: `R² ${fit.r2.toFixed(2)} below the ${p.minR2.toFixed(2)} filter` }
  }

  if (strategy === 'hp') {
    const look = Math.max(16, Math.round(p.window))
    if (history.length < look) return { dir: 0, note: 'Warming up' }
    const trend = hpTrend(history.slice(-look), Math.max(1, p.lambda))
    if (trend.length < 2) return { dir: 0, note: 'Warming up' }
    const now = trend[trend.length - 1]
    const fit = linearTrend(trend)
    const deviation = (last / now - 1) * 100
    if (fit && fit.slope > 0 && deviation > -p.edge) {
      return {
        dir: 1,
        note: `Rising HP trend, price ${deviation >= 0 ? '+' : ''}${deviation.toFixed(2)}% from it`,
      }
    }
    if (fit && fit.slope < 0 && deviation < p.edge) {
      return {
        dir: -1,
        note: `Falling HP trend, price ${deviation >= 0 ? '+' : ''}${deviation.toFixed(2)}% from it`,
      }
    }
    return { dir: 0, note: `HP deviation ${deviation >= 0 ? '+' : ''}${deviation.toFixed(2)}%` }
  }

  if (strategy === 'volrev') {
    const look = Math.max(12, Math.round(p.window))
    const fromBars = bars ? volumeReversal(bars, look, p.spike, p.move) : null
    if (fromBars) return fromBars
    const burst = Math.max(2, Math.round(look / 10))
    if (history.length < burst + 1) return { dir: 0, note: 'Warming up' }
    const move = (last / history[history.length - 1 - burst] - 1) * 100
    const previous = history[history.length - 2]
    if (move <= -p.move && last > previous) {
      return { dir: 1, note: `Close-only proxy: ${move.toFixed(2)}% drop turned up` }
    }
    if (move >= p.move && last < previous) {
      return { dir: -1, note: `Close-only proxy: +${move.toFixed(2)}% pop turned down` }
    }
    return { dir: 0, note: 'Close-only proxy: no reversal yet' }
  }

  const look = Math.max(8, Math.round(p.window))
  if (history.length < look + 1) return { dir: 0, note: 'Warming up' }
  const window = history.slice(-look - 1, -1)
  const high = Math.max(...window)
  const low = Math.min(...window)
  if (last > high) return { dir: 1, note: `New ${look}-tick high` }
  if (last < low) return { dir: -1, note: `New ${look}-tick low` }
  return { dir: 0, note: 'Inside the recent range' }
}

/** Classifies only the supplied close series; callers must retain its source label. */
export function marketCondition(history: number[]): MarketCondition {
  if (history.length < 60 || history.some((value) => !Number.isFinite(value) || value <= 0)) {
    return { regime: 'Warming up', volatilityPct: 0 }
  }

  const returns = history.slice(1).map((value, i) => Math.abs((value / history[i] - 1) * 100))
  const recent = returns.slice(-20)
  const baseline = returns.slice(-60, -20)
  const mean = (values: number[]) =>
    values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0
  const volatilityPct = mean(recent)
  const baselineVolatility = mean(baseline)
  if (
    volatilityPct > 0 &&
    (baselineVolatility === 0 || volatilityPct >= baselineVolatility * 1.8)
  ) {
    return { regime: 'High volatility', volatilityPct }
  }

  const fast = sma(history, 12)
  const slow = sma(history, 48)
  const window = history.slice(-48)
  let pathLength = 0
  for (let i = 1; i < window.length; i++) pathLength += Math.abs(window[i] - window[i - 1])
  const efficiency =
    pathLength > 0 ? Math.abs(window[window.length - 1] - window[0]) / pathLength : 0
  const gapPct = fast !== null && slow !== null ? (Math.abs(fast - slow) / slow) * 100 : 0

  if (fast !== null && slow !== null && efficiency >= 0.35 && gapPct >= volatilityPct * 1.5) {
    return { regime: fast > slow ? 'Uptrend' : 'Downtrend', volatilityPct }
  }
  return { regime: 'Ranging', volatilityPct }
}

/** Strategies that are rule-compatible with the current market regime. */
export function preferredStrategies(regime: MarketRegime): StrategyId[] {
  return regime === 'Uptrend' || regime === 'Downtrend'
    ? [
        'ict',
        'momentum',
        'breakout',
        'macd',
        'dip',
        'sma',
        'tma',
        'channel',
        'pricemom',
        'rsq',
        'hp',
        'knn',
        'alphacombo',
      ]
    : ['support', 'meanrev', 'multimean', 'rsi', 'volrev']
}

/**
 * Selects a setup from signals that a caller has already computed. The scan
 * uses this so it does not run the same strategies twice per instrument.
 */
export function matchStrategyFromSignals(
  instrument: Instrument,
  condition: MarketCondition,
  signals: Partial<Record<StrategyId, Pick<Signal, 'dir' | 'note'>>>,
): StrategyMatch {
  if (condition.regime === 'Warming up' || condition.regime === 'High volatility') {
    return { ...condition, strategy: null, dir: 0, reason: 'No setup: wait for a clearer market' }
  }

  const expectedDir = condition.regime === 'Downtrend' ? -1 : 1
  let fallback: StrategyMatch | null = null

  for (const strategy of preferredStrategies(condition.regime)) {
    if (!tradesClass(strategy, instrument.cls)) continue
    const signal = signals[strategy]
    if (!signal) continue
    const match: StrategyMatch = {
      ...condition,
      strategy,
      dir: signal.dir,
      reason:
        signal.dir === expectedDir
          ? `${condition.regime}: ${signal.note}`
          : `${condition.regime}: ${signal.note}; no aligned entry`,
    }
    if (!fallback) fallback = match
    if (signal.dir === expectedDir) return match
  }

  return (
    fallback ?? {
      ...condition,
      strategy: null,
      dir: 0,
      reason: `No supported strategy for ${instrument.cls}`,
    }
  )
}

/**
 * Selects a rule-compatible setup for the current tape. This is a heuristic
 * fit, not a performance forecast; simulated history remains paper-only.
 */
export function matchStrategyToMarket(instrument: Instrument, cfg: BotConfig): StrategyMatch {
  const condition = marketCondition(instrument.history)
  if (condition.regime === 'Warming up' || condition.regime === 'High volatility') {
    return matchStrategyFromSignals(instrument, condition, {})
  }
  const signals: Partial<Record<StrategyId, Pick<Signal, 'dir' | 'note'>>> = {}
  for (const strategy of preferredStrategies(condition.regime)) {
    if (!tradesClass(strategy, instrument.cls)) continue
    const tuning = { ...defaultParams(strategy), ...(cfg.params[strategy] ?? {}) }
    signals[strategy] = signalFor(
      strategy,
      instrument.history,
      tuning,
      pipSize(instrument.price, instrument.cls),
      instrument.historyBars,
    )
  }
  return matchStrategyFromSignals(instrument, condition, signals)
}

/** Cash exposure that keeps the configured stop loss within the risk budget. */
export function sizeForStopRisk(
  equity: number,
  riskPct: number,
  stopLossPct: number,
  allocationRoom: number,
  availableCash: number,
  recentMovePct = 0,
): number {
  if (
    ![equity, riskPct, stopLossPct, allocationRoom, availableCash, recentMovePct].every(
      Number.isFinite,
    ) ||
    equity <= 0 ||
    riskPct <= 0 ||
    stopLossPct <= 0 ||
    recentMovePct < 0
  ) {
    return 0
  }
  const riskBudget = equity * (riskPct / 100)
  const sizingDistancePct = Math.max(stopLossPct, Math.min(25, recentMovePct * 3))
  const stopFraction = sizingDistancePct / 100
  const riskSizedNotional = riskBudget / stopFraction
  return Math.max(0, Math.min(riskSizedNotional, allocationRoom, availableCash))
}

function reading(label: string, value: number): IndicatorReading {
  const dp = Math.abs(value) >= 100 ? 2 : 4
  return {
    label,
    value: value.toLocaleString('en-US', {
      minimumFractionDigits: dp,
      maximumFractionDigits: dp,
    }),
  }
}

function percentReading(label: string, value: number): IndicatorReading {
  return { label, value: `${value >= 0 ? '+' : ''}${value.toFixed(2)}%` }
}

/**
 * The values the strategy's indicators read right now. Captured with each
 * trade so the log can show the setup a trade was taken on, not whatever the
 * tape reads after the bot has moved on.
 */
export function indicatorReadings(
  strategy: StrategyId,
  history: number[],
  tuning?: Record<string, number>,
  /** The instrument's pip, so the chips are quoted the way the market is. */
  pip?: number,
  /** Verified OHLC bars, when available, so the ICT chips can show wick logic. */
  bars?: OHLCV[],
): IndicatorReading[] {
  const p = { ...defaultParams(strategy), ...(tuning ?? {}) }
  const last = history[history.length - 1]
  if (!Number.isFinite(last)) return []

  if (strategy === 'momentum') {
    const fastN = Math.max(2, Math.round(p.fast))
    const slowN = Math.max(3, Math.round(p.slow))
    const fast = sma(history, fastN)
    const slow = slowN > fastN ? sma(history, slowN) : null
    if (fast === null || slow === null) return []
    return [
      reading(`SMA(${fastN})`, fast),
      reading(`SMA(${slowN})`, slow),
      percentReading('Spread', ((fast - slow) / slow) * 100),
    ]
  }

  if (strategy === 'meanrev') {
    const n = Math.max(5, Math.round(p.window))
    const mean = sma(history, n)
    if (mean === null) return []
    let variance = 0
    for (let i = history.length - n; i < history.length; i++) variance += (history[i] - mean) ** 2
    const sd = Math.sqrt(variance / n) || 1e-9
    const halfLife = meanReversionHalfLife(history, n)
    return [
      reading(`Mean(${n})`, mean),
      { label: 'Z-score', value: `${((last - mean) / sd).toFixed(2)}σ` },
      {
        label: 'Half-life',
        value: halfLife === null ? '—' : `${halfLife.toFixed(1)} ticks`,
      },
    ]
  }

  if (strategy === 'rsi') {
    const period = Math.max(2, Math.round(p.period))
    const value = rsi(history, period)
    if (value === null) return []
    return [
      { label: `RSI(${period})`, value: value.toFixed(1) },
      { label: 'Bands', value: `${p.low} / ${p.high}` },
    ]
  }

  if (strategy === 'macd') {
    const fastN = Math.max(2, Math.round(p.fast))
    const slowN = Math.max(3, Math.round(p.slow))
    const signalN = Math.max(2, Math.round(p.signal))
    if (fastN >= slowN) return []
    const fastEma = emaSeries(history, fastN)
    const slowEma = emaSeries(history, slowN)
    if (slowEma.length < signalN + 1) return []
    const offset = slowN - fastN
    const line = slowEma.map((value, i) => fastEma[i + offset] - value)
    const signalEma = emaSeries(line, signalN)
    if (signalEma.length === 0) return []
    const macdNow = line[line.length - 1]
    const signalNow = signalEma[signalEma.length - 1]
    const hist = macdNow - signalNow
    return [
      reading(`MACD(${fastN},${slowN})`, macdNow),
      reading(`Signal(${signalN})`, signalNow),
      { label: 'Histogram', value: `${hist >= 0 ? '+' : ''}${hist.toFixed(4)}` },
    ]
  }

  if (strategy === 'dip') {
    const look = Math.max(8, Math.round(p.look))
    if (history.length < look) return []
    const high = Math.max(...history.slice(-look))
    return [reading(`High(${look})`, high), percentReading('Dip', ((high - last) / high) * 100)]
  }

  if (strategy === 'scalp') {
    const burst = Math.max(2, Math.round(p.burst))
    if (history.length < burst + 1) return []
    return [
      percentReading(
        `Move(${burst} ticks)`,
        (last / history[history.length - 1 - burst] - 1) * 100,
      ),
      percentReading('Punch', p.punch),
    ]
  }

  if (strategy === 'pips') {
    const look = Math.max(8, Math.round(p.window))
    const step = pip ?? pipSize(last)
    if (history.length < look) return []
    const window = history.slice(-look)
    const high = Math.max(...window)
    const low = Math.min(...window)
    const start = Math.max(1, window.length - 20)
    let moved = 0
    for (let i = start; i < window.length; i++) moved += Math.abs(window[i] - window[i - 1])
    const average = moved / Math.max(1, window.length - start) / step
    return [
      { label: 'Pip', value: pipLabel(step) },
      { label: `Range(${look})`, value: `${((high - low) / step).toFixed(0)} pips` },
      { label: 'Avg tick', value: `${average.toFixed(1)} pips` },
    ]
  }

  if (strategy === 'support') {
    const levels = supportResistanceLevels(history, Math.max(12, Math.round(p.look)))
    const distance = (level: number | null) =>
      level === null ? '—' : `${(((last - level) / level) * 100).toFixed(2)}%`
    return [
      { label: 'Level method', value: 'Confirmed close pivots' },
      { label: 'Support', value: levels.support === null ? '—' : levels.support.toFixed(4) },
      {
        label: 'Resistance',
        value: levels.resistance === null ? '—' : levels.resistance.toFixed(4),
      },
      { label: 'Support distance', value: distance(levels.support) },
    ]
  }

  if (strategy === 'ict') {
    const look = Math.max(12, Math.round(p.look))
    const radius = Math.max(1, Math.round(p.pivot))
    const wick = bars ? ictWickStructure(bars, look, radius) : null
    const structure = wick ?? ictCloseStructure(history, look, radius)
    return [
      { label: 'Structure', value: structure?.event ?? 'Warming up' },
      {
        label: 'Confirmed swing high',
        value: structure ? structure.swingHigh.toFixed(4) : '—',
      },
      {
        label: 'Confirmed swing low',
        value: structure ? structure.swingLow.toFixed(4) : '—',
      },
      { label: 'Sweep method', value: wick ? 'OHLC wicks' : 'Close-only proxy' },
    ]
  }

  if (strategy === 'sma') {
    const n = Math.max(5, Math.round(p.window))
    const ma = sma(history, n)
    if (ma === null) return []
    return [
      reading(`SMA(${n})`, ma),
      percentReading('Distance', ((last - ma) / ma) * 100),
      percentReading('Buffer', p.edge),
    ]
  }

  if (strategy === 'tma') {
    const fastN = Math.max(3, Math.round(p.fast))
    const midN = Math.max(fastN + 1, Math.round(p.mid))
    const slowN = Math.max(midN + 1, Math.round(p.slow))
    const fast = sma(history, fastN)
    const mid = sma(history, midN)
    const slow = sma(history, slowN)
    if (fast === null || mid === null || slow === null) return []
    return [
      reading(`SMA(${fastN})`, fast),
      reading(`SMA(${midN})`, mid),
      reading(`SMA(${slowN})`, slow),
    ]
  }

  if (strategy === 'channel') {
    const look = Math.max(12, Math.round(p.window))
    if (history.length < look + 1) return []
    const window = history.slice(-look - 1, -1)
    const high = Math.max(...window)
    const low = Math.min(...window)
    return [
      reading(`High(${look})`, high),
      reading(`Low(${look})`, low),
      percentReading('Channel width', ((high - low) / low) * 100),
    ]
  }

  if (strategy === 'pricemom') {
    const look = Math.max(5, Math.round(p.window))
    if (history.length < look + 1) return []
    return [
      percentReading(`Return(${look})`, (last / history[history.length - 1 - look] - 1) * 100),
      percentReading('Trigger', p.threshold),
    ]
  }

  if (strategy === 'multimean') {
    const fastN = Math.max(5, Math.round(p.fast))
    const slowN = Math.max(fastN + 1, Math.round(p.slow))
    const short = zScore(history, fastN)
    const long = zScore(history, slowN)
    if (!short || !long) return []
    return [
      { label: `Short z(${fastN})`, value: `${short.z.toFixed(2)}σ` },
      { label: `Long z(${slowN})`, value: `${long.z.toFixed(2)}σ` },
      { label: 'Entry band', value: `±${p.z}σ` },
    ]
  }

  if (strategy === 'knn') {
    const forecast = knnForecast(
      history,
      Math.max(3, Math.round(p.window)),
      Math.max(3, Math.round(p.neighbors)),
    )
    if (!forecast) return []
    return [
      percentReading('Forecast', forecast.forecast),
      { label: 'Nearest distance', value: forecast.distance.toFixed(5) },
      percentReading('Trigger', p.threshold),
    ]
  }

  if (strategy === 'alphacombo') {
    const members: StrategyId[] = ['momentum', 'pricemom', 'channel', 'tma', 'sma', 'rsq']
    let score = 0
    let votes = 0
    for (const member of members) {
      const signal = signalFor(member, history, undefined, pip, bars)
      if (signal.dir !== 0) {
        score += signal.dir
        votes += 1
      }
    }
    return [
      { label: 'Combo score', value: `${score >= 0 ? '+' : ''}${score}` },
      { label: 'Votes', value: `${votes} / ${members.length}` },
      { label: 'Votes needed', value: `${p.min}` },
    ]
  }

  if (strategy === 'rsq') {
    const look = Math.max(12, Math.round(p.window))
    const fit = linearTrend(history.slice(-look))
    if (!fit) return []
    return [
      { label: 'R²', value: fit.r2.toFixed(2) },
      percentReading('Slope', (Math.exp(fit.slope) - 1) * 100),
      { label: 'Filter', value: `≥ ${p.minR2.toFixed(2)}` },
    ]
  }

  if (strategy === 'hp') {
    const look = Math.max(16, Math.round(p.window))
    if (history.length < look) return []
    const trend = hpTrend(history.slice(-look), Math.max(1, p.lambda))
    if (trend.length < 2) return []
    return [
      reading('HP trend', trend[trend.length - 1]),
      percentReading('Deviation', (last / trend[trend.length - 1] - 1) * 100),
      percentReading('Buffer', p.edge),
    ]
  }

  if (strategy === 'volrev') {
    const look = Math.max(12, Math.round(p.window))
    const fromBars = bars ? volumeReversal(bars, look, p.spike, p.move) : null
    if (fromBars) {
      const window = bars!.slice(-look - 1, -1)
      const volumes = window
        .map((bar) => bar.volume)
        .filter((value): value is number => value !== undefined)
      const average = volumes.length
        ? volumes.reduce((sum, value) => sum + value, 0) / volumes.length
        : 0
      return [
        {
          label: 'Volume ratio',
          value: `${(bars![bars!.length - 1].volume! / average).toFixed(1)}×`,
        },
        percentReading('Spike filter', p.spike),
        { label: 'Method', value: 'OHLCV bars' },
      ]
    }
    const burst = Math.max(2, Math.round(look / 10))
    return [
      percentReading(
        `Move(${burst})`,
        history.length > burst ? (last / history[history.length - 1 - burst] - 1) * 100 : 0,
      ),
      { label: 'Method', value: 'Close-only proxy' },
    ]
  }

  const look = Math.max(8, Math.round(p.window))
  if (history.length < look + 1) return []
  const window = history.slice(-look - 1, -1)
  const high = Math.max(...window)
  const low = Math.min(...window)
  return [
    reading(`High(${look})`, high),
    reading(`Low(${look})`, low),
    percentReading('Range', ((high - low) / low) * 100),
  ]
}

/** A trade the bot wants to make, handed to the caller to fill or route. */
export interface BotIntent {
  symbol: string
  side: 'buy' | 'sell'
  qty: number
  price: number
  reason: string
  /** Strategy and indicator snapshot that produced the signal. */
  strategy?: StrategyId
  /** Market regime the signal was read in. */
  regime?: MarketRegime
  indicators?: IndicatorReading[]
  /** Agent-proposed exits attached before execution. */
  stopLoss?: number
  takeProfit?: number
  /** The proposal whose five-agent review released this intent. */
  proposalId?: string
}

export interface BotStepResult {
  portfolio: Portfolio
  fills: Fill[]
  intents: BotIntent[]
}

/**
 * One scan of the bot across every instrument in the enabled asset classes.
 * Exits (stops, targets, signal flips) are checked before entries, and a
 * per-symbol cooldown keeps it from churning.
 *
 * With `route` set the scan only proposes orders: nothing is booked here, so
 * the caller can send each one to the routed venue first and book it only once
 * the venue accepts. The cooldown is taken either way.
 */
export function runBotStep(
  instruments: Instrument[],
  start: Portfolio,
  cfg: BotConfig,
  cooldowns: Record<string, number>,
  tick: number,
  route = false,
  exits?: ExitBook,
  /**
   * Asked before any entry. Returning a message skips the entry (and leaves
   * the cooldown untouched) while exits still run, so a risk or session limit
   * can never trap an open position.
   */
  entryBlock?: (ins: Instrument, proposedNotional: number) => string | null,
  /**
   * Per-position share of equity. Auto desks use this to spread one account
   * across the configured position slots instead of filling the first leg with
   * the whole allocation budget.
   */
  maxPositionPct?: number,
): BotStepResult {
  let portfolio = start
  const fills: Fill[] = []
  const intents: BotIntent[] = []

  const holdingsValue = () =>
    Object.entries(portfolio.holdings).reduce((sum, [symbol, held]) => {
      const ins = instruments.find((i) => i.symbol === symbol)
      return sum + held.qty * (ins?.price ?? 0)
    }, 0)

  for (const ins of instruments) {
    if (!cfg.classes.includes(ins.cls)) continue
    const match = cfg.strategyMode === 'market-fit' ? matchStrategyToMarket(ins, cfg) : null
    const strategy = match?.strategy ?? cfg.strategy
    if (!tradesClass(strategy, ins.cls)) continue
    const rest = cooldownFor(strategy)
    if (tick - (cooldowns[ins.symbol] ?? -999) < rest) continue

    const tuning =
      cfg.strategyMode === 'market-fit'
        ? { ...defaultParams(strategy), ...(cfg.params[strategy] ?? {}) }
        : tunedParams(cfg)
    const risk = riskFor(cfg, strategy)
    const pip = pipSize(ins.price, ins.cls)
    const signal = signalFor(strategy, ins.history, tuning, pip, ins.historyBars)
    const held = portfolio.holdings[ins.symbol]
    let side: 'buy' | 'sell' | null = null
    let qty = 0
    let reason = ''

    if (held && held.qty > 1e-8) {
      const gain = (ins.price / held.avgCost - 1) * 100
      // A position taken with its own stop and target is exited by those
      // levels, not by the risk settings of whatever strategy is armed now.
      const guarded = Boolean(exits?.[ins.symbol])
      if (!guarded && gain <= -risk.stopLossPct) {
        side = 'sell'
        qty = held.qty
        reason = `Stop loss at ${gain.toFixed(2)}%`
      } else if (!guarded && gain >= risk.takeProfitPct) {
        side = 'sell'
        qty = held.qty
        reason = `Take profit at +${gain.toFixed(2)}%`
      } else if (signal.dir < 0) {
        side = 'sell'
        qty = held.qty
        reason = signal.note
      }
    } else if (
      signal.dir > 0 &&
      (cfg.strategyMode !== 'market-fit' || (match?.strategy && match.dir === 1))
    ) {
      const priceOf = (symbol: string) =>
        instruments.find((instrument) => instrument.symbol === symbol)?.price
      const markOf = (contract: OptionContract) =>
        optionIntrinsic(priceOf(contract.underlying) ?? 0, contract.strike, contract.type)
      const equity = portfolioEquity(portfolio, priceOf, markOf)
      const grossExposure =
        holdingsValue() +
        shortLiability(portfolio, priceOf) +
        Math.abs(optionMarketValue(portfolio, markOf))
      const room = equity * (cfg.maxAllocPct / 100) - grossExposure
      const perPositionPct = Number.isFinite(maxPositionPct)
        ? Math.max(0, Math.min(100, maxPositionPct ?? 0))
        : cfg.maxAllocPct
      const perPositionRoom = equity * (perPositionPct / 100)
      const budget = sizeForStopRisk(
        equity,
        risk.riskPct,
        risk.stopLossPct,
        Math.min(room, perPositionRoom),
        portfolio.cash,
        marketCondition(ins.history).volatilityPct,
      )
      if (budget > Math.max(20, equity * 0.005)) {
        side = 'buy'
        qty = budget / ins.price
        reason = signal.note
      }
    }

    if (!side || qty <= 0) continue

    if (side === 'buy' && entryBlock) {
      if (entryBlock(ins, qty * ins.price)) continue
    }

    cooldowns[ins.symbol] = tick

    const readings = [
      ...indicatorReadings(strategy, ins.history, tuning, pip, ins.historyBars),
      ...(cfg.strategyMode === 'market-fit' && match
        ? [
            { label: 'Market regime', value: match.regime },
            { label: 'History source', value: ins.historyVerified ? 'Verified bars' : 'Simulated' },
          ]
        : []),
    ]

    if (route) {
      intents.push({
        symbol: ins.symbol,
        side,
        qty,
        price: ins.price,
        reason,
        strategy,
        regime: match?.regime,
        indicators: readings,
      })
      continue
    }

    const result = applyOrder(portfolio, ins.symbol, ins.price, side, qty)
    if (!result.ok) continue

    portfolio = result.portfolio
    fills.push({
      id: `${tick}-${ins.symbol}-${side}-${Math.random().toString(36).slice(2, 7)}`,
      ts: Date.now(),
      symbol: ins.symbol,
      side,
      qty,
      price: ins.price,
      source: 'bot',
      reason,
      pnl: result.pnl,
      strategy,
      indicators: readings,
      action: side === 'buy' ? 'open' : 'close',
    })
  }

  return { portfolio, fills, intents }
}
