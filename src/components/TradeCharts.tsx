import { ASSET_CLASSES, CLASS_COLOR, type AssetClass, type Instrument } from '../market'
import type { Holding } from '../trade'
import { money, price as fmtPrice, signedPct, units } from '../format'

interface Row {
  instrument: Instrument
  holding: Holding
  value: number
}

interface Props {
  rows: Row[]
  onSelect: (symbol: string) => void
}

const SERIES_COLORS = ['#4da3ff', '#00c46a', '#ffb020', '#a48be8', '#fb7185', '#22d3ee']
const W = 720
const H = 170
const PAD = 12
const PLOT_H = H - PAD * 2
const MAX_POINTS = 96

interface Series {
  row: Row
  color: string
  points: number[]
  pnlPct: number
}

function seriesFor(row: Row, color: string): Series {
  const entry = row.holding.avgCost
  const points = row.instrument.history
    .slice(-MAX_POINTS)
    .filter((value) => Number.isFinite(value))
    .map((value) => (entry > 0 ? (value / entry - 1) * 100 : 0))
  const pnlPct = entry > 0 ? ((row.instrument.price - entry) / entry) * 100 : 0
  return { row, color, points, pnlPct }
}

function GroupChart({
  cls,
  rows,
  onSelect,
}: {
  cls: AssetClass
  rows: Row[]
  onSelect: (symbol: string) => void
}) {
  const series = rows.map((row, index) =>
    seriesFor(row, SERIES_COLORS[index % SERIES_COLORS.length]),
  )
  const values = series.flatMap((item) => item.points)
  const low = Math.min(0, ...values)
  const high = Math.max(0, ...values)
  const pad = Math.max(0.25, (high - low) * 0.12)
  const min = low - pad
  const max = high + pad
  const span = max - min || 1
  const y = (value: number) => PAD + (1 - (value - min) / span) * PLOT_H
  const x = (index: number, length: number) => (index / Math.max(length - 1, 1)) * W

  return (
    <section className="panel trade-charts__group">
      <header className="panel__head">
        <h2>
          <span className="trade-charts__dot" style={{ background: CLASS_COLOR[cls] }} />
          {cls}
        </h2>
        <span className="panel__meta">
          {rows.length} trade{rows.length === 1 ? '' : 's'}
        </span>
      </header>

      <div className="trade-charts__plot">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`${cls} open-trade performance versus entry: ${rows
            .map(
              (row) =>
                `${row.instrument.symbol} ${signedPct(
                  row.holding.avgCost > 0
                    ? ((row.instrument.price - row.holding.avgCost) / row.holding.avgCost) * 100
                    : 0,
                )}`,
            )
            .join(', ')}`}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => (
            <line
              key={frac}
              x1={0}
              x2={W}
              y1={PAD + frac * PLOT_H}
              y2={PAD + frac * PLOT_H}
              stroke="rgba(255,255,255,0.055)"
              strokeWidth="1"
            />
          ))}
          <line
            x1={0}
            x2={W}
            y1={y(0)}
            y2={y(0)}
            stroke="rgba(255,255,255,0.35)"
            strokeWidth="1"
            strokeDasharray="5 5"
            vectorEffect="non-scaling-stroke"
          />
          {series.map((item) => {
            if (item.points.length < 2) return null
            const path = item.points
              .map(
                (value, index) =>
                  `${index === 0 ? 'M' : 'L'}${x(index, item.points.length).toFixed(
                    2,
                  )},${y(value).toFixed(2)}`,
              )
              .join(' ')
            const last = item.points[item.points.length - 1]
            return (
              <g key={item.row.instrument.symbol}>
                <path
                  d={path}
                  fill="none"
                  stroke={item.color}
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
                <circle
                  cx={W}
                  cy={y(last)}
                  r="3.4"
                  fill={item.color}
                  stroke="#070b14"
                  strokeWidth="1.5"
                />
              </g>
            )
          })}
        </svg>
        <span className="trade-charts__axis trade-charts__axis--top">{signedPct(high)}</span>
        <span
          className="trade-charts__axis trade-charts__axis--entry"
          style={{ top: `${(y(0) / H) * 100}%` }}
        >
          entry
        </span>
        <span className="trade-charts__axis trade-charts__axis--bottom">{signedPct(low)}</span>
      </div>

      <ul className="trade-charts__legend">
        {series.map((item) => (
          <li key={item.row.instrument.symbol}>
            <button type="button" onClick={() => onSelect(item.row.instrument.symbol)}>
              <i style={{ background: item.color }} aria-hidden="true" />
              <span className="trade-charts__sym">{item.row.instrument.symbol}</span>
              <span className="trade-charts__detail">
                {units(item.row.holding.qty)} @{' '}
                {fmtPrice(item.row.holding.avgCost, item.row.instrument.dp)}
              </span>
              <span className={`trade-charts__pnl ${item.pnlPct >= 0 ? 'up' : 'down'}`}>
                {signedPct(item.pnlPct)}
              </span>
              <span className="trade-charts__value">{money(item.row.value)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** One performance chart per asset class; instruments of the same class share it. */
export default function TradeCharts({ rows, onSelect }: Props) {
  if (rows.length === 0) return null
  return (
    <div className="trade-charts">
      {ASSET_CLASSES.map((cls) => {
        const group = rows.filter((row) => row.instrument.cls === cls)
        return group.length > 0 ? (
          <GroupChart key={cls} cls={cls} rows={group} onSelect={onSelect} />
        ) : null
      })}
    </div>
  )
}
