export interface ChartWindow {
  /** Inclusive index of the first visible sample. */
  start: number
  /** Inclusive index of the last visible sample. */
  end: number
}

export const MIN_VISIBLE_POINTS = 12

export function clampWindow(start: number, end: number, total: number): ChartWindow {
  if (total <= 0) return { start: 0, end: 0 }
  const span = Math.max(1, Math.min(total, Math.round(end - start + 1)))
  const maxStart = Math.max(0, total - span)
  const nextStart = Math.min(maxStart, Math.max(0, Math.round(start)))
  return { start: nextStart, end: nextStart + span - 1 }
}

/** Zooms around a 0..1 pointer position. Null means the full series is visible. */
export function zoomWindow(
  window: ChartWindow,
  total: number,
  anchorRatio: number,
  factor: number,
): ChartWindow | null {
  const currentSpan = Math.max(1, window.end - window.start + 1)
  const nextSpan = Math.max(
    MIN_VISIBLE_POINTS,
    Math.min(total, Math.round(currentSpan * factor)),
  )
  if (nextSpan >= total) return null

  const anchor = Math.min(1, Math.max(0, anchorRatio))
  const anchorIndex = window.start + anchor * (currentSpan - 1)
  const start = Math.round(anchorIndex - anchor * (nextSpan - 1))
  return clampWindow(start, start + nextSpan - 1, total)
}

/** Pans by a fraction of the visible span; positive moves toward older samples. */
export function panWindow(window: ChartWindow, total: number, fraction: number): ChartWindow {
  const span = Math.max(1, window.end - window.start + 1)
  return clampWindow(window.start - fraction * span, window.end - fraction * span, total)
}
