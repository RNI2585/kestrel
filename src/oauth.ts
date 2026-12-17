import { isConfiguredAdmin, validEmail, type SocialProvider } from './auth'
import type { Profile, ProfileRole } from './settings'

export interface OAuthProviderStatus {
  provider: SocialProvider
  label: string
  clientId: string
  exchangeUrl: string
  redirectUri: string
  ready: boolean
}

export type OAuthCallbackResult =
  { ok: true; provider: SocialProvider; code: string; state: string } | { ok: false; error: string }

const STATE_KEY = 'kestrel.oauth.state.v1'
const STATE_MAX_AGE_MS = 10 * 60 * 1000

const PROVIDERS: Record<
  SocialProvider,
  { label: string; authorizeUrl: string; scope: string; clientEnv: string }
> = {
  google: {
    label: 'Google',
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    scope: 'openid email profile',
    clientEnv: 'VITE_GOOGLE_CLIENT_ID',
  },
  apple: {
    label: 'Apple',
    authorizeUrl: 'https://appleid.apple.com/auth/authorize',
    scope: 'name email',
    clientEnv: 'VITE_APPLE_CLIENT_ID',
  },
  github: {
    label: 'GitHub',
    authorizeUrl: 'https://github.com/login/oauth/authorize',
    scope: 'read:user user:email',
    clientEnv: 'VITE_GITHUB_CLIENT_ID',
  },
}

function envValue(name: string): string {
  return String(import.meta.env[name] ?? '').trim()
}

function secureEndpoint(value: string): boolean {
  try {
    const url = new URL(value)
    if (url.protocol === 'https:') return true
    return (
      url.protocol === 'http:' &&
      (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]')
    )
  } catch {
    return false
  }
}

export function oauthRedirectUri(): string {
  const configured = envValue('VITE_OAUTH_REDIRECT_URI')
  if (configured) return configured
  if (typeof window === 'undefined') return ''
  return new URL(import.meta.env.BASE_URL, window.location.origin).toString()
}

export function oauthProviderStatuses(): OAuthProviderStatus[] {
  const redirectUri = oauthRedirectUri()
  const exchangeUrl = envValue('VITE_OAUTH_EXCHANGE_URL')
  return (Object.keys(PROVIDERS) as SocialProvider[]).map((provider) => {
    const config = PROVIDERS[provider]
    const clientId = envValue(config.clientEnv)
    return {
      provider,
      label: config.label,
      clientId,
      exchangeUrl,
      redirectUri,
      ready: Boolean(
        clientId &&
        exchangeUrl &&
        redirectUri &&
        secureEndpoint(exchangeUrl) &&
        secureEndpoint(redirectUri),
      ),
    }
  })
}

export function oauthProviderStatus(provider: SocialProvider): OAuthProviderStatus {
  const status = oauthProviderStatuses().find((item) => item.provider === provider)
  if (!status) throw new Error('Unknown sign-in provider.')
  return status
}

export function oauthReady(provider: SocialProvider): boolean {
  return oauthProviderStatus(provider).ready
}

function randomState(): string {
  const bytes = new Uint8Array(16)
  globalThis.crypto.getRandomValues(bytes)
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function startOAuth(provider: SocialProvider): boolean {
  const status = oauthProviderStatus(provider)
  if (!status.ready) return false
  const state = randomState()
  try {
    sessionStorage.setItem(STATE_KEY, JSON.stringify({ provider, state, createdAt: Date.now() }))
  } catch {
    return false
  }

  const config = PROVIDERS[provider]
  const url = new URL(config.authorizeUrl)
  url.searchParams.set('client_id', status.clientId)
  url.searchParams.set('redirect_uri', status.redirectUri)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('scope', config.scope)
  url.searchParams.set('state', state)
  if (provider === 'google') {
    url.searchParams.set('access_type', 'online')
    url.searchParams.set('prompt', 'select_account')
  }
  if (provider === 'apple') {
    url.searchParams.set('response_mode', 'query')
  }
  if (provider === 'github') {
    url.searchParams.set('allow_signup', 'true')
  }
  window.location.assign(url.toString())
  return true
}

export function readOAuthCallback(): OAuthCallbackResult | null {
  if (typeof window === 'undefined') return null
  const params = new URLSearchParams(window.location.search)
  const error = params.get('error_description') ?? params.get('error')
  if (error) return { ok: false, error }
  const code = params.get('code')
  const state = params.get('state')
  if (!code || !state) return null

  try {
    const raw = sessionStorage.getItem(STATE_KEY)
    if (!raw) return { ok: false, error: 'The sign-in request expired. Start again.' }
    const saved = JSON.parse(raw) as {
      provider?: SocialProvider
      state?: string
      createdAt?: number
    }
    if (
      !saved.provider ||
      !(saved.provider in PROVIDERS) ||
      !saved.state ||
      saved.state !== state ||
      !saved.createdAt ||
      Date.now() - saved.createdAt > STATE_MAX_AGE_MS
    ) {
      return { ok: false, error: 'The sign-in request could not be verified. Start again.' }
    }
    return { ok: true, provider: saved.provider, code, state }
  } catch {
    return { ok: false, error: 'The sign-in request could not be read. Start again.' }
  }
}

export function clearOAuthCallback(): void {
  try {
    sessionStorage.removeItem(STATE_KEY)
  } catch {
    // Nothing to clear.
  }
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  for (const key of ['code', 'state', 'error', 'error_description']) {
    url.searchParams.delete(key)
  }
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
}

export async function exchangeOAuthCode(
  callback: Extract<OAuthCallbackResult, { ok: true }>,
): Promise<Profile> {
  const status = oauthProviderStatus(callback.provider)
  if (!status.ready) {
    throw new Error('OAuth is not configured. Add the client ID and exchange URL.')
  }
  const response = await fetch(status.exchangeUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      provider: callback.provider,
      code: callback.code,
      redirectUri: status.redirectUri,
    }),
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) {
    throw new Error('The sign-in provider did not accept the callback.')
  }
  const data = (await response.json()) as {
    name?: unknown
    email?: unknown
    role?: unknown
  }
  const name = typeof data.name === 'string' ? data.name.trim().slice(0, 40) : ''
  const email = typeof data.email === 'string' ? data.email.trim().toLowerCase().slice(0, 120) : ''
  if (!name) throw new Error('The sign-in provider did not return a display name.')
  if (email && !validEmail(email)) {
    throw new Error('The sign-in provider returned an invalid email address.')
  }
  const role: ProfileRole =
    email && (data.role === 'admin' || isConfiguredAdmin(email)) ? 'admin' : 'trader'
  return {
    name,
    email,
    since: Date.now(),
    provider: callback.provider,
    role,
  }
}
