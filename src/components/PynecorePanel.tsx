import { useEffect, useState } from 'react'
import type { OHLCV } from '@luxalgo/vela'
import type { Instrument } from '../market'
import { money, price, signedPct } from '../format'
import {
  fetchPynecoreHealth,
  fetchPynecoreStrategies,
  runPynecoreStrategy,
  type PynecoreResult,
  type PynecoreStrategy,
} from '../pynecore'

interface Props {
  instrument: Instrument
  /** Chart bars for the selected range, when available. */
  bars?: OHLCV[]
  timeframe?: string
}

type Status = 'checking' | 'ready' | 'offline'

const MIN_BARS = 60

export default function PynecorePanel({ instrument, bars, timeframe }: Props) {
  const [status, setStatus] = useState<Status>('checking')
  const [strategies, setStrategies] = useState<PynecoreStrategy[]>([])
  const [strategyId, setStrategyId] = useState('')
  const [result, setResult] = useState<PynecoreResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [running, setRunning] = useState(false)
  const chartSeries = bars && bars.length >= MIN_BARS ? bars : undefined
  const series = chartSeries ?? instrument.historyBars
  const seriesTimeframe = chartSeries ? (timeframe ?? '1D') : '1D'
  const selected = strategies.find((strategy) => strategy.id === strategyId)

  useEffect(() => {
    setResult(null)
    setError(null)
  }, [instrument.symbol, timeframe])

  useEffect(() => {
    const controller = new AbortController()
    setStatus('checking')
    Promise.all([
      fetchPynecoreHealth(controller.signal),
      fetchPynecoreStrategies(controller.signal),
    ])
      .then(([, list]) => {
        setStrategies(list)
        setStrategyId((current) => current || list[0]?.id || '')
        setStatus('ready')
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('offline')
      })
    return () => controller.abort()
  }, [])

  const run = async () => {
    if (!selected || !series || series.length < MIN_BARS) return
    setRunning(true)
    setError(null)
    setResult(null)
    try {
      setResult(
        await runPynecoreStrategy({
          strategy: selected.id,
          symbol: instrument.symbol,
          timeframe: seriesTimeframe,
          bars: series.slice(-5000),
        }),
      )
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'PyneCore run failed')
    } finally {
      setRunning(false)
    }
  }

  return (
    <section className="card pynecore" aria-labelledby="pynecore-title">
      <header className="card__head">
        <h3 id="pynecore-title">PyneCore strategy lab</h3>
        <span className={`pynecore__status is-${status}`} aria-live="polite">
          {status === 'checking'
            ? 'Checking sidecar'
            : status === 'ready'
              ? 'Sidecar ready'
              : 'Sidecar offline'}
        </span>
      </header>

      <p className="scripts__note">
        Runs the reviewed Python strategies in the local PyneCore sidecar. The browser never
        executes Python, and the sidecar never receives broker credentials.
      </p>

      {status === 'offline' ? (
        <p className="scripts__problems">
          Start it with <code>.venv/bin/python services/pynecore/server.py</code> after
          <code> pip install -r services/pynecore/requirements.txt</code>. Set
          <code> VITE_PYNECORE_URL</code> if it is not on port 8765.
        </p>
      ) : (
        <div className="pynecore__controls">
          <label>
            <span>Strategy</span>
            <select
              value={strategyId}
              onChange={(event) => {
                setStrategyId(event.target.value)
                setResult(null)
                setError(null)
              }}
              disabled={status !== 'ready' || running}
            >
              {strategies.map((strategy) => (
                <option key={strategy.id} value={strategy.id}>
                  {strategy.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="submit backtest__btn"
            onClick={() => void run()}
            disabled={status !== 'ready' || running || !series || series.length < MIN_BARS}
          >
            {running ? 'Running…' : 'Run in PyneCore'}
          </button>
        </div>
      )}

      {status === 'ready' && (
        <p className="scripts__meta">
          {selected?.description}{' '}
          {series ? `${series.length} ${seriesTimeframe} bars` : 'No verified bars yet.'}
          {series && series.length < MIN_BARS ? ` Need at least ${MIN_BARS}.` : ''}
        </p>
      )}

      {error && <p className="scripts__problems">{error}</p>}

      {result && (
        <>
          <dl className="backtest__stats pynecore__stats">
            <div>
              <dt>Trades</dt>
              <dd>{result.metrics.trades}</dd>
            </div>
            <div>
              <dt>Win rate</dt>
              <dd>
                {result.metrics.winRatePct === null
                  ? '—'
                  : `${result.metrics.winRatePct.toFixed(1)}%`}
              </dd>
            </div>
            <div>
              <dt>Net</dt>
              <dd className={result.metrics.netProfit >= 0 ? 'is-up' : 'is-down'}>
                {money(result.metrics.netProfit)}
              </dd>
            </div>
            <div>
              <dt>Return</dt>
              <dd className={result.metrics.netProfit >= 0 ? 'is-up' : 'is-down'}>
                {result.metrics.returnPct === null ? '—' : signedPct(result.metrics.returnPct)}
              </dd>
            </div>
            <div>
              <dt>Max drawdown</dt>
              <dd>{money(result.metrics.maxDrawdown)}</dd>
            </div>
            <div>
              <dt>Profit factor</dt>
              <dd>
                {result.metrics.profitFactor === null
                  ? '—'
                  : result.metrics.profitFactor.toFixed(2)}
              </dd>
            </div>
          </dl>
          {result.trades.length > 0 ? (
            <div className="pynecore__trades-wrap">
              <table className="pynecore__trades">
                <thead>
                  <tr>
                    <th scope="col">Side</th>
                    <th scope="col">Entry</th>
                    <th scope="col">Exit</th>
                    <th scope="col">Qty</th>
                    <th scope="col">P&amp;L</th>
                  </tr>
                </thead>
                <tbody>
                  {result.trades.slice(0, 8).map((trade, index) => (
                    <tr key={`${trade.entryTime}-${index}`}>
                      <td>{trade.side}</td>
                      <td>{price(trade.entryPrice, instrument.dp)}</td>
                      <td>{price(trade.exitPrice, instrument.dp)}</td>
                      <td>{trade.qty.toFixed(4)}</td>
                      <td className={trade.profit >= 0 ? 'is-up' : 'is-down'}>
                        {money(trade.profit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {result.trades.length > 8 && (
                <p className="scripts__meta">
                  Showing the first 8 of {result.trades.length} trades.
                </p>
              )}
            </div>
          ) : (
            <p className="scripts__meta">No closed trades for this strategy and window.</p>
          )}
        </>
      )}
    </section>
  )
}
