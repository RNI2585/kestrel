import { clockTime, money, signedPct } from '../format'
import { roundTrips, tradeStats } from '../analytics'
import type { CashFlow, Fill } from '../trade'
import type { EquityPoint } from '../timeline'
import PerformanceChart from './PerformanceChart'
import { optionContractLabel } from '../options'

interface Props {
  equity: number
  startingCash: number
  dayChangePct: number
  fills: Fill[]
  points: EquityPoint[]
  startTs: number
  deposited: number
  flows: CashFlow[]
  now: number
  onNavigate: (view: 'trade' | 'markets' | 'trades' | 'agents') => void
  onSelectSymbol: (symbol: string) => void
}

export default function OverviewPanel({
  equity,
  startingCash,
  dayChangePct,
  fills,
  points,
  startTs,
  deposited,
  flows,
  now,
  onNavigate,
  onSelectSymbol,
}: Props) {
  const stats = tradeStats(roundTrips(fills))
  const netPnl = stats.grossProfit - stats.grossLoss
  const winRate = stats.winRate ?? 0
  const average = stats.expectancy
  const totalTrades = stats.trades
  const recent = fills.slice(0, 4)
  const date = new Date(now).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
  const tone = (value: number) => (value > 0 ? 'positive' : value < 0 ? 'negative' : 'neutral')

  return (
    <div className="view nexus-overview">
      <div className="nexus-overview__head">
        <div>
          <h1>Market overview</h1>
          <p>Your trading workspace, at a glance.</p>
        </div>
        <span className="nexus-overview__date">{date}</span>
      </div>

      <div className="nexus-metrics">
        <article className="nexus-metric">
          <div className="nexus-metric__label">
            Net P&amp;L <span>↗</span>
          </div>
          <strong className={tone(netPnl)}>{money(netPnl)}</strong>
          <small>From recorded exits</small>
        </article>
        <article className="nexus-metric">
          <div className="nexus-metric__label">
            Win rate <span>◎</span>
          </div>
          <strong>{winRate.toFixed(1)}%</strong>
          <small>
            {stats.wins} wins · {stats.losses} losses
          </small>
        </article>
        <article className="nexus-metric">
          <div className="nexus-metric__label">
            Total trades <span>▤</span>
          </div>
          <strong>{totalTrades}</strong>
          <small>Recorded exits</small>
        </article>
        <article className="nexus-metric">
          <div className="nexus-metric__label">
            Avg. P&amp;L <span>⌁</span>
          </div>
          <strong className={tone(average)}>{money(average)}</strong>
          <small>Per recorded exit</small>
        </article>
      </div>

      <div className="nexus-overview__grid">
        <section className="panel">
          <header className="panel__head">
            <h2>Equity curve</h2>
            <span className="panel__meta">CUMULATIVE P&amp;L</span>
          </header>
          <PerformanceChart
            points={points}
            fills={fills}
            startTs={startTs}
            deposited={deposited}
            flows={flows}
          />
        </section>

        <section className="panel">
          <header className="panel__head">
            <h2>Recent activity</h2>
            <span className="panel__meta">LAST 4</span>
          </header>
          {recent.length === 0 ? (
            <p className="empty">Your trades will appear here.</p>
          ) : (
            <ul className="nexus-recent">
              {recent.map((fill) => (
                <li key={fill.id}>
                  <button
                    onClick={() => {
                      onSelectSymbol(fill.symbol)
                      onNavigate('trade')
                    }}
                  >
                    <span className="nexus-recent__time">{clockTime(fill.ts)}</span>
                    <span className={`tag tag--${fill.side}`}>{fill.side}</span>
                    <strong>
                      {fill.option ? optionContractLabel(fill.option) : fill.symbol}
                      {fill.direction === 'short' ? ' short' : ''}
                    </strong>
                    <span className={`nexus-recent__pnl ${tone(fill.pnl ?? 0)}`}>
                      {typeof fill.pnl === 'number'
                        ? `${fill.pnl >= 0 ? '+' : '−'}${money(Math.abs(fill.pnl))}`
                        : 'open'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="panel nexus-shortcuts">
        <header className="panel__head">
          <h2>Workspace shortcuts</h2>
          <span className="panel__meta">QUICK ACCESS</span>
        </header>
        <div className="nexus-shortcuts__grid">
          <button onClick={() => onNavigate('trade')}>↗ Desk chart</button>
          <button onClick={() => onNavigate('markets')}>↗ Markets</button>
          <button onClick={() => onNavigate('trades')}>↗ Trades</button>
          <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer">
            ↗ TradingView charts
          </a>
        </div>
      </section>

      <p className="nexus-overview__foot">
        Equity {money(equity)} · {signedPct(dayChangePct)} today · starting {money(startingCash)}
      </p>
    </div>
  )
}
