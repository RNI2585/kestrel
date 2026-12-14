import type { StreamStatus } from './quoteStream'

export interface FeedHealth {
  at: number
  live: number
  stale: number
  sources: { name: string; detail: string; at?: number }[]
  failed: string[]
  stream: StreamStatus
  bridge: StreamStatus
  bridgeConfigured: boolean
}
