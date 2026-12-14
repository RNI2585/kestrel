/**
 * Chart preferences and the study catalog.
 *
 * Preferences are deliberately a small, versionless document: a bad or old
 * value should cost the reader one chart setting, never the desk.
 */

export type ChartRangeId = '5m' | '15m' | '1H' | '4H' | '1D' | '1W' | '1M'
export type ChartMode = 'line' | 'candles'
export type StudyId =
  | 'sma'
  | 'ema'
  | 'bollinger'
  | 'vwap'
  | 'rsi'
  | 'macd'
  | 'stochastic'
  | 'atr'
  | 'volume'
  | 'supertrend'
  | 'keltner'
  | 'donchian'
  | 'obv'

export interface ChartRange {
  id: ChartRangeId
  /** Vela timeframe label for the selected window. */
  timeframe: string
  /** How many samples from the tape the chart asks for. */
  points: number
  /** Wall-clock span the window represents. */
  ms: number
}

export const CHART_RANGES: ChartRange[] = [
  { id: '5m', timeframe: '5m', points: 120, ms: 5 * 60 * 1000 },
  { id: '15m', timeframe: '15m', points: 180, ms: 15 * 60 * 1000 },
  { id: '1H', timeframe: '1h', points: 240, ms: 60 * 60 * 1000 },
  { id: '4H', timeframe: '4h', points: 288, ms: 4 * 60 * 60 * 1000 },
  { id: '1D', timeframe: '1D', points: 320, ms: 24 * 60 * 60 * 1000 },
  { id: '1W', timeframe: '1W', points: 360, ms: 7 * 24 * 60 * 60 * 1000 },
  { id: '1M', timeframe: '1M', points: 400, ms: 30 * 24 * 60 * 60 * 1000 },
]

export interface StudyDef {
  id: StudyId
  label: string
  /** Vela native-indicator type. */
  velaType: string
  /** Overlay studies share the price pane; oscillators get their own pane. */
  overlay: boolean
  inputs?: Record<string, string | number | boolean>
}

export const STUDY_DEFS: StudyDef[] = [
  {
    id: 'sma',
    label: 'SMA 20',
    velaType: 'sma',
    overlay: true,
    inputs: { length: 20, color: '#f5c451' },
  },
  {
    id: 'ema',
    label: 'EMA 50',
    velaType: 'ema',
    overlay: true,
    inputs: { length: 50, color: '#8ec2ff' },
  },
  { id: 'bollinger', label: 'Bollinger Bands', velaType: 'bollinger-bands', overlay: true },
  { id: 'vwap', label: 'VWAP', velaType: 'vwap', overlay: true },
  { id: 'rsi', label: 'RSI 14', velaType: 'rsi', overlay: false },
  { id: 'macd', label: 'MACD', velaType: 'macd', overlay: false },
  { id: 'stochastic', label: 'Stochastic', velaType: 'stochastic', overlay: false },
  { id: 'atr', label: 'ATR 14', velaType: 'average-true-range', overlay: false },
  { id: 'volume', label: 'Volume', velaType: 'volume', overlay: true },
  { id: 'supertrend', label: 'Supertrend', velaType: 'supertrend', overlay: true },
  { id: 'keltner', label: 'Keltner Channels', velaType: 'keltner-channels', overlay: true },
  { id: 'donchian', label: 'Donchian Channels', velaType: 'donchian-channels', overlay: true },
  { id: 'obv', label: 'OBV', velaType: 'obv', overlay: false },
]

export type ChartStudies = Partial<Record<StudyId, boolean>>

export interface ChartPrefs {
  symbol: string
  range: ChartRangeId
  mode: ChartMode
  studies: ChartStudies
  /** Keep the Vela drawing toolbar visible between sessions. */
  drawTools?: boolean
}

export const DEFAULT_CHART_PREFS: ChartPrefs = {
  symbol: 'XAU',
  range: '1D',
  mode: 'candles',
  studies: { sma: true },
  drawTools: true,
}

const PREFS_KEY = 'kestrel.chart.v1'
const MAX_SYMBOL_LENGTH = 32

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isRange(value: unknown): value is ChartRangeId {
  return CHART_RANGES.some((range) => range.id === value)
}

function parseStudies(raw: unknown): ChartStudies {
  if (!isRecord(raw)) return { ...DEFAULT_CHART_PREFS.studies }
  const studies: ChartStudies = {}
  let found = false
  for (const def of STUDY_DEFS) {
    const value = raw[def.id]
    if (typeof value === 'boolean') {
      studies[def.id] = value
      found = true
    }
  }
  return found ? studies : { ...DEFAULT_CHART_PREFS.studies }
}

/** Reads the last chart setup, dropping anything that cannot be trusted. */
export function loadChartPrefs(): ChartPrefs {
  let raw: string | null
  try {
    raw = localStorage.getItem(PREFS_KEY)
  } catch {
    return { ...DEFAULT_CHART_PREFS, studies: { ...DEFAULT_CHART_PREFS.studies } }
  }
  if (!raw) return { ...DEFAULT_CHART_PREFS, studies: { ...DEFAULT_CHART_PREFS.studies } }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { ...DEFAULT_CHART_PREFS, studies: { ...DEFAULT_CHART_PREFS.studies } }
  }
  if (!isRecord(parsed)) {
    return { ...DEFAULT_CHART_PREFS, studies: { ...DEFAULT_CHART_PREFS.studies } }
  }

  const symbol =
    typeof parsed.symbol === 'string' &&
    parsed.symbol.trim().length > 0 &&
    parsed.symbol.length <= MAX_SYMBOL_LENGTH
      ? parsed.symbol.trim().toUpperCase()
      : DEFAULT_CHART_PREFS.symbol

  return {
    symbol,
    range: isRange(parsed.range) ? parsed.range : DEFAULT_CHART_PREFS.range,
    mode: parsed.mode === 'candles' ? 'candles' : 'line',
    studies: parseStudies(parsed.studies),
    ...(typeof parsed.drawTools === 'boolean' ? { drawTools: parsed.drawTools } : {}),
  }
}

/** Saves the chart setup; a full storage quota must not break the desk. */
export function saveChartPrefs(prefs: ChartPrefs): boolean {
  try {
    localStorage.setItem(
      PREFS_KEY,
      JSON.stringify({ ...prefs, symbol: prefs.symbol.trim().toUpperCase() }),
    )
    return true
  } catch {
    return false
  }
}
