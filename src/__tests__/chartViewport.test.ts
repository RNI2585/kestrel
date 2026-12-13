import { describe, expect, it } from 'vitest'
import { clampWindow, panWindow, zoomWindow } from '../chartViewport'

describe('chart viewport', () => {
  it('keeps the visible window inside the series', () => {
    expect(clampWindow(-20, 10, 100)).toEqual({ start: 0, end: 30 })
    expect(clampWindow(90, 140, 100)).toEqual({ start: 49, end: 99 })
  })

  it('zooms around the pointer position', () => {
    const zoomed = zoomWindow({ start: 0, end: 99 }, 100, 0.5, 0.5)
    expect(zoomed).toEqual({ start: 25, end: 74 })

    const left = zoomWindow({ start: 0, end: 99 }, 100, 0, 0.5)
    expect(left).toEqual({ start: 0, end: 49 })
  })

  it('returns to the full series when zooming out far enough', () => {
    expect(zoomWindow({ start: 20, end: 79 }, 100, 0.5, 2)).toBeNull()
  })

  it('pans toward older samples without leaving the series', () => {
    expect(panWindow({ start: 20, end: 69 }, 100, 0.2)).toEqual({ start: 10, end: 59 })
    expect(panWindow({ start: 0, end: 49 }, 100, 1)).toEqual({ start: 0, end: 49 })
  })
})
