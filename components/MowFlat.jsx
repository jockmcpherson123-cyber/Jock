'use client'

// §7b Flat mow-direction clock — a drop-in for MowPattern on the Job Board and
// crew TV only (the Mowing tab keeps its own illustrated tiles). No gradients,
// shadows, textures or gold: a light disc, two flat green stripes and one
// yellow double-headed arrow along the cut line. Rotation follows the clock
// axis: 12–6 = 0°, 1–7 = 30°, 2–8 = 60°, 3–9 = 90°, 4–10 = 120°, 5–11 = 150°.
import { useId } from 'react'

export default function MowFlat({ step, size = 72 }) {
  const cid = useId().replace(/[:]/g, '')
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
  return (
    <span aria-hidden="true" style={{ display: 'inline-block', lineHeight: 0 }}>
      <svg width={size} height={size} viewBox="0 0 100 100">
        <clipPath id={`c${cid}`}><circle cx="50" cy="50" r="35" /></clipPath>
        <circle cx="50" cy="50" r="49" fill="#F1F3F5" />
        <g clipPath={`url(#c${cid})`}>
          <g transform={`rotate(${angle} 50 50)`}>{stripes}</g>
        </g>
        {/* Yellow double-headed arrow along the cut line */}
        <g transform={`rotate(${angle} 50 50)`} stroke="#FFD43B" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <line x1="50" y1="22" x2="50" y2="78" />
          <polyline points="43,30 50,22 57,30" />
          <polyline points="43,70 50,78 57,70" />
        </g>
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
