import { useId, useMemo, useRef, useState, type PointerEvent } from 'react'
import type { CashFlow, Fill } from '../trade'
import { timeAtPosition, timeTicks, positionOf, type EquityPoint } from '../timeline'
import { clockTime, money, signedMoney } from '../format'
import { optionContractLabel } from '../options'

const W = 1000
const H = 300
const TOP = 18
const BOTTOM = 30
const PLOT_H = H - TOP - BOTTOM

/**
 * The session's equity against the clock, with every fill marked where it was
 * booked. The time axis follows the desk's ladder: 15 seconds to a minute in
 * 15-second steps, every 15 minutes to the hour, then every 4 hours.
 */
export default function PerformanceChart({
  points,
  fills,
  startTs,
  deposited,
  flows = [],
  symbol,
}: {
  points: EquityPoint[]
  fills: Fill[]
  startTs: number
  deposited: number
  flows?: CashFlow[]
  symbol?: string
}) {
  const gradientId = useId().replace(/:/g, '')
  const plotRef = useRef<HTMLDivElement | null>(null)
  const [hoverTs, setHoverTs] = useState<number | null>(null)
  const nowTs = points.length > 0 ? points[points.length - 1].t : startTs
  const ticks = useMemo(() => timeTicks(Math.max(nowTs - startTs, 60_000)), [nowTs, startTs])

  if (points.length < 2) {
    return (
      <p className="empty perf__empty">
        The equity curve starts drawing with the first market tick — leave the desk open and it
        fills in from 15 seconds.
      </p>
    )
  }

  const values = points.map((p) => p.v)
  const sessionFlows = flows
    .filter((flow) => flow.ts >= startTs && flow.ts <= nowTs)
    .sort((a, b) => a.ts - b.ts)
  const contributedAtStart = deposited - sessionFlows.reduce((sum, flow) => sum + flow.amount, 0)
  const min = Math.min(contributedAtStart, deposited, ...values)
  const max = Math.max(contributedAtStart, deposited, ...values)
  const span = max - min || Math.abs(max) * 0.001 || 1
  const x = (ts: number) => positionOf(ts, startTs, ticks) * W
  const y = (value: number) => TOP + (1 - (value - min) / span) * PLOT_H
  const pct = (px: number) => (px / W) * 100

  const line = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.t).toFixed(2)},${y(p.v).toFixed(2)}`)
    .join(' ')
  const area = `${line} L${x(nowTs).toFixed(2)},${H - BOTTOM} L${x(points[0].t).toFixed(2)},${
    H - BOTTOM
  } Z`

  let running = contributedAtStart
  const contributionPath = [
    `M${x(startTs).toFixed(2)},${y(running).toFixed(2)}`,
    ...sessionFlows.map((flow) => {
      const px = x(flow.ts).toFixed(2)
      const before = y(running).toFixed(2)
      running += flow.amount
      return `L${px},${before} L${px},${y(running).toFixed(2)}`
    }),
    `L${x(nowTs).toFixed(2)},${y(running).toFixed(2)}`,
  ].join(' ')

  const last = points[points.length - 1].v
  const change = last - deposited

  // Peak-to-trough drawdown is the number that says how bad it got, not how
  // good it ended.
  let peak = values[0]
  let drawdown = 0
  for (const value of values) {
    if (value > peak) peak = value
    if (peak > 0) drawdown = Math.max(drawdown, ((peak - value) / peak) * 100)
  }

  // Equity points are appended in time order, so a binary search beats a
  // reduce per fill once the session has hundreds of samples.
  const nearestPoint = (ts: number) => {
    let lo = 0
    let hi = points.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (points[mid].t < ts) lo = mid + 1
      else hi = mid
    }
    const right = points[lo]
    const left = points[Math.max(0, lo - 1)]
    return Math.abs(left.t - ts) <= Math.abs(right.t - ts) ? left : right
  }

  const marked = fills
    .filter((f) => f.ts >= startTs)
    .map((fill) => ({ fill, x: x(fill.ts), y: y(nearestPoint(fill.ts).v) }))

  const hovered = hoverTs === null ? null : nearestPoint(hoverTs)
  const hoveredX = hovered ? x(hovered.t) : 0

  const onMove = (event: PointerEvent<HTMLDivElement>) => {
    const rect = plotRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0) return
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
    setHoverTs(timeAtPosition(ratio, startTs, ticks))
  }

  const exportCsv = () => {
    const rows = ['section,ts,iso,value,detail']
    for (const p of points) {
      rows.push(`equity,${p.t},${new Date(p.t).toISOString()},${p.v.toFixed(2)},`)
    }
    for (const flow of sessionFlows) {
      const detail = flow.amount >= 0 ? 'deposit' : 'withdrawal'
      rows.push(
        `flow,${flow.ts},${new Date(flow.ts).toISOString()},${flow.amount.toFixed(2)},"${detail}"`,
      )
    }
    for (const fill of fills) {
      if (fill.ts < startTs) continue
      const label = fill.option ? optionContractLabel(fill.option) : fill.symbol
      const detail = `${fill.side} ${label} ${fill.qty.toFixed(6)} @ ${fill.price}`
      rows.push(
        `fill,${fill.ts},${new Date(fill.ts).toISOString()},${(fill.pnl ?? 0).toFixed(2)},"${detail}"`,
      )
    }
    const blob = new Blob([rows.join('\n')], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `kestrel-${symbol ?? 'session'}-${new Date(startTs)
      .toISOString()
      .slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const gridValues = [0, 0.25, 0.5, 0.75, 1].map((frac) => ({
    frac,
    value: max - frac * span,
  }))

  return (
    <div className="perf">
      <div className="perf__readout">
        <span>
          Open <strong>{money(points[0].v)}</strong>
        </span>
        <span>
          Now <strong className={change >= 0 ? 'up' : 'down'}>{money(last)}</strong>
        </span>
        <span className={change >= 0 ? 'up' : 'down'}>{signedMoney(change)} on the session</span>
        <span className="perf__dd">max drawdown {drawdown.toFixed(2)}%</span>
        <button className="mini-btn perf__export" onClick={exportCsv}>
          Export CSV
        </button>
        <span className="perf__key">
          <i className="perf__dot perf__dot--buy" aria-hidden="true" /> entry
          <i className="perf__dot perf__dot--win" aria-hidden="true" /> winning exit
          <i className="perf__dot perf__dot--loss" aria-hidden="true" /> losing exit
        </span>
      </div>

      <div className="chart perf__chart">
        <div
          className="chart__plot"
          ref={plotRef}
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => setHoverTs(null)}
        >
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            role="img"
            aria-label={`Equity through the session: ${money(points[0].v)} at open, ${money(
              last,
            )} now, ${signedMoney(change)} on the session, maximum drawdown ${drawdown.toFixed(
              2,
            )} percent. ${marked.length} fills marked.`}
            className="chart__svg"
          >
            <defs>
              <linearGradient id={`perf-fill-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#4da3ff" stopOpacity="0.26" />
                <stop offset="100%" stopColor="#4da3ff" stopOpacity="0" />
              </linearGradient>
            </defs>

            {gridValues.map(({ frac }) => (
              <line
                key={frac}
                x1={0}
                x2={W}
                y1={TOP + frac * PLOT_H}
                y2={TOP + frac * PLOT_H}
                stroke="rgba(255,255,255,0.055)"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            ))}

            {ticks.map((tick) => {
              const tx = positionOf(startTs + tick.ms, startTs, ticks) * W
              return (
                <line
                  key={tick.ms}
                  x1={tx}
                  x2={tx}
                  y1={TOP}
                  y2={H - BOTTOM}
                  stroke="rgba(255,255,255,0.05)"
                  strokeWidth="1"
                  strokeDasharray="2 6"
                  vectorEffect="non-scaling-stroke"
                />
              )
            })}

            <line
              x1={0}
              x2={W}
              y1={y(deposited)}
              y2={y(deposited)}
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="1"
              strokeDasharray="6 6"
              vectorEffect="non-scaling-stroke"
            />

            <path d={area} fill={`url(#perf-fill-${gradientId})`} />
            <path
              d={contributionPath}
              fill="none"
              stroke="#8b93a7"
              strokeWidth="1.2"
              strokeDasharray="4 4"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={line}
              fill="none"
              stroke="#4da3ff"
              strokeWidth="1.9"
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />

            {marked.map(({ fill, x: fx, y: fy }) => {
              const win = (fill.pnl ?? 0) >= 0
              const colour = fill.side === 'buy' ? '#4da3ff' : win ? '#00c46a' : '#ff4d5e'
              return (
                <g key={fill.id}>
                  <line
                    x1={fx}
                    x2={fx}
                    y1={fy}
                    y2={H - BOTTOM}
                    stroke={colour}
                    strokeOpacity="0.3"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <circle cx={fx} cy={fy} r="3.4" fill={colour} />
                </g>
              )
            })}

            {sessionFlows.map((flow) => (
              <line
                key={flow.id}
                x1={x(flow.ts)}
                x2={x(flow.ts)}
                y1={TOP}
                y2={H - BOTTOM}
                stroke={flow.amount >= 0 ? 'rgba(0,196,106,0.35)' : 'rgba(255,77,94,0.35)'}
                strokeWidth="1"
                strokeDasharray="3 5"
                vectorEffect="non-scaling-stroke"
              />
            ))}

            {hovered ? (
              <line
                x1={hoveredX}
                x2={hoveredX}
                y1={TOP}
                y2={H - BOTTOM}
                stroke="rgba(255,255,255,0.35)"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            ) : null}

            <circle cx={x(nowTs)} cy={y(last)} r="4" fill="#e8eaee" />
            <circle cx={x(nowTs)} cy={y(last)} r="8" fill="rgba(232,234,238,0.16)" />
            {hovered ? (
              <circle
                cx={hoveredX}
                cy={y(hovered.v)}
                r="4"
                fill="#e8eaee"
                stroke="#141415"
                strokeWidth="1.5"
              />
            ) : null}
          </svg>

          {gridValues.map(({ frac, value }) => (
            <span
              key={frac}
              className="chart__grid-label"
              style={{ top: `${((TOP + frac * PLOT_H) / H) * 100}%` }}
            >
              {money(value, 0)}
            </span>
          ))}

          {ticks.map((tick) => {
            const tx = positionOf(startTs + tick.ms, startTs, ticks)
            return (
              <span key={tick.ms} className="chart__tick" style={{ left: `${tx * 100}%` }}>
                {tick.label}
              </span>
            )
          })}

          {sessionFlows.map((flow) => (
            <span
              key={flow.id}
              className={`perf__flow ${flow.amount >= 0 ? 'up' : 'down'}`}
              style={{ left: `${pct(x(flow.ts))}%` }}
              title={`${flow.amount >= 0 ? 'Deposit' : 'Withdrawal'} ${money(
                Math.abs(flow.amount),
              )} at ${clockTime(flow.ts)}`}
            >
              {flow.amount >= 0 ? '+' : '−'}
              {money(Math.abs(flow.amount), 0)}
            </span>
          ))}

          {hovered ? (
            <div
              className="chart__tip"
              style={{ left: `${Math.min(86, Math.max(14, pct(hoveredX)))}%` }}
            >
              <span className="chart__tip-time">{clockTime(hovered.t)}</span>
              <strong>{money(hovered.v)}</strong>
              <span className={hovered.v >= deposited ? 'up' : 'down'}>
                {signedMoney(hovered.v - deposited)}
              </span>
            </div>
          ) : null}
        </div>
      </div>

      <p className="perf__note">
        Time runs on a stepped axis so the opening minute and the hours after it both stay legible:
        15s to 1m in 15s steps, 15m to the hourly mark in 15m steps, then every 4 hours. The dashed
        grey line is net contributed capital; deposits and withdrawals are marked on the tape.
      </p>
    </div>
  )
}
