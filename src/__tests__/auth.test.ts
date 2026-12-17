import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  changeLocalPassword,
  forgetRememberedEmail,
  hasLocalAccount,
  listLocalAccounts,
  loadRememberedEmail,
  registerLocalAccount,
  removeLocalAccount,
  resetLocalPassword,
  roleForEmail,
  setLocalAccountRole,
  signInLocalAccount,
  socialProfile,
  updateLocalAccountName,
  validEmail,
} from '../auth'

class MemoryStorage implements Storage {
  private map = new Map<string, string>()
  get length() {
    return this.map.size
  }
  clear() {
    this.map.clear()
  }
  getItem(key: string) {
    return this.map.get(key) ?? null
  }
  key(index: number) {
    return [...this.map.keys()][index] ?? null
  }
  removeItem(key: string) {
    this.map.delete(key)
  }
  setItem(key: string, value: string) {
    this.map.set(key, String(value))
  }
}

async function pbkdf2(secret: string, salt: string, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations, hash: 'SHA-256' },
    key,
    256,
  )
  return [...new Uint8Array(bits)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

beforeEach(() => {
  vi.stubGlobal('localStorage', new MemoryStorage())
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('local account auth', () => {
  it('registers a desk and signs in with the password', async () => {
    const result = await registerLocalAccount({
      name: 'Alex Mercer',
      email: 'Alex@Example.com',
      password: 'correct horse',
    })

    expect(result.profile).toMatchObject({
      name: 'Alex Mercer',
      email: 'alex@example.com',
      provider: 'password',
    })
    expect(result.recoveryCode).toMatch(/^KSTL-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/)
    expect(hasLocalAccount('alex@example.com')).toBe(true)
    expect(loadRememberedEmail()).toBe('alex@example.com')

    const profile = await signInLocalAccount('alex@example.com', 'correct horse')
    expect(profile.name).toBe('Alex Mercer')
    await expect(signInLocalAccount('alex@example.com', 'wrong password')).rejects.toThrow(
      /does not match/,
    )
    await expect(signInLocalAccount('nobody@example.com', 'anything')).rejects.toThrow(
      /No local desk/,
    )
  })

  it('rejects duplicate emails and out-of-range passwords', async () => {
    await registerLocalAccount({
      name: 'Alex',
      email: 'alex@example.com',
      password: 'long enough',
    })
    await expect(
      registerLocalAccount({ name: 'Alex', email: 'alex@example.com', password: 'long enough' }),
    ).rejects.toThrow(/already uses/)
    await expect(
      registerLocalAccount({ name: 'Sam', email: 'sam@example.com', password: 'short' }),
    ).rejects.toThrow(/at least 8/)
    await expect(
      registerLocalAccount({ name: 'Sam', email: 'sam@example.com', password: 'x'.repeat(201) }),
    ).rejects.toThrow(/no more than 200/)
  })

  it('resets a password with the recovery code', async () => {
    const result = await registerLocalAccount({
      name: 'Alex',
      email: 'alex@example.com',
      password: 'old password',
    })

    await expect(
      resetLocalPassword('alex@example.com', 'KSTL-0000-0000', 'new password'),
    ).rejects.toThrow(/recovery code/)

    const rotated = await resetLocalPassword(
      'alex@example.com',
      result.recoveryCode.toLowerCase(),
      'new password',
    )
    expect(rotated.recoveryCode).toMatch(/^KSTL-/)
    expect(rotated.recoveryCode).not.toBe(result.recoveryCode)
    await expect(signInLocalAccount('alex@example.com', 'old password')).rejects.toThrow(
      /does not match/,
    )
    await expect(signInLocalAccount('alex@example.com', 'new password')).resolves.toMatchObject({
      email: 'alex@example.com',
    })
    await expect(
      resetLocalPassword('alex@example.com', result.recoveryCode, 'another password'),
    ).rejects.toThrow(/recovery code/)
    await expect(
      resetLocalPassword('alex@example.com', rotated.recoveryCode, 'another password'),
    ).resolves.toMatchObject({ profile: { email: 'alex@example.com' } })
  })

  it('changes a password only with the current password', async () => {
    await registerLocalAccount({
      name: 'Alex',
      email: 'alex@example.com',
      password: 'old password',
    })
    await expect(
      changeLocalPassword('alex@example.com', 'wrong password', 'new password'),
    ).rejects.toThrow(/current password/)
    await expect(
      changeLocalPassword('alex@example.com', 'old password', 'new password'),
    ).resolves.toMatchObject({ email: 'alex@example.com' })
    await expect(signInLocalAccount('alex@example.com', 'old password')).rejects.toThrow(
      /does not match/,
    )
    await expect(signInLocalAccount('alex@example.com', 'new password')).resolves.toMatchObject({
      email: 'alex@example.com',
    })
  })

  it('does not overwrite an unreadable account store', async () => {
    localStorage.setItem('kestrel.accounts.v1', '{not-json')
    await expect(
      registerLocalAccount({
        name: 'Alex',
        email: 'alex@example.com',
        password: 'long enough',
      }),
    ).rejects.toThrow(/unreadable/)
    expect(localStorage.getItem('kestrel.accounts.v1')).toBe('{not-json')
  })

  it('clears the remembered email without deleting the account', async () => {
    await registerLocalAccount({
      name: 'Alex',
      email: 'alex@example.com',
      password: 'long enough',
    })
    forgetRememberedEmail()
    expect(loadRememberedEmail()).toBe('')
    expect(hasLocalAccount('alex@example.com')).toBe(true)
  })

  it('renames a local account so the next sign-in keeps the new name', async () => {
    await registerLocalAccount({
      name: 'Alex',
      email: 'alex@example.com',
      password: 'long enough',
    })

    expect(updateLocalAccountName('alex@example.com', 'Alex Mercer')).toMatchObject({
      name: 'Alex Mercer',
      role: 'admin',
    })
    await expect(signInLocalAccount('alex@example.com', 'long enough')).resolves.toMatchObject({
      name: 'Alex Mercer',
    })
  })

  it('signs in to an account saved before the iteration count was stored', async () => {
    await registerLocalAccount({
      name: 'Alex',
      email: 'alex@example.com',
      password: 'long enough',
    })
    const raw = JSON.parse(localStorage.getItem('kestrel.accounts.v1') ?? '[]')
    raw[0].passwordHash = await pbkdf2('long enough', raw[0].passwordSalt, 80_000)
    delete raw[0].iterations
    localStorage.setItem('kestrel.accounts.v1', JSON.stringify(raw))

    await expect(signInLocalAccount('alex@example.com', 'long enough')).resolves.toMatchObject({
      email: 'alex@example.com',
      role: 'admin',
    })
    const upgraded = JSON.parse(localStorage.getItem('kestrel.accounts.v1') ?? '[]')
    expect(upgraded[0].iterations).toBe(600_000)
  })

  it('keeps the recovery code usable after a password-iteration upgrade', async () => {
    const created = await registerLocalAccount({
      name: 'Alex',
      email: 'alex@example.com',
      password: 'long enough',
    })
    const raw = JSON.parse(localStorage.getItem('kestrel.accounts.v1') ?? '[]')
    raw[0].passwordHash = await pbkdf2('long enough', raw[0].passwordSalt, 80_000)
    raw[0].recoveryHash = await pbkdf2(created.recoveryCode, raw[0].recoverySalt, 80_000)
    delete raw[0].iterations
    delete raw[0].recoveryIterations
    localStorage.setItem('kestrel.accounts.v1', JSON.stringify(raw))

    await signInLocalAccount('alex@example.com', 'long enough')
    const reset = await resetLocalPassword(
      'alex@example.com',
      created.recoveryCode,
      'a new password',
    )

    expect(reset.profile.email).toBe('alex@example.com')
    const upgraded = JSON.parse(localStorage.getItem('kestrel.accounts.v1') ?? '[]')
    expect(upgraded[0].iterations).toBe(600_000)
    expect(upgraded[0].recoveryIterations).toBe(600_000)
  })

  it('recovers a code left at the old iteration count by an earlier password upgrade', async () => {
    const created = await registerLocalAccount({
      name: 'Alex',
      email: 'alex@example.com',
      password: 'long enough',
    })
    const raw = JSON.parse(localStorage.getItem('kestrel.accounts.v1') ?? '[]')
    raw[0].passwordHash = await pbkdf2('long enough', raw[0].passwordSalt, 600_000)
    raw[0].recoveryHash = await pbkdf2(created.recoveryCode, raw[0].recoverySalt, 80_000)
    raw[0].iterations = 600_000
    delete raw[0].recoveryIterations
    localStorage.setItem('kestrel.accounts.v1', JSON.stringify(raw))

    await expect(
      resetLocalPassword('alex@example.com', created.recoveryCode, 'a new password'),
    ).resolves.toMatchObject({ profile: { email: 'alex@example.com' } })
  })

  it('reports a storage failure instead of pretending the account was saved', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota exceeded')
      },
    })
    await expect(
      registerLocalAccount({
        name: 'Alex',
        email: 'alex@example.com',
        password: 'long enough',
      }),
    ).rejects.toThrow(/Could not save the local desk/)
  })

  it('still reads a legacy desk when the admin bootstrap cannot be persisted', async () => {
    await registerLocalAccount({
      name: 'Alex',
      email: 'alex@example.com',
      password: 'long enough',
    })
    const raw = JSON.parse(localStorage.getItem('kestrel.accounts.v1') ?? '[]')
    delete raw[0].role
    delete raw[0].iterations
    const stored = JSON.stringify(raw)
    vi.stubGlobal('localStorage', {
      getItem: () => stored,
      setItem: () => {
        throw new Error('read only')
      },
      removeItem: () => undefined,
    })

    expect(listLocalAccounts()).toMatchObject([{ email: 'alex@example.com', role: 'admin' }])
  })

  it('bootstraps the first desk as admin and manages local roles', async () => {
    const first = await registerLocalAccount({
      name: 'Alex',
      email: 'alex@example.com',
      password: 'long enough',
    })
    const second = await registerLocalAccount({
      name: 'Sam',
      email: 'sam@example.com',
      password: 'long enough',
    })

    expect(first.profile.role).toBe('admin')
    expect(second.profile.role).toBe('trader')
    expect(roleForEmail('alex@example.com')).toBe('admin')
    expect(listLocalAccounts()).toMatchObject([
      { email: 'alex@example.com', role: 'admin' },
      { email: 'sam@example.com', role: 'trader' },
    ])

    setLocalAccountRole('sam@example.com', 'admin')
    expect(roleForEmail('sam@example.com')).toBe('admin')
    setLocalAccountRole('alex@example.com', 'trader')
    expect(roleForEmail('alex@example.com')).toBe('trader')
    expect(() => setLocalAccountRole('sam@example.com', 'trader')).toThrow(/at least one admin/)
    expect(() => removeLocalAccount('sam@example.com')).toThrow(/at least one admin/)

    removeLocalAccount('alex@example.com')
    expect(listLocalAccounts().map((account) => account.email)).toEqual(['sam@example.com'])
  })

  it('honours the VITE_ADMIN_EMAILS allowlist', async () => {
    vi.stubEnv('VITE_ADMIN_EMAILS', 'boss@example.com, owner@example.com')
    const first = await registerLocalAccount({
      name: 'Sam',
      email: 'sam@example.com',
      password: 'long enough',
    })
    const boss = await registerLocalAccount({
      name: 'Boss',
      email: 'boss@example.com',
      password: 'long enough',
    })

    expect(first.profile.role).toBe('admin')
    expect(boss.profile.role).toBe('admin')
    expect(roleForEmail('owner@example.com')).toBe('admin')
    expect(() => setLocalAccountRole('boss@example.com', 'trader')).toThrow(/forced admin/)
  })

  it('builds local profiles for social providers and validates email', () => {
    expect(socialProfile('google')).toMatchObject({
      name: 'Google trader',
      provider: 'google',
      email: '',
    })
    expect(socialProfile('apple').provider).toBe('apple')
    expect(socialProfile('github').provider).toBe('github')
    expect(validEmail('alex@example.com')).toBe(true)
    expect(validEmail('not-an-email')).toBe(false)
  })
})
