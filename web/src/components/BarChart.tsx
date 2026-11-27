import { useState } from 'react'

// Single-series time bar chart: thin bars with 4px rounded tops anchored to
// the baseline, a 2px gap between bars, a recessive grid, one y-axis, and a
// hover tooltip whose hit target is the full column (bigger than the bar).
// One series, so no legend box: the card title names it. Values and labels
// use text tokens; only the mark wears the series colour.

export interface BarDatum {
  label: string
  value: number | null
  detail?: string
}

export function BarChart({ data, format = (v) => String(v), height = 180, ariaLabel }: { data: BarDatum[]; format?: (v: number) => string; height?: number; ariaLabel: string }) {
  const [hover, setHover] = useState<number | null>(null)
  const values = data.map((d) => d.value ?? 0)
  const rawMax = Math.max(1, ...values)
  const step = niceStep(rawMax / 3)
  const max = Math.ceil(rawMax / step) * step
  const ticks = [0, step, step * 2, max].filter((t, i, a) => t <= max && a.indexOf(t) === i)
  const W = 640
  const padL = 56
  const padB = 26
  const plotW = W - padL - 4
  const plotH = height - padB - 8
  const colW = plotW / Math.max(data.length, 1)
  const barW = Math.max(2, Math.min(28, colW - 2))
  const y = (v: number) => 8 + plotH - (v / max) * plotH
  const labelEvery = Math.ceil(data.length / 6)

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${height}`} className="w-full" role="img" aria-label={ariaLabel} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - 4} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth={1} />
            <text x={padL - 6} y={y(t) + 4} textAnchor="end" fontSize={14} fill="var(--ink-3)">
              {format(t)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const v = d.value ?? 0
          const x = padL + i * colW + (colW - barW) / 2
          const h = Math.max(0, y(0) - y(v))
          const r = Math.min(4, barW / 2, h)
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={0} aria-label={`${d.label}: ${d.value === null ? 'no data' : format(v)}`}>
              <rect x={padL + i * colW} y={8} width={colW} height={plotH} fill="transparent" />
              {h > 0 && (
                <path
                  d={`M${x},${y(0)} V${y(v) + r} Q${x},${y(v)} ${x + r},${y(v)} H${x + barW - r} Q${x + barW},${y(v)} ${x + barW},${y(v) + r} V${y(0)} Z`}
                  fill="var(--series-1)"
                  opacity={hover === null || hover === i ? 1 : 0.45}
                />
              )}
              {i % labelEvery === 0 && (
                <text x={padL + i * colW + colW / 2} y={height - 6} textAnchor="middle" fontSize={14} fill="var(--ink-3)">
                  {d.label}
                </text>
              )}
            </g>
          )
        })}
        <line x1={padL} x2={W - 4} y1={y(0)} y2={y(0)} stroke="var(--ink-3)" strokeWidth={1} />
      </svg>
      {hover !== null && data[hover] && (
        <div
          className="pointer-events-none absolute top-0 z-10 rounded-md border border-line bg-surface px-2 py-1 text-xs shadow-sm"
          style={{ left: `${((padL + hover * colW + colW / 2) / W) * 100}%`, transform: 'translateX(-50%)' }}
        >
          <p className="font-medium text-ink">{data[hover].label}</p>
          <p className="text-ink-2 tabular-nums">{data[hover].value === null ? 'No data' : format(data[hover].value!)}</p>
          {data[hover].detail && <p className="text-ink-3">{data[hover].detail}</p>}
        </div>
      )}
    </div>
  )
}

function niceStep(x: number) {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(x, 1e-9))))
  const n = x / p
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p
}
