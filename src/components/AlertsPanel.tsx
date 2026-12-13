import { useEffect, useMemo, useState } from 'react'
import type { Instrument } from '../market'
import { clockTime, price as fmtPrice } from '../format'
import { alertDistance, type AlertDirection, type PriceAlert } from '../alerts'

interface Props {
  instruments: Instrument[]
  selected: string
  alerts: PriceAlert[]
  onCreate: (symbol: string, direction: AlertDirection, price: number, note?: string) => void
  onUpdate: (id: string, patch: { direction: AlertDirection; price: number; note?: string }) => void
  onSnooze: (id: string, until: number) => void
  onResume: (id: string) => void
  onRearm: (id: string) => void
  onRemove: (id: string) => void
  onClearTriggered: () => void
}

const SNOOZE_MS = 60 * 60_000

function permissionNow(): string {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission
}

function gapLabel(alert: PriceAlert, price: number | undefined): string | null {
  if (alert.triggeredAt || price === undefined) return null
  const gap = alertDistance(alert, price)
  if (gap === null) return null
  return `${Math.abs(gap).toFixed(2)}% ${gap >= 0 ? 'away' : 'through'}`
}

/** Arms a level on any listed market and shows what has already fired. */
export default function AlertsPanel({
  instruments,
  selected,
  alerts,
  onCreate,
  onUpdate,
  onSnooze,
  onResume,
  onRearm,
  onRemove,
  onClearTriggered,
}: Props) {
  const [symbol, setSymbol] = useState(selected)
  const [direction, setDirection] = useState<AlertDirection>('above')
  const [value, setValue] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [permission, setPermission] = useState(permissionNow)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDirection, setEditDirection] = useState<AlertDirection>('above')
  const [editValue, setEditValue] = useState('')
  const [editNote, setEditNote] = useState('')
  const [editError, setEditError] = useState<string | null>(null)

  useEffect(() => setSymbol(selected), [selected])

  const current = instruments.find((ins) => ins.symbol === symbol) ?? instruments[0]
  const armed = alerts.filter((alert) => !alert.triggeredAt).length
  const now = Date.now()

  const latestHit = useMemo(() => {
    let hit: PriceAlert | null = null
    for (const alert of alerts) {
      if (alert.triggeredAt && (!hit?.triggeredAt || alert.triggeredAt > hit.triggeredAt)) hit = alert
    }
    return hit
  }, [alerts])

  const arm = () => {
    const price = Number(value)
    if (!Number.isFinite(price) || price <= 0) {
      setError('Enter a price above zero.')
      return
    }
    onCreate(symbol, direction, price, note.trim() || undefined)
    setError(null)
    setValue('')
    setNote('')
  }

  const startEdit = (alert: PriceAlert) => {
    setEditingId(alert.id)
    setEditDirection(alert.direction)
    setEditValue(String(alert.price))
    setEditNote(alert.note ?? '')
    setEditError(null)
  }

  const saveEdit = (alert: PriceAlert) => {
    const price = Number(editValue)
    if (!Number.isFinite(price) || price <= 0) {
      setEditError('Enter a price above zero.')
      return
    }
    onUpdate(alert.id, {
      direction: editDirection,
      price,
      note: editNote.trim() || undefined,
    })
    setEditingId(null)
    setEditError(null)
  }

  const askPermission = async () => {
    if (typeof Notification === 'undefined') return
    try {
      setPermission(await Notification.requestPermission())
    } catch {
      setPermission('denied')
    }
  }

  return (
    <section className="card alerts">
      <header className="card__head">
        <h3>Price alerts</h3>
        <span className="panel__meta">
          {armed} armed · {alerts.length} total
        </span>
      </header>
      <p className="hint">
        Watch a level without opening a position. A hit lands in the desk log; browser
        notifications are optional. Snooze a level before news, or re-arm a hit to watch it again.
      </p>

      {latestHit?.triggeredAt ? (
        <p className="sr-only" role="status" aria-live="polite">
          {latestHit.symbol} crossed {latestHit.direction} {fmtPrice(latestHit.price)} at{' '}
          {clockTime(latestHit.triggeredAt)}.
        </p>
      ) : null}

      <div className="alerts__form">
        <label className="field">
          <span>Market</span>
          <select value={symbol} onChange={(event) => setSymbol(event.target.value)}>
            {instruments.map((ins) => (
              <option key={ins.symbol} value={ins.symbol}>
                {ins.symbol} · {ins.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Direction</span>
          <select
            value={direction}
            onChange={(event) => setDirection(event.target.value as AlertDirection)}
          >
            <option value="above">Crosses above</option>
            <option value="below">Crosses below</option>
          </select>
        </label>
        <label className="field">
          <span>Price</span>
          <input
            inputMode="decimal"
            value={value}
            placeholder={current ? fmtPrice(current.price, current.dp) : '0.00'}
            onChange={(event) => {
              setValue(event.target.value)
              setError(null)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') arm()
            }}
          />
        </label>
        <label className="field alerts__note-field">
          <span>Note</span>
          <input
            value={note}
            maxLength={120}
            placeholder="Optional"
            onChange={(event) => setNote(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') arm()
            }}
          />
        </label>
        <button className="submit alerts__add" onClick={arm}>
          Arm alert
        </button>
      </div>

      {error && <p className="recon__error">{error}</p>}

      {permission === 'default' && (
        <button className="link-btn alerts__permission" onClick={() => void askPermission()}>
          Enable browser notifications
        </button>
      )}

      {alerts.length === 0 ? (
        <p className="empty">
          No alerts armed. Pick a market and a level above or below the current price.
        </p>
      ) : (
        <ul className="alerts__list">
          {alerts.map((alert) => {
            const ins = instruments.find((item) => item.symbol === alert.symbol)
            const snoozed = Boolean(alert.snoozedUntil && alert.snoozedUntil > now)
            const gap = gapLabel(alert, ins?.price)
            const state = alert.triggeredAt
              ? `hit ${clockTime(alert.triggeredAt)}`
              : snoozed
                ? `snoozed ${Math.max(1, Math.round((alert.snoozedUntil! - now) / 60_000))}m`
                : 'armed'

            if (editingId === alert.id) {
              return (
                <li key={alert.id} className="alerts__row is-editing">
                  <span className="alerts__sym">{alert.symbol}</span>
                  <select
                    aria-label={`Edit direction for ${alert.symbol}`}
                    value={editDirection}
                    onChange={(event) => setEditDirection(event.target.value as AlertDirection)}
                  >
                    <option value="above">Crosses above</option>
                    <option value="below">Crosses below</option>
                  </select>
                  <input
                    aria-label={`Edit price for ${alert.symbol}`}
                    inputMode="decimal"
                    value={editValue}
                    onChange={(event) => {
                      setEditValue(event.target.value)
                      setEditError(null)
                    }}
                  />
                  <input
                    aria-label={`Edit note for ${alert.symbol}`}
                    value={editNote}
                    maxLength={120}
                    placeholder="Note"
                    onChange={(event) => setEditNote(event.target.value)}
                  />
                  <div className="alerts__actions">
                    <button className="mini-btn" onClick={() => saveEdit(alert)}>
                      Save
                    </button>
                    <button className="link-btn" onClick={() => setEditingId(null)}>
                      Cancel
                    </button>
                  </div>
                  {editError && <p className="recon__error alerts__row-error">{editError}</p>}
                </li>
              )
            }

            return (
              <li
                key={alert.id}
                className={`alerts__row${alert.triggeredAt ? ' is-hit' : ''}${snoozed ? ' is-snoozed' : ''}`}
              >
                <span className="alerts__sym">{alert.symbol}</span>
                <span className={`alerts__dir ${alert.direction === 'above' ? 'up' : 'down'}`}>
                  {alert.direction === 'above' ? '▲ above' : '▼ below'}
                </span>
                <span className="alerts__price">{fmtPrice(alert.price, ins?.dp ?? 2)}</span>
                <span className="alerts__now">
                  {ins ? `now ${fmtPrice(ins.price, ins.dp)}` : 'no quote'}
                </span>
                {gap ? <span className="alerts__gap">{gap}</span> : null}
                <span className={`alerts__state${snoozed ? ' is-snoozed' : ''}`}>{state}</span>
                <div className="alerts__actions">
                  {alert.triggeredAt ? (
                    <button className="link-btn" onClick={() => onRearm(alert.id)}>
                      Re-arm
                    </button>
                  ) : snoozed ? (
                    <button className="link-btn" onClick={() => onResume(alert.id)}>
                      Resume
                    </button>
                  ) : (
                    <button
                      className="link-btn"
                      onClick={() => onSnooze(alert.id, Date.now() + SNOOZE_MS)}
                    >
                      Snooze 1h
                    </button>
                  )}
                  <button className="link-btn" onClick={() => startEdit(alert)}>
                    Edit
                  </button>
                  <button className="link-btn" onClick={() => onRemove(alert.id)}>
                    Remove
                  </button>
                </div>
                {alert.note ? <span className="alerts__note">{alert.note}</span> : null}
              </li>
            )
          })}
        </ul>
      )}

      {alerts.some((alert) => alert.triggeredAt) && (
        <button className="link-btn alerts__clear" onClick={onClearTriggered}>
          Clear triggered
        </button>
      )}
    </section>
  )
}
