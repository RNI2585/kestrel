import { useEffect, useMemo, useRef, useState } from 'react'
import type { IndicatorHandle, Vela, VelaTheme } from '@luxalgo/vela'
import type { PlanLevel } from '../chartPlan'
import { price as fmtPrice, signedPct } from '../format'
import { KestrelFeed } from '../velaFeed'
import { barsFromSeries, timeframeForRange } from '../velaBars'
import PriceChart from './PriceChart'

const TONE: Record<PlanLevel['tone'], string> = {
  entry: '#4da3ff',
  stop: '#ff4d5e',
  target: '#00c46a',
}

const SMA_COLOR = '#f5c451'
const EMA_COLOR = '#8ec2ff'

const VELA_THEME: VelaTheme = {
  background: '#0b0e0d',
  textColor: '#a9b3ae',
  gridColor: 'rgba(255,255,255,0.055)',
  borderColor: '#202a25',
  upColor: '#00c46a',
  downColor: '#ff4d5e',
  fontFamily: '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
}

interface Props {
  data: number[]
  color: string
  label: string
  symbol: string
  levels?: PlanLevel[]
  mode?: 'line' | 'candles'
  dp?: number
  studies?: { sma?: boolean; ema?: boolean }
}

/** Canvas/WebGL is unavailable in jsdom and in very old browsers; use the SVG chart there. */
function supportsVela(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false
  if (typeof ResizeObserver === 'undefined') return false
  try {
    return Boolean(document.createElement('canvas').getContext('2d'))
  } catch {
    return false
  }
}

function applyStyle(chart: Vela, mode: 'line' | 'candles', color: string): void {
  chart.renderer.set('priceStyle', mode)
  chart.renderer.applyConfig({
    line: { color, width: 2 },
    area: { lineColor: color, topColor: color, bottomColor: 'transparent' },
    candles: { upColor: '#00c46a', downColor: '#ff4d5e' },
  })
}

export default function VelaPriceChart({
  data,
  color,
  label,
  symbol,
  levels,
  mode = 'line',
  dp = 2,
  studies = {},
}: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const chartRef = useRef<Vela | null>(null)
  const feedRef = useRef<KestrelFeed | null>(null)
  const smaRef = useRef<IndicatorHandle | null>(null)
  const emaRef = useRef<IndicatorHandle | null>(null)
  const levelIdsRef = useRef<string[]>([])
  const dataRef = useRef(data)
  const modeRef = useRef(mode)
  const colorRef = useRef(color)
  const studiesRef = useRef(studies)
  const levelsRef = useRef(levels)
  dataRef.current = data
  modeRef.current = mode
  colorRef.current = color
  studiesRef.current = studies
  levelsRef.current = levels

  const [tableOpen, setTableOpen] = useState(false)
  const [velaEpoch, setVelaEpoch] = useState(0)
  const [velaFailed, setVelaFailed] = useState(false)
  const canUseVela = useMemo(supportsVela, [])

  const clean = useMemo(() => data.filter((value) => Number.isFinite(value)), [data])
  const first = clean[0] ?? 0
  const last = clean[clean.length - 1] ?? 0
  const change = first > 0 ? ((last - first) / first) * 100 : 0
  const levelKey = (levels ?? []).map((level) => `${level.tone}:${level.price}:${level.label}`).join('|')
  const hasData = clean.length >= 2

  useEffect(() => {
    if (!canUseVela || velaFailed || !hasData || !hostRef.current) return
    const host = hostRef.current
    let cancelled = false
    let chart: Vela | null = null
    const feed = new KestrelFeed()

    const mount = async () => {
      const { Vela } = await import('@luxalgo/vela')
      if (cancelled || !host) return

      feed.setBars(symbol, barsFromSeries(dataRef.current, label, modeRef.current))
      chart = new Vela(host, {
        symbol: `kestrel:${symbol}`,
        timeframe: timeframeForRange(label),
        live: true,
        theme: VELA_THEME,
        volume: false,
        drawings: false,
        currentPriceLine: true,
        animations: { intro: false },
        visibleRange: 'ALL',
      })
      chart.data.registerProvider('kestrel', feed)
      chartRef.current = chart
      feedRef.current = feed

      try {
        await chart.ready()
      } catch {
        if (!cancelled) setVelaFailed(true)
        return
      }
      if (cancelled) return

      applyStyle(chart, modeRef.current, colorRef.current)
      syncStudies(chart)
      syncLevels(chart)
      setVelaEpoch((value) => value + 1)
    }

    void mount().catch(() => {
      if (!cancelled) setVelaFailed(true)
    })

    return () => {
      cancelled = true
      chart?.destroy()
      chartRef.current = null
      feedRef.current = null
      smaRef.current = null
      emaRef.current = null
      levelIdsRef.current = []
    }
  }, [canUseVela, velaFailed, hasData, symbol, label, mode])

  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    applyStyle(chart, mode, color)
  }, [mode, color, velaEpoch])

  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    syncStudies(chart)
  }, [studies.sma, studies.ema, velaEpoch])

  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    syncLevels(chart)
  }, [levelKey, dp, velaEpoch])

  useEffect(() => {
    const feed = feedRef.current
    const chart = chartRef.current
    const price = dataRef.current[dataRef.current.length - 1]
    const first = dataRef.current[0]
    if (!feed || price === undefined) return

    if (chart && feed.needsRebase(symbol, first)) {
      feed.setBars(symbol, barsFromSeries(dataRef.current, label, modeRef.current))
      void chart
        .setMarket({
          symbol: `kestrel:${symbol}`,
          timeframe: timeframeForRange(label),
          force: true,
          visibleRange: chart.getVisibleRange() ?? 'ALL',
        })
        .then(() => syncLevels(chart))
        .catch(() => setVelaFailed(true))
      return
    }
    feed.push(symbol, price)
  }, [data, symbol, label])

  function syncStudies(chart: Vela): void {
    const current = studiesRef.current
    if (current.sma && !smaRef.current) {
      smaRef.current = chart.addNativeIndicator('sma', {
        inputs: { length: 20, color: SMA_COLOR },
      })
    } else if (!current.sma && smaRef.current) {
      smaRef.current.remove()
      smaRef.current = null
    }

    if (current.ema && !emaRef.current) {
      emaRef.current = chart.addNativeIndicator('ema', {
        inputs: { length: 50, color: EMA_COLOR },
      })
    } else if (!current.ema && emaRef.current) {
      emaRef.current.remove()
      emaRef.current = null
    }
  }

  function syncLevels(chart: Vela): void {
    for (const id of levelIdsRef.current) chart.drawings.remove(id)
    levelIdsRef.current = []
    const anchorTime = Date.now()
    for (const level of levelsRef.current ?? []) {
      const drawing = chart.drawings.add('hline', {
        anchors: [{ time: anchorTime, price: level.price }],
        style: { lineColor: TONE[level.tone], lineWidth: 1, lineStyle: 'dashed' },
        text: {
          value: `${level.label} ${fmtPrice(level.price, dp)}`,
          size: 'small',
          hAlign: 'right',
          vAlign: 'top',
        },
      })
      if (drawing) levelIdsRef.current.push(drawing.id)
    }
  }

  const zoom = (factor: number) => {
    const range = chartRef.current?.getVisibleRange()
    if (!range) return
    const span = Math.max(1, range.to - range.from)
    const mid = range.from + span / 2
    chartRef.current?.setVisibleRange({
      from: mid - (span * factor) / 2,
      to: mid + (span * factor) / 2,
    })
  }

  const reset = () => chartRef.current?.setVisibleRangePreset('ALL')

  if (!canUseVela || velaFailed) {
    return (
      <PriceChart
        data={data}
        color={color}
        label={label}
        levels={levels}
        mode={mode}
        dp={dp}
        studies={studies}
      />
    )
  }

  if (clean.length < 2) {
    return <p className="empty chart__empty">Waiting for the first ticks to draw this chart.</p>
  }

  const tableStep = Math.max(1, Math.ceil(clean.length / 40))
  const tableRows = clean
    .map((value, index) => ({ value, index }))
    .filter(({ index }) => index % tableStep === 0 || index === clean.length - 1)

  return (
    <div className="chart chart--vela">
      <div className="chart__toolbar">
        <div className="chart__legend" aria-live="polite">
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
          <button type="button" onClick={reset} aria-label="Reset zoom">
            Reset
          </button>
          <button
            type="button"
            onClick={() => setTableOpen((open) => !open)}
            aria-expanded={tableOpen}
            aria-controls="vela-chart-table"
          >
            {tableOpen ? 'Hide table' : 'Table'}
          </button>
        </div>
      </div>

      <div
        ref={hostRef}
        className="chart__vela"
        role="img"
        aria-label={`${symbol} ${label} ${mode} chart powered by Vela: ${fmtPrice(
          first,
          dp,
        )} at the open, ${fmtPrice(last, dp)} now, ${signedPct(change)} on the range.`}
      />

      <p className="sr-only">
        Interactive Vela chart for {symbol}. Drag to pan, scroll or pinch to zoom, and use the
        plus and minus buttons for keyboard zoom. The Table button lists the visible prices.
      </p>

      {tableOpen && (
        <div className="chart__table-wrap" id="vela-chart-table">
          <table className="chart__table">
            <caption>
              {symbol} {label} samples from {fmtPrice(first, dp)} to {fmtPrice(last, dp)}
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
                  <tr key={index}>
                    <td>{index + 1}</td>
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
