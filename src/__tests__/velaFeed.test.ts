import { describe, expect, it, vi } from 'vitest'
import { barsFromSeries } from '../velaBars'
import { KestrelFeed } from '../velaFeed'

describe('KestrelFeed', () => {
  it('serves the bars it was given', async () => {
    const feed = new KestrelFeed()
    const bars = barsFromSeries([100, 101, 102], '1H', 'line', Date.UTC(2026, 11, 13, 12))
    feed.setBars('AAPL', bars)

    const loaded = await feed.getBars('AAPL')
    expect(loaded).toHaveLength(3)
    expect(loaded[2].close).toBe(102)
    expect(loaded).not.toBe(bars)
  })

  it('updates the forming bar and pushes it to subscribers', () => {
    const feed = new KestrelFeed()
    const now = Date.UTC(2026, 11, 13, 12)
    const bars = barsFromSeries([100, 101, 102], '1H', 'line', now)
    feed.setBars('AAPL', bars)
    const listener = vi.fn()
    feed.subscribe('AAPL', '1m', listener)

    const next = feed.push('AAPL', 105, now)

    expect(next?.time).toBe(bars[2].time)
    expect(next?.high).toBe(105)
    expect(next?.low).toBe(102)
    expect(next?.close).toBe(105)
    expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({ close: 105 }))
  })

  it('detects a rescaled history that needs a chart reload', () => {
    const feed = new KestrelFeed()
    const bars = barsFromSeries([100, 101, 102], '1H', 'line', Date.UTC(2026, 11, 13, 12))
    feed.setBars('AAPL', bars)

    expect(feed.needsRebase('AAPL', 100)).toBe(false)
    expect(feed.needsRebase('AAPL', 150)).toBe(true)
    expect(feed.needsRebase('MSFT', 100)).toBe(true)
  })

  it('rolls to a new bar after the interval', async () => {
    const feed = new KestrelFeed()
    const now = Date.UTC(2026, 11, 13, 12)
    const bars = barsFromSeries([100, 101, 102], '1H', 'line', now)
    feed.setBars('AAPL', bars)

    const next = feed.push('AAPL', 104, now + 21 * 60 * 1000)

    expect(next?.time).toBeGreaterThan(bars[2].time)
    expect(next?.open).toBe(102)
    expect(next?.close).toBe(104)
    expect((await feed.getBars('AAPL')).length).toBe(4)
  })
})
