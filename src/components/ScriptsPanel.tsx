import { useEffect, useState } from 'react'
import { SCRIPT_SAMPLES, describeStep, parseScript, type ScriptStep } from '../scripts'
import { applyPlanExits, planFromChart, type ChartPlan } from '../chartPlan'
import {
  MIN_REAL_BARS,
  averageBacktests,
  runBacktest,
  sweepCombo,
  type BacktestAverages,
  type SweepRow,
} from '../backtest'
import { DEFAULT_BOT, marketCondition, withRisk, type RiskSettings } from '../bot'
import { buildProposalReviews, reviewBlockReason, reviewSummary } from '../agents'
import { signedPct } from '../format'
import InstrumentPicker from './InstrumentPicker'
import type { Instrument } from '../market'
import type { Proposal } from '../settings'
import type { AgentMandates } from '../mandates'
import type { SentimentSnapshot } from '../sentiment'
import type { Portfolio } from '../trade'

interface Props {
  instruments: Instrument[]
  selected: string
  onSelect: (symbol: string) => void
  equity: number
  cash: number
  holdingQty: number
  portfolio: Portfolio
  onRun: (steps: ScriptStep[], prepared?: Proposal) => Promise<string[]>
  onOpenTrades?: () => void
  onShowLevels: (plan: ChartPlan) => void
  /** Updates the chart overlay without leaving the plan panel. */
  onLevelsChange: (plan: ChartPlan) => void
  mandates?: AgentMandates
  sentiment?: SentimentSnapshot | null
}

function ScriptResult({
  steps,
  code,
  problems,
  onRun,
  onShowLevels,
  hideRun,
  children,
}: {
  steps: ScriptStep[]
  code: string
  problems: string[]
  onRun: (steps: ScriptStep[], prepared?: Proposal) => Promise<string[]>
  onShowLevels?: () => void
  hideRun?: boolean
  children?: React.ReactNode
}) {
  const [log, setLog] = useState<string[]>([])
  const [running, setRunning] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    setLog([])
    setCopied(false)
  }, [code])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopied(false)
    }
  }

  const run = async () => {
    if (steps.length === 0) return
    setRunning(true)
    setLog(await onRun(steps))
    setRunning(false)
  }

  return (
    <div className="scripts__out">
      {children}

      {problems.length > 0 && (
        <div className="scripts__problems">
          <span className="scripts__label">Needs attention</span>
          <ul>
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </div>
      )}

      {steps.length > 0 && (
        <>
          <span className="scripts__label">Steps</span>
          <ol className="scripts__steps">
            {steps.map((step, index) => (
              <li key={`${step.kind}-${index}`}>{describeStep(step)}</li>
            ))}
          </ol>

          <div className="scripts__codehead">
            <span className="scripts__label">Generated script</span>
            <button className="link-btn" onClick={() => void copy()}>
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="scripts__code">{code}</pre>

          <div className="scripts__actions">
            {!hideRun && (
              <button className="submit scripts__btn" onClick={() => void run()} disabled={running}>
                {running ? 'Running…' : 'Run script'}
              </button>
            )}
            {onShowLevels && (
              <button className="mini-btn" onClick={onShowLevels}>
                Show levels on chart
              </button>
            )}
            <span className="scripts__meta">
              {steps.length} step{steps.length === 1 ? '' : 's'} ready
            </span>
          </div>

          <p className="scripts__note">
            Runs against the paper account in this browser. The same code works from the console
            through <code>window.kestrel</code>; nothing here reaches a venue unless a broker is
            routed.
          </p>
        </>
      )}

      {log.length > 0 && (
        <div className="scripts__log">
          <span className="scripts__label">Run log</span>
          <ul>
            {log.map((line, index) => (
              <li key={`${index}-${line}`}>{line}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

const BACKTEST_RUNS = 24

/** Replays the plan's own strategy, risk, stop and target over real bars when available. */
function PlanBacktest({ plan, instrument }: { plan: ChartPlan; instrument: Instrument }) {
  const [result, setResult] = useState<BacktestAverages | null>(null)
  const [running, setRunning] = useState(false)
  const realSeries =
    instrument.historyVerified && instrument.history.length >= MIN_REAL_BARS
      ? instrument.history
      : undefined

  const run = () => {
    setRunning(true)
    const cfg = withRisk(
      { ...DEFAULT_BOT, strategy: plan.strategy },
      {
        riskPct: plan.riskPct,
        stopLossPct: plan.stopLossPct,
        takeProfitPct: plan.takeProfitPct,
      },
    )
    window.setTimeout(() => {
      const runs = realSeries
        ? [
            runBacktest({
              symbol: instrument.symbol,
              vol: instrument.vol,
              startPrice: instrument.base,
              seed: 1,
              series: realSeries,
              cfg,
            }),
          ]
        : Array.from({ length: BACKTEST_RUNS }, () =>
            runBacktest({
              symbol: instrument.symbol,
              vol: instrument.vol,
              startPrice: instrument.base,
              seed: Math.floor(Math.random() * 2 ** 30),
              cfg,
            }),
          )
      setResult(averageBacktests(runs))
      setRunning(false)
    }, 40)
  }

  const perRoundTrip = result?.perRoundTrip ?? null

  return (
    <div className="chartplan__backtest">
      <div className="scripts__codehead">
        <span className="scripts__label">Backtest this plan</span>
        <button className="mini-btn" onClick={run} disabled={running}>
          {running
            ? 'Running…'
            : result
              ? 'Run again'
              : realSeries
                ? `Run ${realSeries.length} real bars`
                : `Run ${BACKTEST_RUNS} tapes`}
        </button>
      </div>
      <p className="scripts__note">
        Replays {plan.strategyName} with this plan’s {plan.riskPct}% risk, {plan.stopLossPct}% stop
        and {plan.takeProfitPct}% target over{' '}
        {realSeries
          ? `${realSeries.length} verified ${instrument.historySource ?? 'market'} bars`
          : `${BACKTEST_RUNS} synthetic tapes built from ${instrument.symbol}’s volatility`}
        . The range shows how much the outcome moves between paths — a wide spread means the edge is
        fragile.
      </p>
      {result && (
        <>
          <dl className="backtest__stats">
            <div>
              <dt>Average return</dt>
              <dd className={result.returnPct >= 0 ? 'up' : 'down'}>
                {signedPct(result.returnPct)}
              </dd>
            </div>
            <div>
              <dt>Buy &amp; hold</dt>
              <dd className={result.buyHoldPct >= 0 ? 'up' : 'down'}>
                {signedPct(result.buyHoldPct)}
              </dd>
            </div>
            <div>
              <dt>Trades / tape</dt>
              <dd>{result.trades.toFixed(1)}</dd>
            </div>
            <div>
              <dt>Win rate</dt>
              <dd>{result.winRate === null ? '—' : `${result.winRate.toFixed(0)}%`}</dd>
            </div>
            <div>
              <dt>Expectancy / round trip</dt>
              <dd className={perRoundTrip === null || perRoundTrip >= 0 ? 'up' : 'down'}>
                {perRoundTrip === null
                  ? '—'
                  : `${perRoundTrip >= 0 ? '+' : ''}${perRoundTrip.toFixed(3)}%`}
              </dd>
            </div>
            <div>
              <dt>Avg max drawdown</dt>
              <dd className="down">−{result.maxDrawdownPct.toFixed(2)}%</dd>
            </div>
          </dl>
          <p className="scripts__note">
            {result.runs} tapes · range {signedPct(result.worstReturnPct)} to{' '}
            {signedPct(result.bestReturnPct)} · profitable on {result.profitableRuns} of{' '}
            {result.runs}.
          </p>
        </>
      )}
    </div>
  )
}

const SWEEP_STOPS = [0.8, 1.5, 2.5, 4]
const SWEEP_TARGETS = [1.5, 3, 4.5, 6]
const SWEEP_RISKS = [1, 2]
const SWEEP_SEEDS = 4
const SWEEP_TOTAL = SWEEP_STOPS.length * SWEEP_TARGETS.length * SWEEP_RISKS.length

/**
 * Runs the plan's strategy across a grid of stops, targets and risk settings,
 * a few tapes per cell, and ranks them by expectancy per round trip. One combo
 * per frame keeps the page responsive while it works.
 */
function PlanSweep({
  plan,
  instrument,
  instruments,
  equity,
  cash,
  portfolio,
  onApply,
  onRun,
  onSetupReady,
  onOpenTrades,
  mandates,
  sentiment,
}: {
  plan: ChartPlan
  instrument: Instrument
  instruments: Instrument[]
  equity: number
  cash: number
  portfolio: Portfolio
  onApply: (row: SweepRow) => void
  onRun: (steps: ScriptStep[], prepared?: Proposal) => Promise<string[]>
  onSetupReady?: (ready: boolean) => void
  onOpenTrades?: () => void
  mandates?: AgentMandates
  sentiment?: SentimentSnapshot | null
}) {
  const [rows, setRows] = useState<SweepRow[] | null>(null)
  const [running, setRunning] = useState(false)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [placing, setPlacing] = useState(false)
  const [placeLog, setPlaceLog] = useState<string[]>([])
  const usesRealBars = instrument.historyVerified && instrument.history.length >= MIN_REAL_BARS

  // The whole grid is ~a few hundred milliseconds of replay, so it runs in one
  // pass behind a paint rather than across timers that hidden tabs clamp.
  const run = () => {
    setRunning(true)
    setRows(null)
    setSelectedKey(null)
    onSetupReady?.(false)
    setPlaceLog([])
    window.setTimeout(() => {
      const collected: SweepRow[] = []
      for (const stopPct of SWEEP_STOPS) {
        for (const takeProfitPct of SWEEP_TARGETS) {
          for (const riskPct of SWEEP_RISKS) {
            collected.push(
              sweepCombo({
                symbol: instrument.symbol,
                vol: instrument.vol,
                startPrice: instrument.base,
                baseCfg: { ...DEFAULT_BOT, strategy: plan.strategy, params: {} },
                seeds: Array.from({ length: SWEEP_SEEDS }, () =>
                  Math.floor(Math.random() * 2 ** 30),
                ),
                series:
                  instrument.historyVerified && instrument.history.length >= MIN_REAL_BARS
                    ? instrument.history
                    : undefined,
                stopPct,
                takeProfitPct,
                riskPct,
              }),
            )
          }
        }
      }
      collected.sort((a, b) => (b.perRoundTrip ?? -Infinity) - (a.perRoundTrip ?? -Infinity))
      setRows(collected)
      setRunning(false)
    }, 40)
  }

  const positive = rows ? rows.filter((row) => (row.perRoundTrip ?? 0) > 0).length : 0
  const rowKey = (row: SweepRow) => `${row.stopPct}-${row.takeProfitPct}-${row.riskPct}`
  const selectedRow = rows?.find((row) => rowKey(row) === selectedKey) ?? null
  const chooseRow = (key: string) => {
    setSelectedKey(key)
  }
  const prepared = (() => {
    if (!selectedRow || plan.entry === null) return null
    const next = applyPlanExits(
      plan,
      {
        stopLossPct: selectedRow.stopPct,
        takeProfitPct: selectedRow.takeProfitPct,
        riskPct: selectedRow.riskPct,
      },
      { equity, cash },
    )
    const risk: RiskSettings = {
      riskPct: selectedRow.riskPct,
      stopLossPct: selectedRow.stopPct,
      takeProfitPct: selectedRow.takeProfitPct,
    }
    const proposal: Proposal = {
      id: `sweep-${Date.now()}-${rowKey(selectedRow)}`,
      ts: Date.now(),
      symbol: plan.read.symbol,
      side: 'buy',
      qty: next.qty,
      price: plan.entry,
      reason: `Sweep setup ${selectedRow.stopPct}% stop / ${selectedRow.takeProfitPct}% target`,
      status: 'pending',
      strategy: plan.strategy,
      regime: marketCondition(instrument.history).regime,
      stopLoss: next.stop ?? 0,
      takeProfit: next.target ?? 0,
      rr: selectedRow.takeProfitPct / selectedRow.stopPct,
    }
    proposal.reviews = buildProposalReviews(proposal, {
      instruments,
      portfolio,
      equity,
      risk,
      mandates,
      sentiment,
    })
    return { next, risk, proposal, blocked: reviewBlockReason(proposal.reviews) }
  })()
  const placeable = Boolean(prepared && !prepared.blocked && prepared.proposal.qty > 0)

  useEffect(() => {
    onSetupReady?.(placeable)
  }, [placeable, onSetupReady])

  const place = async () => {
    if (!selectedRow || !prepared || prepared.blocked || prepared.proposal.qty <= 0) return
    setPlacing(true)
    try {
      onApply(selectedRow)
      setPlaceLog(await onRun(prepared.next.steps, prepared.proposal))
    } catch (error) {
      setPlaceLog([error instanceof Error ? error.message : 'Placement failed.'])
    } finally {
      setPlacing(false)
    }
  }

  return (
    <div className="chartplan__sweep">
      <div className="scripts__codehead">
        <span className="scripts__label">Risk &amp; exit sweep</span>
        <button className="mini-btn" onClick={run} disabled={running}>
          {running ? 'Sweeping…' : rows ? 'Sweep again' : `Sweep ${SWEEP_TOTAL} combos`}
        </button>
      </div>
      <p className="scripts__note">
        Holds {plan.strategyName} fixed and tries {SWEEP_STOPS.length} stops ×{' '}
        {SWEEP_TARGETS.length} targets × {SWEEP_RISKS.length} risk levels, {SWEEP_SEEDS} tapes each,
        ranked by expectancy per round trip.
      </p>

      {rows && (
        <>
          <p className="scripts__note">
            {positive > 0
              ? `${positive} of ${rows.length} combos earned a positive expectancy.`
              : `No combo earned a positive expectancy — this setup does not clear costs on random tapes.`}
          </p>
          {plan.entry !== null && (
            <div className="chartplan__sweepapply">
              <button
                className="mini-btn"
                onClick={() => onApply(rows[0])}
                disabled={(rows[0].perRoundTrip ?? 0) <= 0}
              >
                Apply best to plan
              </button>
              <span className="scripts__meta">
                {rows[0].stopPct}% stop · {rows[0].takeProfitPct}% target · {rows[0].riskPct}% risk{' '}
                ·{' '}
                {rows[0].perRoundTrip === null
                  ? '—'
                  : `${rows[0].perRoundTrip >= 0 ? '+' : ''}${rows[0].perRoundTrip.toFixed(3)}%`}{' '}
                per round trip
              </span>
              {plan.exitsFrom === 'sweep' && <span className="scripts__meta">applied</span>}
            </div>
          )}
          <div className="chartplan__sweeptable" role="region" aria-label="Sweep setups">
            <table>
              <thead>
                <tr>
                  <th>Stop</th>
                  <th>Target</th>
                  <th>Risk</th>
                  <th>Avg return</th>
                  <th>Expectancy</th>
                  <th>Win</th>
                  <th>Trades</th>
                  <th>Green runs</th>
                  <th>Setup</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const key = rowKey(row)
                  const active = key === selectedKey
                  return (
                    <tr
                      key={key}
                      className={active ? 'is-selected' : ''}
                      onClick={() => chooseRow(key)}
                    >
                      <td>{row.stopPct}%</td>
                      <td>{row.takeProfitPct}%</td>
                      <td>{row.riskPct}%</td>
                      <td className={row.returnPct >= 0 ? 'up' : 'down'}>
                        {signedPct(row.returnPct)}
                      </td>
                      <td className={(row.perRoundTrip ?? 0) >= 0 ? 'up' : 'down'}>
                        {row.perRoundTrip === null
                          ? '—'
                          : `${row.perRoundTrip >= 0 ? '+' : ''}${row.perRoundTrip.toFixed(3)}%`}
                      </td>
                      <td>{row.winRate === null ? '—' : `${row.winRate.toFixed(0)}%`}</td>
                      <td>{row.trades.toFixed(1)}</td>
                      <td>
                        {row.profitableRuns}/{row.runs}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="link-btn"
                          onClick={(event) => {
                            event.stopPropagation()
                            chooseRow(key)
                          }}
                        >
                          {active ? 'Selected' : 'Use setup'}
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="scripts__note">
            All {rows.length} combos are selectable. Pick any row to prepare that stop, target and
            risk with the five-agent desk before placing the trade.{' '}
            {usesRealBars
              ? `Replayed over ${instrument.history.length} verified bars.`
              : 'These are synthetic tapes, not market history, so treat the ranking as a robustness check rather than a proven edge.'}
          </p>
          {selectedRow && !prepared && (
            <p className="scripts__note">
              This chart plan has no long entry, so there is no trade to prepare. The sweep can
              still be used as a risk study, or re-read the chart when it turns bullish.
            </p>
          )}
          {selectedRow && prepared && (
            <div className="chartplan__setup">
              <div className="chartplan__setup-head">
                <div>
                  <span className="scripts__label">Prepared setup · {plan.read.symbol}</span>
                  <h3>
                    {selectedRow.stopPct}% stop · {selectedRow.takeProfitPct}% target ·{' '}
                    {selectedRow.riskPct}% risk
                  </h3>
                  <p>
                    {selectedRow.returnPct >= 0 ? '+' : ''}
                    {selectedRow.returnPct.toFixed(2)}% average return over {selectedRow.runs} tapes
                    · {selectedRow.profitableRuns}/{selectedRow.runs} green.
                  </p>
                </div>
                <span className="chartplan__setup-count">
                  {reviewSummary(prepared.proposal.reviews).approve} approve ·{' '}
                  {reviewSummary(prepared.proposal.reviews).revise} revise ·{' '}
                  {reviewSummary(prepared.proposal.reviews).reject} reject
                </span>
              </div>

              <div className="chartplan__setup-levels">
                <span>Entry {prepared.proposal.price.toFixed(plan.read.dp)}</span>
                <span>Stop {(prepared.proposal.stopLoss ?? 0).toFixed(plan.read.dp)}</span>
                <span>Target {(prepared.proposal.takeProfit ?? 0).toFixed(plan.read.dp)}</span>
                <span>{prepared.proposal.qty} units</span>
                <span>{prepared.risk.riskPct}% equity risk</span>
              </div>

              <div className="chartplan__setup-reviews">
                {(prepared.proposal.reviews ?? []).map((review) => (
                  <article
                    key={review.agentId}
                    className={`chartplan__review is-${review.verdict}`}
                  >
                    <header>
                      <strong>{review.agentName}</strong>
                      <span>
                        {review.verdict} · {review.confidence}%
                      </span>
                    </header>
                    <p>{review.comment}</p>
                  </article>
                ))}
              </div>

              {prepared.blocked ? (
                <p className="chartplan__blocked">{prepared.blocked}</p>
              ) : (
                <p className="scripts__note">
                  All five agents cleared this setup. The order uses the selected sweep levels and
                  the desk review is repeated when the script runs.
                </p>
              )}

              <div className="chartplan__setup-actions">
                <button
                  className="submit"
                  onClick={() => void place()}
                  disabled={placing || Boolean(prepared.blocked) || prepared.proposal.qty <= 0}
                >
                  {placing ? 'Placing…' : 'Place trade'}
                </button>
                <button className="mini-btn" onClick={() => onApply(selectedRow)}>
                  Apply to plan
                </button>
                <span className="scripts__meta">
                  {prepared.next.steps.some((step) => step.kind === 'order')
                    ? 'Order included'
                    : 'No order — size is zero'}
                </span>
              </div>

              {placeLog.length > 0 && (
                <div className="scripts__log">
                  <span className="scripts__label">Placement log</span>
                  <ul>
                    {placeLog.map((line, index) => (
                      <li key={`${index}-${line}`}>{line}</li>
                    ))}
                  </ul>
                  {onOpenTrades && (
                    <button type="button" className="mini-btn" onClick={onOpenTrades}>
                      Open Trades
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}

export default function ScriptsPanel({
  instruments,
  selected,
  onSelect,
  equity,
  cash,
  holdingQty,
  portfolio,
  onRun,
  onOpenTrades,
  onShowLevels,
  onLevelsChange,
  mandates,
  sentiment,
}: Props) {
  const [mode, setMode] = useState<'chart' | 'describe'>('chart')
  const [description, setDescription] = useState('')
  const [submitted, setSubmitted] = useState('')
  const [plan, setPlan] = useState<ChartPlan | null>(null)
  const [sweepReady, setSweepReady] = useState(false)

  /** Swaps the plan's stop, target and risk for the sweep winner and redraws its levels. */
  const applySweep = (row: SweepRow) => {
    if (!plan) return
    const next = applyPlanExits(
      plan,
      { stopLossPct: row.stopPct, takeProfitPct: row.takeProfitPct, riskPct: row.riskPct },
      { equity, cash },
    )
    setPlan(next)
    onLevelsChange(next)
  }

  const parsed = parseScript(
    submitted,
    instruments.map((ins) => ins.symbol),
  )

  const analyse = () => {
    const instrument = instruments.find((ins) => ins.symbol === selected) ?? instruments[0]
    setSweepReady(false)
    if (instrument) setPlan(planFromChart(instrument, { equity, cash, holdingQty }))
  }

  return (
    <section className="scripts">
      <div className="scripts__modes" role="tablist" aria-label="Script source">
        <button
          role="tab"
          aria-selected={mode === 'chart'}
          className={mode === 'chart' ? 'mode-tab is-active' : 'mode-tab'}
          onClick={() => setMode('chart')}
        >
          Plan from chart
        </button>
        <button
          role="tab"
          aria-selected={mode === 'describe'}
          className={mode === 'describe' ? 'mode-tab is-active' : 'mode-tab'}
          onClick={() => setMode('describe')}
        >
          Describe it
        </button>
      </div>

      {mode === 'chart' ? (
        <>
          <div className="scripts__form">
            <div className="chartplan__bar">
              <div className="field chartplan__pick">
                <span>Chart to read</span>
                <InstrumentPicker
                  instruments={instruments}
                  selected={selected}
                  onSelect={(value) => {
                    onSelect(value)
                    setPlan(null)
                    setSweepReady(false)
                  }}
                />
              </div>
              <button className="submit scripts__btn" onClick={analyse}>
                Analyse chart &amp; write script
              </button>
            </div>
            <p className="scripts__note">
              Reads the visible price history — trend averages, RSI, range position and bar
              volatility — then sizes an entry, stop and target against{' '}
              {`$${Math.round(equity).toLocaleString('en-US')}`} of equity.
            </p>
          </div>

          {plan && (
            <ScriptResult
              steps={plan.steps}
              code={plan.code}
              problems={[]}
              onRun={onRun}
              onShowLevels={plan.levels.length > 0 ? () => onShowLevels(plan) : undefined}
              hideRun={sweepReady}
            >
              <div className="chartplan__head">
                <div>
                  <span className="scripts__label">
                    {plan.read.symbol} · {plan.read.bars} bars read
                  </span>
                  <h2 className="chartplan__title">{plan.headline}</h2>
                </div>
                <span className={`chartplan__bias chartplan__bias--${plan.read.bias}`}>
                  {plan.read.bias}
                </span>
              </div>

              <p className="chartplan__summary">{plan.summary}</p>

              <dl className="chartplan__read">
                <div>
                  <dt>Trend spread</dt>
                  <dd className={plan.read.trendPct >= 0 ? 'up' : 'down'}>
                    {plan.read.trendPct >= 0 ? '+' : ''}
                    {plan.read.trendPct.toFixed(2)}%
                  </dd>
                </div>
                <div>
                  <dt>RSI(14)</dt>
                  <dd>{plan.read.rsi.toFixed(1)}</dd>
                </div>
                <div>
                  <dt>Range position</dt>
                  <dd>{plan.read.rangePct.toFixed(0)}%</dd>
                </div>
                <div>
                  <dt>Bar move</dt>
                  <dd>{plan.read.atrPct.toFixed(2)}%</dd>
                </div>
                <div>
                  <dt>Support</dt>
                  <dd>{plan.read.support.toFixed(plan.read.dp)}</dd>
                </div>
                <div>
                  <dt>Resistance</dt>
                  <dd>{plan.read.resistance.toFixed(plan.read.dp)}</dd>
                </div>
              </dl>

              {plan.levels.length > 0 && (
                <div className="chartplan__levels">
                  {plan.levels.map((level) => (
                    <span key={level.tone} className={`chartplan__level tone-${level.tone}`}>
                      {level.label} {level.price.toFixed(plan.read.dp)}
                    </span>
                  ))}
                  <span className="chartplan__level">
                    {plan.qty} units · {plan.riskPct}% risk
                  </span>
                </div>
              )}

              {plan.exitsFrom === 'sweep' && (
                <p className="scripts__note">
                  Stop, target and risk now come from the selected sweep combo — the entry and the
                  read are unchanged. Levels on the chart have been redrawn to match.
                </p>
              )}

              <ul className="chartplan__notes">
                {plan.read.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>

              {(() => {
                const instrument =
                  instruments.find((ins) => ins.symbol === plan.read.symbol) ?? instruments[0]
                if (!instrument) return null
                return (
                  <>
                    <PlanBacktest plan={plan} instrument={instrument} />
                    <PlanSweep
                      plan={plan}
                      instrument={instrument}
                      instruments={instruments}
                      equity={equity}
                      cash={cash}
                      portfolio={portfolio}
                      onApply={applySweep}
                      onRun={onRun}
                      onSetupReady={setSweepReady}
                      onOpenTrades={onOpenTrades}
                      mandates={mandates}
                      sentiment={sentiment}
                    />
                  </>
                )
              })()}
            </ScriptResult>
          )}
        </>
      ) : (
        <>
          <div className="scripts__form">
            <label className="field">
              <span>Describe what should happen</span>
              <textarea
                className="text-input scripts__input"
                rows={6}
                value={description}
                spellCheck={false}
                placeholder="Close my gold position, buy 0.4 BTC at market, switch to trend following and start the bot."
                onChange={(e) => setDescription(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) setSubmitted(description)
                }}
              />
            </label>

            <div className="scripts__actions">
              <button
                className="submit scripts__btn"
                onClick={() => setSubmitted(description)}
                disabled={!description.trim()}
              >
                Generate script
              </button>
              <span className="scripts__meta">Plain English in, steps out</span>
            </div>

            <div className="scripts__samples">
              {SCRIPT_SAMPLES.map((sample) => (
                <button
                  key={sample.label}
                  className="pill"
                  onClick={() => {
                    setDescription(sample.text)
                    setSubmitted(sample.text)
                  }}
                >
                  {sample.label}
                </button>
              ))}
            </div>
          </div>

          {submitted && (
            <ScriptResult
              steps={parsed.steps}
              code={parsed.code}
              problems={parsed.problems}
              onRun={onRun}
            />
          )}
        </>
      )}
    </section>
  )
}
