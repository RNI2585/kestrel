/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it } from 'vitest'
import {
  activeScopeId,
  adoptLegacyStorage,
  clearActiveScope,
  profileScopeId,
  readScopedItem,
  scopedStorageKey,
  setActiveScope,
  writeScopedItem,
} from '../localScope'

const trader = { provider: 'password' as const, email: 'trader@example.com', since: 10 }
const other = { provider: 'password' as const, email: 'other@example.com', since: 20 }

beforeEach(() => localStorage.clear())

describe('account-scoped local storage', () => {
  it('keeps a password account id stable and ignores case in the email', () => {
    expect(profileScopeId(trader)).toBe('email:trader@example.com')
    expect(profileScopeId({ ...trader, email: ' TRADER@Example.com ' })).toBe(
      'email:trader@example.com',
    )
  })

  it('uses a stable profile id for social accounts even when the email changes', () => {
    const social = { provider: 'google' as const, email: 'one@example.com', since: 123 }
    expect(profileScopeId(social)).toBe('profile:google:123')
    expect(profileScopeId({ ...social, email: 'two@example.com' })).toBe('profile:google:123')
  })

  it('does not let one profile read another profile value', () => {
    adoptLegacyStorage(trader)
    expect(writeScopedItem('kestrel.alerts.v1', '[1]')).toBe(true)
    expect(readScopedItem('kestrel.alerts.v1')).toBe('[1]')

    setActiveScope(other)
    expect(activeScopeId()).toBe('email:other@example.com')
    expect(readScopedItem('kestrel.alerts.v1')).toBeNull()

    setActiveScope(trader)
    expect(readScopedItem('kestrel.alerts.v1')).toBe('[1]')
  })

  it('moves legacy global data into the first profile only', () => {
    localStorage.setItem('kestrel.settings.v1', '{"maxDriftPct":0.5}')
    adoptLegacyStorage(trader)
    expect(readScopedItem('kestrel.settings.v1')).toBe('{"maxDriftPct":0.5}')

    setActiveScope(other)
    expect(readScopedItem('kestrel.settings.v1')).toBeNull()
    expect(scopedStorageKey('kestrel.settings.v1')).toContain('email%3Aother%40example.com')
  })

  it('falls back to the global key when no profile is active', () => {
    localStorage.setItem('kestrel.settings.v1', 'global')
    clearActiveScope()
    expect(readScopedItem('kestrel.settings.v1')).toBe('global')
  })
})
