import { useState } from 'react'
import type { StoredState } from '../storage'
import {
  generateSyncKey,
  loadDeskSync,
  pullDeskSync,
  pushDeskSync,
  saveDeskSync,
  testDeskSync,
  type DeskSyncConfig,
} from '../deskSync'

interface Props {
  state: StoredState
  onApply: (state: StoredState) => boolean
  onNotice?: (message: string) => void
}

function when(ts?: number): string {
  return ts ? new Date(ts).toLocaleString() : 'never'
}

export default function DeskSyncPanel({ state, onApply, onNotice }: Props) {
  const [config, setConfig] = useState<DeskSyncConfig>(loadDeskSync)
  const [busy, setBusy] = useState<'test' | 'push' | 'pull' | null>(null)
  const [status, setStatus] = useState('')
  const [statusTone, setStatusTone] = useState<'ok' | 'error'>('ok')

  const report = (message: string, ok = true) => {
    setStatus(message)
    setStatusTone(ok ? 'ok' : 'error')
  }

  const update = (patch: Partial<DeskSyncConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }))
    setStatus('')
  }

  const persist = (next = config): boolean => {
    const saved = saveDeskSync(next)
    if (!saved) report('This browser refused to save the sync settings.', false)
    return saved
  }

  const run = async (kind: 'test' | 'push' | 'pull') => {
    if (!persist()) return
    setBusy(kind)
    setStatus('')
    try {
      if (kind === 'test') {
        const result = await testDeskSync(config)
        report(result.ok ? result.message : result.error, result.ok)
        return
      }
      if (kind === 'push') {
        const result = await pushDeskSync(config, state)
        if (result.ok) {
          const next = { ...config, lastPushedAt: Date.now() }
          setConfig(next)
          saveDeskSync(next)
          report(result.message)
          onNotice?.(result.message)
        } else {
          report(result.error, false)
        }
        return
      }
      if (!window.confirm('Replace this browser desk with the snapshot stored for this key?')) {
        return
      }
      const result = await pullDeskSync(config)
      if (!result.ok) {
        report(result.error, false)
        return
      }
      if (!onApply(result.value)) {
        report('Reconcile pending broker orders before pulling a snapshot.', false)
        return
      }
      const next = { ...config, lastPulledAt: Date.now() }
      setConfig(next)
      saveDeskSync(next)
      report(result.message)
      onNotice?.(result.message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="panel settings__sync">
      <header className="panel__head">
        <div>
          <span className="kicker">Optional server sync</span>
          <h2>Keep this desk on another device</h2>
        </div>
        <span className="panel__meta">{config.auto ? 'auto-sync on' : 'manual'}</span>
      </header>
      <p className="hint">
        The local browser remains the source of truth. A snapshot contains the paper account, fills,
        bot settings and broker connections without broker keys. The snapshot is stored as JSON on
        the sync service, so use a service you trust. Anyone with the sync key can read and replace
        it, so keep it private.
      </p>
      <div className="settings__sync-fields">
        <label>
          <span>Sync endpoint</span>
          <input
            type="url"
            value={config.url}
            placeholder="https://kestrel.example.com/api/billing/state"
            onChange={(event) => update({ url: event.target.value })}
          />
        </label>
        <label>
          <span>Sync key</span>
          <div className="settings__sync-key">
            <input
              type="password"
              value={config.key}
              autoComplete="off"
              placeholder="At least 16 characters"
              onChange={(event) => update({ key: event.target.value })}
            />
            <button
              type="button"
              className="mini-btn"
              onClick={() => update({ key: generateSyncKey() })}
            >
              Generate
            </button>
          </div>
        </label>
      </div>
      <label className="settings__sync-check">
        <input
          type="checkbox"
          checked={config.auto}
          onChange={(event) => update({ auto: event.target.checked })}
        />
        <span>Push a snapshot every 30 seconds while this tab is visible</span>
      </label>
      <div className="settings__sync-actions">
        <button
          type="button"
          className="mini-btn"
          disabled={busy !== null}
          onClick={() => void run('test')}
        >
          {busy === 'test' ? 'Testing…' : 'Test endpoint'}
        </button>
        <button
          type="button"
          className="mini-btn"
          disabled={busy !== null}
          onClick={() => void run('push')}
        >
          {busy === 'push' ? 'Pushing…' : 'Push now'}
        </button>
        <button
          type="button"
          className="mini-btn"
          disabled={busy !== null}
          onClick={() => void run('pull')}
        >
          {busy === 'pull' ? 'Pulling…' : 'Pull now'}
        </button>
        <button
          type="button"
          className="mini-btn"
          disabled={busy !== null}
          onClick={() => {
            if (persist()) report('Saved sync settings.')
          }}
        >
          Save settings
        </button>
      </div>
      <p className="hint">
        Last push {when(config.lastPushedAt)} · last pull {when(config.lastPulledAt)}
      </p>
      {status && (
        <p
          className={`settings__sync-status ${statusTone === 'error' ? 'is-error' : ''}`}
          role="status"
        >
          {status}
        </p>
      )}
    </section>
  )
}
