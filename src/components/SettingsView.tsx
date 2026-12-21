import { useState, type ReactNode } from 'react'
import { money } from '../format'
import { clampLimits, type RiskLimits } from '../risk'
import { clampMandates, DEFAULT_AGENT_MANDATES, type AgentMandates } from '../mandates'
import { BETA_ACCESS } from '../plans'
import type { Profile, Settings } from '../settings'
import FeedHealthPanel from './FeedHealthPanel'
import HelpPanel from './HelpPanel'
import PlansPanel from './PlansPanel'
import BillingPanel from './BillingPanel'
import type { FeedHealth } from '../feedHealth'
import type { BillingCycle, BillingState, PaidPlanId } from '../billing'

/** One input per governor limit, in the order they matter. */
const RISK_FIELDS: {
  key: keyof RiskLimits
  label: string
  unit: string
  min: number
  max: number
  step: number
}[] = [
  { key: 'maxDailyLossPct', label: 'Daily loss limit', unit: '%', min: 0.1, max: 50, step: 0.1 },
  { key: 'maxExposurePct', label: 'Max exposure', unit: '%', min: 5, max: 500, step: 5 },
  {
    key: 'maxClassExposurePct',
    label: 'Max exposure per asset class',
    unit: '%',
    min: 5,
    max: 100,
    step: 5,
  },
  { key: 'maxPositions', label: 'Max open positions', unit: '', min: 1, max: 50, step: 1 },
  { key: 'maxTradesPerDay', label: 'Max entries a day', unit: '', min: 1, max: 500, step: 1 },
  {
    key: 'maxConsecutiveLosses',
    label: 'Pause after losers in a row',
    unit: '',
    min: 1,
    max: 50,
    step: 1,
  },
  { key: 'graduationTrades', label: 'Graduation bar', unit: ' closed', min: 1, max: 200, step: 1 },
  { key: 'maxQuoteAgeSec', label: 'Max quote age', unit: 's', min: 15, max: 3600, step: 15 },
]

const MANDATE_FIELDS: {
  key: keyof AgentMandates
  label: string
  unit: string
  min: number
  max: number
  step: number
}[] = [
  { key: 'atlasRangePct', label: 'ATLAS range warning', unit: '%', min: 1, max: 100, step: 1 },
  {
    key: 'atlasTrendRangePct',
    label: 'ATLAS trend range allowance',
    unit: '%',
    min: 1,
    max: 150,
    step: 1,
  },
  { key: 'voltMinRr', label: 'VOLT minimum R:R', unit: ':1', min: 0.5, max: 10, step: 0.1 },
  {
    key: 'voltMinStopPct',
    label: 'VOLT minimum stop distance',
    unit: '%',
    min: 0.01,
    max: 10,
    step: 0.01,
  },
  {
    key: 'deltaMaxRiskPct',
    label: 'DELTA max model risk',
    unit: '%',
    min: 0.1,
    max: 20,
    step: 0.1,
  },
  {
    key: 'deltaMaxTradeLossPct',
    label: 'DELTA max loss per trade',
    unit: '%',
    min: 0.1,
    max: 20,
    step: 0.1,
  },
  {
    key: 'deltaMaxPositionPct',
    label: 'DELTA max one-position exposure',
    unit: '%',
    min: 1,
    max: 100,
    step: 1,
  },
  {
    key: 'taurusMaxDayMovePct',
    label: 'TAURUS late-entry move',
    unit: '%',
    min: 0.5,
    max: 50,
    step: 0.5,
  },
  {
    key: 'taurusTrendMinRangePct',
    label: 'TAURUS trend continuation range',
    unit: '%',
    min: 50,
    max: 100,
    step: 1,
  },
  {
    key: 'taurusRangeEdgePct',
    label: 'TAURUS range-edge warning',
    unit: '%',
    min: 50,
    max: 100,
    step: 1,
  },
  {
    key: 'sentimentThreshold',
    label: 'TAURUS news threshold',
    unit: 'score',
    min: 0,
    max: 1,
    step: 0.05,
  },
]

interface Props {
  profile: Profile
  settings: Settings
  onChangeSettings: (patch: Partial<Settings>) => void
  onSaveProfile: (profile: Profile) => void
  onChangePassword?: (currentPassword: string, newPassword: string) => Promise<void>
  onSignOut: () => void
  onExport: () => void
  onImport: (file: File) => void
  onReset: () => void
  equity: number
  startingCash: number
  feedHealth: FeedHealth
  onRefreshFeed?: () => void
  billing: BillingState
  billingNotice?: string
  onCheckout: (plan: PaidPlanId, cycle: BillingCycle) => Promise<string | void>
  onActivateMock: (plan: PaidPlanId, cycle: BillingCycle) => void
  onCancelBilling: () => void
  /** Optional server-sync controls, rendered beside the local backup tools. */
  syncPanel?: ReactNode
}

export default function SettingsView({
  profile,
  settings,
  onChangeSettings,
  onSaveProfile,
  onChangePassword,
  onSignOut,
  onExport,
  onImport,
  onReset,
  equity,
  startingCash,
  feedHealth,
  onRefreshFeed,
  billing,
  billingNotice,
  onCheckout,
  onActivateMock,
  onCancelBilling,
  syncPanel,
}: Props) {
  const [name, setName] = useState(profile.name)
  const [email, setEmail] = useState(profile.email)
  const [saved, setSaved] = useState(false)
  const [saveProblem, setSaveProblem] = useState('')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordBusy, setPasswordBusy] = useState(false)
  const [passwordProblem, setPasswordProblem] = useState('')
  const [passwordSaved, setPasswordSaved] = useState(false)
  const localPassword = profile.provider === 'password'
  const dirty = name.trim() !== profile.name || email.trim() !== profile.email
  const since = new Date(profile.since).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
  const provider =
    profile.provider === 'password'
      ? 'Local password'
      : profile.provider === 'google'
        ? 'Google profile'
        : profile.provider === 'apple'
          ? 'Apple profile'
          : profile.provider === 'github'
            ? 'GitHub profile'
            : 'Local profile'
  const access = profile.role === 'admin' ? 'Admin' : 'Trader'

  return (
    <div className="view">
      <div className="view__head">
        <div>
          <h1 className="view__title">Settings</h1>
          <p className="view__sub">
            Your profile, how the bot hands over trades, and this account.
          </p>
        </div>
        <span className="view__meta">{money(equity)} paper equity</span>
      </div>

      <details className="settings__fold">
        <summary>
          <span>Plans &amp; access</span>
          <span>{BETA_ACCESS.label}</span>
        </summary>
        <PlansPanel />
      </details>

      <details className="settings__fold">
        <summary>
          <span>Billing</span>
          <span>
            {billing.plan} · {billing.status}
          </span>
        </summary>
        <BillingPanel
          billing={billing}
          notice={billingNotice}
          onCheckout={onCheckout}
          onActivateMock={onActivateMock}
          onCancel={onCancelBilling}
        />
      </details>

      <div className="settings">
        <section className="panel">
          <header className="panel__head">
            <h2>Profile</h2>
            <span className="panel__meta">
              {access} · {provider} · Since {since}
            </span>
          </header>

          <label className="field">
            <span>Display name</span>
            <input
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                setSaved(false)
                setSaveProblem('')
              }}
              maxLength={40}
            />
          </label>
          <label className="field">
            <span>Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value)
                setSaved(false)
                setSaveProblem('')
              }}
              placeholder="Optional"
              maxLength={120}
              disabled={localPassword}
            />
          </label>
          <div className="settings__actions">
            <button
              className="mini-btn"
              disabled={!dirty || !name.trim()}
              onClick={() => {
                try {
                  const nextName = name.trim()
                  const nextEmail = email.trim().toLowerCase()
                  onSaveProfile({ ...profile, name: nextName, email: nextEmail })
                  setName(nextName)
                  setEmail(nextEmail)
                  setSaved(true)
                  setSaveProblem('')
                } catch (error) {
                  setSaveProblem(
                    error instanceof Error ? error.message : 'Could not save this profile.',
                  )
                }
              }}
            >
              Save profile
            </button>
            {saved && !dirty && <span className="settings__saved">Saved</span>}
          </div>
          {saveProblem && (
            <p className="login__problem" role="alert">
              {saveProblem}
            </p>
          )}
          <p className="hint">
            {localPassword
              ? 'This name is saved to your local account. The sign-in email and password stay in this browser.'
              : 'The profile is a name tag stored in this browser. Signing out clears the profile, not the paper account.'}
          </p>
          {localPassword && onChangePassword && (
            <div className="settings__password">
              <h3>Change password</h3>
              <label className="field field--tight">
                <span>Current password</span>
                <input
                  type="password"
                  value={currentPassword}
                  autoComplete="current-password"
                  maxLength={200}
                  onChange={(event) => {
                    setCurrentPassword(event.target.value)
                    setPasswordProblem('')
                    setPasswordSaved(false)
                  }}
                />
              </label>
              <label className="field field--tight">
                <span>New password</span>
                <input
                  type="password"
                  value={newPassword}
                  autoComplete="new-password"
                  maxLength={200}
                  onChange={(event) => {
                    setNewPassword(event.target.value)
                    setPasswordProblem('')
                    setPasswordSaved(false)
                  }}
                />
              </label>
              <label className="field field--tight">
                <span>Confirm new password</span>
                <input
                  type="password"
                  value={confirmPassword}
                  autoComplete="new-password"
                  maxLength={200}
                  onChange={(event) => {
                    setConfirmPassword(event.target.value)
                    setPasswordProblem('')
                    setPasswordSaved(false)
                  }}
                />
              </label>
              <div className="settings__actions">
                <button
                  className="mini-btn"
                  disabled={
                    passwordBusy ||
                    !currentPassword ||
                    newPassword.length < 8 ||
                    newPassword !== confirmPassword
                  }
                  onClick={async () => {
                    setPasswordProblem('')
                    setPasswordSaved(false)
                    if (newPassword.length < 8) {
                      setPasswordProblem('Use at least 8 characters for the new password.')
                      return
                    }
                    if (newPassword !== confirmPassword) {
                      setPasswordProblem('The new passwords do not match.')
                      return
                    }
                    setPasswordBusy(true)
                    try {
                      await onChangePassword(currentPassword, newPassword)
                      setCurrentPassword('')
                      setNewPassword('')
                      setConfirmPassword('')
                      setPasswordSaved(true)
                    } catch (error) {
                      setPasswordProblem(
                        error instanceof Error ? error.message : 'Could not change the password.',
                      )
                    } finally {
                      setPasswordBusy(false)
                    }
                  }}
                >
                  {passwordBusy ? 'Updating…' : 'Update password'}
                </button>
                {passwordSaved && <span className="settings__saved">Password updated</span>}
              </div>
              {passwordProblem && (
                <p className="login__problem" role="alert">
                  {passwordProblem}
                </p>
              )}
              <p className="hint">
                Your recovery code still works after a password change. Use it if you forget the new
                password.
              </p>
            </div>
          )}
          <button className="mini-btn mini-btn--quiet settings__signout" onClick={onSignOut}>
            Sign out
          </button>
        </section>

        <section className="panel">
          <header className="panel__head">
            <h2>Trade approval</h2>
            <span className={`status ${settings.requireApproval ? 'status--on' : ''}`}>
              <i aria-hidden="true" />
              {settings.requireApproval ? 'You approve' : 'Auto-execute'}
            </span>
          </header>

          <label className="check settings__check">
            <input
              type="checkbox"
              checked={settings.requireApproval}
              onChange={(e) => onChangeSettings({ requireApproval: e.target.checked })}
            />
            <span>Ask me before the bot trades</span>
          </label>
          <p className="hint">
            {settings.requireApproval
              ? 'Signals arrive as proposals in Current trades. Nothing reaches the ledger, or a broker, until you approve it.'
              : 'The bot books its trades as soon as a signal fires, with no approval step.'}
          </p>

          <label className="slider">
            <span className="slider__row">
              <span>Retire a setup after price moves</span>
              <span className="slider__value">{settings.maxDriftPct.toFixed(1)}%</span>
            </span>
            <input
              type="range"
              min={0.1}
              max={2}
              step={0.1}
              value={settings.maxDriftPct}
              disabled={!settings.requireApproval}
              onChange={(e) => onChangeSettings({ maxDriftPct: Number(e.target.value) })}
            />
          </label>
          <p className="hint">
            Approving a proposal whose price has drifted further than this is refused, so a stale
            signal is never filled at a worse price.
          </p>
        </section>

        <details className="settings__fold settings__fold--wide">
          <summary>
            <span>Agent &amp; risk thresholds</span>
            <span>Advanced</span>
          </summary>
          <div className="settings__advanced">
            <section className="panel">
              <header className="panel__head">
                <h2>Agent mandates</h2>
                <span className="panel__meta">Five-agent review</span>
              </header>
              <p className="hint">
                These thresholds drive the desk’s written opinions. They do not replace the risk
                governor; they change when an agent approves, revises or rejects a setup.
              </p>
              <div className="settings__risk">
                {MANDATE_FIELDS.map((field) => (
                  <label className="field field--tight" key={field.key}>
                    <span>
                      {field.label}
                      {field.unit && <em className="field__unit">{field.unit}</em>}
                    </span>
                    <input
                      type="number"
                      min={field.min}
                      max={field.max}
                      step={field.step}
                      value={settings.mandates[field.key]}
                      onChange={(e) =>
                        onChangeSettings({
                          mandates: clampMandates({
                            ...settings.mandates,
                            [field.key]: Number(e.target.value),
                          }),
                        })
                      }
                    />
                  </label>
                ))}
              </div>
              <div className="settings__actions">
                <button
                  className="mini-btn mini-btn--quiet"
                  type="button"
                  onClick={() => onChangeSettings({ mandates: DEFAULT_AGENT_MANDATES })}
                >
                  Reset desk mandates
                </button>
              </div>
            </section>

            <section className="panel">
              <header className="panel__head">
                <h2>Risk governor</h2>
                <span className={`status ${settings.limits.requireGraduation ? 'status--on' : ''}`}>
                  <i aria-hidden="true" />
                  {settings.limits.requireGraduation ? 'Graduation enforced' : 'Ungraded models'}
                </span>
              </header>
              <p className="hint">
                These limits pause new entries — never exits — and the day resets at local midnight.
                Every breach is written to the desk log in Current trades.
              </p>
              <div className="settings__risk">
                {RISK_FIELDS.map((field) => (
                  <label className="field field--tight" key={field.key}>
                    <span>
                      {field.label}
                      {field.unit && <em className="field__unit">{field.unit}</em>}
                    </span>
                    <input
                      type="number"
                      min={field.min}
                      max={field.max}
                      step={field.step}
                      value={settings.limits[field.key] as number}
                      onChange={(e) =>
                        onChangeSettings({
                          limits: clampLimits({
                            ...settings.limits,
                            [field.key]: Number(e.target.value),
                          }),
                        })
                      }
                    />
                  </label>
                ))}
              </div>
              <label className="check settings__check">
                <input
                  type="checkbox"
                  checked={settings.limits.requireGraduation}
                  onChange={(e) =>
                    onChangeSettings({
                      limits: { ...settings.limits, requireGraduation: e.target.checked },
                    })
                  }
                />
                <span>Only trade a model unattended once it has earned it</span>
              </label>
              <p className="hint">
                With this on, auto execution needs {settings.limits.graduationTrades} closed round
                trips on the armed model and a positive net result before it will book a single
                entry. Proposals are always allowed, so a new model can still build that record.
              </p>
            </section>
          </div>
        </details>

        <section className="panel">
          <header className="panel__head">
            <h2>Live quotes</h2>
            <span className={`status ${settings.streamUrl.trim() ? 'status--on' : ''}`}>
              <i aria-hidden="true" />
              {settings.streamUrl.trim() ? 'Bridge set' : 'Public feeds'}
            </span>
          </header>
          <label className="field">
            <span>Quote stream URL</span>
            <input
              value={settings.streamUrl}
              placeholder="https://your-bridge.example.com/quotes"
              spellCheck={false}
              onChange={(e) => onChangeSettings({ streamUrl: e.target.value })}
            />
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={settings.requireRealData}
              onChange={(e) => onChangeSettings({ requireRealData: e.target.checked })}
            />
            <span>Only trade markets with verified provider data</span>
          </label>
          <p className="hint">
            Crypto streams from Coinbase’s public ticker socket. Stocks, energy, metals and FX use
            delayed provider snapshots. With real-data mode on, a new entry needs validated provider
            bars and a provider quote; simulated markets stay visible for research but cannot be
            traded. An SSE bridge on this URL can replace snapshots with streaming quotes; keep any
            provider key inside that bridge — never in this field.
          </p>
        </section>

        <FeedHealthPanel health={feedHealth} onRefresh={onRefreshFeed} />

        <details className="settings__fold">
          <summary>
            <span>Help &amp; diagnostics</span>
            <span>Guide</span>
          </summary>
          <HelpPanel profile={profile} feedHealth={feedHealth} equity={equity} />
        </details>

        <section className="panel">
          <header className="panel__head">
            <h2>Paper account</h2>
            <span className="panel__meta">Opened with {money(startingCash, 0)}</span>
          </header>
          <dl className="kv">
            <div>
              <dt>Equity now</dt>
              <dd>{money(equity)}</dd>
            </div>
            <div>
              <dt>Strategy, risk and sizing</dt>
              <dd>Bot &amp; backtest</dd>
            </div>
          </dl>
          <div className="settings__actions">
            <button className="mini-btn" onClick={onExport}>
              Export backup
            </button>
            <label className="mini-btn">
              Import backup
              <input
                type="file"
                accept="application/json,.json"
                className="settings__file"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ''
                  if (file) onImport(file)
                }}
              />
            </label>
          </div>
          <p className="hint">
            A backup holds the paper account, fills, bot settings and broker connections — never
            broker keys, which you re-enter after restoring. The desk also saves to this browser on
            every change, with a rolling snapshot kept as a fallback.
          </p>
          <button className="mini-btn mini-btn--danger settings__reset" onClick={onReset}>
            Reset to {money(startingCash, 0)}
          </button>
          {syncPanel}
        </section>

        <section className="panel">
          <header className="panel__head">
            <h2>About</h2>
            <span className="panel__meta">v0.1.0</span>
          </header>
          <p className="hint">
            RAHADESK is a paper desk: prices are simulated, fills are simulated, and the
            ten-strategy bot trades the same cash balance you do. Orders only leave the browser when
            you route them to a broker you connected yourself.
          </p>
        </section>
      </div>
    </div>
  )
}
