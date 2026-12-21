import { useState } from 'react'
import { money } from '../format'
import type { FeedHealth } from '../feedHealth'
import type { Profile } from '../settings'

interface Props {
  profile: Profile
  feedHealth: FeedHealth
  equity: number
}

function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text)
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.appendChild(area)
  area.select()
  const copied = document.execCommand('copy')
  document.body.removeChild(area)
  return copied ? Promise.resolve() : Promise.reject(new Error('Clipboard is unavailable.'))
}

export default function HelpPanel({ profile, feedHealth, equity }: Props) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const diagnostics = [
    'RAHADESK diagnostics',
    `Version: 0.1.0`,
    `Profile: ${profile.name} (${profile.role})`,
    `Browser: ${navigator.userAgent}`,
    `Equity: ${money(equity)}`,
    `Feed: ${feedHealth.live} live, ${feedHealth.stale} stale, ${feedHealth.failed.length} errors`,
    `Crypto stream: ${feedHealth.stream.state} — ${feedHealth.stream.detail}`,
    `Stocks & energy stream: ${feedHealth.equities.state} — ${feedHealth.equities.detail}`,
    `Bridge: ${feedHealth.bridgeConfigured ? `${feedHealth.bridge.state} — ${feedHealth.bridge.detail}` : 'not configured'}`,
    ...feedHealth.failed.map((failure) => `Feed error: ${failure}`),
  ].join('\n')

  const copy = async () => {
    try {
      await copyText(diagnostics)
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }
  }

  return (
    <section className="panel help" aria-labelledby="help-title">
      <header className="panel__head">
        <h2 id="help-title">Help &amp; diagnostics</h2>
        <span className="panel__meta">Paper desk guide</span>
      </header>

      <div className="help__grid">
        <div>
          <h3>What this desk is</h3>
          <p className="hint">
            RAHADESK is a paper terminal. Fills are simulated, no KYC or withdrawal is required, and
            orders only leave the browser when you connect a broker yourself.
          </p>
        </div>
        <div>
          <h3>Reading the data</h3>
          <p className="hint">
            <strong>Live</strong> means a streaming quote. <strong>Snapshot</strong> is a delayed
            provider print. <strong>Simulated</strong> means no public quote feed reached that
            market. Chart history is labelled separately as verified bars or simulated history.
          </p>
        </div>
        <div>
          <h3>Keyboard</h3>
          <p className="hint">
            <kbd>Ctrl/Cmd K</kbd> opens the command palette. <kbd>Enter</kbd> in the quantity or
            limit field submits the ticket. <kbd>Esc</kbd> closes the palette and menus.
          </p>
        </div>
        <div>
          <h3>If something breaks</h3>
          <p className="hint">
            The error screen keeps the desk saved. Reload first; then export a backup from Paper
            account before resetting. Copy the diagnostics below when reporting a feed or render
            problem.
          </p>
        </div>
      </div>

      <div className="help__diagnostics">
        <pre>{diagnostics}</pre>
        <div className="settings__actions">
          <button className="mini-btn" type="button" onClick={() => void copy()}>
            Copy diagnostics
          </button>
          {copyState === 'copied' && <span className="settings__saved">Copied</span>}
          {copyState === 'failed' && (
            <span className="login__problem" role="status">
              Could not copy. Select the text above.
            </span>
          )}
        </div>
      </div>
    </section>
  )
}
