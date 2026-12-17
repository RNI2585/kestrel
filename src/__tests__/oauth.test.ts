/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clearOAuthCallback,
  exchangeOAuthCode,
  oauthProviderStatuses,
  oauthRedirectUri,
  readOAuthCallback,
} from '../oauth'

afterEach(() => {
  sessionStorage.clear()
  window.history.replaceState({}, '', '/')
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('OAuth wiring', () => {
  it('keeps every provider on the local fallback until it is configured', () => {
    expect(oauthProviderStatuses().every((provider) => provider.ready)).toBe(false)
    expect(oauthRedirectUri()).toMatch(/^https?:\/\//)
  })

  it('marks a provider ready only when the client ID and exchange URL exist', () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'google-client')
    vi.stubEnv('VITE_OAUTH_EXCHANGE_URL', 'https://auth.example/exchange')
    vi.stubEnv('VITE_OAUTH_REDIRECT_URI', 'https://app.example/')

    const statuses = oauthProviderStatuses()
    expect(statuses.find((provider) => provider.provider === 'google')).toMatchObject({
      ready: true,
      clientId: 'google-client',
      exchangeUrl: 'https://auth.example/exchange',
      redirectUri: 'https://app.example/',
    })
    expect(statuses.find((provider) => provider.provider === 'apple')?.ready).toBe(false)
  })

  it('refuses an insecure exchange or redirect URL', () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'google-client')
    vi.stubEnv('VITE_OAUTH_EXCHANGE_URL', 'http://auth.example/exchange')
    vi.stubEnv('VITE_OAUTH_REDIRECT_URI', 'http://app.example/')
    expect(oauthProviderStatuses().find((provider) => provider.provider === 'google')?.ready).toBe(
      false,
    )

    vi.stubEnv('VITE_OAUTH_EXCHANGE_URL', 'https://auth.example/exchange')
    vi.stubEnv('VITE_OAUTH_REDIRECT_URI', 'http://localhost:5173/')
    expect(oauthProviderStatuses().find((provider) => provider.provider === 'google')?.ready).toBe(
      true,
    )
  })

  it('accepts a callback only when its state matches the pending request', () => {
    const state = 'state-1'
    sessionStorage.setItem(
      'kestrel.oauth.state.v1',
      JSON.stringify({ provider: 'google', state, createdAt: Date.now() }),
    )
    window.history.replaceState({}, '', `/?code=code-1&state=${state}`)

    expect(readOAuthCallback()).toEqual({
      ok: true,
      provider: 'google',
      code: 'code-1',
      state,
    })

    window.history.replaceState({}, '', '/?code=code-1&state=wrong-state')
    expect(readOAuthCallback()).toMatchObject({ ok: false })
  })

  it('rejects a stored provider that is not one of the wired providers', () => {
    const state = 'state-1'
    sessionStorage.setItem(
      'kestrel.oauth.state.v1',
      JSON.stringify({ provider: 'unknown', state, createdAt: Date.now() }),
    )
    window.history.replaceState({}, '', `/?code=code-1&state=${state}`)

    expect(readOAuthCallback()).toMatchObject({ ok: false })
  })

  it('rejects an expired OAuth state', () => {
    const state = 'state-1'
    sessionStorage.setItem(
      'kestrel.oauth.state.v1',
      JSON.stringify({ provider: 'google', state, createdAt: Date.now() - 11 * 60 * 1000 }),
    )
    window.history.replaceState({}, '', `/?code=code-1&state=${state}`)

    expect(readOAuthCallback()).toMatchObject({ ok: false })
  })

  it('clears the callback query and pending state', () => {
    const state = 'state-1'
    sessionStorage.setItem(
      'kestrel.oauth.state.v1',
      JSON.stringify({ provider: 'google', state, createdAt: Date.now() }),
    )
    window.history.replaceState({}, '', `/?code=code-1&state=${state}`)

    clearOAuthCallback()

    expect(sessionStorage.getItem('kestrel.oauth.state.v1')).toBeNull()
    expect(window.location.search).toBe('')
  })

  it('exchanges a callback code for a local profile', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'google-client')
    vi.stubEnv('VITE_OAUTH_EXCHANGE_URL', 'https://auth.example/exchange')
    vi.stubEnv('VITE_OAUTH_REDIRECT_URI', 'https://app.example/')
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ name: 'Alex Mercer', email: 'alex@example.com' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const profile = await exchangeOAuthCode({
      ok: true,
      provider: 'google',
      code: 'code-1',
      state: 'state-1',
    })

    expect(profile).toMatchObject({
      name: 'Alex Mercer',
      email: 'alex@example.com',
      provider: 'google',
      role: 'trader',
    })
    expect(fetchMock).toHaveBeenCalledWith(
      'https://auth.example/exchange',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          provider: 'google',
          code: 'code-1',
          redirectUri: 'https://app.example/',
        }),
      }),
    )
  })

  it('keeps an OAuth email longer than the old 80 character cap', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'google-client')
    vi.stubEnv('VITE_OAUTH_EXCHANGE_URL', 'https://auth.example/exchange')
    vi.stubEnv('VITE_OAUTH_REDIRECT_URI', 'https://app.example/')
    const email = `${'a'.repeat(100)}@example.com`
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ name: 'Long Email', email: email.toUpperCase() }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
      ),
    )

    await expect(
      exchangeOAuthCode({ ok: true, provider: 'google', code: 'code-1', state: 'state-1' }),
    ).resolves.toMatchObject({ email })
  })

  it('does not grant admin to a profile without an email', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'google-client')
    vi.stubEnv('VITE_OAUTH_EXCHANGE_URL', 'https://auth.example/exchange')
    vi.stubEnv('VITE_OAUTH_REDIRECT_URI', 'https://app.example/')
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ name: 'Anon', role: 'admin' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
      ),
    )

    await expect(
      exchangeOAuthCode({ ok: true, provider: 'google', code: 'code-1', state: 'state-1' }),
    ).resolves.toMatchObject({ name: 'Anon', email: '', role: 'trader' })
  })

  it('rejects an invalid email returned by the exchange', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'google-client')
    vi.stubEnv('VITE_OAUTH_EXCHANGE_URL', 'https://auth.example/exchange')
    vi.stubEnv('VITE_OAUTH_REDIRECT_URI', 'https://app.example/')
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ name: 'Alex', email: 'not-an-email' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
      ),
    )

    await expect(
      exchangeOAuthCode({ ok: true, provider: 'google', code: 'code-1', state: 'state-1' }),
    ).rejects.toThrow(/invalid email/)
  })

  it('refuses to exchange when the provider is not configured', async () => {
    await expect(
      exchangeOAuthCode({ ok: true, provider: 'github', code: 'code-1', state: 'state-1' }),
    ).rejects.toThrow(/not configured/)
  })
})
