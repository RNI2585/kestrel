import { useState } from 'react'
import { clockTime, money, signedMoney } from '../format'
import type { CashFlow, Portfolio } from '../trade'

interface Props {
  portfolio: Portfolio
  equity: number
  unrealized: number
  flows: CashFlow[]
  /** Reset, backup and restore live on the settings screen, not here. */
  onOpenSettings: () => void
  /** Positive adds paper capital, negative withdraws it. Returns an error, or null. */
  onAdjust: (amount: number) => string | null
}

export default function AccountPanel({
  portfolio,
  equity,
  unrealized,
  flows,
  onOpenSettings,
  onAdjust,
}: Props) {
  const [amount, setAmount] = useState('')
  const [error, setError] = useState<string | null>(null)
  const pnl = equity - portfolio.deposited
  const pnlPct = portfolio.deposited > 0 ? (pnl / portfolio.deposited) * 100 : 0

  const move = (sign: 1 | -1) => {
    const value = Number(amount)
    if (!Number.isFinite(value) || value <= 0) {
      setError('Enter an amount above zero.')
      return
    }
    const problem = onAdjust(sign * value)
    if (problem) {
      setError(problem)
      return
    }
    setError(null)
    setAmount('')
  }

  return (
    <section className="panel">
      <header className="panel__head">
        <h2>Account</h2>
        <div className="panel__tools">
          <button className="link-btn" onClick={onOpenSettings}>
            Manage
          </button>
        </div>
      </header>

      <div className="equity">
        <span className="equity__label">Equity</span>
        <strong className="equity__value">{money(equity)}</strong>
        <span className={`equity__delta ${pnl >= 0 ? 'up' : 'down'}`}>
          {pnl >= 0 ? '+' : '−'}
          {money(Math.abs(pnl))} · {pnlPct >= 0 ? '+' : '−'}
          {Math.abs(pnlPct).toFixed(2)}% since open
        </span>
      </div>

      <dl className="kv">
        <div>
          <dt>Cash</dt>
          <dd>{money(portfolio.cash)}</dd>
        </div>
        <div>
          <dt>Positions</dt>
          <dd>{money(equity - portfolio.cash)}</dd>
        </div>
        <div>
          <dt>Unrealised</dt>
          <dd className={unrealized >= 0 ? 'up' : 'down'}>
            {unrealized >= 0 ? '+' : '−'}
            {money(Math.abs(unrealized))}
          </dd>
        </div>
        <div>
          <dt>Realised</dt>
          <dd className={portfolio.realized >= 0 ? 'up' : 'down'}>
            {portfolio.realized >= 0 ? '+' : '−'}
            {money(Math.abs(portfolio.realized))}
          </dd>
        </div>
      </dl>

      <div className="account__adjust">
        <label className="field">
          <span>Paper capital</span>
          <input
            inputMode="decimal"
            value={amount}
            placeholder="0.00"
            onChange={(event) => {
              setAmount(event.target.value)
              setError(null)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') move(1)
            }}
          />
        </label>
        <button className="mini-btn" onClick={() => move(1)}>
          Deposit
        </button>
        <button className="mini-btn" onClick={() => move(-1)}>
          Withdraw
        </button>
      </div>
      {error && <p className="recon__error">{error}</p>}
      {flows.length > 0 && (
        <div className="account__flows">
          <div className="account__flows-head">
            <span>Capital flows</span>
            <span>{flows.length} logged</span>
          </div>
          <ul>
            {flows
              .slice(-4)
              .reverse()
              .map((flow) => (
                <li key={flow.id}>
                  <span className="account__flow-time">{clockTime(flow.ts)}</span>
                  <span className={flow.amount >= 0 ? 'up' : 'down'}>
                    {signedMoney(flow.amount)}
                  </span>
                </li>
              ))}
          </ul>
        </div>
      )}
      <p className="hint">
        Deposits raise cash and the deposited baseline together. Withdrawals return capital you
        deposited, not trading profits. Flows are saved with the desk and included in backups.
      </p>
    </section>
  )
}
