import { readScopedItem, writeScopedItem } from './localScope'
import { SCHEMA_VERSION, parseState, withoutSecrets, type StoredState } from './storage'

const SYNC_KEY = 'kestrel.desk-sync.v1'
const REQUEST_TIMEOUT_MS = 12_000
const MAX_KEY_LENGTH = 256
// Keep the JSON snapshot below the 1 MB D1 row limit.
const MAX_SNAPSHOT_BYTES = 1_000_000

export interface DeskSyncConfig {
  url: string
  key: string
  /** When true the app pushes the current desk on a slow timer. */
  auto: boolean
  lastPushedAt?: number
  lastPulledAt?: number
}

export type SyncResult<T = undefined> =
  | ({ ok: true; message: string } & (T extends undefined ? { value?: undefined } : { value: T }))
  | { ok: false; error: string }

function isConfig(value: unknown): value is DeskSyncConfig {
  if (!value || typeof value !== 'object') return false
  const item = value as Partial<DeskSyncConfig>
  return (
    typeof item.url === 'string' && typeof item.key === 'string' && typeof item.auto === 'boolean'
  )
}

export function defaultSyncUrl(): string {
  const configured = (import.meta.env.VITE_DESK_SYNC_URL as string | undefined)?.trim()
  if (configured) return configured
  if (typeof window === 'undefined' || !/^https?:$/.test(window.location.protocol)) return ''
  return `${window.location.origin}/api/billing/state`
}

export function loadDeskSync(): DeskSyncConfig {
  try {
    const raw = readScopedItem(SYNC_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : null
    if (isConfig(parsed)) {
      return {
        url: parsed.url.trim(),
        key: parsed.key,
        auto: parsed.auto,
        ...(Number.isFinite(parsed.lastPushedAt) ? { lastPushedAt: parsed.lastPushedAt } : {}),
        ...(Number.isFinite(parsed.lastPulledAt) ? { lastPulledAt: parsed.lastPulledAt } : {}),
      }
    }
  } catch {
    // A broken sync config must not stop the desk from loading.
  }
  return { url: defaultSyncUrl(), key: '', auto: false }
}

export function saveDeskSync(config: DeskSyncConfig): boolean {
  return writeScopedItem(
    SYNC_KEY,
    JSON.stringify({
      url: config.url.trim(),
      key: config.key,
      auto: config.auto,
      ...(config.lastPushedAt ? { lastPushedAt: config.lastPushedAt } : {}),
      ...(config.lastPulledAt ? { lastPulledAt: config.lastPulledAt } : {}),
    }),
  )
}

/** A long random key is generated locally; the server only stores its hash. */
export function generateSyncKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function validSyncUrl(value: string): boolean {
  try {
    const url = new URL(value)
    if (url.username || url.password) return false
    if (url.protocol === 'https:') return true
    return url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)
  } catch {
    return false
  }
}

export function validSyncKey(value: string): boolean {
  return value.trim().length >= 16 && value.trim().length <= MAX_KEY_LENGTH
}

function snapshotPayload(state: StoredState): {
  version: number
  savedAt: string
  state: ReturnType<typeof withoutSecrets> & { version: number }
} {
  const safe = withoutSecrets(state)
  return {
    version: SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
    state: {
      version: SCHEMA_VERSION,
      ...safe,
      fills: safe.fills.slice(0, 80),
      history: safe.history.slice(0, 1200),
      orders: safe.orders.slice(0, 40),
      equity: safe.equity.slice(-240),
      audit: safe.audit.slice(0, 120),
    },
  }
}

async function request(
  config: DeskSyncConfig,
  method: 'GET' | 'PUT',
  body?: string,
): Promise<{ status: number; payload: unknown }> {
  if (!validSyncUrl(config.url)) throw new Error('Sync URL must be HTTPS or localhost.')
  if (!validSyncKey(config.key)) throw new Error('Sync key must be at least 16 characters.')
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const response = await fetch(config.url.trim(), {
      method,
      headers: {
        authorization: `Bearer ${config.key.trim()}`,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      ...(body ? { body } : {}),
      cache: 'no-store',
      credentials: 'omit',
      signal: controller.signal,
    })
    let payload: unknown = null
    try {
      payload = await response.json()
    } catch {
      payload = null
    }
    return { status: response.status, payload }
  } finally {
    window.clearTimeout(timer)
  }
}

function errorFrom(payload: unknown, status: number): string {
  if (payload && typeof payload === 'object' && 'error' in payload) {
    const message = (payload as { error?: unknown }).error
    if (typeof message === 'string' && message.trim()) return message
  }
  if (status === 401) return 'The sync key was rejected.'
  if (status === 404) return 'No snapshot is stored for this key yet.'
  if (status === 413) return 'The snapshot is larger than the server accepts.'
  if (status === 503) return 'The sync service is not configured on this host.'
  return `Sync service returned HTTP ${status}.`
}

function acknowledged(payload: unknown): boolean {
  return Boolean(
    payload && typeof payload === 'object' && (payload as { ok?: unknown }).ok === true,
  )
}

export async function testDeskSync(config: DeskSyncConfig): Promise<SyncResult> {
  try {
    const response = await request(config, 'GET')
    if (response.status === 200) {
      if (!acknowledged(response.payload))
        return { ok: false, error: 'The sync endpoint did not return a RAHADESK response.' }
      return { ok: true, message: 'Sync endpoint reached; a snapshot exists.' }
    }
    if (response.status === 404) {
      const json =
        response.payload && typeof response.payload === 'object' && 'error' in response.payload
      if (!json)
        return { ok: false, error: 'The sync endpoint did not return a RAHADESK response.' }
      return { ok: true, message: 'Sync endpoint reached; no snapshot is stored yet.' }
    }
    return { ok: false, error: errorFrom(response.payload, response.status) }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

export async function pushDeskSync(
  config: DeskSyncConfig,
  state: StoredState,
): Promise<SyncResult> {
  try {
    const body = JSON.stringify(snapshotPayload(state))
    if (new TextEncoder().encode(body).byteLength > MAX_SNAPSHOT_BYTES) {
      return { ok: false, error: 'The snapshot is larger than the sync service accepts.' }
    }
    const response = await request(config, 'PUT', body)
    if (response.status !== 200)
      return { ok: false, error: errorFrom(response.payload, response.status) }
    if (!acknowledged(response.payload))
      return { ok: false, error: 'The sync endpoint did not acknowledge the snapshot.' }
    return { ok: true, message: 'Snapshot pushed to the sync service.' }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

export async function pullDeskSync(config: DeskSyncConfig): Promise<SyncResult<StoredState>> {
  try {
    const response = await request(config, 'GET')
    if (response.status !== 200)
      return { ok: false, error: errorFrom(response.payload, response.status) }
    const payload = response.payload
    const snapshot =
      payload && typeof payload === 'object' && 'payload' in payload
        ? (payload as { payload?: unknown }).payload
        : payload
    const state =
      snapshot && typeof snapshot === 'object' && 'state' in snapshot
        ? (snapshot as { state?: unknown }).state
        : snapshot
    const parsed = parseState(JSON.stringify(state))
    if (!parsed) return { ok: false, error: 'The stored snapshot is not a usable desk state.' }
    return { ok: true, message: 'Snapshot pulled from the sync service.', value: parsed }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
