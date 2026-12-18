import { money, signedPct } from '../format'

export interface PositionRow {
  key: string
  label: string
  detail: string
  value: number
  pnlPct: number
  tone?: 'long' | 'short' | 'option'
  symbol: string
}

interface Props {
  rows: PositionRow[]
  onSelect: (symbol: string) => void
  onClose?: (row: PositionRow) => void
  onCloseAll?: () => void
}

export default function Positions({ rows, onSelect, onClose, onCloseAll }: Props) {
  return (
    <section className="panel">
      <header className="panel__head">
        <h2>Positions</h2>
        <div className="panel__head-actions">
          <span className="panel__meta">{rows.length ? `${rows.length} open` : 'None open'}</span>
          {onCloseAll && rows.length > 0 && (
            <button
              className="mini-btn mini-btn--quiet"
              type="button"
              onClick={onCloseAll}
              aria-label="Close all positions"
            >
              Close all
            </button>
          )}
        </div>
      </header>

      {rows.length === 0 ? (
        <p className="empty">
          Open a spot long, spot short, call or put from the order ticket, or let the bot take its
          first trade.
        </p>
      ) : (
        <ul className="positions">
          {rows.map((row) => (
            <li key={row.key} className="positions__item">
              <button className="positions__row" onClick={() => onSelect(row.symbol)}>
                <span className="positions__sym">
                  {row.label}
                  <span className={`positions__units positions__units--${row.tone ?? 'long'}`}>
                    {row.detail}
                  </span>
                </span>
                <span className="positions__value">
                  {row.tone === 'short' || row.value < 0 ? '−' : ''}
                  {money(Math.abs(row.value))}
                </span>
                <span className={`positions__pct ${row.pnlPct >= 0 ? 'up' : 'down'}`}>
                  {signedPct(row.pnlPct)}
                </span>
              </button>
              {onClose && (
                <button
                  className="positions__close"
                  onClick={() => onClose(row)}
                  aria-label={`Close ${row.label}`}
                >
                  Close
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
