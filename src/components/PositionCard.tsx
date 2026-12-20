import { money, price } from '../format'
import { OPTION_MULTIPLIER, type Holding, type ShortHolding } from '../trade'
import type { Instrument } from '../market'
import type { PositionExit } from '../exits'

export interface OptionPositionRow {
  key: string
  label: string
  side: 'long' | 'short'
  qty: number
  avgPremium: number
  mark: number
  exit?: PositionExit
}

interface Props {
  instrument: Instrument
  holding?: Holding
  short?: ShortHolding
  exit?: PositionExit
  shortExit?: PositionExit
  options?: OptionPositionRow[]
  onClose: () => void
  onCloseQty?: (qty: number) => void
  onCloseShort?: () => void
  onCloseShortQty?: (qty: number) => void
  onCloseOption?: (key: string) => void
  onCloseOptionQty?: (key: string, qty: number) => void
  onExerciseOption?: (key: string) => void
}

export default function PositionCard({
  instrument,
  holding,
  short,
  exit,
  shortExit,
  options = [],
  onClose,
  onCloseQty,
  onCloseShort,
  onCloseShortQty,
  onCloseOption,
  onCloseOptionQty,
  onExerciseOption,
}: Props) {
  const qty = holding?.qty ?? 0
  const shortQty = short?.qty ?? 0
  const value = qty * instrument.price
  const cost = qty * (holding?.avgCost ?? 0)
  const pnl = value - cost
  const pnlPct = cost > 0 ? (pnl / cost) * 100 : 0
  const stopPct = exit ? ((instrument.price - exit.stopLoss) / instrument.price) * 100 : 0
  const targetPct = exit ? ((exit.takeProfit - instrument.price) / instrument.price) * 100 : 0
  const shortValue = shortQty * instrument.price
  const shortPnl = shortQty * ((short?.avgPrice ?? 0) - instrument.price)
  const shortPnlPct =
    short?.avgPrice && short.avgPrice > 0
      ? ((short.avgPrice - instrument.price) / short.avgPrice) * 100
      : 0
  const shortStopPct = shortExit
    ? ((shortExit.stopLoss - instrument.price) / instrument.price) * 100
    : 0
  const shortTargetPct = shortExit
    ? ((instrument.price - shortExit.takeProfit) / instrument.price) * 100
    : 0

  return (
    <section className="card">
      <header className="card__head">
        <h3>{shortQty > 0 && qty <= 0 ? 'Your short' : 'Your position'}</h3>
        <span className="panel__meta">
          {instrument.symbol}
          {shortExit?.trailPct
            ? ` · trail ${shortExit.trailPct}%`
            : exit?.trailPct
              ? ` · trail ${exit.trailPct}%`
              : ''}
        </span>
      </header>

      {qty <= 0 && shortQty <= 0 && options.length === 0 ? (
        <p className="empty">
          No position in {instrument.symbol}. Open a long, short, call or put from the ticket, or
          let the bot take its first trade.
        </p>
      ) : (
        <>
          {shortQty > 0 && (
            <>
              <dl className="kv kv--tight">
                <div>
                  <dt>Short units</dt>
                  <dd>{shortQty.toLocaleString('en-US', { maximumFractionDigits: 4 })}</dd>
                </div>
                <div>
                  <dt>Average entry</dt>
                  <dd>{price(short?.avgPrice ?? 0, instrument.dp)}</dd>
                </div>
                <div>
                  <dt>Liability</dt>
                  <dd>{money(shortValue)}</dd>
                </div>
                <div>
                  <dt>Open P&amp;L</dt>
                  <dd className={shortPnl >= 0 ? 'up' : 'down'}>
                    {shortPnl >= 0 ? '+' : '−'}
                    {money(Math.abs(shortPnl))} · {shortPnl >= 0 ? '+' : '−'}
                    {Math.abs(shortPnlPct).toFixed(2)}%
                  </dd>
                </div>
                {shortExit && (
                  <>
                    <div>
                      <dt>{shortExit.trailPct ? 'Trailing stop' : 'Stop'}</dt>
                      <dd className="down">
                        {price(shortExit.stopLoss, instrument.dp)}
                        <em className="kv__aside">{shortStopPct.toFixed(2)}% away</em>
                      </dd>
                    </div>
                    <div>
                      <dt>Target</dt>
                      <dd className="up">
                        {price(shortExit.takeProfit, instrument.dp)}
                        <em className="kv__aside">{shortTargetPct.toFixed(2)}% away</em>
                      </dd>
                    </div>
                  </>
                )}
              </dl>
              <button className="ghost-btn" onClick={onCloseShort ?? onClose}>
                Cover short at market
              </button>
              {onCloseShortQty && shortQty > 1 && (
                <button className="ghost-btn" onClick={() => onCloseShortQty(shortQty / 2)}>
                  Cover half at market
                </button>
              )}
            </>
          )}

          {qty > 0 && (
            <>
              <dl className="kv kv--tight">
                <div>
                  <dt>Units</dt>
                  <dd>{qty.toLocaleString('en-US', { maximumFractionDigits: 4 })}</dd>
                </div>
                <div>
                  <dt>Average cost</dt>
                  <dd>{price(holding?.avgCost ?? 0, instrument.dp)}</dd>
                </div>
                <div>
                  <dt>Market value</dt>
                  <dd>{money(value)}</dd>
                </div>
                <div>
                  <dt>Open P&amp;L</dt>
                  <dd className={pnl >= 0 ? 'up' : 'down'}>
                    {pnl >= 0 ? '+' : '−'}
                    {money(Math.abs(pnl))} · {pnl >= 0 ? '+' : '−'}
                    {Math.abs(pnlPct).toFixed(2)}%
                  </dd>
                </div>
                {exit && (
                  <>
                    <div>
                      <dt>{exit.trailPct ? 'Trailing stop' : 'Stop'}</dt>
                      <dd className="down">
                        {price(exit.stopLoss, instrument.dp)}
                        <em className="kv__aside">{stopPct.toFixed(2)}% away</em>
                      </dd>
                    </div>
                    <div>
                      <dt>Target</dt>
                      <dd className="up">
                        {price(exit.takeProfit, instrument.dp)}
                        <em className="kv__aside">{targetPct.toFixed(2)}% away</em>
                      </dd>
                    </div>
                  </>
                )}
              </dl>
              <button className="ghost-btn" onClick={onClose}>
                Close position at market
              </button>
              {onCloseQty && qty > 1 && (
                <button className="ghost-btn" onClick={() => onCloseQty(qty / 2)}>
                  Close half at market
                </button>
              )}
            </>
          )}
        </>
      )}

      {options.length > 0 && (
        <>
          <dl className="kv kv--tight">
            {options.map((option) => {
              const sign = option.side === 'long' ? 1 : -1
              const pnl = sign * (option.mark - option.avgPremium) * option.qty * OPTION_MULTIPLIER
              const pnlPct =
                option.avgPremium > 0
                  ? ((option.mark - option.avgPremium) / option.avgPremium) * 100 * sign
                  : 0
              return (
                <div key={option.key}>
                  <dt>{option.label}</dt>
                  <dd>
                    {option.side} {option.qty} @ {price(option.avgPremium, 4)}
                    <em className={`kv__aside ${pnl >= 0 ? 'up' : 'down'}`}>
                      model mark {price(option.mark, 4)} · {pnl >= 0 ? '+' : '−'}
                      {money(Math.abs(pnl))} ({pnlPct >= 0 ? '+' : '−'}
                      {Math.abs(pnlPct).toFixed(2)}%)
                      {option.exit
                        ? ` · stop ${price(option.exit.stopLoss, 4)} / target ${price(option.exit.takeProfit, 4)}`
                        : ''}
                    </em>
                  </dd>
                </div>
              )
            })}
          </dl>
          {onCloseOption &&
            options.map((option) => (
              <button
                key={`close-${option.key}`}
                className="ghost-btn"
                onClick={() => onCloseOption(option.key)}
              >
                Close {option.label} at mark
              </button>
            ))}
          {onCloseOptionQty &&
            options
              .filter((option) => option.qty > 1)
              .map((option) => (
                <button
                  key={`close-half-${option.key}`}
                  className="ghost-btn"
                  onClick={() => onCloseOptionQty(option.key, option.qty / 2)}
                >
                  Close half {option.label} at mark
                </button>
              ))}
          {onExerciseOption &&
            options
              .filter((option) => option.side === 'long')
              .map((option) => (
                <button
                  key={`exercise-${option.key}`}
                  className="ghost-btn"
                  onClick={() => onExerciseOption(option.key)}
                >
                  Exercise {option.label} at intrinsic
                </button>
              ))}
        </>
      )}
    </section>
  )
}
