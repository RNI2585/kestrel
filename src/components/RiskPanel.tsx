import { useMemo } from 'react'
import type { AssetClass } from '../market'
import { money } from '../format'
import { currencyExposure, portfolioRisk } from '../portfolioRisk'
import type { RiskLimits } from '../risk'

export interface RiskPanelRow {
  symbol: string
  cls: AssetClass
  value: number
  qty: number
  price: number
}

interface Budget {
  label: string
  detail: string
  pct: number
  remaining: string
}

function budgetRow(
  label: string,
  used: number,
  cap: number,
  format: (value: number) => string,
): Budget {
  const pct = cap > 0 ? Math.min(100, Math.max(0, (used / cap) * 100)) : 0
  return {
    label,
    detail: `${format(used)} of ${format(cap)}`,
    pct,
    remaining: used >= cap ? 'limit reached' : `${format(cap - used)} left`,
  }
}

/**
 * The book as a whole: how much is working, how concentrated it is, which
 * theme would hurt most on a shock, and what the currency mix is once FX pairs
 * are netted. The governor limits one trade; this is what all of them add up
 * to.
 */
export default function RiskPanel({
  rows,
  equity,
  quotes,
  limits,
  startEquity,
  tradesToday,
  losingStreak,
  onResetDay,
}: {
  rows: RiskPanelRow[]
  equity: number
  quotes: Record<string, number>
  limits: RiskLimits
  startEquity: number
  tradesToday: number
  losingStreak: number
  onResetDay?: () => void
}) {
  const risk = useMemo(() => portfolioRisk(rows, equity), [rows, equity])
  const mix = useMemo(() => currencyExposure(rows, quotes), [rows, quotes])
  const biggestClusterShare = risk.clusters[0]?.pct ?? 0

  const classPct = new Map<AssetClass, number>()
  for (const row of rows) {
    classPct.set(row.cls, (classPct.get(row.cls) ?? 0) + (equity > 0 ? (row.value / equity) * 100 : 0))
  }
  const largestClass = [...classPct.entries()].sort((a, b) => b[1] - a[1])[0]

  const dailyLossUsed = Math.max(0, startEquity - equity)
  const dailyLossCap = startEquity * (limits.maxDailyLossPct / 100)
  const exposureCap = equity * (limits.maxExposurePct / 100)
  const classCap = equity * (limits.maxClassExposurePct / 100)
  const classUsed = largestClass ? (largestClass[1] / 100) * equity : 0
  const budgets: Budget[] = [
    budgetRow('Daily loss', dailyLossUsed, dailyLossCap, (value) => money(value)),
    budgetRow('Gross exposure', risk.gross, exposureCap, (value) => money(value)),
    budgetRow(
      `Largest class${largestClass ? ` (${largestClass[0]})` : ''}`,
      classUsed,
      classCap,
      (value) => money(value),
    ),
    budgetRow('Open positions', rows.length, limits.maxPositions, (value) => `${value}`),
    budgetRow('Entries today', tradesToday, limits.maxTradesPerDay, (value) => `${value}`),
    budgetRow(
      'Losing streak',
      losingStreak,
      limits.maxConsecutiveLosses,
      (value) => `${value}`,
    ),
  ]

  return (
    <section className="panel">
      <header className="panel__head">
        <h2>Portfolio risk</h2>
        <span className="panel__meta">
          {rows.length} position{rows.length === 1 ? '' : 's'} · gross{' '}
          {risk.grossPct.toFixed(0)}% of equity
        </span>
      </header>

      <div className="riskbudget">
        <div className="riskbudget__head">
          <div>
            <strong>Governor budget</strong>
            <span>Day opened at {money(startEquity)}</span>
          </div>
          {onResetDay && (
            <button
              className="mini-btn riskbudget__reset"
              onClick={onResetDay}
              title="Reset today's loss anchor to current equity"
            >
              Reset day
            </button>
          )}
        </div>
        <ul className="riskbudget__list">
          {budgets.map((budget) => (
            <li
              key={budget.label}
              className={`riskbudget__row${budget.pct >= 100 ? ' is-full' : budget.pct >= 75 ? ' is-warn' : ''}`}
            >
              <div className="riskbudget__line">
                <span>{budget.label}</span>
                <em>{budget.remaining}</em>
              </div>
              <div
                className="riskbudget__bar"
                role="progressbar"
                aria-label={`${budget.label} budget used`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(budget.pct)}
              >
                <i style={{ width: `${budget.pct}%` }} />
              </div>
              <span className="riskbudget__detail">{budget.detail}</span>
            </li>
          ))}
        </ul>
      </div>

      {rows.length === 0 ? (
        <p className="empty">
          No open positions, so there is nothing to concentrate. Exposure appears here as soon as
          the desk holds something.
        </p>
      ) : (
        <>
          <dl className="analytics__headline">
            <div>
              <dt>Gross exposure</dt>
              <dd>{money(risk.gross)}</dd>
            </div>
            <div>
              <dt>Largest</dt>
              <dd>
                {risk.largest?.symbol} {risk.largest ? risk.largest.pct.toFixed(0) : '0'}%
              </dd>
            </div>
            <div>
              <dt>Top three</dt>
              <dd>{risk.top3Pct.toFixed(0)}%</dd>
            </div>
            <div>
              <dt>Concentration</dt>
              <dd className={risk.hhi > 0.25 ? 'down' : 'up'}>
                {risk.hhi > 0.25 ? 'High' : 'Balanced'} · {risk.hhi.toFixed(2)}
              </dd>
            </div>
          </dl>

          <ul className="clusters">
            {risk.clusters.map((cluster) => (
              <li key={cluster.id} className="cluster">
                <div className="cluster__head">
                  <span className="cluster__name">{cluster.name}</span>
                  <span className="cluster__value">
                    {money(cluster.value)} · {cluster.pct.toFixed(0)}% of equity
                  </span>
                </div>
                <div className="cluster__bar" aria-hidden="true">
                  <i style={{ width: `${Math.max(2, Math.min(100, cluster.pct))}%` }} />
                </div>
                <span className="cluster__shock">
                  a {risk.shockPct}% move costs {money(cluster.shockLoss)}
                </span>
              </li>
            ))}
          </ul>

          <p className="hint">
            {biggestClusterShare > 0
              ? `The book leans on ${risk.worst?.name ?? 'one group'} at ${biggestClusterShare.toFixed(
                  0,
                )}% of equity — a single shock there hits every position in it at once.`
              : 'No cluster carries the book yet.'}
          </p>

          <div className="riskpanel__currency">
            <span className="riskpanel__currency-head">Currency exposure, in USD</span>
            <ul className="mix">
              {mix.map((entry) => (
                <li key={entry.code}>
                  <span className="mix__code">{entry.code}</span>
                  <span className={`mix__value ${entry.value >= 0 ? 'up' : 'down'}`}>
                    {entry.value >= 0 ? '+' : '−'}
                    {money(Math.abs(entry.value))}
                  </span>
                  <span className="mix__pct">{entry.pct.toFixed(0)}%</span>
                </li>
              ))}
            </ul>
            <p className="hint">
              Everything else on this desk settles in dollars, so only FX pairs move this mix. A
              long EUR/USD is long euro and short dollars — not a hedge against anything else you
              hold.
            </p>
          </div>
        </>
      )}
    </section>
  )
}
