import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { IndicatorHandle, OHLCV, Vela, VelaTheme } from '@luxalgo/vela'
import type { ChartStudies, StudyId } from '../chartPrefs'
import { STUDY_DEFS } from '../chartPrefs'
import type { PlanLevel } from '../chartPlan'
import { price as fmtPrice, signedPct } from '../format'
import { loadChartDrawings, saveChartDrawings } from '../chartDrawings'
import { KestrelFeed } from '../velaFeed'
import { barsFromSeries, RANGE_MS, timeframeForRange } from '../velaBars'
import PriceChart from './PriceChart'

const TONE: Record<PlanLevel['tone'], string> = {
  entry: '#4da3ff',
  stop: '#ff4d5e',
  target: '#00c46a',
}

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
  studies?: ChartStudies
  bars?: OHLCV[]
  source?: string
  timeframe?: string
  onPickPrice?: (price: number) => void
  onCreateAlert?: (price: number, direction: 'above' | 'below') => void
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
  bars,
  source,
  timeframe,
  onPickPrice,
  onCreateAlert,
}: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const chartRef = useRef<Vela | null>(null)
  const feedRef = useRef<KestrelFeed | null>(null)
  const studyHandlesRef = useRef(new Map<StudyId, IndicatorHandle>())
  const levelIdsRef = useRef<string[]>([])
  const pickedPriceRef = useRef<number | null>(null)
  const dataRef = useRef(data)
  const modeRef = useRef(mode)
  const colorRef = useRef(color)
  const studiesRef = useRef(studies)
  const levelsRef = useRef(levels)
  const barsRef = useRef(bars)
  const onPickPriceRef = useRef(onPickPrice)
  dataRef.current = data
  modeRef.current = mode
  colorRef.current = color
  studiesRef.current = studies
  levelsRef.current = levels
  barsRef.current = bars
  onPickPriceRef.current = onPickPrice

  const [tableOpen, setTableOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [drawingTools, setDrawingTools] = useState(false)
  const drawingToolsRef = useRef(drawingTools)
  drawingToolsRef.current = drawingTools
  const [velaEpoch, setVelaEpoch] = useState(0)
  const [velaFailed, setVelaFailed] = useState(false)
  const canUseVela = useMemo(supportsVela, [])

  useEffect(() => {
    pickedPriceRef.current = null
  }, [symbol, label])

  const rangeMs = RANGE_MS[label] ?? RANGE_MS['1D']
  const clean = useMemo(() => {
    const source =
      bars && bars.length > 0
        ? bars
            .filter((bar) => bar.time >= bars[bars.length - 1].time - rangeMs)
            .map((bar) => bar.close)
        : data
    return source.filter((value) => Number.isFinite(value))
  }, [bars, data, rangeMs])
  const first = clean[0] ?? 0
  const last = clean[clean.length - 1] ?? 0
  const change = first > 0 ? ((last - first) / first) * 100 : 0
  const levelKey = (levels ?? []).map((level) => `${level.tone}:${level.price}:${level.label}`).join('|')
  const studyKey = STUDY_DEFS.filter((def) => studies[def.id]).map((def) => def.id).join('|')
  const oscillatorCount = STUDY_DEFS.filter((def) => !def.overlay && studies[def.id]).length
  const hasData = clean.length >= 2

  const syncStudies = useCallback((chart: Vela): void => {
    const current = studiesRef.current
    for (const def of STUDY_DEFS) {
      const enabled = Boolean(current[def.id])
      const existing = studyHandlesRef.current.get(def.id)
      if (enabled && !existing) {
        const handle = chart.addNativeIndicator(
          def.velaType,
          def.inputs ? { inputs: def.inputs } : undefined,
        )
        studyHandlesRef.current.set(def.id, handle)
      } else if (!enabled && existing) {
        existing.remove()
        studyHandlesRef.current.delete(def.id)
      }
    }
  }, [])

  const syncLevels = useCallback(
    (chart: Vela): void => {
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
    },
    [dp],
  )

  useEffect(() => {
    if (!canUseVela || velaFailed || !hasData || !hostRef.current) return
    const host = hostRef.current
    const studyHandles = studyHandlesRef.current
    let cancelled = false
    let chart: Vela | null = null
    let offClick: (() => void) | null = null
    let offDrawings: Array<() => void> = []
    const feed = new KestrelFeed()

    const mount = async () => {
      const { Vela } = await import('@luxalgo/vela')
      if (cancelled || !host) return

      const realBars = barsRef.current && barsRef.current.length > 1 ? barsRef.current : null
      const chartTimeframe = timeframe ?? timeframeForRange(label)
      const initialBars = realBars ?? barsFromSeries(dataRef.current, label, modeRef.current)
      const lastBar = initialBars[initialBars.length - 1]
      feed.setBars(symbol, initialBars)
      chart = new Vela(host, {
        symbol: `kestrel:${symbol}`,
        timeframe: chartTimeframe,
        live: true,
        theme: VELA_THEME,
        volume: false,
        drawings: {
          toolbar: false,
          tools: ['trendline', 'hline', 'ray', 'box', 'text'],
        },
        currentPriceLine: true,
        animations: { intro: false },
        visibleRange: realBars
          ? { from: lastBar.time - rangeMs, to: lastBar.time }
          : 'ALL',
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
      const activeChart = chart
      if (!activeChart) return

      applyStyle(activeChart, modeRef.current, colorRef.current)
      syncStudies(activeChart)
      const savedDrawings = loadChartDrawings(symbol)
      if (savedDrawings) {
        try {
          activeChart.drawings.fromJSON(savedDrawings)
        } catch {
          // a stale drawing document must not take the chart down
        }
      }
      activeChart.drawings.showToolbar(drawingToolsRef.current)
      syncLevels(activeChart)

      const persistDrawings = () => {
        if (chartRef.current !== activeChart) return
        const document = activeChart.drawings.toJSON()
        const levelIds = new Set(levelIdsRef.current)
        saveChartDrawings(symbol, {
          ...document,
          drawings: document.drawings.filter((drawing) => !levelIds.has(drawing.id)),
        })
      }
      const drawingEvents = [
        'drawing:created',
        'drawing:edited',
        'drawing:removed',
        'drawing:history',
        'drawing:replaced',
        'drawing:groups',
      ] as const
      offDrawings = drawingEvents.map((event) =>
        activeChart.on(event, () => window.setTimeout(persistDrawings, 0)),
      )

      offClick = activeChart.renderer.onClick((event) => {
        if (event.price === null || !Number.isFinite(event.price)) return
        if (event.paneKind === 'study') return
        if (activeChart.drawings.getTool() || activeChart.drawings.getMode()) return
        pickedPriceRef.current = event.price
        onPickPriceRef.current?.(event.price)
      })
      setVelaEpoch((value) => value + 1)
    }

    void mount().catch(() => {
      if (!cancelled) setVelaFailed(true)
    })

    return () => {
      cancelled = true
      offClick?.()
      offDrawings.forEach((off) => off())
      chart?.destroy()
      chartRef.current = null
      feedRef.current = null
      studyHandles.clear()
      levelIdsRef.current = []
    }
  }, [canUseVela, velaFailed, hasData, symbol, label, mode, bars, rangeMs, timeframe, syncStudies, syncLevels])

  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    applyStyle(chart, mode, color)
  }, [mode, color, velaEpoch])

  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    chart.drawings.showToolbar(drawingTools)
  }, [drawingTools, velaEpoch])

  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    syncStudies(chart)
  }, [studyKey, velaEpoch, syncStudies])

  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    syncLevels(chart)
  }, [levelKey, dp, velaEpoch, syncLevels])

  useEffect(() => {
    if (!expanded) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExpanded(false)
    }
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [expanded])

  useEffect(() => {
    const feed = feedRef.current
    const chart = chartRef.current
    const price = dataRef.current[dataRef.current.length - 1]
    const first = dataRef.current[0]
    if (!feed || price === undefined) return

    if (barsRef.current && barsRef.current.length > 1) {
      feed.push(symbol, price)
      return
    }

    if (chart && feed.needsRebase(symbol, first)) {
      feed.setBars(symbol, barsFromSeries(dataRef.current, label, modeRef.current))
      void chart
        .setMarket({
          symbol: `kestrel:${symbol}`,
          timeframe: timeframe ?? timeframeForRange(label),
          force: true,
          visibleRange: chart.getVisibleRange() ?? 'ALL',
        })
        .then(() => syncLevels(chart))
        .catch(() => setVelaFailed(true))
      return
    }
    feed.push(symbol, price)
  }, [data, symbol, label, timeframe, syncLevels])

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

  const savePng = () => {
    const url = chartRef.current?.renderer.screenshot?.()
    if (!url) return
    const link = document.createElement('a')
    link.href = url
    link.download = `kestrel-${symbol}-${label}-${mode}.png`
    link.rel = 'noopener'
    document.body.appendChild(link)
    link.click()
    link.remove()
  }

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
    <div className={`chart chart--vela${expanded ? ' chart--expanded' : ''}`}>
      <div className="chart__toolbar">
        <div className="chart__legend" aria-live="polite">
          {source && <span className="chart__legend-hint">{source}</span>}
          {studyKey.length === 0 && (
            <span className="chart__legend-hint">Wheel to zoom · drag to pan · click to set a price</span>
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
          <button type="button" onClick={savePng} title="Download the chart as a PNG">
            PNG
          </button>
          <button
            type="button"
            onClick={() => setDrawingTools((value) => !value)}
            aria-pressed={drawingTools}
            title={drawingTools ? 'Hide drawing tools' : 'Show drawing tools'}
          >
            Draw
          </button>
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            aria-pressed={expanded}
            title={expanded ? 'Leave expanded chart' : 'Expand chart'}
          >
            {expanded ? 'Exit' : 'Expand'}
          </button>
          {onCreateAlert && (
            <button
              type="button"
              onClick={() =>
                onCreateAlert(
                  pickedPriceRef.current ?? last,
                  (pickedPriceRef.current ?? last) < last ? 'below' : 'above',
                )
              }
              disabled={last <= 0}
              title={
                pickedPriceRef.current === null
                  ? 'Create an alert at the latest price'
                  : `Create an alert at ${fmtPrice(pickedPriceRef.current, dp)}`
              }
            >
              Alert
            </button>
          )}
        </div>
      </div>

      <div
        ref={hostRef}
        className={`chart__vela${
          oscillatorCount > 0
            ? ` chart__vela--panes chart__vela--panes-${Math.min(oscillatorCount, 3)}`
            : ''
        }`}
        role="img"
        aria-label={`${symbol} ${label} ${mode} chart powered by Vela: ${fmtPrice(
          first,
          dp,
        )} at the open, ${fmtPrice(last, dp)} now, ${signedPct(change)} on the range. Click the price pane to set a limit price.`}
      />

      <p className="sr-only">
        Interactive Vela chart for {symbol}. Drag to pan, scroll or pinch to zoom, and use the
        plus and minus buttons for keyboard zoom. Clicking the price pane copies that price into
        the order ticket's limit field. The Table button lists the visible prices.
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
