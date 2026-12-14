import type { ChartTrade } from '../chartPlan'
import { price as fmtPrice, signedMoney, signedPct, units } from '../format'

interface Props {
  trade?: ChartTrade
  dp: number
}

/** Compact live-position readout that rides with the chart toolbar. */
export default function ChartTradeBadge({ trade, dp }: Props) {
  if (!trade) return null
  const up = trade.pnl >= 0
  return (
    <span
      className={`chart__trade ${up ? 'is-up' : 'is-down'}`}
      aria-label={`Current ${trade.side} ${units(trade.qty)} at ${fmtPrice(
        trade.entry,
        dp,
      )}, mark ${fmtPrice(trade.mark, dp)}, ${signedMoney(trade.pnl)} ${signedPct(trade.pnlPct)}`}
    >
      <span className="chart__trade-side">
        {trade.side.toUpperCase()} {units(trade.qty)} @ {fmtPrice(trade.entry, dp)}
      </span>
      <span className="chart__trade-pnl">
        {signedMoney(trade.pnl)} · {signedPct(trade.pnlPct)}
      </span>
      {trade.stopLoss !== undefined && (
        <span className="chart__trade-exit">SL {fmtPrice(trade.stopLoss, dp)}</span>
      )}
      {trade.takeProfit !== undefined && (
        <span className="chart__trade-exit">TP {fmtPrice(trade.takeProfit, dp)}</span>
      )}
    </span>
  )
}
