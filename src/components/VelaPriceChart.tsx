import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { IndicatorHandle, OHLCV, Vela, VelaTheme } from '@luxalgo/vela'
import type { ChartStudies, StudyId } from '../chartPrefs'
import { STUDY_DEFS } from '../chartPrefs'
import type { ChartTrade, PlanLevel } from '../chartPlan'
import { price as fmtPrice, signedPct } from '../format'
import { loadChartDrawings, saveChartDrawings } from '../chartDrawings'
import { loadViewport, saveViewport } from '../chartViewportStore'
import { KestrelFeed } from '../velaFeed'
import {
  barsFromSeries,
  CHART_VISIBLE_BARS,
  countBarsInRange,
  RANGE_MS,
  timeframeForRange,
  visibleBarRange,
} from '../velaBars'
import PriceChart from './PriceChart'
import ChartTradeBadge from './ChartTradeBadge'

const TONE: Record<PlanLevel['tone'], string> = {
  entry: '#4da3ff',
  stop: '#ff4d5e',
  target: '#39d6a0',
}

const VELA_THEME: VelaTheme = {
  background: '#090b10',
  textColor: '#8ea09a',
  gridColor: 'rgba(57, 214, 160, 0.06)',
  borderColor: '#1a2420',
  upColor: '#39d6a0',
  downColor: '#ff5c6c',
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
  trade?: ChartTrade
  onPickPrice?: (price: number) => void
  onCreateAlert?: (price: number, direction: 'above' | 'below') => void
  showDrawingTools?: boolean
  onShowDrawingToolsChange?: (visible: boolean) => void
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
    candles: { upColor: '#39d6a0', downColor: '#ff5c6c' },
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
  trade,
  onPickPrice,
  onCreateAlert,
  showDrawingTools,
  onShowDrawingToolsChange,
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
  const [drawingTools, setDrawingTools] = useState(Boolean(showDrawingTools))
  const drawingToolsRef = useRef(drawingTools)
  drawingToolsRef.current = drawingTools
  const [velaEpoch, setVelaEpoch] = useState(0)
  const [velaFailed, setVelaFailed] = useState(false)
  const canUseVela = useMemo(supportsVela, [])

  useEffect(() => {
    setDrawingTools(Boolean(showDrawingTools))
  }, [showDrawingTools])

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
  const levelKey = (levels ?? [])
    .map((level) => `${level.tone}:${level.price}:${level.label}`)
    .join('|')
  const studyKey = STUDY_DEFS.filter((def) => studies[def.id])
    .map((def) => def.id)
    .join('|')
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
      feed.setBars(symbol, initialBars)
      chart = new Vela(host, {
        symbol: `kestrel:${symbol}`,
        timeframe: chartTimeframe,
        live: true,
        theme: VELA_THEME,
        volume: false,
        drawings: {
          toolbar: false,
          groups: [
            {
              id: 'lines',
              label: 'Lines',
              tools: ['trendline', 'hline', 'ray', 'extendedline', 'vline', 'hray', 'crossline'],
            },
            {
              id: 'shapes',
              label: 'Shapes',
              tools: ['box', 'ellipse', 'triangle', 'parallelchannel', 'arrow', 'callout'],
            },
            { id: 'text', label: 'Text', tools: ['text', 'note'] },
            {
              id: 'fib',
              label: 'Fibonacci',
              tools: ['fibretracement', 'fibextension', 'fibchannel', 'fibfan', 'fibtimezones'],
            },
            {
              id: 'smart',
              label: 'Smart money',
              tools: ['fairvaluegap', 'orderblock', 'liquidity'],
            },
            {
              id: 'patterns',
              label: 'Patterns',
              tools: ['pitchfork', 'xabcd', 'elliottimpulse', 'headshoulders'],
            },
          ],
        },
        currentPriceLine: true,
        animations: { intro: false },
        visibleRange: visibleBarRange(initialBars) ?? 'ALL',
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

      const storedView = loadViewport(symbol, label)
      if (storedView) {
        const first = initialBars[0]?.time
        const last = initialBars[initialBars.length - 1]?.time
        const from = first ? Math.max(first, storedView.from) : storedView.from
        const to = last ? Math.min(last, storedView.to) : storedView.to
        const savedBars = countBarsInRange(initialBars, { from, to })
        // Ignore old viewports that framed only a handful of bars; those were the
        // source of giant candles before the fixed-width range was introduced.
        if (
          to > from &&
          savedBars >= Math.ceil(CHART_VISIBLE_BARS / 2) &&
          savedBars <= CHART_VISIBLE_BARS * 2
        ) {
          activeChart.setVisibleRange({ from, to })
        }
      }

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
      let viewportTimer: number | undefined
      offDrawings.push(
        activeChart.on('viewport:changed', ({ from, to }) => {
          if (viewportTimer) window.clearTimeout(viewportTimer)
          viewportTimer = window.setTimeout(() => saveViewport(symbol, label, { from, to }), 250)
        }),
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
  }, [
    canUseVela,
    velaFailed,
    hasData,
    symbol,
    label,
    mode,
    bars,
    rangeMs,
    timeframe,
    syncStudies,
    syncLevels,
  ])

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

  const reset = () => {
    const chart = chartRef.current
    if (!chart) return
    const source = barsRef.current?.length
      ? barsRef.current
      : barsFromSeries(dataRef.current, label, modeRef.current)
    const range = visibleBarRange(source)
    if (range) chart.setVisibleRange(range)
    else chart.setVisibleRangePreset('ALL')
  }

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
        trade={trade}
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
          <ChartTradeBadge trade={trade} dp={dp} />
          {source && <span className="chart__legend-hint chart__legend-source">{source}</span>}
          {studyKey.length === 0 && (
            <span className="chart__legend-hint chart__legend-help">
              Wheel to zoom · drag to pan · click to set a price
            </span>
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
          <details className="chart__more">
            <summary aria-label="Chart tools">Tools</summary>
            <div
              className="chart__more-menu"
              onClick={(event) => {
                if ((event.target as HTMLElement).closest('button')) {
                  const details = event.currentTarget.closest('details')
                  details?.removeAttribute('open')
                  details?.querySelector('summary')?.focus()
                }
              }}
            >
              <button
                type="button"
                onClick={() => setTableOpen((open) => !open)}
                aria-expanded={tableOpen}
                aria-controls="vela-chart-table"
                aria-label={tableOpen ? 'Hide price table' : 'Show price table'}
              >
                {tableOpen ? 'Hide table' : 'Table'}
              </button>
              <button
                type="button"
                onClick={savePng}
                title="Download the chart as a PNG"
                aria-label="Download chart as PNG"
              >
                PNG
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = !drawingTools
                  setDrawingTools(next)
                  onShowDrawingToolsChange?.(next)
                }}
                aria-pressed={drawingTools}
                aria-label={drawingTools ? 'Hide drawing tools' : 'Show drawing tools'}
                title={drawingTools ? 'Hide drawing tools' : 'Show drawing tools'}
              >
                Draw
              </button>
              {drawingTools && (
                <button
                  type="button"
                  onClick={() => {
                    const chart = chartRef.current
                    if (!chart) return
                    chart.drawings.clear()
                    levelIdsRef.current = []
                    syncLevels(chart)
                  }}
                  aria-label="Clear user drawings"
                  title="Clear user drawings; plan levels stay on the chart"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => setExpanded((value) => !value)}
                aria-pressed={expanded}
                aria-label={expanded ? 'Leave expanded chart' : 'Expand chart'}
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
                  aria-label={
                    pickedPriceRef.current === null
                      ? 'Create an alert at the latest price'
                      : `Create an alert at ${fmtPrice(pickedPriceRef.current, dp)}`
                  }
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
          </details>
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
        Interactive Vela chart for {symbol}. Drag to pan, scroll or pinch to zoom, and use the plus
        and minus buttons for keyboard zoom. Clicking the price pane copies that price into the
        order ticket's limit field. The Table button lists the visible prices.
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
