import { clockTime } from '../format'
import type { FeedHealth } from '../feedHealth'
import type { StreamState } from '../quoteStream'

const STATE_LABEL: Record<StreamState, string> = {
  idle: 'Idle',
  connecting: 'Connecting',
  live: 'Live',
  closed: 'Retrying',
  error: 'Error',
}

function stateClass(state: StreamState): string {
  if (state === 'live') return 'is-live'
  if (state === 'error') return 'is-error'
  if (state === 'connecting' || state === 'closed') return 'is-warn'
  return ''
}

export default function FeedHealthPanel({
  health,
  onRefresh,
}: {
  health: FeedHealth
  onRefresh?: () => void
}) {
  const healthy = health.live > 0 && health.failed.length === 0 && health.stale === 0
  return (
    <section className="panel feedhealth">
      <header className="panel__head">
        <h2>Feed health</h2>
        <div className="panel__head-actions">
          <span className={`status ${healthy ? 'status--on' : 'status--warn'}`}>
            <i aria-hidden="true" />
            {healthy ? 'Tape healthy' : 'Attention needed'}
          </span>
          {onRefresh && (
            <button className="mini-btn" type="button" onClick={onRefresh}>
              Refresh now
            </button>
          )}
        </div>
      </header>

      <div className="feedhealth__grid">
        <div>
          <span>Last pull</span>
          <strong>{health.at > 0 ? clockTime(health.at) : '—'}</strong>
        </div>
        <div>
          <span>Live quotes</span>
          <strong>{health.live}</strong>
        </div>
        <div>
          <span>Stale quotes</span>
          <strong className={health.stale > 0 ? 'down' : ''}>{health.stale}</strong>
        </div>
        <div>
          <span>Feed errors</span>
          <strong className={health.failed.length > 0 ? 'down' : ''}>{health.failed.length}</strong>
        </div>
      </div>

      <div className="feedhealth__streams">
        <div className="feedhealth__row">
          <span className="feedhealth__name">Crypto stream</span>
          <span className={`feedhealth__state ${stateClass(health.stream.state)}`}>
            {STATE_LABEL[health.stream.state]}
          </span>
          <span className="feedhealth__detail">{health.stream.detail}</span>
        </div>
        <div className="feedhealth__row">
          <span className="feedhealth__name">Stocks & energy</span>
          <span className={`feedhealth__state ${stateClass(health.equities.state)}`}>
            {STATE_LABEL[health.equities.state]}
          </span>
          <span className="feedhealth__detail">{health.equities.detail}</span>
        </div>
        {health.bridgeConfigured && (
          <div className="feedhealth__row">
            <span className="feedhealth__name">Your bridge</span>
            <span className={`feedhealth__state ${stateClass(health.bridge.state)}`}>
              {STATE_LABEL[health.bridge.state]}
            </span>
            <span className="feedhealth__detail">{health.bridge.detail}</span>
          </div>
        )}
      </div>

      {health.sources.length > 0 && (
        <ul className="feedhealth__list">
          {health.sources.map((source) => (
            <li key={source.name}>
              <span className="up">{source.name}</span>
              <span>{source.detail}</span>
              {source.at ? <span className="feedhealth__at">{clockTime(source.at)}</span> : null}
            </li>
          ))}
        </ul>
      )}

      {health.failed.length > 0 && (
        <ul className="feedhealth__list feedhealth__list--error">
          {health.failed.map((failure) => (
            <li key={failure}>
              <span className="down">Feed error</span>
              <span>{failure}</span>
            </li>
          ))}
        </ul>
      )}

      <p className="hint">
        US stocks use the NYSE directory and Nasdaq's public snapshot screener, with the Yahoo
        pricing socket pushing stock and energy prints; Coinbase and Kraken cover USD crypto pairs.
        Yahoo covers FX snapshots. Stale quotes use the provider's print time when it is available,
        so a delayed snapshot is counted even when the browser fetched it just now. Any market
        without a provider stays simulated until your bridge publishes it. The badge in the top bar
        reflects the same state.
      </p>
    </section>
  )
}
