import type { Profile } from './settings'

/**
 * Local storage is shared by every profile in one origin. Account data is
 * namespaced by a stable profile id so signing into another desk cannot read
 * the previous trader's paper account, alerts, chart or billing state.
 */
const ACTIVE_ACCOUNT_KEY = 'kestrel.active-account.v1'
const MIGRATION_KEY = 'kestrel.scope-migration.v1'
const PROFILE_KEY = 'kestrel.profile.v1'
const LEGACY_PROFILE_KEY = 'meridian.profile.v1'

export const SCOPED_STORAGE_BASES = [
  'kestrel.terminal.v1',
  'kestrel.terminal.backup.v1',
  'kestrel.settings.v1',
  'kestrel.billing.v1',
  'kestrel.alerts.v1',
  'kestrel.stocks.v1',
  'kestrel.favorites.v1',
  'kestrel.chart.v1',
  'kestrel.chart.viewport.v1',
  'kestrel.chart.drawings.v1',
  'kestrel.reconciliation.v1',
  'kestrel.agent-history.v1',
  'kestrel.desk-sync.v1',
] as const

const LEGACY_ALIASES: Record<string, string> = {
  'kestrel.terminal.v1': 'meridian.terminal.v1',
  'kestrel.settings.v1': 'meridian.settings.v1',
}

type ScopeProfile = Pick<Profile, 'provider' | 'email' | 'since'>

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase().slice(0, 120)
}

/** A stable id that survives name and social-email edits. */
export function profileScopeId(profile: ScopeProfile | null | undefined): string | null {
  if (!profile) return null
  if (profile.provider === 'password' && profile.email) {
    return `email:${normalizeEmail(profile.email)}`
  }
  if (profile.provider) {
    const since =
      typeof profile.since === 'number' && Number.isFinite(profile.since)
        ? Math.floor(profile.since)
        : 0
    return `profile:${profile.provider}:${since}`
  }
  if (profile.email) return `email:${normalizeEmail(profile.email)}`
  return null
}

function readProfile(): ScopeProfile | null {
  for (const key of [PROFILE_KEY, LEGACY_PROFILE_KEY]) {
    try {
      const raw = localStorage.getItem(key)
      if (!raw) continue
      const parsed = JSON.parse(raw) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as ScopeProfile
      }
    } catch {
      // A malformed profile is handled by the normal profile loader.
    }
  }
  return null
}

/** The profile whose data is currently active, if any. */
export function activeScopeId(): string | null {
  try {
    const explicit = localStorage.getItem(ACTIVE_ACCOUNT_KEY)?.trim()
    if (explicit) return explicit
  } catch {
    // Storage may be unavailable; fall through to the profile pointer.
  }
  return profileScopeId(readProfile())
}

export function scopeKey(base: string, scopeId: string | null = activeScopeId()): string {
  return scopeId ? `${base}::${encodeURIComponent(scopeId)}` : base
}

export function scopedStorageKey(base: string): string {
  return scopeKey(base)
}

function migrationConsumed(): boolean {
  try {
    return localStorage.getItem(MIGRATION_KEY) === '1'
  } catch {
    return true
  }
}

function markMigrationConsumed(): void {
  try {
    localStorage.setItem(MIGRATION_KEY, '1')
  } catch {
    // A read-only store still works in memory.
  }
}

function copyLegacyIntoScope(scopeId: string): void {
  for (const base of SCOPED_STORAGE_BASES) {
    const target = scopeKey(base, scopeId)
    if (localStorage.getItem(target) !== null) continue
    const legacy = localStorage.getItem(base) ?? localStorage.getItem(LEGACY_ALIASES[base] ?? '')
    if (legacy !== null) localStorage.setItem(target, legacy)
  }
  markMigrationConsumed()
}

/**
 * Assigns the existing pre-scope desk to the first profile that signs in. Later
 * profiles start clean instead of inheriting another trader's account.
 */
export function adoptLegacyStorage(profile: ScopeProfile | null | undefined): string | null {
  const scopeId = profileScopeId(profile)
  if (!scopeId) return null
  try {
    localStorage.setItem(ACTIVE_ACCOUNT_KEY, scopeId)
    if (!migrationConsumed()) copyLegacyIntoScope(scopeId)
  } catch {
    // Storage access is optional; the in-memory desk still works.
  }
  return scopeId
}

export function setActiveScope(profile: ScopeProfile | null | undefined): string | null {
  const scopeId = profileScopeId(profile)
  try {
    if (scopeId) localStorage.setItem(ACTIVE_ACCOUNT_KEY, scopeId)
    else localStorage.removeItem(ACTIVE_ACCOUNT_KEY)
  } catch {
    // Nothing to persist.
  }
  return scopeId
}

export function clearActiveScope(): void {
  try {
    localStorage.removeItem(ACTIVE_ACCOUNT_KEY)
  } catch {
    // Nothing to clear.
  }
}

/** Reads a namespaced value, migrating the old global key exactly once. */
export function readScopedItem(base: string): string | null {
  try {
    const scopeId = activeScopeId()
    const key = scopeKey(base, scopeId)
    const current = localStorage.getItem(key)
    if (current !== null) return current
    if (scopeId && !migrationConsumed()) {
      copyLegacyIntoScope(scopeId)
      return localStorage.getItem(key)
    }
    return null
  } catch {
    return null
  }
}

export function writeScopedItem(base: string, value: string): boolean {
  try {
    localStorage.setItem(scopedStorageKey(base), value)
    return true
  } catch {
    return false
  }
}

export function removeScopedItem(base: string): boolean {
  try {
    localStorage.removeItem(scopedStorageKey(base))
    return true
  } catch {
    return false
  }
}
