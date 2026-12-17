import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  forgetRememberedEmail,
  hasLocalAccount,
  loadRememberedEmail,
  registerLocalAccount,
  resetLocalPassword,
  signInLocalAccount,
  socialProfile,
  validEmail,
  type SocialProvider,
} from '../auth'
import {
  clearOAuthCallback,
  exchangeOAuthCode,
  oauthProviderStatuses,
  readOAuthCallback,
  startOAuth,
} from '../oauth'
import type { Profile } from '../settings'

interface Props {
  onSubmit: (profile: Profile) => void
}

type Mode = 'signin' | 'signup' | 'reset' | 'recovery'
type ResetStage = 'email' | 'code'

const TAPE = [
  {
    symbol: 'BTC / USD',
    price: '96,420.10',
    change: '+1.84%',
    dir: 'up',
    bars: [32, 48, 44, 58, 54, 68, 62, 76, 71, 88],
  },
  {
    symbol: 'XAU / USD',
    price: '3,684.90',
    change: '+0.42%',
    dir: 'up',
    bars: [42, 39, 46, 51, 47, 56, 61, 58, 66, 72],
  },
  {
    symbol: 'EUR / USD',
    price: '1.0681',
    change: '-0.21%',
    dir: 'down',
    bars: [68, 64, 66, 58, 61, 54, 57, 49, 52, 44],
  },
  {
    symbol: 'ETH / USD',
    price: '3,184.55',
    change: '+2.11%',
    dir: 'up',
    bars: [28, 36, 32, 45, 41, 53, 49, 63, 70, 82],
  },
] as const

const STRENGTH = ['Use 8+ characters', 'Weak', 'Fair', 'Good', 'Strong']

function passwordStrength(value: string): { score: number; label: string } {
  if (value.length < 8) return { score: 0, label: STRENGTH[0] }
  let score = 1
  if (value.length >= 12) score += 1
  if (/[A-Z]/.test(value) && /[a-z]/.test(value)) score += 1
  if (/\d/.test(value)) score += 1
  if (/[^A-Za-z0-9]/.test(value)) score += 1
  const capped = Math.min(4, score)
  return { score: capped, label: STRENGTH[capped] }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.'
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`brand login__brand${compact ? ' login__brand--compact' : ''}`}>
      <span className="brand__mark" aria-hidden="true">
        K.
      </span>
      <div>
        <div className="brand__name">Kestrel</div>
        <div className="brand__sub">Trading desk · Personal terminal</div>
      </div>
    </div>
  )
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285f4"
        d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.87h5.38a4.6 4.6 0 0 1-2 3.02v2.51h3.24c1.9-1.75 2.98-4.33 2.98-7.35Z"
      />
      <path
        fill="#34a853"
        d="M12 22c2.7 0 4.97-.9 6.62-2.42l-3.24-2.51c-.9.6-2.04.96-3.38.96-2.6 0-4.81-1.76-5.6-4.12H3.06v2.59A10 10 0 0 0 12 22Z"
      />
      <path fill="#fbbc05" d="M6.4 13.91a6 6 0 0 1 0-3.82V7.5H3.06a10 10 0 0 0 0 9l3.34-2.59Z" />
      <path
        fill="#ea4335"
        d="M12 5.97c1.47 0 2.79.5 3.82 1.49l2.87-2.87A9.62 9.62 0 0 0 12 2a10 10 0 0 0-8.94 5.5l3.34 2.59C7.19 7.73 9.4 5.97 12 5.97Z"
      />
    </svg>
  )
}

function AppleIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M16.72 12.68c.03 3.2 2.81 4.27 2.84 4.28-.02.08-.44 1.52-1.45 3.02-.87 1.28-1.78 2.55-3.2 2.58-1.4.03-1.85-.83-3.45-.83-1.6 0-2.1.8-3.42.86-1.37.05-2.41-1.38-3.29-2.65-1.8-2.6-3.18-7.34-1.33-10.54a5.1 5.1 0 0 1 4.33-2.64c1.35-.03 2.63.91 3.45.91.82 0 2.36-1.13 3.98-.96.68.03 2.58.27 3.8 2.07-.1.06-2.27 1.33-2.26 3.9ZM14.08 4.32c.73-.88 1.22-2.1 1.09-3.32-1.05.04-2.32.7-3.07 1.58-.67.78-1.26 2.02-1.1 3.22 1.17.09 2.36-.6 3.08-1.48Z"
      />
    </svg>
  )
}

function GitHubIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 .7a11.5 11.5 0 0 0-3.64 22.4c.58.1.79-.25.79-.56v-2.18c-3.23.7-3.91-1.37-3.91-1.37-.53-1.34-1.29-1.7-1.29-1.7-1.05-.72.08-.7.08-.7 1.17.08 1.79 1.2 1.79 1.2 1.04 1.78 2.72 1.26 3.38.97.1-.75.4-1.26.74-1.55-2.58-.29-5.29-1.29-5.29-5.74 0-1.27.45-2.31 1.2-3.12-.12-.3-.52-1.48.11-3.08 0 0 .98-.31 3.2 1.19a11.1 11.1 0 0 1 5.82 0c2.22-1.5 3.2-1.19 3.2-1.19.63 1.6.23 2.78.11 3.08.75.81 1.2 1.85 1.2 3.12 0 4.46-2.72 5.44-5.3 5.73.42.36.79 1.07.79 2.16v3.2c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .7Z"
      />
    </svg>
  )
}

export default function LoginScreen({ onSubmit }: Props) {
  const remembered = loadRememberedEmail()
  const [mode, setMode] = useState<Mode>('signin')
  const [resetStage, setResetStage] = useState<ResetStage>('email')
  const [name, setName] = useState('')
  const [email, setEmail] = useState(remembered)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [resetCode, setResetCode] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmNew, setConfirmNew] = useState('')
  const [remember, setRemember] = useState(Boolean(remembered))
  const [accepted, setAccepted] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [notice, setNotice] = useState('')
  const [signupRecovery, setSignupRecovery] = useState('')
  const [pendingProfile, setPendingProfile] = useState<Profile | null>(null)
  const [copied, setCopied] = useState(false)
  const onSubmitRef = useRef(onSubmit)
  const oauthStarted = useRef(false)
  onSubmitRef.current = onSubmit

  const strength = passwordStrength(password)
  const resetStrength = passwordStrength(newPassword)
  const oauthStatuses = oauthProviderStatuses()
  const oauthReadyCount = oauthStatuses.filter((status) => status.ready).length

  useEffect(() => {
    if (oauthStarted.current) return
    const callback = readOAuthCallback()
    if (!callback) return
    oauthStarted.current = true
    clearOAuthCallback()
    if (!callback.ok) {
      setProblem(callback.error)
      return
    }
    setBusy(true)
    void exchangeOAuthCode(callback)
      .then((profile) => onSubmitRef.current(profile))
      .catch((error) => setProblem(errorText(error)))
      .finally(() => setBusy(false))
  }, [])

  const clearMessages = () => {
    setProblem('')
    setNotice('')
  }

  const switchMode = (next: 'signin' | 'signup') => {
    clearMessages()
    setMode(next)
    setPassword('')
    setConfirm('')
    setShowPassword(false)
    setShowConfirm(false)
    setCopied(false)
  }

  const openReset = () => {
    clearMessages()
    setMode('reset')
    setResetStage('email')
    setResetCode('')
    setNewPassword('')
    setConfirmNew('')
    setShowPassword(false)
    setShowConfirm(false)
  }

  const submitSignIn = async (event: FormEvent) => {
    event.preventDefault()
    clearMessages()
    if (!validEmail(email)) {
      setProblem('Enter a valid email address.')
      return
    }
    if (!password) {
      setProblem('Enter your password.')
      return
    }
    setBusy(true)
    try {
      const profile = await signInLocalAccount(email, password)
      if (!remember) forgetRememberedEmail()
      onSubmit(profile)
    } catch (error) {
      setProblem(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  const submitSignUp = async (event: FormEvent) => {
    event.preventDefault()
    clearMessages()
    if (!name.trim()) {
      setProblem('Enter a name for your desk.')
      return
    }
    if (!validEmail(email)) {
      setProblem('Enter a valid email address.')
      return
    }
    if (password.length < 8) {
      setProblem('Use at least 8 characters for your password.')
      return
    }
    if (password !== confirm) {
      setProblem('The two passwords do not match.')
      return
    }
    if (!accepted) {
      setProblem('Confirm that this desk is stored in this browser.')
      return
    }
    setBusy(true)
    try {
      const result = await registerLocalAccount({ name, email, password })
      setPendingProfile(result.profile)
      setSignupRecovery(result.recoveryCode)
      setPassword('')
      setConfirm('')
      setMode('recovery')
      setNotice(
        result.profile.role === 'admin'
          ? 'Desk created with admin access. Save the recovery code below.'
          : 'Desk created. Save the recovery code below.',
      )
    } catch (error) {
      setProblem(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  const findDesk = (event: FormEvent) => {
    event.preventDefault()
    clearMessages()
    if (!validEmail(email)) {
      setProblem('Enter a valid email address.')
      return
    }
    if (!hasLocalAccount(email)) {
      setProblem('No local desk uses that email. Create one first.')
      return
    }
    setResetStage('code')
    setNotice('Desk found. Enter the recovery code you saved when you created it.')
  }

  const submitReset = async (event: FormEvent) => {
    event.preventDefault()
    clearMessages()
    if (!resetCode.trim()) {
      setProblem('Enter your recovery code.')
      return
    }
    if (newPassword.length < 8) {
      setProblem('Use at least 8 characters for your new password.')
      return
    }
    if (newPassword !== confirmNew) {
      setProblem('The two passwords do not match.')
      return
    }
    setBusy(true)
    try {
      const result = await resetLocalPassword(email, resetCode, newPassword)
      setSignupRecovery(result.recoveryCode)
      setPendingProfile(result.profile)
      setMode('recovery')
      setResetStage('email')
      setResetCode('')
      setNewPassword('')
      setConfirmNew('')
      setPassword('')
      setNotice('Password updated. Save this new recovery code; the old code no longer works.')
    } catch (error) {
      setProblem(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  const continueWith = (provider: SocialProvider) => {
    clearMessages()
    try {
      if (startOAuth(provider)) return
    } catch (error) {
      setProblem(errorText(error))
      return
    }
    setBusy(true)
    onSubmit(socialProfile(provider))
    setBusy(false)
  }

  const continueAsGuest = () => {
    onSubmit({
      name: 'Guest trader',
      email: '',
      since: Date.now(),
      provider: 'guest',
      role: 'trader',
    })
  }

  const copyRecovery = async () => {
    try {
      await navigator.clipboard.writeText(signupRecovery)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setNotice('Select the code and copy it manually.')
    }
  }

  const heading =
    mode === 'signin'
      ? 'Sign in to your desk'
      : mode === 'signup'
        ? 'Create your desk'
        : mode === 'reset'
          ? 'Reset your password'
          : 'Save your recovery code'

  const subheading =
    mode === 'signin'
      ? 'Pick up where you left off. Your paper account stays on this device.'
      : mode === 'signup'
        ? 'One local desk for stocks, metals, FX, energy and crypto.'
        : mode === 'reset'
          ? resetStage === 'email'
            ? 'Enter the email on your local desk to find it.'
            : 'Use the recovery code from signup to set a new password.'
          : 'This code is the only way to recover a local password.'

  return (
    <div className="login login--v2">
      <div className="login__aura" aria-hidden="true" />
      <div className="login__shell">
        <aside className="login__aside">
          <div className="login__aside-top">
            <Brand />
            <span className="login__live">
              <i aria-hidden="true" />
              Paper mode
            </span>
          </div>

          <div className="login__pitch">
            <span className="kicker">Paper terminal · Local-first</span>
            <h2>
              Read the tape.
              <br />
              <em>Keep the desk.</em>
            </h2>
            <p>
              Five independent agents, one risk governor, and a full paper book across every market
              you watch. Start without broker keys or a cloud account.
            </p>
          </div>

          <div className="login__tape" aria-hidden="true">
            <div className="login__tape-head">
              <span>Session tape</span>
              <span>Simulated · 15s</span>
            </div>
            {TAPE.map((row) => (
              <div className="login__tape-row" key={row.symbol}>
                <span className="login__tape-symbol">{row.symbol}</span>
                <span className="login__spark">
                  {row.bars.map((height, index) => (
                    <i key={index} style={{ height: `${height}%` }} />
                  ))}
                </span>
                <span className="login__tape-price">{row.price}</span>
                <span className={`login__tape-change is-${row.dir}`}>{row.change}</span>
              </div>
            ))}
          </div>

          <div className="login__metrics">
            <div>
              <strong>05</strong>
              <span>agent mandates</span>
            </div>
            <div>
              <strong>10</strong>
              <span>models armed</span>
            </div>
            <div>
              <strong>$100k</strong>
              <span>paper capital</span>
            </div>
          </div>

          <p className="login__aside-note">
            Kestrel is a paper-trading terminal. Prices may be delayed or simulated; no order
            reaches a live venue without an explicitly connected broker.
          </p>
        </aside>

        <main className="login__panel">
          <div className="login__mobile-brand">
            <Brand compact />
            <span className="login__live">
              <i aria-hidden="true" />
              Local-first
            </span>
          </div>

          {mode !== 'recovery' && (mode === 'signin' || mode === 'signup') && (
            <div className="login__tabs" role="tablist" aria-label="Account access">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signin'}
                className={mode === 'signin' ? 'is-active' : ''}
                onClick={() => switchMode('signin')}
              >
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                className={mode === 'signup' ? 'is-active' : ''}
                onClick={() => switchMode('signup')}
              >
                Create account
              </button>
            </div>
          )}

          {mode === 'reset' && (
            <button type="button" className="login__back" onClick={() => switchMode('signin')}>
              ← Back to sign in
            </button>
          )}

          <div className="login__panel-head">
            <span className="kicker">
              {mode === 'signin'
                ? 'Welcome back'
                : mode === 'signup'
                  ? 'New desk'
                  : mode === 'reset'
                    ? 'Account recovery'
                    : 'One last step'}
            </span>
            <h1 className="login__title">{heading}</h1>
            <p className="login__sub">{subheading}</p>
          </div>

          {problem && (
            <p className="login__problem" role="alert">
              {problem}
            </p>
          )}
          {notice && (
            <p className="login__notice" role="status">
              {notice}
            </p>
          )}

          {(mode === 'signin' || mode === 'signup') && (
            <>
              <div className="login__socials" aria-label="Social sign in">
                <button
                  type="button"
                  className="login__social"
                  onClick={() => continueWith('google')}
                  disabled={busy}
                >
                  <GoogleIcon />
                  <span>Google</span>
                </button>
                <button
                  type="button"
                  className="login__social"
                  onClick={() => continueWith('apple')}
                  disabled={busy}
                >
                  <AppleIcon />
                  <span>Apple</span>
                </button>
                <button
                  type="button"
                  className="login__social"
                  onClick={() => continueWith('github')}
                  disabled={busy}
                >
                  <GitHubIcon />
                  <span>GitHub</span>
                </button>
              </div>
              <p className="login__social-note">
                {oauthReadyCount > 0
                  ? 'Configured providers open their sign-in page. Other providers create a local profile in this browser.'
                  : 'Social buttons create a local profile in this browser. No OAuth provider is contacted until client IDs and an exchange URL are configured.'}
              </p>
              <div className="login__divider">
                <span>or continue with email</span>
              </div>
            </>
          )}

          {mode === 'signin' && (
            <form className="login__form" onSubmit={submitSignIn} noValidate>
              <div className="login__field">
                <label htmlFor="login-email">Email</label>
                <input
                  id="login-email"
                  maxLength={120}
                  type="email"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value)
                    if (problem) setProblem('')
                  }}
                  placeholder="you@example.com"
                  autoComplete="email"
                  autoFocus
                  aria-invalid={Boolean(problem && !validEmail(email))}
                />
              </div>
              <div className="login__field">
                <label htmlFor="login-password">Password</label>
                <div className="login__password">
                  <input
                    id="login-password"
                    maxLength={200}
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value)
                      if (problem) setProblem('')
                    }}
                    placeholder="Your password"
                    autoComplete="current-password"
                  />
                  <button
                    type="button"
                    className="login__peek"
                    onClick={() => setShowPassword((value) => !value)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>
              <div className="login__row">
                <label className="login__check">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(event) => setRemember(event.target.checked)}
                  />
                  <span>Remember my email</span>
                </label>
                <button type="button" className="login__link" onClick={openReset}>
                  Forgot password?
                </button>
              </div>
              <button className="submit login__submit" type="submit" disabled={busy}>
                {busy ? 'Checking…' : 'Open the terminal'}
              </button>
            </form>
          )}

          {mode === 'signup' && (
            <form className="login__form" onSubmit={submitSignUp} noValidate>
              <div className="login__field">
                <label htmlFor="signup-name">Your name</label>
                <input
                  id="signup-name"
                  maxLength={40}
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value)
                    if (problem) setProblem('')
                  }}
                  placeholder="Alex Mercer"
                  autoComplete="name"
                  autoFocus
                />
              </div>
              <div className="login__field">
                <label htmlFor="signup-email">Email</label>
                <input
                  id="signup-email"
                  maxLength={120}
                  type="email"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value)
                    if (problem) setProblem('')
                  }}
                  placeholder="you@example.com"
                  autoComplete="email"
                />
              </div>
              <div className="login__field">
                <label htmlFor="signup-password">Password</label>
                <div className="login__password">
                  <input
                    id="signup-password"
                    maxLength={200}
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value)
                      if (problem) setProblem('')
                    }}
                    placeholder="8+ characters"
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    className="login__peek"
                    onClick={() => setShowPassword((value) => !value)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
                <div className={`login__strength is-${strength.score}`}>
                  <span className="login__strength-bars" aria-hidden="true">
                    {[0, 1, 2, 3].map((index) => (
                      <i key={index} className={index < strength.score ? 'is-on' : ''} />
                    ))}
                  </span>
                  <span>{strength.label}</span>
                </div>
              </div>
              <div className="login__field">
                <label htmlFor="signup-confirm">Confirm password</label>
                <div className="login__password">
                  <input
                    id="signup-confirm"
                    maxLength={200}
                    type={showConfirm ? 'text' : 'password'}
                    value={confirm}
                    onChange={(event) => {
                      setConfirm(event.target.value)
                      if (problem) setProblem('')
                    }}
                    placeholder="Repeat password"
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    className="login__peek"
                    onClick={() => setShowConfirm((value) => !value)}
                    aria-label={
                      showConfirm ? 'Hide password confirmation' : 'Show password confirmation'
                    }
                  >
                    {showConfirm ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>
              <label className="login__check login__check--terms">
                <input
                  type="checkbox"
                  checked={accepted}
                  onChange={(event) => {
                    setAccepted(event.target.checked)
                    if (problem) setProblem('')
                  }}
                />
                <span>
                  I understand this desk is stored in this browser. I agree to the{' '}
                  <a href="/landing/terms.html">terms</a> and{' '}
                  <a href="/landing/privacy.html">privacy notice</a>.
                </span>
              </label>
              <button className="submit login__submit" type="submit" disabled={busy}>
                {busy ? 'Creating…' : 'Create my desk'}
              </button>
            </form>
          )}

          {mode === 'reset' && resetStage === 'email' && (
            <form className="login__form" onSubmit={findDesk} noValidate>
              <div className="login__field">
                <label htmlFor="reset-email">Email</label>
                <input
                  id="reset-email"
                  maxLength={120}
                  type="email"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value)
                    if (problem) setProblem('')
                  }}
                  placeholder="you@example.com"
                  autoComplete="email"
                  autoFocus
                />
              </div>
              <button className="submit login__submit" type="submit">
                Find my desk
              </button>
              <p className="login__fine">
                This local build does not send email. Recovery uses the code shown when you created
                your desk.
              </p>
            </form>
          )}

          {mode === 'reset' && resetStage === 'code' && (
            <form className="login__form" onSubmit={submitReset} noValidate>
              <div className="login__account-chip">
                <span>{email}</span>
                <button type="button" onClick={() => setResetStage('email')}>
                  Change
                </button>
              </div>
              <div className="login__field">
                <label htmlFor="reset-code">Recovery code</label>
                <input
                  id="reset-code"
                  maxLength={64}
                  value={resetCode}
                  onChange={(event) => {
                    setResetCode(event.target.value.toUpperCase())
                    if (problem) setProblem('')
                  }}
                  placeholder="KSTL-XXXX-XXXX-XXXX-XXXX"
                  autoComplete="one-time-code"
                  autoFocus
                />
              </div>
              <div className="login__field">
                <label htmlFor="reset-password">New password</label>
                <div className="login__password">
                  <input
                    id="reset-password"
                    maxLength={200}
                    type={showPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(event) => {
                      setNewPassword(event.target.value)
                      if (problem) setProblem('')
                    }}
                    placeholder="8+ characters"
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    className="login__peek"
                    onClick={() => setShowPassword((value) => !value)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
                <div className={`login__strength is-${resetStrength.score}`}>
                  <span className="login__strength-bars" aria-hidden="true">
                    {[0, 1, 2, 3].map((index) => (
                      <i key={index} className={index < resetStrength.score ? 'is-on' : ''} />
                    ))}
                  </span>
                  <span>{resetStrength.label}</span>
                </div>
              </div>
              <div className="login__field">
                <label htmlFor="reset-confirm">Confirm new password</label>
                <div className="login__password">
                  <input
                    id="reset-confirm"
                    maxLength={200}
                    type={showConfirm ? 'text' : 'password'}
                    value={confirmNew}
                    onChange={(event) => {
                      setConfirmNew(event.target.value)
                      if (problem) setProblem('')
                    }}
                    placeholder="Repeat new password"
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    className="login__peek"
                    onClick={() => setShowConfirm((value) => !value)}
                    aria-label={
                      showConfirm ? 'Hide password confirmation' : 'Show password confirmation'
                    }
                  >
                    {showConfirm ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>
              <button className="submit login__submit" type="submit" disabled={busy}>
                {busy ? 'Updating…' : 'Update password'}
              </button>
            </form>
          )}

          {mode === 'recovery' && (
            <div className="login__recovery">
              <div className="login__seal" aria-hidden="true">
                ✓
              </div>
              <p>
                Store this code somewhere safe. It is the only way to reset the password for this
                local desk.
              </p>
              <div className="login__code" aria-label="Recovery code">
                {signupRecovery}
              </div>
              <div className="login__recovery-actions">
                <button type="button" className="mini-btn" onClick={() => void copyRecovery()}>
                  {copied ? 'Copied' : 'Copy code'}
                </button>
                <button
                  type="button"
                  className="submit"
                  disabled={!pendingProfile}
                  onClick={() => pendingProfile && onSubmit(pendingProfile)}
                >
                  I saved it — open my desk
                </button>
              </div>
              <p className="login__fine">
                PBKDF2 hashes of the password and recovery code stay in this browser. Neither secret
                is sent to a Kestrel server.
              </p>
            </div>
          )}

          {mode !== 'recovery' && (
            <>
              <div className="login__divider login__divider--guest">
                <span>just looking?</span>
              </div>
              <button
                className="login__guest"
                type="button"
                onClick={continueAsGuest}
                disabled={busy}
              >
                Continue as guest
              </button>
            </>
          )}

          <div className="login__legal">
            <span>Paper trading only</span>
            <a href="/landing/terms.html">Terms</a>
            <a href="/landing/privacy.html">Privacy</a>
          </div>
        </main>
      </div>
    </div>
  )
}
