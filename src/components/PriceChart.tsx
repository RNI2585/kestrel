import { useId, useRef, useState, type PointerEvent } from 'react'
import { candlesFromSeries } from '../candles'
import type { PlanLevel } from '../chartPlan'
import { price as fmtPrice, signedPct } from '../format'

const TONE: Record<PlanLevel['tone'], string> = {
  entry: '#4da3ff',
  stop: '#ff4d5e',
  target: '#00c46a',
}

const W = 1000
const H = 320
const PAD = 10
const PLOT_H = H - PAD * 2

export default function PriceChart({
  data,
  color,
  label,
  levels,
  mode = 'line',
  dp = 2,
}: {
  data: number[]
  color: string
  label: string
  levels?: PlanLevel[]
  mode?: 'line' | 'candles'
  dp?: number
}) {
  const gradientId = useId().replace(/:/g, '')
  const plotRef = useRef<HTMLDivElement | null>(null)
  const [hover, setHover] = useState<number | null>(null)

  const clean = data.filter((value) => Number.isFinite(value))
  if (clean.length < 2) {
    return <p className="empty chart__empty">Waiting for the first ticks to draw this chart.</p>
  }

  const candles = mode === 'candles' ? candlesFromSeries(clean, 48) : []
  const prices =
    levels && levels.length > 0 ? [...clean, ...levels.map((l) => l.price)] : clean
  const rangePrices = candles.length
    ? [...prices, ...candles.map((c) => c.high), ...candles.map((c) => c.low)]
    : prices
  const min = Math.min(...rangePrices)
  const max = Math.max(...rangePrices)
  const span = max - min || Math.abs(max) * 0.002 || 1
  const x = (i: number) => (i / Math.max(clean.length - 1, 1)) * W
  const y = (p: number) => PAD + (1 - (p - min) / span) * PLOT_H
  const candleX = (candle: { from: number; to: number }) =>
    ((candle.from + candle.to) / 2 / Math.max(clean.length - 1, 1)) * W
  const candleWidth = Math.max(2, Math.min(11, (W / Math.max(candles.length, 1)) * 0.58))
  const line = clean
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(2)},${y(p).toFixed(2)}`)
    .join(' ')
  const area = `${line} L${W},${H} L0,${H} Z`
  const first = clean[0]
  const last = clean[clean.length - 1]
  const change = first > 0 ? ((last - first) / first) * 100 : 0
  const hoverIndex = hover === null ? null : Math.min(clean.length - 1, Math.max(0, hover))
  const hoverPrice = hoverIndex === null ? null : clean[hoverIndex]
  const hoverCandle =
    hoverIndex === null || candles.length === 0
      ? null
      : candles[
          Math.min(
            candles.length - 1,
            Math.floor((hoverIndex / Math.max(clean.length, 1)) * candles.length),
          )
        ]
  const crossX = hoverIndex === null ? null : hoverCandle ? candleX(hoverCandle) : x(hoverIndex)

  const onMove = (event: PointerEvent<HTMLDivElement>) => {
    const rect = plotRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0) return
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
    setHover(Math.round(ratio * (clean.length - 1)))
  }

  const gridValues = [0, 0.25, 0.5, 0.75, 1].map((frac) => ({
    frac,
    value: max - frac * span,
  }))

  return (
    <div className="chart">
      <div
        className="chart__plot"
        ref={plotRef}
        onPointerMove={onMove}
        onPointerDown={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`${label} ${
            mode === 'candles' ? `${candles.length} candle` : 'line'
          } chart for the selected market: ${clean.length} points, ${fmtPrice(
            first,
            dp,
          )} at the open, ${fmtPrice(last, dp)} now, ${signedPct(change)} on the range.${
            levels?.length ? ` ${levels.length} planned levels marked.` : ''
          }`}
          className="chart__svg"
        >
          <defs>
            <linearGradient id={`price-fill-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.26" />
              <stop offset="100%" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>

          {gridValues.map(({ frac }) => (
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
            y1={y(first)}
            y2={y(first)}
            stroke="rgba(255,255,255,0.2)"
            strokeWidth="1"
            strokeDasharray="6 6"
            vectorEffect="non-scaling-stroke"
          />

          {levels?.map((level) => (
            <line
              key={`${level.tone}-${level.price}`}
              x1={0}
              x2={W}
              y1={y(level.price)}
              y2={y(level.price)}
              stroke={TONE[level.tone]}
              strokeWidth="1"
              strokeDasharray="5 5"
              strokeOpacity="0.72"
              vectorEffect="non-scaling-stroke"
            />
          ))}

          {mode === 'candles' ? (
            candles.map((candle) => {
              const up = candle.close >= candle.open
              const cx = candleX(candle)
              const bodyTop = Math.min(y(candle.open), y(candle.close))
              const bodyHeight = Math.max(1.2, Math.abs(y(candle.open) - y(candle.close)))
              return (
                <g key={candle.from}>
                  <line
                    x1={cx}
                    x2={cx}
                    y1={y(candle.high)}
                    y2={y(candle.low)}
                    stroke={up ? '#00c46a' : '#ff4d5e'}
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <rect
                    x={cx - candleWidth / 2}
                    y={bodyTop}
                    width={candleWidth}
                    height={bodyHeight}
                    fill={up ? '#00c46a' : '#ff4d5e'}
                    fillOpacity={up ? 0.82 : 0.76}
                    rx="0.8"
                  />
                </g>
              )
            })
          ) : (
            <>
              <path d={area} fill={`url(#price-fill-${gradientId})`} />
              <path
                d={line}
                fill="none"
                stroke={color}
                strokeWidth="1.8"
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
              <circle cx={W} cy={y(last)} r="3.6" fill="#e8eaee" />
              <circle cx={W} cy={y(last)} r="8" fill="rgba(232,234,238,0.14)" />
            </>
          )}

          {crossX !== null ? (
            <line
              x1={crossX}
              x2={crossX}
              y1={PAD}
              y2={H - PAD}
              stroke="rgba(255,255,255,0.32)"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          ) : null}

          {hoverPrice !== null ? (
            <line
              x1={0}
              x2={W}
              y1={y(hoverPrice)}
              y2={y(hoverPrice)}
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="1"
              strokeDasharray="3 4"
              vectorEffect="non-scaling-stroke"
            />
          ) : null}

          {hoverIndex !== null && !hoverCandle ? (
            <circle
              cx={x(hoverIndex)}
              cy={y(clean[hoverIndex])}
              r="4"
              fill="#e8eaee"
              stroke="#141415"
              strokeWidth="1.5"
            />
          ) : null}
        </svg>

        {gridValues
          .filter(({ frac }) => frac < 1)
          .map(({ frac, value }) => (
            <span
              key={frac}
              className="chart__grid-label"
              style={{ top: `${((PAD + frac * PLOT_H) / H) * 100}%` }}
            >
              {fmtPrice(value, dp)}
            </span>
          ))}

        {levels?.map((level) => (
          <span
            key={`${level.tone}-${level.price}`}
            className={`chart__level tone-${level.tone}`}
            style={{ top: `${(y(level.price) / H) * 100}%` }}
            title={`${level.label} ${fmtPrice(level.price, dp)}`}
          >
            {level.label} {fmtPrice(level.price, dp)}
          </span>
        ))}

        <span className="chart__axis chart__axis--start">{label} ago</span>
        <span className="chart__axis chart__axis--end">now</span>

        {hoverIndex !== null && hoverPrice !== null ? (
          <div
            className={`chart__tip${hoverCandle ? ' chart__tip--ohlc' : ''}`}
            style={{
              left: `${Math.min(86, Math.max(14, ((crossX ?? x(hoverIndex)) / W) * 100))}%`,
            }}
          >
            <span className="chart__tip-time">
              {Math.round((hoverIndex / Math.max(clean.length - 1, 1)) * 100)}% of {label}
            </span>
            {hoverCandle ? (
              <span className="chart__tip-ohlc">
                O {fmtPrice(hoverCandle.open, dp)} · H {fmtPrice(hoverCandle.high, dp)} · L{' '}
                {fmtPrice(hoverCandle.low, dp)} · C {fmtPrice(hoverCandle.close, dp)}
              </span>
            ) : (
              <strong>{fmtPrice(hoverPrice, dp)}</strong>
            )}
            <span className={(hoverCandle?.close ?? hoverPrice) >= first ? 'up' : 'down'}>
              {signedPct(
                first > 0 ? (((hoverCandle?.close ?? hoverPrice) - first) / first) * 100 : 0,
              )}
            </span>
          </div>
        ) : null}
      </div>
    </div>
  )
}
