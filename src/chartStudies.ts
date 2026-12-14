/** Moving-average studies for the price chart. Values before the first full window are null. */
export function simpleMovingAverage(values: number[], period: number): (number | null)[] {
  const span = Math.max(1, Math.floor(period))
  const out: (number | null)[] = []
  let sum = 0
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i]
    if (i >= span) sum -= values[i - span]
    out.push(i >= span - 1 ? sum / span : null)
  }
  return out
}

/**
 * An exponential average seeded with the first full SMA window, so the line
 * does not start at an arbitrary first sample.
 */
export function exponentialMovingAverage(values: number[], period: number): (number | null)[] {
  const span = Math.max(1, Math.floor(period))
  const out: (number | null)[] = new Array(values.length).fill(null)
  if (values.length < span) return out

  let seed = 0
  for (let i = 0; i < span; i += 1) seed += values[i]
  let previous = seed / span
  out[span - 1] = previous

  const weight = 2 / (span + 1)
  for (let i = span; i < values.length; i += 1) {
    previous += (values[i] - previous) * weight
    out[i] = previous
  }
  return out
}

/** Builds an SVG path, breaking the line across null warm-up values. */
export function studyPath(
  values: (number | null)[],
  x: (index: number) => number,
  y: (value: number) => number,
): string {
  let path = ''
  let drawing = false
  values.forEach((value, index) => {
    if (value === null) {
      drawing = false
      return
    }
    path += `${drawing ? 'L' : 'M'}${x(index).toFixed(2)},${y(value).toFixed(2)} `
    drawing = true
  })
  return path.trim()
}
