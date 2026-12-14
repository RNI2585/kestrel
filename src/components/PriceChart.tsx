import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type WheelEvent,
} from 'react'
import { candlesFromSeries } from '../candles'
import { exponentialMovingAverage, simpleMovingAverage, studyPath } from '../chartStudies'
import { panWindow, zoomWindow, type ChartWindow } from '../chartViewport'
import type { ChartStudies } from '../chartPrefs'
import type { ChartTrade, PlanLevel } from '../chartPlan'
import { price as fmtPrice, signedPct } from '../format'
import ChartTradeBadge from './ChartTradeBadge'

const TONE: Record<PlanLevel['tone'], string> = {
  entry: '#4da3ff',
  stop: '#ff4d5e',
  target: '#00c46a',
}

const SMA_COLOR = '#f5c451'
const EMA_COLOR = '#8ec2ff'
const W = 1000
const H = 320
const PAD = 10
const PLOT_H = H - PAD * 2

interface Props {
  data: number[]
  color: string
  label: string
  levels?: PlanLevel[]
  mode?: 'line' | 'candles'
  dp?: number
  studies?: ChartStudies
  trade?: ChartTrade
}

export default function PriceChart({
  data,
  color,
  label,
  levels,
  mode = 'line',
  dp = 2,
  studies = {},
  trade,
}: Props) {
  const gradientId = useId().replace(/:/g, '')
  const helpId = useId().replace(/:/g, '')
  const plotRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<{ pointerId: number; x: number; start: number; end: number } | null>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [viewport, setViewport] = useState<ChartWindow | null>(null)
  const [tableOpen, setTableOpen] = useState(false)

  const clean = useMemo(() => data.filter((value) => Number.isFinite(value)), [data])

  useEffect(() => {
    setViewport(null)
    setHover(null)
  }, [label, mode])

  if (clean.length < 2) {
    return <p className="empty chart__empty">Waiting for the first ticks to draw this chart.</p>
  }

  const total = clean.length
  const base = viewport ?? { start: 0, end: total - 1 }
  const start = Math.min(base.start, total - 1)
  const end = Math.max(start + 1, Math.min(base.end, total - 1))
  const view = clean.slice(start, end + 1)
  const candles = mode === 'candles' ? candlesFromSeries(view, 48) : []
  const prices = levels && levels.length > 0 ? [...view, ...levels.map((l) => l.price)] : view
  const rangePrices = candles.length
    ? [...prices, ...candles.map((c) => c.high), ...candles.map((c) => c.low)]
    : prices
  const min = Math.min(...rangePrices)
  const max = Math.max(...rangePrices)
  const span = max - min || Math.abs(max) * 0.002 || 1
  const x = (i: number) => (i / Math.max(view.length - 1, 1)) * W
  const y = (p: number) => PAD + (1 - (p - min) / span) * PLOT_H
  const candleX = (candle: { from: number; to: number }) =>
    ((candle.from + candle.to) / 2 / Math.max(view.length - 1, 1)) * W
  const candleWidth = Math.max(2, Math.min(11, (W / Math.max(candles.length, 1)) * 0.58))
  const line = view
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(2)},${y(p).toFixed(2)}`)
    .join(' ')
  const area = `${line} L${W},${H} L0,${H} Z`
  const first = view[0]
  const last = view[view.length - 1]
  const change = first > 0 ? ((last - first) / first) * 100 : 0
  const hoverIndex = hover === null ? null : Math.min(view.length - 1, Math.max(0, hover))
  const hoverPrice = hoverIndex === null ? null : view[hoverIndex]
  const hoverCandle =
    hoverIndex === null || candles.length === 0
      ? null
      : candles[
          Math.min(
            candles.length - 1,
            Math.floor((hoverIndex / Math.max(view.length, 1)) * candles.length),
          )
        ]
  const crossX = hoverIndex === null ? null : hoverCandle ? candleX(hoverCandle) : x(hoverIndex)

  const sma = studies.sma ? simpleMovingAverage(view, 20) : []
  const ema = studies.ema ? exponentialMovingAverage(view, 50) : []
  const smaPath = sma.length > 0 ? studyPath(sma, x, y) : ''
  const emaPath = ema.length > 0 ? studyPath(ema, x, y) : ''
  const smaLast = sma.length > 0 ? sma[sma.length - 1] : null
  const emaLast = ema.length > 0 ? ema[ema.length - 1] : null

  const applyWindow = (next: ChartWindow | null) => {
    if (!next || (next.start === 0 && next.end === total - 1)) setViewport(null)
    else setViewport(next)
  }

  const zoom = (factor: number, anchor = 0.5) => {
    applyWindow(zoomWindow({ start, end }, total, anchor, factor))
  }

  const onMove = (event: PointerEvent<HTMLDivElement>) => {
    const rect = plotRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0) return
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
    setHover(Math.round(ratio * (view.length - 1)))
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    onMove(event)
    event.currentTarget.setPointerCapture?.(event.pointerId)
    dragRef.current = { pointerId: event.pointerId, x: event.clientX, start, end }
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) {
      onMove(event)
      return
    }
    const rect = plotRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0) return
    const fraction = (event.clientX - drag.x) / rect.width
    applyWindow(panWindow({ start: drag.start, end: drag.end }, total, fraction))
  }

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return
    dragRef.current = null
    event.currentTarget.releasePointerCapture?.(event.pointerId)
  }

  const onWheel = (event: WheelEvent<HTMLDivElement>) => {
    event.preventDefault()
    const rect = plotRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0) return
    const anchor = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
    zoom(event.deltaY > 0 ? 1.25 : 0.8, anchor)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = hover ?? Math.floor(view.length / 2)
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      setHover(Math.max(0, current - 1))
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      setHover(Math.min(view.length - 1, current + 1))
    } else if (event.key === 'Home') {
      event.preventDefault()
      setHover(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      setHover(view.length - 1)
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault()
      zoom(0.8)
    } else if (event.key === '-' || event.key === '_') {
      event.preventDefault()
      zoom(1.25)
    } else if (event.key === '0') {
      event.preventDefault()
      applyWindow(null)
      setHover(null)
    } else if (event.key === 'Escape') {
      setHover(null)
    }
  }

  const gridValues = [0, 0.25, 0.5, 0.75, 1].map((frac) => ({
    frac,
    value: max - frac * span,
  }))

  const tableStep = Math.max(1, Math.ceil(view.length / 40))
  const tableRows = view
    .map((value, index) => ({ value, index }))
    .filter(({ index }) => index % tableStep === 0 || index === view.length - 1)

  return (
    <div className="chart">
      <div className="chart__toolbar">
        <div className="chart__legend" aria-live="polite">
          <ChartTradeBadge trade={trade} dp={dp} />
          {studies.sma && (
            <span>
              <i style={{ background: SMA_COLOR }} aria-hidden="true" />
              SMA 20 {smaLast === null ? 'warming up' : fmtPrice(smaLast, dp)}
            </span>
          )}
          {studies.ema && (
            <span>
              <i style={{ background: EMA_COLOR }} aria-hidden="true" />
              EMA 50 {emaLast === null ? 'warming up' : fmtPrice(emaLast, dp)}
            </span>
          )}
          {!studies.sma && !studies.ema && (
            <span className="chart__legend-hint">Wheel to zoom · drag to pan</span>
          )}
        </div>
        <div className="chart__tools" role="group" aria-label="Chart zoom and data">
          <button type="button" onClick={() => zoom(1.25)} aria-label="Zoom out">
            −
          </button>
          <button type="button" onClick={() => zoom(0.8)} aria-label="Zoom in">
            +
          </button>
          <button
            type="button"
            onClick={() => {
              applyWindow(null)
              setHover(null)
            }}
            disabled={viewport === null}
            aria-label="Reset zoom"
          >
            Reset
          </button>
          <button
            type="button"
            onClick={() => setTableOpen((open) => !open)}
            aria-expanded={tableOpen}
            aria-controls={`${helpId}-table`}
          >
            {tableOpen ? 'Hide table' : 'Table'}
          </button>
        </div>
      </div>

      <div
        className="chart__plot"
        ref={plotRef}
        role="group"
        aria-label="Interactive price chart"
        aria-describedby={helpId}
        tabIndex={0}
        onPointerMove={onPointerMove}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => {
          if (!dragRef.current) setHover(null)
        }}
        onWheel={onWheel}
        onKeyDown={onKeyDown}
        onDoubleClick={() => {
          applyWindow(null)
          setHover(null)
        }}
      >
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`${label} ${
            mode === 'candles' ? `${candles.length} candle` : 'line'
          } chart for the selected market: ${view.length} visible points, ${fmtPrice(
            first,
            dp,
          )} at the open, ${fmtPrice(last, dp)} now, ${signedPct(change)} on the range.${
            levels?.length ? ` ${levels.length} planned levels marked.` : ''
          }${studies.sma ? ' SMA 20 shown.' : ''}${studies.ema ? ' EMA 50 shown.' : ''}`}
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

          {smaPath && (
            <path
              d={smaPath}
              fill="none"
              stroke={SMA_COLOR}
              strokeWidth="1.35"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          )}
          {emaPath && (
            <path
              d={emaPath}
              fill="none"
              stroke={EMA_COLOR}
              strokeWidth="1.35"
              strokeDasharray="5 4"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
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
              cy={y(view[hoverIndex])}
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
              {Math.round((hoverIndex / Math.max(view.length - 1, 1)) * 100)}% of {label}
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

      <p id={helpId} className="sr-only">
        Price chart. Drag to pan, use the wheel or plus and minus keys to zoom, arrow keys to move
        the crosshair, zero to reset, and the Table button to read the visible prices.
      </p>

      {tableOpen && (
        <div className="chart__table-wrap" id={`${helpId}-table`}>
          <table className="chart__table">
            <caption>
              Visible {label} samples from {fmtPrice(first, dp)} to {fmtPrice(last, dp)}
            </caption>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Price</th>
                <th scope="col">Change</th>
              </tr>
            </thead>
            <tbody>
              {tableRows.map(({ value, index }) => {
                const rowChange = first > 0 ? ((value - first) / first) * 100 : 0
                return (
                  <tr key={start + index}>
                    <td>{start + index + 1}</td>
                    <td>{fmtPrice(value, dp)}</td>
                    <td className={rowChange >= 0 ? 'up' : 'down'}>{signedPct(rowChange)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
