// ════════════════════════════════════════════════════════════════════════
//  Shared spray-sheet helpers.
//
//  Small pure helpers used by both the main app shell and the feature screens
//  (chemical library, inventory, sheet editor). Kept in a neutral lib module
//  so those screens can import them without importing SprayApp itself.
//  Moved verbatim from SprayApp.jsx — logic is unchanged.
// ════════════════════════════════════════════════════════════════════════

import { sheetBreakdown, lineAmounts, convertUnits } from '@/lib/calc'

// Rate bases the crew can pick from. "/ M" = per 1,000 sq ft, "/ A" = per acre.
export const BASIS_OPTIONS = ['oz / M', 'oz / A', 'lbs / M', 'lbs / A', 'g / M', 'g / A', 'gal / M', 'gal / A']

// Convert an amount in oz (fluid oz for liquids, weight oz for dry) into that
// product's stock unit. convertUnits() treats oz strictly as a fluid-volume
// unit, so it can't cross to lbs/kg/g for a dry product — hence this helper,
// which branches on weight vs volume.
export function ozToStockUnit(oz, prod) {
  const u = (prod && prod.unit) || 'oz'
  const n = Number(oz) || 0
  if (!n) return 0
  if (u === 'oz' || u === 'fl oz') return n
  if (u === 'lbs') return n / 16
  if (u === 'kg') return n * 0.0283495
  if (u === 'g') return n * 28.3495
  if (u === 'gal') return n / 128
  if (u === 'qt') return n / 32
  if (u === 'pt') return n / 16
  if (u === 'L') return n / 33.814
  if (u === 'ml') return n * 29.5735
  return n // 'each', 'bag', 'case', 'jug' and the like — no oz mapping, treat 1:1
}

export function sheetDeductions(sheet, area) {
  const map = {}
  const bd = sheetBreakdown(sheet, area)
  ;(sheet.products || []).filter((p) => p.product).forEach((p) => {
    const { total: amt, unit } = lineAmounts(parseFloat(p.rate), p.basis, bd, p.forceGal)
    if (amt == null) return
    map[p.product] = { name: p.product, unit, total: (map[p.product]?.total || 0) + amt }
  })
  return Object.values(map)
}

// Find the settings area for a sheet's area name, tolerating short/variant names
// (e.g. a sheet's "Blue Greens" matching the settings key "Blue Greens SprayBug
// 1.67gpm"). Returns the area object or null. Exact match wins first.
export function resolveArea(areas, name) {
  if (!areas) return null
  if (name && areas[name]) return areas[name]
  const keys = Object.keys(areas)
  if (!keys.length || !name) return null
  const n = String(name).toLowerCase()
  // Never let a Greens sheet borrow a Fairway's nozzle/rate: when the name has a
  // recognizable section, fuzzy matches must stay in that same section. Only if
  // no same-section area exists at all do we fall back to any match.
  const wantSec = soilSection(name)
  const sameSec = (x) => wantSec === 'Other' || soilSection(x) === wantSec
  const match = (pool) =>
    pool.find((x) => x.toLowerCase() === n) ||
    pool.find((x) => x.toLowerCase().startsWith(n)) ||
    pool.find((x) => x.toLowerCase().includes(n)) ||
    pool.find((x) => n.includes(x.toLowerCase()))
  const k = match(keys.filter(sameSec)) || match(keys)
  return k ? areas[k] : null
}

// A sheet can override the area's saved setup (whole sq ft, water rate, gal/tank,
// nozzle, psi) per sheet. Merge those onto the resolved area so every consumer —
// editor, operator sheet, print, inventory — uses the same effective numbers.
export function withSheetSetup(base, sheet) {
  const b = base || {}
  const nz = (v, d) => (v !== '' && v != null && !isNaN(Number(v)) ? Number(v) : d)
  // Use the sheet's own sq ft / gal-per-tank overrides when it has them, so a
  // sheet that changes the area it covers also recomputes its water rate.
  const sqftEff = nz(sheet?.sqft, b.sqft)
  const galTankEff = nz(sheet?.galTank, b.galTank)
  const implied = sqftEff && galTankEff ? Math.round((galTankEff / (sqftEff / 1000)) * 100) / 100 : ''
  return { ...b, sqft: sqftEff, galTank: galTankEff, nozzle: sheet?.nozzle ?? b.nozzle, psi: sheet?.psi ?? b.psi, waterRate: nz(sheet?.waterRate, implied) }
}

// Classify an area / hole name into a course section, for grouping soil tests.
export function soilSection(name) {
  const n = String(name || '').toLowerCase()
  if (/green/.test(n)) return 'Greens'
  if (/tee/.test(n)) return 'Tees'
  if (/fairway/.test(n)) return 'Fairways'
  if (/approach/.test(n)) return 'Approaches'
  if (/collar|surround/.test(n)) return 'Collars'
  if (/intermediate|inter\b/.test(n)) return 'Intermediate'
  if (/rough/.test(n)) return 'Rough'
  if (/native/.test(n)) return 'Natives'
  return 'Other'
}

// How much of a product is HELD — committed to approved sprays that haven't
// been filed yet. This is the ONE source for "held" everywhere (Inventory, the
// product page, the sheet short-stock check, Home and the approve screen), so
// On hand / Held / Available always agree. Available = on hand − held.
// A sheet counts toward held only while it's approved and not yet filed; filing
// moves it to stock (and clears the hold), cancelling releases it.
export function heldForProduct(name, unit = 'oz', sheets = [], areas = {}) {
  let held = 0
  ;(sheets || []).forEach((s) => {
    if (s.status !== 'approved' || s.stockDeducted || s.filedAt) return
    const area = withSheetSetup(resolveArea(areas, s.area) || {}, s)
    const d = sheetDeductions(s, area).find((x) => x.name === name)
    if (d) held += (d.unit === 'oz' || d.unit === 'fl oz') ? ozToStockUnit(d.total, { unit }) : convertUnits(d.total, d.unit, unit)
  })
  return Math.round(held * 100) / 100
}

// Make sure a pasted link has a scheme so it opens as an external site rather
// than a path inside our app.
export function normalizeUrl(u) {
  const s = String(u || '').trim()
  if (!s) return ''
  if (/^https?:\/\//i.test(s)) return s
  return `https://${s}`
}
