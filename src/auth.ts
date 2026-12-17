import type { Profile, ProfileRole } from './settings'

export type SocialProvider = 'google' | 'apple' | 'github'
export type AccountRole = ProfileRole

interface LocalAccount {
  name: string
  email: string
  passwordHash: string
  passwordSalt: string
  recoveryHash: string
  recoverySalt: string
  createdAt: number
  role: AccountRole
  iterations: number
  /** Recovery hashes may predate a password-iteration upgrade. */
  recoveryIterations: number
}

export interface LocalAccountSummary {
  name: string
  email: string
  createdAt: number
  role: AccountRole
}

const ACCOUNTS_KEY = 'kestrel.accounts.v1'
const REMEMBERED_EMAIL_KEY = 'kestrel.remembered-email.v1'
const ITERATIONS = 600_000
const LEGACY_ITERATIONS = 80_000
const PASSWORD_MIN = 8
const PASSWORD_MAX = 200

const SOCIAL_NAMES: Record<SocialProvider, string> = {
  google: 'Google',
  apple: 'Apple',
  github: 'GitHub',
}

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase().slice(0, 120)
}

export function validEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(value))
}

export function adminEmails(): string[] {
  return (import.meta.env.VITE_ADMIN_EMAILS ?? '')
    .split(',')
    .map((email: string) => normalizeEmail(email))
    .filter(Boolean)
}

export function isConfiguredAdmin(email: string): boolean {
  return adminEmails().includes(normalizeEmail(email))
}

function bootstrapAdmin(accounts: LocalAccount[]): LocalAccount[] {
  if (accounts.length === 0 || accounts.some((account) => account.role === 'admin')) return accounts
  const oldest = accounts.reduce((first, account) =>
    account.createdAt < first.createdAt ? account : first,
  )
  const next = accounts.map((account) =>
    account.email === oldest.email ? { ...account, role: 'admin' as const } : account,
  )
  try {
    writeAccounts(next)
  } catch {
    // A read-only store should still sign in; the role is correct for this session.
  }
  return next
}

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function requireCrypto(): void {
  if (!globalThis.crypto?.subtle || typeof globalThis.crypto.getRandomValues !== 'function') {
    throw new Error('Local accounts need a secure browser context (HTTPS or localhost).')
  }
}

function randomHex(size = 16): string {
  requireCrypto()
  const bytes = new Uint8Array(size)
  globalThis.crypto.getRandomValues(bytes)
  return bytesToHex(bytes)
}

function recoveryCode(): string {
  const raw = randomHex(8).toUpperCase()
  return `KSTL-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12)}`
}

function normalizeRecovery(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, '').slice(0, 64)
}

async function derive(secret: string, salt: string, iterations: number): Promise<string> {
  requireCrypto()
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const bits = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: new TextEncoder().encode(salt),
      iterations,
      hash: 'SHA-256',
    },
    key,
    256,
  )
  return bytesToHex(new Uint8Array(bits))
}

function readAccounts(): LocalAccount[] {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const accounts = parsed
      .filter(
        (
          item,
        ): item is Omit<LocalAccount, 'role' | 'iterations' | 'recoveryIterations'> & {
          role?: AccountRole
          iterations?: number
          recoveryIterations?: number
        } => {
          if (!item || typeof item !== 'object') return false
          const account = item as Partial<LocalAccount>
          return (
            typeof account.name === 'string' &&
            typeof account.email === 'string' &&
            typeof account.passwordHash === 'string' &&
            typeof account.passwordSalt === 'string' &&
            typeof account.recoveryHash === 'string' &&
            typeof account.recoverySalt === 'string' &&
            typeof account.createdAt === 'number' &&
            Number.isFinite(account.createdAt)
          )
        },
      )
      .map((account) => {
        const email = normalizeEmail(account.email)
        return {
          ...account,
          name: account.name.trim().slice(0, 40),
          email,
          role:
            isConfiguredAdmin(email) || account.role === 'admin'
              ? ('admin' as const)
              : ('trader' as const),
          iterations:
            typeof account.iterations === 'number' &&
            Number.isFinite(account.iterations) &&
            account.iterations >= 1 &&
            account.iterations <= 2_000_000
              ? Math.floor(account.iterations)
              : LEGACY_ITERATIONS,
          recoveryIterations:
            typeof account.recoveryIterations === 'number' &&
            Number.isFinite(account.recoveryIterations) &&
            account.recoveryIterations >= 1 &&
            account.recoveryIterations <= 2_000_000
              ? Math.floor(account.recoveryIterations)
              : typeof account.iterations === 'number' &&
                  Number.isFinite(account.iterations) &&
                  account.iterations >= 1 &&
                  account.iterations <= 2_000_000
                ? Math.floor(account.iterations)
                : LEGACY_ITERATIONS,
        }
      })
      .filter((account) => account.name.length > 0 && account.email.length > 0)
    return bootstrapAdmin(accounts)
  } catch {
    return []
  }
}

function writeAccounts(accounts: LocalAccount[]): void {
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts))
  } catch {
    throw new Error('Could not save the local desk in this browser. Check storage access.')
  }
}

/** Refuse to overwrite an unreadable account store with a new empty list. */
function assertAccountStoreReadable(): void {
  let raw: string | null
  try {
    raw = localStorage.getItem(ACCOUNTS_KEY)
  } catch {
    throw new Error('The local account store is not accessible in this browser.')
  }
  if (raw === null) return
  try {
    if (!Array.isArray(JSON.parse(raw))) throw new Error('not an array')
  } catch {
    throw new Error(
      'The local account store is unreadable. Clear site data or restore a backup before changing accounts.',
    )
  }
}

function findAccount(email: string): LocalAccount | undefined {
  const normalized = normalizeEmail(email)
  return readAccounts().find((account) => account.email === normalized)
}

function profileFor(account: LocalAccount): Profile {
  return {
    name: account.name,
    email: account.email,
    since: account.createdAt,
    provider: 'password',
    role: account.role,
  }
}

function validatePassword(password: string): void {
  if (password.length < PASSWORD_MIN) {
    throw new Error(`Use at least ${PASSWORD_MIN} characters for your password.`)
  }
  if (password.length > PASSWORD_MAX) {
    throw new Error(`Use no more than ${PASSWORD_MAX} characters for your password.`)
  }
}

export function hasLocalAccount(email: string): boolean {
  return Boolean(findAccount(email))
}

export function loadRememberedEmail(): string {
  try {
    return normalizeEmail(localStorage.getItem(REMEMBERED_EMAIL_KEY) ?? '')
  } catch {
    return ''
  }
}

export function rememberEmail(email: string): void {
  try {
    localStorage.setItem(REMEMBERED_EMAIL_KEY, normalizeEmail(email))
  } catch {
    // Remembering an email is optional.
  }
}

export function forgetRememberedEmail(): void {
  try {
    localStorage.removeItem(REMEMBERED_EMAIL_KEY)
  } catch {
    // Nothing to clear.
  }
}

export async function registerLocalAccount(input: {
  name: string
  email: string
  password: string
}): Promise<{ profile: Profile; recoveryCode: string }> {
  assertAccountStoreReadable()
  const name = input.name.trim().slice(0, 40)
  const email = normalizeEmail(input.email)
  if (!name) throw new Error('Enter a name for your desk.')
  if (!validEmail(email)) throw new Error('Enter a valid email address.')
  validatePassword(input.password)
  if (findAccount(email)) {
    throw new Error('A local desk already uses that email. Sign in instead.')
  }

  const passwordSalt = randomHex()
  const recoverySalt = randomHex()
  const code = recoveryCode()
  const accounts = readAccounts()
  if (accounts.some((account) => account.email === email)) {
    throw new Error('A local desk already uses that email. Sign in instead.')
  }
  const account: LocalAccount = {
    name,
    email,
    passwordHash: await derive(input.password, passwordSalt, ITERATIONS),
    passwordSalt,
    recoveryHash: await derive(normalizeRecovery(code), recoverySalt, ITERATIONS),
    recoverySalt,
    createdAt: Date.now(),
    role:
      isConfiguredAdmin(email) || !accounts.some((item) => item.role === 'admin')
        ? 'admin'
        : 'trader',
    iterations: ITERATIONS,
    recoveryIterations: ITERATIONS,
  }
  writeAccounts([...accounts, account])
  rememberEmail(email)
  return { profile: profileFor(account), recoveryCode: code }
}

export async function signInLocalAccount(email: string, password: string): Promise<Profile> {
  assertAccountStoreReadable()
  const account = findAccount(email)
  if (!account) {
    throw new Error('No local desk uses that email. Create one first.')
  }
  const hash = await derive(password, account.passwordSalt, account.iterations)
  if (hash !== account.passwordHash) {
    throw new Error('That password does not match this desk.')
  }
  if (account.iterations < ITERATIONS) {
    const passwordSalt = randomHex()
    const upgraded: LocalAccount = {
      ...account,
      passwordHash: await derive(password, passwordSalt, ITERATIONS),
      passwordSalt,
      iterations: ITERATIONS,
    }
    try {
      const all = readAccounts()
      if (all.some((item) => item.email === account.email)) {
        writeAccounts(all.map((item) => (item.email === account.email ? upgraded : item)))
      }
    } catch {
      // A successful sign-in should still work when storage is read-only.
    }
  }
  rememberEmail(account.email)
  return profileFor(account)
}

export async function changeLocalPassword(
  email: string,
  currentPassword: string,
  newPassword: string,
): Promise<Profile> {
  assertAccountStoreReadable()
  const account = findAccount(email)
  if (!account) throw new Error('That local desk no longer exists.')
  validatePassword(newPassword)
  const currentHash = await derive(currentPassword, account.passwordSalt, account.iterations)
  if (currentHash !== account.passwordHash) {
    throw new Error('That current password does not match this desk.')
  }
  const passwordSalt = randomHex()
  const next: LocalAccount = {
    ...account,
    passwordHash: await derive(newPassword, passwordSalt, ITERATIONS),
    passwordSalt,
    iterations: ITERATIONS,
  }
  writeAccounts(readAccounts().map((item) => (item.email === account.email ? next : item)))
  rememberEmail(account.email)
  return profileFor(next)
}

export async function resetLocalPassword(
  email: string,
  code: string,
  newPassword: string,
): Promise<{ profile: Profile; recoveryCode: string }> {
  assertAccountStoreReadable()
  const account = findAccount(email)
  if (!account) throw new Error('No local desk uses that email.')
  validatePassword(newPassword)
  const normalized = normalizeRecovery(code)
  const candidates = [...new Set([account.recoveryIterations, LEGACY_ITERATIONS, ITERATIONS])]
  let matched = false
  for (const iterations of candidates) {
    if ((await derive(normalized, account.recoverySalt, iterations)) === account.recoveryHash) {
      matched = true
      break
    }
  }
  if (!matched) {
    throw new Error('That recovery code does not match this desk.')
  }

  const passwordSalt = randomHex()
  const recoverySalt = randomHex()
  const nextRecoveryCode = recoveryCode()
  const next: LocalAccount = {
    ...account,
    passwordHash: await derive(newPassword, passwordSalt, ITERATIONS),
    passwordSalt,
    recoveryHash: await derive(normalizeRecovery(nextRecoveryCode), recoverySalt, ITERATIONS),
    recoverySalt,
    iterations: ITERATIONS,
    recoveryIterations: ITERATIONS,
  }
  writeAccounts(readAccounts().map((item) => (item.email === account.email ? next : item)))
  rememberEmail(account.email)
  return { profile: profileFor(next), recoveryCode: nextRecoveryCode }
}

export function updateLocalAccountName(email: string, name: string): Profile {
  assertAccountStoreReadable()
  const nextName = name.trim().slice(0, 40)
  if (!nextName) throw new Error('Enter a name for your desk.')
  const accounts = readAccounts()
  const target = accounts.find((account) => account.email === normalizeEmail(email))
  if (!target) throw new Error('That local desk no longer exists.')
  const next: LocalAccount = { ...target, name: nextName }
  writeAccounts(accounts.map((account) => (account.email === target.email ? next : account)))
  return profileFor(next)
}

export function listLocalAccounts(): LocalAccountSummary[] {
  return readAccounts()
    .slice()
    .sort((left, right) => left.createdAt - right.createdAt)
    .map((account) => ({
      name: account.name,
      email: account.email,
      createdAt: account.createdAt,
      role: account.role,
    }))
}

export function roleForEmail(email: string): AccountRole | null {
  const account = findAccount(email)
  if (account) return account.role
  return isConfiguredAdmin(email) ? 'admin' : null
}

export function setLocalAccountRole(email: string, role: AccountRole): void {
  assertAccountStoreReadable()
  const accounts = readAccounts()
  const target = accounts.find((account) => account.email === normalizeEmail(email))
  if (!target) throw new Error('That local desk no longer exists.')
  if (role === 'trader' && isConfiguredAdmin(email)) {
    throw new Error('That email is forced admin by VITE_ADMIN_EMAILS.')
  }
  if (target.role === 'admin' && role === 'trader') {
    const admins = accounts.filter((account) => account.role === 'admin')
    if (admins.length <= 1) throw new Error('Keep at least one admin desk.')
  }
  writeAccounts(
    accounts.map((account) => (account.email === target.email ? { ...account, role } : account)),
  )
}

export function removeLocalAccount(email: string): void {
  assertAccountStoreReadable()
  const accounts = readAccounts()
  const target = accounts.find((account) => account.email === normalizeEmail(email))
  if (!target) throw new Error('That local desk no longer exists.')
  if (
    target.role === 'admin' &&
    accounts.filter((account) => account.role === 'admin').length <= 1
  ) {
    throw new Error('Keep at least one admin desk.')
  }
  writeAccounts(accounts.filter((account) => account.email !== target.email))
  if (loadRememberedEmail() === target.email) forgetRememberedEmail()
}

export function socialProfile(provider: SocialProvider): Profile {
  return {
    name: `${SOCIAL_NAMES[provider]} trader`,
    email: '',
    since: Date.now(),
    provider,
    role: 'trader',
  }
}
