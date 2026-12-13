import { describe, expect, it } from 'vitest'
import { AUDIT_DEDUPE_MS, noteOnce } from '../audit'

describe('desk log dedupe', () => {
  it('collapses a condition that stays true across scans', () => {
    const once = noteOnce([], { kind: 'block', detail: 'Daily loss limit reached.', ts: 1000 })
    const twice = noteOnce(once, {
      kind: 'block',
      detail: 'Daily loss limit reached.',
      ts: 1000 + AUDIT_DEDUPE_MS - 1,
    })
    expect(twice).toBe(once)
  })

  it('keeps identical orders because each one is a distinct action', () => {
    const once = noteOnce([], {
      kind: 'order',
      detail: 'Deposited $5,000.00 into the paper account.',
      ts: 1000,
    })
    const twice = noteOnce(once, {
      kind: 'order',
      detail: 'Deposited $5,000.00 into the paper account.',
      ts: 1001,
    })
    expect(twice).toHaveLength(2)
  })

  it('logs the same condition again after the window', () => {
    const once = noteOnce([], { kind: 'feed', detail: 'Quote feed paused.', ts: 1000 })
    const later = noteOnce(once, {
      kind: 'feed',
      detail: 'Quote feed paused.',
      ts: 1000 + AUDIT_DEDUPE_MS,
    })
    expect(later).toHaveLength(2)
  })
})
