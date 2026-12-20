import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  FEE,
  OPTION_MULTIPLIER,
  OPTION_WRITE_MARGIN_PCT,
  SHORT_MARGIN_PCT,
  type Holding,
  type OptionContract,
  type OptionHolding,
  type OptionType,
  type OrderIntent,
  type OrderType,
  type PositionSide,
  type ShortHolding,
  type Side,
} from '../trade'
import type { Instrument } from '../market'
import { defineBroker, paperConnection, venueSymbol, type BrokerConnection } from '../brokers'
import { money, price } from '../format'
import { quoteStale } from '../session'
import type { StrategyId } from '../bot'
import { reviewSummary, type ProposalReview } from '../agents'
import type { IndicatorReading } from '../trade'
import { optionContractLabel, optionGreeksFor, optionKey, optionMark } from '../options'
import {
  fetchOptionChain,
  optionLiquidityWarning,
  providerImpliedVolatility,
  providerMark,
  rememberChain,
  type OptionChain,
} from '../optionChain'

type TradeMethod = 'spot' | 'call' | 'put'

interface Props {
  instrument: Instrument
  cash: number
  holding?: Holding
  short?: ShortHolding
  options?: Record<string, OptionHolding>
  connections: BrokerConnection[]
  activeBrokerId: string
  maxQuoteAgeSec: number
  /** The routed venue is the one saved for this instrument's asset class. */
  remembered: boolean
  /** Real-data mode blocks new paper entries without verified bars and a provider quote. */
  requireRealData?: boolean
  /** A price clicked on the chart; each pick opens a limit order at that level. */
  pickedPrice?: { price: number; at: number } | null
  recommendation: {
    strategy: StrategyId | null
    dir: -1 | 0 | 1
    reason: string
    regime: string
    verifiedHistory: boolean
    indicators: IndicatorReading[]
  }
  onRoute: (id: string) => void
  /** Opens the Trades view so a resting order or fill is one click away. */
  onOpenTrades?: () => void
  onPropose?: (
    side: Side,
    type: OrderType,
    limit: number,
  ) => { stopLoss: number; takeProfit: number; rr: number } | null
  onSubmit: (
    side: Side,
    qty: number,
    type: OrderType,
    limit: number,
    setup?: { strategy: StrategyId; indicators: IndicatorReading[] },
    intent?: OrderIntent,
  ) => Promise<
    | {
        ok: true
        reviews?: ProposalReview[]
        levels?: { stopLoss: number; takeProfit: number; rr: number }
      }
    | {
        ok: false
        error: string
        reviews?: ProposalReview[]
        levels?: { stopLoss: number; takeProfit: number; rr: number }
      }
  >
}

export default function TradeTicket({
  instrument,
  cash,
  holding,
  short,
  options = {},
  connections,
  activeBrokerId,
  maxQuoteAgeSec,
  remembered,
  requireRealData = false,
  pickedPrice,
  recommendation,
  onRoute,
  onOpenTrades,
  onPropose,
  onSubmit,
}: Props) {
  const [method, setMethod] = useState<TradeMethod>('spot')
  const [direction, setDirection] = useState<PositionSide>('long')
  const [side, setSide] = useState<Side>('buy')
  const [type, setType] = useState<OrderType>('market')
  const [qtyText, setQtyText] = useState('')
  const [limitText, setLimitText] = useState(() => instrument.price.toFixed(instrument.dp))
  const [strikeText, setStrikeText] = useState(() => instrument.price.toFixed(instrument.dp))
  const [expiryDays, setExpiryDays] = useState(7)
  const [chain, setChain] = useState<OptionChain | null>(null)
  const [chainStatus, setChainStatus] = useState<
    'idle' | 'loading' | 'live' | 'model' | 'unsupported'
  >('idle')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [pending, setPending] = useState(false)
  const [reviews, setReviews] = useState<ProposalReview[] | null>(null)
  const [levels, setLevels] = useState<{
    stopLoss: number
    takeProfit: number
    rr: number
  } | null>(null)

  const markOption = useCallback(
    (next: OptionContract): number =>
      providerMark(chain, next) ?? optionMark(next, instrument.price, instrument.vol),
    [chain, instrument.price, instrument.vol],
  )

  useEffect(() => {
    setError('')
    setNotice('')
    setReviews(null)
    setLevels(null)
  }, [side, type, method, direction])

  const previousMethodRef = useRef<TradeMethod>('spot')
  useEffect(() => {
    const previous = previousMethodRef.current
    previousMethodRef.current = method
    if (method === 'spot') setSide(direction === 'short' ? 'sell' : 'buy')
    else if (previous === 'spot') setSide('buy')
  }, [method, direction])

  const lastPickRef = useRef('')
  useEffect(() => {
    if (!pickedPrice || !Number.isFinite(pickedPrice.price) || pickedPrice.price <= 0) {
      lastPickRef.current = ''
      return
    }
    const pickKey = `${pickedPrice.price}:${pickedPrice.at}`
    if (lastPickRef.current === pickKey) return
    lastPickRef.current = pickKey
    setType('limit')
    if (method === 'spot') {
      setLimitText(pickedPrice.price.toFixed(instrument.dp))
    } else {
      const dayMs = 24 * 60 * 60 * 1000
      const expiry =
        Math.floor(Date.now() / dayMs) * dayMs + Math.max(1, Math.round(expiryDays)) * dayMs
      setStrikeText(pickedPrice.price.toFixed(instrument.dp))
      setLimitText(
        markOption({
          underlying: instrument.symbol,
          type: method === 'put' ? 'put' : 'call',
          strike: pickedPrice.price,
          expiry,
        }).toFixed(4),
      )
    }
    setError('')
    setNotice('')
  }, [
    pickedPrice,
    instrument.dp,
    instrument.price,
    instrument.symbol,
    instrument.vol,
    markOption,
    method,
    expiryDays,
  ])

  const lastSymbolRef = useRef(instrument.symbol)
  useEffect(() => {
    if (lastSymbolRef.current === instrument.symbol) return
    lastSymbolRef.current = instrument.symbol
    setQtyText('')
    setType('market')
    const nextStrike = instrument.price
    const dayMs = 24 * 60 * 60 * 1000
    const nextExpiry =
      Math.floor(Date.now() / dayMs) * dayMs + Math.max(1, Math.round(expiryDays)) * dayMs
    setLimitText(
      method === 'spot'
        ? nextStrike.toFixed(instrument.dp)
        : markOption({
            underlying: instrument.symbol,
            type: method === 'put' ? 'put' : 'call',
            strike: nextStrike,
            expiry: nextExpiry,
          }).toFixed(4),
    )
    setStrikeText(nextStrike.toFixed(instrument.dp))
    setError('')
    setNotice('')
    setReviews(null)
    setLevels(null)
  }, [
    instrument.symbol,
    instrument.price,
    instrument.dp,
    instrument.vol,
    markOption,
    method,
    expiryDays,
  ])

  const activeConn =
    connections.find((c) => c.id === activeBrokerId) ?? connections[0] ?? paperConnection()
  const activeDef = defineBroker(activeConn.kind)
  const activePair =
    activeConn.kind === 'paper'
      ? instrument.symbol
      : venueSymbol(activeConn.kind, instrument.symbol)
  const blocked = Boolean(activeConn.kind !== 'paper' && !activePair)
  const quoteFresh = instrument.live && !quoteStale(instrument, Date.now(), maxQuoteAgeSec * 1000)
  const quoteLive = quoteFresh && instrument.quoteKind !== 'snapshot'
  const quoteCurrent = quoteLive
  const quoteBlocked = type === 'market' && activeConn.kind !== 'paper' && !quoteLive

  const qty = Number(qtyText)
  const validQty = Number.isFinite(qty) && qty > 0 ? qty : 0
  const limit = Number(limitText)
  const validLimit = Number.isFinite(limit) && limit > 0 ? limit : 0
  const isOption = method !== 'spot'
  const optionType: OptionType = method === 'put' ? 'put' : 'call'
  const strike = Number(strikeText)
  const validStrike = Number.isFinite(strike) && strike > 0 ? strike : 0
  const dayMs = 24 * 60 * 60 * 1000
  const expiry =
    Math.floor(Date.now() / dayMs) * dayMs + Math.max(1, Math.round(expiryDays)) * dayMs
  const contract = useMemo<OptionContract>(
    () => ({
      underlying: instrument.symbol,
      type: optionType,
      strike: validStrike || instrument.price,
      expiry,
    }),
    [instrument.symbol, optionType, validStrike, instrument.price, expiry],
  )
  const providerEligible = instrument.cls === 'Stocks'

  useEffect(() => {
    if (!isOption || !providerEligible) {
      setChain(null)
      setChainStatus(isOption ? 'unsupported' : 'idle')
      return
    }
    const controller = new AbortController()
    const load = async () => {
      setChainStatus((current) => (current === 'live' ? 'live' : 'loading'))
      try {
        let next = await fetchOptionChain(instrument.symbol, expiry, controller.signal)
        if (!next && !controller.signal.aborted) {
          next = await fetchOptionChain(instrument.symbol, undefined, controller.signal)
        }
        if (controller.signal.aborted) return
        if (next) {
          rememberChain(next)
          setChain(next)
          setChainStatus('live')
        } else {
          setChain(null)
          setChainStatus('model')
        }
      } catch {
        if (!controller.signal.aborted) {
          setChain(null)
          setChainStatus('model')
        }
      }
    }
    void load()
    const id = window.setInterval(() => void load(), 60_000)
    return () => {
      controller.abort()
      window.clearInterval(id)
    }
  }, [isOption, providerEligible, instrument.symbol, expiry])

  const expiryAdjustedRef = useRef('')
  useEffect(() => {
    if (!isOption || !chain || chain.expiries.length === 0) return
    const key = `${instrument.symbol}:${method}`
    if (expiryAdjustedRef.current === key) return
    if (chain.expiries.some((value) => Math.abs(value - expiry) < dayMs / 2)) {
      expiryAdjustedRef.current = key
      return
    }
    const next = chain.expiries.find((value) => value >= Date.now() - dayMs) ?? chain.expiries[0]
    if (!next) return
    expiryAdjustedRef.current = key
    const days = Math.max(1, Math.round((next - Math.floor(Date.now() / dayMs) * dayMs) / dayMs))
    if (days !== expiryDays) setExpiryDays(days)
  }, [chain, isOption, instrument.symbol, method, expiry, expiryDays, dayMs])

  const strikeAdjustedRef = useRef('')
  useEffect(() => {
    if (!isOption || !chain) return
    const key = `${instrument.symbol}:${optionType}:${expiry}`
    if (strikeAdjustedRef.current === key) return
    if (providerMark(chain, contract) !== undefined) {
      strikeAdjustedRef.current = key
      return
    }
    const strikes = [
      ...new Set(
        chain.quotes.filter((quote) => quote.type === optionType).map((quote) => quote.strike),
      ),
    ]
    if (strikes.length === 0) return
    const nearest = strikes.reduce((best, value) =>
      Math.abs(value - contract.strike) < Math.abs(best - contract.strike) ? value : best,
    )
    strikeAdjustedRef.current = key
    if (nearest === contract.strike) return
    setStrikeText(String(nearest))
    if (type === 'limit') setLimitText(markOption({ ...contract, strike: nearest }).toFixed(4))
  }, [chain, contract, expiry, instrument.symbol, isOption, markOption, optionType, type])

  const premium = isOption && validStrike ? markOption(contract) : 0
  const optionHolding = isOption ? options[optionKey(contract)] : undefined
  const providerIV = isOption ? providerImpliedVolatility(chain, contract) : undefined
  const greeks =
    isOption && validStrike
      ? optionGreeksFor(contract, instrument.price, instrument.vol, Date.now(), providerIV)
      : null
  const liquidity = isOption ? optionLiquidityWarning(chain, contract, side) : null
  const dayStart = Math.floor(Date.now() / dayMs) * dayMs
  const listedExpiries = (chain?.expiries ?? []).filter((value) => value >= dayStart - dayMs / 2)
  const listedExpiry = listedExpiries.find((value) => Math.abs(value - expiry) < dayMs / 2)
  const isSpotShort = method === 'spot' && direction === 'short'
  const openingEntry = isOption
    ? side === 'buy'
      ? optionHolding?.side !== 'short'
      : optionHolding?.side !== 'long'
    : isSpotShort
      ? side === 'sell'
      : side === 'buy'
  const dataBlocked =
    requireRealData &&
    activeConn.kind === 'paper' &&
    openingEntry &&
    (!instrument.live || !recommendation.verifiedHistory)
  const fillPrice = isOption
    ? type === 'limit' && validLimit
      ? validLimit
      : premium
    : type === 'limit' && validLimit
      ? validLimit
      : instrument.price
  const previewLevels =
    !isOption && !isSpotShort
      ? (onPropose?.(side, type, type === 'limit' ? validLimit : 0) ?? null)
      : null
  const shownLevels = levels ?? previewLevels
  const levelDp = isOption ? 4 : instrument.dp
  const notional = validQty * fillPrice * (isOption ? OPTION_MULTIPLIER : 1)
  const fee = notional * FEE
  const optionWriteMargin =
    validQty *
    Math.max(contract.strike, instrument.price) *
    OPTION_MULTIPLIER *
    OPTION_WRITE_MARGIN_PCT
  const buyingPower = Math.max(
    0,
    isOption
      ? side === 'sell' && optionHolding?.side !== 'long'
        ? cash /
          Math.max(
            1e-9,
            Math.max(contract.strike, instrument.price) *
              OPTION_MULTIPLIER *
              OPTION_WRITE_MARGIN_PCT *
              (1 + FEE),
          )
        : cash / Math.max(1e-9, fillPrice * OPTION_MULTIPLIER * (1 + FEE))
      : isSpotShort
        ? cash / (fillPrice * SHORT_MARGIN_PCT * (1 + FEE))
        : cash / (fillPrice * (1 + FEE)),
  )
  const available = (() => {
    if (isOption) {
      if (side === 'buy' && optionHolding?.side === 'short') return optionHolding.qty
      if (side === 'sell' && optionHolding?.side === 'long') return optionHolding.qty
      return buyingPower
    }
    if (isSpotShort) return side === 'buy' ? (short?.qty ?? 0) : buyingPower
    return side === 'buy' ? buyingPower : (holding?.qty ?? 0)
  })()
  const intent: OrderIntent = isOption
    ? { kind: 'option', optionType, strike: contract.strike, expiry }
    : { kind: 'spot', direction }

  const setFraction = (fraction: number) => {
    const amount = available * fraction
    setQtyText(
      amount > 0
        ? amount
            .toFixed(amount >= 1 ? 4 : 6)
            .replace(/0+$/, '')
            .replace(/\.$/, '')
        : '',
    )
    setError('')
    setNotice('')
    setReviews(null)
    setLevels(null)
  }

  const syncOptionLimit = (
    nextStrike: number,
    nextType: 'call' | 'put' = optionType,
    nextExpiryDays = expiryDays,
  ) => {
    if (type !== 'limit' || !(nextStrike > 0)) return
    const dayMs = 24 * 60 * 60 * 1000
    const nextExpiry =
      Math.floor(Date.now() / dayMs) * dayMs + Math.max(1, Math.round(nextExpiryDays)) * dayMs
    setLimitText(
      markOption({ ...contract, type: nextType, strike: nextStrike, expiry: nextExpiry }).toFixed(
        4,
      ),
    )
  }

  const pickStrike = (nextStrike: number, nextType: 'call' | 'put' = optionType) => {
    setStrikeText(String(nextStrike))
    syncOptionLimit(nextStrike, nextType)
    setError('')
  }

  const submit = async () => {
    if (pending) return
    if (blocked) {
      setError(`${activeConn.label} does not list ${instrument.symbol}. Pick another venue.`)
      return
    }
    if (dataBlocked) {
      setError(
        'Real-data mode needs verified provider bars and a provider quote before opening this position.',
      )
      return
    }
    if (!validQty) {
      setError('Enter a quantity above zero.')
      return
    }
    if (type === 'limit' && !validLimit) {
      setError('Enter a limit price above zero.')
      return
    }
    if (isOption && !validStrike) {
      setError('Enter a strike above zero.')
      return
    }
    if (liquidity?.level === 'blocked') {
      setError(liquidity.message)
      return
    }
    setPending(true)
    setNotice('')
    const setup = recommendation.strategy
      ? {
          strategy: recommendation.strategy,
          indicators: recommendation.indicators,
        }
      : undefined
    const result = await onSubmit(side, validQty, type, validLimit, setup, intent)
    setPending(false)
    setReviews(result.reviews ?? null)
    setLevels(result.levels ?? null)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setQtyText('')
    setError('')
    setNotice(
      type === 'limit'
        ? 'Limit order resting. Track it in Trades → Working orders.'
        : `Order placed for ${qtyLabel} ${isOption ? optionContractLabel(contract) : instrument.symbol}.`,
    )
  }

  const qtyLabel = validQty ? validQty.toLocaleString('en-US', { maximumFractionDigits: 4 }) : ''
  const sideVerb = isOption
    ? side === 'buy'
      ? optionHolding?.side === 'short'
        ? 'Cover'
        : 'Buy'
      : optionHolding?.side === 'long'
        ? 'Sell'
        : 'Write'
    : isSpotShort
      ? side === 'sell'
        ? 'Short'
        : 'Cover'
      : side === 'buy'
        ? 'Buy'
        : 'Sell'
  const actionLabel = pending
    ? 'Sending…'
    : type === 'limit'
      ? `${sideVerb} ${qtyLabel} ${isOption ? optionContractLabel(contract) : instrument.symbol} at limit`
      : `${sideVerb} ${qtyLabel} ${isOption ? optionContractLabel(contract) : instrument.symbol}`

  return (
    <section className="card">
      <header className="card__head">
        <h3>Order ticket</h3>
        <span className="panel__meta">
          {isOption ? optionContractLabel(contract) : instrument.symbol}
        </span>
      </header>

      <div className="method-toggle" role="group" aria-label="Trading method">
        {(['spot', 'call', 'put'] as TradeMethod[]).map((item) => (
          <button
            key={item}
            className={method === item ? 'method-toggle__btn is-active' : 'method-toggle__btn'}
            aria-pressed={method === item}
            onClick={() => {
              setMethod(item)
              if (type === 'limit') {
                if (item === 'spot') {
                  setLimitText(instrument.price.toFixed(instrument.dp))
                } else {
                  const nextContract: OptionContract = {
                    ...contract,
                    type: item === 'put' ? 'put' : 'call',
                  }
                  setLimitText(markOption(nextContract).toFixed(4))
                }
              }
            }}
          >
            {item === 'spot' ? 'Spot' : item === 'call' ? 'Call' : 'Put'}
          </button>
        ))}
      </div>

      {!isOption && (
        <div className="direction-toggle" role="group" aria-label="Spot direction">
          <button
            className={
              direction === 'long' ? 'direction-toggle__btn is-active' : 'direction-toggle__btn'
            }
            aria-pressed={direction === 'long'}
            onClick={() => setDirection('long')}
          >
            Long
          </button>
          <button
            className={
              direction === 'short' ? 'direction-toggle__btn is-active' : 'direction-toggle__btn'
            }
            aria-pressed={direction === 'short'}
            onClick={() => setDirection('short')}
          >
            Short
          </button>
        </div>
      )}

      <div className="side-toggle" role="group" aria-label="Order side">
        <button
          className={
            side === 'buy' ? 'side-toggle__btn side-toggle__btn--buy is-active' : 'side-toggle__btn'
          }
          aria-pressed={side === 'buy'}
          onClick={() => setSide('buy')}
        >
          {isSpotShort ? 'Cover' : isOption && optionHolding?.side === 'short' ? 'Cover' : 'Buy'}
        </button>
        <button
          className={
            side === 'sell'
              ? 'side-toggle__btn side-toggle__btn--sell is-active'
              : 'side-toggle__btn'
          }
          aria-pressed={side === 'sell'}
          onClick={() => setSide('sell')}
        >
          {isSpotShort
            ? 'Short'
            : isOption && optionHolding?.side === 'long'
              ? 'Sell'
              : isOption
                ? 'Write'
                : 'Sell'}
        </button>
      </div>

      <div className="type-toggle" role="group" aria-label="Order type">
        <button
          className={type === 'market' ? 'type-toggle__btn is-active' : 'type-toggle__btn'}
          aria-pressed={type === 'market'}
          onClick={() => setType('market')}
        >
          Market
        </button>
        <button
          className={type === 'limit' ? 'type-toggle__btn is-active' : 'type-toggle__btn'}
          aria-pressed={type === 'limit'}
          onClick={() => {
            setType('limit')
            setLimitText(
              (isOption ? premium : instrument.price).toFixed(isOption ? 4 : instrument.dp),
            )
          }}
        >
          Limit
        </button>
      </div>

      <div className="venue" role="group" aria-label="Route orders to">
        <div className="venue__head">
          <span>Route to</span>
          <span>{activeConn.kind === 'paper' ? 'simulated fills' : activeDef.name}</span>
        </div>
        <div className="venue__row">
          {connections.map((conn) => {
            const pair =
              conn.kind === 'paper' ? instrument.symbol : venueSymbol(conn.kind, instrument.symbol)
            const isActive = conn.id === activeConn.id
            return (
              <button
                key={conn.id}
                className={`venue__btn${isActive ? ' is-active' : ''}`}
                aria-pressed={isActive}
                disabled={!pair || ((isOption || isSpotShort) && conn.kind !== 'paper')}
                title={
                  (isOption || isSpotShort) && conn.kind !== 'paper'
                    ? 'Short and option orders settle on the paper ledger only'
                    : pair
                      ? `${instrument.symbol} orders go to ${conn.label} as ${pair}`
                      : `${conn.label} does not list ${instrument.symbol}`
                }
                onClick={() => {
                  onRoute(conn.id)
                  setError('')
                }}
              >
                {conn.label}
                <span className="venue__pair">{pair ?? 'not listed'}</span>
              </button>
            )
          })}
        </div>
        {remembered && (
          <p className="venue__note">
            Saved for {instrument.cls} — switching instruments of this class picks{' '}
            {activeConn.label} automatically.
          </p>
        )}
      </div>

      {isOption && (
        <div className="option-fields">
          <label className="field">
            <span>Strike</span>
            <div className="qty-field">
              <input
                type="text"
                inputMode="decimal"
                value={strikeText}
                onChange={(event) => {
                  setStrikeText(event.target.value)
                  syncOptionLimit(Number(event.target.value))
                  setError('')
                  setNotice('')
                }}
                aria-label="Option strike"
              />
              <span className="qty-field__unit">USD</span>
            </div>
          </label>
          {listedExpiries.length > 0 && (
            <label className="field option-fields__wide">
              <span>Listed expiry</span>
              <select
                value={listedExpiry ?? ''}
                onChange={(event) => {
                  const value = Number(event.target.value)
                  if (!(value > 0)) return
                  const days = Math.max(1, Math.round((value - dayStart) / dayMs))
                  setExpiryDays(days)
                  syncOptionLimit(validStrike, optionType, days)
                  setError('')
                  setNotice('')
                }}
                aria-label="Listed option expiry"
              >
                <option value="">Custom</option>
                {listedExpiries.map((value) => (
                  <option key={value} value={value}>
                    {new Date(value).toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                      timeZone: 'UTC',
                    })}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="field">
            <span>Expiry</span>
            <div className="qty-field">
              <input
                type="number"
                min={1}
                max={365}
                value={expiryDays}
                onChange={(event) => {
                  const days = Number(event.target.value) || 1
                  setExpiryDays(days)
                  syncOptionLimit(validStrike, optionType, days)
                  setError('')
                  setNotice('')
                }}
                aria-label="Days to expiry"
              />
              <span className="qty-field__unit">days</span>
            </div>
          </label>
          <p className="ticket__option-note">
            {chainStatus === 'live'
              ? `Yahoo Finance chain · ${chain?.quotes.length ?? 0} contracts.`
              : chainStatus === 'loading'
                ? 'Loading the Yahoo option chain…'
                : chainStatus === 'unsupported'
                  ? 'Yahoo option chains cover stocks only — using Black-Scholes.'
                  : 'Yahoo chain unavailable — using Black-Scholes.'}{' '}
            Paper {optionType} premium {price(premium, 4)} per unit
            {providerIV ? ` · IV ${(providerIV * 100).toFixed(1)}% from Yahoo` : ''} ·{' '}
            {OPTION_MULTIPLIER}× multiplier.{' '}
            {side === 'buy'
              ? optionHolding?.side === 'short'
                ? 'Covering a written contract closes the assignment risk.'
                : 'Max loss is the premium paid.'
              : optionHolding?.side === 'long'
                ? 'Selling this long contract closes the position at the model premium.'
                : `Writing reserves 20% strike margin (${money(optionWriteMargin)} at this size) and carries assignment risk.`}
          </p>
          {liquidity && (
            <p
              className={`ticket__option-warning${liquidity.level === 'blocked' ? ' is-blocked' : ''}`}
              role="status"
            >
              {liquidity.message}
            </p>
          )}
          {greeks && (
            <p className="ticket__option-note">
              Δ {greeks.delta.toFixed(2)} · Γ {greeks.gamma.toFixed(4)} · Θ{' '}
              {greeks.theta.toFixed(3)}/day · ν {greeks.vega.toFixed(3)} per vol point
            </p>
          )}
        </div>
      )}

      {isOption && (
        <div className="option-chain" aria-label="Option chain">
          <div className="option-chain__head">
            <span>Strike</span>
            <span>Call</span>
            <span>Put</span>
          </div>
          {[-2, -1, 0, 1, 2].map((offset) => {
            const strike = Number((instrument.price * (1 + offset * 0.01)).toFixed(instrument.dp))
            const call = markOption({ ...contract, type: 'call', strike })
            const put = markOption({ ...contract, type: 'put', strike })
            return (
              <div className="option-chain__row" key={offset}>
                <button
                  type="button"
                  className={strike === contract.strike ? 'is-active' : ''}
                  onClick={() => pickStrike(strike)}
                >
                  {strike}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMethod('call')
                    pickStrike(strike, 'call')
                  }}
                >
                  {price(call, 4)}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMethod('put')
                    pickStrike(strike, 'put')
                  }}
                >
                  {price(put, 4)}
                </button>
              </div>
            )
          })}
        </div>
      )}

      <label className="field">
        <span>{isOption ? 'Contracts' : 'Quantity'}</span>
        <div className="qty-field">
          <input
            type="text"
            inputMode="decimal"
            placeholder="0.00"
            value={qtyText}
            onChange={(e) => {
              setQtyText(e.target.value)
              setError('')
              setNotice('')
              setReviews(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submit()
            }}
            aria-label={`Quantity of ${instrument.symbol}`}
          />
          <span className="qty-field__unit">{isOption ? 'contracts' : instrument.symbol}</span>
        </div>
      </label>

      {type === 'limit' && (
        <label className="field">
          <span>{isOption ? 'Limit premium' : 'Limit price'}</span>
          <div className="qty-field">
            <input
              type="text"
              inputMode="decimal"
              value={limitText}
              onChange={(e) => {
                setLimitText(e.target.value)
                setError('')
                setNotice('')
                setReviews(null)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submit()
              }}
              aria-label={`Limit price for ${instrument.symbol}`}
            />
            <span className="qty-field__unit">USD</span>
          </div>
        </label>
      )}

      <div className="presets">
        {[
          { label: '10%', fraction: 0.1 },
          { label: '25%', fraction: 0.25 },
          { label: '50%', fraction: 0.5 },
          { label: 'Max', fraction: 1 },
        ].map((preset) => (
          <button key={preset.label} onClick={() => setFraction(preset.fraction)}>
            {preset.label}
          </button>
        ))}
      </div>

      <dl className="kv kv--tight ticket__summary">
        <div>
          <dt>
            {isOption
              ? side === 'buy' && optionHolding?.side === 'short'
                ? 'Contracts to cover'
                : 'Buying power'
              : isSpotShort
                ? side === 'buy'
                  ? 'Short available'
                  : 'Margin available'
                : side === 'buy'
                  ? 'Buying power'
                  : 'Available'}
          </dt>
          <dd>
            {(isOption && side === 'buy' && optionHolding?.side === 'short') ||
            (isOption && side === 'sell' && optionHolding?.side === 'long') ||
            (!isOption && side === (isSpotShort ? 'buy' : 'sell'))
              ? `${available.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')} ${
                  isOption ? 'contracts' : 'units'
                }`
              : money(cash)}
          </dd>
        </div>
        <div>
          <dt>
            {isOption
              ? type === 'limit'
                ? 'Limit premium value'
                : 'Premium value'
              : isSpotShort
                ? type === 'limit'
                  ? 'Limit short notional'
                  : 'Short notional'
                : type === 'limit'
                  ? 'Limit notional'
                  : 'Notional'}
          </dt>
          <dd>{money(notional)}</dd>
        </div>
        <div>
          <dt>Commission</dt>
          <dd>{money(fee)}</dd>
        </div>
        <div>
          <dt>
            {isOption
              ? side === 'buy'
                ? 'Premium + fee'
                : 'Net premium'
              : isSpotShort
                ? side === 'sell'
                  ? 'Net proceeds'
                  : 'Buy-back cost'
                : type === 'limit'
                  ? 'Est. cost at limit'
                  : side === 'buy'
                    ? 'Total cost'
                    : 'Net proceeds'}
          </dt>
          <dd>{money(side === 'buy' ? notional + fee : Math.max(0, notional - fee))}</dd>
        </div>
      </dl>

      <p className="ticket__hint">
        {isOption
          ? `Model-priced paper ${optionType} · ${optionContractLabel(contract)} · model mark from ${instrument.symbol} at ${price(instrument.price, instrument.dp)} · 2 bps commission`
          : isSpotShort
            ? `Short ${side === 'sell' ? 'sale' : 'cover'} at ${price(instrument.price, instrument.dp)} · 2 bps commission · paper ledger`
            : type === 'limit'
              ? `Rests until ${instrument.symbol} trades ${side === 'buy' ? 'at or below' : 'at or above'} ${
                  validLimit ? price(validLimit, instrument.dp) : '—'
                } · 2 bps commission`
              : `Fill at ${price(instrument.price, instrument.dp)} · 2 basis points commission · ${
                  quoteCurrent
                    ? `Live · ${instrument.source ?? 'provider'}`
                    : instrument.quoteKind === 'snapshot'
                      ? `Snapshot · ${instrument.source ?? 'provider'} (not streaming)`
                      : instrument.live
                        ? `Stale · ${instrument.source ?? 'provider'}`
                        : 'Simulated quote'
                }`}
      </p>

      <p className="ticket__route">
        {isOption || isSpotShort
          ? type === 'limit'
            ? 'Paper-ledger limit order. It rests locally until the premium or spot price trades through it.'
            : 'Paper-ledger order. Short and option fills are simulated locally and are not sent to a broker.'
          : type === 'limit'
            ? activeConn.kind === 'paper'
              ? 'Limit orders rest in the terminal ledger until they fill.'
              : 'Limit orders are paper-only. Switch to the paper ledger to place one.'
            : activeConn.kind === 'paper'
              ? 'Market fills are simulated locally by the paper ledger.'
              : quoteCurrent
                ? `Market orders are sent to ${activeConn.label}${
                    activePair && activePair !== instrument.symbol ? ` as ${activePair}` : ''
                  }.`
                : 'External orders are disabled until this instrument has a fresh live quote.'}
      </p>

      {!isOption && !isSpotShort && (
        <p className="ticket__setup">
          {recommendation.strategy
            ? `Ticket model: ${recommendation.strategy} · ${recommendation.regime} · ${
                recommendation.verifiedHistory
                  ? 'verified bars'
                  : 'simulated history, paper research only'
              }. ${recommendation.reason}`
            : recommendation.reason}
        </p>
      )}

      {blocked && (
        <p className="ticket__route ticket__route--warn">
          {activeConn.label} does not list {instrument.symbol}. It trades{' '}
          {activeDef.coverage.replace(/\.$/, '')}. Pick the paper ledger or another venue above.
        </p>
      )}
      {dataBlocked && (
        <p className="ticket__route ticket__route--warn">
          Real-data mode is on. This market has{' '}
          {!instrument.live ? 'only a simulated quote' : 'no verified provider bars'}, so new
          entries are disabled. Turn it off in Settings to research simulated markets.
        </p>
      )}

      {shownLevels && (
        <div className="ticket__levels">
          <span>Agent stop {price(shownLevels.stopLoss, levelDp)}</span>
          <span>Agent target {price(shownLevels.takeProfit, levelDp)}</span>
          {shownLevels.rr > 0 && <span>R:R 1:{shownLevels.rr.toFixed(2)}</span>}
        </div>
      )}

      {reviews && reviews.length > 0 && (
        <details className="proposal__review ticket__review" open={reviewSummary(reviews).blocked}>
          <summary>
            Desk review
            <span>
              {reviewSummary(reviews).approve} approve · {reviewSummary(reviews).revise} revise ·{' '}
              {reviewSummary(reviews).reject} reject
            </span>
          </summary>
          <ul>
            {reviews.map((item) => (
              <li key={item.agentId} className={`proposal__opinion is-${item.verdict}`}>
                <span className="proposal__agent">{item.agentName}</span>
                <span className="proposal__verdict">{item.verdict}</span>
                <span className="proposal__confidence">{item.confidence}%</span>
                <p>{item.comment}</p>
              </li>
            ))}
          </ul>
        </details>
      )}

      {notice && (
        <div className="ticket__notice" role="status">
          <span>{notice}</span>
          {onOpenTrades && (
            <button type="button" className="ticket__notice-link" onClick={onOpenTrades}>
              Open Trades
            </button>
          )}
        </div>
      )}
      {error && <p className="error">{error}</p>}

      <button
        className="submit"
        onClick={() => void submit()}
        disabled={
          pending ||
          blocked ||
          quoteBlocked ||
          dataBlocked ||
          ((isOption || isSpotShort) && activeConn.kind !== 'paper')
        }
      >
        {actionLabel}
      </button>
    </section>
  )
}
