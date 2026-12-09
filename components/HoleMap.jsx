'use client'

// A stylised whole-hole map (green → approach → fairway → tees) drawn from
// above and striped to TODAY'S mow direction for each surface. Purely a
// showcase/at-a-glance piece — the real per-surface detail lives on the badges.
import { holeSVG, holeSVGVertical } from '@/lib/turfArt'
import { directionFor } from '@/lib/mowdir'
import { localDateISO } from '@/lib/dates'

export default function HoleMap({ courseInfo = {}, courseName = '', date, orientation = 'horizontal', contain = false }) {
  const d = date || localDateISO()
  const stepFor = (key) => directionFor(courseInfo, courseName, key, d)?.step || null
  const steps = {
    greenStep: stepFor('greens'),
    fairStep: stepFor('fairways'),
    apprStep: stepFor('approaches'),
    teeStep: stepFor('tees'),
  }
  let html = orientation === 'vertical'
    ? holeSVGVertical({ ...steps, width: 240 })
    : holeSVG({ ...steps, width: 680 })
  // `contain` makes the SVG scale to fit its box in BOTH dimensions (meet), so a
  // tall vertical hole stays whole inside a short/narrow area instead of cropping.
  if (contain) html = html.replace('width:100%;height:auto', 'width:100%;height:100%')
  const style = contain
    ? { lineHeight: 0, width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }
    : { lineHeight: 0, width: '100%' }
  return <div aria-hidden="true" style={style} dangerouslySetInnerHTML={{ __html: html }} />
}
