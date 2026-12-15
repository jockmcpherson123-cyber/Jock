// Pure calculation helpers — the working spray/fertilizer math from the
// prototype, unchanged. These have no database or UI dependencies, so the app,
// reports, and (later) the annual program builder can all share one source of
// truth for the numbers.

import { localDateISO } from './dates'
import { sheetApplied } from './applied'
import { computeFert } from './fert'

// Only pesticides carry a legal label-rate maximum. Fertilizers, wetting
// agents / adjuvants / surfactants, dyes and colorants have no label max, so
// they never get an over/under flag.
export function isPesticideType(type) {
  return !/fert|wetting|adjuvant|surfactant|\bdye\b|colou?rant/i.test(String(type || ''))
}

// The one over/under-label check, used by the Annual Program, the spray sheets
// and the Chemical Library so they always agree. Compares IN THE LABEL'S OWN
// UNIT (oz/M and/or oz/A) with NO upward tolerance — the label is the law —
// and returns 'over', 'under', or null. `rateM` is the rate in oz/1000 sqft.
export function labelFlag(prod, rateM) {
  if (!prod || rateM == null || !isFinite(rateM) || !isPesticideType(prod.type)) return null
  const num = (v) => (v != null && v !== '' && isFinite(Number(v)) ? Number(v) : null)
  const maxM = num(prod.labelMaxM), maxA = num(prod.labelMaxA)
  const minM = num(prod.labelMinM), minA = num(prod.labelMinA)
  const rateA = rateM * 43.56
  if (maxM != null && rateM > maxM) return 'over'
  if (maxA != null && rateA > maxA) return 'over'
  if (minM != null && rateM < minM) return 'under'
  if (minA != null && rateA < minA) return 'under'
  return null
}

// Is a product a DRY material (measured by weight → shown in lb/oz), vs a
// liquid (shown in gal/oz)? An explicit `dry` flag on the product wins; else a
// weight package unit or a dry formulation code decides. Shared so the program
// and the spray sheets format the same way.
export function isDryProduct(p) {
  if (p?.dry === true || p?.byWeight === true) return true
  if (p?.dry === false || p?.byWeight === false) return false
  if (p?.unit === 'lbs') return true
  const ju = String(p?.jugUnit || '').toLowerCase()
  if (ju === 'lb' || ju === 'lbs') return true
  const f = String(p?.formulation || p?.form || '').toUpperCase()
  return /\b(WDG|WG|WP|WSP|WSB|SG|SP|DF|DG|GR|GRANULAR|SOLUBLE\s*GRANULE|DRY)\b/.test(f)
}

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
}

// Convert a quantity from one unit to another.
// Volume units convert through milliliters; weight units convert through grams.
// "oz" is treated as a volume (fluid ounce) unit here, matching how the spray
// math uses it. Cross-converting weight <-> volume needs density, so that case
// is returned unchanged and flagged in the UI.
const ML_PER_UNIT = { 'fl oz': 29.5735, oz: 29.5735, pt: 473.176, qt: 946.353, gal: 3785.41, ml: 1, L: 1000 }
const G_PER_UNIT = { lbs: 453.592, kg: 1000, g: 1 }

const VOLUME_UNITS = Object.keys(ML_PER_UNIT)
const WEIGHT_UNITS = Object.keys(G_PER_UNIT)

export function convertUnits(qty, fromUnit, toUnit) {
  if (!qty || fromUnit === toUnit) return qty
  if (VOLUME_UNITS.includes(fromUnit) && VOLUME_UNITS.includes(toUnit)) {
    const ml = qty * ML_PER_UNIT[fromUnit]
    return Math.round((ml / ML_PER_UNIT[toUnit]) * 1000) / 1000
  }
  if (WEIGHT_UNITS.includes(fromUnit) && WEIGHT_UNITS.includes(toUnit)) {
    const g = qty * G_PER_UNIT[fromUnit]
    return Math.round((g / G_PER_UNIT[toUnit]) * 1000) / 1000
  }
  // weight <-> volume can't be converted without density — log as-is
  return qty
}

export function unitsAreCompatible(unitA, unitB) {
  const aIsVolume = VOLUME_UNITS.includes(unitA)
  const bIsVolume = VOLUME_UNITS.includes(unitB)
  const aIsWeight = WEIGHT_UNITS.includes(unitA)
  const bIsWeight = WEIGHT_UNITS.includes(unitB)
  return (aIsVolume && bIsVolume) || (aIsWeight && bIsWeight)
}

export function calcAmount(rate, basis, areaSqft, forceGal) {
  // Guard bad inputs: a missing basis (would crash on .includes), a negative or
  // non-finite rate, or a missing area — all return null instead of throwing or
  // producing a nonsense amount.
  if (!basis || !areaSqft || !Number.isFinite(Number(rate)) || Number(rate) < 0) return { value: null, unit: null }
  if (!rate) return { value: null, unit: null }
  const divisor = basis.includes('/ M') ? 1000 : 43560
  const raw = (rate * areaSqft) / divisor
  if (forceGal) {
    return { value: Math.round((raw / 128) * 10) / 10, unit: 'gal' }
  }
  if (basis.startsWith('gal')) return { value: Math.round(raw * 10) / 10, unit: 'gal' }
  if (basis.startsWith('lbs')) return { value: Math.round(raw * 10) / 10, unit: 'lbs' }
  // Grams basis ("g / M", "g / A"). Checked after "gal" so it isn't shadowed.
  if (basis.startsWith('g ') || basis.startsWith('g/')) return { value: Math.round(raw * 10) / 10, unit: 'g' }
  return { value: Math.round(raw), unit: 'oz' }
}

// Whole-area spray model: `wholeSqft` is the WHOLE area treated (not per-tank).
// Returns the product for the whole job (`total`) and for one tank of area
// `perTankSqft` (a full tank, or the partial last tank). Keeps calcAmount's
// rounding and unit.
export function amtPerTankTotal(rate, basis, wholeSqft, perTankSqft, forceGal) {
  const t = calcAmount(rate, basis, wholeSqft, forceGal)
  const per = calcAmount(rate, basis, (perTankSqft != null && perTankSqft > 0) ? perTankSqft : wholeSqft, forceGal)
  return { amt: per.value, unit: t.unit || per.unit, total: t.value }
}

// Break the whole job into whole tanks + the leftover partial — never rounded up
// or down. e.g. 1845 gal at 300/tank = 6 full tanks + a 45-gal partial. From the
// water rate (gal per 1,000 sq ft) and tank size.
export function tankBreakdown(wholeSqft, waterRateGalM, galTank, forceTanks = null) {
  const whole = Number(wholeSqft) || 0, wr = Number(waterRateGalM) || 0, gt = Number(galTank) || 0
  const totalMix = wr > 0 ? wr * (whole / 1000) : 0
  // Manual override: the user set the tank count by hand. Each tank is a FULL
  // tank at the full per-tank load, so N tanks multiply the amounts up — the
  // product total and water scale with the tank count, not the area. We expose
  // `effectiveSqft` (N full tanks' worth of coverage) for the TOTAL column.
  // A hand-set count may carry a partial last tank (e.g. 6.5 = 6 full + a half
  // tank), so don't floor it away — split it into full tanks + a remainder.
  const ft = Math.max(0, Math.round((Number(forceTanks) || 0) * 100) / 100)
  if (ft > 0) {
    const sqftPerTank = (wr > 0 && gt > 0) ? (gt / wr) * 1000 : whole
    const fullTanks = Math.floor(ft + 1e-6)
    const frac = Math.max(0, ft - fullTanks)
    const hasPartial = frac > 0.001
    const effectiveSqft = sqftPerTank * ft
    const tMix = gt > 0 ? gt * ft : (wr > 0 ? wr * (effectiveSqft / 1000) : 0)
    const remainderGal = hasPartial ? (gt > 0 ? Math.round(gt * frac * 10) / 10 : Math.round(wr * (sqftPerTank * frac / 1000) * 10) / 10) : 0
    const remainderSqft = hasPartial ? sqftPerTank * frac : 0
    const tanksToMix = fullTanks + (hasPartial ? 1 : 0)
    return { totalMix: Math.round(tMix * 10) / 10, fullTanks, remainderGal, sqftPerTank, remainderSqft, tanksToMix, effectiveSqft, whole, manual: true }
  }
  const fullTanks = gt > 0 ? Math.floor(totalMix / gt + 1e-6) : (totalMix > 0 ? 1 : 0)
  const remainderGal = gt > 0 ? Math.max(0, Math.round((totalMix - fullTanks * gt) * 10) / 10) : 0
  const sqftPerTank = wr > 0 && gt > 0 ? (gt / wr) * 1000 : whole
  const remainderSqft = wr > 0 ? (remainderGal / wr) * 1000 : 0
  const tanksToMix = fullTanks + (remainderGal > 0.05 ? 1 : 0)
  return { totalMix: Math.round(totalMix * 10) / 10, fullTanks, remainderGal, sqftPerTank, remainderSqft, tanksToMix, whole }
}

// The tank count for a sheet: the hand-set count when there is one, else the
// area's normal count (and 1 as a last resort). `area.sqft` is the area ONE
// tank covers, so the whole job is this many tanks' worth — not one tank.
export function effectiveTanks(sheet, area) {
  return Number(sheet?.tanks) > 0 ? Number(sheet.tanks) : (Number(area?.tanks) || 1)
}

// The tank breakdown for a whole sheet, honoring the effective tank count (with
// an optional partial last tank). One place so every surface splits tanks the
// same. Before, a sheet on the area's normal count fell back to a single tank
// here, so it printed/deducted 1/N of the real job.
export function sheetBreakdown(sheet, area) {
  return tankBreakdown(Number(area?.sqft) || 0, Number(area?.waterRate) || 0, Number(area?.galTank) || 0, effectiveTanks(sheet, area))
}

// The per-tank sq ft to charge a FULL tank: the full per-tank coverage when the
// count is hand-set (each tank is a full tank), else capped at the area.
export function fullTankSqft(bd) {
  const sp = bd?.sqftPerTank || 0
  if (sp <= 0) return bd?.whole || 0
  if (bd?.manual) return sp
  return Math.min(bd?.whole || sp, sp)
}

// Product for one full tank, the partial last tank, and the whole job — where
// the whole-job total is the SUM OF THE TANKS (full tanks × a full tank + the
// partial), so every figure reconciles: per-tank × tanks (+ partial) = total.
// Falls back to the whole area when the area can't be split into tanks (e.g. no
// water rate on file).
export function lineAmounts(rate, basis, bd, forceGal) {
  const full = calcAmount(rate, basis, fullTankSqft(bd), forceGal)
  const hasPartial = (bd?.remainderSqft || 0) > 0.5
  const partial = hasPartial ? calcAmount(rate, basis, bd.remainderSqft, forceGal) : { value: 0, unit: full.unit }
  const canSplit = (bd?.fullTanks || 0) > 0 || hasPartial
  if (!canSplit) {
    const w = calcAmount(rate, basis, bd?.whole || fullTankSqft(bd), forceGal)
    return { full: w.value, partial: null, total: w.value, unit: w.unit }
  }
  if (full.value == null) return { full: null, partial: null, total: null, unit: null }
  const total = Math.round((full.value * (bd.fullTanks || 0) + (partial.value || 0)) * 10) / 10
  return { full: full.value, partial: hasPartial ? partial.value : null, total, unit: full.unit || partial.unit }
}

// Amounts for one product line as rendered on a sheet: the amount for the tank
// being shown (`perTankSqft`: a full tank or the partial) plus the reconciling
// whole-job total. Single source of truth for the editor, viewer and printouts.
export function sheetLineAmts(rate, basis, bd, perTankSqft, forceGal) {
  const la = lineAmounts(rate, basis, bd, forceGal)
  const pt = calcAmount(rate, basis, (perTankSqft != null && perTankSqft > 0) ? perTankSqft : fullTankSqft(bd), forceGal)
  return { amt: pt.value, unit: pt.unit || la.unit, total: la.total }
}

export function fmtDate(d) {
  // A "YYYY-MM-DD" string parses as UTC midnight, which in US timezones renders
  // as the PREVIOUS day. Parse date-only strings as LOCAL midnight so the date
  // shown matches the date entered.
  const dt = (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) ? new Date(d + 'T00:00:00') : new Date(d)
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

// ── Measure-out helper ───────────────────────────────────────────────────────
// Turn a liquid amount into how to physically pour it: whole jugs of the
// product's container size, then a gallon + ounce remainder (measured with a
// 1-gal jug). e.g. 150 oz → "1 gal + 22 oz"; 7 gal in 2.5-gal jugs →
// "2 × 2.5 gal + 2 gal". `jug` is optional: { size, unit } of the product's
// bottle. Returns null when a plain readout (e.g. "40 oz") is already clear.
const OZ_PER = { oz: 1, 'fl oz': 1, floz: 1, gal: 128, gals: 128, gallon: 128, qt: 32, pt: 16, cup: 8, l: 33.814, ml: 0.033814 }
function toFlOz(v, unit) { const k = OZ_PER[String(unit || '').toLowerCase().trim()]; return k ? v * k : null }
function trimNum(n) { return (Math.round(n * 100) / 100).toString() }
function galOzStr(oz) {
  let g = Math.floor((oz + 0.001) / 128)
  let o = Math.round(oz - g * 128)
  // Rounding the remainder up can land on a full 128 oz (e.g. 383.6 → "2 gal +
  // 128 oz"); roll that into the next gallon so it reads "3 gal".
  if (o >= 128) { g += 1; o -= 128 }
  const parts = []
  if (g > 0) parts.push(`${g} gal`)
  if (o > 0) parts.push(`${o} oz`)
  return parts.length ? parts.join(' + ') : '0 oz'
}
export function measureOut(value, unit, jug) {
  if (value == null || value <= 0) return null
  const oz = toFlOz(value, unit)
  if (oz == null) return null // dry (lbs/g) or unknown — no liquid breakdown
  const jugOz = jug && jug.size > 0 ? toFlOz(jug.size, jug.unit || 'gal') : null
  // Product has its own jug/bottle and we've got at least one full one to pour.
  if (jugOz && jugOz > 0 && oz >= jugOz && Math.abs(jugOz - 128) > 0.5) {
    const whole = Math.floor(oz / jugOz)
    const rem = oz - whole * jugOz
    const parts = [`${whole} × ${trimNum(jug.size)} ${jug.unit || 'gal'}`]
    if (rem >= 1) parts.push(galOzStr(rem))
    return parts.join(' + ')
  }
  // Otherwise measure with a 1-gallon jug — only worth saying once it's a gallon+.
  if (oz < 128) return null
  return galOzStr(oz)
}

// Calculate lbs of N, P, K delivered by one product line on a sheet.
// Granular ferts: % of product WEIGHT (lbs). Liquid ferts: lbs of nutrient PER
// GALLON applied — % alone is meaningless for liquids since it ignores density.
export function calcNPK(p, products, areaSqft, tanks) {
  const prod = products.find((pr) => pr.name === p.product)
  if (!prod || prod.type !== 'Fertilizer') return { n: 0, p: 0, k: 0 }
  if (!areaSqft) return { n: 0, p: 0, k: 0 }
  const { value: amt, unit } = calcAmount(parseFloat(p.rate), p.basis, areaSqft, false)
  if (amt === null) return { n: 0, p: 0, k: 0 }
  const total = amt * (Number(tanks) || 1)

  if (prod.fertForm === 'liquid') {
    let totalGal = total
    if (unit === 'oz' || unit === 'fl oz') totalGal = convertUnits(total, unit, 'gal')
    if (unit === 'ml') totalGal = convertUnits(total, 'ml', 'gal')
    if (unit === 'lbs') return { n: 0, p: 0, k: 0 }
    // Pounds of nutrient per gallon: prefer the stored lbs/gal, but fall back to
    // density × guaranteed-analysis % so a liquid fert captured with only its
    // density and a percentage (e.g. Hydra-Cal) still counts its nitrogen.
    const density = Number(prod.density) || 0
    const perGal = (direct, pct) => {
      const d = Number(direct)
      if (d > 0) return d
      const pc = Number(pct)
      return density > 0 && pc > 0 ? density * (pc / 100) : 0
    }
    return {
      n: Math.round(totalGal * perGal(prod.nPerGal, prod.nPctCalc ?? prod.n) * 1000) / 1000,
      p: Math.round(totalGal * perGal(prod.pPerGal, prod.pPctCalc ?? prod.p) * 1000) / 1000,
      k: Math.round(totalGal * perGal(prod.kPerGal, prod.kPctCalc ?? prod.k) * 1000) / 1000,
    }
  }

  // Granular — percentage of product weight
  let totalLbs = total
  if (unit === 'oz' || unit === 'fl oz') totalLbs = total / 16
  if (unit === 'g') totalLbs = total / 453.592
  if (unit === 'gal' || unit === 'ml') return { n: 0, p: 0, k: 0 }
  return {
    n: Math.round(totalLbs * ((prod.n || 0) / 100) * 1000) / 1000,
    p: Math.round(totalLbs * ((prod.p || 0) / 100) * 1000) / 1000,
    k: Math.round(totalLbs * ((prod.k || 0) / 100) * 1000) / 1000,
  }
}

// Aggregate N/P/K across all APPLIED sheets (signed off in the field, not just
// approved), grouped by area + month.
export function aggregateNPK(sheets, products, areas, fertSheets = []) {
  const groups = {}
  const ensure = (areaName, month) => {
    const key = `${areaName}|${month}`
    if (!groups[key]) groups[key] = { area: areaName, month, n: 0, p: 0, k: 0, granN: 0, granP: 0, granK: 0, sheetCount: 0, sqft: areas[areaName]?.sqft || 0 }
    return groups[key]
  }
  sheets
    .filter((s) => sheetApplied(s))
    .forEach((sheet) => {
      const area = areas[sheet.area] || {}
      const month = sheet.date?.slice(0, 7) || 'unknown'
      const g = ensure(sheet.area, month)
      let hasFert = false
      ;(sheet.products || [])
        .filter((p) => p.product)
        .forEach((p) => {
          const { n, p: pVal, k } = calcNPK(p, products, area.sqft, effectiveTanks(sheet, area))
          if (n || pVal || k) hasFert = true
          g.n += n
          g.p += pVal
          g.k += k
        })
      if (hasFert) g.sheetCount += 1
    })
  // Granular fertilizer sheets (completed): lbs × analysis%, by area and month.
  ;(fertSheets || [])
    .filter((f) => f.status === 'complete' && f.area)
    .forEach((f) => {
      // Fert sheets date their application in `appDate` (spray sheets use `date`).
      const month = (f.appDate || f.date)?.slice(0, 7) || 'unknown'
      const g = ensure(f.area, month)
      const c = computeFert(f)
      g.n += c.totalN; g.p += c.totalP; g.k += c.totalK
      g.granN += c.totalN; g.granP += c.totalP; g.granK += c.totalK
      g.sheetCount += 1
    })
  const r3 = (x) => Math.round(x * 1000) / 1000
  return Object.values(groups)
    .filter((g) => g.n > 0 || g.p > 0 || g.k > 0)
    .map((g) => {
      const perM = g.sqft > 0 ? g.sqft / 1000 : 0
      return {
        ...g,
        n: r3(g.n), p: r3(g.p), k: r3(g.k),
        granN: r3(g.granN), granP: r3(g.granP), granK: r3(g.granK),
        sprayN: r3(g.n - g.granN), sprayP: r3(g.p - g.granP), sprayK: r3(g.k - g.granK),
        nPerM: perM > 0 ? r3(g.n / perM) : null,
        pPerM: perM > 0 ? r3(g.p / perM) : null,
        kPerM: perM > 0 ? r3(g.k / perM) : null,
      }
    })
    .sort((a, b) => b.month.localeCompare(a.month) || a.area.localeCompare(b.area))
}

// ── Full nutrient report (Playbooks-style) ───────────────────────────────────
// The 13 nutrients Playbooks tracks, in its column order. N/P/K read the
// product's existing fields; the rest come from a `guar` (granular %, by weight)
// / `guarGal` (liquid lb per gallon) object on the product, so no migration.
export const NUTRIENTS = [
  { key: 'n', label: 'N' }, { key: 'p', label: 'P' }, { key: 'k', label: 'K' },
  { key: 'ca', label: 'Ca' }, { key: 'mg', label: 'Mg' }, { key: 's', label: 'S' },
  { key: 'b', label: 'B' }, { key: 'cu', label: 'Cu' }, { key: 'fe', label: 'Fe' },
  { key: 'mn', label: 'Mn' }, { key: 'mo', label: 'Mo' }, { key: 'si', label: 'Si' }, { key: 'zn', label: 'Zn' },
]
export const MICRONUTRIENTS = NUTRIENTS.filter((x) => !['n', 'p', 'k'].includes(x.key))
const LEGACY_PCT = { n: 'n', p: 'p', k: 'k' }
const LEGACY_GAL = { n: 'nPerGal', p: 'pPerGal', k: 'kPerGal' }
const r4 = (x) => Math.round((Number(x) || 0) * 10000) / 10000
function zeroNut() { const o = {}; NUTRIENTS.forEach(({ key }) => { o[key] = 0 }); return o }

// Granular guaranteed-analysis percent (by weight) for one nutrient.
function pctOf(prod, key) {
  const g = prod?.guar && prod.guar[key]
  if (g != null && g !== '') return Number(g) || 0
  if (LEGACY_PCT[key] != null) return Number(prod?.[LEGACY_PCT[key]]) || 0
  return 0
}
// Liquid pounds-of-nutrient per gallon for one nutrient (stored, or density × %).
function perGalOf(prod, key, density) {
  const g = prod?.guarGal && prod.guarGal[key]
  if (g != null && g !== '') return Number(g) || 0
  if (LEGACY_GAL[key] != null) { const d = Number(prod?.[LEGACY_GAL[key]]); if (d > 0) return d }
  const pc = pctOf(prod, key)
  return density > 0 && pc > 0 ? density * (pc / 100) : 0
}
export function productHasAnalysis(prod) {
  return NUTRIENTS.some(({ key }) => pctOf(prod, key) > 0 || perGalOf(prod, key, Number(prod?.density) || 0) > 0)
}

// Can the Nutrient report actually TOTAL this fertilizer? Granular needs a % by
// weight; a liquid needs lb-per-gallon directly, or a density AND a % so
// density × % can be worked out. A liquid with only a % and no density can't be
// counted — that's what this catches, beyond productHasAnalysis.
export function productNutrientReady(prod) {
  if (!prod) return false
  if (prod.fertForm === 'liquid') {
    const hasPerGal = NUTRIENTS.some(({ key }) => {
      const g = prod.guarGal && prod.guarGal[key]
      if (g != null && g !== '' && Number(g) > 0) return true
      return LEGACY_GAL[key] != null && Number(prod[LEGACY_GAL[key]]) > 0
    })
    if (hasPerGal) return true
    const hasPct = NUTRIENTS.some(({ key }) => pctOf(prod, key) > 0)
    return (Number(prod.density) || 0) > 0 && hasPct
  }
  return NUTRIENTS.some(({ key }) => pctOf(prod, key) > 0)
}

// Why a fertilizer isn't ready — short reason for the save-block message.
export function nutrientGapReason(prod) {
  if (!prod || productNutrientReady(prod)) return null
  if (prod.fertForm === 'liquid') {
    const hasPct = NUTRIENTS.some(({ key }) => pctOf(prod, key) > 0)
    if (hasPct && !((Number(prod.density) || 0) > 0)) return 'needs a density (or lb/gal)'
    return 'needs its lb/gal analysis (or density + %)'
  }
  return 'needs its % analysis'
}

// The per-1,000-sq-ft amount of a rate, in the basis's own unit (oz / lbs / gal /
// g). Rate math only — no area rounding — so nutrient totals keep their precision.
function perMInUnit(rate, basis) {
  const r = Number(rate)
  if (!r || !basis) return { unit: null, perM: 0 }
  const perAcre = /\/\s*A/.test(basis)
  const perM = perAcre ? r / 43.56 : r
  const unit = String(basis).trim().toLowerCase().split(/[\s/]/)[0] // oz | lbs | gal | g
  return { unit, perM }
}

// Pounds of each nutrient delivered per 1,000 sq ft by one product line (a spray
// product line, {product, rate, basis}). Fertilizer or any product carrying an
// analysis counts; everything else returns zeros.
export function calcNutrients(line, products) {
  const out = zeroNut()
  const prod = (products || []).find((pr) => pr.name === line.product)
  if (!prod) return out
  const { unit, perM } = perMInUnit(parseFloat(line.rate), line.basis)
  if (!perM) return out
  const liquid = prod.fertForm === 'liquid'
  if (liquid) {
    let galPerM = 0
    if (unit === 'gal') galPerM = perM
    else if (unit === 'oz') galPerM = perM / 128
    else if (unit === 'g') return out
    else if (unit === 'lbs') return out
    const density = Number(prod.density) || 0
    NUTRIENTS.forEach(({ key }) => { out[key] = r4(galPerM * perGalOf(prod, key, density)) })
    return out
  }
  let lbsPerM = 0
  if (unit === 'lbs') lbsPerM = perM
  else if (unit === 'oz') lbsPerM = perM / 16
  else if (unit === 'g') lbsPerM = perM / 453.592
  else if (unit === 'gal') return out
  NUTRIENTS.forEach(({ key }) => { out[key] = r4(lbsPerM * pctOf(prod, key) / 100) })
  return out
}

// A full nutrient record, grouped area → month, with per-month, per-area-year and
// grand totals — like the Playbooks Nutrient report. Pounds per 1,000 sq ft.
// Source: sprays signed off as applied + completed granular fert sheets.
export function nutrientReport(sheets, products, areas, fertSheets = [], yearStr = null) {
  const inYear = (d) => !yearStr || String(d || '').slice(0, 4) === String(yearStr)
  const byAreaMonth = {} // "area|YYYY-MM" -> { rows: [], total }
  const ensure = (area, month) => {
    const k = `${area}|${month}`
    if (!byAreaMonth[k]) byAreaMonth[k] = { area, month, rows: [], total: zeroNut() }
    return byAreaMonth[k]
  }
  const addRow = (area, month, date, product, nut) => {
    const g = ensure(area, month)
    g.rows.push({ date, product, nut })
    NUTRIENTS.forEach(({ key }) => { g.total[key] = r4(g.total[key] + nut[key]) })
  }
  // Applied spray sheets.
  ;(sheets || []).filter((s) => sheetApplied(s) && inYear(s.date)).forEach((s) => {
    const month = String(s.date || '').slice(0, 7)
    ;(s.products || []).filter((p) => p.product).forEach((p) => {
      const nut = calcNutrients(p, products)
      if (NUTRIENTS.some(({ key }) => nut[key])) addRow(s.area, month, s.date, p.product, nut)
    })
  })
  // Completed granular fert sheets: lbs/M (the sheet rate) × the product's
  // analysis (library product for the micros; the sheet's own N-P-K as fallback).
  ;(fertSheets || []).filter((f) => f.status === 'complete' && f.area).forEach((f) => {
    const date = f.appDate || f.date
    if (!inYear(date)) return
    const month = String(date || '').slice(0, 7)
    const lbsPerM = Number(f.rate) || 0
    if (!lbsPerM) return
    const prod = (products || []).find((pr) => pr.name === f.product)
    const nut = zeroNut()
    NUTRIENTS.forEach(({ key }) => {
      let pct = prod ? pctOf(prod, key) : 0
      if (!pct && f.analysis && f.analysis[key] != null) pct = Number(f.analysis[key]) || 0
      nut[key] = r4(lbsPerM * pct / 100)
    })
    if (NUTRIENTS.some(({ key }) => nut[key])) addRow(f.area, month, date, f.product, nut)
  })

  // Group by area, order months, add per-area year totals and a grand total.
  const AREA_PRIORITY = ['greens', 'tees', 'approaches', 'fairways', 'rough', 'native', 'natives', 'intermediate', 'intermediates', 'driving range']
  const prio = (a) => { const i = AREA_PRIORITY.indexOf(String(a).toLowerCase()); return i < 0 ? 999 : i }
  const areasMap = {}
  Object.values(byAreaMonth).forEach((g) => { (areasMap[g.area] = areasMap[g.area] || []).push(g) })
  const grand = zeroNut()
  const areaList = Object.entries(areasMap).map(([area, months]) => {
    months.sort((a, b) => a.month.localeCompare(b.month))
    const yearTotal = zeroNut()
    months.forEach((m) => NUTRIENTS.forEach(({ key }) => { yearTotal[key] = r4(yearTotal[key] + m.total[key]) }))
    NUTRIENTS.forEach(({ key }) => { grand[key] = r4(grand[key] + yearTotal[key]) })
    return { area, months, yearTotal }
  }).sort((a, b) => prio(a.area) - prio(b.area) || a.area.localeCompare(b.area))
  return { areas: areaList, reportTotal: grand, year: yearStr }
}

// Explain, in plain terms, why fertilizer usage might NOT be showing up in the
// N-P-K report. Walks the same path aggregateNPK uses and collects the reasons
// a fertilizer line contributes zero, so the Reports page can tell the user what
// to fix instead of silently showing nothing.
export function npkDiagnostics(sheets, products, areas) {
  const prodByName = {}
  products.forEach((p) => { prodByName[p.name] = p })
  const liqPct = (p) => (Number(p.nPctCalc) || Number(p.n) || 0) || (Number(p.pPctCalc) || Number(p.p) || 0) || (Number(p.kPctCalc) || Number(p.k) || 0)
  const liqPerGal = (p) => (p.nPerGal || 0) || (p.pPerGal || 0) || (p.kPerGal || 0)
  const hasAnalysis = (p) =>
    p.fertForm === 'liquid'
      ? !!(liqPerGal(p) || (Number(p.density) > 0 && liqPct(p)))
      : !!((p.n || 0) || (p.p || 0) || (p.k || 0))
  // A liquid fert that has its % but no density (and no lb/gal) can't convert
  // volume → pounds — the real missing field is density, not the analysis.
  const missingDensityOnly = (p) => p.fertForm === 'liquid' && !liqPerGal(p) && !(Number(p.density) > 0) && !!liqPct(p)

  const missingAnalysis = new Set()
  const missingDensity = new Set()
  const notCountedSheets = new Set()
  const missingSqft = new Set()
  const basisIssue = new Set()

  ;(sheets || []).forEach((sheet) => {
    const fertLines = (sheet.products || []).filter((l) => {
      const p = prodByName[l.product]
      return p && p.type === 'Fertilizer' && l.rate
    })
    if (fertLines.length === 0) return
    // Mirror aggregateNPK: only applied sheets (submitted + signed + tanks
    // checked, or imported) count. Anything else is why the fertilizer is
    // missing from the report.
    if (!sheetApplied(sheet)) {
      notCountedSheets.add(`${sheet.area || 'Sheet'}${sheet.date ? ` · ${fmtDate(sheet.date)}` : ''}`)
      return
    }
    const area = areas[sheet.area] || {}
    fertLines.forEach((l) => {
      const p = prodByName[l.product]
      if (!hasAnalysis(p)) { (missingDensityOnly(p) ? missingDensity : missingAnalysis).add(p.name); return }
      if (!area.sqft) { missingSqft.add(sheet.area); return }
      const { n, p: pv, k } = calcNPK(l, products, area.sqft, effectiveTanks(sheet, area))
      if (!n && !pv && !k) basisIssue.add(p.name)
    })
  })

  return {
    missingAnalysis: [...missingAnalysis],
    missingDensity: [...missingDensity],
    notCountedSheets: [...notCountedSheets],
    missingSqft: [...missingSqft],
    basisIssue: [...basisIssue],
  }
}

// ── Resistance / rotation ───────────────────────────────────────────────────
const ROTATION_DEFAULT_DAYS = 21

function toTime(d) { return d ? new Date(`${d}T00:00:00`).getTime() : null }
export function daysBetween(a, b) {
  const ta = toTime(a)
  const tb = toTime(b)
  if (ta == null || tb == null) return null
  return Math.round((tb - ta) / 86400000)
}

// Build a rotation timeline per area from the sprays that actually happened
// (marked as sprayed — same rule the N-P-K report uses). Each entry is flagged `tooSoon` when the same
// chemical group hit that area again inside the product's rotation window.
export function rotationByArea(sheets, products) {
  const groupOf = {}
  const rotOf = {}
  products.forEach((p) => { groupOf[p.name] = (p.moaGroup || '').trim(); rotOf[p.name] = p.rotationDays || null })

  const byArea = {}
  ;(sheets || [])
    .filter((s) => sheetApplied(s))
    .forEach((s) => {
      ;(s.products || []).forEach((pr) => {
        const g = groupOf[pr.product]
        if (!g) return
        const area = s.area || 'Unassigned'
        ;(byArea[area] = byArea[area] || []).push({ date: s.date, group: g, product: pr.product, rotationDays: rotOf[pr.product] })
      })
    })

  Object.values(byArea).forEach((list) => {
    list.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))
    list.forEach((e, i) => {
      for (let j = i - 1; j >= 0; j--) {
        if (list[j].group === e.group) {
          const days = daysBetween(list[j].date, e.date)
          const win = e.rotationDays || ROTATION_DEFAULT_DAYS
          e.prev = { date: list[j].date, product: list[j].product, days }
          e.tooSoon = days != null && days <= win
          break
        }
      }
    })
  })
  return byArea
}

// For one sheet being built: which of its products repeat a chemical group that
// already hit this area recently (from other approved/completed sheets)?
export function rotationWarnings(sheet, sheets, products) {
  const groupOf = {}
  const rotOf = {}
  products.forEach((p) => { groupOf[p.name] = (p.moaGroup || '').trim(); rotOf[p.name] = p.rotationDays || null })

  const priors = (sheets || [])
    .filter((s) => s.id !== sheet.id && (s.status === 'approved' || s.completed) && s.area === sheet.area && s.date && (!sheet.date || s.date <= sheet.date))

  const out = []
  const seen = new Set()
  ;(sheet.products || []).forEach((pr) => {
    const g = groupOf[pr.product]
    if (!g || seen.has(pr.product)) return
    seen.add(pr.product)
    let best = null
    priors.forEach((s) => {
      ;(s.products || []).forEach((p2) => {
        if (groupOf[p2.product] !== g) return
        const days = daysBetween(s.date, sheet.date || s.date)
        if (days == null || days < 0) return
        if (!best || days < best.days) best = { days, date: s.date, product: p2.product }
      })
    })
    if (best) {
      const win = rotOf[pr.product] || ROTATION_DEFAULT_DAYS
      if (best.days <= win) out.push({ product: pr.product, group: g, days: best.days, window: win, prevProduct: best.product, prevDate: best.date })
    }
  })
  return out
}

// ── Reports hub ─────────────────────────────────────────────────────────────
// How much of each product was ACTUALLY applied (from sheets marked as
// sprayed), with per-area breakdown and application count.
export function productUsage(sheets, products, areas) {
  const prodType = {}
  products.forEach((p) => { prodType[p.name] = p.type })
  const map = {}
  ;(sheets || [])
    .filter((s) => sheetApplied(s))
    .forEach((s) => {
      const area = areas[s.area] || {}
      ;(s.products || []).filter((p) => p.product).forEach((p) => {
        const { value: amt, unit } = calcAmount(parseFloat(p.rate), p.basis, area.sqft, p.forceGal)
        if (amt == null) return
        // Convert every line to ounces (fl oz for liquids, weight oz for dry)
        // BEFORE summing, so lines logged in different units (one oz, one gal)
        // don't add raw. This total feeds Reorder and Deliveries Used/Left.
        const lineOz = toAppliedOz(amt, unit)
        if (lineOz == null) return
        const total = lineOz * effectiveTanks(s, area)
        if (!map[p.product]) map[p.product] = { name: p.product, type: prodType[p.product] || p.type || '', total: 0, unit: 'oz', apps: 0, byArea: {} }
        map[p.product].total += total
        map[p.product].apps += 1
        map[p.product].byArea[s.area] = (map[p.product].byArea[s.area] || 0) + total
      })
    })
  return Object.values(map).map((r) => ({ ...r, total: Math.round(r.total * 10) / 10 })).sort((a, b) => b.apps - a.apps || b.total - a.total)
}

// ── Cost / budget ────────────────────────────────────────────────────────────
// Cost per applied ounce for a product, derived from its case price and case
// size (costPerCase / ozPerCase). ozPerCase is stored in the same "ounce" the
// spray math applies in — fluid ounces for liquids, weight ounces for granular —
// so the division lines up. Returns null when the product has no pricing.
export function costPerOzOf(prod) {
  if (!prod) return null
  const cpc = Number(prod.costPerCase)
  const opc = Number(prod.ozPerCase)
  if (cpc > 0 && opc > 0) return cpc / opc
  return null
}

// Convert an applied amount to the ounce convention used by ozPerCase so the two
// can be multiplied. gal → fl oz (×128), lbs → weight oz (×16), oz stays as-is.
function toAppliedOz(total, unit) {
  if (unit === 'gal') return total * 128
  if (unit === 'lbs') return total * 16
  if (unit === 'g') return total / 28.3495
  if (unit === 'oz' || unit === 'fl oz') return total
  return null
}

// Dose a fertilizer by nitrogen: given a target lb N per 1,000 sq ft, work out the
// product rate that delivers it, from the product's own N analysis.
//   Granular: rate (lb/M)  = targetN ÷ (N% ÷ 100)
//   Liquid:   rate (gal/M) = targetN ÷ (lb N per gallon)
// Returns { rate, basis } rounded for entry, or null if the product has no usable
// N figure.
export function productRateForN(targetNperM, product) {
  const t = Number(targetNperM)
  if (!t || t <= 0 || !product) return null
  if (product.fertForm === 'liquid') {
    const npg = Number(product.nPerGal)
    if (!npg || npg <= 0) return null
    return { rate: Math.round((t / npg) * 1000) / 1000, basis: 'gal / M' }
  }
  const pct = Number(product.n)
  if (!pct || pct <= 0) return null
  return { rate: Math.round((t / (pct / 100)) * 1000) / 1000, basis: 'lbs / M' }
}

// What every spray has cost, from applied amount × cost-per-ounce. Rolls up per
// product, per area, and per month, and lists any products missing a case price
// so the report can tell the user exactly what to fill in — same pattern as the
// N-P-K diagnostics.
export function productCosts(sheets, products, areas) {
  const prodByName = {}
  ;(products || []).forEach((p) => { prodByName[p.name] = p })

  const perProduct = {}
  const byArea = {}
  const byMonth = {}
  const missing = new Set()
  let totalCost = 0

  ;(sheets || [])
    .filter((s) => sheetApplied(s))
    .forEach((s) => {
      const area = areas[s.area] || {}
      const month = (s.date || '').slice(0, 7)
      ;(s.products || []).filter((p) => p.product).forEach((p) => {
        const prod = prodByName[p.product]
        const { value: amt, unit } = calcAmount(parseFloat(p.rate), p.basis, area.sqft, p.forceGal)
        if (amt == null) return
        const total = amt * (s.tanks || 1)
        const cpo = costPerOzOf(prod)
        const oz = toAppliedOz(total, unit)
        if (cpo == null || oz == null) { missing.add(p.product); return }
        const cost = oz * cpo
        totalCost += cost
        if (!perProduct[p.product]) perProduct[p.product] = { name: p.product, type: prod?.type || p.type || '', cost: 0, apps: 0 }
        perProduct[p.product].cost += cost
        perProduct[p.product].apps += 1
        if (s.area) byArea[s.area] = (byArea[s.area] || 0) + cost
        if (month) byMonth[month] = (byMonth[month] || 0) + cost
      })
    })

  const round2 = (n) => Math.round(n * 100) / 100
  return {
    totalCost: round2(totalCost),
    rows: Object.values(perProduct).map((r) => ({ ...r, cost: round2(r.cost) })).sort((a, b) => b.cost - a.cost),
    byArea: Object.entries(byArea).map(([area, cost]) => ({ area, cost: round2(cost) })).sort((a, b) => b.cost - a.cost),
    byMonth: Object.entries(byMonth).map(([month, cost]) => ({ month, cost: round2(cost) })).sort((a, b) => b.month.localeCompare(a.month)),
    missing: [...missing],
  }
}

// Turn logged spray sheets into Annual-Program applications — one per product
// line of each applied sheet in the given year, linked back to its sheet so the
// program and the records stay tied together. Used to seed a year's program
// from history. Pure.
// A sheet counts as a logged spray for the historical rollup when it was
// completed or director-approved — bulk-imported history has no field signature,
// so the strict sheetApplied() gate (used for live agronomic banks) is too tight
// here. Matches how the cost/usage reports decide a spray "counts".
const isLoggedSpray = (s) => !!s && (s.completed || s.status === 'approved')

export function sheetsToApplications(sheets = [], year, products = []) {
  const prodByName = {}
  ;(products || []).forEach((p) => { prodByName[p.name] = p })
  const y = String(year)
  const apps = []
  ;(sheets || [])
    .filter((s) => isLoggedSpray(s) && s.area && String(s.date || '').slice(0, 4) === y)
    .forEach((s) => (s.products || []).filter((p) => p.product).forEach((p) => {
      const perAcre = /\/\s*A/.test(p.basis || '')
      const rate = parseFloat(p.rate)
      const n = Number.isFinite(rate) ? rate : null
      apps.push({
        area: s.area,
        product: p.product,
        basis: p.basis || 'oz / M',
        rateOzM: perAcre ? null : n,
        rateOzA: perAcre ? n : null,
        type: prodByName[p.product]?.type || null,
        target: p.target || '',
        plannedDate: s.date,
        linkedSheetId: s.id,
      })
    }))
  return apps
}

// Years that have applied spray sheets, newest first, with how many sprays each
// — so the UI can offer to build a program year from logged history.
export function sprayYears(sheets = []) {
  const counts = {}
  ;(sheets || []).filter((s) => isLoggedSpray(s) && s.date).forEach((s) => {
    const y = String(s.date).slice(0, 4)
    if (y.length === 4) counts[y] = (counts[y] || 0) + 1
  })
  return Object.entries(counts).map(([year, sprays]) => ({ year: Number(year), sprays })).sort((a, b) => b.year - a.year)
}

// The per-area rate (oz product / 1,000 sq ft) for a product on an area, or
// null when none is set. Area rates always read as "/ M"; the product's default
// Rate + Basis is the fallback (handled by the caller).
export function areaRate(product, area) {
  const r = product?.areaRates?.[area]
  return (r != null && r !== '' && isFinite(Number(r))) ? Number(r) : null
}

// The spray (carrier) volume in gallons per acre, DERIVED from the real setup
// so a legal record can never show an impossible figure: the water rate
// (gal per 1,000 sq ft) × 43.56 is the carrier volume per acre, independent of
// how many tanks the job takes. Falls back to a full tank over the area's
// acreage, then the area's hand-entered sprayRate. Returns null when unknown.
export function sprayRateGalAc(area) {
  const wr = Number(area?.waterRate) || 0
  if (wr > 0) return Math.round(wr * 43.56 * 10) / 10
  const sqft = Number(area?.sqft) || 0, galTank = Number(area?.galTank) || 0
  const acres = sqft > 0 ? sqft / 43560 : 0
  if (galTank > 0 && acres > 0) return Math.round((galTank / acres) * 10) / 10
  const s = Number(area?.sprayRate)
  return isFinite(s) && s > 0 ? s : null
}

// The area record for a (possibly fuzzy) area name: exact key first, then a
// starts-with / contains fallback, so a program area name ("Blue Greens")
// finds its Settings area even when spelled a little differently.
export function areaMatch(areas, name) {
  if (areas?.[name]) return areas[name]
  // Tolerate stray whitespace on either side so a spray saved as "Natives "
  // still finds the trimmed "Natives" area.
  const nTrim = String(name || '').trim()
  if (areas?.[nTrim]) return areas[nTrim]
  const keys = Object.keys(areas || {})
  const n = nTrim.toLowerCase()
  const k = keys.find((x) => x.trim().toLowerCase() === n)
    || keys.find((x) => x.trim().toLowerCase().startsWith(n))
    || keys.find((x) => x.trim().toLowerCase().includes(n))
  return k ? areas[k] : null
}
export function areaSqft(areas, name) {
  return Number(areaMatch(areas, name)?.sqft) || 0
}

// Does an area belong to the selected course? The single rule the whole app
// shares, so the course bar filters every screen the same way. Honors the
// area's explicit Course tag ('both' shows under every course); falls back to a
// first-word name match so untagged areas ("Blue Greens" → "Blue") still place.
// Empty course = no filter (everything matches).
export function areaInCourse(areas, name, course) {
  if (!course) return true
  const tok = (s) => String(s || '').trim().split(/\s+/)[0].toLowerCase()
  // Look up the tag tolerant of stray whitespace on the area name/key.
  const tag = (areas?.[name] ?? areas?.[String(name ?? '').trim()])?.course
  if (tag === 'both') return true
  if (tag) return tok(tag) === tok(course)
  // The Driving Range belongs to the Blue course (same convention the app uses
  // to colour it), so place it under Blue when it carries no explicit tag.
  if (/driving\s*range|\brange\b/i.test(String(name || ''))) return tok(course) === 'blue'
  return tok(name) === tok(course)
}

// One planned application's product amount (oz) for its area — the single source
// of truth shared by the Annual Program's Sheet view and its Early Order totals,
// so the two can never drift. oz = rate(oz/M) × area size(sqft)/1000 × tanks.
// The rate comes from the application (its own oz/M or oz/A), else the product's
// per-area rate for that area, else the product's default rate + basis. `tanks`
// is the application's multiplier (default 1; 0 = planned but skipped → 0 oz).
// Also returns the rate normalized to oz/M and the per-tank amount when the area
// has a tank size + water rate on file.
export function planAppOz(a, area, prod) {
  // Area (sq ft) is the area ONE TANK covers. A planned row may override it
  // (e.g. a partial-area spray), else use the Sprayer Area's per-tank size.
  const sqft = Number(a?.sqftPerTankOverride) > 0 ? Number(a.sqftPerTankOverride) : (Number(area?.sqft) || 0)
  if (!sqft) return null
  let oz = null, rateM = null
  if (a.rateOzM != null && a.rateOzM !== '') { rateM = Number(a.rateOzM); oz = rateM * (sqft / 1000) }
  else if (a.rateOzA != null && a.rateOzA !== '') { rateM = Number(a.rateOzA) / 43.56; oz = Number(a.rateOzA) * (sqft / 43560) }
  else {
    const ar = areaRate(prod, a.area)
    if (ar != null) { rateM = ar; oz = ar * (sqft / 1000) }
    else if (prod?.rate != null && prod?.rate !== '') {
      const perA = /\/\s*A/.test(prod.basis || '')
      rateM = perA ? Number(prod.rate) / 43.56 : Number(prod.rate)
      oz = Number(prod.rate) * (perA ? sqft / 43560 : sqft / 1000)
    }
  }
  if (oz == null || !isFinite(oz)) return null
  // Tanks: the planned row's own count (including 0 = planned-but-skipped),
  // else the Sprayer Area's Default Tanks, else 1. This is what multiplies a
  // single tank's product up to the whole spray — matching the plan workbook.
  const areaDef = area?.defaultTanks != null && area?.defaultTanks !== '' ? Number(area.defaultTanks)
    : (area?.tanks != null && area?.tanks !== '' ? Number(area.tanks) : null)
  const tRaw = a.tanks != null && a.tanks !== '' ? Number(a.tanks)
    : (areaDef != null ? areaDef : 1)
  const tanks = isFinite(tRaw) ? tRaw : 1
  const gt = Number(area?.galTank) || 0, wr = Number(area?.waterRate) || 0
  const perTankOz = (rateM != null && gt > 0 && wr > 0) ? rateM * ((gt / wr * 1000) / 1000) : null
  return { oz: oz * tanks, rateM, tanks, perTankOz }
}

// Dollar value of a product's stock on hand (stock × cost per ounce), or null
// when the product isn't priced. Used for the inventory value readout.
export function productStockValue(product) {
  const cpo = costPerOzOf(product)
  if (cpo == null) return null
  const oz = toAppliedOz(Number(product?.stock) || 0, product?.unit)
  if (oz == null) return null
  return Math.round(oz * cpo * 100) / 100
}

// ── Cost per area + per 1,000 sq ft / acre, month- and year-to-date ─────────
// Playbooks calls the normalized figure CPMA (cost per thousand/acre). Reuses
// productCosts' per-area spend (so the applied math stays in one place) and
// joins each area's square footage from Settings to normalize it. Only sprays
// that have actually gone out count (sheetApplied).
const SQFT_PER_ACRE = 43560
function windowCosts(sheets, products, areas, fromISO, today) {
  const scoped = (sheets || []).filter((s) => sheetApplied(s) && s.date && s.date >= fromISO && s.date <= today)
  const c = productCosts(scoped, products, areas)
  const r2 = (n) => Math.round(n * 100) / 100
  const perArea = c.byArea.map(({ area, cost }) => {
    const a = areas[area] || {}
    const sqft = Number(a.sqft) || (Number(a.acres) ? Number(a.acres) * SQFT_PER_ACRE : 0)
    const acres = sqft ? sqft / SQFT_PER_ACRE : 0
    return {
      area, cost,
      sqft: Math.round(sqft),
      per1000: sqft ? r2(cost / (sqft / 1000)) : null,
      perAcre: acres ? r2(cost / acres) : null,
    }
  })
  // Club-wide normalization uses the summed footage of the areas that were sprayed.
  const totalSqft = perArea.reduce((s, r) => s + (r.sqft || 0), 0)
  const totalAcres = totalSqft / SQFT_PER_ACRE
  return {
    total: c.totalCost,
    totalSqft,
    per1000: totalSqft ? r2(c.totalCost / (totalSqft / 1000)) : null,
    perAcre: totalAcres ? r2(c.totalCost / totalAcres) : null,
    perArea,
  }
}

// Forecast monthly spend from the annual program: price each PLANNED
// application (one pass across its area) the same way as actuals, grouped by
// the month it's planned for. Lets the cost report draw planned vs actual.
export function programForecastByMonth(apps = [], products = [], areas = {}) {
  const prodByName = {}
  ;(products || []).forEach((p) => { prodByName[p.name] = p })
  const byMonth = {}
  const missing = new Set()
  ;(apps || []).forEach((a) => {
    if (!a.plannedDate) return
    const area = areas[a.area] || {}
    const basis = a.basis || 'oz / M'
    const perAcre = /\/\s*A/.test(basis)
    const rate = Number(perAcre ? a.rateOzA : a.rateOzM)
    if (!rate || !area.sqft) return
    const { value, unit } = calcAmount(rate, basis, area.sqft)
    if (value == null) return
    const cpo = costPerOzOf(prodByName[a.product])
    const oz = toAppliedOz(value, unit)
    if (cpo == null || oz == null) { missing.add(a.product); return }
    // Price the WHOLE pass: one tank's product × the planned tank count (the
    // row's own count, else the area's default, else 1). A planned 0 = skipped.
    const tRaw = a.tanks != null && a.tanks !== '' ? Number(a.tanks)
      : (area?.tanks != null && area?.tanks !== '' ? Number(area.tanks) : 1)
    const tanks = isFinite(tRaw) ? tRaw : 1
    const month = a.plannedDate.slice(0, 7)
    byMonth[month] = (byMonth[month] || 0) + oz * tanks * cpo
  })
  const round2 = (n) => Math.round(n * 100) / 100
  return {
    byMonth: Object.entries(byMonth).map(([month, cost]) => ({ month, cost: round2(cost) })).sort((a, b) => a.month.localeCompare(b.month)),
    missing: [...missing],
  }
}

export function costCPMA(sheets, products, areas, today = localDateISO()) {
  const ytdFrom = `${today.slice(0, 4)}-01-01`
  const mtdFrom = `${today.slice(0, 7)}-01`
  return {
    today,
    ytd: windowCosts(sheets, products, areas, ytdFrom, today),
    mtd: windowCosts(sheets, products, areas, mtdFrom, today),
  }
}

// ── EIQ (Environmental Impact Quotient) ──────────────────────────────────────
// A relative environmental-load score for the spray program, using Cornell's
// public EIQ Field Use Rating: EIQ value × (% active ingredient) × amount of
// product applied. We store the EIQ value and % active ingredient per product;
// the applied amount comes from the same math the cost/usage reports use, so a
// product only scores once you've filled in its EIQ. Lower is better.
//
// The applied amount is converted to pounds of formulated product. Liquid gallons
// use a density (default 8.34 lb/gal — water) since the label rate is by volume;
// a product can override it with `densityLbGal`. It's an approximation, and the
// score is only ever meant to be read RELATIVELY (product vs product, month vs
// month), never as an absolute safety threshold.
const DEFAULT_DENSITY_LB_GAL = 8.34

export function toAppliedLbs(total, unit, densityLbGal = DEFAULT_DENSITY_LB_GAL) {
  if (total == null) return null
  const d = Number(densityLbGal) > 0 ? Number(densityLbGal) : DEFAULT_DENSITY_LB_GAL
  if (unit === 'lbs') return total
  if (unit === 'oz' || unit === 'fl oz') return total / 16   // weight-oz basis; fl oz ≈ same at ~water density
  if (unit === 'g') return total / 453.592
  if (unit === 'gal') return total * d
  if (unit === 'ml') return (total / 3785.41) * d
  return null
}

// EIQ field-use load for one applied amount of a product. Returns null when the
// product has no EIQ value or no % active ingredient set.
export function eiqLoadForAmount(prod, totalAmount, unit) {
  if (!prod) return null
  const eiq = Number(prod.eiq)
  const pct = Number(prod.activePct)
  if (!(eiq > 0) || !(pct > 0)) return null
  const lbs = toAppliedLbs(totalAmount, unit, prod.densityLbGal)
  if (lbs == null) return null
  return eiq * (pct / 100) * lbs
}

// Roll up the program's EIQ load from approved/completed sheets — total, per
// product, per area, per month — plus the pesticide products still missing an
// EIQ value or % active ingredient (so the report can say what to fill in).
// Mirrors productCosts so the two read the same way. Fertilizers and wetting
// agents are skipped — EIQ is a pesticide metric.
const NON_PESTICIDE = new Set(['Fertilizer', 'Wetting Agent', 'Biological'])

export function eiqLoad(sheets, products, areas) {
  const prodByName = {}
  ;(products || []).forEach((p) => { prodByName[p.name] = p })

  const perProduct = {}
  const byArea = {}
  const byMonth = {}
  const missing = new Set()
  let total = 0

  ;(sheets || [])
    .filter((s) => sheetApplied(s))
    .forEach((s) => {
      const area = areas[s.area] || {}
      const month = (s.date || '').slice(0, 7)
      ;(s.products || []).filter((p) => p.product).forEach((p) => {
        const prod = prodByName[p.product]
        const type = prod?.type || p.type || ''
        if (NON_PESTICIDE.has(type)) return
        const { value: amt, unit } = calcAmount(parseFloat(p.rate), p.basis, area.sqft, p.forceGal)
        if (amt == null) return
        const applied = amt * (s.tanks || 1)
        const load = eiqLoadForAmount(prod, applied, unit)
        if (load == null) { missing.add(p.product); return }
        total += load
        if (!perProduct[p.product]) perProduct[p.product] = { name: p.product, type, load: 0, apps: 0 }
        perProduct[p.product].load += load
        perProduct[p.product].apps += 1
        if (s.area) byArea[s.area] = (byArea[s.area] || 0) + load
        if (month) byMonth[month] = (byMonth[month] || 0) + load
      })
    })

  const r0 = (n) => Math.round(n)
  return {
    total: r0(total),
    rows: Object.values(perProduct).map((r) => ({ ...r, load: r0(r.load) })).sort((a, b) => b.load - a.load),
    byArea: Object.entries(byArea).map(([area, load]) => ({ area, load: r0(load) })).sort((a, b) => b.load - a.load),
    byMonth: Object.entries(byMonth).map(([month, load]) => ({ month, load: r0(load) })).sort((a, b) => b.month.localeCompare(a.month)),
    missing: [...missing],
  }
}

// Chronological log of every spray sheet, newest first.
export function sprayHistory(sheets) {
  return [...(sheets || [])]
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
    .map((s) => ({
      id: s.id,
      date: s.date,
      area: s.area,
      operator: s.completedBy || s.operator || '',
      status: s.completed ? 'Sprayed' : s.status,
      products: (s.products || []).filter((p) => p.product).map((p) => p.product),
      tanks: s.tanks,
    }))
}

// Days since each area was last sprayed (counts sprays marked as sprayed).
export function daysSinceByArea(sheets) {
  const last = {}
  ;(sheets || [])
    .filter((s) => sheetApplied(s) && s.date)
    .forEach((s) => { if (!last[s.area] || s.date > last[s.area]) last[s.area] = s.date })
  const today = localDateISO()
  return Object.entries(last)
    .map(([area, date]) => ({ area, date, days: daysBetween(date, today) }))
    .sort((a, b) => (b.days ?? -1) - (a.days ?? -1))
}

export function downloadCSV(rows, filename) {
  const csv = rows
    .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
    .join('\n')
  const blob = new Blob([csv], { type: 'text/csv' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
