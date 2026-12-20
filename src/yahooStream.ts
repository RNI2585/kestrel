import { deskSymbol, isStockSymbol, providerSymbol, type QuoteUpdate } from './market'
import type { StreamHandlers } from './quoteStream'

/**
 * Yahoo's public pricing socket. It is key-less and available from browsers,
 * and unlike the REST quote endpoints it pushes prints instead of waiting for
 * the one-minute poller. Yahoo only sends frames while a symbol trades, so the
 * poller remains the fallback outside the session.
 */
export const YAHOO_WS = 'wss://streamer.finance.yahoo.com/?version=2'

const MAX_STREAM_SYMBOLS = 200

const YAHOO_BY_DESK: Record<string, string> = {
  WTI: 'CL=F',
  NG: 'NG=F',
  EURUSD: 'EURUSD=X',
  USDJPY: 'USDJPY=X',
  GBPUSD: 'GBPUSD=X',
}

const DESK_BY_YAHOO: Record<string, string> = Object.fromEntries(
  Object.entries(YAHOO_BY_DESK).map(([desk, yahoo]) => [yahoo, desk]),
)

function readVarint(bytes: Uint8Array, start: number): [number, number] | null {
  let value = 0
  let scale = 1
  let offset = start
  while (offset < bytes.length) {
    const byte = bytes[offset++]
    value += (byte & 0x7f) * scale
    if (!(byte & 0x80)) return [value, offset]
    scale *= 128
    if (scale > Number.MAX_SAFE_INTEGER) return null
  }
  return null
}

function zigzag(value: number): number {
  return value % 2 === 0 ? value / 2 : -(value + 1) / 2
}

function base64Bytes(value: string): Uint8Array | null {
  try {
    const raw = typeof atob === 'function' ? atob(value) : ''
    return Uint8Array.from(raw, (char) => char.charCodeAt(0))
  } catch {
    return null
  }
}

export interface YahooPricing {
  symbol: string
  price: number
  prevClose?: number
  at?: number
}

/** Decodes one Yahoo `pricing` frame. Unknown or malformed frames return null. */
export function yahooPricing(raw: string): YahooPricing | null {
  if (raw.length > 2_000_000) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object') return null
  const body = parsed as { type?: unknown; message?: unknown }
  if (body.type !== 'pricing' || typeof body.message !== 'string') return null
  const bytes = base64Bytes(body.message)
  if (!bytes) return null

  let offset = 0
  let symbol = ''
  let price = 0
  let prevClose: number | undefined
  let at: number | undefined
  while (offset < bytes.length) {
    const key = readVarint(bytes, offset)
    if (!key) return null
    offset = key[1]
    const field = Math.floor(key[0] / 8)
    const wire = key[0] % 8
    if (wire === 0) {
      const next = readVarint(bytes, offset)
      if (!next) return null
      offset = next[1]
      if (field === 3) {
        const time = zigzag(next[0])
        if (Number.isFinite(time) && time > 1e12 && time < Date.now() + 86_400_000) at = time
      }
    } else if (wire === 1) {
      if (offset + 8 > bytes.length) return null
      if (field === 16)
        prevClose = new DataView(bytes.buffer, bytes.byteOffset + offset, 8).getFloat64(0, true)
      offset += 8
    } else if (wire === 2) {
      const length = readVarint(bytes, offset)
      if (!length) return null
      offset = length[1]
      const end = offset + length[0]
      if (end > bytes.length) return null
      if (field === 1) symbol = new TextDecoder().decode(bytes.subarray(offset, end))
      offset = end
    } else if (wire === 5) {
      if (offset + 4 > bytes.length) return null
      const value = new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getFloat32(0, true)
      if (field === 2) price = value
      if (field === 16) prevClose = value
      offset += 4
    } else {
      return null
    }
  }
  if (!symbol || !(price > 0)) return null
  return {
    symbol,
    price,
    prevClose: prevClose && prevClose > 0 ? prevClose : undefined,
    at,
  }
}

export function yahooStreamSymbol(symbol: string): string | undefined {
  const mapped = YAHOO_BY_DESK[symbol]
  if (mapped) return mapped
  if (!isStockSymbol(symbol)) return undefined
  return providerSymbol(symbol).replace(/\./g, '-')
}

export function deskFromYahoo(symbol: string): string {
  const mapped = DESK_BY_YAHOO[symbol]
  if (mapped) return mapped
  if (symbol.endsWith('-USD')) return deskSymbol('Coinbase', symbol.slice(0, -4))
  if (symbol.endsWith('=X')) return symbol.slice(0, -2)
  return deskSymbol('NYSE', symbol.replace(/-/g, '.'))
}

/** Streams stock, energy and FX prints from Yahoo. Returns a stop function. */
export function startYahooStream(symbols: string[], handlers: StreamHandlers): () => void {
  const { onQuotes, onStatus } = handlers
  const tickers = [
    ...new Set(symbols.map(yahooStreamSymbol).filter((value): value is string => Boolean(value))),
  ].slice(0, MAX_STREAM_SYMBOLS)
  if (tickers.length === 0) return () => {}
  if (typeof WebSocket === 'undefined') {
    onStatus({ state: 'idle', detail: 'This browser has no WebSocket support', at: Date.now() })
    return () => {}
  }

  let socket: WebSocket | null = null
  let retry = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  let stopped = false

  const schedule = () => {
    if (stopped || timer) return
    retry = Math.min(retry + 1, 5)
    const wait = Math.min(20_000, 1_000 * 2 ** (retry - 1))
    timer = setTimeout(() => {
      timer = null
      connect()
    }, wait)
  }

  const connect = () => {
    if (stopped) return
    onStatus({
      state: 'connecting',
      detail: `Opening Yahoo pricing for ${tickers.length} symbols`,
      at: Date.now(),
    })
    let next: WebSocket
    try {
      next = new WebSocket(handlers.url ?? YAHOO_WS)
    } catch {
      onStatus({
        state: 'error',
        detail: 'Yahoo pricing socket could not be opened',
        at: Date.now(),
      })
      schedule()
      return
    }
    socket = next
    next.onopen = () => {
      retry = 0
      try {
        next.send(JSON.stringify({ subscribe: tickers }))
      } catch {
        // the close handler retries a socket that cannot take a send
      }
      onStatus({
        state: 'live',
        detail: `Streaming ${tickers.length} stock, energy and FX symbols from Yahoo`,
        at: Date.now(),
      })
    }
    next.onmessage = (event: MessageEvent) => {
      const pricing = yahooPricing(typeof event.data === 'string' ? event.data : '')
      if (!pricing) return
      const symbol = deskFromYahoo(pricing.symbol)
      const quote: QuoteUpdate = {
        price: pricing.price,
        prevClose: pricing.prevClose,
        source: 'Yahoo stream',
        at: Date.now(),
        providerAt: pricing.at,
      }
      onQuotes({ [symbol]: quote })
    }
    next.onerror = () => {
      if (stopped) return
      onStatus({
        state: 'error',
        detail: 'Yahoo pricing stream dropped — retrying',
        at: Date.now(),
      })
    }
    next.onclose = () => {
      if (stopped) return
      onStatus({
        state: 'closed',
        detail: 'Yahoo pricing stream closed — retrying',
        at: Date.now(),
      })
      schedule()
    }
  }

  connect()
  return () => {
    stopped = true
    if (timer) clearTimeout(timer)
    timer = null
    if (socket) {
      socket.onopen = null
      socket.onmessage = null
      socket.onerror = null
      socket.onclose = null
      try {
        socket.close()
      } catch {
        // already gone
      }
      socket = null
    }
  }
}
