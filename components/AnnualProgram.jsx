'use client'

// ── Annual Program ──────────────────────────────────────────────────────────
// The season-long spray plan: import it from the existing Excel pesticide plan,
// then browse it by area. (Editing individual applications, the early-order
// calculator and auto-populating spray sheets come in the next phase.)
import { useState, useEffect, useRef } from 'react'
import { Upload, Calendar, Trash2, Loader2, AlertTriangle, Check, FileSpreadsheet, Plus, ChevronDown, ChevronRight, CalendarDays, MapPin, DollarSign, Package, Pencil, ClipboardList, Gauge, LayoutGrid, Sparkles, TrendingUp, X } from 'lucide-react'
import * as db from '@/lib/db'
import { parseWorkbook } from '@/lib/importXlsx'
import { downloadCSV, areaMatch, planAppOz, sheetsToApplications, sprayYears, labelFlag, isDryProduct } from '@/lib/calc'
import { fetchSeasonDaily, fetchBreakdownTemps, gddSince } from '@/lib/weather'
import { buildPlanFromRecords, planToApplications, recordYears } from '@/lib/planbuilder'
import { buildProgram, toApplications, classifySurface, SURFACE_LABEL, grassesForSurface } from '@/lib/programgen'
import { fetchSiteClimate } from '@/lib/climate'
import { triggerStatus, describeTrigger, normalizeTrigger, TRIGGER_MODES, GDD_BASES, statusRank, coverageDays, isoAddDays } from '@/lib/triggers'
import { typeColorOf } from '@/lib/typeColors'
import { suppressionMap } from '@/lib/pgr'
import { sheetApplied } from '@/lib/applied'
import { localDateISO } from '@/lib/dates'
import { diseasesForProduct } from '@/lib/fungicides'
import { DEFAULT_TARGETS, sortByMixOrder } from '@/lib/defaults'
import { MultiSelect, SearchSelect } from '@/components/pickers'
import TankPlanner from '@/components/TankPlanner'
import ProductPerformance from '@/components/ProductPerformance'

// ── Coverage grid helpers ────────────────────────────────────────────────────
// Every application protects its area for a stretch (coverageDays). We paint the
// season WEEK BY WEEK — summer disease/weed pressure moves week to week, so
// months are too coarse to reveal a gap that opens and closes inside a month —
// and flag an *interior* uncovered week (one between covered weeks) as a gap.
// Weeks are 7-day buckets anchored to the Sunday on/before the first spray.
function weeksBetween(startIso, endIso) {
  const s = new Date(startIso + 'T00:00:00')
  s.setDate(s.getDate() - s.getDay()) // back up to Sunday
  const end = new Date(endIso + 'T00:00:00')
  const out = []
  for (let d = new Date(s); d <= end; d.setDate(d.getDate() + 7)) {
    const start = d.toISOString().slice(0, 10)
    out.push({ start, end: isoAddDays(start, 7) }) // [start, end)
  }
  return out
}
// Two-row header: the month spanning its weeks up top, and each week's actual
// date range (e.g. "29–4") underneath — you read the real dates, no counting.
function weekHeader(weeks) {
  const groups = []
  let prevKey = ''
  weeks.forEach((w) => {
    const d = new Date(w.start + 'T00:00:00')
    const key = `${d.getFullYear()}-${d.getMonth()}`
    if (key !== prevKey) { prevKey = key; groups.push({ label: d.toLocaleDateString('en-US', { month: 'long' }), span: 1 }) }
    else groups[groups.length - 1].span++
  })
  return { groups }
}
// A week's date range as day numbers, e.g. "29–4" for Sun 29 → Sat 4.
function weekRange(w) {
  const s = new Date(w.start + 'T00:00:00')
  const e = new Date(s); e.setDate(e.getDate() + 6)
  return `${s.getDate()}–${e.getDate()}`
}
// The applications whose protective window overlaps [cellStart, cellEnd) — i.e.
// what's actually protecting an area that week, for the tap-to-see-detail panel.
function appsCoveringWeek(items, cellStart, cellEnd) {
  return items.filter((a) => {
    const s = a.plannedDate || a.templateDate
    if (!s) return false
    return s < cellEnd && isoAddDays(s, coverageDays(a)) > cellStart
  })
}
function coverageRow(areaApps, weeks) {
  const spans = areaApps
    .map((a) => { const start = a.plannedDate || a.templateDate; return start ? { start, end: isoAddDays(start, coverageDays(a)) } : null })
    .filter(Boolean)
  const covered = (iso) => spans.some((s) => iso >= s.start && iso < s.end)
  const cells = weeks.map((w) => {
    let c = 0
    for (let i = 0; i < 7; i++) { if (covered(isoAddDays(w.start, i))) c++ }
    return { start: w.start, end: w.end, frac: c / 7 }
  })
  const firstOn = cells.findIndex((c) => c.frac > 0)
  const lastOn = cells.length - 1 - [...cells].reverse().findIndex((c) => c.frac > 0)
  return cells.map((c, i) => {
    let state = ''
    if (c.frac >= 0.6) state = 'on'
    else if (c.frac > 0) state = 'light'
    else if (firstOn !== -1 && i > firstOn && i < lastOn) state = 'gap'
    return { ...c, state }
  })
}
const COVER = '#6FA57C', COVER_LIGHT = '#BCD6C2', GAPCLR = '#E9D9D5'

// Status → chip colors for the Living Calendar. Semantic, separate from the
// program's green/gold accents.
const STATUS_STYLE = {
  overdue: { bg: '#F6E0DC', fg: '#B23A2E', label: 'Overdue' },
  due:     { bg: '#F6E0DC', fg: '#B23A2E', label: 'Due' },
  soon:    { bg: '#F6ECD4', fg: '#9A6B12', label: 'Coming up' },
  ok:      { bg: '#E4EFE5', fg: '#3A6B4A', label: 'On track' },
  none:    { bg: '#EEF1F4', fg: '#6B7280', label: 'No data' },
  done:    { bg: '#E8EAE6', fg: '#6B7280', label: 'Done' },
}

import { FOREST, FERN, GOLD, HAIR, PAPER, INK_2, AMBER } from '@/lib/theme'

// A live-status pill for an application/event in the Living Calendar.
function StatusChip({ status, size = 'sm' }) {
  if (!status) return null
  const s = STATUS_STYLE[status.state] || STATUS_STYLE.none
  const pad = size === 'lg' ? '4px 11px' : '3px 9px'
  const fs = size === 'lg' ? 12.5 : 11
  return (
    <span className="font-body font-bold rounded-full whitespace-nowrap" style={{ backgroundColor: s.bg, color: s.fg, padding: pad, fontSize: fs }}>
      {status.headline}
    </span>
  )
}

function fmtDate(d) {
  if (!d) return '—'
  return new Date(d + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

// Just the weekday, e.g. "Mon" — shown under the date on the sheet so the
// spray day is easy to place.
function fmtWeekday(d) {
  if (!d) return ''
  return new Date(d + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short' })
}

// A fuller date heading for the grouped view, e.g. "Mon · Mar 30, 2021".
function fmtDateHeading(d) {
  if (!d) return 'No date set'
  return new Date(d + 'T00:00:00').toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
  })
}

// Group a list of applications by planned date, preserving date order.
function groupByDate(list) {
  const groups = []
  const index = {}
  list.forEach((a) => {
    const key = a.plannedDate || 'none'
    if (index[key] == null) {
      index[key] = groups.length
      groups.push({ date: a.plannedDate || null, items: [] })
    }
    groups[index[key]].items.push(a)
  })
  return groups
}

// Sort key that pushes undated applications to the very end.
const dateKey = (a) => a.plannedDate || '9999-99-99'

// The 'YYYY-MM' month bucket for an application.
function monthKey(d) {
  return d ? d.slice(0, 7) : 'none'
}
function fmtMonth(key) {
  if (key === 'none') return 'Undated — tap a spray to set its date'
  const [y, m] = key.split('-')
  return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
}
function fmtMonthShort(key) {
  if (key === 'none') return 'Undated'
  const [y, m] = key.split('-')
  return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString('en-US', { month: 'short' })
}

// Group by month (date-ordered), each month carrying its date sub-groups.
function groupByMonth(list) {
  const sorted = [...list].sort((a, b) => dateKey(a).localeCompare(dateKey(b)))
  const groups = []
  const index = {}
  sorted.forEach((a) => {
    const key = monthKey(a.plannedDate)
    if (index[key] == null) { index[key] = groups.length; groups.push({ key, items: [] }) }
    groups[index[key]].items.push(a)
  })
  return groups
}

// Group by area (area-name order), each area date-sorted.
function groupByArea(list) {
  const byArea = {}
  list.forEach((a) => { (byArea[a.area] = byArea[a.area] || []).push(a) })
  return Object.keys(byArea).sort().map((area) => ({
    area,
    items: byArea[area].sort((a, b) => dateKey(a).localeCompare(dateKey(b))),
  }))
}

const uniqueDays = (items) => new Set(items.filter((a) => a.plannedDate).map((a) => a.plannedDate)).size

// A "spray event" = everything going on ONE area on ONE date (the tank mix).
// Groups the underlying one-row-per-product records into those events.
function groupByEvent(list) {
  const map = {}
  const order = []
  list.forEach((a) => {
    const key = `${a.area}||${a.plannedDate || 'none'}`
    if (!map[key]) { map[key] = { key, area: a.area, date: a.plannedDate || null, items: [] }; order.push(key) }
    map[key].items.push(a)
  })
  return order.map((k) => map[k])
}

let _rowSeq = 0
const rowKey = () => `r${Date.now()}_${_rowSeq++}`

const round1 = (n) => Math.round(n * 10) / 10

// Short label for a product on the tank banner — keep short names whole, else
// use the first word (e.g. "Secure Action" → "Secure", "Primo MAXX" → "Primo").
function shortName(name) {
  const n = String(name || '').trim()
  if (n.length <= 11) return n
  const first = n.split(/\s+/)[0]
  return first.length >= 4 ? first : n.slice(0, 11)
}

// Does an application carry its OWN tank count, so a "Both courses" area should
// use it instead of the combined Blue+Gold default? True when the user flagged
// it manual; when it's an explicit 0 (0 = none, and a both-courses area never
// auto-defaults to 0); or when it's a spare with a count set — spares are always
// hand-entered, never auto-defaulted, and older ones predate the manual flag.
function appOwnTanks(a) {
  if (a.tanksManual) return true
  if (a.tanks == null || a.tanks === '') return false
  if (Number(a.tanks) === 0) return true
  return a.kind === 'spare'
}

// Early Order: add up the whole program into how much of each product to buy,
// like the spreadsheet's Totals tab. For each planned application, total product
// (oz) = rate × the area's size × tanks. Then oz → cases using the product's
// case size, with a breakdown of ounces by area. No cost — quantities and cases only.
function computeEarlyOrder(apps, products, areas) {
  const prodByName = {}
  products.forEach((p) => { prodByName[p.name] = p })

  const perProduct = {}
  const areaSet = new Set()
  let missingSqft = false
  apps.forEach((a) => {
    const area = areaMatch(areas, a.area)
    if (!area?.sqft) { missingSqft = true; return }
    const prod = prodByName[a.product]
    const r = planAppOz(a, area, prod)
    let oz = r?.oz
    // Both-courses area (Rough: Blue 8 + Gold 9): order for the combined tanks
    // once, so Early Order matches the two per-course sheets and isn't counted
    // separately in each course tab.
    // Only fall back to the combined 8+9 when the row/spare has NO tank count of
    // its own. A manual count (tanksManual, 0 included) is already baked into
    // r.oz by planAppOz — so ×7 orders for 7 and a 0-tank spare orders nothing.
    const ct = area?.courseTanks && Object.keys(area.courseTanks).length >= 2 ? area.courseTanks : null
    if (ct && r?.rateM != null && !appOwnTanks(a)) {
      const sqft = Number(a.sqftPerTankOverride) > 0 ? Number(a.sqftPerTankOverride) : (Number(area.sqft) || 0)
      const combined = Object.values(ct).reduce((s, v) => s + (Number(v) || 0), 0)
      if (sqft > 0 && combined > 0) oz = r.rateM * (sqft / 1000) * combined
    }
    if (!oz || !isFinite(oz)) return
    areaSet.add(a.area)
    if (!perProduct[a.product]) perProduct[a.product] = { name: a.product, type: prodByName[a.product]?.type || a.type || 'Other', totalOz: 0, plannedOz: 0, spareOz: 0, byArea: {} }
    perProduct[a.product].totalOz += oz
    if (a.kind === 'spare') perProduct[a.product].spareOz += oz; else perProduct[a.product].plannedOz += oz
    perProduct[a.product].byArea[a.area] = (perProduct[a.product].byArea[a.area] || 0) + oz
  })

  const rows = Object.values(perProduct).map((r) => {
    const p = prodByName[r.name] || {}
    const ozPerCase = Number(p.ozPerCase) || 0
    const unit = p.unit || 'oz'
    const ozPerUnit = Number(p.ozPerUnit) || 0
    // Net the season need against what's already on the shelf, so we order the
    // gap — not the whole year over again. Stock is converted into the same oz
    // the season total is in.
    const onHandOz = stockToOz(p.stock, unit)
    const netOz = Math.max(0, r.totalOz - onHandOz)
    const casesExact = ozPerCase ? netOz / ozPerCase : null
    const casesToOrder = casesExact != null ? Math.ceil(casesExact) : null
    const totalInUnits = ozPerUnit ? r.totalOz / ozPerUnit : null
    const costPerCase = Number(p.costPerCase) || 0
    const estCost = casesToOrder != null && costPerCase ? Math.round(casesToOrder * costPerCase * 100) / 100 : null
    // A product that's in the order but has no case price is hiding real spend
    // from the total — flag it so the order can be trusted against the spreadsheet.
    const missingPrice = r.totalOz > 0 && !costPerCase
    // Split the ordered cases into planned vs spare for the "4 planned + 2 spare"
    // line and the cost split. Spare cases round from the spare oz; planned is
    // the remainder so the two always add to the cases actually ordered.
    const spareCases = ozPerCase && r.spareOz > 0 ? Math.min(casesToOrder || 0, Math.round(r.spareOz / ozPerCase)) : 0
    const plannedCases = casesToOrder != null ? Math.max(0, casesToOrder - spareCases) : null
    const spareCost = spareCases && costPerCase ? Math.round(spareCases * costPerCase * 100) / 100 : 0
    const plannedCost = estCost != null ? Math.max(0, Math.round((estCost - spareCost) * 100) / 100) : null
    // Label yearly maximum (total product per calendar year, set per product in
    // the Chemical Library). Compare the whole planned season total against it so
    // an over-plan is caught before anything is sprayed. ≥90% warns, >100% is over.
    const yearlyMax = Number(p.labelYearlyMax) || 0
    const yearlyPct = yearlyMax > 0 ? Math.round((r.totalOz / yearlyMax) * 100) : null
    const overYearly = yearlyMax > 0 && r.totalOz > yearlyMax
    return { ...r, company: (p.company || p.manufacturer || '').trim(), ozPerCase, unit, caseSize: p.caseSize || '', onHandOz, netOz, casesExact, casesToOrder, spareCases, plannedCases, spareCost, plannedCost, totalInUnits, costPerCase, estCost, missingCase: !ozPerCase, missingPrice, yearlyMax, yearlyPct, overYearly, costPerOz: ozPerCase && costPerCase ? Math.round((costPerCase / ozPerCase) * 1000) / 1000 : null }
  }).sort((a, b) => b.totalOz - a.totalOz)

  const areaList = [...areaSet].sort()
  const casesTotal = rows.reduce((s, r) => s + (r.casesToOrder || 0), 0)
  const estTotalCost = Math.round(rows.reduce((s, r) => s + (r.estCost || 0), 0) * 100) / 100
  const estSpareCost = Math.round(rows.reduce((s, r) => s + (r.spareCost || 0), 0) * 100) / 100
  const estPlannedCost = Math.round((estTotalCost - estSpareCost) * 100) / 100
  const hasSpares = rows.some((r) => r.spareCases > 0)
  const missingCaseCount = rows.filter((r) => r.missingCase).length
  const missingPriceRows = rows.filter((r) => r.missingPrice).map((r) => r.name)

  // Group by company (brand) so the Early Order can total spend per company —
  // the basis for manufacturer rebate programs. Unassigned products fall last.
  const byCompanyMap = {}
  rows.forEach((r) => {
    const key = r.company || '—'
    if (!byCompanyMap[key]) byCompanyMap[key] = { company: r.company, rows: [], estCost: 0, cases: 0 }
    byCompanyMap[key].rows.push(r)
    byCompanyMap[key].estCost = Math.round((byCompanyMap[key].estCost + (r.estCost || 0)) * 100) / 100
    byCompanyMap[key].cases += (r.casesToOrder || 0)
  })
  const companies = Object.values(byCompanyMap).sort((a, b) => (b.estCost - a.estCost) || (a.company === '' ? 1 : b.company === '' ? -1 : a.company.localeCompare(b.company)))
  const hasCompanies = rows.some((r) => r.company)

  // Cost by Type and by Area, like the sheet's Early Order tab. Each product's
  // cost is apportioned to its areas by that area's share of the product's oz.
  const typeCost = {}, areaCost = {}
  rows.forEach((r) => {
    typeCost[r.type || 'Other'] = Math.round(((typeCost[r.type || 'Other'] || 0) + (r.estCost || 0)) * 100) / 100
    const tot = r.totalOz || 0
    if (r.estCost && tot > 0) Object.entries(r.byArea).forEach(([ar, oz]) => { areaCost[ar] = Math.round(((areaCost[ar] || 0) + r.estCost * (oz / tot)) * 100) / 100 })
  })
  const byTypeCost = Object.entries(typeCost).filter(([, v]) => v > 0).map(([type, cost]) => ({ type, cost })).sort((a, b) => b.cost - a.cost)
  const byAreaCost = Object.entries(areaCost).filter(([, v]) => v > 0).map(([area, cost]) => ({ area, cost: Math.round(cost) })).sort((a, b) => b.cost - a.cost)
  const yearlyMaxFlags = rows.filter((r) => r.yearlyPct != null && r.yearlyPct >= 90).map((r) => ({ name: r.name, pct: r.yearlyPct, over: r.overYearly, totalOz: Math.round(r.totalOz), max: r.yearlyMax, unit: r.unit })).sort((a, b) => b.pct - a.pct)
  return { rows, companies, hasCompanies, byTypeCost, byAreaCost, areaList, casesTotal, estTotalCost, estSpareCost, estPlannedCost, hasSpares, missingCaseCount, missingPriceRows, missingSqft, yearlyMaxFlags }
}

// Convert a stock amount into ounces so it can be netted against a season total.
// Liquids go through fluid ounces, dry products through weight ounces — matching
// how "oz per case" is stored for each.
function stockToOz(stock, unit) {
  const q = Number(stock)
  if (!q || q <= 0) return 0
  const vol = { gal: 128, qt: 32, pt: 16, 'fl oz': 1, oz: 1, L: 33.814, ml: 0.033814 }
  const wt = { lbs: 16, kg: 35.274, g: 0.035274 }
  if (vol[unit] != null) return q * vol[unit]
  if (wt[unit] != null) return q * wt[unit]
  return 0
}

// A distinct color per product type for quick visual scanning.
function typeColor(type) {
  return {
    Fungicide: '#3A6B4A', Herbicide: '#D97706', Insecticide: '#DC2626',
    'Growth Reg': '#7C3AED', Fertilizer: '#2563EB', Biological: '#0D9488',
    'Wetting Agent': '#64748B',
  }[type] || '#94A3B8'
}

// Editable spreadsheet grid for the Annual Program Sheet view — one row per
// planned spray. Rate/cost cells route through a confirm (nothing changes by
// accident); library cells (case size, oz/case, cost/case) edit the product for
// every row; totals recompute live from the same calculator the plan uses. Rows
// tied to an already-sprayed sheet are locked.
function ProgramGrid({ apps = [], spares = [], products = [], areas = {}, year, areaName, doneSheetIds, onCommit, onCommitProduct, requestConfirm, saved = {}, onPrintAll, onAddSpare, printMode = false }) {
  const [draft, setDraft] = useState({})
  const [showMore, setShowMore] = useState(false) // app-only columns (Total Area, +150 gal), off by default
  const printArea = () => {
    if (typeof document === 'undefined') return
    document.body.classList.add('ap-printing')
    const done = () => { document.body.classList.remove('ap-printing'); window.removeEventListener('afterprint', done) }
    window.addEventListener('afterprint', done)
    setTimeout(() => window.print(), 60)
    setTimeout(done, 60000)
  }
  const touchedRef = useRef(new Set()) // cell groups the user actually typed in
  const skipRef = useRef(new Set())    // cells whose next blur must NOT commit (Esc)
  const prodByName = {}
  products.forEach((p) => { prodByName[p.name] = p })
  const K = (id, f) => `${id}:${f}`
  const g = (a, f, fb) => { const k = K(a.id, f); return k in draft ? draft[k] : fb }
  const setD = (a, f, v) => setDraft((d) => ({ ...d, [K(a.id, f)]: v }))
  const clr = (a, ...fs) => setDraft((d) => { const n = { ...d }; fs.forEach((f) => delete n[K(a.id, f)]); return n })
  const isDry = (p) => isDryProduct(p)
  const num = (v) => (v === '' || v == null || !isFinite(Number(v)) ? null : Number(v))
  const r3 = (v) => (v == null || !isFinite(Number(v)) ? null : Math.round(Number(v) * 1000) / 1000)
  const r2 = (v) => (v == null || !isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100)
  const ozA = (m) => (m == null || !isFinite(Number(m)) ? '' : Math.round(Number(m) * 43.56 * 100) / 100) // oz/A shown to 2 decimals (spreadsheet style)
  // The library's label rate text, as the spreadsheet shows it (e.g. "2–3.5 oz/M").
  const labelText = (prod) => {
    const mn = prod?.labelMinM ?? prod?.labelMinA, mx = prod?.labelMaxM ?? prod?.labelMaxA
    const per = (prod?.labelMinM ?? prod?.labelMaxM) != null ? '/M' : '/A'
    if (mn == null && mx == null) return ''
    return `${mn ?? ''}${mx != null ? `–${mx}` : ''} oz${per}`
  }
  // Enter / Shift+Enter move to the same column one row down / up; Esc cancels.
  const focusCell = (col, row) => { if (typeof document === 'undefined') return; const el = document.querySelector(`[data-gcol="${col}"][data-grow="${row}"]`); if (el) { el.focus(); if (el.select) try { el.select() } catch { /* noop */ } } }
  const handleKey = (e, a, col, row) => {
    if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); focusCell(col, e.shiftKey ? row - 1 : row + 1); return }
    if (e.key === 'Escape') { e.preventDefault(); const isRate = col === 'rateOzM' || col === 'rateOzA'; skipRef.current.add(K(a.id, isRate ? 'rate' : col)); if (isRate) clr(a, 'rateOzM', 'rateOzA'); else clr(a, col); e.target.blur() }
  }

  const calc = (a) => {
    const prod = prodByName[a.product] || {}
    const area = areaMatch(areas, a.area)
    const amt = planAppOz(a, area, prod)
    const rateM = amt?.rateM ?? (a.rateOzM != null && a.rateOzM !== '' ? Number(a.rateOzM) : null)
    // A "both courses" area orders for BOTH courses at once, so its total uses
    // the combined tank count (e.g. Rough: Blue 8 + Gold 9 = 17). Each course's
    // sheet still carries only its own tanks, so the two sheets add back to this.
    // A row/spare with its OWN tank count (tanksManual, 0 included) overrides the
    // combined default — it's the total across both courses, split Blue:Gold on
    // the sheets by the same ratio — so ×7 totals 7 and a 0-tank spare totals 0.
    const courseTanks = area?.courseTanks && Object.keys(area.courseTanks).length >= 2 ? area.courseTanks : null
    const combinedDefault = courseTanks ? Object.values(courseTanks).reduce((s, v) => s + (Number(v) || 0), 0) : null
    const combinedTanks = courseTanks
      ? (appOwnTanks(a) ? Number(a.tanks) : combinedDefault)
      : null
    const tanks = combinedTanks != null ? combinedTanks : (amt?.tanks ?? 1)
    // Per-tank area honours the row's override (what the Tank Planner stamps on),
    // so the per-tank amount shown matches the totals and the spray sheet.
    const sqft = Number(a.sqftPerTankOverride) > 0 ? Number(a.sqftPerTankOverride) : (Number(area?.sqft) || 0)
    const ozPerTank = rateM != null && sqft ? rateM * (sqft / 1000) : null
    // Total uses the effective tank count (combined for a both-courses area), so
    // per-tank × tanks always equals the total shown — and the two course sheets
    // add back to it.
    const totalOz = combinedTanks != null ? (ozPerTank != null ? ozPerTank * combinedTanks : null) : (amt?.oz ?? (ozPerTank != null ? ozPerTank * tanks : null))
    const ozPerCase = Number(prod.ozPerCase) || null
    const cases = ozPerCase && totalOz != null ? totalOz / ozPerCase : null
    const costPerCase = Number(prod.costPerCase) || null
    const totalCost = cases != null && costPerCase ? cases * costPerCase : null
    // One over/under-label check in the label's own unit, no upward tolerance,
    // non-pesticides exempt — shared with the sheets and the Chemical Library.
    const label = labelFlag(prod, rateM)
    const areaSqft = Number(area?.sqft) || 0
    const effSqft = Number(a.sqftPerTankOverride) > 0 ? Number(a.sqftPerTankOverride) : areaSqft
    // Total area this spray covers = per-tank area × tanks (worked out the same
    // way everywhere). The per-tank column is effSqft; this is the whole job.
    const totalArea = effSqft && isFinite(tanks) ? effSqft * tanks : null
    const galTank = Number(area?.galTank) || 0
    const partialGal = galTank > 0 && isFinite(tanks) ? Math.round((tanks - Math.floor(tanks)) * galTank) : 0
    return { prod, rateM, tanks, ozPerTank, totalOz, ozPerCase, cases, costPerCase, totalCost, label, dry: isDry(prod), areaSqft, effSqft, totalArea, galTank, partialGal, courseTanks, override: Number(a.sqftPerTankOverride) > 0 }
  }
  // Whole packages + leftover oz, spreadsheet style: "33 Gal 66 oz" (liquids) or
  // "28 Lb 7 oz" (dry) — capitalised unit, space-separated, no plus.
  const galOz = (oz, dry) => {
    if (oz == null || !isFinite(oz)) return '—'
    const per = dry ? 16 : 128, big = dry ? 'Lb' : 'Gal'
    const whole = Math.floor(oz / per + 1e-9)
    const rem = Math.round((oz - whole * per) * 10) / 10
    if (whole <= 0) return `${Math.round(oz * 10) / 10} oz`
    return `${whole} ${big}${rem > 0.049 ? ` ${rem} oz` : ''}`
  }

  const cell = 'border border-slate-200 rounded px-1.5 py-0.5 text-[11px] font-body bg-white text-right tabular-nums'
  const th = 'px-1.5 py-1.5 text-[8px] font-bold uppercase tracking-wide text-slate-500 whitespace-nowrap text-center border border-slate-200'
  // Dense, spreadsheet-like: a hairline border on every cell and centred numbers.
  const td = 'px-1.5 py-0.5 text-[11px] text-slate-700 tabular-nums whitespace-nowrap text-center border border-slate-200'
  const stick = (left) => ({ position: 'sticky', left, zIndex: 2, background: 'white' })

  // Rate (oz/M and oz/A are one cell group). Only the field the user TYPED in is
  // saved; the other is a live mirror. Always stores rate_oz_m (3 dec), oz/A null.
  const commitRate = (a) => {
    const tk = K(a.id, 'rate')
    if (skipRef.current.has(tk)) { skipRef.current.delete(tk); touchedRef.current.delete(tk); clr(a, 'rateOzM', 'rateOzA'); return }
    if (!touchedRef.current.has(tk)) { clr(a, 'rateOzM', 'rateOzA'); return } // focused but never typed
    if (a.linkedSheetId && doneSheetIds?.has(a.linkedSheetId)) { touchedRef.current.delete(tk); clr(a, 'rateOzM', 'rateOzA'); return }
    touchedRef.current.delete(tk)
    const rawM = draft[K(a.id, 'rateOzM')]
    const newM = rawM === '' || rawM == null ? null : r3(rawM)
    const origM = a.rateOzM == null ? null : r3(a.rateOzM)
    if (newM === origM) { clr(a, 'rateOzM', 'rateOzA'); return } // unchanged at 3 dp — no dialog
    requestConfirm({
      product: a.product, area: (a.area || '').trim(), origRate: origM, newRate: newM, dec3: true,
      run: () => { onCommit(a, { ...a, rateOzM: newM, rateOzA: null }, { syncRate: true, oldRate: origM }); clr(a, 'rateOzM', 'rateOzA') },
      onCancel: () => clr(a, 'rateOzM', 'rateOzA'),
    })
  }
  // Direct-commit application fields (tanks / target / notes) — only when changed.
  const commitField = (a, field, raw) => {
    const sk = K(a.id, field)
    if (skipRef.current.has(sk)) { skipRef.current.delete(sk); clr(a, field); return }
    if (a.linkedSheetId && doneSheetIds?.has(a.linkedSheetId)) { clr(a, field); return }
    if (field === 'tanks') {
      const nt = raw === '' ? null : Number(raw)
      if (nt === (a.tanks ?? null)) { clr(a, field); return }
      onCommit(a, { ...a, tanks: nt, tanksManual: nt != null }); clr(a, field)
    } else if (field === 'sqftPerTankOverride') {
      const area = areaMatch(areas, a.area)
      const def = Number(area?.sqft) || 0
      const nv = raw === '' || !isFinite(Number(raw)) ? null : Number(raw)
      const store = (nv == null || nv === def) ? null : nv // same as the area default → clear override
      if (store === (a.sqftPerTankOverride ?? null)) { clr(a, field); return }
      onCommit(a, { ...a, sqftPerTankOverride: store }); clr(a, field)
    } else { // target, notes
      if ((raw || '') === (a[field] || '')) { clr(a, field); return }
      onCommit(a, { ...a, [field]: raw }); clr(a, field)
    }
  }
  const commitLib = (a, field, raw, label) => {
    const sk = K(a.id, field)
    if (skipRef.current.has(sk)) { skipRef.current.delete(sk); clr(a, field); return }
    const prod = prodByName[a.product]
    if (!prod) { clr(a, field); return }
    const val = field === 'caseSize' ? raw : num(raw)
    const cur = field === 'caseSize' ? (prod.caseSize || '') : (prod[field] ?? null)
    const changed = field === 'caseSize' ? ((val || '') !== (cur || '')) : (val !== cur)
    if (!changed) { clr(a, field); return }
    if (field === 'costPerCase') {
      requestConfirm({ product: a.product, area: '(all areas)', origRate: prod.costPerCase ?? null, newRate: val, costLabel: true, run: () => { onCommitProduct(prod, { costPerCase: val }, 'cost/case'); clr(a, field) }, onCancel: () => clr(a, field) })
    } else { onCommitProduct(prod, { [field]: val }, label); clr(a, field) }
  }

  // Group rows so one date + one area name head each tank mix (no repeated
  // "May 4 2026 · Blue Fairways" on every product). Undated groups sort last.
  const groups = []
  const gi = {}
  apps.forEach((a) => {
    const k = `${a.plannedDate || 'none'}||${a.area}`
    if (gi[k] == null) { gi[k] = groups.length; groups.push({ key: k, date: a.plannedDate || null, area: a.area, items: [] }) }
    groups[gi[k]].items.push(a)
  })
  groups.sort((x, y) => (x.date || '9999').localeCompare(y.date || '9999') || String(x.area).localeCompare(String(y.area)))
  const prettyD = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : 'No date')
  // Changing the group's date moves the whole tank mix (every product on it).
  const commitGroupDate = (items, val) => {
    const cur = items[0]?.plannedDate || ''
    if ((val || '') === (cur || '')) return
    items.forEach((a) => { if (!(a.linkedSheetId && doneSheetIds?.has(a.linkedSheetId))) onCommit(a, { ...a, plannedDate: val || null }) })
  }

  if (apps.length === 0) return <div className="bg-white rounded-2xl border border-black/5 p-8 text-center text-slate-400 font-body text-sm">No planned sprays to show.</div>

  let rowIdx = 0 // running index across product rows (for Enter/↑↓ navigation)
  const NCOLS = 17 // columns after dropping the narrow Notes column

  // One product row — shared by the dated day groups and the EXTRA (spare) rows.
  const renderProductRow = (a) => {
    const c = calc(a)
    const locked = a.linkedSheetId && doneSheetIds?.has(a.linkedSheetId)
    const rowBg = locked ? '#F6F7F6' : 'white'
    const row = rowIdx++
    const skipped = (a.tanks === 0 || a.tanks === '0')
    const libCell = cell + ' text-right'
    const libStyle = { background: '#FBF7EA' }
    // Fill the whole row with its type colour, like the plan spreadsheet
    // (one source — lib/typeColors). No colour = today's look.
    const tc = typeColorOf(c.prod?.type || a.type)
    const ink = tc ? tc.text : undefined
    const faint = tc ? tc.text : '#64748B'
    // Show the product's type (Herbicide / Fungicide / …) in the empty right side
    // of the name cell. Skip the catch-all "Other" so it isn't noise.
    const typeLabel = (() => { const t = String(c.prod?.type || a.type || '').trim(); return t && t.toLowerCase() !== 'other' ? t : '' })()
    return (
      <tr key={a.id} style={{ borderTop: '1px solid #EEF1EE', background: tc ? tc.bg : rowBg, opacity: locked ? 0.7 : 1 }}>
        <td className={td + ' text-left'} style={{ ...stick(0), background: tc ? tc.bg : rowBg, minWidth: 160 }}>
          <div className="flex items-center gap-2">
            <span className="font-semibold flex items-center gap-1 truncate min-w-0" style={{ color: tc ? tc.text : '#1e293b' }} title={a.product}>{locked && <span title="Linked to a sprayed sheet — locked">🔒</span>}{a.product}{skipped && <span className="font-body text-[8px] font-bold px-1 py-0.5 rounded" style={{ backgroundColor: 'rgba(255,255,255,0.72)', color: '#64748B' }}>SKIPPED</span>}{saved[a.id] && <span className="font-body text-[9px] font-bold" style={{ color: tc ? tc.text : FERN }}>Saved ✓</span>}</span>
            {typeLabel && <span className="font-body text-[9px] font-bold uppercase tracking-wide ml-auto shrink-0 whitespace-nowrap" style={{ color: faint, opacity: 0.85 }} title="Product type">{typeLabel}</span>}
          </div>
        </td>
        <td className={td}><input disabled={locked} data-gcol="target" data-grow={row} value={g(a, 'target', a.target || '')} onChange={(e) => setD(a, 'target', e.target.value)} onBlur={(e) => commitField(a, 'target', e.target.value)} onKeyDown={(e) => handleKey(e, a, 'target', row)} className={cell + ' text-left'} style={{ width: 90 }} placeholder="—" /></td>
        <td className={td}><input disabled={locked} inputMode="decimal" data-gcol="rateOzM" data-grow={row} value={g(a, 'rateOzM', c.rateM != null ? r2(c.rateM) : '')} onChange={(e) => { const v = e.target.value; setDraft((d) => ({ ...d, [K(a.id, 'rateOzM')]: v, [K(a.id, 'rateOzA')]: v === '' ? '' : String(ozA(v)) })); touchedRef.current.add(K(a.id, 'rate')) }} onBlur={() => commitRate(a)} onKeyDown={(e) => handleKey(e, a, 'rateOzM', row)} className={cell} style={{ width: 56, borderColor: GOLD }} /></td>
        <td className={td}><input disabled={locked} inputMode="decimal" data-gcol="rateOzA" data-grow={row} value={g(a, 'rateOzA', c.rateM != null ? ozA(c.rateM) : '')} onChange={(e) => { const v = e.target.value; setDraft((d) => ({ ...d, [K(a.id, 'rateOzA')]: v, [K(a.id, 'rateOzM')]: v === '' ? '' : String(r3(Number(v) / 43.56)) })); touchedRef.current.add(K(a.id, 'rate')) }} onBlur={() => commitRate(a)} onKeyDown={(e) => handleKey(e, a, 'rateOzA', row)} className={cell} style={{ width: 56 }} /></td>
        <td className={td}>{(() => { const txt = labelText(c.prod); if (!txt && !c.label) return <span style={{ color: tc ? tc.text : '#cbd5e1' }}>—</span>; return <span className="font-body text-[10px]" style={{ color: ink }}>{txt}{c.label && <span className="font-bold ml-1 px-1 rounded" style={{ backgroundColor: 'rgba(255,255,255,0.88)', color: c.label === 'over' ? '#B91C1C' : '#B07A16' }}>{c.label === 'over' ? 'OVER' : 'UNDER'}</span>}</span> })()}</td>
        <td className={td}><input disabled={locked} inputMode="decimal" data-gcol="sqft" data-grow={row} value={g(a, 'sqftPerTankOverride', c.effSqft || '')} onChange={(e) => setD(a, 'sqftPerTankOverride', e.target.value)} onBlur={(e) => commitField(a, 'sqftPerTankOverride', e.target.value)} onKeyDown={(e) => handleKey(e, a, 'sqft', row)} className={cell} style={{ width: 72, color: c.override ? FOREST : '#94A3B8' }} title={c.override ? 'Row override' : 'Area default — type to override'} /></td>
        <td className={td + ' grid-moreonly'} style={{ color: faint }} title="Per-tank area × tanks — the whole area this spray covers">{c.totalArea != null ? Math.round(c.totalArea).toLocaleString() : '—'}</td>
        <td className={td}>
          {c.courseTanks ? (
            <span className="font-body text-[10px] font-semibold" style={{ color: ink || FOREST }} title="Per-course tanks — edit in Settings → Areas. One sheet per course.">{Object.entries(c.courseTanks).map(([cn, t]) => `${String(cn).slice(0, 4)} ${t}`).join(' · ')}<span className="block text-[8px]" style={{ color: faint }}>= {c.tanks} total</span></span>
          ) : (
            <>
              <input disabled={locked} inputMode="decimal" data-gcol="tanks" data-grow={row} value={g(a, 'tanks', a.tanks ?? c.tanks)} onChange={(e) => setD(a, 'tanks', e.target.value)} onBlur={(e) => commitField(a, 'tanks', e.target.value)} onKeyDown={(e) => handleKey(e, a, 'tanks', row)} className={cell} style={{ width: 48 }} title={c.partialGal > 0 ? `${Math.floor(c.tanks)} full + 1 partial (${c.partialGal} gal)` : ''} />
              {c.partialGal > 0 && <span className="font-body text-[8px] block grid-moreonly" style={{ color: tc ? tc.text : '#B07A16' }} title={`${Math.floor(c.tanks)} full + 1 partial (${c.partialGal} gal)`}>+{c.partialGal} gal</span>}
            </>
          )}
        </td>
        <td className={td} style={{ color: ink }}>{c.ozPerTank != null ? round1(c.ozPerTank).toLocaleString() : '—'}</td>
        <td className={td} style={{ color: faint }}>{galOz(c.ozPerTank, c.dry)}</td>
        <td className={td} style={{ color: ink }}>{c.totalOz != null ? round1(c.totalOz).toLocaleString() : '—'}</td>
        <td className={td} style={{ color: faint }}>{galOz(c.totalOz, c.dry)}</td>
        <td className={td} style={{ color: ink }}>{c.cases != null ? c.cases.toFixed(2) : '—'}</td>
        <td className={td} style={libStyle}><input disabled={locked} title="Changes this product everywhere" data-gcol="caseSize" data-grow={row} value={g(a, 'caseSize', c.prod.caseSize || '')} onChange={(e) => setD(a, 'caseSize', e.target.value)} onBlur={(e) => commitLib(a, 'caseSize', e.target.value, 'case size')} onKeyDown={(e) => handleKey(e, a, 'caseSize', row)} className={libCell + ' text-left'} style={{ width: 72 }} placeholder="—" /></td>
        <td className={td} style={libStyle}><input disabled={locked} inputMode="decimal" title="Changes this product everywhere" data-gcol="ozPerCase" data-grow={row} value={g(a, 'ozPerCase', c.ozPerCase ?? '')} onChange={(e) => setD(a, 'ozPerCase', e.target.value)} onBlur={(e) => commitLib(a, 'ozPerCase', e.target.value, 'oz/case')} onKeyDown={(e) => handleKey(e, a, 'ozPerCase', row)} className={libCell} style={{ width: 54 }} placeholder="—" /></td>
        <td className={td} style={libStyle}><input disabled={locked} inputMode="decimal" title="Changes this product everywhere" data-gcol="costPerCase" data-grow={row} value={g(a, 'costPerCase', c.costPerCase ?? '')} onChange={(e) => setD(a, 'costPerCase', e.target.value)} onBlur={(e) => commitLib(a, 'costPerCase', e.target.value)} onKeyDown={(e) => handleKey(e, a, 'costPerCase', row)} className={libCell} style={{ width: 64 }} placeholder="—" /></td>
        <td className={td} style={{ color: ink }}>{c.totalCost != null ? `$${c.totalCost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}</td>
      </tr>
    )
  }

  // The area's EXTRA (spare) rows: one EXTRA banner, then every spare product
  // row, grouped by spare so a multi-product spare reads together.
  const spareRows = () => {
    const bySpare = {}
    spares.forEach((s) => { const k = s.spareGroup || s.id; (bySpare[k] = bySpare[k] || []).push(s) })
    const out = [
      <tr key="extra:h" style={{ background: '#FBF1DD' }}>
        <td colSpan={NCOLS} className="px-2 py-1.5" style={{ borderTop: '2px solid #E7D6AE' }}>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="font-body text-[11px] font-extrabold uppercase tracking-wide" style={{ color: '#92660D' }}>EXTRA — spares (ordered up front, not on the calendar)</span>
            {onAddSpare && <button onClick={onAddSpare} className="no-print font-body text-[11px] font-bold px-2.5 py-1 rounded-full text-white inline-flex items-center gap-1" style={{ backgroundColor: FERN }}><Plus size={12} /> Add spare</button>}
          </div>
        </td>
      </tr>,
    ]
    if (spares.length === 0) {
      out.push(
        <tr key="extra:empty"><td colSpan={NCOLS} className="px-2 py-1.5" style={{ background: '#FFFDF6' }}><span className="font-body text-[11px] text-slate-400">No spares for {areaName || 'this area'} yet — add one to plan for the unexpected.</span></td></tr>
      )
      return out
    }
    Object.values(bySpare).forEach((items, gi) => {
      out.push(
        <tr key={'extra:lbl:' + gi}>
          <td colSpan={NCOLS} className="px-2 py-0.5" style={{ background: '#FFFDF6' }}>
            <span className="font-body text-[9px] font-extrabold uppercase tracking-wide" style={{ color: '#92660D' }}>EXTRA</span>
            <span className="font-body text-[11px] font-bold ml-2" style={{ color: FOREST }}>{items[0]?.spareTitle || 'Spare'}</span>
          </td>
        </tr>
      )
      items.forEach((s) => out.push(renderProductRow(s)))
    })
    return out
  }
  const thTop = { position: 'sticky', top: 0, zIndex: 3, background: '#F4F7F4' } // frozen header row
  const thStick = { ...stick(0), top: 0, zIndex: 4, background: '#F4F7F4' } // frozen header + first column corner
  return (
    <div className={`bg-white rounded-2xl border border-black/5 shadow-sm overflow-x-auto grid-print-area${showMore ? '' : ' ap-grid-moff'}`}>
      <style>{`
        .ap-grid-moff .grid-moreonly{display:none}
        @media print{
          @page{size:landscape;margin:0.4in}
          body.ap-printing{visibility:hidden}
          body.ap-printing .grid-print-area,body.ap-printing .grid-print-area *{visibility:visible}
          body.ap-printing .grid-print-area{position:absolute;left:0;top:0;width:100%;border:0!important;box-shadow:none!important;overflow:visible!important}
          body.ap-printing .grid-print-area .no-print{display:none!important}
          body.ap-printing .grid-print-area .grid-moreonly{display:none}
          body.ap-printing .grid-print-area table{min-width:0!important;width:100%;font-size:8px;table-layout:fixed}
          body.ap-printing .grid-print-area td,body.ap-printing .grid-print-area th{padding:1px 2px!important;position:static!important}
          body.ap-printing .grid-print-area thead{display:table-header-group}
          body.ap-printing .grid-print-area .print-title{display:block!important}
          body.ap-printing .grid-print-area tr{page-break-inside:avoid}
          body.ap-printing .grid-print-area input{border:0!important;background:transparent!important}
          /* Print all areas: one offscreen root, a page break between areas. */
          body.ap-printing-all{visibility:hidden}
          body.ap-printing-all #ap-print-all{display:block;position:absolute;left:0;top:0;width:100%}
          body.ap-printing-all #ap-print-all,body.ap-printing-all #ap-print-all *{visibility:visible}
          body.ap-printing-all #ap-print-all .no-print{display:none!important}
          body.ap-printing-all #ap-print-all .grid-moreonly{display:none}
          body.ap-printing-all #ap-print-all .grid-print-area{border:0!important;box-shadow:none!important;overflow:visible!important}
          body.ap-printing-all #ap-print-all .print-title{display:block!important}
          body.ap-printing-all #ap-print-all table{min-width:0!important;width:100%;font-size:8px;table-layout:fixed}
          body.ap-printing-all #ap-print-all td,body.ap-printing-all #ap-print-all th{padding:1px 2px!important;position:static!important}
          body.ap-printing-all #ap-print-all thead{display:table-header-group}
          body.ap-printing-all #ap-print-all input{border:0!important;background:transparent!important}
          .ap-print-section{page-break-after:always}
        }
        #ap-print-all{display:none}
      `}</style>
      {!printMode && (
      <div className="flex items-center justify-between gap-2 px-3 pt-3 pb-1 flex-wrap no-print">
        {(year || areaName) ? (
          <h3 className="font-display text-xl font-extrabold grid-area-title" style={{ color: FOREST }}>{[year, areaName].filter(Boolean).join(' ')}</h3>
        ) : <span />}
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 font-body text-[11px] font-semibold text-slate-500 cursor-pointer select-none">
            <input type="checkbox" checked={showMore} onChange={(e) => setShowMore(e.target.checked)} /> More columns
          </label>
          <button onClick={printArea} className="font-body text-[11px] font-bold px-3 py-1.5 rounded-full text-white flex items-center gap-1.5" style={{ backgroundColor: FOREST }}><Package size={13} /> Print</button>
          {onPrintAll && <button onClick={onPrintAll} className="font-body text-[11px] font-bold px-3 py-1.5 rounded-full border" style={{ color: FOREST, borderColor: FOREST }}>Print all areas</button>}
        </div>
      </div>
      )}
      {/* Title repeated for print (page 1), since the toolbar is hidden on print. */}
      {(year || areaName) && <h3 className="hidden print-title font-display text-base font-extrabold px-3 pb-1" style={{ color: FOREST }}>{[year, areaName].filter(Boolean).join(' ')}</h3>}
      <table className="w-full border-collapse" style={{ minWidth: 1340 }}>
        <thead>
          <tr style={{ background: '#F4F7F4' }}>
            <th className={th} style={{ ...thStick, background: '#F4F7F4' }}>Chemical Applied</th>
            <th className={th} style={thTop}>For</th>
            <th className={th} style={thTop}>Rate oz/M</th>
            <th className={th} style={thTop}>Rate oz/A</th>
            <th className={th} style={thTop}>Label</th>
            <th className={th} style={thTop}>Area/tank</th>
            <th className={th + ' grid-moreonly'} style={thTop}>Total area</th>
            <th className={th} style={thTop}>#Tanks</th>
            <th className={th} style={thTop}>oz/Tank</th>
            <th className={th} style={thTop}>Amount/tank</th>
            <th className={th} style={thTop}>Total oz</th>
            <th className={th} style={thTop}>Total product</th>
            <th className={th} style={thTop}>Cases</th>
            <th className={th} style={thTop}>Case size <span style={{ color: FERN }}>·Lib</span></th>
            <th className={th} style={thTop}>Oz/case <span style={{ color: FERN }}>·Lib</span></th>
            <th className={th} style={thTop}>Cost/case <span style={{ color: FERN }}>·Lib</span></th>
            <th className={th} style={thTop}>Total cost</th>
          </tr>
        </thead>
        <tbody>
          {groups.flatMap((grp) => [
            (() => {
              // A water-in day (blue date in the plan spreadsheet): shade the
              // banner blue and tag it. Water-in is the whole day's tank.
              const waterIn = grp.items.some((i) => i.waterIn)
              return (
            <tr key={grp.key + ':h'} style={{ background: waterIn ? '#DCF2FB' : '#EAF2EC' }}>
              <td colSpan={NCOLS} className="px-2 py-1.5" style={{ borderTop: '2px solid #D3DCD2' }}>
                <div style={{ position: 'sticky', left: 8, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <input type="date" key={grp.key + ':' + (grp.date || '')} defaultValue={grp.date || ''} onBlur={(e) => commitGroupDate(grp.items, e.target.value)} className="border rounded px-1.5 py-1 text-[11px] font-body font-bold" style={{ width: 132, backgroundColor: waterIn ? '#00B0F0' : 'white', color: waterIn ? 'white' : '#1e293b', borderColor: waterIn ? '#00B0F0' : '#e2e8f0' }} title="Move this whole tank mix to a date" />
                  <span className="font-body text-[13px] font-extrabold" style={{ color: FOREST }}>{grp.area || '—'}</span>
                  {waterIn && <span className="font-body text-[9px] font-extrabold px-1.5 py-0.5 rounded uppercase tracking-wide text-white" style={{ backgroundColor: '#00B0F0' }}>Water in</span>}
                  <span className="font-body text-[10px] text-slate-400">· {prettyD(grp.date)} · {grp.items.length} product{grp.items.length !== 1 ? 's' : ''}</span>
                </div>
              </td>
            </tr>
              ) })(),
            ...grp.items.map(renderProductRow),
            // The day's note on its own full-width italic line, under its products.
            (() => {
              const lead = grp.items[0]
              const noteTc = typeColorOf(lead?.type)
              return (
                <tr key={grp.key + ':note'}>
                  <td colSpan={NCOLS} className="px-2 py-0.5" style={{ background: noteTc ? `${noteTc.bg}22` : '#FCFCFB', borderTop: 'none' }}>
                    <input disabled={lead?.linkedSheetId && doneSheetIds?.has(lead.linkedSheetId)} value={g(lead, 'notes', lead?.notes || '')} onChange={(e) => setD(lead, 'notes', e.target.value)} onBlur={(e) => commitField(lead, 'notes', e.target.value)} placeholder="+ note" className="w-full bg-transparent italic font-body text-[11px] text-slate-500 px-1 py-0.5 rounded border border-transparent hover:border-slate-200 focus:border-slate-300 focus:bg-white focus:not-italic" />
                  </td>
                </tr>
              )
            })(),
          ])}
          {/* Extra (spare) rows for this area, below all the year's sprays. */}
          {spareRows()}
        </tbody>
      </table>
      {/* Cost by type for this area, like the spreadsheet's legend box. */}
      <CostByTypeBox rows={apps.concat(spares).map((a) => ({ a, c: calc(a) }))} />
    </div>
  )
}

// A compact Cost-by-type summary box shown under the Grid, matching the plan
// spreadsheet. Sums each type's planned Total Cost and shows the legend swatch.
function CostByTypeBox({ rows = [] }) {
  const byType = {}
  rows.forEach(({ a, c }) => { if (c?.totalCost != null) { const t = a.type || c.prod?.type || 'Other'; byType[t] = (byType[t] || 0) + c.totalCost } })
  const list = Object.entries(byType).filter(([, v]) => v > 0).map(([type, cost]) => ({ type, cost })).sort((a, b) => b.cost - a.cost)
  const total = list.reduce((s, r) => s + r.cost, 0)
  if (list.length === 0) return null
  return (
    <div className="px-3 py-3 border-t border-black/5 grid-costbytype">
      <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-1.5">Cost by type</p>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-5 gap-y-1 max-w-2xl">
        {list.map((r) => { const sw = typeColorOf(r.type); return (
          <div key={r.type} className="flex items-center justify-between gap-2 font-body text-[12px]">
            <span className="text-slate-600 truncate flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: sw ? sw.bg : 'transparent', border: sw ? 'none' : '1px solid #E2E8F0' }} />{r.type}</span>
            <span className="font-semibold text-slate-900 tabular-nums shrink-0">${Math.round(r.cost).toLocaleString()}</span>
          </div>
        ) })}
      </div>
      <p className="font-body text-[12px] font-bold text-slate-800 mt-2">Total ${total.toLocaleString('en-US', { maximumFractionDigits: 0 })}</p>
    </div>
  )
}

// ── 2027 Pesticide Plan: one-time data load (water-in days + note lines) ──────
// From the spreadsheet's blue/red date cells (Appendix A) and its note lines
// (Appendix B). Dates are month-day; they're rebased onto the active program's
// year at load time. Matched on area + date.
const WATER_IN_2027 = [
  ['Blue Greens', '04-05'], ['Blue Greens', '05-10'], ['Blue Greens', '06-14'], ['Blue Greens', '06-28'], ['Blue Greens', '07-05'], ['Blue Greens', '08-16'], ['Blue Greens', '09-06'], ['Blue Greens', '09-20'], ['Blue Greens', '10-18'],
  ['Gold Greens', '03-29'], ['Gold Greens', '04-05'], ['Gold Greens', '04-21'], ['Gold Greens', '05-03'], ['Gold Greens', '05-10'], ['Gold Greens', '06-14'], ['Gold Greens', '07-06'], ['Gold Greens', '07-19'], ['Gold Greens', '08-09'], ['Gold Greens', '09-06'], ['Gold Greens', '10-11'],
  ['Gold Fairways', '04-07'], ['Gold Fairways', '05-06'], ['Gold Fairways', '05-17'], ['Gold Fairways', '05-31'], ['Gold Fairways', '07-19'], ['Gold Fairways', '07-25'], ['Gold Fairways', '08-09'], ['Gold Fairways', '09-06'],
  ['Rough', '03-29'], ['Rough', '05-17'], ['Rough', '05-10'], ['Rough', '06-07'], ['Rough', '07-19'], ['Rough', '08-16'], ['Rough', '09-13'],
  ['Blue Fairways', '04-04'], ['Blue Fairways', '04-25'], ['Blue Fairways', '05-09'], ['Blue Fairways', '05-23'], ['Blue Fairways', '07-03'], ['Blue Fairways', '08-02'], ['Blue Fairways', '09-06'], ['Blue Fairways', '09-20'], ['Blue Fairways', '10-25'],
  ['Driving Range', '03-29'], ['Driving Range', '04-29'], ['Driving Range', '05-31'], ['Driving Range', '09-02'], ['Driving Range', '10-01'], ['Driving Range', '10-28'],
]
const NOTES_2027 = [
  ['Blue Greens', '04-05', 'First ABW spray'],
  ['Blue Greens', '04-05', 'For greens water in .1, .25 for rough'],
  ['Blue Greens', '09-23', 'Targets adult population. No water'],
  ['Gold Greens', '03-29', 'Water in spray to rootzone. Targeting fairy ring, take-all, and waitea patch. Application when soil temp is 55-60 degrees.'],
  ['Gold Greens', '04-05', 'Timing should be 1 week after adult peak! Water application in immediately with 0.1" of irrigation. Effective on adults and early instar larvae at this time.'],
  ['Gold Greens', '04-21', 'Water in spray to rootzone. Targeting fairy ring, take-all, and waitea patch. Application when soil temp is 55-60 degrees.'],
  ['Gold Greens', '07-06', 'Water 0.1" after to get product to crown. Systemic that targets Mid-Summer larvae and white grub control.'],
  ['Gold Greens', '07-12', 'Water is not necessary with Tetrino. Systemic and works really well on 1-3 instar larvae that will feed on crown.'],
  ['Gold Greens', '09-20', 'Targets adult population. No water'],
  ['Natives', '06-01', '0-0-7 coated with merit'],
  ['Natives', '10-26', 'Extra app of imidicloprid in spring for chinch bugs ???'],
  ['Gold Fairways', '04-07', 'Water application in immediately with 0.1" of irrigation. Effective on adults and early instar larvae at this time.'],
  ['Gold Fairways', '08-09', 'Water application in immediately with 0.1" of irrigation. Effective on adults and early instar larvae at this time.'],
  ['Gold Fairways', '09-16', '20 oz/A to target adult population. No water'],
  ['Rough', '03-29', 'Water In'],
  ['Blue Fairways', '09-20', 'Water In for Take All'],
  ['Blue Fairways', '09-29', 'Targets adult population. No water'],
  ['Blue Fairways', '10-25', 'Water In for Take All'],
]

export default function AnnualProgram({ areas, allAreas, products = [], sheets = [], location, courseInfo = {}, onProductsChanged, onCreateSheet, courseFilter = '' }) {
  // Full, unscoped areas (every course) — used by the Early Order "All courses"
  // view so each area is counted once and cases round once per product.
  const fullAreas = allAreas || areas
  const apTok = (s) => String(s || '').trim().split(/\s+/)[0].toLowerCase()
  const [programs, setPrograms] = useState([])
  const [toolsOpen, setToolsOpen] = useState(false)   // import/build menu
  const [seasonOpen, setSeasonOpen] = useState(false) // season-management menu
  // Weather that feeds the Living Calendar's live status. Best-effort — the plan
  // still shows without it (growth triggers just read "waiting on data").
  const [season, setSeason] = useState([])
  const [soilSeries, setSoilSeries] = useState([])
  const nowIso = localDateISO()
  useEffect(() => {
    if (location?.lat == null) return
    let off = false
    ;(async () => { try { const s = await fetchSeasonDaily(location.lat, location.lng); if (!off) setSeason(s) } catch { /* ignore */ } })()
    ;(async () => { try { const bt = await fetchBreakdownTemps(location.lat, location.lng); if (!off) setSoilSeries(bt) } catch { /* ignore */ } })()
    return () => { off = true }
  }, [location?.lat, location?.lng])
  // Live status for one event (a mix shares one trigger). Anchor GDD/interval on
  // the growth-reg product when there is one, else the first product.
  // Products whose spray also suppresses growth (PGRs + DMI fungicides) — so a
  // DMI application resets a growth-reg trigger's GDD clock, just like the dashboard.
  const suppressors = new Set(Object.keys(suppressionMap(products)).map((n) => n.trim().toLowerCase()))
  const statusCtx = { season, soilSeries, sheets, today: nowIso, suppressors }
  const eventStatus = (ev) => {
    const items = ev.items || []
    const lead = items.find((i) => String(i.type || '').toLowerCase().includes('growth')) || items[0] || {}
    return triggerStatus({
      area: ev.area, product: lead.product, type: lead.type,
      trigger: items[0]?.trigger, plannedDate: ev.date, templateDate: lead.templateDate,
      linkedSheetId: items.find((i) => i.linkedSheetId)?.linkedSheetId || null,
    }, statusCtx)
  }
  const [activeProgram, setActiveProgram] = useState(null)
  const [allApps, setAllApps] = useState([])
  // Scope every derived view (This Week, calendar, by-area) to the course picked
  // in the global course bar. `areas` arrives already filtered to the selected
  // course by the parent (honoring each area's Course tag, with "Both" areas
  // included under every course), so an app is in scope when its area resolves
  // within that scoped set. Empty courseFilter = All courses (each area once).
  const appsScoped = courseFilter ? allApps.filter((a) => !!areaMatch(areas, a.area)) : allApps
  // Spares are planned-but-undated contingencies: they're ordered up front but
  // never appear on the calendar, This Week, Home or the Applications/Spray-days
  // totals. Keep the main `apps` list to real planned sprays only, and handle
  // spares separately (shown under each area, included in Early Order).
  const apps = appsScoped.filter((a) => a.kind !== 'spare')
  const spares = appsScoped.filter((a) => a.kind === 'spare')
  const [loading, setLoading] = useState(true)
  const [areaFilter, setAreaFilter] = useState('all')
  const [imp, setImp] = useState(null) // import flow state
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState(null)
  const [editApp, setEditApp] = useState(null) // application being added/edited
  const [copyForm, setCopyForm] = useState(null) // roll-forward form state
  const [newForm, setNewForm] = useState(null) // blank-season form state
  const [buildPrev, setBuildPrev] = useState(null) // Build From Last Year preview
  const [editProgForm, setEditProgForm] = useState(null) // rename/edit-season form
  const [orderEdit, setOrderEdit] = useState(null) // { name, caseSize, ozPerCase } for early-order inline edit
  const [orderAllCourses, setOrderAllCourses] = useState(false) // Early Order scope: all courses vs this course
  const [viewMode, setViewMode] = useState('sheet') // 'sheet' | 'performance' | 'coverage' | 'order'
  const [covFilter, setCovFilter] = useState('all') // coverage grid: 'all' | product type
  const [covSel, setCovSel] = useState(null) // selected coverage cell: { area, start, end, state }
  const [collapsed, setCollapsed] = useState({}) // section key -> true when folded
  const [openTanks, setOpenTanks] = useState({}) // sheet view: event key -> true when the tank is expanded
  const [inlineEdit, setInlineEdit] = useState(null) // sheet view: quick inline edit of one product row
  const [rateSync, setRateSync] = useState(null) // { product, area, newRate, fromRate, ids } prompt to apply a rate to a product's other sprays on an area
  const [confirmRate, setConfirmRate] = useState(null) // { snap, product, area, origRate, newRate, productChanged, run? } — confirm before a rate change commits
  const [sheetLayout, setSheetLayout] = useState('grid') // 'day' | 'grid' — Sheet view layout; always opens on Grid (not remembered)
  const [printAllOpen, setPrintAllOpen] = useState(false) // render every area's grid for "Print all areas"
  const [planLoad, setPlanLoad] = useState(null) // result of the one-time 2027 plan load

  // One-time load of the 2027 plan's water-in days + note lines onto the active
  // program, matched by area + date. Idempotent: re-running won't duplicate a
  // note or un-set a water-in. Reports what didn't match.
  async function loadPlan2027() {
    if (!activeProgram) { showToast('Open a program first'); return }
    const yr = String(activeProgram.year)
    const norm = (s) => String(s || '').trim().toLowerCase()
    const byAreaDate = {}
    allApps.forEach((a) => { const k = norm(a.area) + '|' + (a.plannedDate || ''); (byAreaDate[k] = byAreaDate[k] || []).push(a) })
    const patches = {} // id -> merged patch (starts from the app)
    const applyPatch = (a, patch) => { patches[a.id] = { ...(patches[a.id] || a), ...patch } }
    const missWI = [], missNote = []
    WATER_IN_2027.forEach(([area, md]) => {
      const date = `${yr}-${md}`
      const list = byAreaDate[norm(area) + '|' + date]
      if (!list?.length) { missWI.push(`${area} ${date}`); return }
      list.forEach((a) => applyPatch(a, { waterIn: true }))
    })
    const notesByDay = {}
    NOTES_2027.forEach(([area, md, note]) => { const date = `${yr}-${md}`; const k = norm(area) + '|' + date; (notesByDay[k] = notesByDay[k] || { area, date, notes: [] }).notes.push(note) })
    let noteDaysFound = 0
    Object.entries(notesByDay).forEach(([k, { area, date, notes }]) => {
      const list = byAreaDate[k]
      if (!list?.length) { missNote.push(`${area} ${date}`); return }
      noteDaysFound++
      const lead = patches[list[0].id] || list[0]
      let cur = lead.notes || ''
      const have = cur.split('\n').map((x) => x.trim())
      notes.forEach((n) => { if (!have.includes(n.trim())) { cur = cur ? `${cur}\n${n}` : n; have.push(n.trim()) } })
      applyPatch(list[0], { notes: cur })
    })
    setBusy(true)
    try {
      for (const id of Object.keys(patches)) await db.upsertApplication({ ...patches[id], programId: activeProgram.id })
      setAllApps(await db.fetchApplications(activeProgram.id))
      setPlanLoad({ wiFound: WATER_IN_2027.length - missWI.length, wiTotal: WATER_IN_2027.length, missWI, noteDaysFound, noteDaysTotal: Object.keys(notesByDay).length, missNote: [...new Set(missNote)] })
      showToast('2027 plan water-in & notes loaded')
    } catch (e) { console.error(e); showToast('Load failed — check your connection') }
    setBusy(false)
  }
  const doPrintAll = () => {
    if (typeof document === 'undefined') return
    setPrintAllOpen(true)
    requestAnimationFrame(() => {
      document.body.classList.add('ap-printing-all')
      const done = () => { document.body.classList.remove('ap-printing-all'); setPrintAllOpen(false); window.removeEventListener('afterprint', done) }
      window.addEventListener('afterprint', done)
      setTimeout(() => window.print(), 120)
      setTimeout(done, 60000)
    })
  }
  const [gridSaved, setGridSaved] = useState({}) // { appId: timestamp } — transient "Saved ✓" tick per row
  const undoRef = useRef([]) // stack of undo closures (last ~20 grid edits)
  const [flatPrev, setFlatPrev] = useState(null) // simple-list import preview
  // ── Build From Models: pick a year + which surfaces, then auto-fill the
  // Annual Program tab with a per-surface, grass-matched, site-tuned program.
  // The build+save runs inside the dialog (BuildSetup); the parent just opens
  // it, refreshes on save, and runs the optional climate refinement.
  const [bpSetup, setBpSetup] = useState(null) // { year, selected: {areaName:bool} }
  const [fromSprays, setFromSprays] = useState(null) // open = the "build from logged sprays" picker

  function openBuildSetup() {
    const names = Object.keys(areas || {})
    const selected = {}
    names.forEach((n) => { selected[n] = true })
    setBpSetup({ year: new Date().getFullYear() + 1, selected })
  }

  // Non-blocking site-climate refinement: pulls the course's averaged soil curve
  // and, if it differs from the regional normals, rewrites the soil-driven
  // application dates in place. Runs AFTER the program is saved and visible, from
  // the parent (which stays mounted), so it never affects the build button.
  async function tuneProgramToSite(programId, year, areaList) {
    if (!(location?.lat != null && location?.lng != null)) return
    let climate = null
    try {
      climate = await Promise.race([
        fetchSiteClimate(location.lat, location.lng),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 10000)),
      ])
    } catch { return }
    if (!climate || !climate.tuned) return
    try {
      const tuned = buildProgram(year, { areas: areaList, products, climate })
      const existing = await db.fetchApplications(programId)
      for (const a of existing) await db.deleteApplication(a.id)
      await db.bulkInsertApplications(programId, toApplications(tuned))
      if (activeProgram?.id === programId) setAllApps(await db.fetchApplications(programId))
      showToast('Program tuned to your site climate')
    } catch { /* leave the normals version in place */ }
  }
  const fileRef = useRef(null)
  const flatFileRef = useRef(null)

  async function onFlatFile(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const { parseProgramFlat } = await import('@/lib/importXlsx')
      const res = parseProgramFlat(await file.arrayBuffer())
      setFlatPrev({ ...res, fileName: file.name })
    } catch {
      setFlatPrev({ apps: [], count: 0, error: 'Could not read that file. Make sure it is a .xlsx spreadsheet.', fileName: file.name })
    }
  }
  async function confirmFlat() {
    if (!flatPrev?.apps?.length || !activeProgram) return
    setBusy(true)
    try {
      await db.bulkInsertApplications(activeProgram.id, flatPrev.apps)
      setAllApps(await db.fetchApplications(activeProgram.id))
      setFlatPrev(null)
      showToast(`Imported ${flatPrev.count} planned application${flatPrev.count !== 1 ? 's' : ''}`)
    } catch (e) {
      console.error(e)
      setFlatPrev((p) => ({ ...p, error: 'Could not save the import. Try again.' }))
    }
    setBusy(false)
  }
  async function downloadFlatTemplate() {
    const XLSX = await import('xlsx')
    const headers = ['Date', 'Area', 'Product', 'Rate', 'Basis', 'Target']
    const ex = [
      ['2026-05-12', 'Blue Greens', 'Daconil Action', 1.8, 'oz / M', 'Dollar Spot'],
      ['2026-05-12', 'Blue Greens', 'Primo MAXX', 0.2, 'oz / M', 'Growth Reg'],
      ['2026-05-26', 'Gold Fairways', 'Acelepryn', 8, 'oz / A', 'Grubs'],
    ]
    const ws = XLSX.utils.aoa_to_sheet([headers, ...ex])
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Program')
    XLSX.writeFile(wb, 'annual-program-template.xlsx')
  }

  const toggle = (k) => setCollapsed((c) => ({ ...c, [k]: !c[k] }))
  const scrollToMonth = (key) => {
    document.getElementById(`month-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const showToast = (m) => { setToast(m); setTimeout(() => setToast(null), 3000) }

  useEffect(() => { loadPrograms() }, [])

  async function loadPrograms() {
    setLoading(true)
    try {
      const list = await db.fetchPrograms()
      setPrograms(list)
      if (list.length > 0) {
        // Open the plan that covers today (the current year), not the newest
        // rolled-forward plan — otherwise it lands on an empty future year.
        const curYear = new Date().getFullYear()
        const prog = list.find((p) => Number(p.year) === curYear) || list[0]
        setActiveProgram(prog)
        setAllApps(await db.fetchApplications(prog.id))
      }
    } catch (e) {
      console.error(e)
      showToast('Could not load programs')
    }
    setLoading(false)
  }

  async function selectProgram(p) {
    setActiveProgram(p)
    setAreaFilter('all')
    try {
      setAllApps(await db.fetchApplications(p.id))
    } catch (e) {
      console.error(e)
    }
  }

  // Build (or add to) a year's program from the logged spray sheets — one
  // application per product line, linked back to its sheet so the program and
  // the records stay tied together.
  async function buildFromSprays(year) {
    setBusy(true)
    try {
      const apps = sheetsToApplications(sheets, year, products)
      if (!apps.length) { showToast(`No logged sprays found for ${year}`); setBusy(false); return }
      const keyOf = (a) => `${a.linkedSheetId}|${a.product}|${a.area}`
      let prog = programs.find((p) => Number(p.year) === Number(year))
      // Guard against duplicates: if the year's program already has these linked
      // sprays, skip them so re-running only adds what's genuinely new.
      const existing = new Set()
      if (prog) (await db.fetchApplications(prog.id)).forEach((a) => { if (a.linkedSheetId) existing.add(keyOf(a)) })
      const toAdd = apps.filter((a) => !existing.has(keyOf(a)))
      if (!toAdd.length) {
        showToast(`${year} already has all ${apps.length} logged sprays — nothing to add`)
        if (prog) await selectProgram(prog)
        setFromSprays(null); setBusy(false); return
      }
      if (!prog) prog = await db.createProgram({ year: Number(year), name: `${year} Program (from logged sprays)` })
      await db.bulkInsertApplications(prog.id, toAdd)
      await loadPrograms()
      const fresh = (await db.fetchPrograms()).find((p) => p.id === prog.id) || prog
      await selectProgram(fresh)
      setFromSprays(null)
      const skipped = apps.length - toAdd.length
      showToast(`Built ${year} — added ${toAdd.length} application${toAdd.length !== 1 ? 's' : ''}${skipped ? `, skipped ${skipped} already there` : ''}`)
    } catch (e) {
      console.error(e)
      showToast('Could not build from sprays — ' + (e?.message || 'unknown error'))
    }
    setBusy(false)
  }

  async function onFileChosen(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setImp({ stage: 'parsing' })
    try {
      const buf = await file.arrayBuffer()
      const data = parseWorkbook(buf)
      const year = new Date().getFullYear()
      setImp({
        stage: 'preview',
        data,
        importProducts: true,
        importProgram: true,
        year,
        name: `${year} Pesticide Plan`,
      })
    } catch (err) {
      console.error(err)
      setImp(null)
      showToast('Could not read that file — is it the pesticide plan .xlsx?')
    }
    if (fileRef.current) fileRef.current.value = ''
  }

  async function runImport() {
    if (!imp?.data) return
    setBusy(true)
    try {
      if (imp.importProducts) {
        await db.bulkUpsertProducts(imp.data.products)
        onProductsChanged?.()
      }
      if (imp.importProgram) {
        const prog = await db.createProgram({ year: Number(imp.year), name: imp.name })
        // Force every planned date into the season's year (the spreadsheet's
        // second Date column is often blank, leaving an old template date).
        const yr = Number(imp.year)
        const normalized = imp.data.applications.map((a) => ({
          ...a,
          plannedDate: a.plannedDate ? `${yr}-${a.plannedDate.slice(5)}` : a.plannedDate,
        }))
        await db.bulkInsertApplications(prog.id, normalized)
      }
      setImp(null)
      await loadPrograms()
      showToast('Import complete')
    } catch (e) {
      console.error(e)
      showToast('Import failed — ' + (e?.message || 'unknown error'))
    }
    setBusy(false)
  }

  async function removeProgram(p) {
    if (!confirm(`Delete "${p.name}" and all its planned applications? This cannot be undone.`)) return
    try {
      await db.deleteProgram(p.id)
      showToast('Program deleted')
      await loadPrograms()
      if (activeProgram?.id === p.id) { setActiveProgram(null); setAllApps([]) }
    } catch (e) {
      console.error(e)
      showToast('Could not delete program')
    }
  }

  const blankRow = () => ({ key: rowKey(), product: '', rateOzM: '', rateOzA: '', basis: 'oz / M', type: '', target: '' })

  // Start a brand-new planned spray (one date + one area + a tank mix).
  function startAddApp() {
    setEditApp({
      originalIds: [],
      area: areaFilter !== 'all' ? areaFilter : '',
      plannedDate: localDateISO(),
      trigger: { mode: 'date' },
      tanks: 1,
      products: [blankRow()],
    })
  }

  // Open an existing spray event (all products on that area + date) for editing.
  function openEvent(items) {
    setEditApp({
      originalIds: items.map((i) => i.id),
      area: items[0].area,
      plannedDate: items[0].plannedDate || '',
      trigger: normalizeTrigger(items[0].trigger, items[0].type),
      tanks: items[0].tanks ?? 1,
      waterIn: items.some((i) => i.waterIn),
      products: items.map((i) => ({
        key: i.id, id: i.id, product: i.product,
        rateOzM: i.rateOzM ?? '', rateOzA: i.rateOzA ?? '',
        basis: i.basis || 'oz / M', type: i.type || '', target: i.target || '',
        // Each product keeps its own tank count (e.g. Rough Sep 13: Defendor 17,
        // Dimension 8). Blank falls back to the group tanks on save.
        tanks: i.tanks ?? '', tanksManual: !!i.tanksManual,
      })),
    })
  }

  const updateRow = (key, patch) => setEditApp((prev) => ({ ...prev, products: prev.products.map((r) => (r.key === key ? { ...r, ...patch } : r)) }))
  const removeRow = (key) => setEditApp((prev) => ({ ...prev, products: prev.products.filter((r) => r.key !== key) }))
  const filledRow = (name) => {
    const prod = products.find((p) => p.name === name)
    return { key: rowKey(), product: name, type: prod?.type || '', basis: prod?.basis || 'oz / M', rateOzM: prod?.rate != null ? prod.rate : '', rateOzA: '', target: '' }
  }
  // Swap the product on an existing row and re-fill its rate + type + basis
  // live from the Chemical Library — so typing in a new product auto-resets
  // everything about that line. Keeps the row's key/id so it edits in place.
  const swapProductRow = (key, name) => setEditApp((prev) => {
    if (!name || prev.products.some((r) => r.key !== key && r.product === name)) return prev
    const prod = products.find((p) => p.name === name)
    return {
      ...prev,
      products: prev.products.map((r) => (r.key === key
        ? { ...r, product: name, type: prod?.type || '', basis: prod?.basis || 'oz / M', rateOzM: prod?.rate != null ? prod.rate : '', rateOzA: '', target: '' }
        : r)),
    }
  })
  // ── Sheet view: quick inline edit of a single product line ────────────────
  // Tap a row → it becomes editable in place (searchable product + rate + Save).
  const startInline = (a, opts = {}) => setInlineEdit({
    id: a.id, area: a.area, plannedDate: a.plannedDate || null, trigger: a.trigger || { mode: 'date' },
    product: a.product, rateOzM: a.rateOzM ?? '', rateOzA: a.rateOzA ?? '', basis: a.basis || 'oz / M', type: a.type || '', target: a.target || '',
    tanks: a.tanks ?? null, notes: a.notes || '', // carried through so a quick edit doesn't wipe them
    origRateOzM: a.rateOzM ?? '', origProduct: a.product, // originals, to confirm a change before it commits
    focusNotes: !!opts.focusNotes,
  })
  // Swap the product mid-edit — re-fills rate + type + basis from the library live.
  const swapInline = (name) => setInlineEdit((prev) => {
    if (!prev) return prev
    const prod = products.find((p) => p.name === name)
    return { ...prev, product: name, type: prod?.type || '', basis: prod?.basis || 'oz / M', rateOzM: prod?.rate != null ? prod.rate : '', rateOzA: '', target: '' }
  })
  // Gate: tapping Save never changes a rate (or product) silently. If the rate
  // or product changed, pop a confirm banner first; only then does it commit.
  function saveInline() {
    if (!inlineEdit?.product) { setInlineEdit(null); return }
    const newRate = inlineEdit.rateOzM === '' ? null : Number(inlineEdit.rateOzM)
    const origRate = (inlineEdit.origRateOzM === '' || inlineEdit.origRateOzM == null) ? null : Number(inlineEdit.origRateOzM)
    const rateChanged = newRate !== origRate
    const productChanged = inlineEdit.product !== inlineEdit.origProduct
    const snap = { ...inlineEdit }
    if (rateChanged || productChanged) {
      setConfirmRate({ snap, product: snap.product, area: (snap.area || '').trim(), origRate, newRate, origProduct: snap.origProduct, productChanged })
      return
    }
    doSaveInline(snap) // nothing material changed (e.g. just a note) — save straight away
  }
  async function doSaveInline(snap) {
    if (!snap?.product) { setInlineEdit(null); return }
    setBusy(true)
    const editId = snap.id
    const prodName = snap.product
    const areaKey = (snap.area || '').trim()
    const newRate = snap.rateOzM === '' ? null : Number(snap.rateOzM)
    const inlineEdit = snap // the body below reads from the snapshot
    try {
      // Editing the rate stores oz/M and clears any stale oz/A (2.2 step 1).
      await db.upsertApplication({
        id: editId, programId: activeProgram.id, area: inlineEdit.area,
        plannedDate: inlineEdit.plannedDate || null, product: prodName,
        rateOzM: newRate,
        rateOzA: null,
        basis: inlineEdit.basis || 'oz / M', type: inlineEdit.type || null,
        target: inlineEdit.target || null, trigger: inlineEdit.trigger || { mode: 'date' },
        tanks: inlineEdit.tanks, notes: inlineEdit.notes,
      })
      // Sync the plan rate → Chemical Library areaRates (2.2 step 2) so the
      // library, plan, new sheets and Early Order all agree for that area.
      if (newRate != null) {
        const prod = products.find((p) => p.name === prodName)
        if (prod) {
          const nextRates = { ...(prod.areaRates || {}), [areaKey]: Math.round(newRate * 1000) / 1000 }
          await db.upsertProduct({ ...prod, areaRates: nextRates })
        }
      }
      const fresh = await db.fetchApplications(activeProgram.id)
      setAllApps(fresh)
      await onProductsChanged?.()
      setInlineEdit(null)
      showToast('Spray updated · library rate synced')
      // Offer to apply the new rate to this product's OTHER planned sprays on
      // the same area that used the OLD rate.
      const oldRate = snap.origRateOzM === '' || snap.origRateOzM == null ? null : Number(snap.origRateOzM)
      offerRateSync(fresh, { product: prodName, area: areaKey, newRate, oldRate, editId })
    } catch (e) {
      console.error(e)
      showToast('Could not save — check your connection')
    }
    setBusy(false)
  }
  const r3n = (v) => (v == null || v === '' || !isFinite(Number(v)) ? null : Math.round(Number(v) * 1000) / 1000)
  // After a rate change for product P on area A: find the other planned sprays
  // of P on A that used the OLD rate (not the ones tied to a sprayed sheet) and
  // offer to change them too. Rows on an approved-but-not-sprayed sheet are
  // included, with a warning when applied.
  const offerRateSync = (fresh, { product, area, newRate, oldRate, editId }) => {
    if (oldRate == null || newRate == null) return
    const a = (area || '').trim()
    const others = (fresh || []).filter((x) => x.product === product && (x.area || '').trim() === a && x.id !== editId
      && !(x.linkedSheetId && doneSheetIds.has(x.linkedSheetId))
      && r3n(x.rateOzM) === r3n(oldRate))
    if (!others.length) return
    const approvedIds = others.filter((x) => x.linkedSheetId).map((x) => x.id)
    setRateSync({ product, area: a, newRate: r3n(newRate), fromRate: r3n(oldRate), ids: others.map((x) => x.id), approvedIds })
  }
  // "Change all" — apply the new rate to the other sprays in ONE undo step.
  async function applyRateToOthers() {
    if (!rateSync) return
    setBusy(true)
    try {
      const apps = await db.fetchApplications(activeProgram.id)
      const rows = rateSync.ids.map((id) => apps.find((x) => x.id === id)).filter(Boolean)
      const before = rows.map((r) => ({ ...r }))
      pushUndo(async () => { for (const b of before) await db.upsertApplication({ ...b, programId: activeProgram.id }); setAllApps(await db.fetchApplications(activeProgram.id)) })
      for (const r of rows) await db.upsertApplication({ ...r, programId: activeProgram.id, rateOzM: rateSync.newRate, rateOzA: null })
      setAllApps(await db.fetchApplications(activeProgram.id))
      const warn = (rateSync.approvedIds || []).length
      showToast(warn ? `Updated ${rows.length} sprays · ${warn} on an approved sheet (the sheet itself won't change)` : `Updated ${rows.length} spray${rows.length !== 1 ? 's' : ''}`)
    } catch (e) { console.error(e); showToast('Could not update the others') }
    setRateSync(null); setBusy(false)
  }

  // ── Editable grid helpers ──────────────────────────────────────────────
  const markSaved = (id) => { setGridSaved((m) => ({ ...m, [id]: Date.now() })); setTimeout(() => setGridSaved((m) => { const n = { ...m }; delete n[id]; return n }), 2000) }
  const pushUndo = (fn) => { undoRef.current.push(fn); if (undoRef.current.length > 20) undoRef.current.shift() }
  // Commit one application row (fields already merged). Records an undo of the
  // prior state, saves, reloads and ticks "Saved". syncRate also writes the
  // library areaRate for this product + area.
  const gridCommit = async (before, next, opts = {}) => {
    // Capture the product's prior state so undo restores BOTH the row and the
    // library areaRate in a single step (1c).
    const prod = opts.syncRate && next.rateOzM != null ? products.find((p) => p.name === next.product) : null
    const prodBefore = prod ? { ...prod, areaRates: { ...(prod.areaRates || {}) } } : null
    pushUndo(async () => {
      await db.upsertApplication({ ...before, programId: activeProgram.id })
      if (prodBefore) { await db.upsertProduct(prodBefore); await onProductsChanged?.() }
      setAllApps(await db.fetchApplications(activeProgram.id))
    })
    try {
      await db.upsertApplication({ ...next, programId: activeProgram.id })
      if (prod) {
        const nextRates = { ...(prod.areaRates || {}), [(next.area || '').trim()]: Math.round(Number(next.rateOzM) * 1000) / 1000 }
        await db.upsertProduct({ ...prod, areaRates: nextRates })
      }
      const fresh = await db.fetchApplications(activeProgram.id)
      setAllApps(fresh)
      if (opts.syncRate) await onProductsChanged?.()
      markSaved(next.id)
      if (opts.syncRate && opts.oldRate != null) offerRateSync(fresh, { product: next.product, area: next.area, newRate: next.rateOzM, oldRate: opts.oldRate, editId: next.id })
    } catch (e) { console.error(e); showToast('Could not save') }
  }
  // Tank Planner → Early Order: set the chosen tank count on every planned spray
  // in an area, so the order quantities (rate × area × tanks) order for it.
  const applyTanksToArea = async (areaName, tanks, _waterRate, perTankSqft) => {
    const nt = Number(tanks)
    const spt = Number(perTankSqft) > 0 ? Math.round(Number(perTankSqft)) : null
    // Leave deliberately-skipped sprays (tanks 0) alone; set the rest.
    const targets = apps.filter((a) => a.area === areaName && a.tanks !== 0 && a.tanks !== '0')
    if (!targets.length) { showToast(`No planned sprays in ${areaName}`); return }
    try {
      // Set the tank count and, from the planner's total area, the area-per-tank
      // override — so rate × area/1000 × tanks orders for the whole acreage.
      for (const a of targets) await db.upsertApplication({ ...a, tanks: nt, tanksManual: true, ...(spt ? { sqftPerTankOverride: spt } : {}), programId: activeProgram.id })
      setAllApps(await db.fetchApplications(activeProgram.id))
      showToast(`Set ${nt % 1 === 0 ? nt : nt.toFixed(1)} tank${nt === 1 ? '' : 's'} on ${targets.length} spray${targets.length === 1 ? '' : 's'} in ${areaName}`)
    } catch (e) { console.error(e); showToast('Could not update tanks') }
  }
  // ---- Spares (contingency sprays ordered up front, no date) ----
  // Open the normal add-spray form, marked as a spare.
  function addSpare(area) {
    setEditApp({ area: area || (areaFilter !== 'all' ? areaFilter : (areaNames[0] || '')), kind: 'spare', spareTitle: 'Spare', plannedDate: null, products: [{ id: null, product: '', rateOzM: '', basis: 'oz / M' }], originalIds: [], trigger: { mode: 'date' } })
  }
  function editSpareGroup(group) {
    setEditApp({ area: group.area, kind: 'spare', spareGroup: group.key, spareTitle: group.title, plannedDate: null, trigger: group.items[0]?.trigger || { mode: 'date' }, tanks: group.items[0]?.tanks, originalIds: group.items.map((a) => a.id), products: group.items.map((a) => ({ key: a.id, id: a.id, product: a.product, rateOzM: a.rateOzM ?? '', rateOzA: a.rateOzA ?? '', basis: a.basis || 'oz / M', type: a.type, target: a.target, tanks: a.tanks ?? '', tanksManual: !!a.tanksManual })) })
  }
  async function removeSpareGroup(group) {
    if (!confirm(`Remove spare "${group.title}" in ${group.area}?`)) return
    setBusy(true)
    try { for (const a of group.items) await db.deleteApplication(a.id); setAllApps(await db.fetchApplications(activeProgram.id)); showToast('Spare removed') } catch (e) { console.error(e); showToast('Could not remove') }
    setBusy(false)
  }
  async function useSpareGroup(group) {
    const d = window.prompt('Date to run this spray (YYYY-MM-DD):', nowIso)
    if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return
    setBusy(true)
    try {
      // Turn the spare into a normal dated application, tagged "Spare used".
      // A spare's tank count was always the user's own; once it's a planned
      // spray (no longer kind 'spare') that intent is kept by flagging it manual,
      // so a "Both courses" area keeps using it instead of the combined default.
      for (const a of group.items) await db.upsertApplication({ ...a, programId: activeProgram.id, kind: 'planned', plannedDate: d, spareUsed: true, tanksManual: a.tanksManual || (a.tanks != null && a.tanks !== '') })
      setAllApps(await db.fetchApplications(activeProgram.id))
      showToast('Spare scheduled')
    } catch (e) { console.error(e); showToast('Could not schedule') }
    setBusy(false)
  }

  // Edit a library cell (caseSize / ozPerCase / costPerCase) — changes the
  // product for EVERY row using it, like editing the Pesticide List tab.
  const gridCommitProduct = async (prod, patch, label) => {
    const before = { ...prod }
    pushUndo(async () => { await db.upsertProduct(before); await onProductsChanged?.() })
    try {
      await db.upsertProduct({ ...prod, ...patch })
      await onProductsChanged?.()
      const n = visibleApps.filter((a) => a.product === prod.name).length
      showToast(`Updated ${prod.name} ${label} for ${n} spray${n !== 1 ? 's' : ''}`)
    } catch (e) { console.error(e); showToast('Could not save') }
  }
  const gridUndo = async () => {
    const fn = undoRef.current.pop()
    if (!fn) return
    try { await fn(); showToast('Undid last change') } catch (e) { console.error(e) }
  }
  useEffect(() => {
    const onKey = (e) => { if ((e.metaKey || e.ctrlKey) && String(e.key).toLowerCase() === 'z' && sheetLayout === 'grid') { e.preventDefault(); gridUndo() } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheetLayout])
  // Add or remove a product from the tank mix — lets you tap several at once.
  const toggleProductRow = (name) => setEditApp((prev) => {
    if (prev.products.some((r) => r.product === name)) return { ...prev, products: prev.products.filter((r) => r.product !== name) }
    const blankIdx = prev.products.findIndex((r) => !r.product)
    if (blankIdx >= 0) { const copy = [...prev.products]; copy[blankIdx] = filledRow(name); return { ...prev, products: copy } }
    return { ...prev, products: [...prev.products, filledRow(name)] }
  })

  async function saveApp() {
    const rows = (editApp.products || []).filter((r) => r.product)
    if (!editApp.area || rows.length === 0) {
      showToast('Pick an area and at least one product')
      return
    }
    setBusy(true)
    // One stable group id for a spare so its product rows stay together.
    const spareGroup = editApp.kind === 'spare' ? (editApp.spareGroup || crypto.randomUUID()) : null
    try {
      // Save each product in the mix (sharing the same area + date).
      for (const r of rows) {
        await db.upsertApplication({
          id: r.id,
          programId: activeProgram.id,
          area: editApp.area,
          // A spare carries no date and its kind/title; a normal planned spray
          // keeps its date and the default 'planned' kind.
          plannedDate: editApp.kind === 'spare' ? null : (editApp.plannedDate || null),
          kind: editApp.kind || 'planned',
          spareTitle: editApp.kind === 'spare' ? (editApp.spareTitle || 'Spare') : '',
          spareGroup,
          product: r.product,
          rateOzM: r.rateOzM === '' ? null : Number(r.rateOzM),
          rateOzA: r.rateOzA === '' ? null : Number(r.rateOzA),
          basis: r.basis || 'oz / M',
          type: r.type || null,
          target: r.target || null,
          trigger: editApp.trigger || { mode: 'date' },
          // Each product keeps its own tank count; a blank row falls back to the
          // group tanks (so a mix where one product needs more/fewer tanks no
          // longer forces splitting it into separate sprays). Mark it the user's
          // own (0 included) so a "Both courses" area uses it over the 8+9 default.
          tanks: (r.tanks != null && r.tanks !== '') ? Number(r.tanks) : editApp.tanks,
          tanksManual: (r.tanks != null && r.tanks !== '') || (editApp.tanks != null && editApp.tanks !== ''),
          // Water-in is the whole day's tank, so every product carries it.
          waterIn: !!editApp.waterIn,
        })
      }
      // Delete any products that were removed from the mix.
      const keptIds = new Set(rows.filter((r) => r.id).map((r) => r.id))
      for (const id of editApp.originalIds || []) {
        if (!keptIds.has(id)) await db.deleteApplication(id)
      }
      setAllApps(await db.fetchApplications(activeProgram.id))
      const wasSpare = editApp.kind === 'spare'
      setEditApp(null)
      showToast(wasSpare ? 'Spare saved' : 'Planned spray saved')
    } catch (e) {
      console.error(e)
      showToast('Could not save — check your connection')
    }
    setBusy(false)
  }

  // Delete a whole planned spray (every product on that area + date).
  async function deleteEvent() {
    if (!editApp.originalIds?.length) { setEditApp(null); return }
    if (!confirm('Delete this whole planned spray?')) return
    setBusy(true)
    try {
      for (const id of editApp.originalIds) await db.deleteApplication(id)
      setAllApps(await db.fetchApplications(activeProgram.id))
      setEditApp(null)
      showToast('Planned spray removed')
    } catch (e) {
      console.error(e)
      showToast('Could not remove')
    }
    setBusy(false)
  }

  function startCopy() {
    const nextYear = (activeProgram.year || new Date().getFullYear()) + 1
    setCopyForm({ year: nextYear, name: `${nextYear} Pesticide Plan`, matchWeekday: true })
  }

  // Shift any planned dates that aren't in the program's year to that year,
  // keeping month + day. Fixes old template dates pulled in on import.
  async function normalizeDates() {
    const yr = activeProgram.year
    const toFix = apps.filter((a) => a.plannedDate && a.plannedDate.slice(0, 4) !== String(yr))
    if (!toFix.length) return
    setBusy(true)
    try {
      for (const a of toFix) {
        await db.upsertApplication({ ...a, programId: activeProgram.id, plannedDate: `${yr}-${a.plannedDate.slice(5)}` })
      }
      setAllApps(await db.fetchApplications(activeProgram.id))
      showToast(`Dates moved into ${yr}`)
    } catch (e) {
      console.error(e)
      showToast('Could not fix the dates')
    }
    setBusy(false)
  }

  function startEditProgram() {
    setEditProgForm({ id: activeProgram.id, year: activeProgram.year, name: activeProgram.name || `${activeProgram.year} Program` })
  }
  async function runEditProgram() {
    setBusy(true)
    try {
      const updated = await db.updateProgram(editProgForm.id, { year: Number(editProgForm.year), name: editProgForm.name })
      setPrograms((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
      setActiveProgram(updated)
      setEditProgForm(null)
      showToast('Season updated')
    } catch (e) {
      console.error(e)
      showToast('Could not update the season')
    }
    setBusy(false)
  }

  function startOrderEdit(r) {
    const p = products.find((x) => x.name === r.name) || {}
    setOrderEdit({ name: r.name, caseSize: p.caseSize ?? '', ozPerCase: p.ozPerCase ?? '' })
  }
  async function saveOrderEdit() {
    const p = products.find((x) => x.name === orderEdit.name)
    if (!p) { setOrderEdit(null); return }
    setBusy(true)
    try {
      await db.upsertProduct({ ...p, caseSize: orderEdit.caseSize, ozPerCase: orderEdit.ozPerCase === '' ? null : Number(orderEdit.ozPerCase) })
      await onProductsChanged?.()
      setOrderEdit(null)
      showToast('Product updated')
    } catch (e) {
      console.error(e)
      showToast('Could not save the product')
    }
    setBusy(false)
  }

  function startNewProgram() {
    // Default to the next year we don't already have a program for.
    const years = programs.map((p) => p.year).filter(Boolean)
    let year = new Date().getFullYear()
    while (years.includes(year)) year += 1
    setNewForm({ year, name: `${year} Pesticide Plan` })
  }

  // ── Build From Last Year ──────────────────────────────────────────────
  // Recent GDD/day (base 32), for turning an observed spray interval into a GDD
  // target on growth-reg triggers. null when the season archive isn't loaded.
  const gddPerDay = (() => {
    if (!season.length) return null
    const g = gddSince(season, isoAddDays(nowIso, -30), 32)
    return g != null && g > 0 ? g / 30 : null
  })()
  const nextFreeYear = () => {
    const years = programs.map((p) => p.year).filter(Boolean)
    let y = new Date().getFullYear() + 1
    while (years.includes(y)) y += 1
    return y
  }
  function openBuild() {
    const years = recordYears(sheets)
    if (years.length === 0) { showToast('No completed sprays yet to learn from'); return }
    const sourceYear = years[0]
    const targetYear = nextFreeYear()
    const plan = buildPlanFromRecords(sheets, products, { sourceYear, targetYear, gddPerDay })
    setBuildPrev({ sourceYear, targetYear, years, plan })
  }
  function rebuild(patch) {
    setBuildPrev((prev) => {
      const next = { ...prev, ...patch }
      next.plan = buildPlanFromRecords(sheets, products, { sourceYear: next.sourceYear, targetYear: next.targetYear, gddPerDay })
      return next
    })
  }
  async function confirmBuild() {
    if (!buildPrev?.plan?.events?.length) return
    setBusy(true)
    try {
      const prog = await db.createProgram({ year: Number(buildPrev.targetYear), name: `${buildPrev.targetYear} Plan (from ${buildPrev.sourceYear})` })
      await db.bulkInsertApplications(prog.id, planToApplications(buildPrev.plan))
      setBuildPrev(null)
      await loadPrograms()
      await selectProgram(prog)
      showToast(`Drafted ${buildPrev.plan.stats.sprays} sprays for ${buildPrev.targetYear}`)
    } catch (e) {
      console.error(e)
      showToast('Could not build the plan')
    }
    setBusy(false)
  }

  async function runNewProgram() {
    setBusy(true)
    try {
      const prog = await db.createProgram({ year: Number(newForm.year), name: newForm.name })
      setNewForm(null)
      await loadPrograms()
      await selectProgram(prog)
      showToast('New season created — add applications when ready')
    } catch (e) {
      console.error(e)
      showToast('Could not create the season')
    }
    setBusy(false)
  }

  async function runCopy() {
    setBusy(true)
    try {
      const prog = await db.copyProgram(activeProgram.id, {
        year: Number(copyForm.year),
        name: copyForm.name,
        fromYear: activeProgram.year,
        matchWeekday: !!copyForm.matchWeekday,
      })
      setCopyForm(null)
      await loadPrograms()
      await selectProgram(prog)
      showToast('New season created')
    } catch (e) {
      console.error(e)
      showToast('Could not roll forward')
    }
    setBusy(false)
  }

  if (loading) {
    return (
      <div className="pt-16 flex justify-center">
        <Loader2 className="animate-spin text-slate-300" size={26} />
      </div>
    )
  }

  // Per-area counts for the current program.
  const areaCounts = {}
  apps.forEach((a) => { areaCounts[a.area] = (areaCounts[a.area] || 0) + 1 })
  // Areas that have spares but no planned sprays still need a tab so you can see them.
  spares.forEach((a) => { if (areaCounts[a.area] == null) areaCounts[a.area] = 0 })
  const areaNames = Object.keys(areaCounts).sort()
  const visibleApps = areaFilter === 'all' ? apps : apps.filter((a) => a.area === areaFilter)
  // Rough cost of one application (rate × area × tanks → oz → cases → $), for the
  // spares' "Spares: N · $X" summary. Uses the same inputs as Early Order.
  const appCost = (a) => {
    const area = areaMatch(areas, a.area); const prod = products.find((p) => p.name === a.product)
    const r = planAppOz(a, area, prod); const oz = r?.oz
    const ozPerCase = Number(prod?.ozPerCase) || 0, costPerCase = Number(prod?.costPerCase) || 0
    if (!oz || !isFinite(oz) || !ozPerCase || !costPerCase) return 0
    return (oz / ozPerCase) * costPerCase
  }
  // Group a multi-product spare's rows back into one spare.
  const spareGroupsFor = (list) => {
    const by = {}
    list.forEach((s) => { const k = s.spareGroup || s.id; (by[k] = by[k] || { key: k, area: s.area, title: s.spareTitle || 'Spare', items: [] }).items.push(s) })
    return Object.values(by).map((g) => ({ ...g, cost: g.items.reduce((x, a) => x + appCost(a), 0) }))
  }
  const visibleSpareGroups = spareGroupsFor(areaFilter === 'all' ? spares : spares.filter((s) => s.area === areaFilter))
  // Areas that carry planned sprays, each with its current tank count and the
  // REAL total area it covers (area-per-tank × tanks), fed to the Tank Planner so
  // every area remembers its own setup instead of sharing one tank number.
  const plannerAreas = areaNames.map((name) => {
    const areaApps = apps.filter((a) => a.area === name)
    const withTanks = areaApps.find((a) => a.tanks != null && a.tanks !== '' && a.tanks !== 0 && a.tanks !== '0')
    const curTanks = withTanks ? Number(withTanks.tanks) : null
    const ar = areaMatch(areas, name)
    const perTank = Number(withTanks?.sqftPerTankOverride) > 0 ? Number(withTanks.sqftPerTankOverride) : (Number(ar?.sqft) || 0)
    const totalSqft = curTanks && perTank ? perTank * curTanks : (Number(ar?.sqft) || 0)
    return { name, sqft: totalSqft, tanks: curTanks }
  })

  // Derived groupings + a season summary for the redesigned browse views.
  const monthGroups = groupByMonth(visibleApps)
  const areaGroups = groupByArea(visibleApps)
  const thisMonth = new Date().toISOString().slice(0, 7)
  const datedApps = visibleApps.filter((a) => a.plannedDate).map((a) => a.plannedDate).sort()
  const seasonSpan = datedApps.length ? `${fmtDate(datedApps[0])} – ${fmtDate(datedApps[datedApps.length - 1])}` : '—'
  const summary = [
    { label: 'Applications', value: visibleApps.length },
    { label: 'Spray days', value: uniqueDays(visibleApps) },
    { label: 'Areas', value: new Set(visibleApps.map((a) => a.area)).size },
    { label: 'Season', value: seasonSpan, wide: true },
  ]

  // What's due in the next 7 days (across the whole course) — shown on top so
  // you see this week's sprays without scrolling.
  const _today = new Date(); _today.setHours(0, 0, 0, 0)
  const _in7 = new Date(_today); _in7.setDate(_in7.getDate() + 7)
  const isoLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const todayIso = isoLocal(_today)
  const in7Iso = isoLocal(_in7)
  // Once the spray for a planned application has actually been signed off
  // (its linked sheet is approved/completed/logged), it drops off the "to do"
  // lists — it's done, not something still coming up or overdue.
  const doneSheetIds = new Set((sheets || []).filter((s) => sheetApplied(s)).map((s) => s.id))
  const isEventComplete = (ev) => (ev.items || []).some((i) => i.linkedSheetId && doneSheetIds.has(i.linkedSheetId))
  // The top "This Week" banner shows upcoming sprays only (next 7 days) — no
  // overdue/past-date sprays here, by design.
  const thisWeekEvents = groupByEvent(apps.filter((a) => a.plannedDate && a.plannedDate >= todayIso && a.plannedDate <= in7Iso)).filter((ev) => !isEventComplete(ev))
  // Actual spray sheets dated this week that AREN'T a program application (e.g. a
  // hand-made Rough Monday sheet) — so This Week matches the Spray Program
  // calendar. Skip any already shown as a program event or linked to one.
  const _shownKeys = new Set(thisWeekEvents.map((ev) => `${ev.area}||${ev.date}`))
  const _linkedIds = new Set(apps.map((a) => a.linkedSheetId).filter(Boolean))
  const thisWeekSheets = (sheets || []).filter((s) => s.date && s.date >= todayIso && s.date <= in7Iso && !_linkedIds.has(s.id) && !_shownKeys.has(`${s.area}||${s.date}`))
  const offYearCount = activeProgram ? apps.filter((a) => a.plannedDate && a.plannedDate.slice(0, 4) !== String(activeProgram.year)).length : 0

  // Early-order totals. Two scopes:
  //  • "This course" — the apps/areas currently in view (respects the area filter).
  //  • "All courses" — every area counted once across the whole year, so a shared
  //    area like Rough is ordered once and its cases round once per product (not
  //    once per course, which made Rough cost differ between Blue and Gold).
  // With no course selected the view is already all-courses, so there's nothing
  // to toggle. (The toggle's own useState is declared with the other hooks at the
  // top of the component — never after the `if (loading) return` early return.)
  const orderIsAll = !courseFilter || orderAllCourses
  // Early Order includes spares (they're ordered up front and kept on hand).
  // allApps already carries spares; the scoped list adds the in-scope ones.
  const orderBase = orderIsAll ? allApps : [...visibleApps, ...(areaFilter === 'all' ? spares : spares.filter((s) => s.area === areaFilter))]
  const earlyOrder = computeEarlyOrder(orderBase, products, orderIsAll ? fullAreas : areas)
  // An area that belongs to every course (tag "both", e.g. Rough) is "shared":
  // in a per-course view its cost is a partial allocation, so flag it.
  const sharedArea = (name) => !orderIsAll && (fullAreas?.[name] ?? fullAreas?.[String(name ?? '').trim()])?.course === 'both'
  // One Early-Order product card, reused whether the list is flat or grouped by company.
  const renderOrderRow = (r) => {
    const areasUsed = Object.entries(r.byArea).sort((a, b) => b[1] - a[1])
    const editing = orderEdit?.name === r.name
    const fill = typeColorOf(r.type)
    return (
      <div key={r.name} className="bg-white rounded-2xl border border-black/5 p-3 shadow-sm">
        <button onClick={() => startOrderEdit(r)} className="w-full text-left flex items-start gap-3">
          <span className="w-2 h-2 rounded-full shrink-0 mt-1.5" style={{ backgroundColor: fill ? fill.bg : typeColor(r.type) }} />
          <div className="min-w-0 flex-1">
            <p className="font-body text-sm font-semibold text-slate-800 truncate flex items-center gap-1"><span className="rounded px-1.5 py-0.5 truncate" style={fill ? { backgroundColor: fill.bg, color: fill.text } : undefined}>{r.name}</span> <Pencil size={11} className="text-slate-300 shrink-0" /></p>
            <p className="font-body text-[11px] text-slate-400">
              {Math.round(r.totalOz).toLocaleString()} oz needed{r.onHandOz > 0 ? ` − ${Math.round(r.onHandOz).toLocaleString()} on hand` : ''}{r.caseSize ? ` · ${r.caseSize}` : ''}{r.ozPerCase ? ` @ ${r.ozPerCase} oz/case` : ''}
            </p>
          </div>
          <div className="text-right shrink-0">
            {r.casesToOrder != null ? (
              <>
                <p className="font-display text-lg font-bold text-slate-900 leading-none">{r.casesToOrder}</p>
                <p className="font-body text-[9px] uppercase tracking-wide text-slate-400 mt-0.5">case{r.casesToOrder !== 1 ? 's' : ''} · need {round1(r.casesExact)}</p>
                {r.spareCases > 0 && <p className="font-body text-[9px] font-bold mt-0.5" style={{ color: '#92660D' }}>{r.plannedCases} planned + {r.spareCases} spare</p>}
                {r.estCost != null ? <p className="font-body text-[11px] font-bold mt-0.5" style={{ color: FERN }}>${r.estCost.toLocaleString('en-US', { maximumFractionDigits: 0 })}</p> : <p className="font-body text-[10px] font-semibold text-amber-600 mt-0.5">— no price</p>}
              </>
            ) : (
              <p className="font-body text-[11px] font-semibold text-amber-600">add oz/case</p>
            )}
          </div>
        </button>
        {editing && (
          <div className="mt-2 pt-2 border-t border-slate-100 grid grid-cols-2 gap-2">
            <div>
              <label className="font-body text-[10px] font-bold text-slate-400 uppercase block mb-1">Case size</label>
              <input value={orderEdit.caseSize} onChange={(e) => setOrderEdit({ ...orderEdit, caseSize: e.target.value })} className="w-full border border-slate-200 rounded-lg px-2.5 py-2 text-sm font-body bg-white" placeholder="4 x 1 Gal" />
            </div>
            <div>
              <label className="font-body text-[10px] font-bold text-slate-400 uppercase block mb-1">Oz / case</label>
              <input type="number" inputMode="decimal" step="any" value={orderEdit.ozPerCase} onChange={(e) => setOrderEdit({ ...orderEdit, ozPerCase: e.target.value })} className="w-full border border-slate-200 rounded-lg px-2.5 py-2 text-sm font-body bg-white" placeholder="512" />
            </div>
            <div className="col-span-2 flex gap-2">
              <button onClick={() => setOrderEdit(null)} className="flex-1 py-2 rounded-lg text-[12px] font-semibold font-body text-slate-500 border border-slate-200">Cancel</button>
              <button onClick={saveOrderEdit} disabled={busy} className="flex-1 py-2 rounded-lg text-[12px] font-bold font-body text-white disabled:opacity-50" style={{ backgroundColor: FOREST }}>Save</button>
            </div>
          </div>
        )}
        {!editing && areasUsed.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-2 pl-5">
            {areasUsed.map(([area, oz]) => (
              <span key={area} className="font-body text-[10px] px-2 py-0.5 rounded-full" style={{ backgroundColor: '#F0F6F2', color: FERN }}>{area}: {Math.round(oz).toLocaleString()} oz{sharedArea(area) ? ' · shared' : ''}</span>
            ))}
          </div>
        )}
      </div>
    )
  }
  const exportEarlyOrder = () => {
    const areaCols = earlyOrder.areaList
    const rows = [['Company', 'Product', 'Type', 'Total oz needed', 'On hand oz', 'Net oz', 'Case size', 'Oz/case', 'Cases needed', 'Cases to order', 'Cost/case', 'Est. cost', ...areaCols]]
    // Group the CSV by company too, with a subtotal line per company.
    const groups = earlyOrder.hasCompanies ? earlyOrder.companies : [{ company: '', rows: earlyOrder.rows, cases: earlyOrder.casesTotal, estCost: earlyOrder.estTotalCost }]
    groups.forEach((c) => {
      c.rows.forEach((r) => rows.push([
        r.company || '', r.name, r.type, Math.round(r.totalOz), Math.round(r.onHandOz || 0), Math.round(r.netOz || 0), r.caseSize, r.ozPerCase || '',
        r.casesExact != null ? round1(r.casesExact) : '', r.casesToOrder != null ? r.casesToOrder : '',
        r.costPerCase || '', r.estCost != null ? r.estCost : '',
        ...areaCols.map((a) => Math.round(r.byArea[a] || 0)),
      ]))
      if (earlyOrder.hasCompanies) rows.push([`${c.company || 'No company'} subtotal`, '', '', '', '', '', '', '', '', c.cases, '', c.estCost])
    })
    rows.push([])
    rows.push(['TOTAL', '', '', '', '', '', '', '', '', earlyOrder.casesTotal, '', earlyOrder.estTotalCost])
    downloadCSV(rows, `Early_Order_${activeProgram?.year || ''}.csv`)
  }

  // A whole planned spray: date + area + the tank mix. Tapping the card opens it
  // to edit; a separate button sits underneath (in the gap before the next spray)
  // to turn it straight into a spray sheet.
  const EventCard = (ev, opts = {}) => {
    const status = eventStatus(ev)
    const trig = normalizeTrigger(ev.items[0]?.trigger, ev.items[0]?.type)
    return (
    <div key={ev.key}>
      <div onClick={() => openEvent(ev.items)} className="cursor-pointer bg-white rounded-xl border border-black/5 overflow-hidden shadow-sm hover:border-slate-200 transition">
        <div className="flex items-center justify-between px-3 py-1.5 gap-2" style={{ backgroundColor: '#F0F6F2' }}>
          <p className="font-body text-[11px] font-bold flex items-center gap-1.5 min-w-0" style={{ color: FOREST }}>
            <Calendar size={11} className="shrink-0" /><span className="truncate">{trig.mode === 'date' ? fmtDateHeading(ev.date) : describeTrigger(trig, ev.items[0]?.type)}</span>
          </p>
          <div className="flex items-center gap-1.5 shrink-0">
            <StatusChip status={status} />
            <span className="font-body text-[10px] font-semibold px-2 py-0.5 rounded-full" style={{ backgroundColor: 'white', color: FERN }}>
              {opts.badge != null ? opts.badge : ev.area}
            </span>
          </div>
        </div>
        {status.detail && status.state !== 'done' && (
          <div className="px-3 pt-1 pb-0">
            <p className="font-body text-[10.5px] text-slate-400">{status.detail}{status.projectedDate && status.state !== 'due' && status.state !== 'overdue' ? ` · ~${fmtDate(status.projectedDate)}` : ''}</p>
          </div>
        )}
        <div className="divide-y divide-black/5">
          {ev.items.map((a) => {
            const rate = a.rateOzM ? `${a.rateOzM} oz/M` : a.model?.rate || ''
            const sub = `${rate}${rate && a.target ? ' · ' : ''}${a.target || ''}`
            return (
              <div key={a.id} className="flex items-center gap-2 px-3 py-1.5" style={{ borderLeft: `3px solid ${typeColor(a.type)}` }}>
                <span className="font-body text-[12.5px] font-bold text-slate-800 whitespace-nowrap shrink-0">{a.product}</span>
                {a.model?.generic && <span className="font-body text-[8px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 uppercase tracking-wide shrink-0">Gen</span>}
                <span className="font-body text-[10.5px] text-slate-400 truncate flex-1 min-w-0">{sub}</span>
                {a.type && (
                  <span className="font-body text-[8.5px] font-bold uppercase tracking-wide shrink-0" style={{ color: typeColor(a.type) }}>{a.type}</span>
                )}
              </div>
            )
          })}
        </div>
      </div>
      {onCreateSheet && (
        <button onClick={() => onCreateSheet(ev.items)} className="mt-1.5 w-full flex items-center justify-center gap-1.5 py-2 rounded-xl border border-dashed font-body text-xs font-bold transition hover:bg-white" style={{ color: FOREST, borderColor: GOLD, backgroundColor: '#FFFDF6' }}>
          <ClipboardList size={13} /> Create spray sheet for this
        </button>
      )}
    </div>
    )
  }

  return (
    <div className="pt-6 pb-10">
      {toast && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 text-white px-4 py-2.5 rounded-full shadow-xl text-sm font-body font-medium" style={{ backgroundColor: '#1A1A16' }}>
          {toast}
        </div>
      )}

      <div className="flex items-center justify-between mb-1 flex-wrap gap-2">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900">Annual Program</h2>
          <p className="font-body text-xs text-slate-400 mt-0.5">Your season-long spray plan, by area</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {activeProgram && (
            <button onClick={startAddApp} className="font-body text-xs font-bold px-3.5 py-2 rounded-full flex items-center gap-1.5" style={{ backgroundColor: FOREST, color: 'white' }}>
              <Plus size={14} /> Add Application
            </button>
          )}
          <input ref={flatFileRef} type="file" accept=".xlsx,.xls" onChange={onFlatFile} className="hidden" />
          <input ref={fileRef} type="file" accept=".xlsx,.xls" onChange={onFileChosen} className="hidden" />
          {/* Everything else — import / build — tucked into one menu */}
          <div className="relative">
            <button onClick={() => setToolsOpen((o) => !o)} className="font-body text-xs font-bold px-3.5 py-2 rounded-full flex items-center gap-1.5" style={{ color: FOREST, border: `1px solid ${'#E2E8F0'}`, backgroundColor: 'white' }}>
              <Sparkles size={13} /> Build / Import <ChevronDown size={13} />
            </button>
            {toolsOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setToolsOpen(false)} />
                <div className="absolute right-0 mt-1 z-50 w-52 rounded-xl shadow-xl py-1 bg-white" style={{ border: '1px solid #E2E8F0' }}>
                  {[
                    ['Build from logged sprays', () => setFromSprays(true), true],
                    ['Build from Models', () => openBuildSetup(), true],
                    ['Import full plan (Excel)', () => fileRef.current?.click(), true],
                    ...(activeProgram ? [['Import sprays (Excel)', () => flatFileRef.current?.click(), true], ['Download blank template', () => downloadFlatTemplate(), true], ['Load 2027 plan water-in & notes', () => loadPlan2027(), true]] : []),
                  ].map(([label, fn]) => (
                    <button key={label} onClick={() => { setToolsOpen(false); fn() }} className="w-full text-left font-body text-sm px-4 py-2 hover:bg-slate-50" style={{ color: FOREST }}>{label}</button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {fromSprays && (() => {
        const yrs = sprayYears(sheets)
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(26,26,22,0.45)' }} onClick={() => !busy && setFromSprays(null)}>
            <div className="bg-white rounded-2xl border-2 p-4 shadow-2xl w-full max-w-sm" style={{ borderColor: GOLD }} onClick={(e) => e.stopPropagation()}>
              <p className="font-display text-base font-semibold mb-1" style={{ color: FOREST }}>Build a program from logged sprays</p>
              <p className="font-body text-xs text-slate-500 mb-3">Turns the sprays you&apos;ve logged for a year into that year&apos;s Annual Program — one application per product, linked back to the spray record. Pick a year:</p>
              {yrs.length === 0 ? (
                <p className="font-body text-sm text-slate-400 py-3 text-center">No logged sprays found yet.</p>
              ) : (
                <div className="space-y-2">
                  {yrs.map(({ year, sprays }) => {
                    const exists = programs.find((p) => Number(p.year) === Number(year))
                    return (
                      <button key={year} onClick={() => !busy && buildFromSprays(year)} disabled={busy} className="w-full flex items-center justify-between gap-3 rounded-xl border p-3 text-left disabled:opacity-50" style={{ borderColor: HAIR, backgroundColor: PAPER }}>
                        <div>
                          <span className="font-display text-[15px] font-bold" style={{ color: FOREST }}>{year}</span>
                          <span className="font-body text-[12px] ml-2" style={{ color: INK_2 }}>{sprays} spray{sprays !== 1 ? 's' : ''} logged</span>
                          {exists && <div className="font-body text-[11px] mt-0.5" style={{ color: AMBER }}>A {year} program exists — these will be added to it</div>}
                        </div>
                        <span className="font-body text-xs font-bold px-3 py-1.5 rounded-full text-white shrink-0" style={{ backgroundColor: FOREST }}>{exists ? 'Add' : 'Build'}</span>
                      </button>
                    )
                  })}
                </div>
              )}
              <button onClick={() => !busy && setFromSprays(null)} className="w-full mt-3 py-2.5 rounded-xl text-sm font-semibold font-body text-slate-500 border border-slate-200">{busy ? 'Building…' : 'Cancel'}</button>
            </div>
          </div>
        )
      })()}

      {bpSetup && (
        <BuildSetup
          setup={bpSetup} setSetup={setBpSetup} areas={areas} products={products}
          onSaved={async (prog, summary, areaList, year) => { await loadPrograms(); await selectProgram(prog); setBpSetup(null); showToast(summary); tuneProgramToSite(prog.id, year, areaList).catch(() => {}) }}
          onClose={() => setBpSetup(null)}
        />
      )}

      {/* Simple-list import preview */}
      {flatPrev && (
        <div className="bg-white rounded-2xl border-2 p-4 my-4 shadow-sm" style={{ borderColor: GOLD }}>
          <p className="font-display text-base font-semibold text-slate-900 mb-1">Import sprays into {activeProgram?.name || 'this season'}</p>
          {flatPrev.error ? (
            <p className="font-body text-sm text-red-600 mt-1">{flatPrev.error}</p>
          ) : (
            <p className="font-body text-sm text-slate-600">
              Found <b>{flatPrev.count}</b> planned application{flatPrev.count !== 1 ? 's' : ''} in “{flatPrev.fileName}”. These add to the current season as planned sprays. Match product names to your Chemical Library so rates and groups link up.
            </p>
          )}
          <div className="flex gap-2 pt-3">
            <button onClick={() => setFlatPrev(null)} className="flex-1 py-2.5 rounded-xl text-sm font-semibold font-body text-slate-500 border border-slate-200">Cancel</button>
            {!flatPrev.error && flatPrev.count > 0 && (
              <button onClick={confirmFlat} disabled={busy} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white disabled:opacity-60 flex items-center justify-center gap-2" style={{ backgroundColor: FOREST }}>
                {busy ? <Loader2 size={15} className="animate-spin" /> : null}
                {busy ? 'Importing…' : `Import ${flatPrev.count}`}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Import preview / confirm */}
      {imp && (
        <div className="bg-white rounded-2xl border-2 p-4 my-4 shadow-sm" style={{ borderColor: GOLD }}>
          {imp.stage === 'parsing' ? (
            <div className="flex items-center gap-3 text-slate-500 font-body text-sm py-2">
              <Loader2 className="animate-spin" size={18} /> Reading your spreadsheet…
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 mb-3">
                <FileSpreadsheet size={18} style={{ color: FERN }} />
                <p className="font-display text-base font-semibold text-slate-900">Import preview</p>
              </div>

              <div className="grid grid-cols-2 gap-3 mb-4">
                <label className="flex items-start gap-2 rounded-xl border border-slate-200 p-3 cursor-pointer">
                  <input type="checkbox" checked={imp.importProducts} onChange={(e) => setImp({ ...imp, importProducts: e.target.checked })} className="mt-0.5" style={{ accentColor: FERN }} />
                  <span>
                    <span className="font-body text-sm font-semibold text-slate-800 block">{imp.data.products.length} products</span>
                    <span className="font-body text-[11px] text-slate-400">Add / update the Chemical Library (keeps existing stock)</span>
                  </span>
                </label>
                <label className="flex items-start gap-2 rounded-xl border border-slate-200 p-3 cursor-pointer">
                  <input type="checkbox" checked={imp.importProgram} onChange={(e) => setImp({ ...imp, importProgram: e.target.checked })} className="mt-0.5" style={{ accentColor: FERN }} />
                  <span>
                    <span className="font-body text-sm font-semibold text-slate-800 block">{imp.data.applications.length} planned applications</span>
                    <span className="font-body text-[11px] text-slate-400">Across {Object.keys(imp.data.areaCounts).filter((k) => imp.data.areaCounts[k] > 0).length} areas</span>
                  </span>
                </label>
              </div>

              {imp.importProgram && (
                <div className="grid grid-cols-2 gap-3 mb-3">
                  <div>
                    <label className="font-body text-[11px] font-bold text-slate-400 uppercase tracking-wide block mb-1.5">Program name</label>
                    <input value={imp.name} onChange={(e) => setImp({ ...imp, name: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
                  </div>
                  <div>
                    <label className="font-body text-[11px] font-bold text-slate-400 uppercase tracking-wide block mb-1.5">Year</label>
                    <input type="number" inputMode="decimal" value={imp.year} onChange={(e) => setImp({ ...imp, year: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
                  </div>
                </div>
              )}

              {imp.data.unmatched.length > 0 && (
                <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-100 p-3 mb-3">
                  <AlertTriangle size={15} className="text-amber-500 shrink-0 mt-0.5" />
                  <p className="font-body text-[11px] text-amber-700">
                    {imp.data.unmatched.length} program product{imp.data.unmatched.length !== 1 ? 's' : ''} not found in the product list — they'll still be imported by name, just add their details later in the Chemical Library: <b>{imp.data.unmatched.join(', ')}</b>
                  </p>
                </div>
              )}

              <div className="flex gap-2">
                <button onClick={() => setImp(null)} disabled={busy} className="flex-1 py-2.5 rounded-xl text-sm font-semibold font-body text-slate-500 border border-slate-200">Cancel</button>
                <button onClick={runImport} disabled={busy || (!imp.importProducts && !imp.importProgram)} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white flex items-center justify-center gap-2 disabled:opacity-50" style={{ backgroundColor: FOREST }}>
                  {busy ? <><Loader2 className="animate-spin" size={15} /> Importing…</> : <><Check size={15} /> Import</>}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Planned-spray editor — opens as a centered popup so you edit in place */}
      {confirmRate && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-5" style={{ backgroundColor: 'rgba(26,26,22,0.5)' }} onClick={() => { const r = confirmRate; setConfirmRate(null); if (r && r.onCancel) r.onCancel() }}>
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-5 border-2" style={{ borderColor: GOLD }} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 mb-2">
              <AlertTriangle size={18} style={{ color: '#B07A16' }} />
              <p className="font-display text-base font-bold" style={{ color: FOREST }}>{confirmRate.costLabel ? 'Confirm cost change' : 'Confirm rate change'}</p>
            </div>
            <p className="font-body text-[13px] text-slate-700 leading-relaxed">
              <b>{confirmRate.product}</b> on <b>{confirmRate.area || '—'}</b>
            </p>
            {confirmRate.productChanged && <p className="font-body text-[12px] text-slate-500 mt-1">Product changing to <b>{confirmRate.product}</b> (was {confirmRate.origProduct}).</p>}
            {confirmRate.costLabel ? (
              <p className="font-body text-[13px] text-slate-700 mt-1">Cost/case <b>{confirmRate.origRate == null ? '—' : `$${Number(confirmRate.origRate).toLocaleString('en-US', { maximumFractionDigits: 2 })}`}</b> → <b style={{ color: FOREST }}>{confirmRate.newRate == null ? '—' : `$${Number(confirmRate.newRate).toLocaleString('en-US', { maximumFractionDigits: 2 })}`}</b></p>
            ) : (
              <p className="font-body text-[13px] text-slate-700 mt-1">Rate <b>{confirmRate.origRate == null ? '—' : Number(confirmRate.origRate).toFixed(3)}</b> → <b style={{ color: FOREST }}>{confirmRate.newRate == null ? '—' : `${Number(confirmRate.newRate).toFixed(3)} oz/M`}</b></p>
            )}
            <p className="font-body text-[11px] text-slate-400 mt-1.5">{confirmRate.costLabel ? 'This changes the cost for every spray of this product across the whole program.' : 'This updates the plan and the Chemical Library rate for this area. Other sprays aren’t touched unless you choose to after.'}</p>
            <div className="flex gap-2 mt-4">
              <button type="button" onClick={() => { const r = confirmRate; setConfirmRate(null); if (r && r.onCancel) r.onCancel() }} className="flex-1 py-2.5 rounded-xl text-sm font-semibold font-body text-slate-600 border border-slate-200">Cancel</button>
              <button type="button" onClick={() => { const r = confirmRate; setConfirmRate(null); if (r.run) r.run(); else doSaveInline(r.snap) }} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white" style={{ backgroundColor: FOREST }}>Confirm change</button>
            </div>
          </div>
        </div>
      )}

      {rateSync && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] w-[min(92vw,540px)] rounded-2xl shadow-2xl border p-3.5 flex items-center gap-3" style={{ backgroundColor: 'white', borderColor: GOLD }}>
          <div className="min-w-0 flex-1">
            <p className="font-body text-[13px] font-semibold text-slate-800">{rateSync.product} on {rateSync.area}</p>
            <p className="font-body text-[12px] text-slate-500"><b>{rateSync.ids.length} other spray{rateSync.ids.length !== 1 ? 's' : ''}</b> use {String(rateSync.fromRate)} oz/M.{(rateSync.approvedIds || []).length ? ` (${rateSync.approvedIds.length} on an approved sheet)` : ''}</p>
          </div>
          <button onClick={applyRateToOthers} disabled={busy} className="font-body text-[12px] font-bold text-white px-3 py-2 rounded-xl shrink-0 disabled:opacity-50" style={{ backgroundColor: FOREST }}>Change all to {String(rateSync.newRate)}</button>
          <button onClick={() => setRateSync(null)} className="font-body text-[12px] font-semibold text-slate-500 px-2.5 py-2 rounded-xl border border-slate-200 shrink-0">Only this one</button>
        </div>
      )}

      {planLoad && (
        <div className="fixed inset-0 z-50 flex items-start justify-center p-3 overflow-y-auto" style={{ backgroundColor: 'rgba(26,26,22,0.45)' }} onClick={() => setPlanLoad(null)}>
          <div className="bg-white rounded-2xl border-2 p-4 shadow-2xl my-10 w-full max-w-lg" style={{ borderColor: GOLD }} onClick={(e) => e.stopPropagation()}>
            <p className="font-display text-base font-semibold text-slate-900 mb-2">2027 plan loaded</p>
            <div className="space-y-1.5 font-body text-[13px] text-slate-600">
              <p><b style={{ color: FOREST }}>{planLoad.wiFound}/{planLoad.wiTotal}</b> water-in days matched and set.</p>
              <p><b style={{ color: FOREST }}>{planLoad.noteDaysFound}/{planLoad.noteDaysTotal}</b> note days matched and added.</p>
              {planLoad.missWI.length > 0 && (
                <div className="mt-2"><p className="font-bold text-[12px]" style={{ color: '#B45309' }}>Water-in not found ({planLoad.missWI.length}):</p><p className="text-[11px] text-slate-500">{planLoad.missWI.join(' · ')}</p></div>
              )}
              {planLoad.missNote.length > 0 && (
                <div className="mt-2"><p className="font-bold text-[12px]" style={{ color: '#B45309' }}>Notes not found ({planLoad.missNote.length}):</p><p className="text-[11px] text-slate-500">{planLoad.missNote.join(' · ')}</p></div>
              )}
              {planLoad.missWI.length === 0 && planLoad.missNote.length === 0 && <p style={{ color: FERN }}>Everything matched.</p>}
            </div>
            <p className="font-body text-[11px] text-slate-400 mt-2">Not-found rows are usually a date or area that isn't in this program yet. Add the spray, then run this again — it won't duplicate what's already set.</p>
            <button onClick={() => setPlanLoad(null)} className="mt-3 w-full py-2.5 rounded-xl text-sm font-bold font-body text-white" style={{ backgroundColor: FOREST }}>Done</button>
          </div>
        </div>
      )}

      {editApp && (
        <div className="fixed inset-0 z-50 flex items-start justify-center p-3 overflow-y-auto overscroll-contain" style={{ backgroundColor: 'rgba(26,26,22,0.45)' }} onClick={() => setEditApp(null)}>
        <div className="bg-white rounded-2xl border-2 p-4 shadow-2xl my-6 w-full max-w-4xl" style={{ borderColor: GOLD }} onClick={(e) => e.stopPropagation()}>
          <p className="font-display text-base font-semibold text-slate-900 mb-1">
            {editApp.kind === 'spare'
              ? (editApp.originalIds?.length ? 'Edit spare' : 'New spare')
              : (editApp.originalIds?.length ? 'Edit planned spray' : 'New planned spray')}
          </p>
          <p className="font-body text-xs text-slate-400 mb-3">{editApp.kind === 'spare' ? 'A contingency spray — ordered up front, with no date until you use it.' : 'One area, one date, and everything going in the tank.'}</p>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-body text-[11px] font-bold text-slate-400 uppercase tracking-wide block mb-1.5">Area</label>
                <input list="ap-areas" value={editApp.area} onChange={(e) => setEditApp({ ...editApp, area: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" placeholder="e.g. Blue Greens" />
                <datalist id="ap-areas">
                  {[...new Set([...areaNames, ...Object.keys(areas || {})])].map((a) => <option key={a} value={a} />)}
                </datalist>
              </div>
              {editApp.kind === 'spare' ? (
                <div>
                  <label className="font-body text-[11px] font-bold text-slate-400 uppercase tracking-wide block mb-1.5">Spare name</label>
                  <input value={editApp.spareTitle || ''} onChange={(e) => setEditApp({ ...editApp, spareTitle: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" placeholder="Spare – Pythium" />
                </div>
              ) : (
                <div>
                  <label className="font-body text-[11px] font-bold text-slate-400 uppercase tracking-wide block mb-1.5">Baseline date</label>
                  <input type="date" value={editApp.plannedDate || ''} onChange={(e) => setEditApp({ ...editApp, plannedDate: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
                </div>
              )}
            </div>

            <div>
              <label className="font-body text-[11px] font-bold text-slate-400 uppercase tracking-wide block mb-1.5">Tanks — default for all products</label>
              <input type="number" min="0" step="0.5" inputMode="decimal"
                value={editApp.tanks ?? ''}
                onChange={(e) => setEditApp({ ...editApp, tanks: e.target.value === '' ? null : Number(e.target.value) })}
                placeholder="1" className="w-28 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body tabular-nums" />
              <p className="font-body text-[10px] text-slate-400 mt-1">Multiplies the total · 0 = planned but skipped · a product can override this with its own Tanks below</p>
              <label className="flex items-center gap-2 mt-2.5 cursor-pointer select-none">
                <input type="checkbox" checked={!!editApp.waterIn} onChange={(e) => setEditApp({ ...editApp, waterIn: e.target.checked })} />
                <span className="font-body text-[12px] font-semibold" style={{ color: editApp.waterIn ? '#0284C7' : '#64748B' }}>Water in — water this spray in (the whole day's tank)</span>
              </label>
            </div>

            {/* ── Trigger: when this spray should fire ─────────────── */}
            {(() => {
              const trig = normalizeTrigger(editApp.trigger, editApp.products?.[0]?.type)
              const setTrig = (patch) => setEditApp((prev) => ({ ...prev, trigger: { ...normalizeTrigger(prev.trigger, prev.products?.[0]?.type), ...patch } }))
              const pickMode = (mode) => setEditApp((prev) => ({ ...prev, trigger: normalizeTrigger({ mode }, prev.products?.[0]?.type) }))
              return (
                <details className="rounded-xl border p-3" style={{ borderColor: '#EFE6C9', backgroundColor: '#FFFDF6' }}>
                  <summary className="font-body text-[11px] font-bold uppercase tracking-wide cursor-pointer" style={{ color: FERN }}>
                    Timing (advanced) <span className="font-normal normal-case" style={{ color: '#94A3B8' }}>— {trig.mode === 'date' ? 'set date' : describeTrigger(trig, editApp.products?.[0]?.type)}</span>
                  </summary>
                  <div className="grid grid-cols-2 gap-1.5 mb-2.5 mt-2.5">
                    {TRIGGER_MODES.map((m) => {
                      const on = trig.mode === m.key
                      return (
                        <button key={m.key} type="button" onClick={() => pickMode(m.key)} className="font-body text-xs font-bold px-2.5 py-2 rounded-lg text-left transition" style={on ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>
                          {m.label}
                        </button>
                      )
                    })}
                  </div>

                  {trig.mode === 'date' && (
                    <p className="font-body text-[11px] text-slate-400">Runs on the baseline date above.</p>
                  )}
                  {trig.mode === 'gdd' && (
                    <div className="flex items-end gap-2">
                      <div className="flex-1">
                        <label className="font-body text-[10px] font-bold text-slate-400 uppercase block mb-1">GDD target</label>
                        <input type="number" inputMode="decimal" step="any" value={trig.target} onChange={(e) => setTrig({ target: e.target.value })} className="w-full border border-slate-200 rounded-lg px-2.5 py-2 text-sm font-body bg-white" />
                      </div>
                      <div className="flex-1">
                        <label className="font-body text-[10px] font-bold text-slate-400 uppercase block mb-1">Base °F</label>
                        <SearchSelect value={trig.base} options={GDD_BASES.map((b) => ({ value: b, label: `${b}°F` }))} onPick={(v) => setTrig({ base: Number(v) })} sort={false} />
                      </div>
                    </div>
                  )}
                  {trig.mode === 'interval' && (
                    <div>
                      <label className="font-body text-[10px] font-bold text-slate-400 uppercase block mb-1">Days between sprays</label>
                      <input type="number" inputMode="decimal" value={trig.days} onChange={(e) => setTrig({ days: e.target.value })} className="w-28 border border-slate-200 rounded-lg px-2.5 py-2 text-sm font-body bg-white" />
                    </div>
                  )}
                  {trig.mode === 'soil' && (
                    <div className="flex items-end gap-2">
                      <div className="flex-1">
                        <label className="font-body text-[10px] font-bold text-slate-400 uppercase block mb-1">Soil temp °F</label>
                        <input type="number" inputMode="decimal" step="any" value={trig.temp} onChange={(e) => setTrig({ temp: e.target.value })} className="w-full border border-slate-200 rounded-lg px-2.5 py-2 text-sm font-body bg-white" />
                      </div>
                      <div className="flex-1">
                        <label className="font-body text-[10px] font-bold text-slate-400 uppercase block mb-1">Direction</label>
                        <SearchSelect value={trig.dir} options={[{ value: 'rising', label: 'at or above & rising' }, { value: 'falling', label: 'at or below & falling' }]} onPick={(v) => setTrig({ dir: v })} sort={false} />
                      </div>
                    </div>
                  )}
                  <p className="font-body text-[11px] mt-2" style={{ color: FERN }}>{describeTrigger(trig, editApp.products?.[0]?.type)}</p>
                </details>
              )
            })()}

            <div>
              <label className="font-body text-[11px] font-bold text-slate-400 uppercase tracking-wide block mb-1.5">Products in the tank</label>
              <MultiSelect selected={editApp.products.map((r) => r.product).filter(Boolean)} options={products.map((p) => p.name)} onToggle={toggleProductRow} hideChips placeholder="Search products — tap to add several…" />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mt-2 items-start">
                {sortByMixOrder(editApp.products.filter((r) => r.product), (r) => products.find((x) => x.name === r.product) || { name: r.product, type: r.type }, courseInfo.mixOrder).map((r) => (
                  <div key={r.key} className="rounded-xl border border-slate-100 p-2.5" style={{ backgroundColor: '#F8FAF9' }}>
                    <div className="flex items-center gap-2 mb-2">
                      <div className="flex-1 min-w-0">
                        {/* Search + swap the product on this line. Picking a new one
                            re-fills rate + type from the Chemical Library on the spot. */}
                        <SearchSelect value={r.product} options={products.map((p) => p.name)} onPick={(name) => swapProductRow(r.key, name)} placeholder="Search product…" />
                      </div>
                      <button onClick={() => removeRow(r.key)} className="text-slate-300 hover:text-red-500 transition shrink-0" aria-label="Remove product"><Trash2 size={15} /></button>
                    </div>
                    {(() => {
                      const prodInfo = products.find((x) => x.name === r.product)
                      const shownType = r.type || prodInfo?.type
                      const ai = prodInfo?.activeIngredient
                      const frac = prodInfo?.moaGroup
                      if (!shownType && !ai) return null
                      return (
                        <div className="flex items-center gap-1.5 flex-wrap mb-2 -mt-0.5">
                          {shownType && <span className="font-body text-[9px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wide" style={{ backgroundColor: `${typeColor(shownType)}18`, color: typeColor(shownType) }}>{shownType}</span>}
                          {ai && <span className="font-body text-[10px] text-slate-400 truncate">{ai}{frac ? ` · FRAC ${frac}` : ''}</span>}
                        </div>
                      )
                    })()}
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="font-body text-[10px] font-bold text-slate-400 uppercase block mb-1">Rate oz/M</label>
                        <input type="number" inputMode="decimal" step="any" value={r.rateOzM} onChange={(e) => updateRow(r.key, { rateOzM: e.target.value })} className="w-full border border-slate-200 rounded-lg px-2.5 py-2 text-sm font-body bg-white" />
                      </div>
                      <div>
                        <label className="font-body text-[10px] font-bold text-slate-400 uppercase block mb-1">Rate oz/A</label>
                        <input type="number" inputMode="decimal" step="any" value={r.rateOzA} onChange={(e) => updateRow(r.key, { rateOzA: e.target.value })} className="w-full border border-slate-200 rounded-lg px-2.5 py-2 text-sm font-body bg-white" />
                      </div>
                      <div>
                        <label className="font-body text-[10px] font-bold text-slate-400 uppercase block mb-1">Tanks</label>
                        <input type="number" min="0" step="0.5" inputMode="decimal" value={r.tanks ?? ''} onChange={(e) => updateRow(r.key, { tanks: e.target.value, tanksManual: e.target.value !== '' })} placeholder={editApp.tanks != null && editApp.tanks !== '' ? String(editApp.tanks) : '1'} className="w-full border border-slate-200 rounded-lg px-2.5 py-2 text-sm font-body bg-white tabular-nums" title="Blank uses the group tanks above" />
                      </div>
                    </div>
                    {/* Spraying for — multi-select. Set here on the plan and it rolls
                        straight into the spray sheets built from it. */}
                    {(() => {
                      const prodInfo = products.find((x) => x.name === r.product)
                      const suggested = diseasesForProduct({ name: r.product, activeIngredient: prodInfo?.activeIngredient })
                      const t = String(r.type || prodInfo?.type || '').toLowerCase()
                      const tp = t.includes('growth') ? 'Growth Reg' : t.includes('herb') ? 'Weed control' : t.includes('insect') ? 'Insect control' : t.includes('fert') ? 'Feed / nutrition' : null
                      const sel = String(r.target || '').split(',').map((x) => x.trim()).filter(Boolean)
                      // Always include the targets already on this line so an
                      // imported free-text one (e.g. "Pre-emergent") stays
                      // pickable after it's removed from the search.
                      const allOpts = Array.from(new Set([...sel, ...(suggested || []), ...(tp ? [tp] : []), ...DEFAULT_TARGETS].filter(Boolean)))
                      const toggleT = (tg) => updateRow(r.key, { target: (sel.includes(tg) ? sel.filter((x) => x !== tg) : [...sel, tg]).join(', ') })
                      return (
                        <div className="mt-2">
                          <label className="font-body text-[10px] font-bold text-slate-400 uppercase block mb-1">Spraying for</label>
                          <MultiSelect selected={sel} options={allOpts} onToggle={toggleT} placeholder="Search what you’re spraying for — tap several…" />
                        </div>
                      )
                    })()}
                  </div>
                ))}
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              {editApp.originalIds?.length > 0 && (
                <button onClick={deleteEvent} className="py-2.5 px-3 rounded-xl text-red-500 border border-red-100" aria-label="Delete planned spray"><Trash2 size={15} /></button>
              )}
              <button onClick={() => setEditApp(null)} className="flex-1 py-2.5 rounded-xl text-sm font-semibold font-body text-slate-500 border border-slate-200">Cancel</button>
              <button onClick={saveApp} disabled={busy} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white disabled:opacity-50" style={{ backgroundColor: FOREST }}>{busy ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
        </div>
        </div>
      )}

      {/* Edit / rename the season */}
      {editProgForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3" style={{ backgroundColor: 'rgba(26,26,22,0.45)' }} onClick={() => setEditProgForm(null)}>
          <div className="bg-white rounded-2xl border-2 p-4 shadow-2xl w-full max-w-md" style={{ borderColor: FOREST }} onClick={(e) => e.stopPropagation()}>
            <p className="font-display text-base font-semibold text-slate-900 mb-3">Edit season</p>
            <div className="grid grid-cols-3 gap-3 mb-3">
              <div>
                <label className="font-body text-[11px] font-bold text-slate-400 uppercase tracking-wide block mb-1.5">Year</label>
                <input type="number" inputMode="decimal" value={editProgForm.year} onChange={(e) => setEditProgForm({ ...editProgForm, year: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
              </div>
              <div className="col-span-2">
                <label className="font-body text-[11px] font-bold text-slate-400 uppercase tracking-wide block mb-1.5">Name</label>
                <input value={editProgForm.name} onChange={(e) => setEditProgForm({ ...editProgForm, name: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
              </div>
            </div>
            <p className="font-body text-[11px] text-slate-400 mb-3">Changing the year only relabels the season — it doesn't move the spray dates. Use the “Fix to year” banner for that.</p>
            <div className="flex gap-2">
              <button onClick={() => setEditProgForm(null)} className="flex-1 py-2.5 rounded-xl text-sm font-semibold font-body text-slate-500 border border-slate-200">Cancel</button>
              <button onClick={runEditProgram} disabled={busy} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white disabled:opacity-50" style={{ backgroundColor: FOREST }}>{busy ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
        </div>
      )}

      {/* Build From Last Year — preview a draft plan from actual records */}
      {buildPrev && (
        <div className="fixed inset-0 z-50 flex items-start justify-center p-3 overflow-y-auto" style={{ backgroundColor: 'rgba(26,26,22,0.45)' }} onClick={() => setBuildPrev(null)}>
          <div className="bg-white rounded-2xl border-2 shadow-2xl my-6 w-full max-w-lg" style={{ borderColor: GOLD }} onClick={(e) => e.stopPropagation()}>
            <div className="p-4 border-b border-black/5">
              <p className="font-display text-base font-semibold text-slate-900 mb-1 flex items-center gap-1.5"><Sparkles size={16} style={{ color: GOLD }} /> Build from last year</p>
              <p className="font-body text-xs text-slate-400">Drafts next season from what you actually sprayed — same products, areas and cadence, with smart triggers. You review here, then edit anything after.</p>
              <div className="grid grid-cols-2 gap-3 mt-3">
                <div>
                  <label className="font-body text-[11px] font-bold text-slate-400 uppercase tracking-wide block mb-1.5">Learn from</label>
                  <SearchSelect value={buildPrev.sourceYear} options={buildPrev.years.map((y) => ({ value: y, label: `${y} records` }))} onPick={(v) => rebuild({ sourceYear: Number(v) })} sort={false} />
                </div>
                <div>
                  <label className="font-body text-[11px] font-bold text-slate-400 uppercase tracking-wide block mb-1.5">Draft for</label>
                  <input type="number" inputMode="decimal" value={buildPrev.targetYear} onChange={(e) => rebuild({ targetYear: Number(e.target.value) })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
                </div>
              </div>
            </div>

            {buildPrev.plan.events.length === 0 ? (
              <div className="p-8 text-center font-body text-sm text-slate-400">No completed sprays in {buildPrev.sourceYear} to learn from.</div>
            ) : (
              <>
                <div className="p-4 border-b border-black/5">
                  <div className="grid grid-cols-4 gap-2 text-center">
                    {[['Sprays', buildPrev.plan.stats.sprays], ['Areas', buildPrev.plan.stats.areas], ['GDD/interval', buildPrev.plan.stats.gddTriggers + buildPrev.plan.stats.intervalTriggers], ['To review', buildPrev.plan.reviews.length]].map(([lbl, n]) => (
                      <div key={lbl} className="rounded-xl bg-slate-50 px-2 py-2">
                        <p className="font-display font-bold" style={{ fontSize: 20, color: lbl === 'To review' && n > 0 ? '#B23A2E' : FOREST }}>{n}</p>
                        <p className="font-body text-[9px] font-bold uppercase tracking-wide text-slate-400">{lbl}</p>
                      </div>
                    ))}
                  </div>
                  {gddPerDay == null && buildPrev.plan.stats.gddTriggers > 0 && (
                    <p className="font-body text-[11px] text-slate-400 mt-2">Growth-reg triggers use a 200-GDD default — set your course location in Settings to tune them to your own weather.</p>
                  )}
                </div>

                {buildPrev.plan.reviews.length > 0 && (
                  <div className="px-4 pt-3">
                    <p className="font-body text-[11px] font-bold uppercase tracking-wide mb-1.5" style={{ color: '#B23A2E' }}>Worth a look — resistance</p>
                    <div className="space-y-1.5 mb-1">
                      {buildPrev.plan.reviews.slice(0, 4).map((r, i) => (
                        <div key={i} className="flex items-start gap-2 rounded-lg p-2" style={{ backgroundColor: '#FBEDEA' }}>
                          <AlertTriangle size={13} className="shrink-0 mt-0.5" style={{ color: '#B23A2E' }} />
                          <p className="font-body text-[11px]" style={{ color: '#7A2A22' }}><b>{r.area}</b> · {r.product} — same group ({r.group}) as {r.prevProduct} just before. Consider rotating.</p>
                        </div>
                      ))}
                      {buildPrev.plan.reviews.length > 4 && <p className="font-body text-[11px] text-slate-400">+{buildPrev.plan.reviews.length - 4} more.</p>}
                    </div>
                  </div>
                )}

                <div className="p-4 max-h-72 overflow-y-auto space-y-1.5">
                  {buildPrev.plan.events.slice(0, 60).map((ev, i) => (
                    <div key={i} className="flex items-center gap-2 rounded-lg border border-black/5 px-3 py-2">
                      <span className="font-body text-[11px] font-bold text-slate-400 w-14 shrink-0">{fmtDate(ev.date)}</span>
                      <div className="min-w-0 flex-1">
                        <p className="font-body text-[12px] font-semibold text-slate-800 truncate">{ev.area}</p>
                        <p className="font-body text-[11px] text-slate-400 truncate">{ev.items.map((it) => it.product).join(', ')}</p>
                      </div>
                      <span className="font-body text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0" style={{ backgroundColor: ev.trigger.mode === 'gdd' ? '#E4EFE5' : ev.trigger.mode === 'interval' ? '#F6ECD4' : '#EEF1F4', color: ev.trigger.mode === 'gdd' ? FERN : ev.trigger.mode === 'interval' ? '#9A6B12' : '#6B7280' }}>
                        {ev.trigger.mode === 'gdd' ? `${ev.trigger.target} GDD` : ev.trigger.mode === 'interval' ? `${ev.trigger.days}d` : 'date'}
                      </span>
                    </div>
                  ))}
                  {buildPrev.plan.events.length > 60 && <p className="font-body text-[11px] text-slate-400 text-center pt-1">+{buildPrev.plan.events.length - 60} more sprays.</p>}
                </div>
              </>
            )}

            <div className="p-4 border-t border-black/5 flex gap-2">
              <button onClick={() => setBuildPrev(null)} className="flex-1 py-2.5 rounded-xl text-sm font-semibold font-body text-slate-500 border border-slate-200">Cancel</button>
              <button onClick={confirmBuild} disabled={busy || buildPrev.plan.events.length === 0} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white disabled:opacity-50" style={{ backgroundColor: FOREST }}>{busy ? 'Building…' : `Create ${buildPrev.targetYear} plan`}</button>
            </div>
          </div>
        </div>
      )}

      {/* Create a blank season */}
      {newForm && (
        <div className="bg-white rounded-2xl border-2 p-4 my-4 shadow-sm" style={{ borderColor: FOREST }}>
          <p className="font-display text-base font-semibold text-slate-900 mb-1">Start a blank season</p>
          <p className="font-body text-xs text-slate-400 mb-3">Creates an empty program for the year you choose. Add applications yourself, or import an Excel plan into it later.</p>
          <div className="grid grid-cols-3 gap-3 mb-3">
            <div>
              <label className="font-body text-[11px] font-bold text-slate-400 uppercase tracking-wide block mb-1.5">Year</label>
              <input type="number" inputMode="decimal" value={newForm.year} onChange={(e) => setNewForm({ ...newForm, year: e.target.value, name: `${e.target.value} Pesticide Plan` })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
            </div>
            <div className="col-span-2">
              <label className="font-body text-[11px] font-bold text-slate-400 uppercase tracking-wide block mb-1.5">Name</label>
              <input value={newForm.name} onChange={(e) => setNewForm({ ...newForm, name: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
            </div>
          </div>
          <div className="flex gap-2">
            <button onClick={() => setNewForm(null)} className="flex-1 py-2.5 rounded-xl text-sm font-semibold font-body text-slate-500 border border-slate-200">Cancel</button>
            <button onClick={runNewProgram} disabled={busy} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white disabled:opacity-50 flex items-center justify-center gap-2" style={{ backgroundColor: FOREST }}>
              {busy ? <><Loader2 className="animate-spin" size={15} /> Creating…</> : 'Create Season'}
            </button>
          </div>
        </div>
      )}

      {/* Roll forward to a new season */}
      {copyForm && (
        <div className="bg-white rounded-2xl border-2 p-4 my-4 shadow-sm" style={{ borderColor: FERN }}>
          <p className="font-display text-base font-semibold text-slate-900 mb-1">Roll forward to a new season</p>
          <p className="font-body text-xs text-slate-400 mb-3">Copies every application (with its tanks and overrides) into a new program, moving each planned date into the new year — same month and day. Adjust individual applications afterward.</p>
          <div className="grid grid-cols-3 gap-3 mb-3">
            <div>
              <label className="font-body text-[11px] font-bold text-slate-400 uppercase tracking-wide block mb-1.5">New year</label>
              <input type="number" inputMode="decimal" value={copyForm.year} onChange={(e) => setCopyForm({ ...copyForm, year: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
            </div>
            <div className="col-span-2">
              <label className="font-body text-[11px] font-bold text-slate-400 uppercase tracking-wide block mb-1.5">Name</label>
              <input value={copyForm.name} onChange={(e) => setCopyForm({ ...copyForm, name: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
            </div>
          </div>
          <label className="flex items-center gap-2 mb-3 cursor-pointer select-none">
            <input type="checkbox" checked={!!copyForm.matchWeekday} onChange={(e) => setCopyForm({ ...copyForm, matchWeekday: e.target.checked })} className="w-4 h-4 rounded" style={{ accentColor: FERN }} />
            <span className="font-body text-xs text-slate-600">Match weekday — nudge each date to the same day of the week (spray days are usually set weekdays)</span>
          </label>
          <div className="flex gap-2">
            <button onClick={() => setCopyForm(null)} className="flex-1 py-2.5 rounded-xl text-sm font-semibold font-body text-slate-500 border border-slate-200">Cancel</button>
            <button onClick={runCopy} disabled={busy} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white disabled:opacity-50 flex items-center justify-center gap-2" style={{ backgroundColor: FERN }}>
              {busy ? <><Loader2 className="animate-spin" size={15} /> Creating…</> : 'Create Season'}
            </button>
          </div>
        </div>
      )}

      {/* No program yet */}
      {programs.length === 0 && !imp && (
        <div className="bg-white rounded-2xl border border-black/5 p-10 text-center shadow-sm mt-4">
          <FileSpreadsheet className="mx-auto mb-3 text-slate-300" size={30} />
          <p className="font-display text-lg font-semibold text-slate-900 mb-1">No program yet</p>
          <p className="font-body text-sm text-slate-400 max-w-sm mx-auto mb-5">
            Import your existing Excel pesticide plan to load the whole season at once — every area's planned applications, plus your full product list.
          </p>
          <div className="flex items-center justify-center gap-2 flex-wrap">
            <button onClick={() => fileRef.current?.click()} className="font-body text-xs font-bold px-4 py-2.5 rounded-full text-white inline-flex items-center gap-1.5" style={{ backgroundColor: FOREST }}>
              <Upload size={14} /> Import from Excel
            </button>
            <button onClick={startNewProgram} className="font-body text-xs font-bold px-4 py-2.5 rounded-full inline-flex items-center gap-1.5" style={{ backgroundColor: 'white', color: FOREST, border: '1px solid rgba(0,0,0,0.12)' }}>
              <Plus size={14} /> Start a blank season
            </button>
          </div>
        </div>
      )}

      {/* Program selector */}
      {programs.length > 0 && (
        <>
          <div className="flex items-center gap-2 mt-4 mb-4 flex-wrap">
            {programs.map((p) => (
              <button key={p.id} onClick={() => selectProgram(p)} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full transition flex items-center gap-2" style={activeProgram?.id === p.id ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>
                {p.name || `${p.year} Program`}
                {activeProgram?.id === p.id && (
                  <span onClick={(e) => { e.stopPropagation(); removeProgram(p) }} className="opacity-70 hover:opacity-100"><Trash2 size={12} /></span>
                )}
              </button>
            ))}
            {/* Season management — one small menu instead of four buttons */}
            <div className="relative">
              <button onClick={() => setSeasonOpen((o) => !o)} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full transition flex items-center gap-1.5" style={{ backgroundColor: 'white', color: FOREST, border: '1px solid rgba(0,0,0,0.08)' }}>
                <CalendarDays size={13} /> Season <ChevronDown size={12} />
              </button>
              {seasonOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setSeasonOpen(false)} />
                  <div className="absolute left-0 mt-1 z-50 w-48 rounded-xl shadow-xl py-1 bg-white" style={{ border: '1px solid #E2E8F0' }}>
                    {[
                      ['New season', () => startNewProgram(), true],
                      ...(activeProgram ? [['Edit season', () => startEditProgram(), true], ['Roll forward', () => startCopy(), true]] : []),
                      ['Build from last year', () => openBuild(), true],
                    ].map(([label, fn]) => (
                      <button key={label} onClick={() => { setSeasonOpen(false); fn() }} className="w-full text-left font-body text-sm px-4 py-2 hover:bg-slate-50" style={{ color: FOREST }}>{label}</button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Off-year dates (old template dates pulled in on import) */}
          {offYearCount > 0 && (
            <div className="flex items-center gap-3 rounded-2xl bg-amber-50 border border-amber-200 p-3 mb-4">
              <AlertTriangle size={18} className="text-amber-500 shrink-0" />
              <p className="font-body text-[12px] text-amber-800 flex-1">
                <b>{offYearCount}</b> spray{offYearCount !== 1 ? 's have' : ' has'} a date outside {activeProgram.year} (old dates from the spreadsheet). Move {offYearCount !== 1 ? 'them' : 'it'} into {activeProgram.year}, keeping the same month &amp; day?
              </p>
              <button onClick={normalizeDates} disabled={busy} className="font-body text-xs font-bold px-3 py-2 rounded-full text-white shrink-0 disabled:opacity-50" style={{ backgroundColor: '#92660D' }}>
                {busy ? 'Fixing…' : `Fix to ${activeProgram.year}`}
              </button>
            </div>
          )}

          {/* This week's sprays — on top, no scrolling needed */}
          <div className="rounded-2xl p-4 mb-4 border-2" style={{ borderColor: GOLD, backgroundColor: '#FFFDF6' }}>
            <div className="flex items-center gap-1.5 mb-2">
              <Calendar size={14} style={{ color: '#92660D' }} />
              <p className="font-display text-base font-bold" style={{ color: '#92660D' }}>This Week</p>
              <span className="font-body text-[11px] text-slate-400">next 7 days</span>
            </div>
            {thisWeekEvents.length === 0 && thisWeekSheets.length === 0 ? (
              <p className="font-body text-sm text-slate-500">Nothing scheduled in the next 7 days.</p>
            ) : (
              <div className="space-y-2">
                {thisWeekEvents.map((ev) => EventCard(ev))}
                {thisWeekSheets.map((s) => (
                  <div key={`sheet:${s.id}`} className="bg-white rounded-xl border border-black/5 overflow-hidden shadow-sm">
                    <div className="flex items-center justify-between px-3 py-1.5 gap-2" style={{ backgroundColor: '#F0F6F2' }}>
                      <p className="font-body text-[11px] font-bold flex items-center gap-1.5 min-w-0" style={{ color: FOREST }}>
                        <Calendar size={11} className="shrink-0" /><span className="truncate">{fmtDateHeading(s.date)}</span>
                      </p>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-body text-[9px] font-bold px-1.5 py-0.5 rounded-full" style={{ backgroundColor: '#EAF2EC', color: FERN }}>SHEET</span>
                        <span className="font-body text-[10px] font-semibold px-2 py-0.5 rounded-full" style={{ backgroundColor: 'white', color: FERN }}>{s.area}{s.course ? ` · ${s.course}` : ''}</span>
                      </div>
                    </div>
                    <div className="px-3 py-1.5 font-body text-[11.5px] text-slate-500">{(s.products || []).map((p) => p.product).filter(Boolean).join(', ') || '—'}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Season summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
            {summary.map((s) => (
              <div key={s.label} className={`bg-white rounded-xl border border-black/5 px-3 py-2.5 shadow-sm ${s.wide ? 'col-span-2 sm:col-span-1' : ''}`}>
                <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400">{s.label}</p>
                <p className="font-display font-bold text-slate-900" style={{ fontSize: s.wide ? 13 : 20, lineHeight: 1.2, marginTop: 2 }}>{s.value}</p>
              </div>
            ))}
          </div>

          {/* View toggle — scrolls sideways on a phone instead of forcing the
              whole page wide (5 pills don't fit an iPhone width). */}
          <div className="flex items-center gap-2 mb-3 overflow-x-auto no-scrollbar [&>*]:shrink-0">
            {[['sheet', 'Sheet', FileSpreadsheet], ['performance', 'Performance', TrendingUp], ['coverage', 'Coverage', LayoutGrid], ['order', 'Early Order', DollarSign]].map(([k, label, Icon]) => (
              <button key={k} onClick={() => setViewMode(k)} className="font-body text-xs font-bold px-3.5 py-2 rounded-full flex items-center gap-1.5 transition" style={viewMode === k ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>
                <Icon size={13} /> {label}
              </button>
            ))}
          </div>

          {/* Area filter — tap an area to narrow to it, tap it again to see all. */}
          <div className="flex gap-2 mb-4 overflow-x-auto pb-1">
            {areaNames.map((a) => (
              <button key={a} onClick={() => setAreaFilter((cur) => (cur === a ? 'all' : a))} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full whitespace-nowrap transition" style={areaFilter === a ? { backgroundColor: FERN, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>
                {a} ({areaCounts[a]})
              </button>
            ))}
          </div>

          {/* Spares — contingency sprays, ordered up front but not on the calendar.
              They're excluded from the Applications / Spray-days totals and This
              Week, but DO count in Early Order. In the Grid they live at the
              BOTTOM (EXTRA rows), so this top panel is only for the By-day view. */}
          {viewMode === 'sheet' && sheetLayout !== 'grid' && (
            <div className="rounded-2xl border border-dashed p-3 mb-4" style={{ borderColor: GOLD, backgroundColor: '#FFFDF6' }}>
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Sparkles size={14} style={{ color: '#92660D' }} />
                  <p className="font-display text-sm font-bold shrink-0" style={{ color: '#92660D' }}>Spares</p>
                  <span className="font-body text-[11px] text-slate-400 truncate">{visibleSpareGroups.length} · ${Math.round(visibleSpareGroups.reduce((s, g) => s + g.cost, 0)).toLocaleString()} · ordered up front, not on the calendar</span>
                </div>
                <button onClick={() => addSpare(areaFilter !== 'all' ? areaFilter : '')} className="font-body text-[11px] font-bold px-3 py-1.5 rounded-full text-white inline-flex items-center gap-1 shrink-0" style={{ backgroundColor: FERN }}><Plus size={12} /> Add spare</button>
              </div>
              {visibleSpareGroups.length === 0 ? (
                <p className="font-body text-[12px] text-slate-400">No spares{areaFilter !== 'all' ? ` for ${areaFilter}` : ''} yet — add one to plan for the unexpected.</p>
              ) : (
                <div className="space-y-2">
                  {visibleSpareGroups.map((g) => (
                    <div key={g.key} className="bg-white rounded-xl border border-black/5 p-2.5 flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-body text-[12.5px] font-bold text-slate-800 truncate">{g.title}{g.items.some((i) => i.spareUsed) ? <span className="font-body text-[9px] font-bold px-1.5 py-0.5 rounded-full ml-1" style={{ backgroundColor: '#EAF2EC', color: FERN }}>USED</span> : ''} <span className="font-normal text-slate-400">· {areaFilter === 'all' ? `${g.area} · ` : ''}{g.items.map((i) => i.product).filter(Boolean).join(', ') || 'no products yet'}</span></p>
                        <p className="font-body text-[10.5px] text-slate-400">{g.items.length} product{g.items.length !== 1 ? 's' : ''} · ${Math.round(g.cost).toLocaleString()}</p>
                      </div>
                      <button onClick={() => editSpareGroup(g)} className="font-body text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-500 shrink-0">Edit</button>
                      <button onClick={() => useSpareGroup(g)} className="font-body text-[11px] font-bold px-2.5 py-1.5 rounded-lg text-white shrink-0" style={{ backgroundColor: FOREST }}>Use</button>
                      <button onClick={() => removeSpareGroup(g)} aria-label="Remove spare" className="text-slate-300 hover:text-red-500 shrink-0"><X size={15} /></button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {viewMode === 'performance' ? (
            <ProductPerformance sheets={sheets} products={products} daily={season} location={location} courseInfo={courseInfo} />
          ) : visibleApps.length === 0 ? (
            <div className="bg-white rounded-2xl border border-black/5 p-8 text-center text-slate-400 font-body text-sm">No applications in this program.</div>
          ) : viewMode === 'sheet' ? (
            <>
            <div className="flex items-center gap-1.5 mb-3">
              {[['day', 'By day'], ['grid', 'Grid']].map(([k, l]) => (
                <button key={k} onClick={() => setSheetLayout(k)} className="font-body text-[11px] font-bold px-3 py-1.5 rounded-full transition" style={sheetLayout === k ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>{l}</button>
              ))}
              {sheetLayout === 'grid' && <span className="font-body text-[10px] text-slate-400 ml-1">Edit any cell · ⌘/Ctrl-Z to undo · rate &amp; cost changes ask first</span>}
            </div>
            {sheetLayout === 'grid' ? (
              <>
              <ProgramGrid apps={visibleApps} spares={areaFilter === 'all' ? spares : spares.filter((s) => s.area === areaFilter)} products={products} areas={areas} year={activeProgram?.year} areaName={areaFilter === 'all' ? '' : areaFilter} doneSheetIds={doneSheetIds} onCommit={gridCommit} onCommitProduct={gridCommitProduct} requestConfirm={(cfg) => setConfirmRate(cfg)} saved={gridSaved} onPrintAll={doPrintAll} onAddSpare={() => addSpare(areaFilter !== 'all' ? areaFilter : '')} />
              {printAllOpen && (
                <div id="ap-print-all">
                  {[...new Set(apps.map((a) => a.area))].sort().map((areaNm) => (
                    <div key={areaNm} className="ap-print-section">
                      <ProgramGrid printMode apps={apps.filter((a) => a.area === areaNm)} spares={spares.filter((s) => s.area === areaNm)} products={products} areas={areas} year={activeProgram?.year} areaName={areaNm} doneSheetIds={doneSheetIds} onCommit={() => {}} onCommitProduct={() => {}} requestConfirm={() => {}} saved={{}} />
                    </div>
                  ))}
                </div>
              )}
              </>
            ) : (() => {
              const showArea = areaFilter === 'all'
              // Undated sprays group first so they don't get lost at the bottom.
              const months = (() => { const g = groupByMonth(visibleApps); return [...g.filter((x) => x.key === 'none'), ...g.filter((x) => x.key !== 'none')] })()
              const rateOf = (a) => (a.rateOzM != null && a.rateOzM !== '' ? `${a.rateOzM} oz/M` : a.rateOzA != null && a.rateOzA !== '' ? `${a.rateOzA} oz/A` : a.model?.rate || '')
              const aiOf = (a) => (products.find((p) => p.name === a.product)?.activeIngredient || '')
              // The row-in-place editor: searchable product (auto-fills rate + type),
              // an editable rate, and Save / Cancel — no modal.
              const inlineRow = (pad) => {
                const tc = typeColor(inlineEdit.type)
                return (
                  <div className={`flex items-center gap-2 ${pad} border-t border-black/5`} style={{ borderLeft: `4px solid ${tc}`, backgroundColor: '#FFF9E8' }}>
                    <div className="w-44 shrink-0"><SearchSelect value={inlineEdit.product} options={products.map((p) => p.name)} onPick={swapInline} placeholder="Search product…" /></div>
                    <input type="number" inputMode="decimal" step="any" value={inlineEdit.rateOzM} onChange={(e) => setInlineEdit((p) => ({ ...p, rateOzM: e.target.value }))} className="w-16 text-right border rounded-lg px-2 py-1.5 text-[12px] font-bold font-body shrink-0" style={{ borderColor: GOLD, backgroundColor: '#fff' }} />
                    <span className="font-body text-[9px] text-slate-400 shrink-0">oz/M</span>
                    <input value={inlineEdit.notes || ''} autoFocus={inlineEdit.focusNotes} onChange={(e) => setInlineEdit((p) => ({ ...p, notes: e.target.value }))} placeholder="Notes — e.g. 2nd app of Dimension, water in 5 min" className="flex-1 min-w-0 border border-slate-200 rounded-lg px-2.5 py-1.5 text-[12px] font-body bg-white" />
                    <button onClick={saveInline} disabled={busy} className="font-body text-[11px] font-bold text-white px-3 py-1.5 rounded-lg shrink-0 disabled:opacity-50" style={{ backgroundColor: FOREST }}>{busy ? '…' : 'Save'}</button>
                    <button onClick={() => setInlineEdit(null)} className="font-body text-[11px] font-semibold text-slate-500 px-2.5 py-1.5 rounded-lg border border-slate-200 shrink-0">Cancel</button>
                  </div>
                )
              }
              // A product is dry when its unit is pounds, its package is sold by
              // the pound, or its formulation is a dry one (WDG/WP/G/SG…). Dry
              // products convert at 16 oz/lb and read in lb + oz, never gal.
              const isDry = (prod) => isDryProduct(prod)
              // Rate display: keep 2–3 significant figures for small rates so a
              // real value like 0.046 oz/M never rounds to a bare "0".
              // Match the Grid's rate precision (up to 3 decimals) so the same
              // rate reads the same in both views.
              const rateFmt = (v) => {
                if (v == null || !isFinite(v)) return '—'
                const n = Number(v)
                if (n === 0) return '0'
                return String(Math.round(n * 1000) / 1000)
              }
              // Whole packages + leftover oz, e.g. 166.67 oz → "1 gal + 38.67 oz"
              // (128 oz/gal for liquids, 16 oz/lb for dry). Mirrors the plan sheet.
              const galOz = (oz, dry) => {
                if (oz == null || !isFinite(oz)) return '—'
                const per = dry ? 16 : 128
                const big = dry ? 'lb' : 'gal'
                const whole = Math.floor(oz / per + 1e-9)
                const rem = Math.round((oz - whole * per) * 10) / 10
                if (whole <= 0) return `${round1(oz)} oz`
                return `${whole} ${big}${rem > 0.049 ? ` + ${rem} oz` : ''}`
              }
              const money = (n) => (n == null || !isFinite(n) ? '—' : `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
              // Per-column minimum width (px), tuned to each figure's content so
              // nothing overlaps or clips — text/money columns get more room than
              // the plain numbers. Columns still grow to fill any extra width.
              const COLW = {
                'For': 96, 'Rate oz/M': 50, 'Rate oz/A': 52, 'Label rate': 84, 'Area (sq ft)': 62, '# Tanks': 42,
                'oz / Tank': 52, 'Amount / Tank': 92, 'Total (oz)': 54, 'Total product': 92,
                'Case size': 58, 'Package': 60, 'Oz / case': 50, 'Unit conv': 66, 'Cases needed': 58,
                'Cost / unit': 74, 'Total cost': 80, 'Notes': 140,
              }
              // Every spreadsheet column for one planned application in its area —
              // all derived, so the detail panel reads like the plan workbook row.
              const detailFor = (a) => {
                const prod = products.find((p) => p.name === a.product) || {}
                const area = areaMatch(areas, a.area)
                // Use the SAME effective per-tank area as the Grid and the total
                // (the row's override, else the area default) so every column ties
                // out — not the base area for display and the override for the total.
                const sqft = Number(a.sqftPerTankOverride) > 0 ? Number(a.sqftPerTankOverride) : (Number(area?.sqft) || 0)
                const amt = planAppOz(a, area, prod) // { oz(total), rateM, tanks, perTankOz }
                const rateM = amt?.rateM ?? (a.rateOzM != null && a.rateOzM !== '' ? Number(a.rateOzM) : null)
                const courseTanks = area?.courseTanks && Object.keys(area.courseTanks).length >= 2 ? area.courseTanks : null
                const combinedDefault = courseTanks ? Object.values(courseTanks).reduce((s, v) => s + (Number(v) || 0), 0) : null
                // A manual per-row/spare tank count (0 included) overrides the
                // combined 8+9 default; it's the total across both courses.
                const combinedTanks = courseTanks
                  ? (appOwnTanks(a) ? Number(a.tanks) : combinedDefault)
                  : null
                const tanks = combinedTanks != null ? combinedTanks : (amt?.tanks ?? 1)
                const dry = isDry(prod)
                const perM = dry ? 16 : 128
                const ozPerTank = rateM != null && sqft ? rateM * (sqft / 1000) : null // one full pass
                const totalOz = ozPerTank != null ? ozPerTank * tanks : (amt?.oz ?? null)
                const ozPerCase = Number(prod.ozPerCase) || null
                const casesExact = ozPerCase && totalOz != null ? totalOz / ozPerCase : null
                const costPerUnit = Number(prod.costPerCase) || null
                const totalCost = casesExact != null && costPerUnit ? casesExact * costPerUnit : null
                const labelRate = (() => {
                  const mn = prod.labelMinM ?? prod.labelMinA, mx = prod.labelMaxM ?? prod.labelMaxA
                  const per = (prod.labelMinM ?? prod.labelMaxM) != null ? '/M' : '/A'
                  if (mn == null && mx == null) return '—'
                  return `${mn ?? ''}${mx != null ? `–${mx}` : ''} oz${per}`
                })()
                // Over / Under label — the one shared check (label unit, no upward
                // tolerance, non-pesticides exempt).
                const labelStatus = labelFlag(prod, rateM)
                const labelNode = (labelRate === '—' && !labelStatus) ? '—' : (
                  <span>{labelRate}{labelStatus && <span style={{ display: 'block', fontSize: 7, fontWeight: 800, letterSpacing: '0.04em', color: labelStatus === 'over' ? '#B91C1C' : '#B07A16' }}>{labelStatus === 'over' ? 'OVER LABEL' : 'UNDER LABEL'}</span>}</span>
                )
                const pkg = prod.jugSize ? `${prod.jugSize} ${prod.jugUnit || 'gal'}` : (prod.caseSize || '—')
                return [
                  ['For', a.target || '—'],
                  ['Rate oz/M', rateFmt(rateM)],
                  ['Rate oz/A', rateM != null ? rateFmt(rateM * 43.56) : '—'],
                  ['Label rate', labelNode],
                  ['Area (sq ft)', sqft ? sqft.toLocaleString() : '—'],
                  ['# Tanks', tanks],
                  ['oz / Tank', ozPerTank != null ? round1(ozPerTank) : '—'],
                  ['Amount / Tank', galOz(ozPerTank, dry)],
                  ['Total (oz)', totalOz != null ? round1(totalOz).toLocaleString() : '—'],
                  ['Total product', galOz(totalOz, dry)],
                  ['Case size', prod.caseSize || '—'],
                  ['Package', pkg],
                  ['Oz / case', ozPerCase != null ? ozPerCase.toLocaleString() : '—'],
                  ['Unit conv', `${perM} oz/${dry ? 'lb' : 'gal'}`],
                  ['Cases needed', casesExact != null ? Math.round(casesExact * 100) / 100 : '—'],
                  ['Cost / unit', money(costPerUnit)],
                  ['Total cost', money(totalCost)],
                  ['Notes', a.notes || '—'],
                ]
              }
              // One tidy line per single spray; a multi-product day collapses to a
              // banner listing every product (shortened, colored by type) with a
              // drop-down to the full editable rows.
              return (
                <div className="bg-white rounded-2xl border border-black/5 shadow-sm overflow-hidden">
                  {months.map((mg) => {
                    const events = groupByEvent(mg.items)
                    const days = uniqueDays(mg.items)
                    return (
                      <div key={mg.key}>
                        <div className="flex items-baseline gap-2 px-4 py-2" style={{ backgroundColor: '#EEF3EE', borderTop: '1px solid #E4E2D6' }}>
                          <span className="font-display text-[15px] font-semibold" style={{ color: FOREST }}>{fmtMonth(mg.key)}</span>
                          <span className="font-body text-[10px] font-bold" style={{ color: '#8aa094' }}>{days} spray day{days !== 1 ? 's' : ''} · {mg.items.length} product{mg.items.length !== 1 ? 's' : ''}</span>
                        </div>
                        {events.map((ev) => {
                          const items = ev.items
                          // Spray days are expanded by default; a tap collapses one.
                          const open = openTanks[ev.key] === undefined ? true : openTanks[ev.key]
                          const lead = typeColor(items[0].type)
                          // A day is "Completed" once its spray sheet has been signed off
                          // and submitted (isEventComplete). "Started" = a sheet was made
                          // but isn't signed/submitted yet.
                          const completed = isEventComplete(ev)
                          const sheetStarted = !completed && items.some((i) => i.linkedSheetId)
                          // Every spray day is a banner you can open — single sprays
                          // read the same as tank days, just without the Tank pill.
                          return (
                            <div key={ev.key}>
                              <div className="flex items-center gap-3 px-3.5 py-2.5 border-t-2" style={{ borderTopColor: '#D8D5C4', borderLeft: `4px solid ${completed ? '#3A6B4A' : lead}`, backgroundColor: completed ? '#E8F1EA' : (open ? '#EEF3EE' : '#F7F9F7') }}>
                                <button onClick={() => setOpenTanks((p) => ({ ...p, [ev.key]: !(p[ev.key] === undefined ? true : p[ev.key]) }))} className="flex-1 min-w-0 text-left flex items-center gap-3 hover:opacity-80 transition">
                                  {open ? <ChevronDown size={14} className="shrink-0" style={{ color: FERN }} /> : <ChevronRight size={14} className="shrink-0" style={{ color: FERN }} />}
                                  <span className="shrink-0 leading-none flex items-baseline gap-1.5" style={{ minWidth: 92 }}>
                                    <span className="font-display text-[16px] font-bold" style={{ color: FOREST }}>{fmtDate(ev.date)}</span>
                                    <span className="font-body text-[9.5px] font-bold uppercase tracking-wide" style={{ color: '#b7a86a' }}>{fmtWeekday(ev.date)}</span>
                                  </span>
                                  {showArea && <span className="font-body text-[10.5px] font-bold px-2 py-0.5 rounded-full shrink-0" style={{ backgroundColor: '#EAF2EC', color: FERN }}>{ev.area}</span>}
                                  {!open && <span className="font-body text-[10.5px] text-slate-400 whitespace-nowrap shrink-0">{items.length} product{items.length !== 1 ? 's' : ''}</span>}
                                </button>
                                {completed ? (
                                  <span className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-full font-body text-[11px] font-bold" style={{ backgroundColor: '#D9EADF', color: '#2F5A3C' }} title="Spray sheet signed off and submitted">
                                    <Check size={13} /> Completed
                                  </span>
                                ) : sheetStarted ? (
                                  <span className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-full font-body text-[11px] font-bold" style={{ backgroundColor: '#FBF1DD', color: '#92660D' }} title="Spray sheet created — waiting for the applicator to sign off">
                                    Awaiting sign-off
                                  </span>
                                ) : onCreateSheet ? (
                                  <button onClick={() => onCreateSheet(items)} className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-dashed font-body text-[11px] font-bold transition hover:bg-white" style={{ color: FOREST, borderColor: GOLD, backgroundColor: '#FFFDF6' }}>
                                    <ClipboardList size={12} /> <span className="hidden sm:inline">Create spray sheet</span><span className="sm:hidden">Sheet</span>
                                  </button>
                                ) : null}
                              </div>
                              {open && items.map((a) => {
                                const fill = typeColorOf(a.type)
                                const tc = fill ? fill.bg : typeColor(a.type); const ai = aiOf(a)
                                if (inlineEdit?.id === a.id) return <div key={a.id} className="pl-4">{inlineRow('py-1.5 pl-4 pr-3.5')}</div>
                                // One product = one row: the product name on the left, then
                                // every plan-sheet figure laid out across the width to its
                                // right (stacks below on a phone). Figures use the shared
                                // planAppOz formula, so they reconcile with the Early Order.
                                return (
                                  <div key={a.id} className="md:flex md:items-center gap-2 py-1 pl-8 pr-2.5 border-t border-black/5" style={{ borderLeft: `4px solid ${tc}`, backgroundColor: a.tanks === 0 ? '#FAFAF7' : '#FCFBF6' }}>
                                    <button onClick={() => startInline(a)} className="text-left flex items-center gap-1.5 md:w-44 md:shrink-0 min-w-0 py-1 md:py-0 hover:opacity-80 transition" title="Tap to edit the rate">
                                      <span className="min-w-0 flex-1">
                                        <span className="block font-body text-[12px] font-bold truncate rounded px-1.5 py-0.5" style={fill ? { backgroundColor: fill.bg, color: a.tanks === 0 ? '#9A998F' : fill.text } : { color: a.tanks === 0 ? '#9A998F' : '#1A1A16' }}>{a.product}</span>
                                        {ai && <span className="block font-body text-[9px] text-slate-400 truncate leading-tight">{ai}</span>}
                                      </span>
                                      {a.tanks === 0 && <span className="font-body text-[8px] font-bold uppercase tracking-wide px-1 py-0.5 rounded-full shrink-0" style={{ background: '#F1F0EC', color: '#9A998F' }}>skip</span>}
                                      {a.tanks != null && a.tanks !== 1 && a.tanks !== 0 && <span className="font-body text-[8px] font-bold px-1 py-0.5 rounded-full shrink-0 tabular-nums" style={{ background: '#EEF3F8', color: '#2563EB' }}>×{a.tanks}</span>}
                                    </button>
                                    {/* Desktop: all figures share the row width and shrink to
                                        fit — no scroll. Phone: each column holds a readable
                                        minimum (via .ap-fig + --apw) and the strip scrolls
                                        sideways. Wider columns get more room via weighted grow. */}
                                    <div className="md:flex-1 min-w-0 overflow-x-auto md:overflow-x-visible no-scrollbar md:pr-1">
                                      <div className="flex gap-1.5">
                                        {detailFor(a).map(([label, value]) => {
                                          const isNotes = label === 'Notes'
                                          const empty = value === '—'
                                          return (
                                            <div key={label} onClick={isNotes ? () => startInline(a, { focusNotes: true }) : undefined} className={`ap-fig leading-tight ${isNotes ? 'cursor-text' : ''}`} style={{ flex: `${COLW[label] || 60} ${COLW[label] || 60} 0`, '--apw': `${COLW[label] || 60}px` }} title={isNotes ? 'Tap to add a note' : undefined}>
                                              <div className="font-body text-[7px] font-bold uppercase tracking-wide text-slate-400 truncate">{label}</div>
                                              <div className={`font-body text-[10.5px] font-bold tabular-nums truncate ${isNotes && empty ? 'italic' : ''}`} style={{ color: a.tanks === 0 ? '#9A998F' : (isNotes && empty ? '#B7A86A' : FOREST) }}>{isNotes && empty ? '+ note' : value}</div>
                                            </div>
                                          )
                                        })}
                                      </div>
                                    </div>
                                    <button onClick={(e) => { e.stopPropagation(); openEvent(items) }} className="hidden md:block shrink-0 text-slate-300 hover:text-slate-500 transition self-center" title="Full editor (date, timing, targets)"><Pencil size={12} /></button>
                                  </div>
                                )
                              })}
                            </div>
                          )
                        })}
                      </div>
                    )
                  })}
                  <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-t border-black/5" style={{ backgroundColor: '#F8FAF8' }}>
                    <span className="font-body text-[11px] text-slate-400">{visibleApps.length} application{visibleApps.length !== 1 ? 's' : ''}{showArea ? '' : ` · ${areaFilter}`} · tap a day to collapse · tap a product to edit its rate · <Pencil size={10} className="inline align-[-1px]" /> for the full editor</span>
                    <button onClick={startAddApp} className="font-body text-[11px] font-bold px-3 py-1.5 rounded-full flex items-center gap-1" style={{ backgroundColor: FOREST, color: 'white' }}><Plus size={12} /> Add</button>
                  </div>
                </div>
              )
            })()}
            </>
          ) : viewMode === 'now' ? (
            (() => {
              const events = groupByEvent(visibleApps).map((ev) => ({ ev, st: eventStatus(ev) }))
              const rankThen = (a, b) => statusRank(a.st.state) - statusRank(b.st.state) || String(a.st.projectedDate || '9999').localeCompare(String(b.st.projectedDate || '9999'))
              const actionable = events.filter((e) => ['overdue', 'due', 'soon'].includes(e.st.state)).sort(rankThen)
              const onTrack = events.filter((e) => e.st.state === 'ok').sort(rankThen)
              const counts = { overdue: 0, due: 0, soon: 0 }
              actionable.forEach((e) => { counts[e.st.state === 'overdue' ? 'overdue' : e.st.state === 'due' ? 'due' : 'soon']++ })
              return (
                <div className="space-y-4">
                  {location?.lat == null && (
                    <div className="rounded-xl border p-3 font-body text-[12px]" style={{ backgroundColor: '#FEF9E7', borderColor: '#EFE0B0', color: '#7A5B12' }}>
                      Set your course location in Settings → Location to turn on live growth &amp; soil-temp triggers. Date triggers still work without it.
                    </div>
                  )}
                  <div className="grid grid-cols-3 gap-2">
                    {[['Overdue', counts.overdue, STATUS_STYLE.overdue], ['Due now', counts.due, STATUS_STYLE.due], ['Coming up', counts.soon, STATUS_STYLE.soon]].map(([lbl, n, s]) => (
                      <div key={lbl} className="rounded-xl border border-black/5 px-3 py-2.5 shadow-sm bg-white text-center">
                        <p className="font-display font-bold" style={{ fontSize: 22, color: s.fg }}>{n}</p>
                        <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400">{lbl}</p>
                      </div>
                    ))}
                  </div>

                  {actionable.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-black/5 p-8 text-center font-body text-sm" style={{ color: FERN }}>
                      <Check size={22} className="mx-auto mb-2" /> Nothing needs attention this week. {onTrack.length} spray{onTrack.length !== 1 ? 's' : ''} on track.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {actionable.map(({ ev }) => EventCard(ev, { badge: ev.area }))}
                    </div>
                  )}

                  {onTrack.length > 0 && actionable.length > 0 && (
                    <div>
                      <button onClick={() => toggle('now:ontrack')} className="w-full flex items-center justify-between mb-2 mt-2">
                        <span className="font-display text-sm font-bold flex items-center gap-1.5" style={{ color: FOREST }}>
                          {collapsed['now:ontrack'] ? <ChevronRight size={15} /> : <ChevronDown size={15} />}On track ({onTrack.length})
                        </span>
                      </button>
                      {!collapsed['now:ontrack'] && (
                        <div className="space-y-2">{onTrack.map(({ ev }) => EventCard(ev, { badge: ev.area }))}</div>
                      )}
                    </div>
                  )}
                </div>
              )
            })()
          ) : viewMode === 'coverage' ? (
            (() => {
              const dated = visibleApps.filter((a) => a.plannedDate || a.templateDate)
              if (dated.length === 0) return <div className="bg-white rounded-2xl border border-black/5 p-8 text-center text-slate-400 font-body text-sm">Add planned sprays with dates to see season coverage.</div>
              // Season bounds: earliest planned date → the latest date any spray's
              // cover runs out, so the last window is fully shown.
              const startsIso = dated.map((a) => a.plannedDate || a.templateDate).sort()
              let endIso = startsIso[startsIso.length - 1]
              dated.forEach((a) => { const s = a.plannedDate || a.templateDate; if (s) { const e = isoAddDays(s, coverageDays(a)); if (e > endIso) endIso = e } })
              const weeks = weeksBetween(startsIso[0], endIso)
              const { groups: monthGroups } = weekHeader(weeks)
              const rows = areaGroups
              const covTypes = Array.from(new Set(dated.map((a) => a.type).filter(Boolean)))
              const filterItems = (items) => (covFilter === 'all' ? items : items.filter((a) => a.type === covFilter))
              return (
                <div>
                  <p className="font-body text-xs text-slate-400 mb-2">How long each area stays protected, <b>week by week</b>. <b>Tap any week</b> to see exactly what’s covering it; a <b style={{ color: '#B23A2E' }}>gap</b> is an uncovered week — tap to slot one in. Scroll sideways for the whole season.</p>
                  {/* What are we looking at coverage FOR — all products, or one type? */}
                  {covTypes.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mb-3">
                      {['all', ...covTypes].map((t) => {
                        const on = covFilter === t
                        const clr = t === 'all' ? FERN : typeColor(t)
                        return (
                          <button key={t} onClick={() => { setCovFilter(t); setCovSel(null) }}
                            className="font-body text-[11px] font-bold px-2.5 py-1 rounded-full transition"
                            style={on ? { backgroundColor: clr, color: 'white' } : { backgroundColor: 'white', color: clr, border: `1px solid ${clr}40` }}>
                            {t === 'all' ? 'All coverage' : t}
                          </button>
                        )
                      })}
                    </div>
                  )}
                  <div className="bg-white rounded-2xl border border-black/5 shadow-sm p-3 overflow-x-auto">
                    <table className="border-separate" style={{ borderSpacing: 2, minWidth: Math.max(360, 132 + weeks.length * 36) }}>
                      <thead>
                        <tr>
                          <th rowSpan={2} style={{ width: 120 }}></th>
                          {monthGroups.map((g, i) => (
                            <th key={i} colSpan={g.span} className="font-body text-[11px] font-bold text-center pb-0.5" style={{ color: FOREST, borderBottom: '1px solid #E2E0DB' }}>{g.label}</th>
                          ))}
                        </tr>
                        <tr>
                          {weeks.map((w) => (
                            <th key={w.start} className="font-body text-[10px] font-semibold text-center px-0.5 pt-1 tnum" style={{ color: '#64748B' }}>{weekRange(w)}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((ag) => {
                          const cells = coverageRow(filterItems(ag.items), weeks)
                          return (
                            <tr key={ag.area}>
                              <td className="font-body text-[12px] font-semibold text-slate-700 pr-2 whitespace-nowrap" style={{ width: 120 }}>{ag.area}</td>
                              {cells.map((c) => {
                                const bg = c.state === 'on' ? COVER : c.state === 'light' ? COVER_LIGHT : c.state === 'gap' ? GAPCLR : '#F1F3EF'
                                const isGap = c.state === 'gap'
                                const isSel = covSel && covSel.area === ag.area && covSel.start === c.start
                                return (
                                  <td key={c.start} className="p-0">
                                    <button
                                      type="button"
                                      onClick={() => setCovSel({ area: ag.area, start: c.start, end: c.end, state: c.state })}
                                      title={`Week of ${fmtDate(c.start)}`}
                                      className="w-full rounded transition"
                                      style={{ height: 26, backgroundColor: bg, border: isSel ? `2px solid ${FOREST}` : (isGap ? '1px solid #D9B3AC' : '1px solid transparent'), cursor: 'pointer' }}
                                    >
                                      {isGap && <span style={{ color: '#B23A2E', fontWeight: 800, fontSize: 12 }}>!</span>}
                                    </button>
                                  </td>
                                )
                              })}
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex flex-wrap gap-4 mt-3 font-body text-[12px] text-slate-500">
                    <span className="flex items-center gap-1.5"><i style={{ width: 16, height: 12, borderRadius: 3, background: COVER, display: 'inline-block' }} /> Protected</span>
                    <span className="flex items-center gap-1.5"><i style={{ width: 16, height: 12, borderRadius: 3, background: COVER_LIGHT, display: 'inline-block' }} /> Part-week</span>
                    <span className="flex items-center gap-1.5"><i style={{ width: 16, height: 12, borderRadius: 3, background: GAPCLR, display: 'inline-block' }} /> <b style={{ color: '#B23A2E' }}>Gap week</b></span>
                  </div>

                  {/* Tap-a-week detail: exactly what's protecting this area that week */}
                  {covSel && (() => {
                    const ag = rows.find((g) => g.area === covSel.area)
                    const covering = appsCoveringWeek(ag ? filterItems(ag.items) : [], covSel.start, covSel.end)
                    const endIncl = isoAddDays(covSel.start, 6)
                    return (
                      <div className="mt-3 bg-white rounded-2xl border shadow-sm p-4" style={{ borderColor: '#E2E0DB' }}>
                        <div className="flex items-center justify-between mb-2">
                          <p className="font-body text-sm font-bold" style={{ color: FOREST }}>{covSel.area} · {fmtDate(covSel.start)} – {fmtDate(endIncl)}</p>
                          <button onClick={() => setCovSel(null)} className="text-slate-400 shrink-0"><X size={16} /></button>
                        </div>
                        {covering.length > 0 ? (
                          <div className="space-y-2">
                            <p className="font-body text-[10px] font-bold uppercase tracking-wide" style={{ color: FERN }}>Protecting this week</p>
                            {covering.map((a, i) => {
                              const s = a.plannedDate || a.templateDate
                              const end = isoAddDays(s, coverageDays(a))
                              // Prefer the target the user typed; otherwise infer likely
                              // diseases from the fungicide ratings library.
                              const prod = products.find((p) => p.name === a.product)
                              const inferred = a.target ? [] : diseasesForProduct({ name: a.product, activeIngredient: prod?.activeIngredient })
                              const targetTxt = a.target ? `Targets ${a.target}` : (inferred.length ? `Likely covers ${inferred.slice(0, 3).join(', ')}` : '')
                              return (
                                <div key={i} className="flex items-start gap-2">
                                  <span className="w-2 h-2 rounded-full mt-1.5 shrink-0" style={{ backgroundColor: typeColor(a.type) }} />
                                  <div className="min-w-0">
                                    <p className="font-body text-[13px] font-semibold text-slate-800">{a.product}{a.type ? <span className="font-normal text-slate-400"> · {a.type}</span> : null}</p>
                                    <p className="font-body text-[11px] text-slate-500">{targetTxt ? `${targetTxt} · ` : ''}sprayed {fmtDate(s)} · covers to ~{fmtDate(end)}</p>
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                        ) : (
                          <div>
                            <p className="font-body text-[13px] font-semibold" style={{ color: '#B23A2E' }}>Exposed — nothing{covFilter !== 'all' ? ` (${String(covFilter).toLowerCase()})` : ''} is protecting this week.</p>
                            <button onClick={() => setEditApp({ originalIds: [], area: covSel.area, plannedDate: isoAddDays(covSel.start, 3), trigger: { mode: 'date' }, products: [blankRow()] })} className="mt-2 font-body text-xs font-bold px-3.5 py-2 rounded-full text-white inline-flex items-center gap-1.5" style={{ backgroundColor: FOREST }}>
                              <Plus size={13} /> Add a spray for this week
                            </button>
                          </div>
                        )}
                      </div>
                    )
                  })()}
                </div>
              )
            })()
          ) : viewMode === 'timeline' ? (
            <>
              {/* Month jump bar */}
              {monthGroups.length > 1 && (
                <div className="flex gap-1.5 mb-4 overflow-x-auto pb-1 -mx-1 px-1">
                  {monthGroups.map((g) => (
                    <button key={g.key} onClick={() => scrollToMonth(g.key)} className="font-body text-[11px] font-bold px-2.5 py-1 rounded-full whitespace-nowrap flex items-center gap-1 transition" style={g.key === thisMonth ? { backgroundColor: GOLD, color: FOREST } : { backgroundColor: '#F0F6F2', color: FERN }}>
                      {fmtMonthShort(g.key)} <span className="opacity-60">{g.items.length}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Months → spray days */}
              <div className="space-y-4">
                {monthGroups.map((mg) => {
                  const folded = collapsed[`m:${mg.key}`]
                  return (
                    <div key={mg.key} id={`month-${mg.key}`} style={{ scrollMarginTop: 12 }}>
                      <button onClick={() => toggle(`m:${mg.key}`)} className="w-full flex items-center justify-between mb-2 group">
                        <span className="font-display text-base font-bold flex items-center gap-1.5" style={{ color: FOREST }}>
                          {folded ? <ChevronRight size={16} /> : <ChevronDown size={16} />}{fmtMonth(mg.key)}
                        </span>
                        <span className="font-body text-[11px] font-semibold text-slate-400">{mg.items.length} apps · {uniqueDays(mg.items)} days</span>
                      </button>
                      {!folded && (
                        <div className="space-y-3">
                          {groupByEvent(mg.items).map((ev) => EventCard(ev))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </>
          ) : viewMode === 'area' ? (
            /* By Area */
            <div className="space-y-4">
              {areaGroups.map((ag) => {
                const folded = collapsed[`a:${ag.area}`]
                const events = groupByEvent(ag.items)
                return (
                  <div key={ag.area}>
                    <button onClick={() => toggle(`a:${ag.area}`)} className="w-full flex items-center justify-between mb-2">
                      <span className="font-display text-base font-bold flex items-center gap-1.5" style={{ color: FOREST }}>
                        {folded ? <ChevronRight size={16} /> : <ChevronDown size={16} />}{ag.area}
                      </span>
                      <span className="font-body text-[11px] font-semibold text-slate-400">{events.length} spray{events.length !== 1 ? 's' : ''} · {uniqueDays(ag.items)} days</span>
                    </button>
                    {!folded && (
                      <div className="space-y-3">
                        {events.map((ev) => EventCard(ev, { badge: `${ev.items.length} product${ev.items.length !== 1 ? 's' : ''}` }))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          ) : (
            /* Early Order — how much to buy for the season (quantities + cases) */
            <div>
              <TankPlanner areas={plannerAreas} onApplyTanks={applyTanksToArea} selectedArea={areaFilter} />
              {courseFilter && (
                <div className="flex items-center gap-2 mb-3 flex-wrap">
                  <span className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400">Order scope</span>
                  <div className="inline-flex rounded-full border border-slate-200 p-0.5 bg-white">
                    {[['course', `${courseFilter} only`], ['all', 'All courses']].map(([k, label]) => {
                      const on = (k === 'all') === orderAllCourses
                      return (
                        <button key={k} onClick={() => setOrderAllCourses(k === 'all')} className="font-body text-[11px] font-bold px-3 py-1.5 rounded-full transition" style={on ? { backgroundColor: FOREST, color: 'white' } : { color: '#64748B' }}>{label}</button>
                      )
                    })}
                  </div>
                  <span className="font-body text-[10px] text-slate-400">{orderAllCourses ? 'Whole year, each area counted once — order from this.' : 'Shared areas (Rough) are a partial allocation here.'}</span>
                </div>
              )}
              <div className="grid grid-cols-3 gap-2 mb-3">
                <div className="bg-white rounded-xl border border-black/5 px-3 py-2.5 shadow-sm">
                  <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400">Cases to order</p>
                  <p className="font-display font-bold text-slate-900" style={{ fontSize: 20, marginTop: 2 }}>{earlyOrder.casesTotal}</p>
                  <p className="font-body text-[9px] text-slate-400 leading-tight">net of stock on hand</p>
                </div>
                <div className="bg-white rounded-xl border border-black/5 px-3 py-2.5 shadow-sm">
                  <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400">Est. cost</p>
                  <p className="font-display font-bold text-slate-900" style={{ fontSize: 20, marginTop: 2 }}>{earlyOrder.estTotalCost > 0 ? `$${earlyOrder.estTotalCost.toLocaleString('en-US', { maximumFractionDigits: 0 })}` : '—'}</p>
                  {earlyOrder.hasSpares && earlyOrder.estTotalCost > 0 ? (
                    <p className="font-body text-[9px] font-bold leading-tight" style={{ color: '#92660D' }}>
                      ${Math.round(earlyOrder.estPlannedCost).toLocaleString('en-US')} planned + ${Math.round(earlyOrder.estSpareCost).toLocaleString('en-US')} spares
                    </p>
                  ) : null}
                  <p className="font-body text-[9px] text-slate-400 leading-tight">priced products only{(earlyOrder.missingPriceRows || []).length > 0 ? ` · ${earlyOrder.missingPriceRows.length} unpriced` : ''}</p>
                </div>
                <button onClick={exportEarlyOrder} className="rounded-xl text-white shadow-sm flex flex-col items-center justify-center gap-1" style={{ backgroundColor: FOREST }}>
                  <Package size={16} />
                  <span className="font-body text-[11px] font-bold">Export CSV</span>
                </button>
              </div>

              {(earlyOrder.missingCaseCount > 0 || earlyOrder.missingSqft || (earlyOrder.missingPriceRows || []).length > 0) && (
                <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-100 p-3 mb-3">
                  <AlertTriangle size={15} className="text-amber-500 shrink-0 mt-0.5" />
                  <p className="font-body text-[11px] text-amber-700">
                    {(earlyOrder.missingPriceRows || []).length > 0 && <><b>{earlyOrder.missingPriceRows.length} product{earlyOrder.missingPriceRows.length !== 1 ? 's have' : ' has'} no case price yet, so {earlyOrder.missingPriceRows.length !== 1 ? "they're" : "it's"} not in the $ total:</b> {earlyOrder.missingPriceRows.join(', ')}. Add the case price in the Chemical Library (Ordering). </>}
                    {earlyOrder.missingCaseCount > 0 && <>{earlyOrder.missingCaseCount} product{earlyOrder.missingCaseCount !== 1 ? 's' : ''} missing “Oz/case” — add it in the Chemical Library (Ordering section) to get its cases-needed. </>}
                    {earlyOrder.missingSqft && <>Some areas have no square footage set (Settings → Sprayer Areas), so their totals can't be calculated.</>}
                  </p>
                </div>
              )}

              {(earlyOrder.yearlyMaxFlags || []).length > 0 && (
                <div className="flex items-start gap-2 rounded-xl p-3 mb-3 border" style={{ backgroundColor: earlyOrder.yearlyMaxFlags.some((f) => f.over) ? '#FEF2F2' : '#FFFBEB', borderColor: earlyOrder.yearlyMaxFlags.some((f) => f.over) ? '#FCA5A5' : '#FDE68A' }}>
                  <AlertTriangle size={15} className="shrink-0 mt-0.5" style={{ color: earlyOrder.yearlyMaxFlags.some((f) => f.over) ? '#DC2626' : '#D97706' }} />
                  <div className="min-w-0">
                    <p className="font-body text-[11px] font-bold" style={{ color: earlyOrder.yearlyMaxFlags.some((f) => f.over) ? '#991B1B' : '#92660D' }}>
                      {earlyOrder.yearlyMaxFlags.some((f) => f.over) ? 'Planned program exceeds a label yearly maximum' : 'Planned program is near a label yearly maximum'}
                    </p>
                    <p className="font-body text-[11px] mt-0.5" style={{ color: earlyOrder.yearlyMaxFlags.some((f) => f.over) ? '#B91C1C' : '#A16207' }}>
                      {earlyOrder.yearlyMaxFlags.map((f) => `${f.name} at ${f.pct}% (${f.totalOz.toLocaleString()} of ${f.max.toLocaleString()} ${f.unit}/yr)${f.over ? ' — OVER' : ''}`).join(' · ')}
                    </p>
                    <p className="font-body text-[9px] mt-0.5" style={{ color: '#A16207' }}>Label yearly maximums are set per product in the Chemical Library.</p>
                  </div>
                </div>
              )}

              {/* Price check — confirm each product's cost makes sense. Sorted by
                  $/oz so a case price entered for the wrong pack size stands out
                  (e.g. Daconil Action at ~$1.62/oz vs the spreadsheet's ~$0.75). */}
              {(() => {
                const priced = earlyOrder.rows.filter((r) => r.costPerOz != null).sort((a, b) => b.costPerOz - a.costPerOz)
                const unpriced = earlyOrder.rows.filter((r) => r.missingPrice).map((r) => r.name)
                if (priced.length === 0 && unpriced.length === 0) return null
                return (
                  <details className="bg-white rounded-xl border border-black/5 p-3 shadow-sm mb-3">
                    <summary className="font-body text-[12px] font-bold text-slate-700 cursor-pointer select-none flex items-center gap-1.5">
                      <DollarSign size={13} style={{ color: FERN }} /> Price check · {priced.length} priced{unpriced.length ? ` · ${unpriced.length} unpriced` : ''}
                    </summary>
                    <p className="font-body text-[11px] text-slate-400 mt-1.5 mb-2">Cost per ounce, highest first. Confirm any that look high — usually a case price entered against the wrong pack size.</p>
                    <div className="space-y-0.5">
                      {priced.map((r) => (
                        <div key={r.name} className="flex items-center justify-between gap-2 font-body text-[12px] py-0.5">
                          <span className="text-slate-600 truncate flex-1 min-w-0">{r.name}</span>
                          <span className="text-slate-400 tabular-nums shrink-0 text-[11px]">{r.ozPerCase ? `$${Number(r.costPerCase).toLocaleString('en-US', { maximumFractionDigits: 2 })}/${r.ozPerCase}oz` : ''}</span>
                          <span className="font-bold text-slate-900 tabular-nums shrink-0" style={{ width: 70, textAlign: 'right' }}>${r.costPerOz.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}/oz</span>
                        </div>
                      ))}
                      {unpriced.length > 0 && (
                        <div className="pt-1.5 mt-1 border-t border-slate-100">
                          <p className="font-body text-[11px]"><span className="font-bold text-amber-600">No price yet:</span> <span className="text-slate-500">{unpriced.join(', ')}</span></p>
                        </div>
                      )}
                    </div>
                  </details>
                )
              })()}

              {(earlyOrder.byTypeCost.length > 0 || earlyOrder.byAreaCost.length > 0) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3">
                  {[['Cost by type', earlyOrder.byTypeCost.map((r) => [r.type, r.cost]), true], ['Cost by area', earlyOrder.byAreaCost.map((r) => [r.area, r.cost]), false]].map(([title, items, isType]) => (
                    <div key={title} className="bg-white rounded-xl border border-black/5 p-3 shadow-sm">
                      <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-1.5">{title}</p>
                      <div className="space-y-0.5">
                        {items.map(([label, cost]) => {
                          const sw = isType ? typeColorOf(label) : null
                          return (
                          <div key={label} className="flex items-center justify-between gap-2 font-body text-[12px]">
                            <span className="text-slate-600 truncate flex items-center gap-1.5">{isType && <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: sw ? sw.bg : 'transparent', border: sw ? 'none' : '1px solid #E2E8F0' }} />}{label}</span>
                            <span className="font-semibold text-slate-900 tabular-nums shrink-0">${Number(cost).toLocaleString('en-US', { maximumFractionDigits: 0 })}</span>
                          </div>
                          )
                        })}
                        {items.length === 0 && <p className="font-body text-[11px] text-slate-400">No priced products yet.</p>}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {earlyOrder.hasCompanies ? (
                <div className="space-y-4">
                  {earlyOrder.companies.map((c) => (
                    <div key={c.company || 'unassigned'}>
                      <div className="flex items-center justify-between gap-2 mb-1.5 px-1">
                        <span className="font-body text-[12px] font-bold" style={{ color: c.company ? FOREST : '#94A3B8' }}>{c.company || 'No company set'}</span>
                        <span className="font-body text-[11px] text-slate-500">
                          {c.cases} case{c.cases !== 1 ? 's' : ''}{c.estCost > 0 ? <> · <b style={{ color: FERN }}>${c.estCost.toLocaleString('en-US', { maximumFractionDigits: 0 })}</b> rebate base</> : ''}
                        </span>
                      </div>
                      <div className="space-y-2">{c.rows.map(renderOrderRow)}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-2">
                  {earlyOrder.rows.map(renderOrderRow)}
                  {earlyOrder.rows.length === 0 && (
                    <div className="bg-white rounded-2xl border border-black/5 p-8 text-center text-slate-400 font-body text-sm">Nothing to total yet — add planned sprays and set area sizes.</div>
                  )}
                </div>
              )}

              <p className="font-body text-[10px] text-slate-400 mt-3">Estimate for planning. Totals = each application's rate × the area's size, summed over the season, minus current stock on hand, then converted to cases with each product's Oz/case. “Cases” rounds up to whole cases; “need” is the exact amount. Cost = cases × the product's cost per case.</p>
            </div>
          )}
        </>
      )}
    </div>
  )
}


// ── Build From Models — setup dialog ─────────────────────────────────────────
// Pick a year and which surfaces to include; each surface generates its own
// grass-matched program. On confirm the parent fetches the site climate, builds
// the per-surface program and saves it onto the Annual Program tab.
function BuildSetup({ setup, setSetup, areas, products = [], onSaved, onClose }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  // The whole build+save runs HERE, inside the handler that we've confirmed
  // fires — no parent callback indirection, so it can't silently no-op.
  async function runConfirm() {
    if (busy) return
    const chosen = Object.keys(setup.selected || {}).filter((n) => setup.selected[n])
    if (chosen.length === 0) { setError('Pick at least one surface to include.'); return }
    setBusy(true)
    setError(null)
    try {
      const areaList = chosen.map((n) => ({ name: n, grasses: areas[n]?.grasses || [] }))
      const program = buildProgram(setup.year, { areas: areaList, products })
      const apps = toApplications(program)
      const prog = await db.createProgram({ year: Number(setup.year), name: `${setup.year} Model Program` })
      await db.bulkInsertApplications(prog.id, apps)
      await onSaved(prog, `Built ${program.total} applications across ${chosen.length} surface${chosen.length > 1 ? 's' : ''}`, areaList, setup.year)
    } catch (e) {
      console.error('Build from models failed:', e)
      setError(e?.message || e?.error_description || e?.hint || e?.code || 'Unknown error while building the program.')
      setBusy(false)
    }
  }
  const names = Object.keys(areas || {})
  const chosenCount = names.filter((n) => setup.selected[n]).length
  const thisYear = new Date().getFullYear()
  const years = [thisYear, thisYear + 1, thisYear + 2]
  const toggle = (n) => setSetup((s) => ({ ...s, selected: { ...s.selected, [n]: !s.selected[n] } }))
  const setAll = (v) => setSetup((s) => ({ ...s, selected: Object.fromEntries(names.map((n) => [n, v])) }))
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-3 overflow-y-auto" style={{ backgroundColor: 'rgba(26,26,22,0.5)' }} onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg my-6" onClick={(e) => e.stopPropagation()}>
        <div className="border-b border-black/5 px-5 py-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-display text-lg font-semibold text-slate-900 flex items-center gap-1.5"><Sparkles size={16} style={{ color: FERN }} /> Build a program from the models</p>
            <p className="font-body text-[11px] text-slate-400">Each surface is generated on its own, matched to its grass and tuned to your climate.</p>
          </div>
          <button onClick={onClose} disabled={busy} className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100 disabled:opacity-40"><X size={18} /></button>
        </div>

        <div className="px-5 py-4">
          {/* Year */}
          <p className="font-body text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-1.5">Season</p>
          <div className="flex gap-2 mb-4">
            {years.map((y) => (
              <button key={y} onClick={() => setSetup((s) => ({ ...s, year: y }))} className="font-body text-sm font-bold px-4 py-2 rounded-xl transition" style={setup.year === y ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.1)' }}>{y}</button>
            ))}
          </div>

          {/* Surfaces */}
          <div className="flex items-center justify-between mb-1.5">
            <p className="font-body text-[11px] font-bold uppercase tracking-wide text-slate-400">Surfaces to include ({chosenCount}/{names.length})</p>
            <div className="flex gap-2">
              <button onClick={() => setAll(true)} className="font-body text-[11px] font-bold" style={{ color: FERN }}>All</button>
              <button onClick={() => setAll(false)} className="font-body text-[11px] font-bold text-slate-400">None</button>
            </div>
          </div>
          {names.length === 0 ? (
            <p className="font-body text-sm text-slate-400 py-4 text-center">No surfaces set up yet. Add your areas in Settings first.</p>
          ) : (
            <div className="space-y-1.5 max-h-72 overflow-y-auto">
              {names.map((n) => {
                const surface = classifySurface(n)
                const grasses = grassesForSurface(surface, areas[n]?.grasses || [])
                const on = !!setup.selected[n]
                const raw = (areas[n]?.grasses || []).length > 0
                return (
                  <button key={n} onClick={() => toggle(n)} className="w-full text-left flex items-center gap-3 p-2.5 rounded-xl border transition" style={{ borderColor: on ? FERN : 'rgba(0,0,0,0.08)', backgroundColor: on ? '#F1F8F3' : 'white' }}>
                    <span className="w-5 h-5 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: on ? FERN : 'transparent', border: on ? 'none' : '2px solid #CBD5E1' }}>{on && <Check size={13} className="text-white" />}</span>
                    <div className="min-w-0 flex-1">
                      <p className="font-body text-sm font-semibold text-slate-800 truncate">{n}</p>
                      <p className="font-body text-[11px] text-slate-500">{SURFACE_LABEL[surface] || surface} · {grasses.join(', ')}{!raw && <span className="text-slate-400 italic"> (assumed — set grass in Settings)</span>}</p>
                    </div>
                  </button>
                )
              })}
            </div>
          )}

          <div className="rounded-xl p-2.5 mt-3 flex items-start gap-2 text-[11px]" style={{ backgroundColor: '#FBF3E2', color: '#6B531A' }}>
            <AlertTriangle size={13} className="shrink-0 mt-0.5" />
            <span>Creates a new <b>{setup.year} Model Program</b> — a starting template to review. Chemistry classes with resistance-group rotation, no rates. A licensed applicator adjusts it before spraying.</span>
          </div>

          {error && (
            <div className="rounded-xl p-2.5 mt-3 flex items-start gap-2 text-[12px] bg-red-50 border border-red-200 text-red-700">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span><b>Couldn't build.</b> {error}</span>
            </div>
          )}
          {busy && (
            <div className="rounded-xl p-2.5 mt-3 flex items-center gap-2 text-[12px] bg-blue-50 border border-blue-200 text-blue-700">
              <Loader2 size={14} className="shrink-0 animate-spin" />
              <span><b>Building your program…</b> saving applications, this can take a few seconds.</span>
            </div>
          )}

          <div className="flex gap-2 mt-4">
            <button type="button" onClick={() => onClose()} disabled={busy} className="flex-1 py-2.5 rounded-xl text-sm font-semibold font-body text-slate-500 border border-slate-200 disabled:opacity-50">Cancel</button>
            <button type="button" onClick={runConfirm} disabled={busy} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white disabled:opacity-50 flex items-center justify-center gap-2" style={{ backgroundColor: FOREST }}>
              {busy ? <><Loader2 size={15} className="animate-spin" /> Building…</> : <>Build &amp; add to program</>}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
