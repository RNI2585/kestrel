import { useId } from 'react'

export default function Sparkline({
  data,
  color,
  synthetic = false,
}: {
  data: number[]
  color: string
  synthetic?: boolean
}) {
  const gradientId = useId().replace(/:/g, '')
  const width = 64
  const height = 22
  if (data.length < 2) return <span className="spark spark--empty" aria-hidden="true" />

  const min = Math.min(...data)
  const max = Math.max(...data)
  const span = max - min || 1
  const point = (p: number, i: number) => {
    const x = (i / Math.max(data.length - 1, 1)) * width
    const y = height - 1 - ((p - min) / span) * (height - 2)
    return [x, y] as const
  }
  const points = data.map((p, i) => point(p, i))
  const line = points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const area = `0,${height} ${line} ${width},${height}`
  const [lastX, lastY] = points[points.length - 1]

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
      className={`spark${synthetic ? ' spark--synthetic' : ''}`}
    >
      <title>{synthetic ? 'Simulated history' : 'Verified provider history'}</title>
      <defs>
        <linearGradient id={`spark-fill-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={area} fill={`url(#spark-fill-${gradientId})`} />
      <polyline
        points={line}
        fill="none"
        stroke={color}
        strokeWidth="1.2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle cx={lastX} cy={lastY} r="1.5" fill={color} />
    </svg>
  )
}
