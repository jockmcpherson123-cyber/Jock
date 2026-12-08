'use client'

// §7b Flat mow-direction clock — a drop-in for MowPattern on the Job Board, the
// crew TV and the Mowing setup tab (the Mowing tab's big hole map keeps its own
// illustrated art). No gradients, shadows or textures: a light disc, flat green
// stripes and one yellow arrow. A straight axis step (12–6 … 5–11) draws a
// double-headed arrow along the cut line; a half-&-half step draws a two-tone
// disc with a yellow rotation swirl (clockwise / anti-clockwise).
import { useId } from 'react'

// Point on the clock face at a given hour (0–12), radius r, centred at 50,50.
const cp = (r, h) => { const d = (h * 30 * Math.PI) / 180; return [50 + r * Math.sin(d), 50 - r * Math.cos(d)] }
// Arrowhead triangle pointing in direction `ang` (radians).
const head = (x, y, ang, sz) => { const b = ang + Math.PI, s = 0.34; return `${x.toFixed(2)},${y.toFixed(2)} ${(x + sz * Math.cos(b - s)).toFixed(2)},${(y + sz * Math.sin(b - s)).toFixed(2)} ${(x + sz * Math.cos(b + s)).toFixed(2)},${(y + sz * Math.sin(b + s)).toFixed(2)}` }

export default function MowFlat({ step, size = 72 }) {
  const cid = useId().replace(/[:]/g, '')
  const isCircle = step && step.type === 'circle'
  const cw = isCircle ? step.dir !== 'acw' : true
  const a = step && (step.a ?? step.hour ?? step.from ?? null)
  const angle = a != null ? (Number(a) % 6) * 30 : 0
  const small = size < 96
  // Every hour marker on the face, so the cut line's endpoints are easy to read.
  const nums = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
  const R = 43 // number ring radius
  const stripes = []
  for (let i = 0; i < 12; i++) {
    stripes.push(<rect key={i} x={13 + i * 6} y={10} width={6} height={80} fill={i % 2 ? '#6FA83D' : '#8DBF52'} />)
  }
  // Half-&-half rotation swirl: two curved arrows around the outside.
  const segs = cw ? [[40, 165], [220, 345]] : [[165, 40], [345, 220]]
  const sweep = cw ? 1 : 0
  const rr = 30
  const swirl = segs.map(([s, e], i) => {
    const eShort = e - (cw ? 10 : -10)
    const [sx, sy] = cp(rr, s / 30)
    const [gx, gy] = cp(rr, eShort / 30)
    const [ex, ey] = cp(rr, e / 30)
    const ang = ((cw ? e : e + 180) * Math.PI) / 180
    return (
      <g key={i}>
        <path d={`M${sx.toFixed(2)},${sy.toFixed(2)} A${rr} ${rr} 0 0 ${sweep} ${gx.toFixed(2)},${gy.toFixed(2)}`} fill="none" stroke="#FFD43B" strokeWidth="4.2" strokeLinecap="round" />
        <polygon points={head(ex, ey, ang, 9)} fill="#FFD43B" />
      </g>
    )
  })
  return (
    <span aria-hidden="true" style={{ display: 'inline-block', lineHeight: 0 }}>
      <svg width={size} height={size} viewBox="0 0 100 100">
        <clipPath id={`c${cid}`}><circle cx="50" cy="50" r="35" /></clipPath>
        <circle cx="50" cy="50" r="49" fill="#F1F3F5" />
        <g clipPath={`url(#c${cid})`}>
          {isCircle ? (
            <>
              <rect x="0" y="0" width="50" height="100" fill="#6FA83D" />
              <rect x="50" y="0" width="50" height="100" fill="#8DBF52" />
            </>
          ) : (
            <g transform={`rotate(${angle} 50 50)`}>{stripes}</g>
          )}
        </g>
        {isCircle ? swirl : (
          /* Yellow double-headed arrow along the cut line */
          <g transform={`rotate(${angle} 50 50)`} stroke="#FFD43B" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" fill="none">
            <line x1="50" y1="22" x2="50" y2="78" />
            <polyline points="43,30 50,22 57,30" />
            <polyline points="43,70 50,78 57,70" />
          </g>
        )}
        {/* Fixed clock numbers (don't rotate) */}
        {nums.map((n) => {
          const t = (n % 12) * 30 * Math.PI / 180
          const x = 50 + R * Math.sin(t)
          const y = 50 - R * Math.cos(t)
          return <text key={n} x={x} y={y} fill="#1A1F36" fontFamily="Inter, system-ui, sans-serif" fontWeight="700" fontSize={small ? 8.5 : 9} textAnchor="middle" dominantBaseline="central">{n}</text>
        })}
      </svg>
    </span>
  )
}
