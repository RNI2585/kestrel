import type { AssetClass, Instrument } from './market'

/**
 * Whether an instrument's market is actually trading, and whether its quote is
 * fresh enough to act on. The bot uses this so a closed market's frozen tape
 * cannot generate fills, and a live feed that has gone quiet cannot be treated
 * as the current price.
 *
 * Clock times are evaluated in New York so the US cash session follows daylight
 * saving instead of drifting by an hour each winter. NYSE holidays and the
 * common 13:00 ET half-days are included; unscheduled closures still need a
 * provider notice.
 */

export type MarketState = 'open' | 'closed'

const MINUTE = 60_000
const NEW_YORK_CLOCK = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  weekday: 'short',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

interface NewYorkClock {
  weekday: string
  minutes: number
  year: number
  month: number
  day: number
}

function newYorkClock(at: Date): NewYorkClock {
  const parts = NEW_YORK_CLOCK.formatToParts(at)
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? ''
  return {
    weekday: value('weekday'),
    minutes: Number(value('hour')) * 60 + Number(value('minute')),
    year: Number(value('year')),
    month: Number(value('month')),
    day: Number(value('day')),
  }
}

function isWeekday(weekday: string): boolean {
  return weekday !== 'Sat' && weekday !== 'Sun'
}

interface Holiday {
  key: number
  name: string
}

function dayKey(year: number, month: number, day: number): number {
  return Date.UTC(year, month - 1, day)
}

function observed(year: number, month: number, day: number): Date {
  const date = new Date(Date.UTC(year, month - 1, day))
  const weekday = date.getUTCDay()
  if (weekday === 0) date.setUTCDate(date.getUTCDate() + 1)
  else if (weekday === 6) date.setUTCDate(date.getUTCDate() - 1)
  return date
}

function fixedHoliday(year: number, month: number, day: number, name: string): Holiday {
  const date = observed(year, month, day)
  return {
    key: dayKey(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()),
    name,
  }
}

function nthWeekday(year: number, month: number, weekday: number, n: number): Date {
  const first = new Date(Date.UTC(year, month - 1, 1))
  const offset = (weekday - first.getUTCDay() + 7) % 7
  return new Date(Date.UTC(year, month - 1, 1 + offset + (n - 1) * 7))
}

function lastWeekday(year: number, month: number, weekday: number): Date {
  const last = new Date(Date.UTC(year, month, 0))
  const offset = (last.getUTCDay() - weekday + 7) % 7
  return new Date(Date.UTC(year, month - 1, last.getUTCDate() - offset))
}

/** Gregorian Easter Sunday, used for Good Friday. */
function easterSunday(year: number): Date {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return new Date(Date.UTC(year, month - 1, day))
}

function dateHoliday(date: Date, name: string): Holiday {
  return {
    key: dayKey(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()),
    name,
  }
}

function nthHoliday(
  year: number,
  month: number,
  weekday: number,
  n: number,
  name: string,
): Holiday {
  return dateHoliday(nthWeekday(year, month, weekday, n), name)
}

function lastHoliday(year: number, month: number, weekday: number, name: string): Holiday {
  return dateHoliday(lastWeekday(year, month, weekday), name)
}

function holidaysForYear(year: number): Holiday[] {
  const goodFriday = easterSunday(year)
  goodFriday.setUTCDate(goodFriday.getUTCDate() - 2)
  return [
    fixedHoliday(year, 1, 1, 'New Year’s Day'),
    fixedHoliday(year + 1, 1, 1, 'New Year’s Day'),
    nthHoliday(year, 1, 1, 3, 'Martin Luther King Jr. Day'),
    nthHoliday(year, 2, 1, 3, 'Washington’s Birthday'),
    dateHoliday(goodFriday, 'Good Friday'),
    lastHoliday(year, 5, 1, 'Memorial Day'),
    fixedHoliday(year, 6, 19, 'Juneteenth'),
    fixedHoliday(year, 7, 4, 'Independence Day'),
    nthHoliday(year, 9, 1, 1, 'Labor Day'),
    nthHoliday(year, 11, 4, 4, 'Thanksgiving Day'),
    fixedHoliday(year, 12, 25, 'Christmas Day'),
  ]
}

function holidayFor(clock: NewYorkClock): Holiday | undefined {
  const key = dayKey(clock.year, clock.month, clock.day)
  return [...holidaysForYear(clock.year - 1), ...holidaysForYear(clock.year)].find(
    (holiday) => holiday.key === key,
  )
}

/** 13:00 ET close used by the day after Thanksgiving, Christmas Eve and July 3. */
function earlyCloseFor(clock: NewYorkClock): boolean {
  const key = dayKey(clock.year, clock.month, clock.day)
  const thanksgiving = nthWeekday(clock.year, 11, 4, 4)
  thanksgiving.setUTCDate(thanksgiving.getUTCDate() + 1)
  if (key === dayKey(clock.year, 11, thanksgiving.getUTCDate())) return true

  const christmasEve = new Date(Date.UTC(clock.year, 11, 24))
  const christmasEveWeekday = christmasEve.getUTCDay()
  if (key === dayKey(clock.year, 12, 24) && christmasEveWeekday >= 1 && christmasEveWeekday <= 4) {
    return true
  }

  const july4 = new Date(Date.UTC(clock.year, 6, 4))
  const july4Weekday = july4.getUTCDay()
  if (key === dayKey(clock.year, 7, 3) && july4Weekday >= 2 && july4Weekday <= 5) return true
  return false
}

function energyHolidayFor(clock: NewYorkClock): Holiday | undefined {
  const key = dayKey(clock.year, clock.month, clock.day)
  // NYMEX energy closes on the full US holidays that shut the exchange. It
  // trades on the other federal holidays and observes the same early closes as
  // equities for Thanksgiving Friday, Christmas Eve and July 3.
  return [
    fixedHoliday(clock.year, 1, 1, 'New Year’s Day'),
    fixedHoliday(clock.year, 7, 4, 'Independence Day'),
    nthHoliday(clock.year, 11, 4, 4, 'Thanksgiving Day'),
    fixedHoliday(clock.year, 12, 25, 'Christmas Day'),
  ].find((holiday) => holiday.key === key)
}

interface EnergySession {
  open: boolean
  reason: 'open' | 'weekend' | 'holiday' | 'early-close' | 'break' | 'outside-session'
  holiday?: string
}

function energySession(at: Date): EnergySession {
  const clock = newYorkClock(at)
  if (clock.weekday === 'Sat') return { open: false, reason: 'weekend' }
  if (clock.weekday === 'Sun') {
    return { open: clock.minutes >= 18 * 60, reason: 'outside-session' }
  }
  const holiday = energyHolidayFor(clock)
  if (holiday) return { open: false, reason: 'holiday', holiday: holiday.name }
  const earlyClose = earlyCloseFor(clock)
  if (clock.weekday === 'Fri') {
    const close = earlyClose ? 13 * 60 : 17 * 60
    return { open: clock.minutes < close, reason: earlyClose ? 'early-close' : 'outside-session' }
  }
  if (earlyClose && clock.minutes >= 13 * 60 && clock.minutes < 18 * 60) {
    return { open: false, reason: 'early-close' }
  }
  if (clock.minutes >= 17 * 60 && clock.minutes < 18 * 60) {
    return { open: false, reason: 'break' }
  }
  return { open: true, reason: 'open' }
}

type StockReason = 'open' | 'weekend' | 'holiday' | 'early-close' | 'outside-session'

interface StockSession {
  open: boolean
  reason: StockReason
  holiday?: string
}

function stockSession(at: Date): StockSession {
  const clock = newYorkClock(at)
  if (!isWeekday(clock.weekday)) return { open: false, reason: 'weekend' }
  const holiday = holidayFor(clock)
  if (holiday) return { open: false, reason: 'holiday', holiday: holiday.name }
  const earlyClose = earlyCloseFor(clock)
  const close = earlyClose ? 13 * 60 : 16 * 60
  if (clock.minutes >= 9 * 60 + 30 && clock.minutes < close) {
    return { open: true, reason: earlyClose ? 'early-close' : 'open' }
  }
  return { open: false, reason: earlyClose ? 'early-close' : 'outside-session' }
}

export function marketState(cls: AssetClass, at: Date = new Date()): MarketState {
  if (cls === 'Crypto') return 'open'
  const { weekday, minutes } = newYorkClock(at)

  if (cls === 'Stocks') return stockSession(at).open ? 'open' : 'closed'
  if (cls === 'Energy') return energySession(at).open ? 'open' : 'closed'

  // FX and metals run from Sunday 17:00 ET to Friday 17:00 ET.
  if (weekday === 'Sat') return 'closed'
  if (weekday === 'Sun') return minutes >= 17 * 60 ? 'open' : 'closed'
  if (weekday === 'Fri') return minutes < 17 * 60 ? 'open' : 'closed'
  return 'open'
}

/** A short sentence for the log when a market is shut. */
export function closedNote(cls: AssetClass, at: Date = new Date()): string {
  if (cls === 'Stocks') {
    const session = stockSession(at)
    if (session.reason === 'holiday') return `US equities are closed for ${session.holiday}`
    if (session.reason === 'weekend') return 'US equities are closed for the weekend'
    if (session.reason === 'early-close') {
      return 'US equities use a 13:00 ET early close today'
    }
    return 'US equities are outside the 09:30–16:00 ET cash session'
  }
  if (cls === 'Energy') {
    const session = energySession(at)
    if (session.reason === 'holiday') return `Energy futures are closed for ${session.holiday}`
    if (session.reason === 'early-close') return 'Energy futures close early at 13:00 ET today'
    if (session.reason === 'break')
      return 'Energy futures are in the 17:00–18:00 ET maintenance break'
    return 'Energy futures trade Sunday 18:00 through Friday 17:00 ET'
  }
  return 'FX and metals are closed between Friday 17:00 and Sunday 17:00 ET'
}

/**
 * True when a live-priced instrument's last quote is older than the limit.
 * Simulated instruments have no timestamp, so they are never stale — their
 * guard is the session calendar instead.
 */
export function quoteStale(ins: Instrument, now: number, maxAgeMs: number): boolean {
  if (!ins.live) return false
  const at = quoteTimestamp(ins)
  if (!at) return true
  return now - at > maxAgeMs
}

/** Provider print time when known, otherwise the time the quote was fetched. */
export function quoteTimestamp(ins: Instrument): number | undefined {
  return ins.providerAt ?? ins.liveAt
}

export function minutesAgo(ts: number, now: number): number {
  return Math.max(0, Math.round((now - ts) / MINUTE))
}

/** A short age label for a quote, so a snapshot cannot look like a live tick. */
export function quoteAgeLabel(liveAt: number | undefined, now: number): string {
  if (!liveAt) return 'age unknown'
  const seconds = Math.max(0, Math.round((now - liveAt) / 1000))
  if (seconds < 5) return 'just now'
  if (seconds < 60) return `${seconds}s ago`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  return `${Math.floor(minutes / 60)}h ago`
}
