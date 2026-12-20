import type { OHLCV } from '@luxalgo/vela'
import { previousSessionClose, type HistoryResult } from './historicalBars'
import type { Instrument } from './market'

/** Enough bars for every strategy's warm-up window plus the longest lookback. */
export const MIN_VERIFIED_BARS = 60
export const MAX_BOT_BARS = 400

function finite(value: number): boolean {
  return Number.isFinite(value) && value > 0
}

/** A provider response is only usable if every OHLC field is sane and ordered. */
export function validBars(bars: OHLCV[] | null | undefined): bars is OHLCV[] {
  if (!Array.isArray(bars) || bars.length < MIN_VERIFIED_BARS) return false
  return bars.every(
    (bar, index) =>
      finite(bar.time) &&
      finite(bar.open) &&
      finite(bar.high) &&
      finite(bar.low) &&
      finite(bar.close) &&
      bar.high >= Math.max(bar.open, bar.close, bar.low) &&
      bar.low <= Math.min(bar.open, bar.close, bar.high) &&
      (index === 0 || bar.time >= bars[index - 1].time),
  )
}

/**
 * Copies a validated provider series onto an instrument. The chart and the bot
 * then share one real close series; live feeds keep their current price as the
 * last point instead of being overwritten by a delayed provider close.
 */
export function applyVerifiedHistory(
  instrument: Instrument,
  result: HistoryResult,
  at = Date.now(),
): boolean {
  if (!validBars(result.bars)) return false
  const bars = result.bars.slice(-MAX_BOT_BARS)
  const closes = bars.map((bar) => bar.close)
  if (instrument.live && finite(instrument.price)) closes[closes.length - 1] = instrument.price

  instrument.history = closes
  instrument.historyBars = bars
  instrument.historyVerified = true
  instrument.historySource = result.source
  instrument.historyVerifiedAt = at

  if (!instrument.live) {
    const last = bars[bars.length - 1]
    const previous = bars[bars.length - 2]
    instrument.price = last.close
    instrument.prevClose = previousSessionClose(bars) ?? previous?.close ?? last.open
    instrument.prevCloseKnown = true
    instrument.base = last.close
  } else if (!instrument.prevCloseKnown) {
    const previous = previousSessionClose(bars)
    if (previous && previous > 0) {
      instrument.prevClose = previous
      instrument.prevCloseKnown = true
    }
  }
  return true
}
