'use client'

// ════════════════════════════════════════════════════════════════════════
//  Spray Ops + Turf Performance — the full app UI.
//
//  This is a faithful port of the original single-file prototype. The design,
//  layout and calculations are unchanged. The differences from the prototype:
//    • Data comes from Supabase (lib/db) instead of the browser key-value store.
//    • Screens and actions are gated by the signed-in user's role.
//    • It receives the current `user` (with role) from the server.
// ════════════════════════════════════════════════════════════════════════

import React, { useState, useEffect, useRef, useMemo } from 'react'
import {
  Plus,
  Trash2,
  Calendar,
  User,
  ShieldCheck,
  Loader2,
  Droplet,
  CloudUpload,
  Check,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Cloud,
  Sprout,
  ClipboardList,
  TrendingUp,
  AlertTriangle,
  Package,
  Truck,
  MapPin,
  Sparkles,
  Wind,
  Thermometer,
  Search,
  X,
  Info,
  Menu,
  BarChart3,
  UserPlus,
  CloudRain,
  Image as ImageIcon,
  Target,
  Scissors,
  Gauge,
  Camera,
  Sun,
  CloudSun,
  CloudDrizzle,
  CloudSnow,
  CloudFog,
  CloudLightning,
  QrCode,
  Printer,
  Bug,
  Pencil,
  GripVertical,
  Sliders,
  Users,
  LayoutGrid,
  Upload,
} from 'lucide-react'
import {
  uid, convertUnits, unitsAreCompatible, calcAmount, amtPerTankTotal, tankBreakdown, sheetBreakdown, effectiveTanks, lineAmounts, sheetLineAmts, fmtDate, aggregateNPK, npkDiagnostics, rotationByArea, rotationWarnings,
  productUsage, sprayHistory, daysSinceByArea, downloadCSV, productCosts, costCPMA, programForecastByMonth, productStockValue, areaRate, sprayRateGalAc, productRateForN, eiqLoad, measureOut, areaInCourse, isPesticideType,
  MICRONUTRIENTS, NUTRIENTS as NUT_COLS, nutrientReport, productHasAnalysis, productNutrientReady, nutrientGapReason,
} from '@/lib/calc'
import { PRODUCT_TYPES, UNITS, DEFAULT_TARGETS, FORMULATIONS, FORMULATION_LABEL, guessFormulation, effectiveFormulation, sortByMixOrder } from '@/lib/defaults'
import { typeColorOf } from '@/lib/typeColors'
import { esc, sheetRecordHTML, tankLabelHTML, recordGaps, seasonReportHTML, mdaRecordBookHTML, backupBinderHTML, sheetTrainingHTML, printRecordSinglePage, pdfRecordHTML } from '@/components/sheetPrint'
import { Card, FieldLabel, Select, InfoChip, SectionHeader } from '@/components/ui'
import { BASIS_OPTIONS, ozToStockUnit, sheetDeductions, resolveArea, withSheetSetup, soilSection, normalizeUrl } from '@/lib/sheetHelpers'
import { DocumentsLibrary, ChemicalHub, Inventory } from '@/components/chemInventory'
import { Reports } from '@/components/reports'
import * as db from '@/lib/db'
import { duplicateCandidates } from '@/lib/products'
import { fetchCurrent, fetchSeasonDaily, gddFromDaily, gddSince, fetchWeather, dailyFromHourly, sprayWindow, fetchBreakdownTemps, dailyFromForecastBlock, mergeDaily, fetchNbmForecast, overlayForecastTemps, projectGddReachDate, buildRainYear, weatherCodeInfo, seasonGddToDate, finalizeRainDaily, fetchTodayRain } from '@/lib/weather'
import { fungicideLogByArea } from '@/lib/disease'
import { recommend, suggestedAnnualN, baseSaturation, MLSN } from '@/lib/soil'
import { applicationTimings, openWindows, soilTrend, currentSoilTemp, soilRate, projectWindow, TIMING_WINDOWS } from '@/lib/soiltiming'
import { PROFILES, NUTRIENTS, photoSearchUrl } from '@/lib/knowledge'
import { FERT_AREAS, fertArea } from '@/lib/fertAreas'
import { computeFert, parseAnalysis, fmtNum } from '@/lib/fert'
import { fungicidesFor, ratingsSourceFor, ownedMatch, diseasesForProduct } from '@/lib/fungicides'
import { suppressionMap, suppressionKind } from '@/lib/pgr'
import { modelForProduct, regulationStatus, suppressionAt, combinedSuppression, surfaceCol, withTargets, PGR_MODELS, PHASE_STYLE } from '@/lib/pgrmodel'
import { localDateISO, dayInTZ } from '@/lib/dates'
import { useMeasuredWidth } from '@/lib/useMeasuredWidth'
import { fmtStimp, stimpToFeet, feetToParts } from '@/lib/greenspeed'
import { mixPlan } from '@/lib/mix'
import { sheetApplied } from '@/lib/applied'
import { SearchSelect, MultiSelect } from '@/components/pickers'
import PlaybookModule from '@/components/Playbook'
import MowingRoutes from '@/components/MowingRoutes'
import MowingDirections from '@/components/MowingDirections'
import MowFlat from '@/components/MowFlat'
import { labelledLayout } from '@/lib/mowing'
import { directionForJob, stepLabel, surfaceKind } from '@/lib/mowdir'
import { loadTranslations, readTranslations, txGet } from '@/lib/translate'
import { logout } from '@/app/actions/auth'
import AnnualProgram from '@/components/AnnualProgram'
import WeeklyReport from '@/components/WeeklyReport'
import TurfBrief from '@/components/TurfBrief'
import ProgramAdvice from '@/components/ProgramAdvice'
import StimpCam from '@/components/StimpCam'
import GpsCoverage from '@/components/GpsCoverage'
import ProductPerformance from '@/components/ProductPerformance'
import BudgetApp from '@/components/BudgetApp'
import GreensMap from '@/components/GreensMap'
import AerialSettings from '@/components/AerialSettings'
import { libraryComplianceGaps } from '@/lib/compliance'
import { fetchCourseContext as cmCourseContext, fetchGreens as cmFetchGreens, fetchRounds as cmFetchRounds, fetchTargets as cmFetchTargets, fetchWateringPlan as cmFetchWateringPlan } from '@/lib/coursemap/db'
import { resolveTarget as cmResolveTarget } from '@/lib/coursemap/targets'
import HocEditor from '@/components/HocEditor'
import WettingAgent from '@/components/WettingAgent'
import Growth from '@/components/Growth'
import Tournament from '@/components/Tournament'
import CourseMap from '@/components/CourseMap'
import IrrigationParts from '@/components/IrrigationParts'
import { qrDataUrl } from '@/lib/tournament'
import SprayCalendar from '@/components/SprayCalendar'
import Weather from '@/components/Weather'
import ChemistryGuide from '@/components/ChemistryGuide'

// Build the product's container/jug descriptor for measureOut (if one is set).
const productJug = (prod) => (prod && prod.jugSize > 0 ? { size: Number(prod.jugSize), unit: prod.jugUnit || 'gal' } : null)

// ── PALETTE ───────────────────────────────────────────────────────────────
import { FOREST, FERN, GOLD, PAPER, PAPER_2, HAIR, INK, INK_2, INK_3, AMBER, RED, BLUE, PAGE } from '@/lib/theme'
import { formatNumber, formatMoney, formatDate } from '@/lib/format'
const CREAM = '#F7F5EF'
// Clubhouse × Instrument restyle: "soft stone" surfaces + warm-neutral inks
// (warmth dialled out). Mirrors the CSS tokens in globals.css so inline styles
// stay in sync.
const GOLD_SOFT = '#B9982F' // toned-down gold for decorative hairlines

// ── ROLE HELPERS ────────────────────────────────────────────────────────────
// Roles, low → high: operator (read-only) · assistant (Assistant Superintendent)
// · superintendent · director. The three upper roles can manage the app and the
// logins; only a director gives final approval.
const canManage = (role) => role === 'assistant' || role === 'superintendent' || role === 'director'
const canApprove = (role) => role === 'director'
// Who can open Settings → Users & Logins and create/change accounts.
const canManageUsers = (role) => canManage(role)
// Budget section: superintendent, director and finance (CFO/Accounting) can see
// it; a finance user sees ONLY Budget and no other part of the app.
const canBudget = (role) => role === 'superintendent' || role === 'director' || role === 'finance'
const isFinanceOnly = (role) => role === 'finance'

// Standard PPE options and common field instructions (quick-insert on a sheet).
const PPE_OPTIONS = ['Gloves', 'Long Sleeves', 'Eye Protection', 'Respirator', 'Coveralls', 'Chemical Boots']
// Rate bases the crew can pick from. "/ M" = per 1,000 sq ft, "/ A" = per acre.
const QUICK_INSTRUCTIONS = ['Water in 0.1"', 'Do not mow for 24h', 'Avoid overlap near bunkers', 'Spray when turf is dry']

// Total product to pull from inventory when a sheet is approved — the whole-job
// total (full tanks + the partial, honoring a hand-set tank count), the same
// figure shown on the sheet so stock, the sheet and the records all reconcile.
// The label min/max rate for a product line's basis. If the range was entered
// in only one unit, convert from the other (1 acre = 43.56 "M") so the in-label
// check works no matter which unit the rate or the label range is in.
const ACRE_PER_M = 43.56
function labelRange(prod, basis) {
  if (!prod) return { min: null, max: null }
  const perM = /\/\s*M/.test(String(basis || ''))
  const val = (v) => (v != null && v !== '' && isFinite(Number(v)) ? Number(v) : null)
  const pick = (direct, other) => {
    const d = val(direct); if (d != null) return d
    const o = val(other); if (o == null) return null
    return perM ? Math.round((o / ACRE_PER_M) * 1000) / 1000 : Math.round(o * ACRE_PER_M * 10) / 10
  }
  return perM
    ? { min: pick(prod.labelMinM, prod.labelMinA), max: pick(prod.labelMaxM, prod.labelMaxA) }
    : { min: pick(prod.labelMinA, prod.labelMinM), max: pick(prod.labelMaxA, prod.labelMaxM) }
}

// Convert an amount in a product's own "ounce" convention (fluid oz for
// liquids, weight oz for dry) into that product's stock unit. convertUnits()
// treats oz strictly as a fluid-volume unit, so it can't cross to lbs/kg/g for
// a dry product — hence this helper, which branches on weight vs volume.


// Find the settings area for a sheet's area name, tolerating short/variant names
// (e.g. a sheet's "Blue Greens" matching the settings key "Blue Greens SprayBug
// 1.67gpm"). Returns the area object or null. Exact match wins first.

// A sheet can override the area's saved setup (whole sq ft, water rate, gal/tank,
// nozzle, psi) per sheet. Merge those onto the resolved area so every consumer —
// editor, operator sheet, print, inventory — uses the same effective numbers.

// Classify an area / hole name into a course section, for grouping soil tests.
const SECTION_ORDER = ['Greens', 'Tees', 'Fairways', 'Approaches', 'Collars', 'Intermediate', 'Rough', 'Natives', 'Other']
// Sections always offered as tabs so the course structure is visible even before
// a section has any samples.
const DEFAULT_SECTIONS = ['Greens', 'Tees', 'Fairways', 'Approaches', 'Rough']

// Average a set of soil tests into one synthetic reading — used to treat a whole
// section (e.g. every green sampled) as a single result, since it's managed the
// same across the section.
function averageTests(tests, section) {
  const keys = ['ph', 'cec', 'om', 'p', 'k', 'ca', 'mg', 's', 'na']
  const out = { id: `avg-${section}`, area: section }
  keys.forEach((key) => {
    const nums = tests.map((t) => t[key]).filter((v) => v != null && v !== '' && !isNaN(Number(v))).map(Number)
    out[key] = nums.length ? Math.round((nums.reduce((s, v) => s + v, 0) / nums.length) * 100) / 100 : ''
  })
  const ns = tests.map((t) => Number(t.annualN)).filter((v) => !isNaN(v) && v > 0)
  out.annualN = ns.length ? Math.round((ns.reduce((s, v) => s + v, 0) / ns.length) * 10) / 10 : null
  out.grasses = (tests.find((t) => t.grasses && t.grasses.length) || {}).grasses || []
  out.soilType = (tests.find((t) => t.soilType) || {}).soilType || ''
  out.date = tests.map((t) => t.date).filter(Boolean).sort().slice(-1)[0] || ''
  out.count = tests.length
  return out
}

// Which grasses on this area a product warns against — the overlap of the
// product's "avoid" list and the grasses present on the area. Empty = safe.
function grassConflicts(prodInfo, area) {
  const areaGrasses = area?.grasses || []
  const avoid = prodInfo?.avoidGrasses || []
  if (!areaGrasses.length || !avoid.length) return []
  return avoid.filter((g) => areaGrasses.includes(g))
}

// ── ERROR BOUNDARY ────────────────────────────────────────────────────────
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }
  static getDerivedStateFromError(error) {
    return { error }
  }
  componentDidCatch(error, info) {
    console.error('App crashed:', error, info)
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ minHeight: '100vh', backgroundColor: '#FEF2F2', padding: 24, fontFamily: 'Arial, sans-serif' }}>
          <h2 style={{ color: '#DC2626', fontSize: 18, fontWeight: 700, marginBottom: 8 }}>Something broke</h2>
          <p style={{ color: '#7F1D1D', fontSize: 13, marginBottom: 12 }}>
            The app hit an error and stopped. This is the actual error message — screenshot this and send it back:
          </p>
          <pre style={{ backgroundColor: 'white', border: '1px solid #FCA5A5', borderRadius: 8, padding: 12, fontSize: 11, overflow: 'auto', whiteSpace: 'pre-wrap' }}>
            {this.state.error?.message || String(this.state.error)}
            {'\n\n'}
            {this.state.error?.stack || ''}
          </pre>
          <button
            onClick={() => this.setState({ error: null })}
            style={{ marginTop: 16, padding: '8px 16px', backgroundColor: '#16291F', color: 'white', borderRadius: 8, fontSize: 13, fontWeight: 600 }}
          >
            Try to continue
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

// ── SIDEBAR NAVIGATION MODEL ─────────────────────────────────────────────────
// One grouped left rail drives the whole app. Every screen is a sidebar item that
// maps to a module (m) and the route/section within it (r). This replaced the old
// top module-switcher + per-module tab strips.
// Each manager section has a clickable landing page plus its drop-down pages.
// Tapping the section label opens that section's landing and expands its pages;
// only the current section stays expanded. Every page maps to a module (m) and a
// route (r) within it, exactly as before — this is a re-grouping, not a rewrite.
const SECTIONS_MANAGER = [
  { key: 'home', title: 'Home',
    landing: { id: 'home', label: 'Home', m: 'land', r: 'home' },
    items: [
      { id: 'jobboard', label: 'Job Board', m: 'board', r: 'workboard' },
      { id: 'weekly', label: 'Weekly Report', m: 'turf', r: 'report', follow: true, noAll: true },
      { id: 'weather', label: 'Weather', m: 'spray', r: 'weather' },
      { id: 'season', label: 'Season Reports', m: 'spray', r: 'reports' },
    ] },
  { key: 'spray', title: 'Spray Program',
    landing: { id: 'spray-home', label: 'Spray Program', m: 'land', r: 'spray' },
    items: [
      { id: 'program', label: 'Annual Program', m: 'spray', r: 'program', follow: true, noAll: true },
      { id: 'sheets', label: 'Spray Sheets', m: 'spray', r: 'list', follow: true, noAll: true },
      { id: 'fert', label: 'Fert Sheets', m: 'spray', r: 'fert', follow: true },
      { id: 'invcount', label: 'Inventory', m: 'spray', r: 'invcount' },
      { id: 'chemicals', label: 'Chemical Library', m: 'spray', r: 'chemicals' },
    ] },
  { key: 'data', title: 'Data',
    landing: { id: 'data-home', label: 'Data', m: 'land', r: 'data', follow: true, noAll: true },
    items: [
      { id: 'wetting', label: 'Moisture & Wetting Agents', m: 'greensmap', r: 'moisture', follow: true, noAll: true },
      { id: 'speed', label: 'Green Speeds', m: 'turf', r: 'speed', follow: true, noAll: true },
      { id: 'clippings', label: 'Clipping Yields', m: 'turf', r: 'clippings', follow: true, noAll: true },
      { id: 'firmness', label: 'Firmness', m: 'turf', r: 'firmness', follow: true, noAll: true },
      { id: 'scouting', label: 'Scouting', m: 'turf', r: 'scouting', follow: true, noAll: true },
      { id: 'gdd', label: 'GDD & Growth', m: 'turf', r: 'gdd', follow: true, noAll: true },
      { id: 'soil', label: 'Soil Tests', m: 'turf', r: 'soil', follow: true, noAll: true },
    ] },
  { key: 'irrigation', title: 'Irrigation',
    landing: { id: 'irr-home', label: 'Irrigation', m: 'land', r: 'irrigation', follow: true, noAll: true },
    items: [
      { id: 'greenstoday', label: 'Greens Today', m: 'greensmap', r: 'today', follow: true, noAll: true },
      { id: 'irrmap', label: 'Irrigation Map', m: 'map', r: 'map' },
      { id: 'parts', label: 'Parts', m: 'map', r: 'parts' },
    ] },
  { key: 'resources', title: 'Resources',
    landing: { id: 'res-home', label: 'Resources', m: 'land', r: 'resources' },
    items: [
      { id: 'reference', label: 'Reference', m: 'turf', r: 'knowledge' },
      { id: 'training', label: 'Training', m: 'spray', r: 'training' },
      { id: 'playbook', label: 'Playbook', m: 'playbook', r: null },
      { id: 'coursemap', label: 'Course Map', m: 'greensmap', r: 'map' },
      { id: 'chemguide', label: 'Chemistry Guide', m: 'spray', r: 'chemguide' },
      { id: 'timing', label: 'Soil-Temp Timing', m: 'turf', r: 'timing' },
    ] },
  { key: 'mechanical', title: 'Mechanical',
    landing: { id: 'mech-home', label: 'Mechanical', m: 'land', r: 'mechanical', follow: true, noAll: true },
    items: [
      { id: 'hoc', label: 'Height of Cut', m: 'turf', r: 'hoc', follow: true },
    ] },
  { key: 'tournament', title: 'Tournament',
    landing: { id: 'tournament', label: 'Tournament', m: 'tournament', r: null },
    items: [] },
]
const NAV_MANAGER_BOTTOM = [{ id: 'settings', label: 'Settings', m: 'spray', r: 'settings' }]

// Finance section — appended for managers who hold the budget permission, and the
// whole rail for a finance-only (CFO/Accounting) user. Budget is unchanged.
const FINANCE_SECTION = { key: 'finance', title: 'Finance', landing: { id: 'budget', label: 'Budget', m: 'budget', r: null }, items: [] }
const SECTIONS_BUDGET_ONLY = [FINANCE_SECTION]

// Operators keep their short rail. No landings — these are plain groups, always
// expanded, exactly as before.
const SECTIONS_CREW = [
  { key: 'tospray', items: [{ id: 'tospray', label: 'To Spray', m: 'spray', r: 'tospray', icon: Droplet }] },
  { key: 'spraying', title: 'Spraying', items: [
    { id: 'records', label: 'Records', m: 'spray', r: 'records' },
    { id: 'fert', label: 'Fert Sheets', m: 'spray', r: 'fert' },
    { id: 'inventory', label: 'Inventory', m: 'spray', r: 'inventory' },
    { id: 'documents', label: 'Labels & SDS', m: 'spray', r: 'documents' },
    { id: 'chemguide', label: 'Chemistry Guide', m: 'spray', r: 'chemguide' },
    { id: 'weather', label: 'Weather', m: 'spray', r: 'weather' },
  ] },
  { key: 'course', title: 'Course', items: [
    { id: 'jobboard', label: 'Job Board', m: 'board', r: 'workboard' },
    { id: 'playbook', label: 'Playbook', m: 'playbook', r: null },
  ] },
]

// Each page's own URL, so pages can be bookmarked and a refresh lands on the
// same page. The manager Data section is rooted at /data; the crew's Field Data
// QR shares /data but carries a club key (?k=), which the /data route branches
// on (keyed = crew page, keyless = this manager section).
const NAV_PATHS = {
  home: '/', jobboard: '/home/job-board', weekly: '/home/weekly-report', weather: '/home/weather', season: '/home/season-reports',
  'spray-home': '/spray', program: '/spray/annual-program', sheets: '/spray/sheets', fert: '/spray/fert-sheets', invcount: '/spray/inventory', chemicals: '/spray/chemical-library',
  'data-home': '/data', wetting: '/data/moisture', speed: '/data/green-speeds', clippings: '/data/clipping-yields', firmness: '/data/firmness', scouting: '/data/scouting', gdd: '/data/gdd', soil: '/data/soil-tests',
  'irr-home': '/irrigation', greenstoday: '/irrigation/greens-today', irrmap: '/irrigation/map', parts: '/irrigation/parts',
  'res-home': '/resources', reference: '/resources/reference', training: '/resources/training', playbook: '/resources/playbook', coursemap: '/resources/course-map', chemguide: '/resources/chemistry-guide', timing: '/resources/soil-temp-timing',
  'mech-home': '/mechanical', hoc: '/mechanical/height-of-cut',
  tournament: '/tournament', budget: '/finance', settings: '/settings',
}
const idByPath = (p) => Object.keys(NAV_PATHS).find((k) => NAV_PATHS[k] === p)

// Flatten the sections (landing + its pages, plus the pinned-bottom items) into
// one lookup list used for the initial screen and global-search jumps.
function flattenNav(sections, bottom = []) {
  const out = []
  for (const s of sections) {
    if (s.landing) out.push(s.landing)
    for (const it of (s.items || [])) out.push(it)
  }
  for (const it of bottom) out.push(it)
  return out
}

// Which section key owns a given nav-item id (its landing or any of its pages).
function sectionKeyOf(sections, id) {
  for (const s of sections) {
    if (s.landing?.id === id) return s.key
    if ((s.items || []).some((it) => it.id === id)) return s.key
  }
  return null
}

// ── ROOT ────────────────────────────────────────────────────────────────────
export default function SprayApp({ user, initialPath = '/' }) {
  const manage = canManage(user.role)
  const budgetOnly = isFinanceOnly(user.role)
  const sections = budgetOnly
    ? SECTIONS_BUDGET_ONLY
    : manage
      ? (canBudget(user.role) ? [...SECTIONS_MANAGER, FINANCE_SECTION] : SECTIONS_MANAGER)
      : SECTIONS_CREW
  const bottom = budgetOnly ? [] : manage ? NAV_MANAGER_BOTTOM : []
  const allItems = flattenNav(sections, bottom)
  // Open the page named by the URL (so a refresh/bookmark lands here), else Home.
  const initial = allItems.find((it) => NAV_PATHS[it.id] === initialPath) || allItems[0]

  const [sel, setSel] = useState(initial)
  const [seq, setSeq] = useState(0)
  const [drawer, setDrawer] = useState(false)
  const [focus, setFocus] = useState(null)      // deep-link target for a searched item
  const [searchOpen, setSearchOpen] = useState(false)
  // The property's courses (name + color) and club name, for the course bar and
  // the sidebar brand. Fetched once here so the bar is one global control.
  const [courses, setCourses] = useState([])
  const [clubName, setClubName] = useState('')
  const [course, setCourse] = useState('') // '' = All
  useEffect(() => { (async () => {
    try {
      const s = await db.fetchSettings()
      setCourses(((s.courseInfo?.courses) || []).filter((c) => c && c.name))
      setClubName(s.courseInfo?.clubName || '')
    } catch (e) { console.error(e) }
  })() }, [])

  // A stable nav token — only changes when the user actually picks a sidebar item,
  // so modules re-sync their internal route on a click (and on a re-click) but not
  // on every incidental re-render (which would clobber in-module navigation).
  const nav = React.useMemo(() => ({ route: sel.r, seq, focus }), [sel.r, seq, focus])

  // Reflect the chosen page in the URL so it can be bookmarked / survive a
  // refresh. pushState only — no server round-trip, so in-module state is kept.
  const syncUrl = (item) => { try { const p = NAV_PATHS[item?.id]; if (p && typeof window !== 'undefined' && window.location.pathname !== p) window.history.pushState({}, '', p) } catch { /* ignore */ } }
  const pick = (item) => { setFocus(null); setSel(item); setSeq((s) => s + 1); setDrawer(false); syncUrl(item) }
  // Navigate to a sibling screen by its nav-item id — used by the landing-page
  // cards to open one of a section's pages.
  const pickId = (id) => { const it = allItems.find((x) => x.id === id); if (it) pick(it) }
  // Jump to a specific screen (by module + route), optionally deep-opening an
  // item there — used by global search results.
  const gotoFocus = (m, r, f = null) => {
    const it = allItems.find((x) => x.m === m && x.r === r)
    if (!it) return
    setFocus(f); setSel(it); setSeq((s) => s + 1); setDrawer(false); setSearchOpen(false); syncUrl(it)
  }
  // Back/forward buttons: move to the page the URL now names.
  useEffect(() => {
    const onPop = () => { const it = allItems.find((x) => NAV_PATHS[x.id] === window.location.pathname); if (it) { setFocus(null); setSel(it); setSeq((s) => s + 1) } }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const activeSectionKey = sectionKeyOf(sections, sel.id)
  const showCourseBar = !!sel.follow && courses.length >= 2
  // Screens flagged noAll always show one course — never the mixed "All" view.
  // If we land on one while "All" is active, snap to the first course.
  useEffect(() => {
    if (sel.noAll && course === '' && courses.length >= 2) setCourse(courses[0].name)
  }, [sel, course, courses])

  const Rail = ({ onPick }) => (
    <SidebarRail
      sections={sections} bottom={bottom} activeId={sel.id} activeSectionKey={activeSectionKey} onPick={onPick}
      clubName={clubName || user.clubName} user={user}
    />
  )

  return (
    <ErrorBoundary>
      <div className="flex min-h-screen" style={{ backgroundColor: CREAM }}>
        {/* Persistent rail — laptop/desktop (the primary way this app is used) */}
        <aside className="hidden lg:flex flex-col shrink-0 w-56 h-screen sticky top-0" style={{ backgroundColor: FOREST }}>
          <Rail onPick={pick} />
        </aside>

        {/* Slide-out drawer — iPad portrait / phone */}
        {drawer && (
          <div className="lg:hidden fixed inset-0 flex" style={{ zIndex: 2000 }} onClick={() => setDrawer(false)}>
            <div className="absolute inset-0" style={{ backgroundColor: 'rgba(10,20,14,0.55)' }} />
            <div className="relative w-60 max-w-[82%] h-full flex flex-col shadow-2xl" style={{ backgroundColor: FOREST }} onClick={(e) => e.stopPropagation()}>
              <Rail onPick={pick} />
            </div>
          </div>
        )}

        <div className="flex-1 min-w-0 flex flex-col">
          {/* Slim top bar: mobile menu + current location */}
          <div className="flex items-center gap-3 px-4 sm:px-6 h-12 shrink-0 border-b" style={{ borderColor: HAIR, backgroundColor: PAPER }}>
            <button onClick={() => setDrawer(true)} className="lg:hidden w-8 h-8 -ml-1 rounded-lg flex items-center justify-center" style={{ color: FOREST }} aria-label="Open menu">
              <Menu size={18} />
            </button>
            <span className="font-display text-[15px] font-semibold truncate" style={{ color: FOREST }}>{sel.label}</span>
            {manage && (
              <button onClick={() => setSearchOpen(true)} className="ml-auto flex items-center gap-2 rounded-full pl-3 pr-3 h-8 text-[12px] font-body" style={{ border: `1px solid ${HAIR}`, color: INK_3, backgroundColor: 'white' }} aria-label="Search everything">
                <Search size={14} /> <span className="hidden sm:inline">Search…</span>
              </button>
            )}
          </div>
          {manage && searchOpen && <GlobalSearch onGo={gotoFocus} onClose={() => setSearchOpen(false)} />}

          {/* Course bar — the one global All / Blue / Gold selector. Colors come
              from Property Setup. Shows only on course-aware screens; ignores the
              rest. Defaults to All so nothing is hidden until you pick a course. */}
          {showCourseBar && (
            <div className="flex items-stretch h-10 shrink-0 border-b overflow-x-auto no-scrollbar" style={{ borderColor: HAIR, backgroundColor: PAPER }}>
              {!sel.noAll && <CourseTab label="All" on={course === ''} onClick={() => setCourse('')} />}
              {courses.map((c) => (
                <CourseTab key={c.name} label={c.name} color={c.color} on={course === c.name} onClick={() => setCourse(c.name)} />
              ))}
            </div>
          )}

          <div className="flex-1 min-w-0">
            {sel.m === 'budget' ? <BudgetApp user={user} />
              : sel.m === 'land' ? <LandingModule nav={nav} sections={sections} onPickId={pickId} onGo={gotoFocus} clubName={clubName || user.clubName} course={sel.follow ? course : ''} courses={courses} user={user} />
              : sel.m === 'greensmap' ? <GreensMap user={user} nav={nav} />
              : sel.m === 'spray' ? <SprayOpsModule user={user} nav={nav} hideChrome homeMode={!!sel.home} course={sel.follow ? course : ''} />
              : sel.m === 'turf' ? <TurfPerformanceModule user={user} nav={nav} hideChrome course={sel.follow ? course : ''} onAppNav={pickId} />
              : sel.m === 'playbook' ? <PlaybookModule user={user} manage={manage} hideChrome />
              : sel.m === 'tournament' ? <Tournament />
              : sel.m === 'map' ? <IrrigationModule user={user} manage={manage} nav={nav} hideChrome />
              : sel.m === 'coverage' ? <GpsCoverage user={user} />
              : <WhiteboardModule user={user} nav={nav} hideChrome />}
          </div>
        </div>
      </div>
    </ErrorBoundary>
  )
}

// One tab in the color course bar. Active tab carries the course's own color
// as an underline + dot, so you can always see which course you're in.
function CourseTab({ label, color, on, onClick }) {
  const accent = color || FERN
  return (
    <button onClick={onClick} className="flex items-center gap-2 px-4 shrink-0 font-body text-[13px] whitespace-nowrap transition"
      style={{ fontWeight: on ? 800 : 600, color: on ? INK : INK_2, borderBottom: `3px solid ${on ? accent : 'transparent'}` }}>
      {color && <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: color }} />}
      {label}
    </button>
  )
}

// The grouped dark rail. Each section label is a link to that section's landing
// page; only the current section is expanded. Gold uppercase labels, gold active
// left-bar on the current page — the same highlight style as before.
function SidebarRail({ sections, bottom, activeId, activeSectionKey, onPick, clubName, user }) {
  const itemBtn = (it, indent = false) => {
    const on = it.id === activeId
    return (
      <button
        key={it.id}
        onClick={() => onPick(it)}
        className="w-full text-left font-body text-[13px] transition"
        style={{
          padding: indent ? '6px 16px 6px 26px' : '7px 16px 7px 17px',
          borderLeft: `3px solid ${on ? GOLD : 'transparent'}`,
          backgroundColor: on ? 'rgba(201,168,76,0.13)' : 'transparent',
          color: on ? '#FFFFFF' : 'rgba(255,255,255,0.62)',
          fontWeight: on ? 700 : 500,
        }}
      >
        {it.label}
      </button>
    )
  }

  // One section: a clickable label (opens its landing) plus its pages, shown only
  // while this section is the current one. A plain group (no landing, operators'
  // rail) keeps the old static label and always shows its pages.
  const sectionBlock = (s) => {
    const landing = s.landing
    const expanded = landing ? s.key === activeSectionKey : true
    const hasItems = (s.items || []).length > 0
    const onLanding = landing && landing.id === activeId
    return (
      <div key={s.key} className="mb-0.5">
        {landing ? (
          <button
            onClick={() => onPick(landing)}
            className="w-full flex items-center justify-between font-body text-[11px] font-bold uppercase tracking-[0.1em] transition"
            style={{
              padding: '9px 14px',
              borderLeft: `3px solid ${onLanding ? GOLD : 'transparent'}`,
              backgroundColor: onLanding ? 'rgba(201,168,76,0.13)' : 'transparent',
              color: expanded || onLanding ? '#FFFFFF' : 'rgba(201,168,76,0.85)',
            }}
          >
            <span>{s.title}</span>
            {hasItems && <ChevronDown size={13} style={{ transform: expanded ? 'none' : 'rotate(-90deg)', transition: 'transform .15s', opacity: 0.6 }} />}
          </button>
        ) : (
          s.title && <p className="font-body text-[9.5px] font-bold uppercase tracking-[0.12em] px-4 pt-3 pb-1" style={{ color: 'rgba(201,168,76,0.85)' }}>{s.title}</p>
        )}
        {expanded && (s.items || []).map((it) => itemBtn(it, !!landing))}
      </div>
    )
  }

  return (
    <>
      {/* Brand */}
      <div className="px-4 pt-4 pb-3 shrink-0">
        <p className="font-display text-[9px] tracking-[0.22em] uppercase" style={{ color: GOLD }}>{clubName || 'Congressional'}</p>
        <p className="font-display text-[17px] font-semibold text-white leading-tight mt-0.5">Grounds</p>
      </div>

      {/* Sections */}
      <nav className="flex-1 overflow-y-auto no-scrollbar pb-3 pt-1">
        {sections.map(sectionBlock)}
      </nav>

      {/* Pinned bottom: settings + user + sign out */}
      <div className="shrink-0 border-t" style={{ borderColor: 'rgba(255,255,255,0.08)' }}>
        {(bottom || []).map((it) => itemBtn(it))}
        <div className="px-4 py-3 flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 font-body text-[10px] font-extrabold" style={{ backgroundColor: GOLD, color: FOREST }}>
            {initials(user.fullName)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-body text-[11.5px] font-semibold text-white truncate leading-tight">{user.fullName}</p>
            <p className="font-body text-[10px] truncate" style={{ color: 'rgba(255,255,255,0.5)' }}>{roleLabel(user.role)}</p>
          </div>
          <form action={logout}>
            <button type="submit" className="font-body text-[10.5px] font-semibold transition" style={{ color: 'rgba(255,255,255,0.55)' }} title="Sign out">
              Sign out
            </button>
          </form>
        </div>
      </div>
    </>
  )
}

function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '·'
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

function roleLabel(role) {
  return role === 'director' ? 'Director of Grounds'
    : role === 'superintendent' ? 'Superintendent'
    : role === 'assistant' ? 'Assistant Superintendent'
    : role === 'finance' ? 'Finance (CFO / Accounting)'
    : 'Operator'
}

// ── SECTION LANDING PAGES ───────────────────────────────────────────────────
// Each section (except Home, which lands on the dashboard) opens a landing page:
// a short intro plus a card per page in the section, so the section reads as a
// hub. Phase 2 layers live data (weather, rain totals, moisture chips…) on top.
const LANDING_INTRO = {
  spray: 'Your spray program across both courses — the annual plan, sheets, fert and inventory, all in one place.',
  data: 'Everything the crew records on morning rounds — moisture, green speeds, clipping yields, firmness and scouting — plus growth and soil tests.',
  irrigation: 'Tonight’s water and live greens moisture, the irrigation map and the parts stockroom.',
  resources: 'Guides and references for the whole operation.',
  mechanical: 'Heights of cut and mechanical setup, by surface.',
}
const PAGE_DESC = {
  jobboard: 'Crew assignments and time off',
  weekly: 'The week’s turf report',
  weather: 'Forecast, wind and spray windows',
  season: 'End-of-season summaries',
  program: 'The year’s spray plan by area',
  sheets: 'Build and track spray sheets',
  fert: 'Fertilizer sheets and rates',
  invcount: 'Current stock on hand',
  chemicals: 'Products, labels and rates',
  wetting: 'Moisture rounds and wetting-agent tracking',
  speed: 'Stimp readings over the season',
  clippings: 'Clipping yields per 1,000 sqft',
  firmness: 'Surface firmness (Gravities)',
  scouting: 'Disease, weed and insect observations',
  gdd: 'Growing degree days and growth',
  soil: 'Soil tests and organic matter',
  greenstoday: 'Live greens moisture and tonight’s water',
  irrmap: 'Heads, pipe and as-built',
  parts: 'Irrigation parts stockroom',
  reference: 'The agronomy reference guide',
  training: 'Crew training materials',
  playbook: 'Course setup playbook',
  coursemap: 'Aerial, areas and square footage',
  chemguide: 'Tank-mix and chemistry guide',
  timing: 'Soil-temperature application windows',
  hoc: 'Height of cut by surface',
}

// ── Phase 2 landing helpers ──────────────────────────────────────────────────
const addDaysISO = (iso, n) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }
const landTok = (s) => String(s || '').trim().split(/\s+/)[0].toLowerCase()
// The Driving Range belongs to the Blue course, so colour it Blue.
const courseColorOf = (courses, name) => {
  const key = /driving|range/i.test(name || '') ? 'blue' : landTok(name)
  return ((courses || []).find((c) => landTok(c.name) === key) || {}).color || FERN
}
// How much of a product you're short of its reorder point, with its unit.
const shortfallText = (p) => { const s = Math.max(0, (Number(p.lowStockThreshold) || 0) - (Number(p.stock) || 0)); return s > 0 ? `short ${Math.round(s).toLocaleString()} ${p.unit || ''}`.trim() : 'low on stock' }
// Clippings are reported in litres, but crew-QR entries were saved in mL — so
// normalise to L for display (stored rows are left untouched).
const clipLitres = (c) => { const v = Number(c?.volume); if (isNaN(v)) return null; return c?.unit === 'mL' ? v / 1000 : v }
const LAND_DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const landMD = (iso) => { const p = String(iso || '').split('-'); return p.length === 3 ? `${Number(p[1])}/${Number(p[2])}` : String(iso || '') }
const sundayOf = (iso) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() - d.getDay()); return d.toISOString().slice(0, 10) }
// Monday of the week containing `iso` (rough sprays are always a Monday).
const mondayOf = (iso) => { const d = new Date(iso + 'T00:00:00'); const dow = d.getDay(); d.setDate(d.getDate() + (dow === 0 ? -6 : 1 - dow)); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

function LandingShell({ clubName, title, intro, right, children }) {
  return (
    <div className="min-h-screen" style={{ backgroundColor: CREAM }}>
      <div className={`${PAGE} py-6`}>
        <div className="flex items-start justify-between gap-3 mb-5 flex-wrap">
          <div>
            <p className="font-display text-[10px] tracking-[0.25em] uppercase" style={{ color: GOLD }}>{clubName || 'Grounds'}</p>
            <h1 className="font-display text-2xl font-semibold mt-0.5" style={{ color: FOREST }}>{title}</h1>
            <div className="mt-1.5 h-px" style={{ width: 30, backgroundColor: GOLD }} />
            {intro && <p className="font-body text-[13px] mt-2 max-w-xl" style={{ color: INK_2 }}>{intro}</p>}
          </div>
          {right && <div className="shrink-0">{right}</div>}
        </div>
        {children}
      </div>
    </div>
  )
}

function LandingCardGrid({ pages, onPickId }) {
  return (
    <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(240px,1fr))' }}>
      {pages.map((p) => (
        <button key={p.id} onClick={() => onPickId(p.id)}
          className="text-left bg-white rounded-2xl border p-4 shadow-sm transition hover:shadow-md flex items-start justify-between gap-2"
          style={{ borderColor: HAIR }}>
          <div className="min-w-0">
            <p className="font-display text-[15px] font-semibold" style={{ color: INK }}>{p.label}</p>
            {PAGE_DESC[p.id] && <p className="font-body text-[12px] mt-0.5" style={{ color: INK_3 }}>{PAGE_DESC[p.id]}</p>}
          </div>
          <ChevronRight size={16} className="shrink-0 mt-0.5" style={{ color: INK_3 }} />
        </button>
      ))}
    </div>
  )
}

// A tiny inline sparkline for the Data cards.
function LandMiniSpark({ values = [], color = FERN, width = 128, height = 34 }) {
  const nums = values.map(Number).filter((n) => !isNaN(n))
  if (nums.length < 2) return <div style={{ height }} />
  const min = Math.min(...nums), max = Math.max(...nums), span = max - min || 1
  const step = width / (nums.length - 1)
  const pts = nums.map((v, i) => `${(i * step).toFixed(1)},${(height - 3 - ((v - min) / span) * (height - 6)).toFixed(1)}`).join(' ')
  return (
    <svg width={width} height={height} className="overflow-visible">
      <polyline points={pts} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={(width).toFixed(1)} cy={(height - 3 - ((nums[nums.length - 1] - min) / span) * (height - 6)).toFixed(1)} r="2.5" fill={color} />
    </svg>
  )
}

function LandingModule({ nav, sections, onPickId, onGo, clubName, course = '', courses = [], user }) {
  const route = nav?.route
  if (route === 'home') return <HomeLanding clubName={clubName} onPickId={onPickId} />
  if (route === 'spray') return <SprayProgramLanding clubName={clubName} onPickId={onPickId} onGo={onGo} courses={courses} />
  if (route === 'data') return <DataLanding clubName={clubName} onPickId={onPickId} course={course} courses={courses} />
  if (route === 'irrigation') return <IrrigationLanding clubName={clubName} onPickId={onPickId} course={course} courses={courses} />
  if (route === 'mechanical') return <MechanicalLanding clubName={clubName} onPickId={onPickId} course={course} />
  const section = (sections || []).find((s) => s.landing && s.landing.m === 'land' && s.landing.r === route)
  if (route === 'resources') return <ResourcesLanding clubName={clubName} onPickId={onPickId} pages={section?.items || []} />
  if (!section) return null
  return (
    <LandingShell clubName={clubName} title={section.title} intro={LANDING_INTRO[route]}>
      <LandingCardGrid pages={section.items || []} onPickId={onPickId} />
    </LandingShell>
  )
}

// ── HOME ──────────────────────────────────────────────────────────────────
function HomeLanding({ clubName, onPickId }) {
  const [data, setData] = useState(null)
  const [wx, setWx] = useState({ current: null, today: null, forecast: [], season: [], breakdownTemps: [] })
  const [events, setEvents] = useState([])
  const [addOpen, setAddOpen] = useState(false)
  const [todayRain, setTodayRain] = useState(null) // live rain so far today
  const ciRef = useRef(null)

  useEffect(() => {
    let live = true
    ;(async () => {
      const today = localDateISO()
      const [settings, products, sheets, tasks] = await Promise.all([
        db.fetchSettings(),
        db.fetchProducts().catch(() => []),
        db.fetchSheets().catch(() => []),
        db.fetchCrewTasks(addDaysISO(today, -120), addDaysISO(today, 180)).catch(() => []),
      ])
      if (!live) return
      ciRef.current = settings.courseInfo || {}
      setEvents(Array.isArray(ciRef.current.events) ? ciRef.current.events : [])
      setData({ settings, products, sheets, tasks })
      const loc = settings.location
      if (loc?.lat != null) {
        ;(async () => { try { const c = await fetchCurrent(loc.lat, loc.lng); if (live) setWx((w) => ({ ...w, current: c })) } catch { /* ignore */ } })()
        ;(async () => { try { const d = await fetchWeather(loc.lat, loc.lng); let fc = dailyFromForecastBlock(d); try { const nbm = await fetchNbmForecast(loc.lat, loc.lng); fc = overlayForecastTemps(fc, nbm) } catch { /* keep base */ } if (live) setWx((w) => ({ ...w, forecast: fc, today: dailyFromHourly(d).find((x) => x.date === today) || null })) } catch { /* ignore */ } })()
        ;(async () => { try { const s = await fetchSeasonDaily(loc.lat, loc.lng); if (live) setWx((w) => ({ ...w, season: s })) } catch { /* ignore */ } })()
        ;(async () => { try { const bt = await fetchBreakdownTemps(loc.lat, loc.lng); if (live) setWx((w) => ({ ...w, breakdownTemps: bt })) } catch { /* ignore */ } })()
      }
    })()
    return () => { live = false }
  }, [])

  // Live "rain so far today": poll the 15-minute precipitation every few minutes
  // so the dashboard shows a near-live running total for the day (and whether
  // it's raining right now). Separate from the season totals, which only settle
  // the next morning.
  useEffect(() => {
    let live = true, timer = null
    const loc = ciRef.current?.location || data?.settings?.location
    if (!(data && loc?.lat != null)) return
    const tick = async () => { try { const r = await fetchTodayRain(loc.lat, loc.lng); if (live) setTodayRain(r) } catch { /* ignore */ } }
    tick()
    timer = setInterval(tick, 5 * 60 * 1000)
    return () => { live = false; if (timer) clearInterval(timer) }
  }, [data])

  // A season total must never go down: once a past day's rain is final (the next
  // morning) we freeze it into courseInfo.rainDaily and total from the frozen
  // days, so later archive revisions can't make the running total shrink. Only
  // today still uses the live value; manual gauge overrides always win on top.
  useEffect(() => {
    const season = wx.season || []
    const forecast = wx.forecast || []
    if (!season.length && !forecast.length) return
    const today = localDateISO()
    const ci = ciRef.current || {}
    const { rainDaily, changed } = finalizeRainDaily(ci.rainDaily || {}, season, forecast, today)
    if (!changed) return
    const nextCi = { ...ci, rainDaily }
    ciRef.current = nextCi
    setData((d) => (d ? { ...d, settings: { ...d.settings, courseInfo: nextCi } } : d))
    ;(async () => {
      try { const merged = await db.patchCourseInfo({ rainDaily }); ciRef.current = merged } catch (e) { console.error(e) }
    })()
  }, [wx.season, wx.forecast])

  const saveEvents = async (next) => {
    const prev = events
    setEvents(next)
    // Merge just the events key server-side so a calendar edit never clobbers
    // another screen's course_info; roll back the optimistic update on failure.
    try { await db.patchCourseInfo({ events: next }) }
    catch (e) { console.error(e); setEvents(prev) }
  }

  if (!data) return <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: CREAM }}><Loader2 className="animate-spin text-slate-300" size={26} /></div>

  const { settings, products, sheets, tasks } = data
  const courseInfo = settings.courseInfo || {}
  const today = localDateISO()
  const hasLocation = settings.location?.lat != null
  const band = wx.today ? { ...wx.today, spray: sprayWindow(wx.today) } : null
  const forecast7 = (wx.forecast || []).filter((d) => d.date >= today).slice(0, 7)
  const rainWeekFc = forecast7.reduce((s, d) => s + (Number(d.precip) || 0), 0)
  const rain = buildRainYear(wx.season, wx.forecast, courseInfo?.rainOverrides || {}, today, courseInfo?.rainDaily || {}, todayRain?.todayIn ?? null)
  const sun = sundayOf(today)
  const rainWeek = (rain.days || []).filter((d) => d.date >= sun && d.date <= today).reduce((s, d) => s + d.precip, 0)
  const rainMonth = rain.byMonth?.[today.slice(0, 7)] || 0
  const soilNow = currentSoilTemp(wx.breakdownTemps)
  const soilDir = soilTrend(wx.breakdownTemps)
  const openWins = soilNow != null ? openWindows(soilNow, soilDir) : []
  const lowStock = (products || []).filter((p) => (Number(p.stock) || 0) < 0 || (p.lowStockThreshold > 0 && (p.stock || 0) <= p.lowStockThreshold))
  const licAlerts = computeLicenseAlerts(settings.applicatorLicenses || {})
  const compGaps = libraryComplianceGaps(products, sheets, settings.applicatorLicenses || {})
  // Approved sprays whose date has passed but which the operator never signed off
  // — the records gap that makes every report read near zero.
  const unsignedApproved = (sheets || []).filter((s) => s.status === 'approved' && !sheetApplied(s) && s.date && s.date <= today)
  const timeoff = Array.isArray(courseInfo.timeoff) ? courseInfo.timeoff : []

  return (
    <LandingShell clubName={clubName} title="Home"
      right={<a href="/command" target="_blank" rel="noopener noreferrer" className="font-body text-[11px] font-bold px-3 py-1.5 rounded-full inline-flex items-center gap-1.5 border" style={{ color: FOREST, borderColor: HAIR, backgroundColor: 'white' }} title="Open the wide Command Center on a monitor or shop TV"><BarChart3 size={13} /> Command Center ↗</a>}>
      <div className="grid gap-4 lg:grid-cols-3 min-w-0">
        <div className="lg:col-span-2 space-y-4 min-w-0">
          <SprayWindowStrip current={wx.current} today={band} hasLocation={hasLocation} onGoWeather={() => onPickId('weather')} sky={forecast7[0]?.code != null ? (weatherCodeInfo(forecast7[0].code)?.label || '') : ''} />
          <ForecastWeek days={forecast7} total={rainWeekFc} todayLiveIn={todayRain?.todayIn ?? null} today={today} />
          <HomeCalendar events={events} timeoff={timeoff} today={today} onAdd={() => setAddOpen(true)}
            onDeleteEvent={(id) => saveEvents(events.filter((e) => e.id !== id))} />
        </div>
        <div className="space-y-4 min-w-0">
          <SoilTempCard soilNow={soilNow} openWins={openWins} onPickId={onPickId} />
          <RainTotalsCard today={todayRain} week={rainWeek} month={rainMonth} year={rain.ytd} />
          <NeedsAttention lowStock={lowStock} licAlerts={licAlerts} comp={compGaps} unsignedApproved={unsignedApproved} onPickId={onPickId} />
        </div>
      </div>
      {addOpen && <EventModal onClose={() => setAddOpen(false)} onSave={(ev) => { saveEvents([...events, ev]); setAddOpen(false) }} />}
    </LandingShell>
  )
}

function ForecastWeek({ days = [], total = 0, todayLiveIn = null, today = '' }) {
  return (
    <div className="bg-white rounded-2xl border shadow-sm p-4" style={{ borderColor: HAIR }}>
      <div className="flex items-center justify-between mb-2">
        <p className="font-body text-[10px] font-bold uppercase tracking-wide" style={{ color: INK_3 }}>7-day forecast</p>
        <p className="font-body text-[11px]" style={{ color: '#3A6187' }}>{total.toFixed(2)}" rain expected (next 7 days)</p>
      </div>
      {days.length === 0 ? (
        <p className="font-body text-[12px] py-3 text-center" style={{ color: INK_3 }}>Set your location in Settings to see the forecast.</p>
      ) : (
        // On a phone 7 columns won't fit, so the row scrolls sideways with fixed
        // day widths rather than squeezing off-screen; on wider screens they
        // spread to fill. (sm: lifts the min width so the flex-1 can expand.)
        <div className="flex gap-1 overflow-x-auto no-scrollbar -mx-1 px-1">
          {days.map((d, i) => {
            const info = weatherCodeInfo(d.code); const wi = WX_ICON[info.key] || WX_ICON.cloud; const WI = wi.Icon
            return (
              <div key={d.date} className="flex-1 text-center shrink-0 min-w-[46px]">
                <p className="font-body text-[11px] font-bold uppercase" style={{ color: i === 0 ? FOREST : INK_3 }}>{i === 0 ? 'Today' : new Date(d.date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short' })}</p>
                <WI size={22} className="mx-auto my-1" style={{ color: wi.color }} />
                <p className="font-display text-base font-bold" style={{ color: FOREST }}>{Math.round(d.tMax)}°</p>
                <p className="font-body text-[11px]" style={{ color: INK_3 }}>{Math.round(d.tMin)}°</p>
                <p className="font-body text-[10px] mt-0.5" style={{ color: '#3A6187' }}>{(Number(d.date === today && todayLiveIn != null ? todayLiveIn : d.precip) || 0).toFixed(2)}"{d.date === today && todayLiveIn != null ? ' so far' : ''}</p>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// Month calendar: app events (green) + Job Board time off (gold). No sprays.
function HomeCalendar({ events = [], timeoff = [], today, onAdd, onDeleteEvent }) {
  const [offset, setOffset] = useState(0)
  const base = new Date(today + 'T00:00:00')
  const view = new Date(base.getFullYear(), base.getMonth() + offset, 1)
  const y = view.getFullYear(), m = view.getMonth()
  const first = new Date(y, m, 1)
  const startPad = first.getDay()
  const daysInMonth = new Date(y, m + 1, 0).getDate()
  const cells = []
  for (let i = 0; i < startPad; i++) cells.push(null)
  for (let d = 1; d <= daysInMonth; d++) cells.push(`${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`)
  const offOn = (iso) => (timeoff || []).filter((e) => e && e.person && e.start && e.end && e.start <= iso && iso <= e.end)
  const evOn = (iso) => (events || []).filter((e) => e && e.date === iso)

  return (
    <div className="bg-white rounded-2xl border shadow-sm p-4" style={{ borderColor: HAIR }}>
      <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
        <div className="flex items-center gap-2">
          <button onClick={() => setOffset((o) => o - 1)} className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ border: `1px solid ${HAIR}`, color: INK_2 }} aria-label="Previous month"><ChevronRight size={15} style={{ transform: 'rotate(180deg)' }} /></button>
          <p className="font-display text-[15px] font-semibold" style={{ color: FOREST }}>{MONTHS[m]} {y}</p>
          <button onClick={() => setOffset((o) => o + 1)} className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ border: `1px solid ${HAIR}`, color: INK_2 }} aria-label="Next month"><ChevronRight size={15} /></button>
        </div>
        <button onClick={onAdd} className="font-body text-[12px] font-bold px-3 py-2 rounded-full inline-flex items-center gap-1.5 text-white shrink-0" style={{ backgroundColor: FOREST }}><Plus size={13} /> Add event</button>
      </div>
      {/* The full month grid on every screen — same calendar as the computer. */}
      <div className="grid grid-cols-7 gap-1">
        {LAND_DOW.map((d) => <div key={d} className="text-center font-body text-[10px] font-bold uppercase pb-1" style={{ color: INK_3 }}>{d}</div>)}
        {cells.map((iso, i) => {
          if (!iso) return <div key={`p${i}`} />
          const evs = evOn(iso); const offs = offOn(iso); const isToday = iso === today
          return (
            <div key={iso} className="rounded-lg p-1 min-h-[58px] text-left" style={{ border: `1px solid ${isToday ? GOLD : 'rgba(0,0,0,0.05)'}`, backgroundColor: isToday ? '#FBF6E6' : '#FCFCFB' }}>
              <p className="font-body text-[10px] font-bold" style={{ color: isToday ? '#886717' : INK_3 }}>{Number(iso.slice(8))}</p>
              <div className="space-y-0.5 mt-0.5">
                {evs.map((e) => (
                  <button key={e.id} onClick={() => onDeleteEvent && window.confirm(`Delete event "${e.title}"?`) && onDeleteEvent(e.id)} title={`${e.title}${e.notes ? ' — ' + e.notes : ''} (tap to delete)`}
                    className="block w-full text-left truncate font-body text-[9.5px] font-semibold px-1 py-0.5 rounded" style={{ backgroundColor: '#E6F2EA', color: '#2F5A3D' }}>
                    {!e.allDay && e.time ? `${e.time} ` : ''}{e.title}
                  </button>
                ))}
                {offs.map((o, j) => (
                  <div key={`o${j}`} className="truncate font-body text-[9.5px] font-semibold px-1 py-0.5 rounded" style={{ backgroundColor: '#FBF1D6', color: '#886717' }} title={`${o.person} — time off`}>{o.person} off</div>
                ))}
              </div>
            </div>
          )
        })}
      </div>
      <p className="font-body text-[10px] mt-2 flex flex-wrap items-center gap-3" style={{ color: INK_3 }}>
        <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: '#8CC2A0' }} /> Event</span>
        <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: '#E3C977' }} /> Time off (Job Board)</span>
      </p>
    </div>
  )
}

function EventModal({ onClose, onSave }) {
  const [title, setTitle] = useState('')
  const [date, setDate] = useState(localDateISO())
  const [allDay, setAllDay] = useState(true)
  const [time, setTime] = useState('')
  const [notes, setNotes] = useState('')
  const save = () => { if (!title.trim() || !date) return; onSave({ id: uid(), title: title.trim(), date, allDay, time: allDay ? '' : time, notes: notes.trim() }) }
  return (
    <div className="fixed inset-0 z-[2100] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(10,20,14,0.5)' }} onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-display text-lg font-semibold" style={{ color: FOREST }}>Add event</h3>
          <button onClick={onClose} className="text-slate-400"><X size={18} /></button>
        </div>
        <label className="block font-body text-[12px] font-semibold mb-1" style={{ color: INK_2 }}>Title</label>
        <input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus className="w-full rounded-lg px-3 py-2.5 text-base mb-3" style={{ border: `1px solid ${HAIR}`, color: INK }} placeholder="e.g. Aerate greens" />
        <div className="flex gap-2 mb-3">
          <div className="flex-1">
            <label className="block font-body text-[12px] font-semibold mb-1" style={{ color: INK_2 }}>Date</label>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full rounded-lg px-3 py-2.5 text-base" style={{ border: `1px solid ${HAIR}`, color: INK }} />
          </div>
          <div className="w-28">
            <label className="block font-body text-[12px] font-semibold mb-1" style={{ color: INK_2 }}>Time</label>
            <input type="time" value={time} disabled={allDay} onChange={(e) => setTime(e.target.value)} className="w-full rounded-lg px-3 py-2.5 text-base disabled:opacity-40" style={{ border: `1px solid ${HAIR}`, color: INK }} />
          </div>
        </div>
        <label className="flex items-center gap-2 mb-3 font-body text-[13px]" style={{ color: INK_2 }}>
          <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> All day
        </label>
        <label className="block font-body text-[12px] font-semibold mb-1" style={{ color: INK_2 }}>Notes</label>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="w-full rounded-lg px-3 py-2.5 text-base mb-4" style={{ border: `1px solid ${HAIR}`, color: INK }} />
        <div className="flex gap-2">
          <button onClick={onClose} className="flex-1 py-2.5 rounded-xl font-body text-sm font-bold" style={{ border: `1px solid ${HAIR}`, color: INK_2 }}>Cancel</button>
          <button onClick={save} disabled={!title.trim()} className="flex-1 py-2.5 rounded-xl font-body text-sm font-bold text-white disabled:opacity-40" style={{ backgroundColor: FOREST }}>Add</button>
        </div>
      </div>
    </div>
  )
}

function SoilTempCard({ soilNow, openWins = [], onPickId }) {
  return (
    <div className="bg-white rounded-2xl border shadow-sm p-4" style={{ borderColor: HAIR }}>
      <div className="flex items-center gap-1.5 mb-1"><Thermometer size={13} style={{ color: '#94A3A0' }} /><p className="font-body text-[10px] font-bold uppercase tracking-wide" style={{ color: INK_3 }}>Soil temp · 2"</p></div>
      <p className="font-display font-bold leading-none" style={{ fontSize: 30, color: FOREST }}>{soilNow != null ? `${Math.round(soilNow)}°` : '—'}</p>
      {openWins.length > 0 ? (
        <button onClick={() => onPickId && onPickId('timing')} className="mt-2 w-full text-left rounded-lg px-3 py-2 font-body text-[12px] font-semibold" style={{ backgroundColor: '#E8F3EC', color: FERN }}>
          {openWins.length} application window{openWins.length !== 1 ? 's' : ''} open: {openWins.map((w) => w.label).join(', ')}
        </button>
      ) : (
        <p className="mt-2 font-body text-[12px]" style={{ color: INK_3 }}>{soilNow != null ? 'No soil-temp windows open right now.' : 'Set your location to track soil temperature.'}</p>
      )}
    </div>
  )
}

function RainTotalsCard({ today = null, week = 0, month = 0, year = 0 }) {
  const monthName = MONTHS[new Date().getMonth()]
  const row = (label, val) => (
    <div className="flex items-baseline justify-between py-1.5 border-b last:border-0" style={{ borderColor: 'rgba(0,0,0,0.05)' }}>
      <span className="font-body text-[12px]" style={{ color: INK_2 }}>{label}</span>
      <span className="font-display text-base font-bold tnum" style={{ color: '#3A6187' }}>{(Number(val) || 0).toFixed(2)}"</span>
    </div>
  )
  const raining = !!today?.raining
  return (
    <div className="bg-white rounded-2xl border shadow-sm p-4" style={{ borderColor: HAIR }}>
      <div className="flex items-center gap-1.5 mb-1.5"><CloudRain size={13} style={{ color: '#94A3A0' }} /><p className="font-body text-[10px] font-bold uppercase tracking-wide" style={{ color: INK_3 }}>Rain totals</p></div>
      {/* Today's live running total — the rain that's actually fallen so far today,
          from 15-minute readings, refreshed every few minutes. */}
      <div className="flex items-baseline justify-between py-2 mb-0.5 px-2.5 -mx-0.5 rounded-lg" style={{ backgroundColor: raining ? '#EAF2F8' : '#F6F8FA' }}>
        <span className="font-body text-[12px] font-semibold flex items-center gap-1.5" style={{ color: INK_2 }}>
          <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: raining ? '#2563EB' : '#9AA7AE', boxShadow: raining ? '0 0 0 3px rgba(37,99,235,0.18)' : 'none' }} />
          Today {raining ? '· raining now' : today ? '· so far' : ''}
        </span>
        <span className="font-display text-lg font-bold tnum" style={{ color: '#2C5B86' }}>{today ? `${(Number(today.todayIn) || 0).toFixed(2)}"` : '—'}</span>
      </div>
      {row('This week (Sun–today)', week)}
      {row(`This month (${monthName} 1–today)`, month)}
      {row('This year (Jan 1–today)', year)}
    </div>
  )
}

function NeedsAttention({ lowStock = [], licAlerts = [], comp = null, unsignedApproved = [], onPickId }) {
  const items = []
  if (unsignedApproved && unsignedApproved.length) items.push({ key: 'unsigned', tone: 'bad', label: `${unsignedApproved.length} approved spray${unsignedApproved.length !== 1 ? 's' : ''} not signed off`, sub: unsignedApproved.slice(0, 3).map((s) => `${s.area || 'spray'} ${fmtDate(s.date)}`).join(', '), cta: 'Sign off', go: () => onPickId('list') })
  lowStock.slice(0, 4).forEach((p) => items.push({ key: 'ls' + p.name, tone: 'bad', label: `${p.name} · ${shortfallText(p)}`, cta: 'Order', go: () => onPickId('chemicals') }))
  if (lowStock.length > 4) items.push({ key: 'lsmore', tone: 'bad', label: `+${lowStock.length - 4} more low on stock`, cta: 'Order', go: () => onPickId('chemicals') })
  licAlerts.forEach((a, i) => items.push({ key: 'lic' + i, tone: a.level === 'expired' ? 'bad' : 'warn', label: `${a.name} — ${a.type} license ${a.label.toLowerCase()}`, cta: 'Update', go: () => onPickId('settings') }))
  if (comp && comp.total) items.push({ key: 'comp', tone: 'warn', label: `${comp.total} compliance record${comp.total !== 1 ? 's' : ''} missing`, sub: [...(comp.productGaps || []).slice(0, 2).map((g) => g.name), ...(comp.peopleGaps || []).slice(0, 1).map((g) => g.name)].filter(Boolean).join(', '), cta: 'Fix', go: () => onPickId('settings') })
  const tone = { bad: '#B23A2E', warn: '#92660D', info: FERN }
  return (
    <div className="bg-white rounded-2xl border shadow-sm p-4" style={{ borderColor: HAIR }}>
      <p className="font-body text-[10px] font-bold uppercase tracking-wide mb-2" style={{ color: INK_3 }}>Needs attention</p>
      {items.length === 0 ? (
        <p className="font-body text-[13px] py-2" style={{ color: FERN }}>All clear — nothing needs you right now.</p>
      ) : (
        <div className="space-y-1.5">
          {items.map((it) => (
            <div key={it.key} className="flex items-center gap-2 rounded-xl px-3 py-2" style={{ backgroundColor: '#F6F5F1' }}>
              <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: tone[it.tone] }} />
              <div className="min-w-0 flex-1">
                <p className="font-body text-[12.5px] font-semibold truncate" style={{ color: INK }}>{it.label}</p>
                {it.sub && <p className="font-body text-[11px] truncate" style={{ color: INK_3 }}>{it.sub}</p>}
              </div>
              {it.cta && <button onClick={it.go} className="font-body text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0" style={{ border: `1px solid ${HAIR}`, color: FOREST }}>{it.cta}</button>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── SPRAY PROGRAM ───────────────────────────────────────────────────────────
const SHEET_PILL = {
  Sprayed: { bg: '#E8F3EC', fg: FERN }, Approved: { bg: '#E8EEF6', fg: '#3A6187' },
  Pending: { bg: '#FEF3DD', fg: '#92660D' }, Planned: { bg: '#F1F5F9', fg: '#64748B' },
}
const sheetStatusLabel = (s) => (sheetApplied(s) ? 'Sprayed' : s.status === 'approved' ? 'Approved' : s.status === 'pending' ? 'Pending' : 'Planned')

function SprayProgramLanding({ clubName, onPickId, onGo, courses = [] }) {
  const [data, setData] = useState(null)
  const [wx, setWx] = useState({ breakdownTemps: [] })
  useEffect(() => {
    let live = true
    ;(async () => {
      const [settings, sheets, fertSheets, products, programs] = await Promise.all([
        db.fetchSettings(),
        db.fetchSheets().catch(() => []),
        db.fetchFertSheets().catch(() => []),
        db.fetchProducts().catch(() => []),
        db.fetchPrograms().catch(() => []),
      ])
      let programApps = []
      if (programs.length) {
        // Current year + every future season (e.g. the 2027 plan) so the spray
        // calendar shows planned sprays for whatever month you page to, not just
        // this year. Each application carries its own planned_date.
        const curYear = new Date().getFullYear()
        const wanted = programs.filter((p) => Number(p.year) >= curYear)
        const useList = wanted.length ? wanted : [programs[0]]
        try { programApps = (await Promise.all(useList.map((p) => db.fetchApplications(p.id).catch(() => [])))).flat() } catch { programApps = [] }
      }
      if (!live) return
      setData({ settings, sheets, fertSheets, products, programApps })
      const loc = settings.location
      if (loc?.lat != null) { try { const bt = await fetchBreakdownTemps(loc.lat, loc.lng); if (live) setWx({ breakdownTemps: bt }) } catch { /* ignore */ } }
    })()
    return () => { live = false }
  }, [])

  if (!data) return <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: CREAM }}><Loader2 className="animate-spin text-slate-300" size={26} /></div>

  const { settings, sheets, fertSheets, products, programApps } = data
  const today = localDateISO()
  const sun = sundayOf(today), sat = addDaysISO(sun, 6)
  const rows = []
  ;(sheets || []).forEach((s) => { if (s.date && s.date >= sun && s.date <= sat) rows.push({ id: s.id, date: s.date, area: s.area || '', products: (s.products || []).map((p) => p.product).filter(Boolean), status: sheetStatusLabel(s), kind: 'spray' }) })
  ;(fertSheets || []).forEach((f) => { if (f.date && f.date >= sun && f.date <= sat) rows.push({ id: f.id, date: f.date, area: f.area || '', products: (f.products || []).map((p) => p.product || p.name).filter(Boolean), status: sheetStatusLabel(f), kind: 'fert' }) })
  // Planned applications from the program covering this week (not yet turned into
  // a sheet), grouped per area + day, shown as status Planned.
  const plannedMap = {}
  ;(programApps || []).forEach((a) => {
    if (!a.plannedDate || a.linkedSheetId || a.plannedDate < sun || a.plannedDate > sat) return
    const key = `${a.plannedDate}|${a.area}`
    ;(plannedMap[key] ||= { id: key, date: a.plannedDate, area: a.area || '', products: [], status: 'Planned', kind: 'planned' })
    if (a.product) plannedMap[key].products.push(a.product)
  })
  Object.values(plannedMap).forEach((r) => rows.push(r))
  rows.sort((a, b) => a.date.localeCompare(b.date) || landTok(a.area).localeCompare(landTok(b.area)))

  const lowStock = (products || []).filter((p) => (Number(p.stock) || 0) < 0 || (p.lowStockThreshold > 0 && (p.stock || 0) <= p.lowStockThreshold))
  const licAlerts = computeLicenseAlerts(settings.applicatorLicenses || {})
  const compGaps = libraryComplianceGaps(products, sheets, settings.applicatorLicenses || {})
  const unsignedApproved = (sheets || []).filter((s) => s.status === 'approved' && !sheetApplied(s) && s.date && s.date <= today)
  const soilNow = currentSoilTemp(wx.breakdownTemps)
  const openWins = soilNow != null ? openWindows(soilNow, soilTrend(wx.breakdownTemps)) : []
  const dowName = (iso) => LAND_DOW[new Date(iso + 'T00:00:00').getDay()]
  // Open a planned (program) row as an editable spray sheet, same as the
  // calendar — gather its program applications and hand them to the spray module.
  const openPlanned = (r) => {
    const items = (programApps || []).filter((a) => a.plannedDate === r.date && (a.area || '') === r.area && !a.linkedSheetId)
    if (items.length && onGo) onGo('spray', 'list', { type: 'fromProgram', items })
    else onPickId('program')
  }

  return (
    <LandingShell clubName={clubName} title="This week's sprays"
      intro={`Both courses · ${landMD(sun)} – ${landMD(sat)} · every spray, any area`}
      right={<button onClick={() => onGo && onGo('spray', 'list', { type: 'new' })} className="font-body text-xs font-bold px-3.5 py-2 rounded-full inline-flex items-center gap-1.5 text-white" style={{ backgroundColor: FOREST }}><Plus size={14} /> New spray sheet</button>}>
      <div className="grid gap-4 lg:grid-cols-3 min-w-0">
        <div className="lg:col-span-2 space-y-4 min-w-0">
          <div className="bg-white rounded-2xl border shadow-sm overflow-hidden" style={{ borderColor: HAIR }}>
            {rows.length === 0 ? (
              <p className="font-body text-[13px] p-6 text-center" style={{ color: INK_3 }}>No sprays or fert sheets dated this week yet.</p>
            ) : (
              <>
                {/* Phones: one tappable card per spray (the 5-column table forced a
                    sideways scroll); tablet/desktop keep the table. */}
                <div className="sm:hidden">
                  {rows.map((r) => {
                    const color = courseColorOf(courses, r.area); const pill = SHEET_PILL[r.status]
                    return (
                      <button key={r.kind + r.id} onClick={() => r.kind === 'spray' ? (onGo && onGo('spray', 'list', { type: 'sheet', id: r.id })) : r.kind === 'fert' ? onPickId('fert') : openPlanned(r)}
                        className="w-full text-left px-3 py-3 border-t first:border-t-0" style={{ borderColor: 'rgba(0,0,0,0.06)', borderLeft: `3px solid ${color}` }}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-body text-[13px] font-semibold" style={{ color: INK }}>{dowName(r.date)} <span className="font-normal" style={{ color: INK_3 }}>{landMD(r.date)}</span></span>
                          <span className="font-body text-[11px] font-bold px-2 py-0.5 rounded-full shrink-0" style={{ backgroundColor: pill.bg, color: pill.fg }}>{r.status}</span>
                        </div>
                        <p className="font-body text-[13px] mt-0.5" style={{ color: INK }}>{r.area}{r.kind === 'fert' ? ' · fert' : ''}</p>
                        <p className="font-body text-[12px] mt-0.5" style={{ color: INK_2 }}>{r.products.join(', ') || '—'}</p>
                      </button>
                    )
                  })}
                </div>
                <table className="w-full border-collapse hidden sm:table">
                  <thead>
                    <tr style={{ backgroundColor: '#F6F5F1' }}>
                      {['Day', 'Course', 'Area', 'Products', 'Status'].map((h) => <th key={h} className="text-left font-body text-[10px] font-bold uppercase tracking-wide px-3 py-2" style={{ color: INK_3 }}>{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => {
                      const color = courseColorOf(courses, r.area); const pill = SHEET_PILL[r.status]
                      return (
                        <tr key={r.kind + r.id} onClick={() => r.kind === 'spray' ? (onGo && onGo('spray', 'list', { type: 'sheet', id: r.id })) : r.kind === 'fert' ? onPickId('fert') : openPlanned(r)} className="cursor-pointer transition hover:bg-black/[0.02] border-t" style={{ borderColor: 'rgba(0,0,0,0.05)', borderLeft: `3px solid ${color}` }}>
                          <td className="px-3 py-2.5 font-body text-[12.5px] font-semibold" style={{ color: INK }}>{dowName(r.date)} <span className="font-normal" style={{ color: INK_3 }}>{landMD(r.date)}</span></td>
                          <td className="px-3 py-2.5"><span className="w-2.5 h-2.5 rounded-full inline-block" style={{ backgroundColor: color }} /></td>
                          <td className="px-3 py-2.5 font-body text-[12.5px]" style={{ color: INK }}>{r.area}{r.kind === 'fert' ? ' · fert' : ''}</td>
                          <td className="px-3 py-2.5 font-body text-[12px]" style={{ color: INK_2 }}>{r.products.join(', ') || '—'}</td>
                          <td className="px-3 py-2.5"><span className="font-body text-[10.5px] font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: pill.bg, color: pill.fg }}>{r.status}</span></td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </>
            )}
          </div>
          <div className="bg-white rounded-2xl border shadow-sm p-4" style={{ borderColor: HAIR }}>
            <p className="font-body text-[10px] font-bold uppercase tracking-wide mb-2" style={{ color: INK_3 }}>Spray calendar · both courses</p>
            <SprayCalendar sheets={sheets} products={products} programApps={programApps} onOpenSheet={(s) => onGo && onGo('spray', 'list', { type: 'sheet', id: s.id })} onCreateFromProgram={(items) => onGo && onGo('spray', 'list', { type: 'fromProgram', items })} />
          </div>
        </div>
        <div className="space-y-4">
          <SprayLowStock lowStock={lowStock} onPickId={onPickId} />
          <SprayAlerts licAlerts={licAlerts} openWins={openWins} comp={compGaps} unsignedApproved={unsignedApproved} onPickId={onPickId} />
        </div>
      </div>
    </LandingShell>
  )
}

function SprayLowStock({ lowStock = [], onPickId }) {
  return (
    <div className="bg-white rounded-2xl border shadow-sm p-4" style={{ borderColor: HAIR }}>
      <p className="font-body text-[10px] font-bold uppercase tracking-wide mb-2" style={{ color: INK_3 }}>Low stock</p>
      {lowStock.length === 0 ? <p className="font-body text-[13px]" style={{ color: FERN }}>Everything's stocked.</p> : (
        <div className="space-y-1.5">
          {lowStock.map((p) => (
            <div key={p.name} className="flex items-center justify-between gap-2 rounded-xl px-3 py-2" style={{ backgroundColor: '#F6F5F1' }}>
              <span className="font-body text-[12.5px] font-semibold truncate" style={{ color: INK }}>{p.name} · <span style={{ color: '#B23A2E', fontWeight: 700 }}>{shortfallText(p)}</span></span>
              <button onClick={() => onPickId('chemicals')} className="font-body text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0" style={{ border: `1px solid ${HAIR}`, color: FOREST }}>Order</button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function SprayAlerts({ licAlerts = [], openWins = [], comp = null, unsignedApproved = [], onPickId }) {
  const items = []
  if (unsignedApproved && unsignedApproved.length) items.push({ key: 'unsigned', bad: true, label: `${unsignedApproved.length} approved spray${unsignedApproved.length !== 1 ? 's' : ''} not signed off`, go: () => onPickId('list') })
  licAlerts.forEach((a, i) => items.push({ key: 'l' + i, label: `${a.name} — ${a.type} license ${a.label.toLowerCase()}`, go: () => onPickId('settings') }))
  openWins.forEach((w, i) => items.push({ key: 'w' + i, label: `Soil-temp window open: ${w.label}`, go: () => onPickId('timing') }))
  if (comp && comp.total) items.push({ key: 'c', label: `${comp.total} compliance record${comp.total !== 1 ? 's' : ''} missing`, go: () => onPickId('settings') })
  return (
    <div className="bg-white rounded-2xl border shadow-sm p-4" style={{ borderColor: HAIR }}>
      <p className="font-body text-[10px] font-bold uppercase tracking-wide mb-2" style={{ color: INK_3 }}>Alerts</p>
      {items.length === 0 ? <p className="font-body text-[13px]" style={{ color: FERN }}>No alerts.</p> : (
        <div className="space-y-1.5">
          {items.map((it) => (
            <button key={it.key} onClick={it.go} className="w-full text-left flex items-center gap-2 rounded-xl px-3 py-2" style={{ backgroundColor: '#F6F5F1' }}>
              <AlertTriangle size={13} className="shrink-0" style={{ color: '#92660D' }} />
              <span className="font-body text-[12.5px] truncate" style={{ color: INK }}>{it.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ── DATA ──────────────────────────────────────────────────────────────────
function DataLanding({ clubName, onPickId, course = '', courses = [] }) {
  const [d, setD] = useState(null)
  useEffect(() => {
    let live = true
    ;(async () => {
      const [settings, speeds, clippings, soilTests] = await Promise.all([
        db.fetchSettings(),
        db.fetchGreensSpeeds().catch(() => []),
        db.fetchClippings().catch(() => []),
        db.fetchSoilTests().catch(() => []),
      ])
      let season = [], forecast = []
      if (settings.location?.lat != null) {
        try { season = await fetchSeasonDaily(settings.location.lat, settings.location.lng) } catch { /* ignore */ }
        try { const data = await fetchWeather(settings.location.lat, settings.location.lng); let fc = dailyFromForecastBlock(data); try { const nbm = await fetchNbmForecast(settings.location.lat, settings.location.lng); fc = overlayForecastTemps(fc, nbm) } catch { /* keep base */ } forecast = fc } catch { /* ignore */ }
      }
      let moist = []
      try {
        const ctx = await cmCourseContext()
        // Match the selected course to a course-map course by first word. Only
        // fall back to the first course when no course is selected — never show
        // one course's moisture under another (e.g. Blue data on the Gold tab).
        const co = (ctx.courses || []).find((c) => landTok(c.name) === landTok(course)) || (course ? null : ctx.courses?.[0])
        if (co) { const greens = await cmFetchGreens(co.id); const rounds = await cmFetchRounds(co.id, greens.map((g) => g.id)); moist = rounds }
      } catch { /* ignore */ }
      if (live) setD({ settings, speeds, clippings, soilTests, season, forecast, moist })
    })()
    return () => { live = false }
  }, [course])

  if (!d) return <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: CREAM }}><Loader2 className="animate-spin text-slate-300" size={26} /></div>

  const inC = (area) => !course || landTok(area) === landTok(course)
  const today = localDateISO()
  const byDateAvg = (rows, dateOf, valOf) => {
    const m = {}
    rows.forEach((r) => { const dt = dateOf(r); const v = Number(valOf(r)); if (dt && !isNaN(v)) (m[dt] ||= []).push(v) })
    return Object.keys(m).sort().map((dt) => ({ date: dt, value: m[dt].reduce((a, b) => a + b, 0) / m[dt].length }))
  }
  // Whole season (Apr–Oct) — the graphs show every reading day, not just recent.
  // Greens speed (daily averages)
  const spdData = byDateAvg((d.speeds || []).filter((s) => inC(s.area) && s.speed != null), (s) => s.date, (s) => s.speed)
  const spdLatest = spdData.length ? spdData[spdData.length - 1].value : null
  // Clipping yields — logged in litres (the page's unit). The headline is the
  // latest reading's volume; the chart is the per-day average.
  const clpRows = (d.clippings || []).filter((c) => inC(c.area) && clipLitres(c) != null)
  const clpData = byDateAvg(clpRows, (c) => c.date, (c) => clipLitres(c))
  const clpLatestRec = clpRows.length ? [...clpRows].sort((a, b) => String(a.date).localeCompare(String(b.date)))[clpRows.length - 1] : null
  const clpLatest = clpLatestRec ? clipLitres(clpLatestRec) : null
  // Moisture (round averages). The headline is the LATEST round (not an average
  // of rounds), captioned with that round's date + time.
  const moistRows = [...(d.moist || [])].filter((r) => r.avg != null).sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt)))
  const moistData = moistRows.map((r) => ({ date: dayInTZ(r.startedAt), value: Number(r.avg) }))
  const moistLatest = moistData.length ? moistData[moistData.length - 1].value : null
  const moistLatestRec = moistRows.length ? moistRows[moistRows.length - 1] : null
  const moistLatestWhen = moistLatestRec?.startedAt
    ? new Date(moistLatestRec.startedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })
    : ''
  // GDD — one shared value (base 50, from Jan 1, season+forecast), as on Weather.
  const gdd = (d.season?.length || d.forecast?.length) ? seasonGddToDate(d.season, d.forecast) : null
  const soilLatest = (d.soilTests || []).filter((t) => inC(t.area)).map((t) => t.date).sort().pop() || null
  const soilLab = soilLatest ? ((d.soilTests || []).find((t) => t.date === soilLatest)?.lab || '') : ''
  const rangeLabel = (data) => (data.length >= 2 ? `${landMD(data[0].date)} – ${landMD(data[data.length - 1].date)}` : data.length === 1 ? landMD(data[0].date) : '')

  return (
    <LandingShell clubName={clubName} title="Data" intro={LANDING_INTRO.data}>
      <div className="grid gap-4 mb-4 grid-cols-1 md:grid-cols-3">
        <DataGraphCard label="Greens moisture & wetting agent" latest={moistLatest != null ? `${moistLatest.toFixed(1)}%` : '—'} sub={moistLatestWhen ? `Latest round · ${moistLatestWhen}` : 'Latest round'} data={moistData} range={rangeLabel(moistData)} color="#3A6187" onClick={() => onPickId('wetting')} />
        <DataGraphCard label="Green speeds" latest={spdLatest != null ? fmtStimp(spdLatest) : '—'} sub="stimp" data={spdData} range={rangeLabel(spdData)} color={FOREST} onClick={() => onPickId('speed')} />
        <DataGraphCard label="Clipping yields" latest={clpLatest != null ? `${Math.round(clpLatest * 10) / 10} L` : '—'} sub="L · latest reading" data={clpData} range={rangeLabel(clpData)} color={FERN} onClick={() => onPickId('clippings')} />
      </div>
      <div className="grid gap-4 grid-cols-1 sm:grid-cols-2" style={{ maxWidth: 680 }}>
        <button onClick={() => onPickId('gdd')} className="text-left bg-white rounded-2xl border p-4 shadow-sm hover:shadow-md transition" style={{ borderColor: HAIR }}>
          <div className="flex items-center gap-1.5 mb-1"><TrendingUp size={13} style={{ color: '#94A3A0' }} /><p className="font-body text-[10px] font-bold uppercase tracking-wide" style={{ color: INK_3 }}>GDD &amp; Growth</p></div>
          <p className="font-display text-2xl font-bold" style={{ color: FOREST }}>{gdd != null ? gdd.toLocaleString() : '—'}</p>
          <p className="font-body text-[11px]" style={{ color: INK_3 }}>GDD to date · base 50°F</p>
        </button>
        <button onClick={() => onPickId('soil')} className="text-left bg-white rounded-2xl border p-4 shadow-sm hover:shadow-md transition" style={{ borderColor: HAIR }}>
          <div className="flex items-center gap-1.5 mb-1"><Sprout size={13} style={{ color: '#94A3A0' }} /><p className="font-body text-[10px] font-bold uppercase tracking-wide" style={{ color: INK_3 }}>Soil Tests</p></div>
          <p className="font-display text-2xl font-bold" style={{ color: FOREST }}>{soilLatest ? landMD(soilLatest) : '—'}</p>
          <p className="font-body text-[11px]" style={{ color: INK_3 }}>{soilLatest ? `latest test${soilLab ? ' · ' + soilLab : ''}` : 'no tests yet'}</p>
        </button>
      </div>
    </LandingShell>
  )
}

// A filled area chart that fills the card width (non-scaling stroke keeps the
// line crisp when the viewBox stretches). Used by the Data graph cards.
function LandAreaChart({ data = [], color = FERN, height = 110 }) {
  const pts = data.map((p) => Number(p.value)).filter((n) => !isNaN(n))
  if (pts.length < 2) return <div className="flex items-center justify-center rounded-lg" style={{ height, backgroundColor: '#FAFAF8' }}><span className="font-body text-[11px]" style={{ color: INK_3 }}>Not enough data yet</span></div>
  const W = 300, H = height, padT = 10, padB = 10
  const min = Math.min(...pts), max = Math.max(...pts), span = (max - min) || 1
  const stepX = W / (pts.length - 1)
  const y = (v) => H - padB - ((v - min) / span) * (H - padT - padB)
  const line = pts.map((v, i) => `${(i * stepX).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" style={{ display: 'block' }}>
      <polygon points={`0,${H} ${line} ${W},${H}`} fill={color} opacity="0.12" />
      <polyline points={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <circle cx={W} cy={y(pts[pts.length - 1])} r="3" fill={color} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

function DataGraphCard({ label, latest, sub, data = [], range, color, onClick }) {
  return (
    <button onClick={onClick} className="text-left bg-white rounded-2xl border p-5 shadow-sm hover:shadow-md transition flex flex-col" style={{ borderColor: HAIR }}>
      <div className="flex items-start justify-between gap-2">
        <p className="font-body text-[10px] font-bold uppercase tracking-wide" style={{ color: INK_3 }}>{label}</p>
        <span className="font-body text-[11px] font-bold inline-flex items-center gap-1 shrink-0" style={{ color: FOREST }}>Open <ChevronRight size={12} /></span>
      </div>
      <p className="font-display text-4xl font-bold leading-none mt-2" style={{ color: FOREST }}>{latest}</p>
      <p className="font-body text-[11px] mt-1" style={{ color: INK_3 }}>{sub}</p>
      <div className="mt-4"><LandAreaChart data={data} color={color} height={110} /></div>
      {range && <p className="font-body text-[10px] mt-1.5 text-right" style={{ color: INK_3 }}>{range}</p>}
    </button>
  )
}

// ── IRRIGATION ──────────────────────────────────────────────────────────────
function IrrigationLanding({ clubName, onPickId, course = '', courses = [] }) {
  const [d, setD] = useState(null)
  useEffect(() => {
    let live = true
    ;(async () => {
      const today = localDateISO()
      const out = { et: [], rainTom: null, greens: [], plan: null, heads: null, pipes: null, partsLow: null }
      const settings = await db.fetchSettings().catch(() => ({}))
      if (settings.location?.lat != null) {
        try {
          const data = await fetchWeather(settings.location.lat, settings.location.lng)
          out.et = dailyFromHourly(data)
          let fc = dailyFromForecastBlock(data)
          try { const nbm = await fetchNbmForecast(settings.location.lat, settings.location.lng); fc = overlayForecastTemps(fc, nbm) } catch { /* keep base */ }
          out.rainTom = fc.find((x) => x.date === addDaysISO(today, 1)) || null
        } catch { /* ignore */ }
      }
      try {
        const ctx = await cmCourseContext()
        // Match the selected course to a course-map course by first word. Only
        // fall back to the first course when no course is selected — never show
        // one course's moisture under another (e.g. Blue data on the Gold tab).
        const co = (ctx.courses || []).find((c) => landTok(c.name) === landTok(course)) || (course ? null : ctx.courses?.[0])
        if (co) {
          const greens = await cmFetchGreens(co.id)
          const [rounds, targets, plan] = await Promise.all([
            cmFetchRounds(co.id, greens.map((g) => g.id)).catch(() => []),
            cmFetchTargets(co.id).catch(() => []),
            cmFetchWateringPlan(co.id, today).catch(() => null),
          ])
          const tgt = cmResolveTarget(targets, today)
          const latestByGreen = {}
          ;[...rounds].sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt))).forEach((r) => { latestByGreen[r.areaId] = r })
          out.greens = greens.map((g) => { const r = latestByGreen[g.id]; return { name: g.name, hole: g.hole, avg: r?.avg != null ? Math.round(Number(r.avg) * 10) / 10 : null, date: r?.startedAt ? dayInTZ(r.startedAt) : null } })
          out.target = tgt
          out.plan = plan
        }
      } catch { /* ignore */ }
      try { const feats = await db.fetchIrrigation(); out.heads = feats.filter((f) => f.kind === 'head').length } catch { /* ignore */ }
      try { const res = await fetch('/api/course-pipes', { cache: 'no-store' }); if (res.ok) { const j = await res.json(); out.pipes = j?.lines?.length ?? null } } catch { /* ignore */ }
      try { const parts = await db.fetchParts(); out.partsLow = parts.filter((p) => p.lowStock > 0 && p.stock <= p.lowStock).length } catch { /* ignore */ }
      if (live) setD(out)
    })()
    return () => { live = false }
  }, [course])

  if (!d) return <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: CREAM }}><Loader2 className="animate-spin text-slate-300" size={26} /></div>

  const today = localDateISO()
  const etToday = d.et.find((x) => x.date === today)?.et
  const etTom = d.et.find((x) => x.date === addDaysISO(today, 1))?.et
  const rainTom = d.rainTom?.precip != null ? Number(d.rainTom.precip) : null
  const skip = rainTom != null && rainTom >= 0.25
  const tgt = d.target
  const staleCutoff = addDaysISO(today, -3) // a reading older than 3 days is stale
  const greensWithData = (d.greens || []).filter((g) => g.avg != null)
  const isFresh = (g) => g.date && g.date >= staleCutoff
  const bucket = (avg) => { if (!tgt) return 'none'; if (avg < tgt.vwcLo) return 'below'; if (avg > tgt.vwcHi) return 'above'; return 'in' }
  const counts = { below: 0, in: 0, above: 0 }
  greensWithData.filter(isFresh).forEach((g) => { const b = bucket(g.avg); if (counts[b] != null) counts[b]++ })
  const staleCount = greensWithData.filter((g) => !isFresh(g)).length
  const chipColor = { below: { bg: '#E8EEF6', fg: '#3A6187' }, in: { bg: '#E8F3EC', fg: FERN }, above: { bg: '#FBEAE6', fg: '#B23A2E' }, none: { bg: '#F1F5F9', fg: '#64748B' } }
  const planApproved = d.plan && (d.plan.approved || d.plan.approvedAt)

  return (
    <LandingShell clubName={clubName} title="Irrigation" intro={LANDING_INTRO.irrigation}>
      <div className="grid gap-4 lg:grid-cols-3 min-w-0">
        <div className="lg:col-span-2 space-y-4 min-w-0">
          <div className="grid grid-cols-3 gap-3">
            <ETTile label="ET today" value={etToday != null ? `${(Math.round(etToday * 100) / 100).toFixed(2)}"` : '—'} />
            <ETTile label="ET tomorrow" value={etTom != null ? `${(Math.round(etTom * 100) / 100).toFixed(2)}"` : '—'} />
            <ETTile label="Rain tomorrow" value={rainTom != null ? `${rainTom.toFixed(2)}"` : '—'} note={skip ? 'consider skipping tonight' : ''} />
          </div>
          <div className="bg-white rounded-2xl border shadow-sm p-4" style={{ borderColor: HAIR }}>
            <div className="flex items-center justify-between mb-2">
              <p className="font-body text-[10px] font-bold uppercase tracking-wide" style={{ color: INK_3 }}>Live moisture · greens{tgt ? ` · target ${tgt.aim}%` : ''}</p>
              <div className="flex gap-1.5">
                <button onClick={() => onPickId('greenstoday')} className="font-body text-[11px] font-bold px-2.5 py-1 rounded-full" style={{ border: `1px solid ${HAIR}`, color: FOREST }}>+ Add readings</button>
                <button onClick={() => onPickId('greenstoday')} className="font-body text-[11px] font-bold px-2.5 py-1 rounded-full inline-flex items-center gap-1" style={{ border: `1px solid ${HAIR}`, color: FOREST }}>Greens Today <ChevronRight size={11} /></button>
              </div>
            </div>
            {greensWithData.length === 0 ? (
              <p className="font-body text-[12px] py-2" style={{ color: INK_3 }}>No readings yet. Add readings in Greens Today to see each green here.</p>
            ) : (
              <>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {[...greensWithData].sort((a, b) => (a.hole || 0) - (b.hole || 0)).map((g, i) => {
                    const fresh = isFresh(g)
                    const c = fresh ? chipColor[bucket(g.avg)] : { bg: '#F1F3F4', fg: '#94A3A0' }
                    return <span key={i} className="font-body text-[11px] font-bold px-2 py-1 rounded-lg" style={{ backgroundColor: c.bg, color: c.fg }} title={g.name}>{g.hole || g.name} · {g.avg}% · {fresh ? landMD(g.date) : `last read ${g.date ? landMD(g.date) : '—'}`}</span>
                  })}
                </div>
                <p className="font-body text-[11.5px]" style={{ color: INK_2 }}>{counts.below} below · {counts.in} in range · {counts.above} above{staleCount ? ` · ${staleCount} stale` : ''}</p>
              </>
            )}
          </div>
          <div className="rounded-2xl px-4 py-3 flex items-center justify-between gap-2" style={{ backgroundColor: planApproved ? '#E8F3EC' : '#FEF3DD' }}>
            <span className="font-body text-[12.5px] font-semibold" style={{ color: planApproved ? FERN : '#92660D' }}>Tonight's plan: {planApproved ? 'approved' : 'not approved yet'}</span>
            <button onClick={() => onPickId('greenstoday')} className="font-body text-[11px] font-bold px-3 py-1.5 rounded-full inline-flex items-center gap-1 bg-white" style={{ color: FOREST, border: `1px solid ${HAIR}` }}>Set tonight's water <ChevronRight size={11} /></button>
          </div>
        </div>
        <div className="space-y-4">
          <button onClick={() => onPickId('irrmap')} className="w-full text-left bg-white rounded-2xl border p-4 shadow-sm hover:shadow-md transition" style={{ borderColor: HAIR }}>
            <div className="flex items-center gap-1.5 mb-1"><MapPin size={13} style={{ color: '#94A3A0' }} /><p className="font-body text-[10px] font-bold uppercase tracking-wide" style={{ color: INK_3 }}>Irrigation Map</p></div>
            <p className="font-display text-2xl font-bold" style={{ color: FOREST }}>{d.heads != null ? d.heads.toLocaleString() : '—'} <span className="text-sm font-semibold" style={{ color: INK_3 }}>heads</span></p>
            {d.pipes ? <p className="font-body text-[11px]" style={{ color: INK_3 }}>{d.pipes.toLocaleString()} pipe segments mapped</p> : <p className="font-body text-[11px]" style={{ color: INK_3 }}>open the map ›</p>}
          </button>
          <button onClick={() => onPickId('parts')} className="w-full text-left bg-white rounded-2xl border p-4 shadow-sm hover:shadow-md transition" style={{ borderColor: HAIR }}>
            <div className="flex items-center gap-1.5 mb-1"><Package size={13} style={{ color: '#94A3A0' }} /><p className="font-body text-[10px] font-bold uppercase tracking-wide" style={{ color: INK_3 }}>Parts</p></div>
            <p className="font-display text-2xl font-bold" style={{ color: d.partsLow ? '#B23A2E' : FOREST }}>{d.partsLow != null ? d.partsLow : '—'} <span className="text-sm font-semibold" style={{ color: INK_3 }}>low</span></p>
            <p className="font-body text-[11px]" style={{ color: INK_3 }}>parts stockroom</p>
          </button>
        </div>
      </div>
    </LandingShell>
  )
}

function ETTile({ label, value, note }) {
  return (
    <div className="bg-white rounded-2xl border shadow-sm p-3" style={{ borderColor: HAIR }}>
      <p className="font-body text-[10px] font-bold uppercase tracking-wide mb-1" style={{ color: INK_3 }}>{label}</p>
      <p className="font-display text-xl font-bold" style={{ color: '#3A6187' }}>{value}</p>
      {note && <p className="font-body text-[10.5px] font-semibold mt-0.5" style={{ color: '#92660D' }}>{note}</p>}
    </div>
  )
}

// ── MECHANICAL ──────────────────────────────────────────────────────────────
const HOC_SURFACES = ['Greens', 'Tees', 'Approaches', 'Fairways', 'Rough']
function MechanicalLanding({ clubName, onPickId, course = '' }) {
  const [areas, setAreas] = useState(null)
  useEffect(() => { let live = true; (async () => { try { const s = await db.fetchSettings(); if (live) setAreas(s.areas || {}) } catch { if (live) setAreas({}) } })(); return () => { live = false } }, [])
  if (!areas) return <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: CREAM }}><Loader2 className="animate-spin text-slate-300" size={26} /></div>
  const hocFor = (surface) => {
    const key = Object.keys(areas).find((k) => (!course || landTok(k) === landTok(course)) && new RegExp(surface.replace(/s$/, ''), 'i').test(k) && areas[k]?.hoc)
    return key ? String(areas[key].hoc).replace(/\s*in$/i, '') : null
  }
  return (
    <LandingShell clubName={clubName} title="Mechanical" intro={LANDING_INTRO.mechanical}>
      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(180px,1fr))' }}>
        {HOC_SURFACES.map((s) => {
          const h = hocFor(s)
          return (
            <button key={s} onClick={() => onPickId('hoc')} className="text-left bg-white rounded-2xl border p-4 shadow-sm hover:shadow-md transition" style={{ borderColor: HAIR }}>
              <p className="font-body text-[10px] font-bold uppercase tracking-wide mb-1" style={{ color: INK_3 }}>{s}</p>
              <p className="font-display text-2xl font-bold" style={{ color: h ? FOREST : INK_3 }}>{h || '—'}{h && <span className="text-sm font-semibold" style={{ color: INK_3 }}> in</span>}</p>
              {!h && <p className="font-body text-[11px] mt-0.5" style={{ color: INK_3 }}>Set in Height of Cut</p>}
            </button>
          )
        })}
      </div>
    </LandingShell>
  )
}

// ── RESOURCES ─────────────────────────────────────────────────────────────
function ResourcesLanding({ clubName, onPickId, pages = [] }) {
  const [d, setD] = useState(null)
  useEffect(() => {
    let live = true
    ;(async () => {
      const [settings, sheets, products] = await Promise.all([db.fetchSettings(), db.fetchSheets().catch(() => []), db.fetchProducts().catch(() => [])])
      let bt = []
      if (settings.location?.lat != null) { try { bt = await fetchBreakdownTemps(settings.location.lat, settings.location.lng) } catch { /* ignore */ } }
      if (live) setD({ settings, sheets, products, bt })
    })()
    return () => { live = false }
  }, [])

  const items = []
  if (d) {
    const soilNow = currentSoilTemp(d.bt)
    const openWins = soilNow != null ? openWindows(soilNow, soilTrend(d.bt)) : []
    if (openWins.length) items.push({ key: 'soil', label: 'Soil temp', text: `${openWins.map((w) => w.label).join(', ')} window${openWins.length !== 1 ? 's' : ''} open${soilNow != null ? ` · ${Math.round(soilNow)}°F at 2"` : ''}`, go: () => onPickId('timing') })
    else if (soilNow != null) items.push({ key: 'soil', label: 'Soil temp', text: `${Math.round(soilNow)}°F at 2" — no application windows open`, go: () => onPickId('timing') })
    // Rotation: same MOA group N times in a row on one area (N = 3), from approved sprays.
    const N = 3
    const groupOf = {}; (d.products || []).forEach((p) => { groupOf[p.name] = (p.moaGroup || '').trim() })
    const byArea = {}
    ;(d.sheets || []).filter((s) => sheetApplied(s) && s.area && s.date).sort((a, b) => a.date.localeCompare(b.date)).forEach((s) => {
      const groups = [...new Set((s.products || []).map((p) => groupOf[p.product]).filter(Boolean))]
      ;(byArea[s.area] ||= []).push(...groups.map((g) => ({ g, date: s.date })))
    })
    const rotFlags = []
    Object.entries(byArea).forEach(([area, seq]) => {
      let run = 1
      for (let i = 1; i < seq.length; i++) { if (seq[i].g && seq[i].g === seq[i - 1].g) { run++; if (run >= N) { rotFlags.push({ area, g: seq[i].g }); break } } else run = 1 }
    })
    if (rotFlags.length) items.push({ key: 'rot', label: 'Rotation', text: rotFlags.map((r) => `${r.area}: MOA ${r.g} ${N}×+ in a row`).join(' · '), go: () => onPickId('chemguide') })
    else items.push({ key: 'rot', label: 'Rotation', text: 'No mode-of-action runs flagged in recent sprays.', go: () => onPickId('chemguide') })
    // Yearly max — this calendar year's total as a % of the product's label
    // yearly maximum (set per product in the Chemical Library).
    const withMax = (d.products || []).filter((p) => Number(p.labelYearlyMax) > 0)
    if (withMax.length) {
      const yr = String(new Date().getFullYear())
      const yearSheets = (d.sheets || []).filter((s) => s.date && s.date.startsWith(yr))
      const usageList = productUsage(yearSheets, d.products, d.settings.areas || {})
      const usage = {}; usageList.forEach((u) => { usage[u.name] = u })
      const flags = withMax.map((p) => { const used = usage[p.name]?.total || 0; const pct = Math.round((used / Number(p.labelYearlyMax)) * 100); return { name: p.name, pct } }).filter((x) => x.pct >= 60).sort((a, b) => b.pct - a.pct)
      if (flags.length) items.push({ key: 'max', label: 'Yearly max', text: flags.map((f) => `${f.name} at ${f.pct}% of label max`).join(' · '), go: () => onPickId('chemicals') })
    } else {
      items.push({ key: 'max', label: 'Yearly max', text: 'Add a label yearly-max to products in the Chemical Library to track this.', go: () => onPickId('chemicals') })
    }
  }

  return (
    <LandingShell clubName={clubName} title="Resources" intro={LANDING_INTRO.resources}>
      <div className="bg-white rounded-2xl border shadow-sm p-4 mb-4" style={{ borderColor: HAIR }}>
        <p className="font-body text-[10px] font-bold uppercase tracking-wide mb-2" style={{ color: INK_3 }}>From the reference guide this week</p>
        {!d ? <p className="font-body text-[12px]" style={{ color: INK_3 }}>Loading…</p> : items.length === 0 ? <p className="font-body text-[13px]" style={{ color: INK_3 }}>Nothing to flag this week.</p> : (
          <div className="space-y-1.5">
            {items.map((it) => (
              <button key={it.key} onClick={it.go} className="w-full text-left flex items-start gap-2 rounded-xl px-3 py-2" style={{ backgroundColor: '#F6F5F1' }}>
                <span className="font-body text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full shrink-0 mt-0.5" style={{ backgroundColor: '#EDEAE1', color: '#886717' }}>{it.label}</span>
                <span className="font-body text-[12.5px] flex-1" style={{ color: INK }}>{it.text}</span>
                <ChevronRight size={14} className="shrink-0 mt-0.5" style={{ color: INK_3 }} />
              </button>
            ))}
          </div>
        )}
      </div>
      <LandingCardGrid pages={pages} onPickId={onPickId} />
    </LandingShell>
  )
}

// ── IRRIGATION MODULE ─────────────────────────────────────────────────────
// The irrigation map plus its parts stockroom, behind a small Map / Parts toggle.
function IrrigationModule({ user, manage, nav, hideChrome }) {
  const [view, setView] = useState(nav?.route || 'map')
  useEffect(() => { if (nav?.route) setView(nav.route) }, [nav])
  return (
    <div>
      {!hideChrome && (
        <div style={{ backgroundColor: '#F4F6F4', borderBottom: '1px solid rgba(0,0,0,0.06)' }}>
          <div className={`${PAGE} py-2 flex gap-2`}>
            {[['map', 'Map', MapPin], ['parts', 'Parts', Package]].map(([k, label, Icon]) => (
              <button key={k} onClick={() => setView(k)} className="font-body text-xs font-bold px-3.5 py-1.5 rounded-full flex items-center gap-1.5 transition" style={view === k ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>
                <Icon size={13} /> {label}
              </button>
            ))}
          </div>
        </div>
      )}
      {view === 'map' ? <CourseMap user={user} manage={manage} /> : <IrrigationParts manage={manage} />}
    </div>
  )
}

// ── SPRAY OPS MODULE ──────────────────────────────────────────────────────
function SprayOpsModule({ user, nav, hideChrome, homeMode, course = '' }) {
  const manage = canManage(user.role)
  const [route, setRoute] = useState(nav?.route || (canManage(user.role) ? 'dashboard' : 'tospray'))
  // Re-sync the internal route when the sidebar picks a Spray-Ops screen.
  useEffect(() => { if (nav?.route) setRoute(nav.route) }, [nav])
  const [sheets, setSheets] = useState([])
  const [products, setProducts] = useState([])
  const [fertSheets, setFertSheets] = useState([])
  const [activeSheet, setActiveSheet] = useState(null)
  // Remember which list a sheet was opened from, so "Back" returns there
  // instead of always dropping to the dashboard.
  const [sheetOrigin, setSheetOrigin] = useState(null)
  const openSheet = (s) => { setSheetOrigin((r) => (route === 'view' || route === 'edit' ? r : route)); setActiveSheet(s); setRoute('view') }
  const backFromSheet = () => setRoute(sheetOrigin || (manage ? 'list' : 'tospray'))
  // Global search can deep-open a specific sheet — open it once the sheets load.
  // Guarded so a later data refresh doesn't yank the user back to that sheet.
  const focusHandled = useRef(null)
  useEffect(() => {
    const f = nav?.focus
    if (f?.type === 'sheet' && sheets.length && focusHandled.current !== `${nav.seq}:${f.id}`) {
      const s = sheets.find((x) => x.id === f.id)
      if (s) { setActiveSheet(s); setRoute('view'); focusHandled.current = `${nav.seq}:${f.id}` }
    }
  }, [nav, sheets]) // eslint-disable-line react-hooks/exhaustive-deps
  const [deliveries, setDeliveries] = useState([])
  const [stockDeliveries, setStockDeliveries] = useState([]) // rich receiving records
  const [stockAdjustments, setStockAdjustments] = useState([]) // manual corrections
  const [invCounts, setInvCounts] = useState([]) // physical count log (movement trail)
  const [programApps, setProgramApps] = useState([]) // applications of the current program
  const [areas, setAreas] = useState({})
  const [operators, setOperators] = useState([])
  const [directors, setDirectors] = useState([])
  const [targets, setTargets] = useState([])
  const [sheetTypes, setSheetTypes] = useState([])
  const [courseInfo, setCourseInfo] = useState({ clubName: 'Congressional Country Club', deptName: 'Golf Maintenance' })
  const [location, setLocation] = useState({ address: '', lat: null, lng: null, timezone: 'America/New_York' })
  const [grassTypes, setGrassTypes] = useState([])
  const [soilTypes, setSoilTypes] = useState([])
  const [applicatorLicenses, setApplicatorLicenses] = useState({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState(null)
  const [dismissLic, setDismissLic] = useState(false)
  const [onboardDismissed, setOnboardDismissed] = useState(false)
  const [pendingDelete, setPendingDelete] = useState(null) // sheet awaiting a delayed delete (undo window)
  const deleteTimerRef = useRef(null)

  const showToast = (msg) => {
    setToast(msg)
    setTimeout(() => setToast(null), 2600)
  }

  useEffect(() => {
    loadAll()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function loadAll() {
    setLoading(true)
    try {
      const [s, p, d, settings, progs, ferts, sd, sa, ic] = await Promise.all([
        db.fetchSheets(),
        db.fetchProducts(),
        db.fetchDeliveries(),
        db.fetchSettings(),
        db.fetchPrograms(),
        db.fetchFertSheets().catch(() => []),
        db.fetchStockDeliveries().catch(() => []),
        db.fetchStockAdjustments().catch(() => []),
        db.fetchInventoryCounts().catch(() => []),
      ])
      setSheets(s)
      setProducts(p)
      setFertSheets(ferts || [])
      setDeliveries(d)
      setStockDeliveries(sd || [])
      setStockAdjustments(sa || [])
      setInvCounts(ic || [])
      setAreas(settings.areas)
      setOperators(settings.operators)
      setDirectors(settings.directors)
      setTargets(settings.targets)
      setSheetTypes(settings.sheetTypes)
      setCourseInfo(settings.courseInfo)
      setLocation(settings.location)
      setGrassTypes(settings.grassTypes || [])
      setSoilTypes(settings.soilTypes || [])
      setApplicatorLicenses(settings.applicatorLicenses || {})
      // Load the current year's program AND any future seasons (e.g. the 2027
      // plan) so the spray calendar shows planned sprays for whatever month you
      // page to — not just the current year. Every application carries its own
      // planned_date, so Home and "next 7 days" stay date-filtered and only show
      // what's actually due now; the future seasons only surface when you
      // navigate the calendar to them.
      if (progs.length > 0) {
        const thisYearNum = new Date().getFullYear()
        const wanted = progs.filter((p) => Number(p.year) >= thisYearNum)
        const useList = wanted.length ? wanted : [progs[0]]
        const loaded = await Promise.all(useList.map((p) => db.fetchApplications(p.id).catch(() => [])))
        setProgramApps(loaded.flat())
      } else {
        setProgramApps([])
      }
      // One-time, idempotent cleanup of the product library (trim stray spaces
      // in names, normalize areaRates keys, drop rates for retired areas). Safe
      // to run on every manager load — after the first pass it finds nothing to
      // change and writes nothing. Fire-and-forget; refresh only if it changed.
      if (typeof window !== 'undefined' && !window.__grdHealed) {
        window.__grdHealed = true
        db.healProductData(Object.keys(settings.areas || {}))
          .then((res) => { if (res && (res.renamed || res.cleaned)) db.fetchProducts().then(setProducts).catch(() => {}) })
          .catch(() => {})
      }
    } catch (e) {
      console.error('Failed to load data', e)
      showToast('Could not load data — check your connection')
    }
    setLoading(false)
  }

  async function saveSettings(patch) {
    // Fast path: a course_info-only save (the common "overlay one key onto the
    // whole blob" pattern) is sent to the server as a MERGE of just the changed
    // keys, so two screens saving different keys never clobber each other. We
    // fall back to the whole-object write below when a key was removed (a merge
    // can't delete keys) or another settings section changes in the same save.
    const otherKeys = Object.keys(patch).filter((k) => k !== 'courseInfo')
    if (patch.courseInfo && otherKeys.length === 0) {
      const next = patch.courseInfo
      const cur = courseInfo || {}
      const removedKey = Object.keys(cur).some((k) => !(k in next))
      if (!removedKey) {
        const delta = {}
        for (const k of Object.keys(next)) {
          if (JSON.stringify(next[k]) !== JSON.stringify(cur[k])) delta[k] = next[k]
        }
        setCourseInfo(next) // optimistic
        if (Object.keys(delta).length === 0) return
        await patchCourseInfo(delta)
        return
      }
    }
    // Update local state immediately for a responsive feel.
    if (patch.areas) setAreas(patch.areas)
    if (patch.operators) setOperators(patch.operators)
    if (patch.directors) setDirectors(patch.directors)
    if (patch.targets) setTargets(patch.targets)
    if (patch.sheetTypes) setSheetTypes(patch.sheetTypes)
    if (patch.courseInfo) setCourseInfo(patch.courseInfo)
    if (patch.location) setLocation(patch.location)
    if (patch.grassTypes) setGrassTypes(patch.grassTypes)
    if (patch.soilTypes) setSoilTypes(patch.soilTypes)
    if (patch.applicatorLicenses) setApplicatorLicenses(patch.applicatorLicenses)
    try {
      await db.saveSettings(patch)
    } catch (e) {
      console.error(e)
      showToast('Could not save settings')
      throw e // rethrow so callers only show success after the write resolves
    }
  }

  // Merge-save one or more single keys of course_info on the server (so two
  // screens saving different keys never clobber each other's whole blob). Local
  // state is set from the authoritative merged result the server returns.
  async function patchCourseInfo(patch) {
    try {
      const merged = await db.patchCourseInfo(patch)
      setCourseInfo(merged)
      return merged
    } catch (e) {
      console.error(e)
      showToast(e?.message || 'Could not save settings')
      throw e
    }
  }

  async function saveProduct(product) {
    setProducts((prev) => {
      const exists = prev.some((p) => p.name === product.name)
      return exists ? prev.map((p) => (p.name === product.name ? product : p)) : [...prev, product]
    })
    try {
      await db.upsertProduct(product)
    } catch (e) {
      console.error(e)
      showToast('Could not save product')
    }
  }

  async function removeProduct(name) {
    setProducts((prev) => prev.filter((p) => p.name !== name))
    try {
      await db.deleteProduct(name)
    } catch (e) {
      console.error(e)
      showToast('Could not delete product')
    }
  }

  // Merge a near-duplicate product into the kept one: repoint all history, fold
  // the records together, drop the duplicate. Returns a summary or throws.
  async function mergeProductsHandler(keepName, dropName) {
    const summary = await db.mergeProducts(keepName, dropName)
    // Refresh everything the merge touched from the server.
    const [prods, shts] = await Promise.all([db.fetchProducts(), db.fetchSheets()])
    setProducts(prods)
    setSheets(shts)
    const bits = []
    if (summary.sheets) bits.push(`${summary.sheets} spray sheet${summary.sheets === 1 ? '' : 's'}`)
    if (summary.fertSheets) bits.push(`${summary.fertSheets} fert sheet${summary.fertSheets === 1 ? '' : 's'}`)
    if (summary.applications) bits.push(`${summary.applications} planned application${summary.applications === 1 ? '' : 's'}`)
    showToast(`Merged “${dropName}” into “${keepName}”${bits.length ? ` · moved ${bits.join(', ')}` : ''}`)
    return summary
  }

  async function importHistory(sheets) {
    const n = await db.bulkInsertSheets(sheets)
    setSheets(await db.fetchSheets())
    showToast(`Imported ${n} historical spray${n !== 1 ? 's' : ''}`)
  }

  // Actually remove the row from the database (called after the undo window).
  function commitDelete(sheet) {
    // If this sheet had pulled stock (it was marked sprayed), give it back so
    // deleting a sprayed sheet doesn't silently lose inventory.
    if (sheet.stockDeducted) {
      const area = withSheetSetup(resolveArea(areas, sheet.area) || {}, sheet)
      deductStock(sheetDeductions(sheet, area).map((d) => ({ ...d, total: -d.total }))).catch(() => {})
    }
    db.deleteSheet(sheet.id).catch((e) => {
      console.error(e)
      showToast('Could not delete — check your connection')
      setSheets((prev) => (prev.some((s) => s.id === sheet.id) ? prev : [...prev, sheet]))
    })
  }

  // Delete a sheet with a short UNDO window: it disappears immediately, but the
  // database delete is held for a few seconds so it can be brought right back.
  function removeSheet(sheet) {
    // If another delete is still pending, commit it now before starting a new one.
    if (deleteTimerRef.current) { clearTimeout(deleteTimerRef.current); deleteTimerRef.current = null; if (pendingDelete) commitDelete(pendingDelete) }
    setSheets((prev) => prev.filter((s) => s.id !== sheet.id))
    if (activeSheet?.id === sheet.id) { setActiveSheet(null); setRoute('list') }
    setPendingDelete(sheet)
    deleteTimerRef.current = setTimeout(() => { commitDelete(sheet); setPendingDelete(null); deleteTimerRef.current = null }, 6000)
  }

  // Bring a just-deleted sheet back (within the undo window).
  function undoDelete() {
    if (deleteTimerRef.current) { clearTimeout(deleteTimerRef.current); deleteTimerRef.current = null }
    if (pendingDelete) {
      const sheet = pendingDelete
      setSheets((prev) => (prev.some((s) => s.id === sheet.id) ? prev : [...prev, sheet]))
      setPendingDelete(null)
      showToast('Spray sheet restored')
    }
  }

  async function reloadProducts() {
    try {
      setProducts(await db.fetchProducts())
    } catch (e) {
      console.error(e)
    }
  }

  async function importProductsFromSheet(partials) {
    const { added, updated } = await db.importProducts(partials)
    await reloadProducts()
    showToast(`Imported: ${added} new, ${updated} updated`)
    return { added, updated }
  }

  async function addDelivery(delivery) {
    try {
      await db.addDelivery(delivery)
      // Bump stock on the product, converting the delivered unit into the
      // product's base stock unit first.
      const prod = products.find((p) => p.name === delivery.product)
      if (prod) {
        const qty = Number(delivery.qty)
        const converted = (delivery.unit === 'oz' || delivery.unit === 'fl oz')
          ? ozToStockUnit(qty, prod)
          : convertUnits(qty, delivery.unit, prod.unit)
        const updated = { ...prod, stock: Math.round(((prod.stock || 0) + converted) * 1000) / 1000 }
        await saveProduct(updated)
      }
      const fresh = await db.fetchDeliveries()
      setDeliveries(fresh)
      showToast(`${delivery.qty} ${delivery.unit} of ${delivery.product} added to stock`)
    } catch (e) {
      console.error(e)
      showToast('Could not log delivery')
    }
  }

  // Rich "Receive delivery": persist the receiving record (date, vendor,
  // invoice #, lines) AND add each line's oz to the matching product's stock,
  // converting oz into the product's own base unit first. Cost rides along on
  // the record for ordering/reporting only — it never feeds Finance.
  async function receiveStockDelivery(delivery) {
    try {
      const saved = await db.addStockDelivery(delivery)
      // Fold every line into stock, summing per product first so one product on
      // two lines is a single save.
      const byProduct = {}
      for (const l of delivery.lines || []) {
        if (!l.product) continue
        const oz = Number(l.oz) || 0
        if (!oz) continue
        byProduct[l.product] = (byProduct[l.product] || 0) + oz
      }
      let next = [...products]
      for (const [name, oz] of Object.entries(byProduct)) {
        const prod = next.find((p) => p.name === name)
        if (!prod) continue
        const converted = ozToStockUnit(oz, prod)
        const updated = { ...prod, stock: Math.round(((prod.stock || 0) + converted) * 1000) / 1000 }
        next = next.map((p) => (p.name === name ? updated : p))
        try { await db.upsertProduct(updated) } catch (e) { console.error('Stock update failed', e) }
      }
      setProducts(next)
      setStockDeliveries((prev) => [saved, ...prev])
      const lineCount = (delivery.lines || []).filter((l) => l.product && Number(l.oz)).length
      showToast(`Delivery received — ${lineCount} product${lineCount !== 1 ? 's' : ''} added to stock`)
      return saved
    } catch (e) {
      console.error(e)
      showToast('Could not save delivery')
      return null
    }
  }

  async function deleteStockDelivery(deliv) {
    try {
      await db.deleteStockDelivery(deliv.id)
      // Reverse the stock that this delivery added, per product.
      const byProduct = {}
      for (const l of deliv.lines || []) {
        if (!l.product) continue
        const oz = Number(l.oz) || 0
        if (!oz) continue
        byProduct[l.product] = (byProduct[l.product] || 0) + oz
      }
      let next = [...products]
      for (const [name, oz] of Object.entries(byProduct)) {
        const prod = next.find((p) => p.name === name)
        if (!prod) continue
        const converted = ozToStockUnit(oz, prod)
        const updated = { ...prod, stock: Math.round(((prod.stock || 0) - converted) * 1000) / 1000 }
        next = next.map((p) => (p.name === name ? updated : p))
        try { await db.upsertProduct(updated) } catch (e) { console.error('Stock update failed', e) }
      }
      setProducts(next)
      setStockDeliveries((prev) => prev.filter((d) => d.id !== deliv.id))
      showToast('Delivery removed — stock reversed')
    } catch (e) {
      console.error(e)
      showToast('Could not remove delivery')
    }
  }

  // Manual stock adjustment from the movement log (spillage, miscount, write-off).
  // qty is a signed change in the product's own stock unit.
  async function adjustStock(adj) {
    try {
      const saved = await db.addStockAdjustment(adj)
      const prod = products.find((p) => p.name === adj.product)
      if (prod) {
        const updated = { ...prod, stock: Math.round(((prod.stock || 0) + Number(adj.qty)) * 1000) / 1000 }
        setProducts((prev) => prev.map((p) => (p.name === adj.product ? updated : p)))
        try { await db.upsertProduct(updated) } catch (e) { console.error('Stock update failed', e) }
      }
      setStockAdjustments((prev) => [saved, ...prev])
      showToast('Adjustment recorded')
      return saved
    } catch (e) {
      console.error(e)
      showToast('Could not record adjustment')
      return null
    }
  }

  // "Add to next year as a spare" from the Deliveries report: drop a product
  // into next year's program as a spare, prefilled from how it was sprayed this
  // year (most-sprayed area + the product's default rate) so it's ready to tweak.
  async function addSpareNextYear(productName, fromYear) {
    try {
      const targetYear = Number(fromYear) + 1
      const progs = await db.fetchPrograms()
      const prog = progs.find((p) => Number(p.year) === targetYear)
      if (!prog) {
        showToast(`Create the ${targetYear} program first (Annual Program → year)`)
        return null
      }
      const prod = products.find((p) => p.name === productName)
      // Most-sprayed area for this product this season, for a sensible prefill.
      const yearSheets = (sheets || []).filter((s) => String(s.date || '').slice(0, 4) === String(fromYear))
      const usage = productUsage(yearSheets, products, areas).find((u) => u.name === productName)
      let area = ''
      if (usage && usage.byArea) {
        const sorted = Object.entries(usage.byArea).sort((a, b) => b[1] - a[1])
        if (sorted.length) area = sorted[0][0]
      }
      const basis = prod?.basis || 'oz / M'
      const perAcre = /\/\s*A/.test(basis)
      const rate = prod?.rate != null && prod?.rate !== '' ? Number(prod.rate) : null
      await db.upsertApplication({
        programId: prog.id,
        area,
        product: productName,
        rateOzM: perAcre ? null : rate,
        rateOzA: perAcre ? rate : null,
        basis,
        type: prod?.type || '',
        target: '',
        plannedDate: null,
        kind: 'spare',
        spareTitle: `From ${fromYear} extra`,
        spareGroup: crypto.randomUUID(),
      })
      showToast(area ? `Added to ${targetYear} spares (${area}) — adjust in Annual Program` : `Added to ${targetYear} spares — set its area in Annual Program`)
      return true
    } catch (e) {
      console.error(e)
      showToast('Could not add spare')
      return null
    }
  }

  async function saveSheet(sheet) {
    setSaving(true)
    try {
      const existing = sheet.id ? sheets.find((s) => s.id === sheet.id) : null
      let saved
      if (existing) {
        // Editing a saved sheet: merge only the editor-owned plan fields so a
        // manager's save can't wipe crew ticks / weather / signature. Column
        // changes (area/date/type) are applied without touching the jsonb.
        saved = await db.patchSheetPlan(sheet)
        if (sheet.area !== existing.area || sheet.date !== existing.date || sheet.sheetType !== existing.sheetType) {
          saved = await db.updateSheetColumns(sheet.id, { area: sheet.area, date: sheet.date, sheetType: sheet.sheetType })
        }
      } else {
        saved = await db.saveSheet(sheet)
      }
      setSheets((prev) => {
        const exists = prev.some((s) => s.id === saved.id)
        const next = exists ? prev.map((s) => (s.id === saved.id ? saved : s)) : [saved, ...prev]
        return next.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
      })
      setSaving(false)
      return saved
    } catch (e) {
      console.error('Save failed', e)
      showToast(e?.message || 'Could not save — check your connection')
      setSaving(false)
      return null
    }
  }

  // Apply a list of {name, total, unit} deductions to inventory. A negative total
  // puts stock back (used when a partial fill is reduced or removed). Converts the
  // sprayed amount into each product's own stock unit first.
  //
  // Stock is allowed to go negative on purpose: a club that hasn't entered a
  // starting count would otherwise see every spray clamp back to 0, so usage
  // looked like it was "never recorded." A negative number is an honest signal —
  // you've sprayed more than the app knows you had, so recount or log a delivery.
  async function deductStock(deductions) {
    if (!deductions || deductions.length === 0) return
    const failed = []
    for (const ded of deductions) {
      const prod = products.find((pr) => pr.name === ded.name)
      if (!prod) continue
      // Sheet amounts are in oz; convertUnits treats oz as fluid-only, so it
      // can't cross to a dry product's lbs/kg/g. ozToStockUnit does.
      const used = (ded.unit === 'oz' || ded.unit === 'fl oz') ? ozToStockUnit(ded.total, prod) : convertUnits(ded.total, ded.unit, prod.unit)
      try {
        // Atomic on the server, so two iPads settling stock at once can't stomp
        // each other. A reversal passes a positive amount (ded.total negated).
        await db.adjustProductStock(ded.name, -used)
      } catch (e) {
        console.error('Stock update failed', e)
        failed.push(ded.name)
      }
    }
    // Reflect the server's new numbers.
    try { setProducts(await db.fetchProducts()) } catch { /* keep current on reload failure */ }
    if (failed.length) showToast(`Couldn't update stock for ${failed.join(', ')}`)
  }

  async function approveSheet(sig, signature = '', pin = '') {
    // Approval runs through the server function: it checks the director's hashed
    // PIN, logs wrong tries, and is the only path allowed to set a sheet
    // 'approved'. It throws with the server's message on a bad PIN, which the
    // viewer shows in the PIN error spot.
    setSaving(true)
    try {
      const saved = await db.approveSheet(activeSheet.id, sig, pin, signature)
      setSheets((prev) => {
        const exists = prev.some((s) => s.id === saved.id)
        const next = exists ? prev.map((s) => (s.id === saved.id ? saved : s)) : [saved, ...prev]
        return next.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
      })
      // Stock is NOT deducted here. Approval only makes the sheet live on the
      // crew's iPads; stock comes off when the spray is actually marked sprayed
      // (see onLogSpray), so a future-dated or deleted sheet never eats inventory.
      setActiveSheet(saved)
      showToast('Approved — now live on all iPads')
    } finally {
      setSaving(false)
    }
  }

  // Pull (or, with sign flipped, return) a sheet's main-tank stock exactly once,
  // tracked by the sheet's `stockDeducted` flag. Returns the sheet with the flag
  // updated (persisted), or the same sheet when nothing changed.
  async function settleStockForSheet(sheet, { deduct }) {
    if (deduct && sheet.stockDeducted) return sheet
    if (!deduct && !sheet.stockDeducted) return sheet
    const area = withSheetSetup(resolveArea(areas, sheet.area) || {}, sheet)
    const deds = sheetDeductions(sheet, area)
    await deductStock(deduct ? deds : deds.map((d) => ({ ...d, total: -d.total })))
    try {
      const flagged = await db.updateSheet({ ...sheet, stockDeducted: deduct })
      return flagged
    } catch { return { ...sheet, stockDeducted: deduct } }
  }

  function newSheet(presetArea) {
    setSheetOrigin((r) => (route === 'view' || route === 'edit' ? r : route))
    const areaKeys = Object.keys(areas)
    // Preset the area when the Advisor (or anywhere) starts a sheet for a
    // specific area; otherwise default to the first area.
    const firstArea = (typeof presetArea === 'string' && areas[presetArea]) ? presetArea : areaKeys[0]
    setActiveSheet({
      id: crypto.randomUUID(),
      sheetType: firstArea || 'Spray Sheet',
      date: localDateISO(),
      operator: '',
      area: firstArea,
      tanks: firstArea ? areas[firstArea].tanks : 1,
      weather: { temp: '', wind: '', humidity: '', windDir: '' },
      products: [{ id: uid(), product: '', rate: '', basis: '', forceGal: false }],
      targets: [],
      instructions: '',
      ppe: [],
      status: 'pending',
      directorSig: '',
      directorDate: '',
      createdAt: new Date().toISOString(),
    })
    setRoute('edit')
  }

  // Clone a past sheet into a fresh, editable one for today — same area, mix and
  // rates — clearing everything spray-specific (sign-off, weather, tank checks).
  function sprayAgain(src) {
    setActiveSheet({
      id: crypto.randomUUID(),
      sheetType: src.sheetType || src.area || 'Spray Sheet',
      date: localDateISO(),
      operator: src.operator || '',
      area: src.area,
      tanks: src.tanks || (src.area && areas[src.area] ? areas[src.area].tanks : 1),
      weather: { temp: '', wind: '', humidity: '', windDir: '' },
      products: (src.products || []).filter((p) => p.product).map((p) => ({
        id: uid(), product: p.product, rate: p.rate, basis: p.basis, forceGal: !!p.forceGal, target: p.target || '',
      })),
      targets: src.targets || [],
      instructions: src.instructions || '',
      ppe: src.ppe || [],
      status: 'pending',
      directorSig: '',
      directorDate: '',
      createdAt: new Date().toISOString(),
    })
    setRoute('edit')
  }

  // Match a program area name (e.g. "Blue Greens") to the best spray area in
  // Settings (e.g. "Blue Greens SprayBug 1.67gpm"). Falls back to the first area.
  function matchSprayArea(programArea) {
    const keys = Object.keys(areas)
    if (keys.length === 0) return ''
    const pa = String(programArea || '').toLowerCase()
    return (
      keys.find((k) => k.toLowerCase().startsWith(pa)) ||
      keys.find((k) => k.toLowerCase().includes(pa)) ||
      keys[0]
    )
  }

  // Build a spray sheet pre-filled from one or more planned applications (a
  // single area on a single day). The user reviews/edits it, then saves — at
  // which point those applications are marked as executed.
  // Build one spray-sheet object from a set of planned program applications.
  // `tanks`/`course`/`date` override the defaults (used by the per-course split).
  function buildProgramSheet(planned, { area, tanks, course, date } = {}) {
    const lead = planned[0]
    return {
      id: crypto.randomUUID(),
      sheetType: area || 'Spray Sheet',
      date: date || lead.plannedDate || localDateISO(),
      operator: '',
      area,
      ...(course ? { course } : {}),
      tanks: tanks != null ? tanks : (area && areas[area] ? areas[area].tanks : 1),
      tanksManual: tanks != null,
      // Water-in carries from the planned spray so the sheet prints "WATER IN".
      ...(lead.waterIn ? { waterIn: true } : {}),
      ...(lead.sqftPerTankOverride ? { sqft: lead.sqftPerTankOverride } : {}),
      weather: { temp: '', wind: '', humidity: '', windDir: '' },
      products: planned.map((a) => {
        const line = {
          id: uid(),
          product: a.product,
          rate: a.rateOzM != null ? String(a.rateOzM) : '',
          basis: a.basis || 'oz / M',
          forceGal: false,
          target: a.target || '', // carry the plan's target onto the product line
          ...(a.notes ? { note: a.notes } : {}),
        }
        // Herbicides & insecticides read better per-ACRE — convert the plan's
        // per-M rate (×43.56) the same way a manually-added line does.
        const prod = products.find((p) => p.name === a.product)
        if (prod && (prod.type === 'Herbicide' || prod.type === 'Insecticide')) {
          const perM = a.rateOzM != null && a.rateOzM !== '' ? Number(a.rateOzM)
            : (a.rateOzA != null && a.rateOzA !== '' ? Number(a.rateOzA) / 43.56 : null)
          if (perM != null) { line.rate = String(Math.round(perM * 43.56 * 10) / 10); line.basis = 'oz / A' }
        }
        return line
      }),
      targets: [...new Set(planned.map((a) => a.target).filter(Boolean))],
      instructions: '',
      ppe: [],
      status: 'pending',
      directorSig: '',
      directorDate: '',
      createdAt: new Date().toISOString(),
      _sourceAppIds: planned.map((a) => a.id),
    }
  }

  async function createSheetFromProgram(planned) {
    const area = matchSprayArea(planned[0].area)
    const lead = planned[0]
    // A "both courses" area (e.g. Rough: Blue 8, Gold 9) makes ONE sheet per
    // course — same products & rates, each its own tank count — on the same
    // Monday, so the crew ticks the right number on each course's iPad. The two
    // sheets together use Blue+Gold tanks' worth of product, matching the order.
    const ct = area && areas[area] ? areas[area].courseTanks : null
    const courseList = ct ? Object.entries(ct).filter(([, t]) => Number(t) > 0) : null
    if (courseList && courseList.length >= 2) {
      const mon = mondayOf(lead.plannedDate || localDateISO())
      // When the application has its OWN tank count (tanksManual), that's the
      // total across both courses — split it Blue:Gold by the area's default
      // ratio (e.g. 8:9). Otherwise each course gets its default count.
      const combinedDefault = courseList.reduce((s, [, t]) => s + Number(t), 0)
      const ownCount = !!(lead.tanksManual || (lead.tanks != null && lead.tanks !== '' && Number(lead.tanks) === 0))
      const manualTotal = ownCount ? Number(lead.tanks) : null
      let first = null
      const parts = []
      for (const [course, t] of courseList) {
        const tanks = manualTotal != null && combinedDefault > 0
          ? Math.round(manualTotal * (Number(t) / combinedDefault) * 100) / 100
          : Number(t)
        parts.push(`${course} ${tanks} tanks`)
        const saved = await saveSheet(buildProgramSheet(planned, { area, tanks, course, date: mon }))
        if (!first && saved) first = saved
      }
      showToast(`Created ${parts.join(' + ')} — review & approve`)
      if (first) { setActiveSheet(first); setRoute('edit') }
      return
    }
    // Carry the PLANNED tank count onto a single sheet so its totals match the
    // program's Early Order; flag it manual so the per-tank amount multiplies up.
    const plannedTanks = lead.tanks != null && lead.tanks !== '' ? Number(lead.tanks) : null
    setActiveSheet(buildProgramSheet(planned, { area, tanks: plannedTanks }))
    setRoute('edit')
  }

  // Opening a planned program spray from another page (e.g. the Spray Program
  // calendar) hands us its planned applications via the nav focus; once this
  // module's products/areas have loaded, turn them into an editable sheet right
  // here instead of just landing on the Annual Program. Placed after the state
  // and the handler are declared so nothing is referenced before it exists.
  useEffect(() => {
    const f = nav?.focus
    if (f?.type === 'fromProgram' && Array.isArray(f.items) && f.items.length && !loading && focusHandled.current !== `${nav.seq}:fp`) {
      createSheetFromProgram(f.items)
      focusHandled.current = `${nav.seq}:fp`
    }
  }, [nav, loading]) // eslint-disable-line react-hooks/exhaustive-deps

  // Scope the displayed sheets to the course picked in the global course bar
  // (by first-word match on the sheet's area). This filters the view only —
  // the underlying sheet data and all actions stay untouched.
  const cTok = (s) => String(s || '').trim().split(/\s+/)[0].toLowerCase()
  // Course scope: an area's explicit Course tag wins ('both' shows under every
  // course and is counted once); otherwise fall back to a first-word match so
  // untagged areas still place. Matches on the first word so "Blue Course" and
  // "Blue" line up.
  const areaCourseMatch = (tag, name) => areaInCourse(areas, name, course)
  const inCourse = (area) => areaInCourse(areas, area, course)
  const scopeAreas = (a) => (!course ? a : Object.fromEntries(Object.entries(a || {}).filter(([n]) => areaInCourse(a, n, course))))
  const visibleSheets = course ? sheets.filter((s) => inCourse(s.area)) : sheets
  const pending = visibleSheets.filter((s) => s.status === 'pending')
  const approved = visibleSheets.filter((s) => s.status === 'approved')
  const today = localDateISO()
  const todaySheets = visibleSheets.filter((s) => s.date === today)

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: FOREST }}>
        <Loader2 className="animate-spin text-white/40" size={28} />
      </div>
    )
  }

  return (
    <div className="min-h-screen" style={{ backgroundColor: CREAM }}>
      {toast && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 text-white px-4 py-2.5 rounded-full shadow-xl text-sm font-body font-medium" style={{ backgroundColor: INK }}>
          {toast}
        </div>
      )}

      {pendingDelete && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 text-white pl-4 pr-2 py-2 rounded-full shadow-xl text-sm font-body" style={{ backgroundColor: INK }}>
          <span>Sheet deleted — <b>{pendingDelete.area}</b></span>
          <button onClick={undoDelete} className="font-bold px-3 py-1.5 rounded-full" style={{ backgroundColor: GOLD, color: FOREST }}>Undo</button>
        </div>
      )}

      {manage && !onboardDismissed && !courseInfo?.onboarded && (
        <OnboardingWizard
          courseInfo={courseInfo}
          grassTypes={grassTypes}
          areas={areas}
          soilTypes={soilTypes}
          onSkip={() => setOnboardDismissed(true)}
          onFinish={async (patch) => { await saveSettings(patch); setOnboardDismissed(true); showToast('Course set up — you can change this in Settings') }}
        />
      )}

      {!hideChrome && <TopNav route={route} setRoute={setRoute} onNew={newSheet} courseInfo={courseInfo} manage={manage} />}

      {/* License expiry now lives in Home › Needs attention and Spray Program ›
          Alerts, so the old banner is no longer shown on every page. */}

      <div className={`${PAGE} pb-24`}>
        {route === 'dashboard' && (
          <Dashboard
            sheets={visibleSheets} pending={pending} approved={approved} todaySheets={todaySheets} products={products} areas={scopeAreas(areas)}
            manage={manage} programApps={course ? programApps.filter((a) => inCourse(a.area)) : programApps} location={location} courseInfo={courseInfo}
            applicatorLicenses={applicatorLicenses} onGoSettings={() => setRoute('settings')}
            homeMode={homeMode}
            onOpen={openSheet}
            onNew={newSheet}
            onSeeAll={() => setRoute('list')}
            onCreateFromProgram={createSheetFromProgram}
            onGoWeather={() => setRoute('weather')}
            onGo={(r) => setRoute(r)}
          />
        )}
        {route === 'list' && (
          <SheetList sheets={visibleSheets} allSheets={sheets} products={products} manage={manage} variant="manage" onOpen={openSheet} onNew={newSheet} onDelete={removeSheet} onImportHistory={importHistory} />
        )}
        {route === 'tospray' && (
          <SheetList sheets={visibleSheets} manage={manage} variant="tospray" onOpen={openSheet} onNew={newSheet} />
        )}
        {route === 'records' && (
          <SheetList sheets={visibleSheets} manage={manage} variant="records" onOpen={openSheet} onNew={newSheet} />
        )}
        {route === 'edit' && activeSheet && manage && (
          <SheetEditor
            sheet={activeSheet} saving={saving} products={products} location={location}
            areas={areas} operators={operators} targets={targets} sheetTypes={sheetTypes} sheets={sheets} courseInfo={courseInfo}
            onSave={async (s) => {
              const saved = await saveSheet(s)
              if (saved) {
                // If this sheet came from the program, mark those planned
                // applications as executed so they drop off the dashboard.
                if (s._sourceAppIds?.length) {
                  try {
                    await db.markApplicationsLinked(s._sourceAppIds, saved.id)
                    setProgramApps((prev) => prev.map((a) => (s._sourceAppIds.includes(a.id) ? { ...a, linkedSheetId: saved.id } : a)))
                  } catch (e) { console.error(e) }
                }
                setActiveSheet(saved); setRoute('view'); showToast('Spray sheet saved')
              }
            }}
            onCancel={() => setRoute(activeSheet && sheets.some((x) => x.id === activeSheet.id) ? 'view' : (sheetOrigin || (manage ? 'list' : 'tospray')))}
          />
        )}
        {route === 'view' && activeSheet && (
          <SheetViewer
            key={activeSheet.id}
            sheet={activeSheet} products={products} areas={areas} directors={directors} operators={operators}
            applicatorLicenses={applicatorLicenses}
            location={location} courseInfo={courseInfo}
            manage={manage} approve={canApprove(user.role)}
            onBack={backFromSheet}
            onEdit={() => setRoute('edit')}
            onDelete={() => removeSheet(activeSheet)}
            onSprayAgain={() => sprayAgain(activeSheet)}
            onApprove={approveSheet}
            onAssignRig={async (rigId) => {
              const snap = {
                area: activeSheet.area || '', date: activeSheet.date || '',
                applicator: activeSheet.completedBy || activeSheet.operator || '',
                completedAt: activeSheet.completedAt || '',
                targets: activeSheet.targets || (activeSheet.target ? [activeSheet.target] : []),
                products: (activeSheet.products || []).filter((p) => p.product).map((p) => {
                  const pr = products.find((x) => x.name === p.product) || {}
                  return { name: p.product, activeIngredient: pr.activeIngredient || '', epaReg: pr.epaReg || '', signalWord: pr.signalWord || '', rei: pr.rei || '', labelUrl: pr.labelUrl || '' }
                }),
                assignedAt: new Date().toISOString(),
              }
              const rigMix = { ...(courseInfo.rigMix || {}), [rigId]: snap }
              await patchCourseInfo({ rigMix })
              showToast('Set as this sprayer’s current mix')
            }}
            onLogSpray={async (updated, opts = {}) => {
              try {
                // opts.patch merges only the named data keys on the server
                // (data = data || patch), so one iPad's tank ticks / weather /
                // signature never clobber another's. A whole-row updateSheet is
                // used only for the terminal sign-off, which carries the
                // live-synced state and must also write the operator column.
                let saved = opts.patch
                  ? await db.patchSheet(updated.id, opts.patch)
                  : await db.updateSheet(updated)
                // Deduct stock the moment a sheet becomes "sprayed" (the same
                // rule the reports use), and put it back if a sprayed sheet is
                // reopened. Never at approval and never for a future/pending sheet.
                if (sheetApplied(saved) && !saved.stockDeducted) {
                  saved = await settleStockForSheet(saved, { deduct: true })
                } else if (!sheetApplied(saved) && saved.stockDeducted) {
                  saved = await settleStockForSheet(saved, { deduct: false })
                }
                setActiveSheet(saved)
                setSheets((prev) => prev.map((s) => (s.id === saved.id ? saved : s)))
                if (!opts.quiet) showToast(sheetApplied(saved) ? 'Filed in Records — stock updated' : 'Spray details saved')
              } catch (e) {
                console.error(e)
                showToast('Could not save — check your connection')
              }
            }}
            onRemoteSheet={(fresh) => {
              setActiveSheet((prev) => (prev && prev.id === fresh.id ? fresh : prev))
              setSheets((prev) => prev.map((s) => (s.id === fresh.id ? fresh : s)))
            }}
          />
        )}
        {route === 'chemicals' && manage && (
          <ChemicalHub
            products={products} grassTypes={grassTypes} deliveries={deliveries} manage={manage}
            onSaveProduct={saveProduct} onDeleteProduct={removeProduct} onMergeProducts={mergeProductsHandler} onImport={importProductsFromSheet} onAddDelivery={addDelivery} areas={areas}
            sheets={sheets} stockDeliveries={stockDeliveries} stockAdjustments={stockAdjustments} invCounts={invCounts}
            onReceive={receiveStockDelivery} onDeleteStockDelivery={deleteStockDelivery} onAdjust={adjustStock}
          />
        )}
        {route === 'invcount' && manage && (
          <InventoryAudit products={products} onSaveProduct={saveProduct} userName={user?.fullName || user?.email || ''} />
        )}
        {route === 'chemguide' && <ChemistryGuide courseInfo={courseInfo} products={products} grassTypes={grassTypes} manage={manage} onSave={async (chemGuide) => { await patchCourseInfo({ chemGuide }) }} />}
        {route === 'inventory' && !manage && (
          <Inventory products={products} deliveries={deliveries} onAddDelivery={addDelivery} />
        )}
        {route === 'documents' && !manage && (
          <DocumentsLibrary products={products} manage={manage} onSaveProduct={manage ? saveProduct : undefined} />
        )}
        {route === 'weather' && <Weather location={location} courseInfo={courseInfo} products={products} manage={manage} onSaveRain={async (rainOverrides) => { await patchCourseInfo({ rainOverrides }); showToast('Rainfall saved') }} onGoToSettings={() => manage && setRoute('settings')} />}
        {route === 'program' && manage && <AnnualProgram areas={scopeAreas(areas)} allAreas={areas} products={products} sheets={visibleSheets} location={location} courseInfo={courseInfo} onProductsChanged={reloadProducts} onCreateSheet={createSheetFromProgram} courseFilter={course} />}
        {route === 'reports' && manage && <Reports sheets={sheets} products={products} areas={areas} courseInfo={courseInfo} fertSheets={fertSheets} programApps={programApps} onSaveSettings={saveSettings} applicatorLicenses={applicatorLicenses} location={location} stockDeliveries={stockDeliveries} deliveries={deliveries} onAddSpareNextYear={addSpareNextYear} />}
        {route === 'fert' && <FertSheets manage={manage} courseInfo={courseInfo} courseFilter={course} />}
        {route === 'training' && manage && <TrainingTab sheets={sheets} products={products} areas={areas} courseInfo={courseInfo} />}
        {route === 'settings' && manage && (
          <SettingsPage
            areas={areas} operators={operators} directors={directors} targets={targets}
            sheetTypes={sheetTypes} courseInfo={courseInfo} location={location} grassTypes={grassTypes} soilTypes={soilTypes}
            applicatorLicenses={applicatorLicenses} userRole={user.role} canUsers={canManageUsers(user.role)}
            onSave={async (patch) => { await saveSettings(patch); showToast('Settings updated') }}
          />
        )}
      </div>
    </div>
  )
}

// ── FERTILIZER SHEETS ─────────────────────────────────────────────────────
// Granular fert applications, per area — the digital version of the club's
// Excel fert sheets. Pick an area (its per-section square footage is built in),
// a product + rate + bag size, and it works out lbs, bags and cost per section.
function FertSheets({ manage, courseInfo, courseFilter = '' }) {
  const [sheets, setSheets] = useState([])
  const fcTok = (s) => String(s || '').trim().split(/\s+/)[0].toLowerCase()
  const [loading, setLoading] = useState(true)
  const [active, setActive] = useState(null) // sheet object being viewed/edited
  const [toast, setToast] = useState(null)
  const flash = (m) => { setToast(m); setTimeout(() => setToast(null), 2400) }

  useEffect(() => { (async () => {
    try { setSheets(await db.fetchFertSheets()) } catch (e) { console.error(e) } finally { setLoading(false) }
  })() }, [])

  const blank = () => {
    const a = FERT_AREAS[0]
    return { area: a.area, product: '', analysis: { n: 0, p: 0, k: 0 }, rate: 4, bag: a.bag, adjustPct: a.adjustPct, pricePerBag: 0, applicator: '', appDate: localDateISO(), status: 'planned', notes: '', sections: a.sections.map((s) => ({ ...s, actual: '' })) }
  }

  async function save(sheet) {
    try {
      const saved = sheet.id ? await db.updateFertSheet(sheet.id, sheet) : await db.addFertSheet(sheet)
      setSheets((prev) => sheet.id ? prev.map((x) => x.id === saved.id ? saved : x) : [saved, ...prev])
      setActive(saved); flash('Fert sheet saved')
      return saved
    } catch (e) { console.error(e); flash('Could not save — is the phase25 table set up?') }
  }
  async function remove(id) {
    try { await db.deleteFertSheet(id); setSheets((prev) => prev.filter((x) => x.id !== id)); setActive(null); flash('Deleted') }
    catch (e) { console.error(e); flash('Could not delete') }
  }

  if (loading) return <div className="py-10 text-center font-body text-sm text-slate-400"><Loader2 className="animate-spin inline mr-2" size={16} /> Loading fert sheets…</div>

  if (active) return <FertEditor sheet={active} manage={manage} courseInfo={courseInfo} onSave={save} onDelete={remove} onBack={() => setActive(null)} toast={toast} />

  return (
    <div className="py-6">
      {toast && <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[1000] px-4 py-2 rounded-full text-white font-body text-sm shadow-lg" style={{ backgroundColor: FOREST }}>{toast}</div>}
      <div className="flex items-center justify-between mb-4">
        <SectionHeader title="Fert Sheets" subtitle="Granular fert applications by area — lbs, bags and cost worked out per section" noMargin />
        {manage && <button onClick={() => setActive(blank())} className="font-body text-xs font-bold px-3.5 py-2 rounded-full flex items-center gap-1.5 shrink-0" style={{ backgroundColor: FOREST, color: 'white' }}><Plus size={14} /> New fert sheet</button>}
      </div>
      {(courseFilter ? sheets.filter((s) => fcTok(s.area) === fcTok(courseFilter)) : sheets).length === 0 ? (
        <div className="paper-card p-10 text-center">
          <Sprout className="mx-auto mb-3" size={28} style={{ color: HAIR }} />
          <p className="font-body text-sm mb-1" style={{ color: INK_3 }}>{courseFilter ? `No ${courseFilter} fert sheets yet.` : 'No fert sheets yet.'}</p>
          <p className="font-body text-xs mb-4" style={{ color: INK_3 }}>Start one for any area — the square footage of every green/tee/hole is already built in.</p>
          {manage && <button onClick={() => setActive(blank())} className="font-body text-xs font-semibold px-4 py-2 rounded-full text-white" style={{ backgroundColor: FOREST }}>Create your first fert sheet</button>}
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          {(courseFilter ? sheets.filter((s) => fcTok(s.area) === fcTok(courseFilter)) : sheets).map((s) => {
            const c = computeFert(s)
            return (
              <button key={s.id} onClick={() => setActive(s)} className="paper-card p-4 text-left hover:shadow-md transition">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-display text-base font-bold" style={{ color: FOREST }}>{s.area}</p>
                  <span className="font-body text-[10px] font-bold px-2 py-0.5 rounded-full" style={s.status === 'complete' ? { backgroundColor: '#DCFCE7', color: '#166534' } : { backgroundColor: '#EEF4EF', color: FERN }}>{s.status === 'complete' ? 'Complete' : 'Planned'}</span>
                </div>
                <p className="font-body text-[13px] text-slate-600 mt-0.5">{s.product || 'No product set'}{s.analysis?.n != null && (s.analysis.n || s.analysis.p || s.analysis.k) ? ` · ${s.analysis.n}-${s.analysis.p}-${s.analysis.k}` : ''}</p>
                <div className="flex items-center gap-4 mt-2 font-body text-[12px] text-slate-500">
                  <span><b style={{ color: FOREST }}>{fmtNum(c.totalBags, 1)}</b> bags</span>
                  <span><b style={{ color: FOREST }}>{fmtNum(c.totalLbs, 0)}</b> lbs</span>
                  <span>{s.rate} lb/M</span>
                  {c.cost > 0 && <span>${fmtNum(c.cost, 0)}</span>}
                  {s.appDate && <span className="ml-auto">{fmtDate ? fmtDate(s.appDate) : s.appDate}</span>}
                </div>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

function FertEditor({ sheet, manage, courseInfo, onSave, onDelete, onBack, toast }) {
  const [s, setS] = useState(sheet)
  const [saving, setSaving] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  useEffect(() => { setS(sheet) }, [sheet])
  const c = computeFert(s)
  const set = (patch) => setS((p) => ({ ...p, ...patch }))
  const setSection = (i, patch) => setS((p) => ({ ...p, sections: p.sections.map((x, k) => k === i ? { ...x, ...patch } : x) }))
  const addSection = () => setS((p) => ({ ...p, sections: [...p.sections, { name: '', sqft: '', actual: '' }] }))
  const removeSection = (i) => setS((p) => ({ ...p, sections: p.sections.filter((_, k) => k !== i) }))
  // Switching area reloads that area's built-in sections + bag/adjust defaults.
  const pickArea = (name) => {
    const a = fertArea(name); if (!a) return set({ area: name })
    set({ area: name, bag: a.bag, adjustPct: a.adjustPct, sections: a.sections.map((x) => ({ ...x, actual: '' })) })
  }
  const onAnalysis = (v) => { const p = parseAnalysis(v); set(p ? { product: s.product, analysis: p, _npkStr: v } : { _npkStr: v }) }

  async function doSave() { setSaving(true); await onSave(s); setSaving(false) }
  function printSheet() {
    const rows = c.rows.map((r) => `<tr><td>${esc(r.name)}</td><td class=n>${fmtNum(r.sqft, 0)}</td><td class=n>${fmtNum(r.lbs, 1)}</td><td class=n>${fmtNum(r.bags, 2)}</td><td class=n>${fmtNum(r.cumBags, 2)}</td><td></td></tr>`).join('')
    const w = window.open('', '_blank'); if (!w) return
    w.document.write(`<html><head><title>${esc(s.area)} Fert Sheet</title><style>body{font-family:Georgia,serif;padding:24px;color:#16291F}h1{font-size:18px}table{width:100%;border-collapse:collapse;font-size:12px;margin-top:10px}td,th{border:1px solid #ccc;padding:4px 6px;text-align:left}.n{text-align:right}.meta{font-size:12px;margin:2px 0}tfoot td{font-weight:bold;background:#f3f3f3}</style></head><body>
      <h1>${esc(s.area)} — Fertility Application</h1>
      <p class=meta><b>Product:</b> ${esc(s.product)} ${s.analysis?.n != null ? `(${s.analysis.n}-${s.analysis.p}-${s.analysis.k})` : ''} &nbsp; <b>Rate:</b> ${s.rate} lb/1,000 ft² &nbsp; <b>Bag:</b> ${s.bag} lb</p>
      <p class=meta><b>Applicator:</b> ${esc(s.applicator)} &nbsp; <b>Date:</b> ${esc(s.appDate)} &nbsp; <b>Overlap adj:</b> ${s.adjustPct}%</p>
      <table><thead><tr><th>Section</th><th class=n>Sq ft</th><th class=n>Lbs product</th><th class=n>Bags</th><th class=n>Running bags</th><th>Actual used</th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><td>Total</td><td class=n>${fmtNum(c.totalSqft, 0)}</td><td class=n>${fmtNum(c.totalLbs, 1)}</td><td class=n>${fmtNum(c.totalBags, 2)}</td><td class=n></td><td></td></tr></tfoot></table>
      <p class=meta style="margin-top:8px">N ${fmtNum(c.nPerM, 2)} · P ${fmtNum(c.pPerM, 2)} · K ${fmtNum(c.kPerM, 2)} lb/1,000 ft² &nbsp; | &nbsp; Season total: N ${fmtNum(c.totalN, 0)} · P ${fmtNum(c.totalP, 0)} · K ${fmtNum(c.totalK, 0)} lb${c.cost > 0 ? ` &nbsp; | &nbsp; Cost: $${fmtNum(c.cost, 0)}` : ''}</p>
      </body></html>`)
    w.document.close(); w.focus(); setTimeout(() => w.print(), 300)
  }
  const esc = (x) => String(x ?? '').replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]))
  const inp = 'w-full border border-slate-200 rounded-lg px-2.5 py-1.5 text-sm font-body'
  const lbl = 'font-body text-[10px] font-bold uppercase tracking-wide text-slate-400'

  return (
    <div className="py-6">
      {toast && <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[1000] px-4 py-2 rounded-full text-white font-body text-sm shadow-lg" style={{ backgroundColor: FOREST }}>{toast}</div>}
      <div className="flex items-center justify-between mb-4 gap-2 flex-wrap">
        <button onClick={onBack} className="font-body text-xs font-semibold flex items-center gap-1" style={{ color: FERN }}>← All fert sheets</button>
        <div className="flex items-center gap-2">
          <button onClick={printSheet} className="font-body text-xs font-bold px-3 py-1.5 rounded-full" style={{ color: FOREST, border: '1px solid #E2E8F0' }}>Print</button>
          {manage && s.id && (s.status !== 'complete'
            ? <button onClick={async () => { setSaving(true); await onSave({ ...s, status: 'complete' }); setSaving(false) }} className="font-body text-xs font-bold px-3 py-1.5 rounded-full text-white" style={{ backgroundColor: FERN }}>Mark complete</button>
            : <button onClick={async () => { setSaving(true); await onSave({ ...s, status: 'planned' }); setSaving(false) }} className="font-body text-xs font-bold px-3 py-1.5 rounded-full" style={{ color: FOREST, border: '1px solid #E2E8F0' }}>Reopen</button>)}
          {manage && <button onClick={doSave} disabled={saving} className="font-body text-xs font-bold px-3.5 py-1.5 rounded-full text-white flex items-center gap-1.5 disabled:opacity-60" style={{ backgroundColor: FOREST }}>{saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Save</button>}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        {/* Left: the setup */}
        <div className="paper-card p-4 space-y-3">
          <div><label className={lbl}>Area</label>
            <select value={s.area} disabled={!manage} onChange={(e) => pickArea(e.target.value)} className={inp + ' bg-white'}>
              {FERT_AREAS.map((a) => <option key={a.area} value={a.area}>{a.area}</option>)}
              {!FERT_AREAS.some((a) => a.area === s.area) && <option value={s.area}>{s.area}</option>}
            </select>
          </div>
          <div><label className={lbl}>Product</label><input value={s.product} disabled={!manage} onChange={(e) => set({ product: e.target.value })} className={inp} placeholder="e.g. Harrells 24-6-6 Polyon" /></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className={lbl}>Analysis N-P-K</label><input value={s._npkStr ?? (s.analysis?.n != null && (s.analysis.n || s.analysis.p || s.analysis.k) ? `${s.analysis.n}-${s.analysis.p}-${s.analysis.k}` : '')} disabled={!manage} onChange={(e) => onAnalysis(e.target.value)} className={inp} placeholder="24-6-6" /></div>
            <div><label className={lbl}>Rate (lb/1,000 ft²)</label><input value={s.rate} disabled={!manage} inputMode="decimal" onChange={(e) => set({ rate: e.target.value.replace(/[^\d.]/g, '') })} className={inp} /></div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className={lbl}>Bag size (lb)</label><input value={s.bag} disabled={!manage} inputMode="decimal" onChange={(e) => set({ bag: e.target.value.replace(/[^\d.]/g, '') })} className={inp} /></div>
            <div><label className={lbl}>Overlap adj (%)</label><input value={s.adjustPct} disabled={!manage} inputMode="decimal" onChange={(e) => set({ adjustPct: e.target.value.replace(/[^\d.]/g, '') })} className={inp} /></div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className={lbl}>Price / bag ($)</label><input value={s.pricePerBag} disabled={!manage} inputMode="decimal" onChange={(e) => set({ pricePerBag: e.target.value.replace(/[^\d.]/g, '') })} className={inp} /></div>
            <div><label className={lbl}>Date</label><input type="date" value={s.appDate || ''} disabled={!manage} onChange={(e) => set({ appDate: e.target.value })} className={inp} /></div>
          </div>
          <div><label className={lbl}>Applicator</label><input value={s.applicator} disabled={!manage} onChange={(e) => set({ applicator: e.target.value })} className={inp} placeholder="Name" /></div>
          <div><label className={lbl}>Notes</label><textarea value={s.notes} disabled={!manage} onChange={(e) => set({ notes: e.target.value })} rows={2} className={inp} /></div>
          {manage && s.id && (!confirmDel
            ? <button onClick={() => setConfirmDel(true)} className="font-body text-xs font-bold px-3 py-2 rounded-full flex items-center gap-1.5" style={{ color: '#B91C1C', border: '1px solid #F3C6C6' }}><Trash2 size={13} /> Delete sheet</button>
            : <div className="flex items-center gap-2"><span className="font-body text-[12px] text-slate-500">Delete?</span><button onClick={() => onDelete(s.id)} className="font-body text-xs font-bold px-3 py-2 rounded-full text-white" style={{ backgroundColor: '#DC2626' }}>Yes</button><button onClick={() => setConfirmDel(false)} className="font-body text-xs font-bold px-3 py-2 rounded-full text-slate-500 border border-slate-200">Keep</button></div>)}
        </div>

        {/* Right: the computed table + totals */}
        <div className="lg:col-span-2 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="paper-card p-3"><p className={lbl}>Total bags</p><p className="font-display text-xl font-bold" style={{ color: FOREST }}>{fmtNum(c.totalBags, 1)}</p></div>
            <div className="paper-card p-3"><p className={lbl}>Total product</p><p className="font-display text-xl font-bold" style={{ color: FOREST }}>{fmtNum(c.totalLbs, 0)} <span className="text-sm font-body">lb</span></p></div>
            <div className="paper-card p-3"><p className={lbl}>N · P · K /M</p><p className="font-display text-base font-bold" style={{ color: FOREST }}>{fmtNum(c.nPerM, 2)}·{fmtNum(c.pPerM, 2)}·{fmtNum(c.kPerM, 2)}</p></div>
            <div className="paper-card p-3"><p className={lbl}>Cost</p><p className="font-display text-xl font-bold" style={{ color: FOREST }}>{c.cost > 0 ? '$' + fmtNum(c.cost, 0) : '—'}</p></div>
          </div>
          <div className="paper-card overflow-x-auto">
            <table className="w-full text-sm font-body" style={{ minWidth: 560 }}>
              <thead><tr style={{ borderBottom: '1px solid #EEF0EC' }}>
                {['Section', 'Sq ft', 'Lbs product', 'Bags', 'Running bags', 'Actual used'].map((h, i) => <th key={h} className={`px-3 py-2 ${i ? 'text-right' : 'text-left'}`} style={{ color: INK_2, fontWeight: 700, fontSize: 11 }}>{h}</th>)}
              </tr></thead>
              <tbody>
                {c.rows.map((r, i) => (
                  <tr key={i} style={{ borderBottom: '1px solid #F3F5F2' }}>
                    <td className="px-3 py-1.5" style={{ color: FOREST }}>{manage ? <input value={s.sections[i]?.name ?? ''} onChange={(e) => setSection(i, { name: e.target.value })} className="w-full border-0 bg-transparent focus:bg-slate-50 rounded px-1 py-0.5 text-[13px]" style={{ color: FOREST }} /> : r.name}</td>
                    <td className="px-2 py-1 text-right">{manage ? <input value={s.sections[i]?.sqft ?? ''} inputMode="numeric" onChange={(e) => setSection(i, { sqft: e.target.value.replace(/[^\d.]/g, '') })} className="w-20 border border-slate-200 rounded px-1.5 py-1 text-right text-[13px] tabular-nums" /> : <span className="tabular-nums text-slate-500">{fmtNum(r.sqft, 0)}</span>}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-slate-600">{fmtNum(r.lbs, 1)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums font-bold" style={{ color: FOREST }}>{fmtNum(r.bags, 2)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-slate-400">{fmtNum(r.cumBags, 2)}</td>
                    <td className="px-2 py-1 text-right whitespace-nowrap"><input value={r.actual ?? ''} disabled={!manage} onChange={(e) => setSection(i, { actual: e.target.value.replace(/[^\d.]/g, '') })} className="w-16 border border-slate-200 rounded px-1.5 py-1 text-right text-[13px] tabular-nums disabled:bg-slate-50 disabled:text-slate-400" placeholder="—" />{manage && <button onClick={() => removeSection(i)} className="ml-1.5 text-slate-300 hover:text-red-500 align-middle"><X size={13} /></button>}</td>
                  </tr>
                ))}
                {manage && <tr><td colSpan={6} className="px-3 py-2"><button onClick={addSection} className="font-body text-[12px] font-bold flex items-center gap-1" style={{ color: FERN }}><Plus size={13} /> Add section</button></td></tr>}
              </tbody>
              <tfoot><tr style={{ borderTop: '2px solid #EEF0EC' }}>
                <td className="px-3 py-2 font-bold" style={{ color: FOREST }}>Total</td>
                <td className="px-3 py-2 text-right tabular-nums font-bold" style={{ color: FOREST }}>{fmtNum(c.totalSqft, 0)}</td>
                <td className="px-3 py-2 text-right tabular-nums font-bold" style={{ color: FOREST }}>{fmtNum(c.totalLbs, 1)}</td>
                <td className="px-3 py-2 text-right tabular-nums font-bold" style={{ color: FOREST }}>{fmtNum(c.totalBags, 2)}</td>
                <td></td>
                <td className="px-3 py-2 text-right tabular-nums font-bold" style={{ color: FOREST }}>{c.totalActualBags ? fmtNum(c.totalActualBags, 2) : ''}</td>
              </tr></tfoot>
            </table>
          </div>
          <p className="font-body text-[11px] text-slate-400">Square footage for every section is built in from the club sheets — edit any value and the lbs/bags update live. Overlap adjustment adds a % to the area (greens use 5%).</p>
        </div>
      </div>
    </div>
  )
}

// ── TOP NAV ───────────────────────────────────────────────────────────────
function TopNav({ route, setRoute, onNew, courseInfo, manage }) {
  const items = manage
    ? [['dashboard', 'Dashboard'], ['list', 'All Sheets'], ['fert', 'Fert Sheets'], ['program', 'Annual Program'], ['weather', 'Weather'], ['reports', 'Reports'], ['chemicals', 'Chemical Library'], ['settings', 'Settings']]
    : [['tospray', 'To Spray'], ['records', 'Records'], ['fert', 'Fert Sheets'], ['inventory', 'Inventory'], ['documents', 'Labels & SDS'], ['weather', 'Weather']]

  return (
    <div style={{ backgroundColor: FOREST }} className="text-white">
      <div className={`${PAGE} pt-5 pb-4`}>
        <div className="flex items-center justify-between mb-4">
          <div>
            <p className="font-display text-[10px] tracking-[0.25em] uppercase" style={{ color: GOLD }}>{courseInfo?.clubName || 'Golf Club'}</p>
            <h1 className="font-display text-2xl font-semibold mt-0.5">{courseInfo?.deptName || 'Grounds Operations'}</h1>
          </div>
          {manage && (
            <button onClick={onNew} className="font-body text-xs font-bold px-3.5 py-2 rounded-full flex items-center gap-1.5" style={{ backgroundColor: FOREST, color: 'white' }}>
              <Plus size={14} /> New Sheet
            </button>
          )}
        </div>
        <div className="flex gap-1 font-body text-sm overflow-x-auto no-scrollbar [&>*]:shrink-0">
          {items.map(([key, label]) => (
            <button
              key={key}
              onClick={() => setRoute(key)}
              className="px-3.5 py-1.5 rounded-full font-medium transition whitespace-nowrap"
              style={route === key ? { backgroundColor: 'rgba(255,255,255,0.12)', color: 'white' } : { color: 'rgba(255,255,255,0.5)' }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

// Global search — one box, reachable from anywhere, that spans every record:
// products, spray sheets, greens speed, clippings, soil tests, scouting and
// practices. A result jumps to the right screen (and deep-opens a sheet).
function GlobalSearch({ onGo, onClose }) {
  const [q, setQ] = useState('')
  const [data, setData] = useState(null)
  const inputRef = useRef(null)
  useEffect(() => {
    inputRef.current?.focus()
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    ;(async () => {
      const [products, sheets, speeds, clippings, soilTests, scouting, practices] = await Promise.all([
        db.fetchProducts().catch(() => []), db.fetchSheets().catch(() => []), db.fetchGreensSpeeds().catch(() => []),
        db.fetchClippings().catch(() => []), db.fetchSoilTests().catch(() => []), db.fetchScouting().catch(() => []), db.fetchCulturalPractices().catch(() => []),
      ])
      setData({ products, sheets, speeds, clippings, soilTests, scouting, practices })
    })()
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const term = q.trim().toLowerCase()
  const results = React.useMemo(() => {
    if (!data || term.length < 2) return []
    const has = (s) => String(s || '').toLowerCase().includes(term)
    const out = []
    data.products.filter((p) => has(p.name) || has(p.activeIngredient) || has(p.moaGroup)).slice(0, 6)
      .forEach((p) => out.push({ key: 'pr' + p.name, kind: 'Product', label: p.name, sub: [p.type, p.activeIngredient].filter(Boolean).join(' · '), Icon: Droplet, go: () => onGo('spray', 'chemicals') }))
    data.sheets.filter((s) => has(s.area) || has(s.date) || has((s.targets || []).join(' ')) || has((s.products || []).map((p) => p.product).join(' ')))
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 6)
      .forEach((s) => out.push({ key: 'sh' + s.id, kind: 'Spray sheet', label: s.area || 'Spray', sub: `${fmtDate(s.date)} · ${(s.products || []).filter((p) => p.product).map((p) => p.product).join(', ') || 'no products'}`, Icon: ClipboardList, go: () => onGo('spray', 'list', { type: 'sheet', id: s.id }) }))
    data.speeds.filter((r) => has(r.area)).sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 4)
      .forEach((r) => out.push({ key: 'sp' + r.id, kind: 'Greens speed', label: r.area, sub: `${fmtDate(r.date)} · ${fmtStimp(r.speed)}`, Icon: Gauge, go: () => onGo('turf', 'speed') }))
    data.soilTests.filter((r) => has(r.area) || has(r.lab)).sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 4)
      .forEach((r) => out.push({ key: 'so' + r.id, kind: 'Soil test', label: r.area || 'Soil test', sub: `${fmtDate(r.date)}${r.lab ? ' · ' + r.lab : ''}`, Icon: Sprout, go: () => onGo('turf', 'soil') }))
    data.scouting.filter((r) => has(r.area) || has(r.target) || has(r.kind)).sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 4)
      .forEach((r) => out.push({ key: 'sc' + r.id, kind: 'Scouting', label: `${r.area || ''} — ${r.target || r.kind || ''}`.trim(), sub: `${fmtDate(r.date)}${r.severity ? ' · ' + r.severity : ''}`, Icon: Bug, go: () => onGo('turf', 'scouting') }))
    data.practices.filter((r) => has(r.area) || has(r.practice)).sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 4)
      .forEach((r) => out.push({ key: 'pc' + r.id, kind: 'Practice', label: `${r.practice || 'Practice'}${r.area ? ' — ' + r.area : ''}`, sub: fmtDate(r.date), Icon: Scissors, go: () => onGo('turf', 'practices') }))
    return out
  }, [data, term, onGo])

  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center px-3 pt-[12vh]" style={{ backgroundColor: 'rgba(10,20,14,0.4)' }} onClick={onClose}>
      <div className="w-full max-w-xl rounded-2xl shadow-2xl overflow-hidden" style={{ backgroundColor: 'white' }} onClick={(e) => e.stopPropagation()}>
        <div className="relative">
          <Search size={17} className="absolute left-4 top-1/2 -translate-y-1/2" style={{ color: INK_3 }} />
          <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search everything — products, sheets, greens speed, soil, scouting…" className="w-full pl-11 pr-4 py-3.5 text-[15px] font-body outline-none" style={{ borderBottom: `1px solid ${HAIR}` }} />
        </div>
        <div className="max-h-[60vh] overflow-y-auto">
          {!data ? (
            <p className="font-body text-[13px] px-4 py-4" style={{ color: INK_3 }}>Loading…</p>
          ) : term.length < 2 ? (
            <p className="font-body text-[13px] px-4 py-4" style={{ color: INK_3 }}>Type at least two letters. Results jump straight to the record.</p>
          ) : results.length === 0 ? (
            <p className="font-body text-[13px] px-4 py-4" style={{ color: INK_3 }}>No matches for “{q}”.</p>
          ) : results.map((r) => {
            const Icon = r.Icon
            return (
              <button key={r.key} onClick={r.go} className="w-full text-left flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50" style={{ borderTop: `1px solid #F1EFE9` }}>
                <span className="w-7 h-7 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: '#F0F6F2' }}><Icon size={14} style={{ color: FERN }} /></span>
                <div className="min-w-0 flex-1">
                  <p className="font-body text-[13.5px] font-semibold truncate" style={{ color: FOREST }}>{r.label}</p>
                  <p className="font-body text-[11px] truncate" style={{ color: INK_3 }}>{r.sub}</p>
                </div>
                <span className="font-body text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full shrink-0" style={{ backgroundColor: '#F1F1EE', color: INK_3 }}>{r.kind}</span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

// The season/soil weather comes from Open-Meteo's archive (Jan 1 → today), the
// slowest call on the dashboard. Cache it for the day so a revisit shows the
// Growth-Reg timing instantly instead of waiting for the network again.
const wxCacheKey = (lat, lng, day) => `wxSeasonCache:${Math.round(lat * 100)},${Math.round(lng * 100)},${day}`
function readWxCache(lat, lng, day) {
  if (typeof window === 'undefined' || lat == null) return null
  try { const raw = window.sessionStorage.getItem(wxCacheKey(lat, lng, day)); return raw ? JSON.parse(raw) : null } catch { return null }
}
function writeWxCache(lat, lng, day, patch) {
  if (typeof window === 'undefined' || lat == null) return
  try {
    const prev = readWxCache(lat, lng, day) || {}
    window.sessionStorage.setItem(wxCacheKey(lat, lng, day), JSON.stringify({ ...prev, ...patch }))
  } catch { /* ignore (private mode / quota) */ }
}

// ── DASHBOARD ─────────────────────────────────────────────────────────────

// "Needs you today" — one prioritized action list at the top of Home so the
// superintendent sees what actually needs doing without hunting through cards.
// Rows link to the relevant screen where the app can navigate to it.
const TODAY_TONE = {
  warn: { bg: '#FBF1DA', fg: '#92660D', dot: '#B08A2A' },
  bad: { bg: '#FEE2E2', fg: '#B91C1C', dot: '#DC2626' },
  gold: { bg: '#FBF3DD', fg: '#92660D', dot: GOLD },
  good: { bg: '#E8F3EC', fg: '#2E7D46', dot: '#2E7D46' },
  info: { bg: '#EEF2FF', fg: '#4F46E5', dot: '#6366F1' },
}
function TodayList({ items }) {
  if (!items.length) {
    return (
      <div className="paper-card p-4 flex items-center gap-2.5">
        <span className="w-8 h-8 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: '#E8F3EC' }}><Check size={16} style={{ color: '#2E7D46' }} /></span>
        <p className="font-body text-sm font-semibold" style={{ color: FOREST }}>You’re all caught up — nothing needs you right now.</p>
      </div>
    )
  }
  return (
    <div className="paper-card overflow-hidden">
      <div className="px-4 pt-3 pb-1 flex items-center gap-2">
        <span className="font-display text-sm font-semibold" style={{ color: FOREST }}>Needs you today</span>
        <span className="font-body text-[10px] font-bold px-1.5 py-0.5 rounded-full" style={{ backgroundColor: FOREST, color: 'white' }}>{items.length}</span>
      </div>
      <div>
        {items.map((it) => {
          const t = TODAY_TONE[it.tone] || TODAY_TONE.info
          const Icon = it.Icon
          const Wrap = it.action ? 'button' : 'div'
          return (
            <Wrap key={it.key} onClick={it.action} className="w-full text-left flex items-center gap-3 px-4 py-2.5" style={{ borderTop: '1px solid #EFEDE7', cursor: it.action ? 'pointer' : 'default' }}>
              <span className="w-7 h-7 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: t.bg }}><Icon size={14} style={{ color: t.fg }} /></span>
              <div className="min-w-0 flex-1">
                <p className="font-body text-[13px] font-semibold" style={{ color: FOREST }}>{it.label}</p>
                {it.sub && <p className="font-body text-[11px] truncate" style={{ color: INK_3 }}>{it.sub}</p>}
              </div>
              {it.cta && it.action && <span className="font-body text-[11px] font-bold px-3 py-1.5 rounded-full shrink-0" style={{ backgroundColor: t.bg, color: t.fg }}>{it.cta}</span>}
              {it.action && !it.cta && <ChevronRight size={16} className="shrink-0" style={{ color: INK_3 }} />}
            </Wrap>
          )
        })}
      </div>
    </div>
  )
}

// Inventory count / audit — a phone-friendly count sheet. Enter the physically
// counted quantity per product; the screen shows the variance against the
// computed stock, and "Apply" updates stock and logs each adjustment (who,
// when, from → to) to the audit trail.
function InventoryAudit({ products = [], onSaveProduct, userName = '' }) {
  const [counted, setCounted] = useState({}) // product name -> typed string
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const [history, setHistory] = useState([])
  const [histOpen, setHistOpen] = useState(false)

  useEffect(() => { db.fetchInventoryCounts(50).then(setHistory).catch(() => {}) }, [])

  const needle = q.trim().toLowerCase()
  const list = (products || [])
    .filter((p) => p.name && (!needle || p.name.toLowerCase().includes(needle)))
    .sort((a, b) => a.name.localeCompare(b.name))

  const edits = Object.entries(counted)
    .filter(([, v]) => v !== '' && v != null && Number.isFinite(Number(v)))
    .map(([name, v]) => {
      const p = (products || []).find((x) => x.name === name) || {}
      const prev = Number(p.stock) || 0
      const cv = Number(v)
      return { name, prev, counted: cv, variance: Math.round((cv - prev) * 100) / 100, unit: p.unit || '' }
    })
    .filter((e) => e.variance !== 0)

  const apply = async () => {
    if (!edits.length || busy) return
    setBusy(true); setMsg(null)
    try {
      // Log the count FIRST so "every change is logged" holds: if the write
      // fails (e.g. the table is missing) we abort before touching any stock.
      await db.addInventoryCounts(edits.map((e) => ({ countedBy: userName, product: e.name, prevStock: e.prev, countedStock: e.counted, variance: e.variance, unit: e.unit })))
      for (const e of edits) {
        const p = (products || []).find((x) => x.name === e.name)
        if (p) await onSaveProduct({ ...p, stock: e.counted })
      }
      setCounted({})
      setMsg({ type: 'ok', text: `Updated ${edits.length} product${edits.length !== 1 ? 's' : ''} and logged the count.` })
      db.fetchInventoryCounts(50).then(setHistory).catch(() => {})
    } catch (e) { setMsg({ type: 'err', text: `Couldn't save — ${e.message}` }) }
    setBusy(false)
  }

  const vColor = (v) => (v > 0 ? FERN : RED)
  return (
    <div className="pt-6 pb-28">
      <SectionHeader title="Inventory Count" subtitle="Count the shelf, enter each number, and apply — stock updates and every change is logged." />

      {(() => {
        let total = 0; let priced = 0; let needCount = 0
        ;(products || []).forEach((p) => { const v = productStockValue(p); if (v != null) { total += Math.max(0, v); priced++; if (v < 0) needCount++ } })
        if (!priced) return null
        return (
          <div className="rounded-2xl p-4 text-white shadow-sm mt-3" style={{ backgroundColor: FOREST }}>
            <p className="font-body text-[11px] font-bold uppercase tracking-wide opacity-70">Inventory value on hand</p>
            <p className="font-display text-2xl font-bold mt-0.5">{formatMoney(total)}</p>
            <p className="font-body text-[10px] opacity-70">{priced} priced product{priced !== 1 ? 's' : ''} · stock × case price{needCount > 0 ? ` · ${needCount} need a count` : ''}</p>
          </div>
        )
      })()}

      <div className="relative my-3">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products…" className="w-full border border-slate-200 rounded-full pl-9 pr-3 py-2 text-sm font-body bg-white" />
      </div>

      <div className="space-y-1.5">
        {list.map((p) => {
          const prev = Number(p.stock) || 0
          const raw = counted[p.name]
          const has = raw !== '' && raw != null && Number.isFinite(Number(raw))
          const v = has ? Math.round((Number(raw) - prev) * 100) / 100 : null
          return (
            <div key={p.name} className="bg-white rounded-2xl border border-black/5 p-3 flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-body text-[13.5px] font-bold truncate" style={{ color: FOREST }}>{p.name}</p>
                <p className="font-body text-[11px]" style={{ color: prev < 0 ? RED : INK_3 }}>On hand: {prev < 0 ? `${formatNumber(prev)}${p.unit ? ` ${p.unit}` : ''} (count needed)` : `${prev}${p.unit ? ` ${p.unit}` : ''}`}</p>
              </div>
              {v != null && v !== 0 && (
                <span className="font-body text-[12px] font-bold tabular-nums whitespace-nowrap" style={{ color: vColor(v) }}>{v > 0 ? '+' : ''}{v}</span>
              )}
              <input inputMode="decimal" value={raw ?? ''} onChange={(e) => setCounted((m) => ({ ...m, [p.name]: e.target.value }))}
                placeholder="count" className="w-20 shrink-0 rounded-lg px-2 py-2 text-base text-center tabular-nums" style={{ border: `1px solid ${HAIR}`, background: 'white', color: INK }} />
            </div>
          )
        })}
        {list.length === 0 && <p className="font-body text-sm text-center py-6" style={{ color: INK_3 }}>No products match “{q}”.</p>}
      </div>

      {history.length > 0 && (
        <div className="mt-5">
          <button onClick={() => setHistOpen((o) => !o)} className="font-body text-[12px] font-bold" style={{ color: FERN }}>
            {histOpen ? 'Hide' : 'Show'} recent counts ({history.length})
          </button>
          {histOpen && (
            <div className="mt-2 space-y-1">
              {history.slice(0, 40).map((h) => (
                <div key={h.id} className="flex items-center gap-2 text-[11px] font-body py-1 border-b" style={{ borderColor: '#F1F3EF', color: INK_2 }}>
                  <span className="font-bold" style={{ color: FOREST }}>{h.product}</span>
                  <span>{h.prevStock} → {h.countedStock}{h.unit ? ` ${h.unit}` : ''}</span>
                  <span className="font-bold" style={{ color: vColor(h.variance) }}>({h.variance > 0 ? '+' : ''}{h.variance})</span>
                  <span className="flex-1" />
                  <span style={{ color: INK_3 }}>{fmtDate(String(h.countedAt).slice(0, 10))}{h.countedBy ? ` · ${h.countedBy}` : ''}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Apply bar */}
      {edits.length > 0 && (
        <div className="fixed bottom-0 left-0 right-0 z-40 p-3" style={{ background: 'linear-gradient(to top, rgba(0,0,0,0.08), transparent)' }}>
          <div className="max-w-xl mx-auto bg-white rounded-2xl border-2 shadow-xl p-3 flex items-center gap-3" style={{ borderColor: GOLD }}>
            <p className="font-body text-[12px] flex-1" style={{ color: INK_2 }}>
              <b style={{ color: FOREST }}>{edits.length}</b> change{edits.length !== 1 ? 's' : ''} to apply
            </p>
            <button onClick={() => setCounted({})} className="font-body text-[12px] font-bold px-3 py-2 rounded-full" style={{ color: INK_3 }}>Clear</button>
            <button onClick={apply} disabled={busy} className="font-body text-sm font-bold px-4 py-2 rounded-full text-white disabled:opacity-50 flex items-center gap-2" style={{ background: FOREST }}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : null}{busy ? 'Saving…' : 'Apply counts'}
            </button>
          </div>
        </div>
      )}
      {msg && <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 text-white px-4 py-2.5 rounded-full shadow-xl text-sm font-body" style={{ backgroundColor: msg.type === 'err' ? RED : INK }}>{msg.text}</div>}
    </div>
  )
}

// Compliance completeness — the per-sheet "missing for an inspection record"
// check, run across the whole library. Shows nothing when everything's on file;
// otherwise lists products and people with paperwork gaps, recently-used first.
function ComplianceCard({ products = [], sheets = [], licenses = {}, onGoSettings }) {
  const [open, setOpen] = useState(false)
  const gaps = useMemo(() => libraryComplianceGaps(products, sheets, licenses), [products, sheets, licenses])
  if (!gaps.total) return null
  const shown = open ? gaps.productGaps : gaps.productGaps.slice(0, 5)
  return (
    <section>
      <div className="rounded-2xl border-2 p-4" style={{ background: '#FEF3DD', borderColor: '#FDE9C8' }}>
        <div className="flex items-start gap-2.5">
          <AlertTriangle size={18} className="shrink-0 mt-0.5" style={{ color: '#92660D' }} />
          <div className="flex-1 min-w-0">
            <p className="font-body text-sm font-bold" style={{ color: '#92660D' }}>
              Compliance records — {gaps.total} gap{gaps.total !== 1 ? 's' : ''} to fill
            </p>
            <p className="font-body text-[12px] mt-0.5" style={{ color: '#92660D' }}>
              Missing paperwork an inspector or EMS crew would ask for{gaps.recentGapCount > 0 ? `, including ${gaps.recentGapCount} product${gaps.recentGapCount !== 1 ? 's' : ''} you've used in the last year` : ''}.
            </p>

            <div className="mt-2.5 space-y-1">
              {shown.map((g) => (
                <div key={g.name} className="flex items-center gap-2 flex-wrap">
                  {g.used && <span className="font-body text-[9px] font-bold px-1.5 py-0.5 rounded-full shrink-0" style={{ background: '#FBEAE7', color: RED }}>USED</span>}
                  <span className="font-body text-[12.5px] font-bold" style={{ color: FOREST }}>{g.name}</span>
                  <span className="font-body text-[11px]" style={{ color: '#92660D' }}>{g.missing.join(' · ')}</span>
                </div>
              ))}
              {!open && gaps.productGaps.length > 5 && (
                <button onClick={() => setOpen(true)} className="font-body text-[11px] font-bold underline" style={{ color: '#92660D' }}>
                  +{gaps.productGaps.length - 5} more product{gaps.productGaps.length - 5 !== 1 ? 's' : ''}
                </button>
              )}
              {gaps.peopleGaps.map((p) => (
                <div key={p.name} className="flex items-center gap-2 flex-wrap">
                  <span className="font-body text-[12.5px] font-bold" style={{ color: FOREST }}>{p.name}</span>
                  <span className="font-body text-[11px]" style={{ color: '#92660D' }}>{p.missing.join(' · ')}</span>
                </div>
              ))}
            </div>

            {onGoSettings && (
              <button onClick={onGoSettings} className="mt-3 font-body text-[12px] font-bold px-3 py-1.5 rounded-full inline-flex items-center gap-1" style={{ background: '#fff', border: '1px solid #FDE9C8', color: '#92660D' }}>
                Fix in Settings <ChevronRight size={13} />
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

function Dashboard({ sheets, pending, approved, todaySheets, products, areas, onOpen, onNew, onSeeAll, manage, programApps = [], onCreateFromProgram, location, courseInfo, onGoWeather, onGo, homeMode, applicatorLicenses = {}, onGoSettings }) {
  // Home is a read-only overview — the create-a-spray-sheet affordances live on
  // the Annual Program and Spray Sheets screens, not here.
  const create = manage && !homeMode
  // Low on stock, or over-used into the negative (which always needs attention,
  // threshold or not — it means more went out than the app knew you had).
  const lowStock = (products || []).filter((p) => (Number(p.stock) || 0) < 0 || (p.lowStockThreshold > 0 && (p.stock || 0) <= p.lowStockThreshold))
  const today = localDateISO()

  // ── Live weather for the spray-window strip + season GDD for PGR timing.
  // Best-effort: the dashboard still renders everything else if this fails.
  const hasLocation = location?.lat != null
  const [wx, setWx] = useState(() => {
    const cached = readWxCache(location?.lat, location?.lng, today)
    return { current: null, todayWindow: null, season: cached?.season || [], breakdownTemps: cached?.breakdownTemps || [], forecast: [] }
  })
  useEffect(() => {
    if (!hasLocation) return
    let cancelled = false
    // On a location change, drop the previous location's readings first so we
    // never show (e.g.) DC's soil temp or GDD under a Chicago location while the
    // refetch lands — reseed from this location's own cache if we have it.
    const cached = readWxCache(location.lat, location.lng, today)
    setWx({ current: null, todayWindow: null, season: cached?.season || [], breakdownTemps: cached?.breakdownTemps || [], forecast: [] })
    // Fire all four independently and in parallel — each updates the dashboard as
    // soon as it lands. (They used to run one-after-another, so Growth-Reg timing,
    // which needs the season data, had to wait behind the other calls — the lag
    // the crew saw before the PGR card filled in.)
    ;(async () => {
      try {
        const data = await fetchWeather(location.lat, location.lng)
        const daily = dailyFromHourly(data)
        // US courses: NWS blend (NBM) so forecast highs match the phone. No-op elsewhere.
        const nbm = await fetchNbmForecast(location.lat, location.lng)
        let todayRow = daily.find((d) => d.date === today) || daily[0] || null
        const nbmToday = nbm.find((d) => d.date === today)
        if (todayRow && nbmToday) todayRow = { ...todayRow, tMax: nbmToday.tMax, tMin: nbmToday.tMin }
        // The daily block carries the next ~14 days too — kept for projecting the
        // Growth-Reg reapply date from upcoming weather.
        const forecast = overlayForecastTemps(dailyFromForecastBlock(data), nbm)
        if (!cancelled) setWx((w) => ({ ...w, todayWindow: todayRow ? { ...todayRow, spray: sprayWindow(todayRow) } : null, forecast }))
      } catch { /* ignore */ }
    })()
    ;(async () => { try { const c = await fetchCurrent(location.lat, location.lng); if (!cancelled) setWx((w) => ({ ...w, current: c })) } catch { /* ignore */ } })()
    ;(async () => { try { const s = await fetchSeasonDaily(location.lat, location.lng); if (!cancelled) { setWx((w) => ({ ...w, season: s })); writeWxCache(location.lat, location.lng, today, { season: s }) } } catch { /* ignore */ } })()
    ;(async () => { try { const bt = await fetchBreakdownTemps(location.lat, location.lng); if (!cancelled) { setWx((w) => ({ ...w, breakdownTemps: bt })); writeWxCache(location.lat, location.lng, today, { breakdownTemps: bt }) } } catch { /* ignore */ } })()
    return () => { cancelled = true }
  }, [hasLocation, location?.lat, location?.lng, today])

  // ── Recent fungicide sprays, per area — a plain record of what went down and
  // what it covers, newest first (the superintendent judges coverage himself).
  const fungLog = manage ? fungicideLogByArea(sheets, products) : []

  // ── Soil-temp application timing — nudge when a window opens (toggle, per device).
  const soilNow = currentSoilTemp(wx.breakdownTemps)
  const soilTrendDir = soilTrend(wx.breakdownTemps)
  const openWins = manage && soilNow != null ? openWindows(soilNow, soilTrendDir) : []
  const [timingNudge, setTimingNudge] = useState(() => {
    if (typeof window === 'undefined') return true
    try { const v = window.localStorage.getItem('soilTimingNudge'); return v === null ? true : v === '1' } catch { return true }
  })
  const toggleTimingNudge = () => setTimingNudge((v) => {
    const nv = !v
    try { window.localStorage.setItem('soilTimingNudge', nv ? '1' : '0') } catch { /* ignore */ }
    return nv
  })

  // ── PGR reapply timing — the classic Primo/Anuew model: 200 GDD, base 0°C.
  // The daily temps are °F, so we accumulate GDD base 32°F and convert to °C
  // (÷1.8) for display against the familiar 200 target.
  const PGR_TARGET = 200 // GDD, base 0°C
  const pgrRows = (() => {
    if (!manage || !wx.season.length) return []
    // Growth suppression comes from true PGRs AND DMI (FRAC 3) fungicides, which
    // also regulate growth — so both reset the "GDD since suppression" clock.
    const supMap = suppressionMap(products)
    if (Object.keys(supMap).length === 0) return []
    // A future-dated sheet (marked sprayed but planned ahead) hasn't gone out
    // yet, so it must not reset the growth-reg clock until its own date.
    const todayIso = localDateISO()
    const lastByArea = {}
    const areaHasPGR = {} // only areas actually running a PGR program get tracked
    ;(sheets || [])
      .filter((s) => sheetApplied(s) && s.date && s.date <= todayIso)
      .forEach((s) => {
        const sup = (s.products || []).filter((p) => supMap[p.product])
        if (sup.length === 0) return
        if (sup.some((p) => supMap[p.product] === 'pgr')) areaHasPGR[s.area] = true
        const dmiOnly = sup.every((p) => supMap[p.product] === 'dmi')
        if (!lastByArea[s.area] || s.date > lastByArea[s.area].date) lastByArea[s.area] = { date: s.date, products: sup.map((p) => p.product), dmiOnly }
      })
    // Only show areas with a real PGR program. A DMI fungicide (e.g. on the rough)
    // regulates growth, so it shifts the clock where you already run a PGR — but
    // it should NOT create a growth-reg task for a fungicide-only area.
    return Object.keys(lastByArea).filter((area) => areaHasPGR[area]).map((area) => {
      const last = lastByArea[area]
      const gddF = gddSince(wx.season, last.date, 32)
      const gdd = gddF == null ? null : Math.round(gddF / 1.8) // °F-GDD → °C-GDD
      const pct = gdd != null && PGR_TARGET > 0 ? Math.min(100, Math.round((gdd / PGR_TARGET) * 100)) : 0
      const status = gdd == null ? 'none' : gdd >= PGR_TARGET ? 'due' : gdd >= PGR_TARGET * 0.8 ? 'soon' : 'ok'
      // Projected reapply date from the upcoming forecast — remaining °C-GDD is
      // converted back to °F (×1.8) because the forecast walker works in °F.
      const est = gdd == null ? null : projectGddReachDate((PGR_TARGET - gdd) * 1.8, wx.forecast, 32, today)
      return { area, last, gdd, pct, status, est }
    }).sort((a, b) => (b.gdd ?? -1) - (a.gdd ?? -1))
  })()
  const pgrAlerts = pgrRows.filter((r) => r.status === 'due' || r.status === 'soon').length

  // Planned applications coming up in the next 7 days that haven't been turned
  // into a spray sheet yet, grouped into one card per area + day.
  const horizon = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  const upcomingGroups = (() => {
    const due = (programApps || []).filter((a) => !a.linkedSheetId && a.plannedDate && a.plannedDate >= today && a.plannedDate <= horizon)
    const map = {}
    due.forEach((a) => {
      const key = `${a.plannedDate}|${a.area}`
      if (!map[key]) map[key] = { date: a.plannedDate, area: a.area, items: [] }
      map[key].items.push(a)
    })
    return Object.values(map).sort((x, y) => x.date.localeCompare(y.date))
  })()

  const attention = []
  if (pending.length > 0) attention.push({ label: `${pending.length} awaiting approval`, tone: 'warn' })
  if (pgrAlerts > 0) attention.push({ label: `${pgrAlerts} PGR reapply due`, tone: 'warn' })
  if (lowStock.length > 0) attention.push({ label: `${lowStock.length} product${lowStock.length > 1 ? 's' : ''} low on stock`, tone: 'bad' })

  // The consolidated "needs you today" list — same signals, one prioritized place.
  const plural = (n) => (n === 1 ? '' : 's')
  const pgrDue = pgrRows.filter((r) => r.status === 'due').length
  const pgrSoon = pgrRows.filter((r) => r.status === 'soon').length
  const todayItems = []
  if (pending.length) todayItems.push({ key: 'appr', tone: 'warn', Icon: ClipboardList, label: `${pending.length} sheet${plural(pending.length)} awaiting approval`, sub: 'Not live on the crew’s iPads until you approve', cta: 'Review', action: onGo ? () => onGo('list') : undefined })
  if (create && upcomingGroups.length) todayItems.push({ key: 'plan', tone: 'gold', Icon: Calendar, label: `${upcomingGroups.length} planned spray day${plural(upcomingGroups.length)} in the next 7 days`, sub: 'Turn the program into spray sheets — see below' })
  if (pgrDue || pgrSoon) todayItems.push({ key: 'pgr', tone: pgrDue ? 'warn' : 'info', Icon: TrendingUp, label: [pgrDue && `${pgrDue} PGR reapply due`, pgrSoon && `${pgrSoon} coming soon`].filter(Boolean).join(' · '), sub: 'Growth-regulator timing — details below' })
  if (openWins.length) todayItems.push({ key: 'soil', tone: 'good', Icon: Thermometer, label: `${openWins.length} soil-temp window${plural(openWins.length)} open`, sub: openWins.map((w) => w.label).join(', ') })
  if (lowStock.length) todayItems.push({ key: 'stock', tone: 'bad', Icon: AlertTriangle, label: `${lowStock.length} product${plural(lowStock.length)} low on stock`, sub: lowStock.slice(0, 3).map((p) => p.name).join(', ') + (lowStock.length > 3 ? '…' : ''), cta: 'Order', action: onGo ? () => onGo('chemicals') : undefined })

  return (
    <div className="pt-6 space-y-6">
      {manage && (
        <div className="flex justify-between items-center gap-2 -mb-2">
          {onNew ? (
            <button onClick={onNew} className="font-body text-xs font-bold px-3.5 py-2 rounded-full flex items-center gap-1.5 text-white" style={{ backgroundColor: FOREST }}>
              <Plus size={14} /> New spray sheet
            </button>
          ) : <span />}
          <a href="/command" target="_blank" rel="noopener noreferrer" className="font-body text-[11px] font-bold px-3 py-1.5 rounded-full flex items-center gap-1.5 border" style={{ color: FOREST, borderColor: '#E2E8F0', backgroundColor: 'white' }} title="Open the wide Command Center on a monitor or shop TV">
            <BarChart3 size={13} /> Command Center ↗
          </a>
        </div>
      )}

      {/* Morning briefing — spray window (the action list lives in TodayList below) */}
      {manage && (
        <SprayWindowStrip current={wx.current} today={wx.todayWindow} hasLocation={hasLocation} attention={[]} onGoWeather={onGoWeather} />
      )}

      {/* Needs you today — one prioritized action list */}
      {manage && <TodayList items={todayItems} />}

      {/* Stats cluster — one connected instrument panel, scans across full width */}
      <div className="paper-card stat-cluster grid grid-cols-4 overflow-hidden">
        <StatCard icon={<ClipboardList size={16} />} label="Pending Approval" value={pending.length} accent={pending.length > 0 ? '#B45309' : FERN} onClick={onGo ? () => onGo('list') : undefined} />
        <StatCard icon={<ShieldCheck size={16} />} label="Approved" value={approved.length} accent={FERN} onClick={onGo ? () => onGo('list') : undefined} />
        <StatCard icon={<Droplet size={16} />} label="Today" value={todaySheets.length} accent={GOLD} onClick={onGo ? () => onGo('list') : undefined} />
        <StatCard icon={<AlertTriangle size={16} />} label="Low Stock" value={lowStock.length} accent={lowStock.length > 0 ? '#DC2626' : FERN} onClick={onGo ? () => onGo(manage ? 'chemicals' : 'inventory') : undefined} />
      </div>

      {/* Wide split — the day's work in a broad main column, quick-glance boxes
          off to the side so information scans across instead of down. */}
      <div className="lg:grid lg:grid-cols-3 lg:gap-6 lg:items-start space-y-6 lg:space-y-0">
        {/* ── MAIN column ─────────────────────────────────────────────── */}
        <div className="lg:col-span-2 space-y-6">
          {/* Calendar — upcoming (planned) and past (actual) sprays at a glance.
              Tapping a day's entry opens its sheet: a saved sheet opens as-is; a
              planned program day opens as an editable draft (nothing persists until
              saved, so Home stays a safe read-only overview). */}
          <SprayCalendar
            sheets={sheets}
            products={products}
            programApps={manage ? programApps : []}
            onOpenSheet={onOpen}
            onCreateFromProgram={manage ? onCreateFromProgram : undefined}
          />

          {/* Compliance completeness — paperwork gaps across the whole library */}
          {manage && <ComplianceCard products={products} sheets={sheets} licenses={applicatorLicenses} onGoSettings={onGoSettings} />}

          {/* Product performance — one unified residual tracker (days + GDD), by area */}
          {manage && (
            <ProductPerformance sheets={sheets} products={products} daily={wx.season} location={location} courseInfo={courseInfo} />
          )}

          {/* From the Program — turn the plan into spray sheets */}
          {create && upcomingGroups.length > 0 && (
            <section>
              <SectionHeader title="From the Program" subtitle="Planned in the next 7 days — tap to start a spray sheet" />
              <div className="space-y-2">
                {upcomingGroups.map((g) => (
                  <div key={`${g.date}|${g.area}`} className="paper-card p-4 flex items-center justify-between gap-3" style={{ borderColor: '#E8CE92' }}>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="font-body text-[11px] font-bold flex items-center gap-1 tnum" style={{ color: '#92660D' }}>
                          <Calendar size={11} />{new Date(g.date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                        </span>
                        <span className="font-body text-sm font-semibold truncate" style={{ color: FOREST }}>{g.area}</span>
                      </div>
                      <p className="font-body text-[11px] truncate" style={{ color: INK_3 }}>
                        {g.items.map((a) => a.product).join(', ')}
                      </p>
                    </div>
                    <button onClick={() => onCreateFromProgram(g.items)} className="font-body text-xs font-bold px-3.5 py-2 rounded-full text-white shrink-0 flex items-center gap-1.5" style={{ backgroundColor: FOREST }}>
                      <Plus size={13} /> Create sheet
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {pending.length > 0 && (
            <section>
              <SectionHeader title="Awaiting Approval" subtitle="Sent to the Director — not yet live on iPads" />
              <div className="space-y-2">
                {pending.map((s) => <SheetRow key={s.id} sheet={s} onClick={() => onOpen(s)} highlight />)}
              </div>
            </section>
          )}

          {sheets.length === 0 && (
            <EmptyState onNew={onNew} manage={create} />
          )}
        </div>

        {/* ── SIDEBAR — quick-glance boxes ────────────────────────────── */}
        <div className="space-y-4">
          {/* 5-day forecast — a normal weather strip with little sun/cloud pics */}
          {manage && hasLocation && wx.forecast.length > 0 && (
            <ForecastStrip forecast={wx.forecast} today={today} onGoWeather={onGoWeather} />
          )}

          {/* Rain — a little year-to-date box; taps through to the full tracker */}
          {manage && hasLocation && wx.season.length > 0 && (() => {
            const rain = buildRainYear(wx.season, wx.forecast, courseInfo?.rainOverrides || {}, today, courseInfo?.rainDaily || {})
            return (
              <button onClick={onGoWeather} className="w-full paper-card p-4 text-left transition">
                <div className="flex items-center gap-2 mb-2">
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ backgroundColor: '#E8EEF6' }}>
                    <CloudRain size={16} style={{ color: '#3A6187' }} />
                  </div>
                  <p className="eyebrow">Rain · {rain.year}</p>
                </div>
                <p className="font-display text-2xl font-bold leading-none tnum" style={{ color: FOREST }}>{rain.ytd.toFixed(2)}"</p>
                <p className="font-body text-[11px] mt-0.5" style={{ color: INK_3 }}>year to date</p>
                <div className="mt-2.5 pt-2.5 flex items-center justify-between" style={{ borderTop: `1px solid ${HAIR}` }}>
                  <span className="font-body text-[11px]" style={{ color: INK_3 }}>Last 30 days ›</span>
                  <span className="font-body text-sm font-bold tnum" style={{ color: INK_2 }}>{rain.last30.toFixed(2)}"</span>
                </div>
              </button>
            )
          })()}

          {/* Soil-temp timing nudge — a window is open based on current soil temp */}
          {manage && timingNudge && openWins.length > 0 && (
            <div className="rounded-[10px] p-4" style={{ backgroundColor: '#EEF4EF', border: `1px solid #CFE0D5` }}>
              <div className="flex items-start justify-between gap-2 mb-1.5">
                <p className="font-body text-sm font-bold flex items-center gap-1.5" style={{ color: FERN }}>
                  <Sprout size={15} /> Soil <span className="tnum">{soilNow}°F</span> — good timing
                </p>
                <button onClick={toggleTimingNudge} className="font-body text-[10px] font-bold shrink-0" style={{ color: INK_3 }} title="Turn off this nudge">Hide</button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {openWins.map((w) => (
                  <span key={w.id} className="font-body text-[11px] font-semibold px-2.5 py-1 rounded-md" style={{ backgroundColor: PAPER, color: FERN, border: `1px solid #DCE8E0` }}>{w.label}</span>
                ))}
              </div>
              <p className="font-body text-[10px] mt-2" style={{ color: INK_3 }}>Based on your current 2&quot; soil temperature. See Turf → Timing for the full list.</p>
            </div>
          )}

          {/* Low stock — running low, order soon */}
          {manage && lowStock.length > 0 && (
            <div className="paper-card overflow-hidden" style={{ borderColor: '#E9C9C2' }}>
              <p className="eyebrow px-4 pt-3.5 pb-1 flex items-center gap-1.5" style={{ color: '#C0392B' }}><AlertTriangle size={12} /> Low Stock</p>
              {lowStock.map((p) => (
                <div key={p.name} className="flex items-center justify-between px-4 py-2.5" style={{ borderTop: `1px solid ${HAIR}` }}>
                  <span className="font-body text-sm truncate mr-2" style={{ color: INK_2 }}>{p.name}</span>
                  <span className="font-body text-xs font-bold tnum shrink-0" style={{ color: '#C0392B' }}>{(Number(p.stock) || 0) < 0 ? `short ${Math.abs(p.stock)} ${p.unit} — recount` : `${p.stock} ${p.unit} left`}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// One cell of the instrument-panel stat cluster (the wrapping .paper-card and
// hairline dividers live in the Dashboard grid).
function StatCard({ icon, label, value, accent, onClick }) {
  const inner = (
    <>
      <div className="flex items-center gap-1.5 mb-2" style={{ color: accent }}>{icon}{onClick && <ChevronRight size={13} className="ml-auto" style={{ color: INK_3 }} />}</div>
      <p className="font-display text-3xl font-semibold tnum" style={{ color: FOREST }}>{value}</p>
      <p className="font-body text-[11px] mt-0.5 leading-tight" style={{ color: INK_3 }}>{label}</p>
    </>
  )
  if (onClick) return <button onClick={onClick} className="p-4 text-left w-full transition hover:bg-black/[0.02] active:bg-black/[0.04]">{inner}</button>
  return <div className="p-4">{inner}</div>
}

// Morning briefing strip: live conditions + today's 6am–noon spray window, plus
// a row of "needs attention" chips so the day's priorities read at a glance.
const WINDOW_STYLE = {
  good: { bg: '#E8F3EC', fg: FERN, dot: FERN, label: 'Good window' },
  caution: { bg: '#FEF3DD', fg: '#92660D', dot: '#D97706', label: 'Caution' },
  poor: { bg: '#FEE2E2', fg: '#B91C1C', dot: '#DC2626', label: 'Poor window' },
}
function SprayWindowStrip({ current, today, hasLocation, attention = [], onGoWeather, sky = '' }) {
  const win = today?.spray?.level ? WINDOW_STYLE[today.spray.level] : null
  const toneColor = { bad: '#DC2626', warn: '#92660D', ok: FERN }
  return (
    <div className="rounded-[10px] overflow-hidden" style={{ border: `1px solid ${HAIR}` }}>
      {/* Clubhouse identity band — dark forest with a gold hairline beneath */}
      <button onClick={onGoWeather} className="w-full text-left" style={{ backgroundColor: FOREST, borderBottom: `2px solid ${GOLD_SOFT}` }}>
        <div className="px-4 py-3.5 flex items-center justify-between gap-3 text-white">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="flex items-center gap-1.5 shrink-0">
              <Thermometer size={16} style={{ color: GOLD }} />
              <span className="font-display text-xl font-semibold tnum">
                {current?.temp ? `${current.temp}°` : hasLocation ? '—' : 'Set location'}
              </span>
            </div>
            {current && (current.wind || current.humidity) && (() => {
              const skyLabel = sky || (today?.code != null ? (weatherCodeInfo(today.code)?.label || '') : '')
              return (
                <span className="font-body text-[11px] opacity-70 flex items-center gap-2 min-w-0 truncate">
                  {skyLabel && <span>{skyLabel}</span>}
                  {current.wind && <span className="flex items-center gap-1 tnum"><Wind size={11} />{current.wind} mph{current.windDir ? ` ${current.windDir}` : ''}</span>}
                  {current.humidity && <span className="tnum">{current.humidity}% RH</span>}
                </span>
              )
            })()}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {win ? (
              <span className="font-body text-[11px] font-bold px-2.5 py-1 rounded-full flex items-center gap-1.5" style={{ backgroundColor: win.bg, color: win.fg }}>
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: win.dot }} />
                {win.label}
              </span>
            ) : (
              <span className="font-body text-[11px] opacity-60">Spray window</span>
            )}
            <ChevronRight size={15} className="opacity-50" />
          </div>
        </div>
      </button>
      {win && today?.spray?.reasons?.length > 0 && (
        <div className="px-4 py-2 font-body text-[11px]" style={{ backgroundColor: PAPER, color: INK_2, borderBottom: `1px solid ${HAIR}` }}>
          6am–noon: {today.spray.reasons.join(' · ')}
        </div>
      )}
      {attention.length > 0 && (
        <div className="px-4 py-2.5 flex flex-wrap gap-1.5" style={{ backgroundColor: PAPER }}>
          {attention.map((a, i) => (
            <span key={i} className="font-body text-[11px] font-semibold px-2.5 py-1 rounded-md flex items-center gap-1.5" style={{ backgroundColor: CREAM, color: toneColor[a.tone] || FERN, border: `1px solid ${HAIR}` }}>
              <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: toneColor[a.tone] || FERN }} />
              {a.label}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

// A little weather picture for a forecast day — sun, cloud, rain, etc. — mapped
// from the WMO code the weather service returns (via weatherCodeInfo).
const WX_ICON = {
  sun: { Icon: Sun, color: '#E0A82E' },
  partly: { Icon: CloudSun, color: '#D9A441' },
  cloud: { Icon: Cloud, color: '#7C8B93' },
  fog: { Icon: CloudFog, color: '#8A97A0' },
  drizzle: { Icon: CloudDrizzle, color: '#4E86B4' },
  rain: { Icon: CloudRain, color: '#3A6187' },
  snow: { Icon: CloudSnow, color: '#6FA0C4' },
  storm: { Icon: CloudLightning, color: '#7B5EA7' },
}
function WeatherIcon({ k, size = 22 }) {
  const w = WX_ICON[k] || WX_ICON.cloud
  const I = w.Icon
  return <I size={size} style={{ color: w.color }} />
}

// Compact 5-day forecast — a normal weather strip (little sun/cloud pictures +
// high/low) for the dashboard sidebar. Deliberately light on detail; the full
// numbers live on the Weather screen.
function ForecastStrip({ forecast = [], today, onGoWeather }) {
  const days = (forecast || []).filter((d) => d.date >= today).slice(0, 5)
  if (days.length === 0) return null
  return (
    <button onClick={onGoWeather} className="w-full paper-card p-3.5 text-left transition">
      <div className="flex items-center justify-between mb-2.5">
        <p className="eyebrow flex items-center gap-1.5"><CloudSun size={12} style={{ color: '#D9A441' }} /> 5-Day Forecast</p>
        <ChevronRight size={13} style={{ color: INK_3 }} />
      </div>
      <div className="flex items-stretch justify-between gap-1">
        {days.map((d, i) => {
          const info = weatherCodeInfo(d.code)
          const label = i === 0 ? 'Today' : new Date(d.date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short' })
          const wet = d.precipProb != null && d.precipProb >= 30
          return (
            <div key={d.date} className="flex flex-col items-center gap-1 flex-1 min-w-0" title={info.label}>
              <span className="font-body text-[10px] font-bold" style={{ color: i === 0 ? FOREST : INK_3 }}>{label}</span>
              <WeatherIcon k={info.key} size={22} />
              <span className="font-body text-[13px] font-bold tnum leading-none" style={{ color: FOREST }}>{d.tMax != null ? `${Math.round(d.tMax)}°` : '—'}</span>
              <span className="font-body text-[10px] tnum leading-none" style={{ color: INK_3 }}>{d.tMin != null ? `${Math.round(d.tMin)}°` : ''}</span>
              <span className="font-body text-[9px] font-semibold tnum leading-none" style={{ color: wet ? '#3A6187' : 'transparent' }}>{wet ? `${d.precipProb}%` : '0'}</span>
            </div>
          )
        })}
      </div>
    </button>
  )
}

// Recent fungicide sprays — a plain record, per area, newest first: what went
// down, when (and how long ago), and the diseases those products typically
// control. No status/countdown — the superintendent reads the history and
// judges coverage himself.
function agoLabel(since) {
  if (since == null) return ''
  if (since <= 0) return 'today'
  if (since === 1) return 'yesterday'
  return `${since} days ago`
}
function FungicideLogCard({ areas }) {
  return (
    <section>
      <SectionHeader title="Recent Fungicide Sprays" subtitle="What you've put down lately, by area — and the diseases each spray typically covers" />
      <div className="paper-card p-4 space-y-4">
        {areas.map((a) => (
          <div key={a.area}>
            <p className="font-body text-sm font-bold mb-1.5" style={{ color: FOREST }}>{a.area}</p>
            <div className="space-y-2">
              {a.sprays.map((s) => (
                <div key={s.date} className="rounded-lg px-3 py-2" style={{ backgroundColor: PAPER_2 }}>
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="font-body text-[13px] font-semibold leading-tight" style={{ color: FOREST }}>{s.products.join(', ')}</p>
                    <span className="font-body text-[11px] tnum shrink-0" style={{ color: INK_3 }}>{fmtDate(s.date)} · {agoLabel(s.since)}</span>
                  </div>
                  {s.diseases.length > 0 && (
                    <p className="font-body text-[11px] leading-snug mt-1" style={{ color: FERN }}>
                      <span className="font-bold uppercase tracking-wide text-[9px]" style={{ color: INK_3 }}>Covers </span>
                      {s.diseases.join(' · ')}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <p className="font-body text-[10px] mt-1.5" style={{ color: INK_3 }}>
        Diseases shown are the typical targets for each product (from the Chemical Library) — a memory aid, not a lab test.
      </p>
    </section>
  )
}

// PGR reapply timing — compact version of the Turf module's growth-reg tracker,
// surfaced on the dashboard so timing lives next to the day's other priorities.
function PgrTimingCard({ rows, target }) {
  const st = { due: { bg: '#FEE2E2', fg: '#B91C1C', bar: '#DC2626', label: 'Reapply now' }, soon: { bg: '#FEF3DD', fg: '#92660D', bar: '#D97706', label: 'Soon' }, ok: { bg: '#E8F3EC', fg: FERN, bar: FERN, label: 'On track' } }
  return (
    <section>
      <SectionHeader title="Growth-Reg Timing" subtitle={`GDD since the last growth-suppressing spray — PGR or DMI fungicide (base 0°C) · target ~${target}`} />
      <div className="paper-card p-4 space-y-3">
        {rows.map((r) => {
          const s = st[r.status] || st.ok
          return (
            <div key={r.area}>
              <div className="flex items-center justify-between mb-1 gap-2">
                <span className="font-body text-sm font-semibold truncate" style={{ color: FOREST }}>{r.area}</span>
                <span className="font-body text-[10px] font-bold px-2 py-0.5 rounded shrink-0 tnum" style={{ backgroundColor: s.bg, color: s.fg }}>
                  {r.gdd} / {target} · {s.label}
                </span>
              </div>
              <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: PAPER_2 }}>
                <div className="h-full rounded-full transition-all" style={{ width: `${Math.max(4, r.pct)}%`, backgroundColor: s.bar }} />
              </div>
              <p className="font-body text-[10px] mt-0.5 truncate" style={{ color: INK_3 }}>Last: {r.last.products.join(', ')}{r.last.dmiOnly && <span className="font-bold" style={{ color: '#6D4AC2' }}> · DMI (also regulates)</span>} · {fmtDate(r.last.date)}</p>
              {r.est && (
                <p className="font-body text-[10px] font-semibold mt-0.5 truncate" style={{ color: r.status === 'due' ? '#B91C1C' : FERN }}>
                  {r.status === 'due' ? 'Reapply now — target reached' : `Est. reapply ~${fmtDate(r.est.date)} (${r.est.days}d, forecast)`}
                </p>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}


function EmptyState({ onNew, manage }) {
  return (
    <div className="paper-card p-10 text-center">
      <Sprout className="mx-auto mb-3" size={28} style={{ color: HAIR }} />
      <p className="font-body text-sm mb-4" style={{ color: INK_3 }}>No spray sheets yet</p>
      {manage && (
        <button onClick={onNew} className="font-body text-xs font-semibold px-4 py-2 rounded-full text-white" style={{ backgroundColor: FOREST }}>
          Create your first sheet
        </button>
      )}
    </div>
  )
}

function SheetRow({ sheet, onClick, highlight }) {
  const productCount = sheet.products?.filter((p) => p.product).length || 0
  return (
    <button
      onClick={onClick}
      className="w-full text-left paper-card p-4 flex items-center justify-between transition active:scale-[0.99]"
      style={highlight ? { borderColor: '#E8CE92', backgroundColor: '#FBF6E9' } : undefined}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 mb-1">
          <p className="font-body font-semibold text-sm truncate" style={{ color: FOREST }}>{sheet.area}</p>
          {sheet.completed ? (
            <span className="font-body text-[9px] font-bold px-2 py-0.5 rounded uppercase tracking-wide" style={{ backgroundColor: '#E8F3EC', color: FERN }}>Sprayed</span>
          ) : (
            <StatusPill status={sheet.status} />
          )}
        </div>
        <div className="flex items-center gap-3 mt-1.5 font-body text-[11px]" style={{ color: INK_3 }}>
          <span className="flex items-center gap-1 tnum"><Calendar size={10} />{fmtDate(sheet.date)}</span>
          {sheet.operator && <span className="flex items-center gap-1"><User size={10} />{sheet.operator}</span>}
          <span className="tnum">{productCount} product{productCount !== 1 ? 's' : ''}</span>
        </div>
      </div>
      <ChevronRight size={16} className="shrink-0 ml-2" style={{ color: HAIR }} />
    </button>
  )
}

function StatusPill({ status }) {
  const styles = status === 'approved' ? { backgroundColor: '#E8F3EC', color: FERN } : { backgroundColor: '#FEF3DD', color: '#92660D' }
  return (
    <span className="font-body text-[9px] font-bold px-2 py-0.5 rounded uppercase tracking-wide" style={styles}>
      {status === 'approved' ? 'Approved' : 'Pending'}
    </span>
  )
}

// ── SHEET LIST ────────────────────────────────────────────────────────────
const SHEET_FILTER_LABELS = { all: 'All', pending: 'Pending', tospray: 'To Spray', completed: 'Completed' }
function matchSheetFilter(s, f) {
  if (f === 'all') return true
  if (f === 'pending') return s.status === 'pending'
  if (f === 'tospray') return s.status === 'approved' && !s.completed
  if (f === 'completed') return !!s.completed
  return true
}

function SheetList({ sheets, allSheets, products, onOpen, onNew, onDelete, onImportHistory, manage, variant = 'manage' }) {
  const [confirmDelete, setConfirmDelete] = useState(null) // sheet pending deletion
  const [histPrev, setHistPrev] = useState(null) // { sheets, count, rowCount, error, fileName, dupCount, newCount, unknownNames, skip:Set }
  const [histBusy, setHistBusy] = useState(false)
  const histFileRef = useRef(null)

  const onHistFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const { parseSprayHistory, annotateSprayImport } = await import('@/lib/importXlsx')
      const res = parseSprayHistory(await file.arrayBuffer())
      if (res.error || !res.sheets?.length) { setHistPrev({ ...res, fileName: file.name }); return }
      // Canonicalize product names (aliases) + flag likely duplicates and
      // products not yet in the library. Duplicates default to skip.
      const ann = annotateSprayImport(res.sheets, allSheets || [], products || [])
      const skip = new Set(ann.sheets.map((s, i) => (s._skip ? i : -1)).filter((i) => i >= 0))
      setHistPrev({ ...res, sheets: ann.sheets, dupCount: ann.dupCount, newCount: ann.newCount, unknownNames: ann.unknownNames, skip, fileName: file.name })
    } catch {
      setHistPrev({ sheets: [], count: 0, error: 'Could not read that file. Make sure it is a .xlsx spreadsheet.', fileName: file.name })
    }
  }
  const toggleSkip = (i) => setHistPrev((p) => {
    if (!p) return p
    const skip = new Set(p.skip)
    skip.has(i) ? skip.delete(i) : skip.add(i)
    return { ...p, skip }
  })
  const confirmHist = async () => {
    if (!histPrev?.sheets?.length) return
    const skip = histPrev.skip || new Set()
    // Keep only non-skipped sheets, and strip the annotation fields before save.
    const toSave = histPrev.sheets
      .filter((_, i) => !skip.has(i))
      .map(({ _dup, _skip, _unknown, ...s }) => ({ ...s, products: (s.products || []).map(({ _unknown, ...p }) => p) }))
    if (!toSave.length) { setHistPrev(null); return }
    setHistBusy(true)
    try { await onImportHistory(toSave); setHistPrev(null) }
    catch { setHistPrev((p) => ({ ...p, error: 'Could not save the import. Try again.' })) }
    setHistBusy(false)
  }
  const downloadHistTemplate = async () => {
    const XLSX = await import('xlsx')
    const headers = ['Date', 'Area', 'Product', 'Rate', 'Basis', 'Target', 'Applicator', 'Tanks']
    const ex = [
      ['2025-06-14', 'Blue Greens', 'Daconil Action', 1.8, 'oz / M', 'Dollar Spot', 'Jock McPherson', 2],
      ['2025-06-14', 'Blue Greens', 'Primo MAXX', 0.2, 'oz / M', 'Growth Reg', 'Jock McPherson', 2],
      ['2025-06-21', 'Gold Fairways', 'Acelepryn', 8, 'oz / A', 'Grubs', 'Kevin Johnson', 4],
    ]
    const ws = XLSX.utils.aoa_to_sheet([headers, ...ex])
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Spray History')
    XLSX.writeFile(wb, 'spray-history-template.xlsx')
  }
  const CONFIG = {
    manage: { title: 'Spray Sheets', sub: null, keys: ['tospray', 'pending', 'completed', 'all'], initial: 'tospray' },
    tospray: { title: 'To Spray', sub: 'Approved and outstanding — mark them done as you go', keys: [], initial: 'tospray' },
    records: { title: 'Records', sub: 'Completed sprays — open to print or review', keys: [], initial: 'completed' },
  }
  const cfg = CONFIG[variant] || CONFIG.manage
  const [filter, setFilter] = useState(cfg.initial)
  const [q, setQ] = useState('')
  const active = cfg.keys.length ? filter : cfg.initial
  const needle = q.trim().toLowerCase()
  const searchMatch = (s) => !needle || [s.area, s.operator, s.completedBy, s.date, ...(s.products || []).flatMap((p) => [p.product, p.target])].some((v) => String(v || '').toLowerCase().includes(needle))
  const filtered = sheets.filter((s) => matchSheetFilter(s, active) && searchMatch(s))

  // One row per product line, so the export drops straight into a spreadsheet.
  const exportRecordsCsv = () => {
    const rows = [['Date', 'Area', 'Applicator', 'Tanks', 'Product', 'Rate', 'Basis', 'Spraying for', 'Temp F', 'Wind mph', 'Humidity %', 'Wind dir']]
    filtered.forEach((s) => {
      const w = s.weather || {}
      ;(s.products || []).filter((p) => p.product).forEach((p) => {
        rows.push([s.date || '', s.area || '', s.completedBy || s.operator || '', s.tanks ?? '', p.product, p.rate ?? '', p.basis || '', p.target || '', w.temp || '', w.wind || '', w.humidity || '', w.windDir || ''])
      })
    })
    const csv = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    const a = document.createElement('a'); a.href = url; a.download = `spray-records_${new Date().toISOString().slice(0, 10)}.csv`; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <div className="pt-6">
      <div className="flex items-start justify-between gap-2">
        <SectionHeader title={cfg.title} subtitle={cfg.sub} noMargin />
        <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
          {onImportHistory && active === 'completed' && (
            <>
              <button onClick={downloadHistTemplate} className="font-body text-[11px] font-bold px-3 py-2 rounded-full border" style={{ color: FERN, borderColor: '#E2E8F0', backgroundColor: 'white' }}>Template</button>
              <button onClick={() => histFileRef.current?.click()} className="font-body text-xs font-bold px-3.5 py-2 rounded-full flex items-center gap-1.5 border" style={{ color: FOREST, borderColor: FOREST, backgroundColor: 'white' }}>
                <CloudUpload size={14} /> Import Records
              </button>
            </>
          )}
          {manage && onNew && (
            <button onClick={onNew} className="font-body text-xs font-bold px-3.5 py-2 rounded-full flex items-center gap-1.5 text-white" style={{ backgroundColor: FOREST }}>
              <Plus size={14} /> New spray sheet
            </button>
          )}
        </div>
      </div>
      <input ref={histFileRef} type="file" accept=".xlsx,.xls" onChange={onHistFile} className="hidden" />

      {histPrev && (
        <div className="bg-white rounded-2xl border-2 p-4 mt-4 shadow-sm" style={{ borderColor: GOLD }}>
          <p className="font-display text-base font-semibold text-slate-900 mb-1">Import history from “{histPrev.fileName}”</p>
          {histPrev.error ? (
            <p className="font-body text-sm text-red-600 mt-1">{histPrev.error}</p>
          ) : (() => {
            const skip = histPrev.skip || new Set()
            const willImport = histPrev.sheets.filter((_, i) => !skip.has(i)).length
            return (
              <>
                <p className="font-body text-sm text-slate-600">
                  Found <b>{histPrev.rowCount}</b> product line{histPrev.rowCount !== 1 ? 's' : ''} across <b>{histPrev.count}</b> spray day{histPrev.count !== 1 ? 's' : ''}. These import as completed sprays so they feed all your reports. Nothing is deleted.
                </p>
                {(histPrev.dupCount > 0 || histPrev.unknownNames?.length > 0) && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {histPrev.dupCount > 0 && (
                      <span className="font-body text-[11px] font-bold px-2 py-1 rounded-full" style={{ background: '#FBEAE7', color: RED }}>
                        {histPrev.dupCount} look like duplicates — skipped
                      </span>
                    )}
                    {histPrev.unknownNames?.length > 0 && (
                      <span className="font-body text-[11px] font-bold px-2 py-1 rounded-full" style={{ background: '#FDF3DF', color: AMBER }}>
                        {histPrev.unknownNames.length} product{histPrev.unknownNames.length !== 1 ? 's' : ''} not in your library
                      </span>
                    )}
                  </div>
                )}
                {histPrev.unknownNames?.length > 0 && (
                  <p className="font-body text-[11px] mt-1.5" style={{ color: INK_3 }}>
                    Not in the library (they still import, but won’t count for nutrients/AI until added): {histPrev.unknownNames.join(', ')}
                  </p>
                )}
                <div className="mt-3 max-h-60 overflow-y-auto rounded-xl border" style={{ borderColor: '#EEF0EC' }}>
                  {histPrev.sheets.map((s, i) => {
                    const skipped = skip.has(i)
                    return (
                      <label key={i} className="flex items-center gap-2.5 px-3 py-2 border-b last:border-b-0 cursor-pointer" style={{ borderColor: '#F1F3EF', opacity: skipped ? 0.55 : 1 }}>
                        <input type="checkbox" checked={!skipped} onChange={() => toggleSkip(i)} className="shrink-0" />
                        <span className="font-body text-[11px] font-bold whitespace-nowrap" style={{ color: INK_2 }}>{fmtDate(s.date)}</span>
                        <span className="font-body text-[11px] font-semibold truncate" style={{ color: FOREST }}>{s.area}</span>
                        {s._dup && <span className="font-body text-[9px] font-bold px-1.5 py-0.5 rounded-full shrink-0" style={{ background: '#FBEAE7', color: RED }}>DUP</span>}
                        <span className="flex-1" />
                        <span className="font-body text-[10px] whitespace-nowrap" style={{ color: INK_3 }}>{(s.products || []).length} prod</span>
                      </label>
                    )
                  })}
                </div>
                <div className="flex gap-2 pt-3">
                  <button onClick={() => setHistPrev(null)} className="flex-1 py-2.5 rounded-xl text-sm font-semibold font-body text-slate-500 border border-slate-200">Cancel</button>
                  <button onClick={confirmHist} disabled={histBusy || willImport === 0} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white disabled:opacity-60 flex items-center justify-center gap-2" style={{ backgroundColor: FOREST }}>
                    {histBusy ? <Loader2 size={15} className="animate-spin" /> : null}
                    {histBusy ? 'Importing…' : `Import ${willImport} spray day${willImport !== 1 ? 's' : ''}`}
                  </button>
                </div>
              </>
            )
          })()}
          {histPrev.error && (
            <div className="flex gap-2 pt-3">
              <button onClick={() => setHistPrev(null)} className="flex-1 py-2.5 rounded-xl text-sm font-semibold font-body text-slate-500 border border-slate-200">Close</button>
            </div>
          )}
        </div>
      )}

      {cfg.keys.length > 0 && (
        <div className="flex gap-2 mb-4 mt-3 overflow-x-auto pb-1">
          {cfg.keys.map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className="font-body text-xs font-semibold px-3 py-1.5 rounded-full transition whitespace-nowrap"
              style={filter === f ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}
            >
              {SHEET_FILTER_LABELS[f]}
            </button>
          ))}
        </div>
      )}
      {(variant === 'records' || variant === 'manage') && (
        <div className="flex items-center gap-2 mb-3 mt-1">
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by area, product, applicator, date…" className="w-full border border-slate-200 rounded-full pl-9 pr-3 py-2 text-sm font-body bg-white" />
          </div>
          {variant === 'records' && (
            <button onClick={exportRecordsCsv} disabled={!filtered.length} className="font-body text-xs font-bold px-3.5 py-2 rounded-full flex items-center gap-1.5 border disabled:opacity-40 shrink-0" style={{ color: FOREST, borderColor: FOREST, backgroundColor: 'white' }}>
              <CloudUpload size={14} className="rotate-180" /> Export CSV
            </button>
          )}
        </div>
      )}
      {filtered.length === 0 ? (
        <div className="mt-3 bg-white rounded-2xl border border-black/5 p-10 text-center text-slate-400 font-body text-sm shadow-sm">
          {needle ? 'No sheets match your search.' : variant === 'tospray' ? 'Nothing to spray right now — all caught up.' : variant === 'records' ? 'No completed sprays yet.' : 'No sheets match this filter.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-2 mt-3 items-start">
          {filtered.map((s) => (
            <div key={s.id} className="flex items-stretch gap-2">
              <div className="flex-1 min-w-0"><SheetRow sheet={s} onClick={() => onOpen(s)} /></div>
              {onDelete && (
                <button onClick={() => setConfirmDelete(s)} className="shrink-0 px-3 rounded-2xl border border-red-100 text-red-400 hover:bg-red-50 transition flex items-center justify-center" aria-label="Delete sheet">
                  <Trash2 size={16} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(26,26,22,0.45)' }} onClick={() => setConfirmDelete(null)}>
          <div className="bg-white rounded-2xl p-5 max-w-sm w-full shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 mb-2">
              <AlertTriangle size={18} className="text-red-500" />
              <p className="font-display text-base font-bold text-slate-900">Delete this spray sheet?</p>
            </div>
            <p className="font-body text-sm text-slate-500 mb-4">
              <b>{confirmDelete.area}</b> · {fmtDate(confirmDelete.date)}. This permanently removes the sheet and its records. This cannot be undone.
            </p>
            <div className="flex gap-2">
              <button onClick={() => setConfirmDelete(null)} className="flex-1 py-2.5 rounded-xl text-sm font-semibold font-body text-slate-500 border border-slate-200">Cancel</button>
              <button onClick={() => { onDelete(confirmDelete); setConfirmDelete(null) }} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white" style={{ backgroundColor: '#DC2626' }}>Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ── SHARED FORM BITS ────────────────────────────────────────────────────────

// ── SHEET EDITOR ──────────────────────────────────────────────────────────
function SheetEditor({ sheet, onSave, onCancel, saving, products, areas, operators, targets: targetOptions, sheetTypes, location, sheets = [], courseInfo = {} }) {
  const [s, setS] = useState({ ...sheet, targets: sheet.targets || (sheet.target ? [sheet.target] : []) })
  const [nTargets, setNTargets] = useState({}) // per-line "feed by N" target (lb N/M)
  const [openRow, setOpenRow] = useState(null)   // product row expanded for notes/targets/gal
  const [libQuery, setLibQuery] = useState('')    // chemical-library search in the builder
  const [libCat, setLibCat] = useState('all')     // chemical-library type filter
  const baseArea = resolveArea(areas, s.area) || areas[Object.keys(areas)[0]] || { tanks: 1, nozzle: '', psi: '', galTank: 0, sqft: 0 }
  const numOr = (v, d) => (v !== '' && v != null && !isNaN(Number(v)) ? Number(v) : d)
  // Water rate (gal per 1,000 sq ft): the area's stored rate, else derived from
  // gal/tank ÷ area-per-tank, else from the legacy gal/ac sprayRate. Never 1.
  const impliedRate = Number(baseArea.waterRate) > 0 ? Number(baseArea.waterRate)
    : (baseArea.sqft && baseArea.galTank ? Math.round((baseArea.galTank / (baseArea.sqft / 1000)) * 100) / 100
      : (Number(baseArea.sprayRate) > 0 ? Math.round((Number(baseArea.sprayRate) / 43.56) * 100) / 100 : ''))
  // The sheet prefills from the chosen area but each field is editable; `disp`
  // is what shows in the inputs, `area` (merged) is what the sheet's math uses.
  const area = { ...baseArea, sqft: numOr(s.sqft, baseArea.sqft), galTank: numOr(s.galTank, baseArea.galTank), nozzle: s.nozzle ?? baseArea.nozzle, psi: s.psi ?? baseArea.psi, waterRate: numOr(s.waterRate, impliedRate) }
  // Whole job broken into whole tanks + the leftover partial (never rounded).
  // Tanks = the user's hand-set count if any, else the area's Default Tanks, so
  // the sheet covers the WHOLE area (area-per-tank × tanks) and reconciles with
  // the program's Early Order — one calculator everywhere.
  const manualTanks = s.tanksManual && numOr(s.tanks, 0) > 0 ? Number(s.tanks) : null
  const effTanks = manualTanks != null ? manualTanks : (Number(baseArea.tanks) > 0 ? Number(baseArea.tanks) : null)
  const bd = tankBreakdown(area.sqft, area.waterRate, area.galTank, effTanks)
  // Hand-set tank count → each tank is a FULL tank, so per-tank uses the full
  // per-tank coverage and the TOTAL column multiplies by the tank count.
  const perTankSqft = effTanks != null && bd.sqftPerTank > 0
    ? bd.sqftPerTank
    : (bd.sqftPerTank > 0 ? Math.min(area.sqft || bd.sqftPerTank, bd.sqftPerTank) : (area.sqft || 0))
  // Total area this sheet covers = area per tank × tanks (for the header).
  const totalSqft = effTanks != null ? Math.round((Number(area.sqft) || 0) * effTanks) : (Number(area.sqft) || 0)
  const totalAcres = totalSqft > 0 ? Math.round((totalSqft / 43560) * 10) / 10 : null
  const tanksLabel = (bd.fullTanks > 0 || bd.remainderGal > 0)
    ? (bd.fullTanks === 0
        ? `${bd.remainderGal} gal (part tank)`
        : `${bd.fullTanks} tank${bd.fullTanks === 1 ? '' : 's'}${bd.remainderGal > 0 ? ` + ${bd.remainderGal} gal` : ''}`)
    : '—'
  const disp = {
    sqft: s.sqft ?? (baseArea.sqft || ''), galTank: s.galTank ?? (baseArea.galTank || ''),
    waterRate: s.waterRate ?? impliedRate, nozzle: s.nozzle ?? (baseArea.nozzle || ''),
    psi: s.psi ?? (baseArea.psi || ''),
  }
  const rotationAlerts = rotationWarnings(s, sheets, products)

  const update = (patch) => setS((prev) => ({ ...prev, ...patch }))
  const updateProduct = (id, patch) => setS((prev) => ({ ...prev, products: prev.products.map((p) => (p.id === id ? { ...p, ...patch } : p)) }))
  const removeRow = (id) => setS((prev) => ({ ...prev, products: prev.products.filter((p) => p.id !== id) }))

  // Area is now the sheet's identity — keep sheetType mirroring it so older
  // records and any place that still reads sheetType show the area name.
  const handleAreaChange = (areaName) => update({ area: areaName, sheetType: areaName, tanks: undefined, tanksManual: false, sqft: undefined, galTank: undefined, waterRate: undefined, nozzle: undefined, psi: undefined })
  // Pre-fill a product row's rate from its per-area rate (oz/M) for this sheet's
  // area, falling back to the product's default rate + basis. Still editable.
  const rowRateFill = (prod) => {
    // Herbicides & insecticides go out over big areas, so a per-ACRE rate reads
    // far better than a tiny per-1,000 figure (32 oz/A vs 0.75 oz/M). Default
    // those two types to oz/A; everything else stays per-M. 1 acre = 43.56 "M".
    const acrePref = !!prod && (prod.type === 'Herbicide' || prod.type === 'Insecticide')
    const r1 = (n) => Math.round(n * 10) / 10
    const ar = areaRate(prod, s.area) // the product's per-M rate for this area
    if (ar != null) {
      return acrePref
        ? { basis: 'oz / A', rate: String(r1(ar * 43.56)), defaultRate: prod?.rate ?? null }
        : { basis: 'oz / M', rate: String(ar), defaultRate: prod?.rate ?? null }
    }
    const dRate = (prod?.rate != null && prod?.rate !== '') ? Number(prod.rate) : null
    const dBasis = prod?.basis || ''
    if (acrePref && dRate != null && /M\s*$/.test(dBasis)) {
      return { basis: dBasis.replace(/M(\s*)$/, 'A$1'), rate: String(r1(dRate * 43.56)), defaultRate: prod?.rate ?? null }
    }
    return { basis: dBasis, rate: dRate != null ? String(dRate) : '', defaultRate: prod?.rate ?? null }
  }
  const handleProductSelect = (id, name) => {
    const prod = products.find((p) => p.name === name)
    updateProduct(id, { product: name, ...rowRateFill(prod) })
  }
  // Add or remove a product from the tank mix — tap several at once, like the
  // Annual Program. Fills a leading blank row first, else appends.
  const toggleProductRow = (name) => setS((prev) => {
    if (prev.products.some((p) => p.product === name)) return { ...prev, products: prev.products.filter((p) => p.product !== name) }
    const prod = products.find((pr) => pr.name === name)
    const filled = { product: name, ...rowRateFill(prod) }
    const blankIdx = prev.products.findIndex((p) => !p.product)
    if (blankIdx >= 0) { const copy = [...prev.products]; copy[blankIdx] = { ...copy[blankIdx], ...filled }; return { ...prev, products: copy } }
    return { ...prev, products: [...prev.products, { id: uid(), rate: '', forceGal: false, ...filled }] }
  })
  // A product line's target is a comma-joined string ("Dollar Spot, Brown Patch").
  const splitTargets = (str) => String(str || '').split(',').map((x) => x.trim()).filter(Boolean)
  // The sheet's overall targets are derived from the per-product "Spraying for"
  // choices — there's no separate sheet-level target picker any more.
  const productTargets = [...new Set((s.products || []).flatMap((p) => splitTargets(p.target)))]

  // ── Chemical-library builder (left pane) ──────────────────────────────────
  // Group a product into a coarse category for the filter tabs + its dot color.
  const catOf = (prod) => {
    const t = String(prod?.type || '').toLowerCase()
    if (t.includes('fung')) return 'fungicide'
    if (t.includes('growth') || t.includes('pgr') || t.includes('regulat')) return 'pgr'
    if (t.includes('fert')) return 'fert'
    if (t.includes('bio')) return 'bio'
    if (t.includes('herb')) return 'herbicide'
    if (t.includes('insect')) return 'insecticide'
    return 'other'
  }
  const catDot = (c) => c === 'fungicide' ? RED : c === 'pgr' ? GOLD : (c === 'fert' || c === 'bio') ? FERN : c === 'herbicide' ? BLUE : '#94A3B8'
  const LIB_TABS = [{ k: 'all', label: 'All' }, { k: 'fungicide', label: 'Fungicide' }, { k: 'pgr', label: 'PGR' }, { k: 'bio', label: 'Bio' }, { k: 'fert', label: 'Fert' }]
  const addedNames = new Set((s.products || []).map((p) => p.product).filter(Boolean))
  const libList = [...products]
    .filter((pr) => (libCat === 'all' || catOf(pr) === libCat) && (!libQuery.trim() || pr.name.toLowerCase().includes(libQuery.trim().toLowerCase())))
    // Products already in the tank float to the top (shown ticked), then A–Z.
    .sort((a, b) => (addedNames.has(b.name) - addedNames.has(a.name)) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  const builtRows = sortByMixOrder(s.products.filter((p) => p.product), (p) => products.find((pr) => pr.name === p.product), courseInfo.mixOrder)
  // The sheet reads like a lined tank-mix sheet: filled rows (mix order) first,
  // then any blank lines still waiting for a product typed into them.
  const blankRows = (s.products || []).filter((p) => !p.product)
  const gridRows = [...builtRows, ...blankRows]
  const productNames = products.map((pr) => pr.name)
  // Add an empty product line to type into (the "+ Add product line" button).
  const addBlankRow = () => setS((prev) => ({ ...prev, products: [...(prev.products || []), { id: uid(), product: '', rate: '', forceGal: false }] }))
  // Columns shared by the grid header and every product row.
  const GRID_COLS = '24px minmax(104px,1.2fr) 78px 86px minmax(92px,1.1fr) 92px 78px 26px'

  // A fertilizer the Nutrient report can't total (granular with no %, or a
  // liquid with no lb/gal and no density) blocks the save, so the totals always
  // add up. Each is listed with the short reason it isn't ready.
  const fertNotReady = (s.products || []).filter((p) => p.product).reduce((acc, p) => {
    const info = products.find((pr) => pr.name === p.product)
    if (info && info.type === 'Fertilizer' && !productNutrientReady(info) && !acc.some((x) => x.name === p.product)) {
      acc.push({ name: p.product, reason: nutrientGapReason(info) })
    }
    return acc
  }, [])
  const trySave = () => {
    if (fertNotReady.length) {
      window.alert(`These fertilizers can't be totalled in the Nutrient report yet:\n\n${fertNotReady.map((f) => `• ${f.name} — ${f.reason}`).join('\n')}\n\nFill it in on the product in the Chemical Library before saving this sheet.`)
      return
    }
    onSave({ ...s, tanks: bd.tanksToMix, targets: productTargets.length ? productTargets : (s.targets || []) })
  }

  return (
    <div className="pt-6 pb-10 max-w-[1800px] mx-auto">
      <div className="flex items-center justify-between mb-5">
        <button onClick={onCancel} className="font-body text-sm font-medium text-slate-400">Cancel</button>
        <h2 className="font-display text-lg font-semibold text-slate-900">{sheet.status === 'pending' && sheet.directorSig === '' ? 'Spray Sheet' : 'Edit Sheet'}</h2>
        <button onClick={trySave} disabled={saving} className="font-body text-xs font-bold px-4 py-2 rounded-full text-white disabled:opacity-50" style={{ backgroundColor: FOREST }}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
      {fertNotReady.length > 0 && (
        <div className="rounded-xl p-3 mb-4 flex items-start gap-2" style={{ backgroundColor: '#FFFBEB', border: '1px solid #FDE68A' }}>
          <AlertTriangle size={15} className="shrink-0 mt-0.5" style={{ color: '#D97706' }} />
          <div className="font-body text-[12px]" style={{ color: '#92660D' }}>
            <p>The Nutrient report can't total {fertNotReady.length > 1 ? 'these fertilizers' : 'this fertilizer'} yet — fill in the missing bit in the Chemical Library (or tap <b>Tools → Auto-fill nutrient analyses</b>) before saving:</p>
            <ul className="mt-1 ml-3 list-disc">
              {fertNotReady.map((f) => <li key={f.name}><b>{f.name}</b> — {f.reason}</li>)}
            </ul>
          </div>
        </div>
      )}

      <div className="space-y-4">
        <div className="bg-white rounded-xl border-2 p-3" style={{ borderColor: INK }}>
          {/* The essentials — prefilled from the area, edit any of them here.
              One dense grid that fans out to 4 columns on wide screens so the
              whole header stays short and the products sit higher up. */}
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-x-3 gap-y-3.5 items-start">
            <div className="col-span-2 md:col-span-1">
              <FieldLabel>Area</FieldLabel>
              <Select value={s.area} onChange={handleAreaChange} options={Object.keys(areas)} />
            </div>
            <div>
              <FieldLabel>Date</FieldLabel>
              <input type="date" value={s.date} onChange={(e) => update({ date: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
              {(() => {
                // Rough is sprayed on Mondays (lightest play) and not twice in one
                // week. Warn — never block — when a rough sheet breaks either rule.
                if (soilSection(s.area) !== 'Rough' || !s.date) return null
                let dow = null
                try { dow = new Date(s.date + 'T00:00:00').getDay() } catch { dow = null }
                const notMonday = dow != null && dow !== 1
                // Monday of this date's week → the Mon–Sun window.
                let weekMsg = null
                try {
                  const d = new Date(s.date + 'T00:00:00')
                  const monday = new Date(d); monday.setDate(d.getDate() - ((d.getDay() + 6) % 7))
                  const sunday = new Date(monday); sunday.setDate(monday.getDate() + 6)
                  const inWeek = (iso) => { try { const x = new Date(iso + 'T00:00:00'); return x >= monday && x <= sunday } catch { return false } }
                  const clash = (sheets || []).filter((o) => o.id !== s.id && soilSection(o.area) === 'Rough' && o.date && inWeek(o.date))
                  if (clash.length) weekMsg = `Another rough spray is already set this week (${clash.map((o) => `${o.area} ${fmtDate(o.date)}`).slice(0, 2).join(', ')}).`
                } catch { /* ignore */ }
                if (!notMonday && !weekMsg) return null
                return (
                  <p className="font-body text-[11px] font-semibold mt-1.5 rounded-lg px-2.5 py-1.5" style={{ color: '#92660D', backgroundColor: '#FFFBEB', border: '1px solid #FDE68A' }}>
                    ⚠ {notMonday ? 'Rough is usually sprayed on a Monday. ' : ''}{weekMsg || ''}
                  </p>
                )
              })()}
            </div>
            <div>
              <FieldLabel>Operator</FieldLabel>
              <Select value={s.operator} onChange={(v) => update({ operator: v })} options={operators} placeholder="Select..." />
            </div>
            <div>
              <FieldLabel>Area per tank (sq ft)</FieldLabel>
              <input type="number" inputMode="numeric" value={disp.sqft} onChange={(e) => update({ sqft: e.target.value })} placeholder="30,000" className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body tabular-nums" />
              <p className="font-body text-[11px] mt-1 leading-tight" style={{ color: INK_3 }}>Total: <b style={{ color: INK_2 }}>{totalSqft ? totalSqft.toLocaleString() : '—'} sq ft</b>{totalAcres != null ? ` · ${totalAcres} ac` : ''} (× {effTanks ?? 1} tank{effTanks !== 1 ? 's' : ''})</p>
            </div>
            <div>
              <FieldLabel>Water rate (gal / 1000)</FieldLabel>
              <input type="number" inputMode="decimal" step="0.01" value={disp.waterRate} onChange={(e) => update({ waterRate: e.target.value })} placeholder="1.44" className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body tabular-nums" />
            </div>
            <div>
              <FieldLabel>Gal / tank</FieldLabel>
              <input type="number" inputMode="numeric" value={disp.galTank} onChange={(e) => update({ galTank: e.target.value })} placeholder="300" className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body tabular-nums" />
            </div>
            <div>
              <FieldLabel>Tanks needed</FieldLabel>
              <input type="number" inputMode="decimal" min="0" step="0.5"
                value={s.tanksManual ? (s.tanks ?? '') : (effTanks ?? bd.tanksToMix ?? 1)}
                onChange={(e) => { const v = e.target.value; if (v === '') update({ tanks: undefined, tanksManual: false }); else { const n = Math.max(0, Math.round((Number(v) || 0) * 100) / 100); update({ tanks: n > 0 ? n : undefined, tanksManual: n > 0 }) } }}
                className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body font-semibold tabular-nums" style={{ color: FOREST }} />
              <p className="font-body text-[11px] mt-1 leading-tight" style={{ color: INK_3 }}>
                {s.tanksManual
                  ? <>Edited · <button type="button" onClick={() => update({ tanks: undefined, tanksManual: false })} className="font-bold underline" style={{ color: FERN }}>reset to area</button></>
                  : <>Preset from {s.area || 'the area'} — edit to override.</>}
              </p>
            </div>
            <div>
              <FieldLabel>Nozzle</FieldLabel>
              <input value={disp.nozzle} onChange={(e) => update({ nozzle: e.target.value })} placeholder="e.g. Blue" className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
            </div>
            <div>
              <FieldLabel>PSI</FieldLabel>
              <input value={disp.psi} onChange={(e) => update({ psi: e.target.value })} placeholder="e.g. 40" className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
            </div>
          </div>
        </div>

        {rotationAlerts.length > 0 && (
          <div className="rounded-2xl border p-3" style={{ backgroundColor: '#FEF2F2', borderColor: '#FECACA' }}>
            <div className="flex items-center gap-1.5 mb-1">
              <AlertTriangle size={15} className="text-red-500" />
              <p className="font-body text-[12px] font-bold text-red-700">Rotation warning</p>
            </div>
            <div className="space-y-1">
              {rotationAlerts.map((w) => (
                <p key={w.product} className="font-body text-[11px] text-red-600">
                  <b>{w.product}</b> (Group {w.group}) — {w.prevProduct} hit {s.area} just {w.days} day{w.days !== 1 ? 's' : ''} ago (within {w.window}d). Consider a different group to avoid resistance.
                </p>
              ))}
            </div>
          </div>
        )}

        {(() => {
          const kinds = (s.products || []).filter((p) => p.product).map((p) => suppressionKind(products.find((x) => x.name === p.product))).filter(Boolean)
          if (!kinds.includes('dmi')) return null
          const hasPGR = kinds.includes('pgr')
          return (
            <div className="rounded-2xl border p-3" style={{ backgroundColor: '#F5F3FB', borderColor: '#E4DCF5' }}>
              <div className="flex items-center gap-1.5 mb-1">
                <Info size={15} style={{ color: '#6D4AC2' }} />
                <p className="font-body text-[12px] font-bold" style={{ color: '#5B3EA6' }}>Growth regulation from a DMI</p>
              </div>
              <p className="font-body text-[11px]" style={{ color: '#5B3EA6' }}>
                {hasPGR
                  ? 'This tank has a PGR and a DMI (FRAC 3) fungicide. DMIs also suppress growth, so they stack — watch for over-regulation, especially in summer heat, and consider easing the PGR rate.'
                  : 'This tank includes a DMI (FRAC 3) fungicide, which also regulates growth. It will count as a growth-suppression event in your Growth-Reg timing.'}
              </p>
            </div>
          )
        })()}

        <Card>
          <div className="flex items-center justify-between mb-2">
            <FieldLabel noMargin>Products</FieldLabel>
            <span className="font-body text-[11px] text-slate-400">{addedNames.size} in tank</span>
          </div>
          <div>
            {/* The sheet as a lined tank-mix grid. Type a product on each line
                (search-as-you-type against the chemical library); picking one
                fills its rate so per-tank + total compute, with the label check. */}
            <div>
                <div>
                  <div className="border border-slate-200 rounded-xl">
                    <div className="hidden md:grid items-center bg-[#F3F1EC] border-b border-slate-200 px-2.5 py-2 font-body text-[9px] font-bold uppercase tracking-wide text-slate-400 rounded-t-xl" style={{ gridTemplateColumns: GRID_COLS }}>
                      <span>#</span><span>Product</span><span>Rate</span><span>Unit</span><span>Spraying for</span><span className="text-right">Per tank</span><span className="text-right">Total</span><span></span>
                    </div>
                    {gridRows.length === 0 && (
                      <div className="py-8 text-center font-body text-sm text-slate-400">No products yet — tap <b>“+ Add product line”</b> below, then type a product.</div>
                    )}
                    {gridRows.map((p, mixIdx) => {
                      const { amt, unit: amtUnit, total } = sheetLineAmts(parseFloat(p.rate), p.basis, bd, perTankSqft, p.forceGal)
                      const prodInfo = products.find((pr) => pr.name === p.product)
                      const { min: labelMin, max: labelMax } = labelRange(prodInfo, p.basis)
                      const rateNum = parseFloat(p.rate)
                      const chkLabel = isPesticideType(prodInfo?.type) // non-pesticides have no legal max
                      const overLimit = chkLabel && labelMax && rateNum && rateNum > labelMax
                      const underLimit = chkLabel && !overLimit && labelMin && rateNum > 0 && rateNum < labelMin
                      const outOfRange = overLimit
                      const sel = splitTargets(p.target)
                      const suggested = diseasesForProduct({ name: p.product, activeIngredient: prodInfo?.activeIngredient })
                      const t = String(prodInfo?.type || '').toLowerCase()
                      const tp = t.includes('growth') ? 'Growth Reg' : t.includes('herb') ? 'Weed control' : t.includes('insect') ? 'Insect control' : t.includes('fert') ? 'Feed / nutrition' : null
                      // Keep the line's own targets in the options so an imported
                      // free-text one (e.g. "Pre-emergent") can be re-picked.
                      const allOpts = Array.from(new Set([...sel, ...(suggested || []), ...(tp ? [tp] : []), ...(targetOptions || [])].filter(Boolean)))
                      const toggleT = (tg) => updateProduct(p.id, { target: (sel.includes(tg) ? sel.filter((x) => x !== tg) : [...sel, tg]).join(', ') })
                      const grass = grassConflicts(prodInfo, area)
                      const open = openRow === p.id
                      const toggleOpen = () => setOpenRow(open ? null : p.id)
                      return (
                        <div key={p.id} className="border-b border-slate-100 last:border-b-0" style={outOfRange ? { backgroundColor: '#FEF6F5' } : {}}>
                          {/* Phone: a stacked card so nothing is cut off. Desktop keeps the grid row. */}
                          <div className="md:hidden px-3 py-2.5">
                            <div className="flex items-center gap-2">
                              {(() => { const tc = typeColorOf(prodInfo?.type); return (
                              <span className="inline-flex items-center justify-center font-body text-[10px] font-extrabold rounded shrink-0" style={{ width: 19, height: 19, backgroundColor: tc ? tc.bg : '#EAF2EC', color: tc ? tc.text : FOREST }}>{mixIdx + 1}</span>
                              ) })()}
                              <div className="flex-1 min-w-0">
                                <SearchSelect value={p.product} options={productNames} onPick={(name) => handleProductSelect(p.id, name)} placeholder="Type a product…" compact />
                                {p.product && <span className="font-body text-[9px] font-semibold text-slate-400 block mt-0.5 ml-0.5">{FORMULATION_LABEL[effectiveFormulation(prodInfo || { name: p.product })] || 'Other'}</span>}
                              </div>
                              <div className="text-right leading-tight shrink-0">
                                {amt !== null ? (
                                  <>
                                    <span className="block font-body text-[16px] font-extrabold tabular-nums" style={{ color: outOfRange ? RED : FOREST }}>{amt} {amtUnit}</span>
                                    <span className="block font-body text-[9px] font-semibold text-slate-400 uppercase tracking-wide -mt-0.5">per tank</span>
                                    <span className="block font-body text-[11px] text-slate-500 tabular-nums">{total} {amtUnit} total</span>
                                    {['oz', 'gal'].includes(amtUnit) && (
                                      <div className="inline-flex rounded-md overflow-hidden border mt-1" style={{ borderColor: '#D5E5DA' }} onClick={(e) => e.stopPropagation()}>
                                        {['oz', 'gal'].map((u) => {
                                          const on = (u === 'gal') === !!p.forceGal
                                          return <button key={u} type="button" onClick={() => updateProduct(p.id, { forceGal: u === 'gal' })} className="font-body text-[10px] font-bold px-2 py-0.5 leading-none transition" style={on ? { backgroundColor: FERN, color: '#fff' } : { backgroundColor: '#fff', color: '#94A3B8' }}>{u}</button>
                                        })}
                                      </div>
                                    )}
                                    <span className="block font-body text-[9px] font-bold" style={{ color: overLimit ? RED : underLimit ? AMBER : FERN }}>{overLimit ? '⚠ over max' : underLimit ? '↓ under min' : (labelMin || labelMax) ? '✓ in label' : ''}</span>
                                  </>
                                ) : <span className="text-slate-300">—</span>}
                              </div>
                              <button type="button" onClick={toggleOpen} className="text-slate-400 shrink-0 p-0.5">{open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</button>
                            </div>
                            <div className="flex items-center gap-2 mt-2">
                              <input type="number" inputMode="decimal" step="any" placeholder={p.defaultRate ? String(p.defaultRate) : 'Rate'} value={p.rate} onChange={(e) => updateProduct(p.id, { rate: e.target.value })} className="w-20 border rounded-lg px-2 py-1.5 text-sm font-semibold font-body tabular-nums" style={{ borderColor: outOfRange ? '#EF4444' : GOLD, backgroundColor: outOfRange ? '#FEF2F2' : '#FFFBF0' }} />
                              <div className="w-24 shrink-0"><SearchSelect value={p.basis} options={BASIS_OPTIONS} onPick={(v) => updateProduct(p.id, { basis: v })} sort={false} placeholder="Unit…" compact /></div>
                              <button type="button" onClick={toggleOpen} className="flex-1 min-w-0 flex flex-wrap items-center gap-1 justify-end">
                                {sel.length === 0
                                  ? <span className="font-body text-[11px] italic text-slate-400">+ spraying for…</span>
                                  : sel.map((tg) => <span key={tg} className="font-body text-[10px] font-semibold px-2 py-0.5 rounded-full" style={{ backgroundColor: '#EAF2EC', color: FERN, border: '1px solid #D5E5DA' }}>{tg}</span>)}
                              </button>
                            </div>
                          </div>
                          <div className="hidden md:grid items-center px-2.5 py-1.5 gap-1.5" style={{ gridTemplateColumns: GRID_COLS }}>
                            {(() => { const tc = typeColorOf(prodInfo?.type); return (
                            <span className="inline-flex items-center justify-center font-body text-[10px] font-extrabold rounded" style={{ width: 19, height: 19, backgroundColor: tc ? tc.bg : '#EAF2EC', color: tc ? tc.text : FOREST }}>{mixIdx + 1}</span>
                            ) })()}
                            <div className="min-w-0">
                              <SearchSelect value={p.product} options={productNames} onPick={(name) => handleProductSelect(p.id, name)} placeholder="Type a product…" compact />
                              {p.product && <span className="font-body text-[9px] font-semibold text-slate-400 block mt-0.5 ml-0.5">{FORMULATION_LABEL[effectiveFormulation(prodInfo || { name: p.product })] || 'Other'}</span>}
                            </div>
                            <input type="number" inputMode="decimal" step="any" placeholder={p.defaultRate ? String(p.defaultRate) : 'Rate'} value={p.rate} onChange={(e) => updateProduct(p.id, { rate: e.target.value })} className="w-full border rounded-lg px-2 py-1.5 text-sm font-semibold font-body tabular-nums" style={{ borderColor: outOfRange ? '#EF4444' : GOLD, backgroundColor: outOfRange ? '#FEF2F2' : '#FFFBF0' }} />
                            <SearchSelect value={p.basis} options={BASIS_OPTIONS} onPick={(v) => updateProduct(p.id, { basis: v })} sort={false} placeholder="Unit…" compact />
                            <button type="button" onClick={toggleOpen} className="min-w-0 flex flex-wrap items-center gap-1 text-left">
                              {sel.length === 0
                                ? <span className="font-body text-[11px] italic text-slate-400">+ spraying for…</span>
                                : sel.map((tg) => <span key={tg} className="font-body text-[10px] font-semibold px-2 py-0.5 rounded-full" style={{ backgroundColor: '#EAF2EC', color: FERN, border: '1px solid #D5E5DA' }}>{tg}</span>)}
                            </button>
                            <div className="text-right leading-tight">
                              {amt !== null ? (
                                <>
                                  <span className="block font-body text-[15px] font-extrabold tabular-nums" style={{ color: outOfRange ? RED : FOREST }}>{amt} {amtUnit}</span>
                                  {['oz', 'gal'].includes(amtUnit) && (
                                    <div className="inline-flex rounded-md overflow-hidden border mt-0.5" style={{ borderColor: '#D5E5DA' }} onClick={(e) => e.stopPropagation()}>
                                      {['oz', 'gal'].map((u) => {
                                        const on = (u === 'gal') === !!p.forceGal
                                        return <button key={u} type="button" onClick={() => updateProduct(p.id, { forceGal: u === 'gal' })} className="font-body text-[9px] font-bold px-1.5 py-0.5 leading-none transition" style={on ? { backgroundColor: FERN, color: '#fff' } : { backgroundColor: '#fff', color: '#94A3B8' }}>{u}</button>
                                      })}
                                    </div>
                                  )}
                                  <span className="block font-body text-[9px] font-bold" style={{ color: overLimit ? RED : underLimit ? AMBER : FERN }}>
                                    {overLimit ? '⚠ over max' : underLimit ? '↓ under min' : (labelMin || labelMax) ? '✓ in label' : ''}
                                  </span>
                                </>
                              ) : <span className="text-slate-300">—</span>}
                            </div>
                            <div className="text-right leading-tight">
                              {amt !== null && <span className="font-body text-[12px] font-semibold tabular-nums text-slate-500">{total} {amtUnit}</span>}
                            </div>
                            <button type="button" onClick={toggleOpen} className="text-slate-400 justify-self-end p-0.5" title={open ? 'Collapse' : 'Details, notes & targets'}>
                              {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                            </button>
                          </div>

                          {open && (
                            <div className="px-3 pb-3 pt-1 border-t border-slate-100 grid md:grid-cols-2 gap-x-4 gap-y-3" style={{ backgroundColor: '#FBFAF7' }}>
                              <div>
                                <label className="font-body text-[10px] font-bold text-slate-400 uppercase tracking-wide flex items-center gap-1 mb-1"><Target size={11} /> Spraying for</label>
                                <MultiSelect selected={sel} options={allOpts} onToggle={toggleT} placeholder="Search what you’re spraying for…" compact />
                              </div>
                              <div>
                                <label className="font-body text-[10px] font-bold text-slate-400 uppercase tracking-wide block mb-1">Notes <span className="text-slate-300 normal-case font-normal">· the crew sees this</span></label>
                                <input value={p.note || ''} onChange={(e) => updateProduct(p.id, { note: e.target.value })} placeholder="e.g. water in 5 min · 2nd app of Dimension" className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm font-body bg-white" />
                              </div>

                              {prodInfo?.type === 'Fertilizer' && (() => {
                                const canN = productRateForN(1, prodInfo) != null
                                return (
                                  <div className="md:col-span-2 flex items-center gap-2 rounded-lg px-2.5 py-1.5 flex-wrap" style={{ backgroundColor: '#EFF6FF' }}>
                                    <span className="font-body text-[11px] font-bold shrink-0" style={{ color: BLUE }}>Feed by N</span>
                                    {canN ? (
                                      <>
                                        <input type="number" step="any" inputMode="decimal" value={nTargets[p.id] ?? ''} onChange={(e) => setNTargets((x) => ({ ...x, [p.id]: e.target.value }))} placeholder="0.10" className="w-16 border border-slate-200 rounded-lg px-2 py-1 text-sm font-body bg-white" />
                                        <span className="font-body text-[11px] text-slate-500">lb N / M</span>
                                        <button type="button" onClick={() => { const r = productRateForN(nTargets[p.id], prodInfo); if (r) updateProduct(p.id, r) }} className="font-body text-[11px] font-bold px-2.5 py-1 rounded-full text-white shrink-0" style={{ backgroundColor: BLUE }}>Set rate</button>
                                      </>
                                    ) : (
                                      <span className="font-body text-[11px] text-slate-500">Add this product's N {prodInfo.fertForm === 'liquid' ? '(lb N/gal)' : '%'} in the Chemical Library to dose by nitrogen.</span>
                                    )}
                                  </div>
                                )
                              })()}

                              {grass.length > 0 && (
                                <p className="md:col-span-2 font-body text-[11px] font-semibold text-red-600 rounded-lg px-2.5 py-1.5" style={{ backgroundColor: '#FEF2F2' }}>
                                  ⚠ Grass safety: {p.product} can damage {grass.join(', ')} — this area ({(area.grasses || []).join(', ')}) has it. Check the label.
                                </p>
                              )}

                              <div className="md:col-span-2 flex flex-wrap items-center gap-x-4 gap-y-2">
                                {/* oz/gal now switches with the toggle on the row itself — no hidden checkbox. */}
                                {(labelMin || labelMax) && (
                                  <span className="font-body text-[11px] text-slate-400">Label range: {labelMin ?? '—'}–{labelMax ?? '—'} {p.basis}</span>
                                )}
                                <button type="button" onClick={() => { setOpenRow(null); removeRow(p.id) }} className="ml-auto font-body text-[11px] font-semibold text-red-500 flex items-center gap-1"><Trash2 size={13} /> Remove</button>
                              </div>
                            </div>
                          )}
                        </div>
                      )
                    })}

                    <div className="px-2.5 py-2 border-t border-slate-200 bg-white">
                      <button type="button" onClick={addBlankRow} className="inline-flex items-center gap-2 font-body text-[13px] font-bold px-3 py-2 rounded-lg border border-dashed" style={{ borderColor: HAIR, color: FERN }}>
                        <span className="inline-grid place-items-center w-4 h-4 rounded-full text-white text-[12px]" style={{ backgroundColor: FERN }}>+</span> Add product line
                      </button>
                    </div>
                    <div className="flex items-center justify-between px-3 py-2 bg-[#F3F1EC] border-t border-slate-200 font-body text-[11px] rounded-b-xl">
                      <span className="font-bold text-slate-600">{builtRows.length} product{builtRows.length !== 1 ? 's' : ''}</span>
                      <span className="text-slate-500">Tank <b className="text-slate-800 tabular-nums">{disp.galTank || bd.galTank || 0} gal</b> · <b className="text-slate-800">{tanksLabel}</b></span>
                    </div>
                  </div>
                </div>
            </div>
          </div>
        </Card>

        <Card>
          <FieldLabel>Instructions</FieldLabel>
          <div className="flex flex-wrap gap-1.5 mb-2">
            {QUICK_INSTRUCTIONS.map((q) => (
              <button key={q} type="button" onClick={() => update({ instructions: (s.instructions ? s.instructions + '\n' : '') + q })} className="font-body text-[11px] font-semibold px-2.5 py-1 rounded-full border" style={{ borderColor: '#E2E8F0', color: '#64748B' }}>
                + {q}
              </button>
            ))}
          </div>
          <textarea value={s.instructions || ''} onChange={(e) => update({ instructions: e.target.value })} rows={3} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" placeholder={'e.g. Water in 0.1" after application. Avoid overlap near bunkers.'} />

          <p className="font-body text-[11px] font-bold text-slate-400 uppercase tracking-wide mt-4 mb-1.5">PPE Required</p>
          <div className="flex flex-wrap gap-2">
            {PPE_OPTIONS.map((item) => {
              const on = (s.ppe || []).includes(item)
              return (
                <button key={item} type="button" onClick={() => update({ ppe: on ? (s.ppe || []).filter((x) => x !== item) : [...(s.ppe || []), item] })} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full transition border" style={on ? { backgroundColor: '#92660D', color: 'white', borderColor: '#92660D' } : { backgroundColor: 'white', color: '#64748B', borderColor: '#E2E8F0' }}>
                  {item}
                </button>
              )
            })}
          </div>
        </Card>

        {/* Build-time check: are we short on any product for the whole job, and
            how full is the tank? Live as rates/tanks change. */}
        {(() => {
          const plan = mixPlan(s, area, products, courseInfo?.mixOrder)
          if (!plan.hasProducts) return null
          return (
            <Card>
              <div className="flex items-center justify-between">
                <FieldLabel noMargin>Tank &amp; Stock Check</FieldLabel>
                <span className="font-body text-[11px] text-slate-400">{plan.totalSolutionGal} gal · {plan.fullTanks} tank{plan.fullTanks === 1 ? '' : 's'}{plan.partialGal > 0 ? ` + ${plan.partialGal} gal` : ''}{plan.totalLiquidPct != null ? ` · products ~${plan.totalLiquidPct}% of tank` : ''}</span>
              </div>
              {plan.stockIssues.length > 0 ? (
                <div className="rounded-lg px-3 py-2 mt-2 font-body text-[12px] flex items-start gap-1.5" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C' }}>
                  <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                  <span><b>Short on stock for this job:</b> {plan.stockIssues.map((l) => `${l.name} — need ${l.need}, have ${Number(l.stock) < 0 ? '0 (count needed)' : `${l.stock} ${l.stockUnit}`}`).join('; ')}.</span>
                </div>
              ) : (
                <p className="font-body text-[12px] text-slate-500 mt-2 flex items-center gap-1.5"><Check size={14} style={{ color: FERN }} /> Enough stock on hand for every product.</p>
              )}
            </Card>
          )
        })()}
      </div>
    </div>
  )
}


// Spray-record print & PDF templates (esc, sheetRecordHTML, tankLabelHTML,
// recordGaps, seasonReportHTML, mdaRecordBookHTML, backupBinderHTML,
// sheetTrainingHTML, printRecordSinglePage, pdfRecordHTML) live in
// ./sheetPrint — imported at the top of this file.

// ── SIGNATURE PAD ─────────────────────────────────────────────────────────
// A finger/stylus signature box for the iPad. Emits a PNG data URL via onChange
// and can reload a previously saved signature.
function SignaturePad({ value, onChange }) {
  const canvasRef = useRef(null)
  const drawing = useRef(false)
  const last = useRef({ x: 0, y: 0 })

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    ctx.lineWidth = 2.5
    ctx.lineCap = 'round'
    ctx.strokeStyle = '#1A1A16'
    if (value) {
      const img = new Image()
      img.onload = () => ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      img.src = value
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const pos = (e) => {
    const canvas = canvasRef.current
    const rect = canvas.getBoundingClientRect()
    return {
      x: (e.clientX - rect.left) * (canvas.width / rect.width),
      y: (e.clientY - rect.top) * (canvas.height / rect.height),
    }
  }
  const start = (e) => { e.preventDefault(); drawing.current = true; last.current = pos(e) }
  const move = (e) => {
    if (!drawing.current) return
    e.preventDefault()
    const ctx = canvasRef.current.getContext('2d')
    const p = pos(e)
    ctx.beginPath(); ctx.moveTo(last.current.x, last.current.y); ctx.lineTo(p.x, p.y); ctx.stroke()
    last.current = p
  }
  const end = () => {
    if (!drawing.current) return
    drawing.current = false
    onChange(canvasRef.current.toDataURL('image/png'))
  }
  const clear = () => {
    const canvas = canvasRef.current
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height)
    onChange('')
  }

  return (
    <div>
      <div className="relative rounded-xl border-2 border-dashed border-slate-200 bg-white">
        <canvas
          ref={canvasRef}
          width={600}
          height={160}
          className="w-full block"
          style={{ height: 160, touchAction: 'none' }}
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerLeave={end}
        />
        <button type="button" onClick={clear} className="absolute top-2 right-2 font-body text-[11px] font-bold text-slate-400 bg-white/80 rounded-full px-2.5 py-0.5 border border-slate-200">Clear</button>
      </div>
      <p className="font-body text-[11px] text-slate-400 mt-1">Sign above with your finger or a stylus.</p>
    </div>
  )
}

// ── SHEET VIEWER ──────────────────────────────────────────────────────────
function SheetViewer({ sheet, onBack, onEdit, onDelete, onSprayAgain, onApprove, onAssignRig, onLogSpray, onRemoteSheet, products, areas, directors, operators = [], applicatorLicenses = {}, location, courseInfo, manage, approve }) {
  const sprayers = Array.isArray(courseInfo?.sprayers) ? courseInfo.sprayers : []
  const [rigPick, setRigPick] = useState(false)
  // TEMP (testing): let the manager tick tanks + log sprays too. The crew normally
  // owns the fill/tick flow; restore this to `!manage` to hide it from managers.
  const canFill = true
  const [confirmDel, setConfirmDel] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  // The designated spray approver (Settings → People). When set, only they can
  // sign a sheet to Approved; otherwise any director on the list can.
  const sprayApprover = courseInfo?.sprayApprover || ''
  const approveOptions = sprayApprover && directors.includes(sprayApprover) ? [sprayApprover] : directors
  const [sig, setSig] = useState(sprayApprover && directors.includes(sprayApprover) ? sprayApprover : '')
  const [dirPin, setDirPin] = useState('')
  const [dirSig, setDirSig] = useState('')
  const [pinError, setPinError] = useState('')
  const [wx, setWx] = useState(sheet.weather || { temp: '', wind: '', humidity: '', windDir: '' })
  const [sprayedBy, setSprayedBy] = useState(sheet.completedBy || sheet.operator || '')
  // The applicator's drawn sign-off signature (data URL).
  const [applicatorSig, setApplicatorSig] = useState(sheet.applicatorSignature || '')
  // Changing who sprayed invalidates the drawn signature — a signature belongs
  // to one person, so clear it rather than letting the previous one carry over.
  const changeSprayedBy = (name) => {
    if (name !== sprayedBy) setApplicatorSig('')
    setSprayedBy(name)
  }
  const licenseFor = applicatorLicenses[sprayedBy] || {}
  // True while this device is editing the weather, so a remote sync doesn't
  // overwrite what the user is typing.
  const wxDirtyRef = useRef(false)
  const [wxLoading, setWxLoading] = useState(false)
  const baseArea = resolveArea(areas, sheet.area) || {}
  const numOr2 = (v, d) => (v !== '' && v != null && !isNaN(Number(v)) ? Number(v) : d)
  const impliedRate2 = baseArea.sqft && baseArea.galTank ? Math.round((baseArea.galTank / (baseArea.sqft / 1000)) * 100) / 100 : ''
  // Use the sheet's edited setup (whole area / water rate / tank) over the area's
  // saved defaults, so the operator sheet matches what was built.
  const area = { ...baseArea, sqft: numOr2(sheet.sqft, baseArea.sqft), galTank: numOr2(sheet.galTank, baseArea.galTank), nozzle: sheet.nozzle ?? baseArea.nozzle, psi: sheet.psi ?? baseArea.psi, waterRate: numOr2(sheet.waterRate, impliedRate2) }
  const productIds = sheet.products.filter((p) => p.product).map((p) => p.id)
  // Full tanks + the leftover partial — never rounded. e.g. 6 tanks + 45 gal.
  // Honor a hand-set tank count so the split, per-tank amounts and label match.
  const bd = tankBreakdown(area.sqft, area.waterRate, area.galTank, effectiveTanks(sheet, area))
  const tankCount = bd.tanksToMix || 1
  const tanksLabel = (bd.fullTanks > 0 || bd.remainderGal > 0)
    ? `${bd.fullTanks} tank${bd.fullTanks === 1 ? '' : 's'}${bd.remainderGal > 0 ? ` + ${bd.remainderGal} gal` : ''}`
    : (sheet.tanks ? `${sheet.tanks}` : '—')
  // The last tank is the partial when there's a remainder; the rest are full.
  const isPartialTank = (n) => bd.remainderGal > 0.05 && bd.fullTanks < tankCount && n === tankCount
  const perTankSqftFor = (n) => (isPartialTank(n) ? bd.remainderSqft : bd.sqftPerTank)
  const tankMixGalFor = (n) => {
    if (isPartialTank(n)) return bd.remainderGal
    // Mix volume for this tank = its share of the area × the water rate. For a
    // computed full tank that equals the tank size; for a hand-set tank count it
    // splits the whole job's mix evenly across the tanks.
    const wr = Number(area.waterRate) || 0
    const byWater = wr > 0 ? Math.round((perTankSqftFor(n) / 1000) * wr * 10) / 10 : 0
    return byWater > 0 ? byWater : (Number(area.galTank) || bd.totalMix)
  }
  // Water to meter into THIS tank = the tank's mix minus its liquid products
  // (dry products dissolve). For the flow meter. Full tanks and the partial differ.
  const waterForTank = (n) => {
    const mix = tankMixGalFor(n)
    if (!(mix > 0)) return 0
    const liquid = (sheet.products || []).filter((p) => p.product).reduce((sum, p) => {
      const { amt, unit } = amtPerTankTotal(parseFloat(p.rate), p.basis, area.sqft, perTankSqftFor(n), p.forceGal)
      if (amt == null) return sum
      return sum + (unit === 'gal' ? amt : unit === 'oz' ? amt / 128 : 0)
    }, 0)
    return Math.max(0, Math.round((mix - liquid) * 10) / 10)
  }

  // Which products are in each tank (shared/synced), keyed by tank number.
  const [tankChecks, setTankChecks] = useState(sheet.tankChecks || {})
  // Which tank THIS device is filling — local only, so several iPads can each
  // work a different tank at the same time.
  const tankIsComplete = (checksObj, n) => {
    const c = checksObj[String(n)] || []
    return productIds.length > 0 && productIds.every((id) => c.includes(id))
  }
  const firstIncomplete = () => {
    for (let n = 1; n <= tankCount; n++) if (!tankIsComplete(sheet.tankChecks || {}, n)) return n
    return 1
  }
  const [curTank, setCurTank] = useState(firstIncomplete())
  // Values for the tank currently being filled (full tank vs the partial last one).
  const curPerTankSqft = perTankSqftFor(curTank)
  const curIsPartial = isPartialTank(curTank)
  const waterPerTankGal = waterForTank(curTank)

  // Live sync: mirror the other iPads' check-offs as they happen. The current
  // tank selection stays local so devices don't fight over it.
  useEffect(() => {
    const unsub = db.subscribeSheet(sheet.id, (fresh) => {
      // Merge remote tank ticks per key rather than replacing the whole map, so
      // a tick this device just made isn't dropped by an older snapshot.
      setTankChecks((prev) => ({ ...prev, ...(fresh.tankChecks || {}) }))
      // Don't overwrite weather the user is typing right now.
      if (fresh.weather && !wxDirtyRef.current) setWx(fresh.weather)
      onRemoteSheet?.(fresh)
    })
    return unsub
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet.id])

  const curChecks = tankChecks[String(curTank)] || []
  const completedCount = Array.from({ length: tankCount }, (_, i) => i + 1).filter((n) => tankIsComplete(tankChecks, n)).length
  // The spray is "done in the field" once every product is ticked into every
  // tank. Until then the crew is still filling/spraying, so we keep the sign-off
  // section (weather + signature) tucked away and only reveal it at the end.
  const allTanksDone = productIds.length > 0 && completedCount === tankCount

  // Save the check-off state (broadcasts to the other iPads). No approval needed.
  // Patch only tankChecks so a weather edit on another iPad isn't clobbered.
  const pushChecks = (next) => {
    setTankChecks(next)
    onLogSpray?.(sheet, { quiet: true, patch: { tankChecks: next } })
  }
  const toggleCheck = (pid) => {
    const c = tankChecks[String(curTank)] || []
    const nextC = c.includes(pid) ? c.filter((x) => x !== pid) : [...c, pid]
    pushChecks({ ...tankChecks, [String(curTank)]: nextC })
  }
  const changeTank = (n) => setCurTank(n) // local only
  const goNextTank = () => setCurTank((t) => Math.min(t + 1, tankCount))
  const sheetTargets = sheet.targets || (sheet.target ? [sheet.target] : [])
  const hasLocation = location && location.lat != null && location.lng != null

  async function fillWx() {
    if (!hasLocation) return
    setWxLoading(true)
    try {
      const w = await fetchCurrent(location.lat, location.lng)
      const next = { ...wx, ...w }
      setWx(next)
      saveWeather(next)
    } catch { /* ignore */ }
    setWxLoading(false)
  }
  // Persist just the weather (patch), so it merges with other iPads' ticks.
  const saveWeather = (next) => {
    wxDirtyRef.current = false
    onLogSpray?.(sheet, { quiet: true, patch: { weather: next } })
  }
  const saveLog = (complete) =>
    onLogSpray?.({
      ...sheet,
      weather: wx,
      tankChecks,
      completed: complete ? true : sheet.completed,
      completedBy: complete ? (sprayedBy || sheet.operator || '') : sheet.completedBy,
      // Write the operator column on sign-off too, so the record (and its header)
      // shows who sprayed it, and "Sprayed by" / operator stay one value.
      operator: complete ? (sprayedBy || sheet.operator || '') : sheet.operator,
      completedAt: complete ? new Date().toISOString() : sheet.completedAt,
      // Save exactly the signature drawn this session — no fallback to an old
      // one, so a changed applicator never inherits the previous signature.
      applicatorSignature: applicatorSig,
      applicatorPesticideLicense: complete ? (licenseFor.pesticide || '') : sheet.applicatorPesticideLicense,
      applicatorFertilizerLicense: complete ? (licenseFor.fertilizer || '') : sheet.applicatorFertilizerLicense,
    })
  // Director approval: verify the PIN (if one is set) before signing off.
  const doApprove = async () => {
    if (!sig) return
    setPinError('')
    try {
      await onApprove(sig, dirSig, dirPin)
    } catch (e) {
      setPinError(e?.message || 'Could not approve — try again.')
    }
  }
  // Reopen a signed-off spray to edit it. Clear the applicator signature so it
  // has to be drawn again by whoever re-signs.
  const reopen = () => {
    setApplicatorSig('')
    onLogSpray?.({ ...sheet, completed: false, applicatorSignature: '' })
  }
  // Manual save of the current sheet state (weather, check-offs, signature) —
  // patched so it merges with other iPads rather than overwriting their keys.
  const saveNow = () => {
    wxDirtyRef.current = false
    onLogSpray?.(sheet, { patch: { weather: wx, tankChecks, applicatorSignature: applicatorSig } })
  }

  // Print / export this one record — built as isolated HTML so only this sheet
  // is ever output (fixes the "other sheets show up" + blank-PDF bugs).
  const [pdfBusy, setPdfBusy] = useState(false)
  const buildRecordHtml = () => sheetRecordHTML(sheet, area, products, sheetTargets, courseInfo, location)
  const gaps = recordGaps(sheet, area, products, sheetTargets)
  const printRecord = () => printRecordSinglePage(buildRecordHtml())
  // Tank label — QR points at the first product's label URL if we have one.
  const printTankLabel = async () => {
    let qrImg = ''
    try {
      const labeled = (sheet.products || []).map((p) => products.find((pr) => pr.name === p.product)).find((pr) => pr && pr.labelUrl)
      const qrTarget = labeled?.labelUrl || (typeof window !== 'undefined' ? window.location.href : '')
      if (qrTarget) qrImg = await qrDataUrl(qrTarget, { width: 200 })
    } catch { /* no QR is fine */ }
    printRecordSinglePage(tankLabelHTML(sheet, area, products, sheetTargets, courseInfo, qrImg))
  }
  const exportPdf = async () => {
    setPdfBusy(true)
    try {
      const safe = `${sheet.area || 'Spray'}-${sheet.date || ''}`.replace(/[^\w-]+/g, '_')
      await pdfRecordHTML(buildRecordHtml(), `Spray-Sheet_${safe}.pdf`, { singlePage: true })
    } catch (e) { console.error(e) }
    setPdfBusy(false)
  }

  return (
    <div className="pt-6 pb-10">
      <div className="no-print flex items-center justify-between gap-2 mb-5">
        <button onClick={onBack} className="font-body text-sm font-medium text-slate-400 shrink-0">← Back</button>
        <div className="flex items-center gap-2 sm:gap-3">
          <StatusPill status={sheet.status} />
          {manage && (
            <button onClick={onEdit} className="font-body text-sm font-semibold px-3 py-1.5 rounded-full" style={{ color: FERN, border: `1px solid ${FERN}` }}>Edit</button>
          )}
          {/* Everything else tucked into one tidy menu */}
          <div className="relative">
            <button onClick={() => setMenuOpen((o) => !o)} className="font-body text-sm font-semibold px-2.5 py-1.5 rounded-full flex items-center gap-1" style={{ color: FOREST, border: `1px solid ${HAIR}` }} aria-label="More actions">
              More <ChevronDown size={14} />
            </button>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
                <div className="absolute right-0 mt-1 z-50 w-44 rounded-xl shadow-xl py-1" style={{ backgroundColor: 'white', border: `1px solid ${HAIR}` }}>
                  {[
                    ['Save', () => saveNow(), FERN],
                    ['Print', () => printRecord(), FOREST],
                    ['Tank label', () => printTankLabel(), FOREST],
                    ...(manage && onAssignRig && sprayers.length ? [['Set as sprayer mix', () => setRigPick(true), FOREST]] : []),
                    [pdfBusy ? 'Exporting…' : 'Export PDF', () => exportPdf(), FOREST],
                    ...(manage && onSprayAgain ? [['Spray again', () => onSprayAgain(), FOREST]] : []),
                    ...(manage && onDelete ? [['Delete', () => setConfirmDel(true), '#DC2626']] : []),
                  ].map(([label, fn, color]) => (
                    <button key={label} onClick={() => { setMenuOpen(false); fn() }} className="w-full text-left font-body text-sm px-4 py-2 hover:bg-slate-50" style={{ color }}>{label}</button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {gaps.length > 0 && (
        <div className="no-print mb-5 rounded-2xl p-4" style={{ backgroundColor: '#FBF1DA', border: '1px solid #EAD6A3' }}>
          <div className="flex items-center gap-2 mb-1.5">
            <AlertTriangle size={16} style={{ color: '#92660D' }} />
            <p className="font-body text-[13px] font-bold" style={{ color: '#92660D' }}>For a Maryland inspection record, this is still missing:</p>
          </div>
          <ul className="font-body text-[12.5px] leading-relaxed" style={{ color: '#7A5A12' }}>
            {gaps.map((g) => <li key={g} className="flex items-start gap-1.5"><span className="mt-[7px] w-1 h-1 rounded-full shrink-0" style={{ backgroundColor: '#B08A2A' }} />{g}</li>)}
          </ul>
          <p className="font-body text-[11px] mt-2" style={{ color: '#92660D' }}>You can still print — this is a reminder, not a block. Add the EPA Reg. No. in the Chemical Library and license #s in Settings → People.</p>
        </div>
      )}
      {rigPick && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(26,26,22,0.45)' }} onClick={() => setRigPick(false)}>
          <div className="bg-white rounded-2xl p-5 max-w-sm w-full shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <p className="font-display text-base font-bold text-slate-900 mb-1">Set this mix as a sprayer's current load</p>
            <p className="font-body text-[12px] text-slate-500 mb-3">Scanning that sprayer's QR will show this mix. Which sprayer is it in?</p>
            <div className="space-y-1.5 max-h-72 overflow-y-auto">
              {sprayers.map((r) => (
                <button key={r.id} onClick={() => { setRigPick(false); onAssignRig(r.id) }} className="w-full text-left font-body text-sm font-semibold px-3.5 py-2.5 rounded-xl border hover:bg-slate-50" style={{ borderColor: HAIR, color: FOREST }}>
                  {r.name}{r.tank ? <span className="font-normal text-slate-400"> · {r.tank}</span> : ''}
                </button>
              ))}
            </div>
            <button onClick={() => setRigPick(false)} className="w-full mt-3 py-2.5 rounded-xl text-sm font-semibold font-body text-slate-500 border border-slate-200">Cancel</button>
          </div>
        </div>
      )}
      {gaps.length === 0 && (sheet.completed || sheet.status === 'approved') && (
        <div className="no-print mb-5 rounded-2xl px-4 py-3 flex items-center gap-2" style={{ backgroundColor: '#E3F1E8', border: '1px solid #B9DCC6' }}>
          <Check size={16} style={{ color: '#2E7D46' }} />
          <p className="font-body text-[12.5px] font-semibold" style={{ color: '#2E7D46' }}>Record is inspection-ready — all Maryland fields are filled in.</p>
        </div>
      )}

      {confirmDel && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(26,26,22,0.45)' }} onClick={() => setConfirmDel(false)}>
          <div className="bg-white rounded-2xl p-5 max-w-sm w-full shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 mb-2">
              <AlertTriangle size={18} className="text-red-500" />
              <p className="font-display text-base font-bold text-slate-900">Delete this spray sheet?</p>
            </div>
            <p className="font-body text-sm text-slate-500 mb-4"><b>{sheet.area}</b> · {fmtDate(sheet.date)}. You'll get a few seconds to undo.</p>
            <div className="flex gap-2">
              <button onClick={() => setConfirmDel(false)} className="flex-1 py-2.5 rounded-xl text-sm font-semibold font-body text-slate-500 border border-slate-200">Cancel</button>
              <button onClick={() => { setConfirmDel(false); onDelete() }} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white" style={{ backgroundColor: '#DC2626' }}>Delete</button>
            </div>
          </div>
        </div>
      )}


      <div className="no-print">
        <h2 className="font-display text-2xl font-semibold text-slate-900 mb-1">{sheet.area}</h2>
        <p className="font-body text-sm text-slate-400 mb-5">{fmtDate(sheet.date)}</p>

        {/* Single full-width stack for both the crew iPad and the director's
            approval view: the specs box up top, the products (the working part
            of the sheet) spanning the whole screen, then the reference/sign-off
            cards — Before You Spray, Target, PPE, approval/log — flowing below. */}
        <div className="space-y-4">
          {/* The wide working area: specs, weather, products */}
          <div className="space-y-4">
          <Card>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-y-3 gap-x-4 font-body text-sm">
              <Row label="Date" value={<span className="flex items-center gap-1.5 flex-wrap">{sheet.date ? new Date(sheet.date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : '—'}{sheet.waterIn && <span className="font-body text-[9px] font-extrabold px-1.5 py-0.5 rounded uppercase tracking-wide text-white" style={{ backgroundColor: '#00B0F0', printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}>Water in</span>}</span>} />
              <Row label="Applicator" value={sheet.operator || <span className="text-slate-400">Not set — pick in “Sprayed by”</span>} />
              <Row label="Tanks" value={tanksLabel} />
              <Row label="Nozzle" value={area.nozzle || '—'} />
              <Row label="PSI" value={area.psi || '—'} />
              <Row label="Gal / Tank" value={area.galTank ?? '—'} />
              <Row label="Spray Rate" value={sprayRateGalAc(area) != null ? `${sprayRateGalAc(area)} gal/ac` : '—'} />
              <Row label="Area / tank" value={area.sqft ? `${area.sqft.toLocaleString()} sq ft` : '—'} />
              <Row label="Total area" value={area.sqft ? `${Math.round(area.sqft * tankCount).toLocaleString()} sq ft · ${((area.sqft * tankCount) / 43560).toFixed(1)} ac (× ${tankCount} tank${tankCount !== 1 ? 's' : ''})` : '—'} />
            </div>
          </Card>

          {(() => {
            const seen = new Set()
            const pulas = (sheet.products || [])
              .map((p) => products.find((pr) => pr.name === p.product))
              .filter((pr) => pr && String(pr.pulaUrl || '').trim() && !seen.has(pr.name) && seen.add(pr.name))
            if (!pulas.length) return null
            return (
              <div className="rounded-2xl border-2 p-3" style={{ background: '#FEF3DD', borderColor: '#FDE9C8' }}>
                <div className="flex items-start gap-2">
                  <AlertTriangle size={16} className="shrink-0 mt-0.5" style={{ color: '#92660D' }} />
                  <div className="min-w-0">
                    <p className="font-body text-[13px] font-bold" style={{ color: '#92660D' }}>Check the PULA bulletin before spraying</p>
                    <p className="font-body text-[11px]" style={{ color: '#92660D' }}>EPA Endangered-Species bulletins apply to this mix. Confirm today&apos;s bulletin for the course location.</p>
                    <div className="flex flex-wrap gap-2 mt-1.5">
                      {pulas.map((p) => (
                        <a key={p.name} href={p.pulaUrl} target="_blank" rel="noopener noreferrer" className="font-body text-[11px] font-bold px-2.5 py-1 rounded-full" style={{ background: '#fff', border: '1px solid #FDE9C8', color: '#92660D' }}>{p.name} bulletin ›</a>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )
          })()}

          {(sheet.weather.temp || sheet.weather.wind) && (
            <Card>
              <FieldLabel>Weather</FieldLabel>
              <div className="grid grid-cols-4 gap-2 mt-2 font-body text-sm">
                <div><p className="text-[10px] text-slate-400">Temp</p><p className="font-bold">{sheet.weather.temp || '—'}°F</p></div>
                <div><p className="text-[10px] text-slate-400">Wind</p><p className="font-bold">{sheet.weather.wind || '—'} mph</p></div>
                <div><p className="text-[10px] text-slate-400">Humidity</p><p className="font-bold">{sheet.weather.humidity || '—'}%</p></div>
                <div><p className="text-[10px] text-slate-400">Dir</p><p className="font-bold">{sheet.weather.windDir || '—'}</p></div>
              </div>
            </Card>
          )}

          {/* Products — amount per tank, with the total off to the side (your sheet's layout).
              Tick each product as it goes in the tank; syncs live across iPads. */}
          <Card>
            <div className="flex items-center justify-between mb-1">
              <div className="flex items-center gap-2">
                <FieldLabel noMargin>Products</FieldLabel>
                {!manage && (
                  <span className="font-body text-[9px] font-bold px-1.5 py-0.5 rounded-full flex items-center gap-1" style={{ backgroundColor: '#E8F3EC', color: FERN }}>
                    <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: FERN }} /> LIVE
                  </span>
                )}
              </div>
              <div className="flex gap-3 pr-1">
                <span className={`${manage ? 'w-16' : 'w-28'} text-center font-body text-[10px] font-bold text-slate-400 uppercase tracking-wide`}>Amt/Tank</span>
                <span className={`${manage ? 'w-16' : 'w-20'} text-center font-body text-[10px] font-bold text-slate-400 uppercase tracking-wide`}>Total</span>
              </div>
            </div>

            {tankCount > 1 && canFill && (
              <div className="mb-2 rounded-xl px-2.5 py-2" style={{ backgroundColor: '#F0F6F2' }}>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-body text-[10px] font-bold uppercase tracking-wide mr-1" style={{ color: FERN }}>Tanks</span>
                  {Array.from({ length: tankCount }, (_, i) => i + 1).map((n) => {
                    const done = tankIsComplete(tankChecks, n)
                    const some = (tankChecks[String(n)] || []).length > 0 && !done
                    const isCur = n === curTank
                    const partial = isPartialTank(n)
                    const bg = done ? FERN : some ? GOLD : 'white'
                    const fg = done || some ? 'white' : '#64748B'
                    const bord = isCur ? `2px solid ${FOREST}` : partial ? `1.5px dashed ${FERN}` : '1px solid #E2E8F0'
                    return (
                      <button key={n} onClick={() => changeTank(n)} title={partial ? `Partial tank — ${bd.remainderGal} gal` : `Full tank`} className="w-8 h-8 rounded-full font-body text-xs font-bold transition flex items-center justify-center" style={{ backgroundColor: bg, color: fg, border: bord }}>
                        {done ? <Check size={14} /> : n}
                      </button>
                    )
                  })}
                  <button onClick={goNextTank} className="font-body text-[11px] font-semibold px-2.5 py-1.5 rounded-full ml-1" style={{ color: FERN, border: '1px solid #CFE3D6' }}>Next →</button>
                  <span className="font-body text-[10px] font-semibold text-slate-500 ml-auto">{completedCount}/{tankCount} tanks done</span>
                </div>
                <p className="font-body text-[11px] mt-1.5 text-slate-500">
                  Filling <b style={{ color: FOREST }}>Tank {curTank}</b>{curIsPartial ? <> — <b style={{ color: FERN }}>partial, {bd.remainderGal} gal</b></> : ''}{tankIsComplete(tankChecks, curTank) ? ' — complete ✓' : ''}. Tap a tank to switch; other iPads can fill different tanks at the same time.
                </p>
              </div>
            )}

            {waterPerTankGal > 0 && (
              <div className="flex items-center justify-between rounded-xl px-3 py-2 mb-2" style={{ backgroundColor: '#EEF3EF', border: '1px solid #CFE3D6' }}>
                <span className="font-body text-[11px] font-bold uppercase tracking-wide" style={{ color: FERN }}>💧 Meter water · Tank {curTank}{curIsPartial ? ' (partial)' : ''}</span>
                <span className="font-display text-[17px] font-bold tabular-nums" style={{ color: FOREST }}>{waterPerTankGal} gal</span>
              </div>
            )}

            <div className="divide-y divide-slate-100">
              {sortByMixOrder(sheet.products.filter((p) => p.product), (p) => products?.find((pr) => pr.name === p.product), courseInfo?.mixOrder).map((p) => {
                const { amt, unit, total } = sheetLineAmts(parseFloat(p.rate), p.basis, bd, curPerTankSqft, p.forceGal)
                const prodInfo = products?.find((pr) => pr.name === p.product)
                const { min: labelMin, max: labelMax } = labelRange(prodInfo, p.basis)
                const rateNum = parseFloat(p.rate)
                const overLimit = isPesticideType(prodInfo?.type) && labelMax && rateNum && rateNum > labelMax
                // Only flag going OVER the label rate — under-rate is intentional often.
                const outOfRange = overLimit
                const stock = prodInfo?.stock ?? null
                const insufficient = stock !== null && total !== null && stock < total
                const checked = curChecks.includes(p.id)
                const measure = !manage && measureOut(amt, unit, productJug(prodInfo))
                return (
                  <div key={p.id} className="py-2.5 flex items-center gap-2.5 font-body">
                    {canFill && (
                      <button onClick={() => toggleCheck(p.id)} className="shrink-0" aria-label="Confirm in tank">
                        <span className="w-6 h-6 rounded-md border flex items-center justify-center transition" style={checked ? { backgroundColor: FERN, borderColor: FERN } : { borderColor: '#CBD5E1', backgroundColor: 'white' }}>
                          {checked && <Check size={14} className="text-white" />}
                        </span>
                      </button>
                    )}
                    <div className="min-w-0 flex-1" style={{ opacity: checked ? 0.55 : 1 }}>
                      <p className={`${manage ? 'text-sm font-semibold' : 'text-lg font-bold'} text-slate-800 flex items-center gap-1.5 flex-wrap`}>
                        {(() => { const tc = typeColorOf(prodInfo?.type); return (
                          <span className="rounded px-1.5 py-0.5" style={tc ? { backgroundColor: tc.bg, color: tc.text, printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' } : undefined}>{p.product}</span>
                        ) })()}
                        {overLimit && <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-red-100 text-red-600">OVER</span>}
                      </p>
                      <p className={`${manage ? 'text-[11px]' : 'text-xs'} text-slate-400`}>
                        {p.rate} {String(p.basis || '').replace(/\s*\/\s*/, '/')}{insufficient ? (Number(stock) < 0 ? ` · stock count needed` : ` · only ${stock} ${unit} in stock`) : ''}
                      </p>
                      {p.target && String(p.target).trim() && (
                        <p className="text-[11px] mt-0.5 flex items-start gap-1" style={{ color: FERN }}>
                          <Target size={11} className="shrink-0 mt-0.5" />
                          <span><span className="font-bold">Spraying for:</span> {p.target}</span>
                        </p>
                      )}
                      {grassConflicts(prodInfo, area).length > 0 && (
                        <p className="text-[10px] font-semibold text-red-600 mt-0.5">⚠ May damage {grassConflicts(prodInfo, area).join(', ')}</p>
                      )}
                      {(prodInfo?.labelUrl || prodInfo?.sdsUrl) && (
                        <div className="flex gap-2 mt-1" onClick={(e) => e.stopPropagation()}>
                          {prodInfo?.labelUrl && <a href={normalizeUrl(prodInfo.labelUrl)} target="_blank" rel="noopener noreferrer" className="text-[11px] font-bold" style={{ color: '#2563EB' }}>Label ↗</a>}
                          {prodInfo?.sdsUrl && <a href={normalizeUrl(prodInfo.sdsUrl)} target="_blank" rel="noopener noreferrer" className="text-[11px] font-bold" style={{ color: '#2563EB' }}>SDS ↗</a>}
                        </div>
                      )}
                    </div>
                    <div className={`${manage ? 'w-16' : 'w-28'} shrink-0 flex flex-col items-center`}>
                      <div className={`w-full ${manage ? 'py-1.5' : 'py-2.5'} text-center rounded-lg`} style={{ backgroundColor: '#FFF6DD' }}>
                        <p className={`${manage ? 'text-sm' : 'text-2xl'} font-bold text-slate-900 leading-none`}>{amt ?? '—'}</p>
                        <p className={`${manage ? 'text-[8px]' : 'text-[10px]'} text-slate-500 uppercase mt-0.5 font-semibold`}>{unit}</p>
                      </div>
                      {measure && (
                        <p className="text-xs mt-1 font-bold text-center leading-tight" style={{ color: '#2563EB' }}>
                          = {measure}
                        </p>
                      )}
                    </div>
                    <div className={`${manage ? 'w-16' : 'w-20'} text-center`}>
                      <p className={`${manage ? 'text-sm' : 'text-lg'} font-bold leading-none`} style={{ color: outOfRange ? '#DC2626' : FERN }}>{total != null && isFinite(Number(total)) ? Number(total).toLocaleString() : (total ?? '—')}</p>
                      <p className={`${manage ? 'text-[8px]' : 'text-[10px]'} text-slate-400 uppercase mt-0.5 font-semibold`}>{unit}</p>
                    </div>
                  </div>
                )
              })}
              {sheet.products.filter((p) => p.product).length === 0 && (
                <p className="py-3 font-body text-sm text-slate-400">No products on this sheet.</p>
              )}
            </div>
          </Card>

          {/* Mix & fill — the tank-fill order (by formulation), the amount +
              measure per tank, each product's share of the tank, the total
              solution, and a stock check for the whole job. */}
          {(() => {
            const plan = mixPlan(sheet, area, products, courseInfo?.mixOrder)
            if (!plan.hasProducts) return null
            return (
              <Card>
                <div className="flex items-center justify-between mb-1">
                  <FieldLabel noMargin>Mix &amp; Fill Order</FieldLabel>
                  <span className="font-body text-[11px] text-slate-400">{Number(plan.totalSolutionGal).toLocaleString()} gal solution · {plan.fullTanks} tank{plan.fullTanks === 1 ? '' : 's'}{plan.partialGal > 0 ? ` + ${plan.partialGal} gal` : ''}</span>
                </div>
                <p className="font-body text-[11px] text-slate-400 mb-2.5">Fill the tank about half with water, add each product in this order agitating between each, then top off.</p>
                {plan.stockIssues.length > 0 && (
                  <div className="rounded-lg px-3 py-2 mb-2.5 font-body text-[11px] flex items-start gap-1.5" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C' }}>
                    <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                    <span><b>Short on stock:</b> {plan.stockIssues.map((l) => `${l.name} (need ${Number(l.need).toLocaleString()}, have ${Number(l.stock) < 0 ? '0 — count needed' : Number(l.stock).toLocaleString()})`).join('; ')}. Order or reduce the job before spraying.</span>
                  </div>
                )}
                <ol className="space-y-1.5">
                  {plan.steps.map((st, i) => (
                    <li key={st.id} className="flex items-center gap-2.5 font-body">
                      <span className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-[12px] font-bold text-white" style={{ backgroundColor: st.short ? '#DC2626' : FERN }}>{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-semibold text-slate-800 leading-tight">
                          {st.name}
                          <span className="text-[10px] font-bold uppercase tracking-wide ml-1.5 px-1.5 py-0.5 rounded-full" style={{ backgroundColor: '#EEF2EF', color: FERN }}>{st.formLabel}</span>
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {st.total ?? '—'} {st.unit} total{st.pctOfTank != null ? ` · ~${st.pctOfTank}% of tank` : ''}
                          {st.measure ? <span style={{ color: '#2563EB' }}> · {st.measure}/tank</span> : ''}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
                {plan.totalLiquidPct != null && plan.totalLiquidPct > 0 && (
                  <p className="font-body text-[11px] text-slate-400 mt-2.5">Products make up about <b>{plan.totalLiquidPct}%</b> of each tank; the rest is water.{plan.totalLiquidPct > 12 ? ' That’s a heavy load — double-check compatibility and cut the water to fit.' : ''}</p>
                )}
              </Card>
            )
          })()}

          </div>

          {/* Right — reference & sign-off cards, stacked beside the products */}
          <div className="space-y-4">
          {/* Safety notice — carried over from the paper sheet */}
          <Card>
            <p className="font-body text-[11px] font-bold uppercase tracking-wide text-red-500 mb-1">Before you spray</p>
            <p className="font-body text-xs text-slate-600 leading-relaxed">
              Check ALL nozzles before leaving the maintenance area. Calculate rates BEFORE filling the sprayer.
            </p>
          </Card>

          {sheetTargets.length > 0 && (
            <Card>
              <FieldLabel>Target</FieldLabel>
              <div className="flex flex-wrap gap-1.5 mt-1">
                {sheetTargets.map((t) => (
                  <span key={t} className="font-body text-xs font-semibold px-2.5 py-1 rounded-full" style={{ backgroundColor: '#EDE7F6', color: '#7C3AED' }}>{t}</span>
                ))}
              </div>
            </Card>
          )}

          <Card>
            <FieldLabel>Instructions</FieldLabel>
            <p className="font-body text-sm text-slate-700 whitespace-pre-wrap">{sheet.instructions ? sheet.instructions : '—'}</p>
          </Card>

          <Card>
            <FieldLabel>PPE Required</FieldLabel>
            {sheet.ppe && sheet.ppe.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 mt-1">
                {sheet.ppe.map((item) => (
                  <span key={item} className="font-body text-xs font-semibold px-2.5 py-1 rounded-full" style={{ backgroundColor: '#FEF3DD', color: '#92660D' }}>{item}</span>
                ))}
              </div>
            ) : (
              <p className="font-body text-sm text-slate-400 mt-1">—</p>
            )}
          </Card>

          {/* Approval — only shown when there's actually something to do or show
              (the status is already on the pill up top, so no step-timeline). */}
          {(sheet.status === 'pending' || (sheet.status === 'approved' && sheet.directorSignature)) && (
            <Card>
              {sheet.status === 'pending' && approve && (
                <div className="space-y-2">
                  <FieldLabel noMargin>Approve this sheet</FieldLabel>
                  <Select value={sig} onChange={(v) => { setSig(v); setPinError('') }} options={approveOptions} placeholder={sprayApprover ? `${sprayApprover} approves sprays` : 'Select director to approve...'} />
                  {sig && (
                    <>
                      <div>
                        <FieldLabel>Approval PIN</FieldLabel>
                        <input type="password" inputMode="numeric" value={dirPin} onChange={(e) => { setDirPin(e.target.value.replace(/\D/g, '').slice(0, 8)); setPinError('') }} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body tracking-widest" placeholder="Enter your PIN" />
                        {pinError && <p className="font-body text-[11px] text-red-500 mt-1">{pinError}</p>}
                      </div>
                      <div>
                        <FieldLabel>Director signature</FieldLabel>
                        <SignaturePad value={dirSig} onChange={setDirSig} />
                      </div>
                    </>
                  )}
                  <button onClick={doApprove} disabled={!sig || !dirSig || !dirPin} className="w-full py-2.5 rounded-xl text-sm font-bold text-white disabled:opacity-40 flex items-center justify-center gap-2" style={{ backgroundColor: FOREST }}>
                    <Check size={15} /> Approve
                  </button>
                </div>
              )}
              {sheet.status === 'approved' && sheet.directorSignature && (
                <div>
                  <p className="font-body text-[12px] font-semibold text-slate-700 mb-1">Approved by {sheet.directorSig}{sheet.directorDate ? ` · ${new Date(sheet.directorDate).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}</p>
                  <img src={sheet.directorSignature} alt="Director signature" className="h-12 rounded border border-slate-100 bg-white" />
                </div>
              )}
              {sheet.status === 'pending' && !approve && (
                <p className="font-body text-xs text-slate-400">
                  Only the Director of Grounds can approve. This sheet is waiting for sign-off.
                </p>
              )}
            </Card>
          )}

          {/* Field log — appears once approved; where the crew records the spray */}
          {sheet.status === 'approved' && (
            <Card>
              {sheet.completed ? (
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <Check size={15} style={{ color: FERN }} />
                    <p className="font-body text-sm font-bold" style={{ color: FERN }}>Sprayed &amp; filed in Records</p>
                  </div>
                  <p className="font-body text-xs text-slate-500">
                    {sheet.completedBy ? `By ${sheet.completedBy}` : ''}{sheet.completedAt ? ` · ${new Date(sheet.completedAt).toLocaleString()}` : ''}
                  </p>
                  {(sheet.applicatorPesticideLicense || sheet.applicatorFertilizerLicense) && (
                    <p className="font-body text-[11px] text-slate-400 mt-0.5">
                      {sheet.applicatorPesticideLicense ? `Pesticide Lic: ${sheet.applicatorPesticideLicense}` : ''}
                      {sheet.applicatorPesticideLicense && sheet.applicatorFertilizerLicense ? ' · ' : ''}
                      {sheet.applicatorFertilizerLicense ? `Fertilizer Lic: ${sheet.applicatorFertilizerLicense}` : ''}
                    </p>
                  )}
                  {sheet.applicatorSignature && (
                    <img src={sheet.applicatorSignature} alt="Applicator signature" className="mt-2 h-12 rounded border border-slate-100 bg-white" />
                  )}
                  {!sheetApplied(sheet) && (
                    <div className="mt-2 rounded-lg px-3 py-2 font-body text-[11px] flex items-start gap-1.5" style={{ backgroundColor: '#FFF7E6', border: '1px solid #F0E4C8', color: '#8A5A12' }}>
                      <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                      <span><b>Not counted in the trackers.</b> This spray is missing its sign-off details (all tanks ticked + applicator signature), so it isn’t feeding growth-reg, disease or nutrition. Re-open it to finish.</span>
                    </div>
                  )}
                  <div className="flex gap-2 mt-3">
                    <button onClick={printRecord} className="font-body text-xs font-bold px-3.5 py-2 rounded-full text-white" style={{ backgroundColor: FOREST }}>Print record</button>
                    <button onClick={exportPdf} disabled={pdfBusy} className="font-body text-xs font-bold px-3.5 py-2 rounded-full disabled:opacity-50" style={{ color: FOREST, border: `1px solid ${FOREST}` }}>{pdfBusy ? 'Exporting…' : 'Export PDF'}</button>
                    <button onClick={reopen} className="font-body text-xs font-semibold px-3.5 py-2 rounded-full text-slate-500 border border-slate-200">Reopen (back to To Spray)</button>
                  </div>
                </div>
              ) : (canFill && productIds.length > 0 && !allTanksDone) ? (
                // Still spraying — keep the sign-off (weather + signature) tucked
                // away until the last tank is ticked off, then it appears below.
                // (A sheet with no products has nothing to tick, so we skip
                //  straight to the sign-off rather than getting stuck here.)
                <div className="text-center py-2">
                  <div className="w-10 h-10 rounded-full flex items-center justify-center mx-auto mb-2" style={{ backgroundColor: '#F0F6F2' }}>
                    <Droplet size={18} style={{ color: FERN }} />
                  </div>
                  <p className="font-body text-sm font-bold" style={{ color: FOREST }}>
                    Spraying in progress — {completedCount} of {tankCount} tank{tankCount > 1 ? 's' : ''} done
                  </p>
                  <p className="font-body text-xs text-slate-500 mt-1">
                    Tick off every product in each tank as you go. When the last tank is checked, the sign-off (weather &amp; signature) shows up here to finish the spray.
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between mb-2">
                    <FieldLabel noMargin>Log this spray</FieldLabel>
                    {hasLocation && (
                      <button type="button" onClick={fillWx} disabled={wxLoading} className="font-body text-xs font-bold flex items-center gap-1 disabled:opacity-50" style={{ color: FERN }}>
                        {wxLoading ? <Loader2 className="animate-spin" size={13} /> : <Cloud size={13} />}
                        {wxLoading ? 'Fetching…' : "Use today's weather"}
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2 mb-3">
                    {[['temp', 'Temp °F'], ['wind', 'Wind mph'], ['humidity', 'Humidity %'], ['windDir', 'Wind dir']].map(([k, ph]) => (
                      <input key={k} placeholder={ph} value={wx[k] || ''} onFocus={() => { wxDirtyRef.current = true }} onChange={(e) => setWx({ ...wx, [k]: e.target.value })} onBlur={() => saveWeather({ ...wx, [k]: wx[k] || '' })} className="border border-slate-200 rounded-xl px-3 py-2 text-sm font-body" />
                    ))}
                  </div>
                  <FieldLabel>Sprayed by</FieldLabel>
                  <Select value={sprayedBy} onChange={changeSprayedBy} options={operators} placeholder="Select…" />
                  {sprayedBy && (licenseFor.pesticide || licenseFor.fertilizer) && (
                    <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1.5 font-body text-[11px] text-slate-500">
                      {licenseFor.pesticide && <span>Pesticide Lic: <b className="text-slate-700">{licenseFor.pesticide}</b></span>}
                      {licenseFor.fertilizer && <span>Fertilizer Lic: <b className="text-slate-700">{licenseFor.fertilizer}</b></span>}
                    </div>
                  )}
                  {sprayedBy && !licenseFor.pesticide && !licenseFor.fertilizer && (
                    <p className="font-body text-[11px] text-amber-600 mt-1.5">No license on file for {sprayedBy}. Add it in Settings → People.</p>
                  )}

                  <div className="mt-3">
                    <FieldLabel>Applicator signature</FieldLabel>
                    <SignaturePad value={applicatorSig} onChange={setApplicatorSig} />
                  </div>

                  {(() => {
                    // A spray can't be signed off (and won't feed the growth-reg /
                    // disease / nutrition trackers) until every product is checked
                    // into every tank, the weather's filled in, and it's signed.
                    const weatherOk = !!(String(wx.temp).trim() && String(wx.humidity).trim() && String(wx.wind).trim())
                    // Block sign-off when the applicator's pesticide license has
                    // lapsed — an expired license can't legally apply a spray.
                    const licExp = String(licenseFor.pesticideExp || '').trim()
                    const licExpired = !!(licExp && licExp < localDateISO())
                    const missing = []
                    if (!allTanksDone) missing.push(`tick every product into all ${tankCount} tank${tankCount > 1 ? 's' : ''}`)
                    if (!weatherOk) missing.push('fill in the weather (temp, wind, humidity)')
                    if (!sprayedBy) missing.push('choose who sprayed it')
                    if (licExpired) missing.push(`renew ${sprayedBy}’s pesticide license — it expired ${licExp}`)
                    if (!applicatorSig) missing.push('add the applicator signature')
                    const canSubmit = missing.length === 0
                    return (
                      <>
                        <div className="flex gap-2 mt-3">
                          <button onClick={() => saveLog(false)} className="flex-1 py-2.5 rounded-xl text-sm font-semibold font-body text-slate-600 border border-slate-200">Save progress</button>
                          <button onClick={() => canSubmit && saveLog(true)} disabled={!canSubmit} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed" style={{ backgroundColor: FOREST }}>
                            <Check size={15} /> Mark as sprayed
                          </button>
                        </div>
                        {!canSubmit && (
                          <div className="mt-2 rounded-lg px-3 py-2 font-body text-[11px] flex items-start gap-1.5" style={{ backgroundColor: '#FFF7E6', border: '1px solid #F0E4C8', color: '#8A5A12' }}>
                            <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                            <span><b>Not counted yet.</b> Before this can be signed off and start counting toward growth-reg, disease &amp; nutrition, you still need to: {missing.join('; ')}.</span>
                          </div>
                        )}
                        <p className="font-body text-[11px] text-slate-400 mt-2">“Save progress” keeps your spot for multi-day sprays; “Mark as sprayed” files it in Records and starts it counting in the trackers.</p>
                      </>
                    )
                  })()}
                </>
              )}
            </Card>
          )}
          </div>
        </div>
      </div>
    </div>
  )
}

function FlowStep({ done, active, label, sub, icon }) {
  return (
    <div className="flex items-start gap-3">
      <div className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5" style={{ backgroundColor: done ? '#E8F3EC' : active ? '#FEF3DD' : '#F1F5F9', color: done ? FERN : active ? '#92660D' : '#94A3B8' }}>
        {icon}
      </div>
      <div>
        <p className="font-body text-sm font-semibold" style={{ color: done ? '#1E293B' : '#64748B' }}>{label}</p>
        <p className="font-body text-xs text-slate-400">{sub}</p>
      </div>
    </div>
  )
}

function Row({ label, value }) {
  return (
    <div>
      <p className="text-[10px] text-slate-400 uppercase">{label}</p>
      <p className="font-semibold text-slate-800">{value}</p>
    </div>
  )
}

// Liquid-fert calculator, AI label reader + file helper live in ./chemInventory.

// Shrink a photo/scan on the device before we store it, so a license copy is a
// small (~100–200 KB) JPEG rather than a multi-megabyte camera image.
function compressImage(file, maxDim = 1400, quality = 0.6) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const img = new Image()
      img.onload = () => {
        let { width, height } = img
        if (width > maxDim || height > maxDim) {
          if (width >= height) { height = Math.round(height * maxDim / width); width = maxDim }
          else { width = Math.round(width * maxDim / height); height = maxDim }
        }
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        canvas.getContext('2d').drawImage(img, 0, 0, width, height)
        resolve(canvas.toDataURL('image/jpeg', quality))
      }
      img.onerror = reject
      img.src = reader.result
    }
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

// Chemical Library + Inventory screens live in ./chemInventory (imported at top).

// Reports screen + all report components live in ./reports (imported at top).

// ── ONBOARDING WIZARD ─────────────────────────────────────────────────────
// Shown the first time a manager signs in (before courseInfo.onboarded is set).
// Captures the two things every club needs before the app is useful: how the
// course is laid out (name + holes, one row per course) and which grasses are
// actually on site. Both are stored in the courseInfo blob (no new migration).
// Prefilled from whatever's already there so an existing club just confirms.
function OnboardingWizard({ courseInfo = {}, grassTypes = [], areas = {}, soilTypes = [], onFinish, onSkip }) {
  const [step, setStep] = useState(0)
  const [clubName, setClubName] = useState(courseInfo.clubName || '')
  const [deptName, setDeptName] = useState(courseInfo.deptName || 'Golf Maintenance')
  const [courses, setCourses] = useState(
    Array.isArray(courseInfo.courses) && courseInfo.courses.length
      ? courseInfo.courses.map((c, i) => ({ name: c.name || '', holes: Number(c.holes) || 18, color: c.color || COURSE_COLORS[i % COURSE_COLORS.length].hex }))
      : [{ name: '', holes: 18, color: COURSE_COLORS[0].hex }]
  )
  const [aMap, setAMap] = useState(() => ({ ...areas }))
  const [siteGrasses, setSiteGrasses] = useState(courseInfo.siteGrasses || [])
  const [custom, setCustom] = useState('')
  const [customGrasses, setCustomGrasses] = useState([])
  const [saving, setSaving] = useState(false)

  const allGrasses = [...grassTypes, ...customGrasses.filter((g) => !grassTypes.includes(g))]
  const totalHoles = courses.reduce((s, c) => s + (Number(c.holes) || 0), 0)
  const cleanCourses = courses
    .map((c) => ({ name: String(c.name || '').trim(), holes: Number(c.holes) || 0, color: c.color }))
    .filter((c) => c.holes > 0)

  const setCourse = (i, patch) => setCourses((prev) => prev.map((c, j) => (j === i ? { ...c, ...patch } : c)))
  const addCourse = () => setCourses((prev) => [...prev, { name: '', holes: 18, color: COURSE_COLORS[prev.length % COURSE_COLORS.length].hex }])
  const removeCourse = (i) => setCourses((prev) => (prev.length > 1 ? prev.filter((_, j) => j !== i) : prev))
  const toggleGrass = (g) => setSiteGrasses((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]))
  const addCustom = () => {
    const g = custom.trim()
    if (!g || allGrasses.includes(g)) { setCustom(''); return }
    setCustomGrasses((prev) => [...prev, g])
    setSiteGrasses((prev) => [...prev, g])
    setCustom('')
  }

  const canNext = step === 0 ? clubName.trim().length > 0 : step === 1 ? cleanCourses.length > 0 : true

  const finish = async () => {
    setSaving(true)
    try {
      // Fold any newly-typed grasses into the club's library so they're pickable
      // everywhere, then record the site selection + course layout on courseInfo.
      const mergedLibrary = [...grassTypes, ...customGrasses.filter((g) => !grassTypes.includes(g))]
      await onFinish({
        courseInfo: {
          ...courseInfo,
          clubName: clubName.trim(),
          deptName: deptName.trim() || 'Golf Maintenance',
          courses: cleanCourses,
          holes: cleanCourses.reduce((s, c) => s + c.holes, 0),
          siteGrasses,
          onboarded: true,
        },
        areas: aMap,
        grassTypes: mergedLibrary,
      })
    } catch (e) { console.error(e) }
    setSaving(false)
  }

  const STEPS = ['Club', 'Courses', 'Areas', 'Grasses']
  const lastStep = STEPS.length - 1

  return (
    <div className="fixed inset-0 z-[60] flex items-start sm:items-center justify-center p-4 overflow-y-auto" style={{ backgroundColor: 'rgba(22,41,31,0.55)' }}>
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg my-6 overflow-hidden">
        <div className="px-6 pt-6 pb-4" style={{ backgroundColor: FOREST }}>
          <p className="font-display text-[10px] tracking-[0.25em] uppercase" style={{ color: GOLD }}>Welcome</p>
          <h2 className="font-display text-xl font-semibold text-white mt-0.5">Let's set up your course</h2>
          <div className="flex gap-1.5 mt-3">
            {STEPS.map((s, i) => (
              <div key={s} className="flex-1 h-1.5 rounded-full transition" style={{ backgroundColor: i <= step ? GOLD : 'rgba(255,255,255,0.2)' }} />
            ))}
          </div>
          <p className="font-body text-[11px] mt-2" style={{ color: 'rgba(255,255,255,0.7)' }}>Step {step + 1} of {STEPS.length} · {STEPS[step]}</p>
        </div>

        <div className="px-6 py-5">
          {step === 0 && (
            <div className="space-y-4">
              <p className="font-body text-sm text-slate-500">What should we call your club? This shows up across the app and on printed spray records.</p>
              <div>
                <FieldLabel>Club name</FieldLabel>
                <input value={clubName} onChange={(e) => setClubName(e.target.value)} placeholder="e.g. Congressional Country Club" className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
              </div>
              <div>
                <FieldLabel>Department</FieldLabel>
                <input value={deptName} onChange={(e) => setDeptName(e.target.value)} placeholder="Golf Maintenance" className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <p className="font-body text-sm text-slate-500">How many holes do you manage? Add a row for each course — the app builds your greens lists from this, so 36 or 54 holes stays organized.</p>
              <div className="space-y-2">
                {courses.map((c, i) => (
                  <div key={i} className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <input value={c.name} onChange={(e) => setCourse(i, { name: e.target.value })} placeholder={courses.length > 1 ? `Course ${i + 1} name` : 'Course name (optional)'} className="flex-1 min-w-0 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
                      <div className="shrink-0" style={{ width: 120 }}>
                        <SearchSelect value={Number(c.holes) || 18} options={[9, 18, 27].map((h) => ({ value: h, label: `${h} holes` }))} onPick={(v) => setCourse(i, { holes: Number(v) })} sort={false} />
                      </div>
                      {courses.length > 1 && (
                        <button type="button" onClick={() => removeCourse(i)} className="text-slate-300 hover:text-red-500 transition shrink-0" aria-label="Remove course"><Trash2 size={16} /></button>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 pl-1">
                      <span className="font-body text-[10px] font-bold uppercase tracking-wide" style={{ color: '#94A3B8' }}>Color</span>
                      {COURSE_COLORS.map((col) => (
                        <button key={col.hex} type="button" onClick={() => setCourse(i, { color: col.hex })} title={col.name} className="w-5 h-5 rounded-full" style={{ backgroundColor: col.hex, outline: c.color === col.hex ? `2px solid ${FOREST}` : 'none', outlineOffset: 2 }} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              <button type="button" onClick={addCourse} className="font-body text-xs font-bold flex items-center gap-1.5" style={{ color: FERN }}>
                <Plus size={14} /> Add another course
              </button>
              <div className="rounded-xl px-3 py-2 font-body text-[12px] font-semibold" style={{ backgroundColor: '#F0F6F2', color: FERN }}>
                {totalHoles} holes total{cleanCourses.length > 1 ? ` across ${cleanCourses.length} courses` : ''}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <p className="font-body text-sm text-slate-500">What's on each course? Add the areas — greens, tees, fairways… — and their grass, size, height of cut and soil. You can change all of this later in Settings.</p>
              {cleanCourses.length === 0
                ? <p className="font-body text-[12px] text-slate-400">Add a course first (go back a step).</p>
                : <CourseAreaRows courses={cleanCourses} aMap={aMap} setAMap={setAMap} grassTypes={[...grassTypes, ...customGrasses].filter((g, i, a) => a.indexOf(g) === i)} soilTypes={soilTypes} />}
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <p className="font-body text-sm text-slate-500">Which grasses do you have on site? The app uses these to suggest nitrogen targets and flag products that can damage them — you'll only see these grasses in the pickers.</p>
              <div className="flex flex-wrap gap-1.5">
                {allGrasses.map((g) => {
                  const on = siteGrasses.includes(g)
                  return (
                    <button key={g} type="button" onClick={() => toggleGrass(g)} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full transition border" style={on ? { backgroundColor: FERN, color: 'white', borderColor: FERN } : { backgroundColor: 'white', color: '#64748B', borderColor: '#E2E8F0' }}>{g}</button>
                  )
                })}
              </div>
              <div className="flex items-center gap-2">
                <input value={custom} onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom() } }} placeholder="Add another grass…" className="flex-1 min-w-0 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
                <button type="button" onClick={addCustom} disabled={!custom.trim()} className="font-body text-xs font-bold px-3 py-2.5 rounded-xl text-white disabled:opacity-40 shrink-0" style={{ backgroundColor: FERN }}>Add</button>
              </div>
              {siteGrasses.length === 0 && <p className="font-body text-[11px] text-slate-400">Pick at least one so the plan knows what you're growing (you can change this later in Settings).</p>}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-between gap-3">
          <button type="button" onClick={step === 0 ? onSkip : () => setStep((s) => s - 1)} className="font-body text-xs font-bold px-4 py-2.5 rounded-full text-slate-500">
            {step === 0 ? 'Skip for now' : 'Back'}
          </button>
          {step < lastStep ? (
            <button type="button" onClick={() => setStep((s) => s + 1)} disabled={!canNext} className="font-body text-xs font-bold px-6 py-2.5 rounded-full text-white disabled:opacity-40" style={{ backgroundColor: FOREST }}>Next</button>
          ) : (
            <button type="button" onClick={finish} disabled={saving} className="font-body text-xs font-bold px-6 py-2.5 rounded-full text-white disabled:opacity-50" style={{ backgroundColor: FOREST }}>{saving ? 'Saving…' : 'Finish setup'}</button>
          )}
        </div>
      </div>
    </div>
  )
}

// ── SETTINGS ──────────────────────────────────────────────────────────────
function SettingsPage({ areas, operators, directors, targets, sheetTypes, courseInfo, location, grassTypes, soilTypes, applicatorLicenses, userRole, canUsers = false, onSave }) {
  const [section, setSection] = useState('course')
  // Grasses actually on site (from onboarding) drive the area/turf pickers; the
  // full library is still edited in Lists and offered when nothing's selected.
  const siteGrasses = courseInfo?.siteGrasses || []
  const grassChoices = siteGrasses.length ? siteGrasses : grassTypes

  return (
    <div className="pt-6 pb-10">
      <SectionHeader title="Settings" subtitle="Manage people, areas, and club details — changes apply everywhere instantly" />

      <div className="flex gap-2 mt-4 mb-5 overflow-x-auto pb-1">
        {[['property', 'Property Setup'], ['course', 'Course Info'], ['location', 'Location'], ['aerial', 'Course Aerial'], ['people', 'People'], ...(canUsers ? [['users', 'Users & Logins']] : []), ['areas', 'Sprayer Areas'], ['sprayers', 'Sprayers'], ['lists', 'Lists'], ['backup', 'Backup']].map(([k, l]) => (
          <button key={k} onClick={() => setSection(k)} className="font-body text-xs font-semibold px-3.5 py-1.5 rounded-full whitespace-nowrap transition" style={section === k ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>
            {l}
          </button>
        ))}
      </div>

      {section === 'property' && <PropertySetup courseInfo={courseInfo} areas={areas} grassTypes={grassChoices} soilTypes={soilTypes} onSave={onSave} />}
      {section === 'course' && <CourseInfoSettings courseInfo={courseInfo} grassTypes={grassTypes} onSave={onSave} />}
      {section === 'location' && <LocationSettings location={location} onSave={onSave} />}
      {section === 'aerial' && <AerialSettings />}
      {section === 'people' && <PeopleSettings operators={operators} directors={directors} applicatorLicenses={applicatorLicenses} userRole={userRole} approver={courseInfo?.sprayApprover || ''} onSave={onSave} />}
      {section === 'users' && canUsers && <UsersSettings />}
      {section === 'areas' && <AreasSettings areas={areas} grassTypes={grassChoices} soilTypes={soilTypes} courses={courseInfo?.courses || []} onSave={onSave} />}
      {section === 'sprayers' && <SprayersSettings courseInfo={courseInfo} onSave={onSave} />}
      {section === 'lists' && <ListsSettings targets={targets} sheetTypes={sheetTypes} grassTypes={grassTypes} soilTypes={soilTypes} courseInfo={courseInfo} onSave={onSave} />}
      {section === 'backup' && <BackupSettings courseInfo={courseInfo} />}
    </div>
  )
}

// ── USERS & LOGINS (Directors only) ─────────────────────────────────────────
// Create logins, set roles, reset passwords and remove users without leaving
// the app. All the real work happens server-side in /api/users with the
// service-role key; this screen only calls it.
const ROLE_LABEL = { operator: 'Operator', assistant: 'Assistant Supt.', superintendent: 'Superintendent', director: 'Director', finance: 'Finance' }
const ROLE_STYLE = {
  director: { backgroundColor: '#FBF4DF', color: '#886717', border: '1px solid #E7D9A8' },
  superintendent: { backgroundColor: '#EAF2EC', color: '#2F5A3D', border: '1px solid #D5E5DA' },
  assistant: { backgroundColor: '#EAF2EC', color: '#2F5A3D', border: '1px solid #D5E5DA' },
  finance: { backgroundColor: '#EAF0F6', color: '#2D4A73', border: '1px solid #CFDDF0' },
  operator: { backgroundColor: '#F1F5F9', color: '#475569', border: '1px solid #E2E8F0' },
}
function UsersSettings() {
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState(null)
  const [notice, setNotice] = useState(null)
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ fullName: '', email: '', role: 'operator', notify: true })
  const [busy, setBusy] = useState(false)

  const load = async () => {
    setLoading(true); setErr(null)
    try {
      const r = await fetch('/api/users'); const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'Could not load users')
      setUsers(d.users || [])
    } catch (e) { setErr(e.message) }
    setLoading(false)
  }
  useEffect(() => { load() }, [])

  const call = async (method, body) => {
    const r = await fetch('/api/users', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(d.error || 'Something went wrong')
    return d
  }
  const create = async () => {
    if (!form.email.trim()) { setErr('Enter an email.'); return }
    setBusy(true); setErr(null); setNotice(null)
    try {
      const d = await call('POST', form)
      const emailedTxt = d.emailed ? ' ✓ Emailed to them.' : (d.emailConfigured ? " Couldn't email it — share it manually." : " Email isn't set up — share it manually.")
      setNotice(`Login created for ${form.email}.\nTemporary password: ${d.tempPassword}.${emailedTxt}\nThey sign in with this and can change it.`)
      setForm({ fullName: '', email: '', role: 'operator', notify: true }); setAdding(false)
      await load()
    } catch (e) { setErr(e.message) }
    setBusy(false)
  }
  const setRole = async (id, role) => { setBusy(true); setErr(null); try { await call('PATCH', { id, role }); await load() } catch (e) { setErr(e.message) } setBusy(false) }
  const resetPw = async (u) => { setBusy(true); setErr(null); setNotice(null); try { const d = await call('PATCH', { id: u.id, password: '' }); setNotice(`New temporary password for ${u.email}: ${d.tempPassword}.${d.emailed ? ' ✓ Emailed to them.' : ' Share it manually.'}`) } catch (e) { setErr(e.message) } setBusy(false) }
  const remove = async (u) => { if (!window.confirm(`Remove ${u.fullName} (${u.email})? They lose access immediately.`)) return; setBusy(true); setErr(null); try { await call('DELETE', { id: u.id }); await load() } catch (e) { setErr(e.message) } setBusy(false) }

  const inputCls = 'w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white'
  return (
    <div>
      <div className="flex items-center justify-between mb-3 gap-2 flex-wrap">
        <p className="font-body text-xs text-slate-500 max-w-md">Create logins, set roles and reset passwords — no Supabase needed. Managers only.</p>
        <button onClick={() => { setAdding((v) => !v); setErr(null); setNotice(null) }} className="font-body text-xs font-bold px-3.5 py-2 rounded-full text-white flex items-center gap-1.5 shrink-0" style={{ backgroundColor: FOREST }}>
          <Plus size={14} /> Add user
        </button>
      </div>

      {notice && <div className="rounded-xl p-3 mb-3 font-body text-[13px] whitespace-pre-line break-words" style={{ backgroundColor: '#EAF2EC', color: '#2F5A3D', border: '1px solid #D5E5DA' }}>{notice}</div>}
      {err && <div className="rounded-xl p-3 mb-3 font-body text-[13px]" style={{ backgroundColor: '#FEF2F2', color: '#B91C1C', border: '1px solid #FECACA' }}>{err}</div>}

      {adding && (
        <Card>
          <p className="font-display text-base font-semibold text-slate-900 mb-3">Add a user</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div><FieldLabel>Full name</FieldLabel><input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className={inputCls} placeholder="First Last" /></div>
            <div><FieldLabel>Email (their login)</FieldLabel><input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputCls} placeholder="person@ccclub.org" inputMode="email" /></div>
            <div>
              <FieldLabel>Role</FieldLabel>
              <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className={inputCls}>
                <option value="operator">Operator — crew (read-only + spray/sign)</option>
                <option value="assistant">Assistant Superintendent — manage the plan</option>
                <option value="superintendent">Superintendent — manage the plan</option>
                <option value="director">Director — manage + approve</option>
                <option value="finance">Finance — Budget only (CFO / Accounting)</option>
              </select>
            </div>
          </div>
          <label className="flex items-center gap-2 mt-3 cursor-pointer select-none">
            <input type="checkbox" checked={form.notify} onChange={(e) => setForm({ ...form, notify: e.target.checked })} className="w-4 h-4 rounded" style={{ accentColor: FERN }} />
            <span className="font-body text-xs text-slate-600">Also email them the temporary password</span>
          </label>
          <p className="font-body text-[11px] text-slate-400 mt-1">Creating the login makes a temporary password. It shows here so you can hand it over, and is emailed too if email is set up. They sign in with it and can change it on the sign-in page.</p>
          <div className="flex gap-2 mt-3">
            <button onClick={() => setAdding(false)} className="flex-1 py-2.5 rounded-xl text-sm font-semibold font-body text-slate-500 border border-slate-200">Cancel</button>
            <button onClick={create} disabled={busy} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white disabled:opacity-50 flex items-center justify-center gap-2" style={{ backgroundColor: FOREST }}>{busy ? <Loader2 size={15} className="animate-spin" /> : null} Create login</button>
          </div>
        </Card>
      )}

      {loading ? (
        <div className="text-center py-10 font-body text-sm text-slate-400"><Loader2 size={16} className="animate-spin inline mr-2" /> Loading users…</div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-2 mt-3 items-start">
          {users.map((u) => (
            <div key={u.id} className="bg-white rounded-2xl border border-black/5 p-3 shadow-sm">
              <div className="flex items-center gap-2 mb-2">
                <div className="min-w-0 flex-1">
                  <p className="font-body text-sm font-bold text-slate-900 truncate">{u.fullName}</p>
                  <p className="font-body text-[11px] text-slate-400 truncate">{u.email}{u.lastSignIn ? ` · last in ${fmtDate(u.lastSignIn)}` : ' · never signed in'}</p>
                </div>
                <span className="font-body text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0" style={ROLE_STYLE[u.role]}>{ROLE_LABEL[u.role] || u.role}</span>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <select value={u.role} disabled={busy} onChange={(e) => setRole(u.id, e.target.value)} className="border border-slate-200 rounded-lg px-2 py-1.5 text-[12px] font-body bg-white">
                  <option value="operator">Operator</option>
                  <option value="assistant">Assistant Superintendent</option>
                  <option value="superintendent">Superintendent</option>
                  <option value="director">Director</option>
                  <option value="finance">Finance</option>
                </select>
                <button onClick={() => resetPw(u)} disabled={busy} className="font-body text-[11px] font-semibold px-2.5 py-1.5 rounded-full border border-slate-200 text-slate-600 disabled:opacity-50">Reset password</button>
                <button onClick={() => remove(u)} disabled={busy} className="text-red-400 p-1.5 ml-auto disabled:opacity-50" title="Remove user"><Trash2 size={15} /></button>
              </div>
            </div>
          ))}
          {users.length === 0 && <p className="font-body text-sm text-slate-400 col-span-full text-center py-6">No users yet — add your first login above.</p>}
        </div>
      )}
    </div>
  )
}

// Full-data backup — downloads everything the club has entered as one JSON
// file, so the data is never trapped in the app. A commercial must-have: a
// club can keep its own copy, move it, or hand it to support.
function BackupSettings({ courseInfo = {} }) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null) // { counts, error }

  const exportAll = async () => {
    setBusy(true); setResult(null)
    try {
      // Each dataset is fetched independently — one failing table never sinks
      // the whole backup; it just records an error for that dataset.
      const jobs = {
        settings: () => db.fetchSettings(),
        products: () => db.fetchProducts(),
        sheets: () => db.fetchSheets(),
        fertSheets: () => db.fetchFertSheets(),
        clippings: () => db.fetchClippings(),
        practices: () => db.fetchCulturalPractices(),
        greensSpeeds: () => db.fetchGreensSpeeds(),
        scouting: () => db.fetchScouting(),
        soilTests: () => db.fetchSoilTests(),
        deliveries: () => db.fetchDeliveries(),
        parts: () => db.fetchParts(),
        shapes: () => db.fetchShapes(),
        playbook: () => db.fetchPlaybookItems(),
        tournaments: () => db.fetchTournaments(),
      }
      const data = {}
      const counts = {}
      const errors = {}
      await Promise.all(Object.entries(jobs).map(async ([key, fn]) => {
        try {
          const v = await fn()
          data[key] = v
          counts[key] = Array.isArray(v) ? v.length : (v ? 1 : 0)
        } catch (e) { errors[key] = String(e?.message || e) }
      }))
      // Programs carry their applications separately — pull those too.
      try {
        const programs = await db.fetchPrograms()
        data.programs = programs
        counts.programs = Array.isArray(programs) ? programs.length : 0
        const apps = []
        for (const p of programs || []) {
          try { const a = await db.fetchApplications(p.id); (a || []).forEach((x) => apps.push(x)) } catch {}
        }
        data.applications = apps
        counts.applications = apps.length
      } catch (e) { errors.programs = String(e?.message || e) }

      const bundle = {
        _backup: 'golf-grounds-management',
        version: 1,
        exportedAt: new Date().toISOString(),
        club: courseInfo?.clubName || '',
        data,
      }
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      const safe = (courseInfo?.clubName || 'club').replace(/[^\w-]+/g, '_')
      a.href = url
      a.download = `backup_${safe}_${localDateISO()}.json`
      document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 4000)
      setResult({ counts, error: Object.keys(errors).length ? errors : null })
    } catch (e) {
      setResult({ counts: null, error: { all: String(e?.message || e) } })
    }
    setBusy(false)
  }

  const totalRows = result?.counts ? Object.values(result.counts).reduce((a, b) => a + (Number(b) || 0), 0) : 0

  return (
    <div className="max-w-2xl space-y-4">
      <div className="bg-white rounded-2xl border border-black/5 p-5 shadow-sm">
        <div className="flex items-center gap-2 mb-1">
          <CloudUpload size={18} style={{ color: FOREST }} />
          <p className="font-display text-base font-semibold text-slate-900">Download a full backup</p>
        </div>
        <p className="font-body text-[13px] text-slate-500 mb-4">Saves <b>everything</b> the club has entered — products, spray &amp; fert sheets, clippings, greens speed, soil tests, scouting, practices, parts, playbook, tournaments and all your settings — to one file on this device. Keep it somewhere safe; it&apos;s your own copy of the data.</p>
        <button onClick={exportAll} disabled={busy} className="font-body text-sm font-bold px-5 py-2.5 rounded-full text-white flex items-center gap-2 disabled:opacity-60" style={{ backgroundColor: FOREST }}>
          {busy ? <Loader2 size={15} className="animate-spin" /> : <CloudUpload size={15} />}
          {busy ? 'Gathering your data…' : 'Export all data'}
        </button>

        {result && (
          <div className="mt-4 rounded-xl p-3" style={{ backgroundColor: '#F0F6F2', border: '1px solid #CFE3D6' }}>
            <p className="font-body text-[13px] font-bold" style={{ color: FERN }}>✓ Backup downloaded — {totalRows.toLocaleString()} record{totalRows !== 1 ? 's' : ''} saved.</p>
            {result.counts && (
              <div className="flex flex-wrap gap-x-4 gap-y-0.5 mt-2">
                {Object.entries(result.counts).filter(([, n]) => n > 0).map(([k, n]) => (
                  <span key={k} className="font-body text-[11px] text-slate-500"><b className="text-slate-700">{n}</b> {k}</span>
                ))}
              </div>
            )}
            {result.error && (
              <p className="font-body text-[11px] mt-2" style={{ color: '#B45309' }}>Some data couldn&apos;t be read: {Object.keys(result.error).join(', ')}. The rest saved fine.</p>
            )}
          </div>
        )}
      </div>
      <p className="font-body text-[11px] text-slate-400 px-1">Tip: download a backup before a big change, and at the end of each season. The file is plain JSON — it opens in any text editor and can be handed to support to restore.</p>
    </div>
  )
}

// Sprayers / rigs — a registry of the club's spray machines, each with a
// permanent QR sticker. Scanning a rig's QR opens a public page showing what's
// currently mixed in it (set from a spray record) and links to the labels.
function SprayersSettings({ courseInfo = {}, onSave }) {
  const sprayers = Array.isArray(courseInfo.sprayers) ? courseInfo.sprayers : []
  const [name, setName] = useState('')
  const [tank, setTank] = useState('')
  const [busy, setBusy] = useState(false)
  const rigMix = courseInfo.rigMix || {}
  const key = courseInfo.partsKey || ''

  const save = (list, extra = {}) => onSave({ courseInfo: { ...courseInfo, sprayers: list, ...extra } })
  const add = async () => {
    if (!name.trim()) return
    setBusy(true)
    // A club key (shared with the crew QR) rides in each rig link; make one if absent.
    const extra = key ? {} : { partsKey: (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2)).replace(/-/g, '').slice(0, 16) }
    await save([...sprayers, { id: 'rig_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: name.trim(), tank: tank.trim() }], extra)
    setName(''); setTank(''); setBusy(false)
  }
  const remove = (id) => { if (confirm('Remove this sprayer?')) save(sprayers.filter((r) => r.id !== id)) }

  const rigUrl = (id) => `${typeof window !== 'undefined' ? window.location.origin : ''}/rig?k=${encodeURIComponent(courseInfo.partsKey || '')}&r=${encodeURIComponent(id)}`

  const printLabels = async () => {
    const withQr = await Promise.all(sprayers.map(async (r) => ({ r, qr: await qrDataUrl(rigUrl(r.id), { width: 260 }) })))
    const cards = withQr.map(({ r, qr }) => `<div style="border:2px solid #16291F;border-radius:12px;padding:14px;text-align:center;width:250px;display:inline-block;margin:6px;vertical-align:top;font-family:Arial,sans-serif">
      <div style="font-size:9px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#C9A84C">${esc(courseInfo.clubName || 'Grounds')} · Sprayer</div>
      <div style="font-size:20px;font-weight:800;color:#16291F;margin:2px 0 8px">${esc(r.name)}</div>
      <img src="${qr}" style="width:180px;height:180px" />
      <div style="font-size:10px;color:#6B6F6C;margin-top:6px">Scan to see the current mix &amp; labels</div>
    </div>`).join('')
    const html = `<div style="padding:14px">${cards}</div>`
    printRecordSinglePage(html)
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const readingsUrl = `${origin}/api/readings`
  const enableFeed = async () => {
    const gen = (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2)).replace(/-/g, '').slice(0, 16)
    await save(sprayers, { partsKey: gen })
  }
  const copy = (text) => { try { navigator.clipboard?.writeText(text) } catch { /* ignore */ } }

  return (
    <div className="max-w-2xl space-y-4">
      {/* Sensor / DEACON data feed — POST readings straight into Field Data */}
      <div className="bg-white rounded-2xl border border-black/5 p-5 shadow-sm">
        <p className="font-display text-base font-semibold text-slate-900 mb-1">Sensor / DEACON data feed</p>
        <p className="font-body text-[13px] text-slate-500 mb-3">Let DEACON, POGO, Spiio or a scheduled job POST moisture, green speed, firmness &amp; clipping readings straight into Field Data — no browser scraping. They go to this URL with your club key.</p>
        {key ? (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <code className="flex-1 min-w-0 truncate font-mono text-[12px] bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2">{readingsUrl}?k={key}</code>
              <button onClick={() => copy(`${readingsUrl}?k=${key}`)} className="font-body text-[11px] font-bold px-3 py-2 rounded-full shrink-0" style={{ color: FOREST, border: `1px solid ${HAIR}` }}>Copy</button>
            </div>
            <p className="font-body text-[11px] text-slate-400">POST JSON <code className="font-mono">{'{ k, readings:[{type, area, date, value, unit}] }'}</code> or CSV (<code className="font-mono">type,area,date,value,unit</code>). Types: moisture, clipping, greenspeed, firmness. It uses the same key as the crew QR codes.</p>
          </div>
        ) : (
          <button onClick={enableFeed} className="font-body text-sm font-bold px-4 py-2.5 rounded-xl text-white" style={{ backgroundColor: FOREST }}>Enable data feed</button>
        )}
      </div>
      <div className="bg-white rounded-2xl border border-black/5 p-5 shadow-sm">
        <p className="font-display text-base font-semibold text-slate-900 mb-1">Sprayers &amp; rigs</p>
        <p className="font-body text-[13px] text-slate-500 mb-4">Register each spray machine and print it a permanent QR sticker. From any spray record, tap <b>“Set as sprayer mix”</b> to tie that mix to a rig — then scanning the sticker shows what’s loaded and links to the labels.</p>

        <div className="flex flex-wrap gap-2 items-end mb-4">
          <div className="flex-1 min-w-[140px]"><FieldLabel>Sprayer name</FieldLabel><input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add() }} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="e.g. HD200 #1" /></div>
          <div className="w-32"><FieldLabel>Tank size</FieldLabel><input value={tank} onChange={(e) => setTank(e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="e.g. 200 gal" /></div>
          <button onClick={add} disabled={busy || !name.trim()} className="font-body text-sm font-bold px-4 py-2.5 rounded-xl text-white disabled:opacity-50" style={{ backgroundColor: FOREST }}>Add</button>
        </div>

        {sprayers.length === 0 ? (
          <p className="font-body text-[12px] text-slate-400">No sprayers yet. Add your rigs above.</p>
        ) : (
          <div className="space-y-2">
            {sprayers.map((r) => {
              const mix = rigMix[r.id]
              return (
                <div key={r.id} className="flex items-center gap-3 rounded-xl border p-3" style={{ borderColor: HAIR }}>
                  <div className="min-w-0 flex-1">
                    <p className="font-body text-sm font-semibold text-slate-900">{r.name}{r.tank ? <span className="font-normal text-slate-400"> · {r.tank}</span> : ''}</p>
                    <p className="font-body text-[11px] text-slate-400 truncate">{mix ? `Loaded: ${mix.area || 'mix'} · ${(mix.products || []).map((p) => p.name).join(', ') || '—'}` : 'No mix assigned yet'}</p>
                  </div>
                  <button onClick={() => remove(r.id)} className="text-red-400 p-1.5 shrink-0"><Trash2 size={15} /></button>
                </div>
              )
            })}
          </div>
        )}

        {sprayers.length > 0 && (
          <button onClick={printLabels} className="mt-4 font-body text-sm font-bold px-4 py-2.5 rounded-full text-white flex items-center gap-2" style={{ backgroundColor: FOREST }}><QrCode size={15} /> Print QR labels</button>
        )}
      </div>
    </div>
  )
}

// Palette a course can be tagged with — drives the course bar + section colors.
const COURSE_COLORS = [
  { hex: '#2563EB', name: 'Blue' }, { hex: '#D4A017', name: 'Gold' }, { hex: '#3A6B4A', name: 'Green' },
  { hex: '#B23A2E', name: 'Red' }, { hex: '#7C3AED', name: 'Purple' }, { hex: '#0E7490', name: 'Teal' },
  { hex: '#B45309', name: 'Amber' }, { hex: '#1A1A16', name: 'Black' },
]
const ACRES_PER_SQFT = 1 / 43560
const areaTok = (s) => String(s || '').trim().split(/\s+/)[0].toLowerCase()
// Shared areas with no Blue/Gold prefix — map them to a course by name so the
// course filters and counts can still place them. An explicit tag always wins.
const UNPREFIXED_AREA_COURSE = { 'natives': 'Blue', 'native': 'Blue', 'driving range': 'Blue', 'range': 'Blue', 'practice range': 'Blue' }
// Which course an area belongs to: an explicit tag wins, else guess by first
// word, else a known unprefixed-area default (e.g. Natives, Driving Range).
function areaCourseOf(area, name, courseNames) {
  if (area?.course) return area.course
  const t = areaTok(name)
  const byTok = courseNames.find((c) => areaTok(c) === t)
  if (byTok) return byTok
  const guess = UNPREFIXED_AREA_COURSE[String(name || '').trim().toLowerCase()]
  return (guess && courseNames.includes(guess)) ? guess : ''
}
const COMMON_AREAS = ['Greens', 'Tees', 'Fairways', 'Approaches', 'Collars', 'Rough', 'Bunkers', 'Practice Green', 'Range', 'Nursery']

// The per-course area editor — shared by Settings → Property Setup and the
// first-run wizard. Each area carries grass, size, height of cut and soil type,
// and is tagged to a course. Edits are held in a draft; the parent persists.
function CourseAreaRows({ courses, aMap, setAMap, grassTypes = [], soilTypes = [] }) {
  const courseNames = courses.map((c) => c.name).filter(Boolean)
  const setArea = (name, patch) => setAMap((m) => ({ ...m, [name]: { ...(m[name] || {}), ...patch } }))
  const addArea = (course, label) => {
    let base = label || 'New area'
    let nm = courseNames.length ? `${course} ${base}` : base
    let i = 2; while (aMap[nm]) { nm = `${(courseNames.length ? course + ' ' : '')}${base} ${i++}` }
    setAMap((m) => ({ ...m, [nm]: { course, grasses: [], acres: '', hoc: '', soilType: '', sqft: 0, tanks: 1 } }))
  }
  const removeArea = (name) => setAMap((m) => { const n = { ...m }; delete n[name]; return n })
  const renameArea = (oldName, newName) => {
    if (!newName.trim() || newName === oldName || aMap[newName]) return
    setAMap((m) => { const n = { ...m }; n[newName] = n[oldName]; delete n[oldName]; return n })
  }

  const groups = [...courseNames.map((c) => ({ course: c, color: (courses.find((x) => x.name === c) || {}).color })), { course: '', color: null }]

  return (
    <div className="space-y-5">
      {groups.map(({ course, color }) => {
        const names = Object.keys(aMap).filter((n) => {
          const ac = areaCourseOf(aMap[n], n, courseNames)
          return course === '' ? ac === '' : (ac === course || ac === 'both')
        })
        if (course === '' && names.length === 0) return null
        return (
          <div key={course || '__un'}>
            <div className="flex items-center gap-2 mb-2">
              {course
                ? <><span className="w-3 h-3 rounded-full" style={{ backgroundColor: color || '#94A3B8' }} /><span className="font-display text-[15px] font-semibold" style={{ color: FOREST }}>{course}</span></>
                : <span className="font-body text-[12px] font-bold uppercase tracking-wide" style={{ color: '#B45309' }}>Unassigned — pick a course</span>}
            </div>
            <div className="space-y-1.5">
              {names.map((n) => {
                const a = aMap[n]
                const acres = a.acres !== undefined && a.acres !== '' ? a.acres : (a.sqft ? Math.round(a.sqft * ACRES_PER_SQFT * 10) / 10 : '')
                return (
                  <div key={n} className="rounded-xl p-2.5" style={{ border: `1px solid ${HAIR}`, backgroundColor: PAPER }}>
                    <div className="flex items-center gap-2 flex-wrap">
                      <input defaultValue={n} onBlur={(e) => renameArea(n, e.target.value.trim())} className="font-body text-[13.5px] font-bold border-0 bg-transparent focus:bg-white rounded px-1 py-0.5 w-32" style={{ color: INK }} />
                      {courseNames.length > 0 && (
                        <select value={areaCourseOf(a, n, courseNames)} onChange={(e) => setArea(n, { course: e.target.value })} className="text-[12px] rounded-lg px-2 py-1" style={{ border: `1px solid ${HAIR}` }} title="Course">
                          <option value="">Unassigned</option>
                          {courseNames.map((c) => <option key={c} value={c}>{c}</option>)}
                          <option value="both">Both courses</option>
                        </select>
                      )}
                      <button onClick={() => removeArea(n)} className="ml-auto" title="Remove area"><Trash2 size={14} style={{ color: INK_3 }} /></button>
                    </div>
                    <div className="grid gap-2 mt-2" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(120px,1fr))' }}>
                      <div>
                        <span className="font-body text-[9.5px] font-bold uppercase tracking-wide block mb-0.5" style={{ color: INK_3 }}>Grass</span>
                        <MultiSelect selected={a.grasses || []} options={grassTypes} onToggle={(g) => setArea(n, { grasses: (a.grasses || []).includes(g) ? (a.grasses || []).filter((x) => x !== g) : [...(a.grasses || []), g] })} placeholder="Grass…" />
                      </div>
                      <div>
                        <span className="font-body text-[9.5px] font-bold uppercase tracking-wide block mb-0.5" style={{ color: INK_3 }}>Acres per tank</span>
                        <input inputMode="decimal" defaultValue={acres} onBlur={(e) => { const ac = e.target.value; setArea(n, { acres: ac, sqft: ac ? Math.round(Number(ac) * 43560) : 0 }) }} className="w-full rounded-lg px-2.5 py-2 text-sm font-body tnum" style={{ border: `1px solid ${HAIR}`, backgroundColor: 'white' }} />
                      </div>
                      <div>
                        <span className="font-body text-[9.5px] font-bold uppercase tracking-wide block mb-0.5" style={{ color: INK_3 }}>Height of cut</span>
                        <input defaultValue={a.hoc || ''} onBlur={(e) => setArea(n, { hoc: e.target.value })} placeholder="0.105 in" className="w-full rounded-lg px-2.5 py-2 text-sm font-body" style={{ border: `1px solid ${HAIR}`, backgroundColor: 'white' }} />
                      </div>
                      <div>
                        <span className="font-body text-[9.5px] font-bold uppercase tracking-wide block mb-0.5" style={{ color: INK_3 }}>Soil</span>
                        <select value={a.soilType || ''} onChange={(e) => setArea(n, { soilType: e.target.value })} className="w-full rounded-lg px-2 py-2 text-sm font-body" style={{ border: `1px solid ${HAIR}`, backgroundColor: 'white' }}>
                          <option value="">—</option>
                          {(soilTypes.length ? soilTypes : ['Sand-based', 'Push-up', 'Native soil', 'Sand-capped']).map((s) => <option key={s} value={s}>{s}</option>)}
                        </select>
                      </div>
                    </div>
                    {a.sqft > 0 && (
                      <p className="font-body text-[10.5px] mt-1.5" style={{ color: INK_3 }}>
                        {(a.sqft / 43560).toFixed(1)} ac per tank × {a.tanks || 1} tank{(a.tanks || 1) !== 1 ? 's' : ''} = <b style={{ color: INK_2 }}>{((a.sqft * (a.tanks || 1)) / 43560).toFixed(1)} ac total</b> ({Math.round(a.sqft * (a.tanks || 1)).toLocaleString()} sq ft)
                      </p>
                    )}
                  </div>
                )
              })}
              {names.length === 0 && course && <p className="font-body text-[12px]" style={{ color: INK_3 }}>No areas yet.</p>}
            </div>
            {course && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {COMMON_AREAS.map((lbl) => (
                  <button key={lbl} onClick={() => addArea(course, lbl)} className="font-body text-[11px] font-bold px-2.5 py-1.5 rounded-full" style={{ border: `1px dashed ${GOLD}`, backgroundColor: '#FBF6E6', color: FOREST }}>+ {lbl}</button>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

// Settings → Property Setup: the editable home for the whole multi-course
// backbone — courses (name, holes, color) and each course's areas.
function PropertySetup({ courseInfo, areas, grassTypes = [], soilTypes = [], onSave }) {
  const [courses, setCourses] = useState(() =>
    (Array.isArray(courseInfo.courses) && courseInfo.courses.length ? courseInfo.courses : [{ name: '', holes: 18 }])
      .map((c, i) => ({ name: c.name || '', holes: Number(c.holes) || 18, color: c.color || COURSE_COLORS[i % COURSE_COLORS.length].hex }))
  )
  const [aMap, setAMap] = useState(() => ({ ...areas }))
  const [saved, setSaved] = useState(false)

  const dirty = JSON.stringify(courses) !== JSON.stringify((courseInfo.courses || []).map((c) => ({ name: c.name, holes: c.holes, color: c.color })))
    || JSON.stringify(aMap) !== JSON.stringify(areas)

  const setCourse = (i, patch) => setCourses((p) => p.map((c, j) => (j === i ? { ...c, ...patch } : c)))
  const addCourse = () => setCourses((p) => [...p, { name: '', holes: 18, color: COURSE_COLORS[p.length % COURSE_COLORS.length].hex }])
  const removeCourse = (i) => setCourses((p) => (p.length > 1 ? p.filter((_, j) => j !== i) : p))

  const save = () => {
    // Spread each existing course so keys this screen doesn't edit (practiceGreens)
    // survive. Keep a course when it has holes, not merely a name.
    const clean = courses.map((c) => ({ ...c, name: c.name.trim(), holes: Number(c.holes) || 0, color: c.color })).filter((c) => c.holes > 0)
    onSave({ courseInfo: { ...courseInfo, courses: clean, holes: clean.reduce((s, c) => s + c.holes, 0) }, areas: aMap })
    setSaved(true); setTimeout(() => setSaved(false), 2200)
  }

  return (
    <div className="space-y-6">
      <Card>
        <p className="font-display text-base font-semibold text-slate-900 mb-1">Courses</p>
        <p className="font-body text-xs text-slate-500 mb-3">The courses on your property. The color tags each one across the whole app.</p>
        <div className="space-y-2">
          {courses.map((c, i) => (
            <div key={i} className="flex items-center gap-2 flex-wrap">
              <input value={c.name} onChange={(e) => setCourse(i, { name: e.target.value })} placeholder="Course name" className="flex-1 min-w-[140px] border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
              <div className="flex items-center gap-1">
                <input type="number" inputMode="decimal" value={c.holes} onChange={(e) => setCourse(i, { holes: e.target.value })} className="w-16 border border-slate-200 rounded-xl px-2 py-2.5 text-sm font-body tnum text-center" />
                <span className="font-body text-[11px] text-slate-400">holes</span>
              </div>
              <div className="flex items-center gap-1">
                {COURSE_COLORS.map((col) => (
                  <button key={col.hex} onClick={() => setCourse(i, { color: col.hex })} title={col.name} className="w-5 h-5 rounded-full" style={{ backgroundColor: col.hex, outline: c.color === col.hex ? `2px solid ${FOREST}` : 'none', outlineOffset: 2 }} />
                ))}
              </div>
              <button onClick={() => removeCourse(i)} title="Remove"><Trash2 size={15} style={{ color: INK_3 }} /></button>
            </div>
          ))}
        </div>
        <button onClick={addCourse} className="mt-3 font-body text-xs font-bold px-3.5 py-2 rounded-full flex items-center gap-1.5" style={{ border: `1px solid ${HAIR}`, color: FOREST }}><Plus size={14} /> Add course</button>
      </Card>

      <Card>
        <p className="font-display text-base font-semibold text-slate-900 mb-1">Areas on each course</p>
        <p className="font-body text-xs text-slate-500 mb-4">What's on each course — grass, size, height of cut and soil. This is the backbone every screen reads from.</p>
        <CourseAreaRows courses={courses} aMap={aMap} setAMap={setAMap} grassTypes={grassTypes} soilTypes={soilTypes} />
      </Card>

      <div className="flex items-center gap-3">
        <button onClick={save} disabled={!dirty} className="font-body text-sm font-bold px-5 py-2.5 rounded-full text-white disabled:opacity-40" style={{ backgroundColor: FOREST }}>{saved ? 'Saved ✓' : 'Save property setup'}</button>
        {dirty && <span className="font-body text-[12px]" style={{ color: INK_3 }}>Unsaved changes</span>}
      </div>
    </div>
  )
}

function LocationSettings({ location, onSave }) {
  const [draft, setDraft] = useState(location || { address: '', lat: null, lng: null, timezone: 'America/New_York' })
  const [looking, setLooking] = useState(false)
  const [msg, setMsg] = useState(null)
  const dirty = JSON.stringify(draft) !== JSON.stringify(location)

  async function lookup() {
    if (!draft.address?.trim()) { setMsg('Enter an address first'); return }
    setLooking(true); setMsg(null)
    try {
      const { geocodeAddress } = await import('@/lib/weather')
      const hit = await geocodeAddress(draft.address)
      if (hit) { setDraft({ ...draft, lat: hit.lat, lng: hit.lng }); setMsg('Coordinates found ✓') }
      else setMsg('No match — enter latitude/longitude manually below')
    } catch {
      setMsg('Lookup unavailable — enter latitude/longitude manually below')
    }
    setLooking(false)
  }

  return (
    <Card>
      <p className="font-body text-xs text-slate-500 mb-3">
        Your course's location drives the weather, Growing Degree Days and disease models. Enter your address and look up the coordinates, or type them in directly.
      </p>
      <FieldLabel>Address</FieldLabel>
      <div className="flex gap-2 mb-3">
        <input value={draft.address || ''} onChange={(e) => setDraft({ ...draft, address: e.target.value })} className="flex-1 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" placeholder="8500 River Road, Bethesda, MD 20817" />
        <button onClick={lookup} disabled={looking} className="font-body text-xs font-bold px-3.5 rounded-xl text-white disabled:opacity-50 flex items-center gap-1.5" style={{ backgroundColor: FERN }}>
          {looking ? <Loader2 className="animate-spin" size={14} /> : <MapPin size={14} />} Look up
        </button>
      </div>
      <div className="grid grid-cols-3 gap-3 mb-3">
        <div>
          <FieldLabel>Latitude</FieldLabel>
          <input type="number" inputMode="decimal" step="any" value={draft.lat ?? ''} onChange={(e) => setDraft({ ...draft, lat: e.target.value === '' ? null : Number(e.target.value) })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" placeholder="38.9726" />
        </div>
        <div>
          <FieldLabel>Longitude</FieldLabel>
          <input type="number" inputMode="decimal" step="any" value={draft.lng ?? ''} onChange={(e) => setDraft({ ...draft, lng: e.target.value === '' ? null : Number(e.target.value) })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" placeholder="-77.1735" />
        </div>
        <div>
          <FieldLabel>Time zone</FieldLabel>
          <input value={draft.timezone || ''} onChange={(e) => setDraft({ ...draft, timezone: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" placeholder="America/New_York" />
        </div>
      </div>
      {msg && <p className="font-body text-[11px] text-slate-500 mb-3">{msg}</p>}
      <button onClick={() => onSave({ location: draft })} disabled={!dirty} className="font-body text-xs font-bold px-4 py-2.5 rounded-full text-white disabled:opacity-40" style={{ backgroundColor: FOREST }}>
        Save Location
      </button>
    </Card>
  )
}

// Small inline add-a-name control (its own text state so typing never churns
// the parent draft). Used for practice greens per course.
function PracticeGreenAdder({ onAdd }) {
  const [v, setV] = useState('')
  const add = () => { const n = v.trim(); if (!n) return; onAdd(n); setV('') }
  return (
    <div className="flex items-center gap-2">
      <input value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }} placeholder="e.g. Putting Green, Nursery" className="flex-1 min-w-0 border border-slate-200 rounded-lg px-2.5 py-2 text-sm font-body" />
      <button type="button" onClick={add} disabled={!v.trim()} className="font-body text-[11px] font-bold px-3 py-2 rounded-lg text-white disabled:opacity-40 shrink-0" style={{ backgroundColor: FERN }}>Add</button>
    </div>
  )
}

function CourseInfoSettings({ courseInfo, grassTypes = [], onSave }) {
  const [draft, setDraft] = useState({
    ...courseInfo,
    courses: Array.isArray(courseInfo.courses) && courseInfo.courses.length ? courseInfo.courses : [{ name: '', holes: 18 }],
    siteGrasses: courseInfo.siteGrasses || [],
  })
  const [custom, setCustom] = useState('')
  const dirty = JSON.stringify(draft) !== JSON.stringify(courseInfo)

  const courses = draft.courses
  const setCourse = (i, patch) => setDraft((d) => ({ ...d, courses: d.courses.map((c, j) => (j === i ? { ...c, ...patch } : c)) }))
  const addCourse = () => setDraft((d) => ({ ...d, courses: [...d.courses, { name: '', holes: 18 }] }))
  const removeCourse = (i) => setDraft((d) => ({ ...d, courses: d.courses.length > 1 ? d.courses.filter((_, j) => j !== i) : d.courses }))
  const toggleGrass = (g) => setDraft((d) => ({ ...d, siteGrasses: d.siteGrasses.includes(g) ? d.siteGrasses.filter((x) => x !== g) : [...d.siteGrasses, g] }))
  const totalHoles = courses.reduce((s, c) => s + (Number(c.holes) || 0), 0)
  const grassChoices = [...grassTypes, ...(draft.siteGrasses || []).filter((g) => !grassTypes.includes(g))]
  const addCustom = () => {
    const g = custom.trim()
    if (!g) return
    if (!(draft.siteGrasses || []).includes(g)) toggleGrass(g)
    setCustom('')
  }

  const save = () => {
    // Spread each existing course so keys this screen doesn't edit (color) survive.
    const cleanCourses = courses.map((c) => ({ ...c, name: String(c.name || '').trim(), holes: Number(c.holes) || 0, practiceGreens: (c.practiceGreens || []).map((x) => String(x).trim()).filter(Boolean) })).filter((c) => c.holes > 0)
    onSave({ courseInfo: { ...draft, courses: cleanCourses, holes: cleanCourses.reduce((s, c) => s + c.holes, 0), onboarded: true } })
  }

  return (
    <div className="space-y-4">
      <Card>
        <FieldLabel>Club Name</FieldLabel>
        <input value={draft.clubName || ''} onChange={(e) => setDraft({ ...draft, clubName: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body mb-3" />
        <FieldLabel>Department Name</FieldLabel>
        <input value={draft.deptName || ''} onChange={(e) => setDraft({ ...draft, deptName: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
      </Card>

      <Card>
        <FieldLabel>Courses &amp; Holes</FieldLabel>
        <p className="font-body text-[11px] text-slate-400 mt-1 mb-2">One row per course. This builds your greens lists (holes 1–N) for spraying, soil tests and mowing routes — add a course to grow from 18 to 36, 54 holes and beyond.</p>
        <div className="space-y-2 mb-2">
          {courses.map((c, i) => (
            <div key={i} className="border border-slate-200 rounded-xl p-2.5">
              <div className="flex items-center gap-2">
                <input value={c.name || ''} onChange={(e) => setCourse(i, { name: e.target.value })} placeholder={courses.length > 1 ? `Course ${i + 1} name` : 'Course name (optional)'} className="flex-1 min-w-0 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
                <div className="shrink-0" style={{ width: 120 }}>
                  <SearchSelect value={Number(c.holes) || 18} options={[9, 18, 27].map((h) => ({ value: h, label: `${h} holes` }))} onPick={(v) => setCourse(i, { holes: Number(v) })} sort={false} />
                </div>
                {courses.length > 1 && <button type="button" onClick={() => removeCourse(i)} className="text-slate-300 hover:text-red-500 transition shrink-0" aria-label="Remove course"><Trash2 size={16} /></button>}
              </div>
              <div className="mt-2 pl-0.5">
                <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-1">Practice / putting greens (optional)</p>
                {(c.practiceGreens || []).length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mb-1.5">
                    {(c.practiceGreens || []).map((pg, pi) => (
                      <span key={pi} className="font-body text-[11px] font-semibold px-2.5 py-1 rounded-full flex items-center gap-1" style={{ backgroundColor: '#EAF2EC', color: FERN }}>
                        {pg}<button type="button" onClick={() => setCourse(i, { practiceGreens: (c.practiceGreens || []).filter((_, x) => x !== pi) })} className="opacity-60 hover:opacity-100">×</button>
                      </span>
                    ))}
                  </div>
                )}
                <PracticeGreenAdder onAdd={(name) => { if (!(c.practiceGreens || []).includes(name)) setCourse(i, { practiceGreens: [...(c.practiceGreens || []), name] }) }} />
              </div>
            </div>
          ))}
        </div>
        <button type="button" onClick={addCourse} className="font-body text-xs font-bold flex items-center gap-1.5" style={{ color: FERN }}><Plus size={14} /> Add another course</button>
        <p className="font-body text-[11px] font-semibold mt-2" style={{ color: FERN }}>{totalHoles} holes total{courses.filter((c) => Number(c.holes) > 0).length > 1 ? ` · ${courses.filter((c) => Number(c.holes) > 0).length} courses` : ''}</p>
      </Card>

      <Card>
        <FieldLabel>Grasses on site</FieldLabel>
        <p className="font-body text-[11px] text-slate-400 mt-1 mb-2">These drive nitrogen targets and product safety warnings. Only these grasses show in the pickers. (The full library lives in Lists.)</p>
        <div className="flex flex-wrap gap-1.5 mb-2">
          {grassChoices.map((g) => {
            const on = (draft.siteGrasses || []).includes(g)
            return <button key={g} type="button" onClick={() => toggleGrass(g)} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full transition border" style={on ? { backgroundColor: FERN, color: 'white', borderColor: FERN } : { backgroundColor: 'white', color: '#64748B', borderColor: '#E2E8F0' }}>{g}</button>
          })}
          {grassChoices.length === 0 && <span className="font-body text-[11px] text-slate-400">Add grass types in Lists first.</span>}
        </div>
        <div className="flex items-center gap-2">
          <input value={custom} onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom() } }} placeholder="Add another grass…" className="flex-1 min-w-0 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
          <button type="button" onClick={addCustom} disabled={!custom.trim()} className="font-body text-xs font-bold px-3 py-2.5 rounded-xl text-white disabled:opacity-40 shrink-0" style={{ backgroundColor: FERN }}>Add</button>
        </div>
      </Card>

      <button onClick={save} disabled={!dirty} className="font-body text-xs font-bold px-4 py-2.5 rounded-full text-white disabled:opacity-40" style={{ backgroundColor: FOREST }}>
        Save Changes
      </button>
    </div>
  )
}

function NameListEditor({ title, items, onSave, accent, presets }) {
  const [list, setList] = useState(items)
  const [newName, setNewName] = useState('')
  const dirty = JSON.stringify(list) !== JSON.stringify(items)
  // Standard entries not already in the list — offered as a one-tap top-up.
  const missing = (presets || []).filter((p) => !list.includes(p))

  const add = () => {
    if (!newName.trim() || list.includes(newName.trim())) return
    setList([...list, newName.trim()])
    setNewName('')
  }
  const addPresets = () => { const merged = [...list, ...missing]; setList(merged); onSave(merged) }
  const remove = (name) => setList(list.filter((n) => n !== name))

  return (
    <Card>
      <FieldLabel>{title}</FieldLabel>
      <div className="flex flex-wrap gap-2 mt-2 mb-3">
        {list.map((n) => (
          <span key={n} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full flex items-center gap-1.5" style={{ backgroundColor: `${accent}15`, color: accent }}>
            {n}
            <button onClick={() => remove(n)} className="opacity-60 hover:opacity-100">×</button>
          </span>
        ))}
        {list.length === 0 && <p className="font-body text-xs text-slate-400">No names yet</p>}
      </div>
      <div className="flex gap-2">
        <input value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="Add a name..." className="flex-1 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
        <button onClick={add} className="font-body text-xs font-bold px-4 rounded-xl text-white" style={{ backgroundColor: FOREST }}>Add</button>
      </div>
      {missing.length > 0 && (
        <button onClick={addPresets} className="font-body text-[11px] font-bold mt-2 flex items-center gap-1" style={{ color: accent }}>
          <Plus size={13} /> Add the standard list ({missing.length} more)
        </button>
      )}
      {dirty && (
        <button onClick={() => onSave(list)} className="font-body text-xs font-bold px-4 py-2.5 rounded-full text-white mt-3" style={{ backgroundColor: accent }}>
          Save Changes
        </button>
      )}
    </Card>
  )
}

function PeopleSettings({ operators, directors, applicatorLicenses = {}, userRole, approver = '', onSave }) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
      <ApplicatorsEditor operators={operators} licenses={applicatorLicenses} onSave={onSave} />
      <DirectorsEditor directors={directors} approver={approver} role={userRole} onSave={onSave} />
    </div>
  )
}

// Directors / approvers plus a private PIN each types to approve a spray sheet.
function DirectorsEditor({ directors, approver = '', role, onSave }) {
  const [newName, setNewName] = useState('')
  const [show, setShow] = useState({})
  const [pinSet, setPinSet] = useState({})  // { name: boolean } — from the server, never the PIN
  const [draft, setDraft] = useState({})    // typed-but-unsaved PIN per director
  const [pinMsg, setPinMsg] = useState({})  // per-director "PIN saved" / error
  const isDirector = role === 'director'

  const loadStatus = useCallback(() => { db.directorPinStatus().then(setPinSet).catch(() => {}) }, [])
  useEffect(() => { loadStatus() }, [loadStatus])

  // Save a director's PIN through the server (hashed there); only a director may.
  const savePin = async (name) => {
    const digits = (draft[name] || '').replace(/\D/g, '')
    if (!digits) return
    try {
      await db.setDirectorPin(name, digits)
      setDraft((d) => ({ ...d, [name]: '' }))
      setPinMsg((m) => ({ ...m, [name]: 'PIN saved' }))
      loadStatus()
    } catch (e) {
      setPinMsg((m) => ({ ...m, [name]: e?.message || 'Could not save that PIN.' }))
    }
  }
  const addPerson = () => {
    const n = newName.trim()
    if (!n || directors.includes(n)) { setNewName(''); return }
    onSave({ directors: [...directors, n] })
    setNewName('')
  }
  const removePerson = (name) => {
    onSave({ directors: directors.filter((d) => d !== name) })
  }

  return (
    <Card>
      <p className="font-display text-base font-semibold text-slate-900 mb-1">Directors / Approvers</p>
      <p className="font-body text-[11px] text-slate-400 mb-3">Each director sets a private PIN. They type it (and sign) to approve a spray sheet — proving it was really them.</p>

      <div className="rounded-xl border border-slate-100 p-3 mb-3" style={{ backgroundColor: '#F3F7F3' }}>
        <FieldLabel noMargin>Spray approver</FieldLabel>
        <p className="font-body text-[10.5px] text-slate-400 mb-1.5">The person who signs sprays to Approved. When set, only they can approve.</p>
        <select value={approver} onChange={(e) => onSave({ sprayApprover: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-body bg-white">
          <option value="">Any director can approve</option>
          {directors.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
      </div>

      <div className="space-y-3">
        {directors.map((name) => (
          <div key={name} className="rounded-xl border border-slate-100 p-3" style={{ backgroundColor: '#FDFBF4' }}>
            <div className="flex items-center justify-between mb-2">
              <p className="font-body text-sm font-bold text-slate-800">{name}</p>
              <button onClick={() => removePerson(name)} className="text-slate-300 hover:text-red-500 transition" aria-label={`Remove ${name}`}><Trash2 size={15} /></button>
            </div>
            <FieldLabel>Approval PIN — {pinSet[name] ? 'PIN set' : 'No PIN yet'}</FieldLabel>
            {isDirector ? (
              <>
                <div className="relative max-w-[220px]">
                  <input
                    type={show[name] ? 'text' : 'password'}
                    inputMode="numeric"
                    value={draft[name] ?? ''}
                    onChange={(e) => { setDraft((d) => ({ ...d, [name]: e.target.value.replace(/\D/g, '').slice(0, 8) })); setPinMsg((m) => ({ ...m, [name]: '' })) }}
                    onBlur={() => savePin(name)}
                    className="w-full border border-slate-200 rounded-xl px-3 py-2 pr-14 text-sm font-body bg-white tracking-widest"
                    placeholder={pinSet[name] ? 'Enter a new PIN to change it' : '4–8 digits'}
                  />
                  <button type="button" onClick={() => setShow((s) => ({ ...s, [name]: !s[name] }))} className="absolute right-2 top-1/2 -translate-y-1/2 font-body text-[11px] font-bold" style={{ color: '#92660D' }}>
                    {show[name] ? 'Hide' : 'Show'}
                  </button>
                </div>
                {pinMsg[name] && <p className="font-body text-[11px] mt-1" style={{ color: pinMsg[name] === 'PIN saved' ? '#1FA463' : '#DC2626' }}>{pinMsg[name]}</p>}
              </>
            ) : (
              <p className="font-body text-[11px] text-slate-400">Only a director can set their PIN.</p>
            )}
          </div>
        ))}
        {directors.length === 0 && <p className="font-body text-sm text-slate-400">No directors yet.</p>}
      </div>

      <div className="flex gap-2 mt-3">
        <input value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addPerson()} placeholder="Add a director's name…" className="flex-1 border border-slate-200 rounded-xl px-3 py-2 text-sm font-body" />
        <button onClick={addPerson} className="font-body text-xs font-bold px-3.5 py-2 rounded-xl text-white flex items-center gap-1.5" style={{ backgroundColor: '#92660D' }}>
          <Plus size={14} /> Add
        </button>
      </div>
    </Card>
  )
}

// One license: its number plus an optional scanned/photographed copy.
function licenseStatus(exp) {
  if (!exp) return null
  const days = Math.round((new Date(exp + 'T00:00:00').getTime() - new Date().setHours(0, 0, 0, 0)) / 86400000)
  if (days < 0) return { level: 'expired', days, label: `Expired ${-days}d ago` }
  if (days <= 60) return { level: 'soon', days, label: `Expires in ${days}d` }
  return { level: 'ok', days, label: `Valid · ${days}d left` }
}

// All applicator licenses that are expired or expiring within 60 days.
function computeLicenseAlerts(licenses) {
  const out = []
  Object.entries(licenses || {}).forEach(([name, lic]) => {
    ;['pesticide', 'fertilizer'].forEach((type) => {
      const st = licenseStatus(lic[`${type}Exp`])
      if (st && (st.level === 'expired' || st.level === 'soon')) out.push({ name, type, ...st })
    })
  })
  return out.sort((a, b) => (a.level === 'expired' ? 0 : 1) - (b.level === 'expired' ? 0 : 1) || a.days - b.days)
}

function LicenseField({ label, placeholder, num, img, exp, onNum, onImg, onExp }) {
  const st = licenseStatus(exp)
  const stColor = st ? (st.level === 'expired' ? '#B91C1C' : st.level === 'soon' ? '#92660D' : FERN) : '#94A3B8'
  // Hold the number locally and only save on blur, so a full settings write
  // isn't fired on every keystroke.
  const [numDraft, setNumDraft] = useState(num ?? '')
  useEffect(() => { setNumDraft(num ?? '') }, [num])
  return (
    <div>
      <FieldLabel>{label} #</FieldLabel>
      <input value={numDraft} onChange={(e) => setNumDraft(e.target.value)} onBlur={() => { if (numDraft !== (num ?? '')) onNum(numDraft) }} className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-body bg-white" placeholder={placeholder} />
      <div className="mt-1.5">
        <FieldLabel>Expiry date</FieldLabel>
        <input type="date" value={exp ?? ''} onChange={(e) => onExp(e.target.value)} className="w-full border rounded-xl px-3 py-2 text-sm font-body bg-white" style={{ borderColor: st && st.level !== 'ok' ? stColor : '#E2E8F0' }} />
        {st && <p className="font-body text-[10px] font-bold mt-1" style={{ color: stColor }}>{st.label}</p>}
      </div>
      <div className="mt-1.5 flex items-center gap-2 flex-wrap">
        {img ? (
          <>
            <a href={img} target="_blank" rel="noopener noreferrer"><img src={img} alt={`${label} copy`} className="h-10 rounded border border-slate-200" /></a>
            <label className="font-body text-[11px] font-bold cursor-pointer" style={{ color: FERN }}>
              Replace
              <input type="file" accept="image/*" className="hidden" onChange={onImg} />
            </label>
            <button type="button" onClick={() => onImg(null)} className="font-body text-[11px] font-bold text-slate-400">Remove</button>
          </>
        ) : (
          <label className="font-body text-[11px] font-bold cursor-pointer flex items-center gap-1" style={{ color: FERN }}>
            <CloudUpload size={12} /> Attach copy
            <input type="file" accept="image/*" className="hidden" onChange={onImg} />
          </label>
        )}
      </div>
    </div>
  )
}

// Applicators plus their pesticide and fertilizer license numbers. The names
// still drive every "who sprayed" dropdown; the license numbers ride along and
// get snapshotted onto a spray sheet at sign-off.
function ApplicatorsEditor({ operators, licenses, onSave }) {
  const [newName, setNewName] = useState('')

  const setLicense = (name, field, value) => {
    const next = { ...licenses, [name]: { ...(licenses[name] || {}), [field]: value } }
    onSave({ applicatorLicenses: next })
  }
  const handleImg = async (name, field, e) => {
    if (e === null) { setLicense(name, field, ''); return }
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try { setLicense(name, field, await compressImage(file)) } catch { /* ignore bad image */ }
  }
  const addPerson = () => {
    const n = newName.trim()
    if (!n || operators.includes(n)) { setNewName(''); return }
    onSave({ operators: [...operators, n] })
    setNewName('')
  }
  const removePerson = (name) => {
    const nextLic = { ...licenses }
    delete nextLic[name]
    onSave({ operators: operators.filter((o) => o !== name), applicatorLicenses: nextLic })
  }

  return (
    <Card>
      <p className="font-display text-base font-semibold text-slate-900 mb-1">Applicators</p>
      <p className="font-body text-[11px] text-slate-400 mb-3">Add each applicator and their license numbers. These attach to the spray sheet when they sign off.</p>

      <div className="space-y-3">
        {operators.map((name) => (
          <div key={name} className="rounded-xl border border-slate-100 p-3" style={{ backgroundColor: '#F8FAF9' }}>
            <div className="flex items-center justify-between mb-2">
              <p className="font-body text-sm font-bold text-slate-800">{name}</p>
              <button onClick={() => removePerson(name)} className="text-slate-300 hover:text-red-500 transition" aria-label={`Remove ${name}`}><Trash2 size={15} /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <LicenseField label="Pesticide License" placeholder="e.g. MD-12345"
                num={licenses[name]?.pesticide} img={licenses[name]?.pesticideImg} exp={licenses[name]?.pesticideExp}
                onNum={(v) => setLicense(name, 'pesticide', v)} onImg={(e) => handleImg(name, 'pesticideImg', e)} onExp={(v) => setLicense(name, 'pesticideExp', v)} />
              <LicenseField label="Fertilizer License" placeholder="e.g. F-678"
                num={licenses[name]?.fertilizer} img={licenses[name]?.fertilizerImg} exp={licenses[name]?.fertilizerExp}
                onNum={(v) => setLicense(name, 'fertilizer', v)} onImg={(e) => handleImg(name, 'fertilizerImg', e)} onExp={(v) => setLicense(name, 'fertilizerExp', v)} />
            </div>
          </div>
        ))}
        {operators.length === 0 && <p className="font-body text-sm text-slate-400">No applicators yet.</p>}
      </div>

      <div className="flex gap-2 mt-3">
        <input value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addPerson()} placeholder="Add an applicator's name…" className="flex-1 border border-slate-200 rounded-xl px-3 py-2 text-sm font-body" />
        <button onClick={addPerson} className="font-body text-xs font-bold px-3.5 py-2 rounded-xl text-white flex items-center gap-1.5" style={{ backgroundColor: FERN }}>
          <Plus size={14} /> Add
        </button>
      </div>
    </Card>
  )
}

function ListsSettings({ targets, sheetTypes, grassTypes, soilTypes, courseInfo = {}, onSave }) {
  return (
    <div className="space-y-4">
      <MixOrderEditor courseInfo={courseInfo} onSave={onSave} />
      <NameListEditor title="Spray Targets" items={targets} accent="#7C3AED" presets={DEFAULT_TARGETS} onSave={(list) => onSave({ targets: list })} />
      <NameListEditor title="Sheet Types" items={sheetTypes} accent={FOREST} onSave={(list) => onSave({ sheetTypes: list })} />
      <NameListEditor title="Grass Types" items={grassTypes || []} accent="#2E7D32" onSave={(list) => onSave({ grassTypes: list })} />
      <NameListEditor title="Soil Types" items={soilTypes || []} accent="#92660D" onSave={(list) => onSave({ soilTypes: list })} />
    </div>
  )
}

// Editable tank-mix fill order. Products on spray sheets and the annual planner
// sort by formulation into this "jar test" fill sequence (dry first, adjuvants
// last). Drag-free up/down reorder — friendly on an iPad. Saved to
// courseInfo.mixOrder (a list of formulation ids); empty = the sensible default.
function MixOrderEditor({ courseInfo = {}, onSave }) {
  const defaultOrder = FORMULATIONS.map((f) => f.id)
  // Start from the saved order, then append any formulations not yet listed
  // (so new formulation types never silently vanish from the list).
  const seed = () => {
    const saved = Array.isArray(courseInfo.mixOrder) ? courseInfo.mixOrder.filter((id) => defaultOrder.includes(id)) : []
    return [...saved, ...defaultOrder.filter((id) => !saved.includes(id))]
  }
  const [order, setOrder] = useState(seed)
  const savedOrder = Array.isArray(courseInfo.mixOrder) && courseInfo.mixOrder.length ? courseInfo.mixOrder : defaultOrder
  const dirty = JSON.stringify(order) !== JSON.stringify(savedOrder)

  const move = (i, dir) => {
    const j = i + dir
    if (j < 0 || j >= order.length) return
    const next = [...order]
    ;[next[i], next[j]] = [next[j], next[i]]
    setOrder(next)
  }

  return (
    <Card>
      <p className="font-display text-base font-semibold text-slate-900 mb-1">Tank-Mix Fill Order</p>
      <p className="font-body text-xs text-slate-500 mb-3">
        The order products fill the tank on your spray sheets — the classic "jar test" sequence. Move items up or down to match how you like to mix. Products sort into this order automatically everywhere.
      </p>
      <div className="space-y-2">
        {order.map((id, i) => {
          const f = FORMULATIONS.find((x) => x.id === id)
          if (!f) return null
          return (
            <div key={id} className="flex items-center gap-3 bg-white rounded-xl border border-slate-100 px-3 py-2.5">
              <span className="font-body text-sm font-bold w-6 text-center shrink-0" style={{ color: FERN }}>{i + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="font-body text-sm font-semibold text-slate-900 truncate">{f.label}</p>
                {f.short && <p className="font-body text-[11px] text-slate-400">{f.short}</p>}
              </div>
              <div className="flex gap-1 shrink-0">
                <button onClick={() => move(i, -1)} disabled={i === 0} className="p-2 rounded-lg disabled:opacity-25" style={{ backgroundColor: '#F0F6F2', color: FERN }} aria-label="Move up"><ChevronUp size={16} /></button>
                <button onClick={() => move(i, 1)} disabled={i === order.length - 1} className="p-2 rounded-lg disabled:opacity-25" style={{ backgroundColor: '#F0F6F2', color: FERN }} aria-label="Move down"><ChevronDown size={16} /></button>
              </div>
            </div>
          )
        })}
      </div>
      <div className="flex gap-2 mt-4">
        <button onClick={() => onSave({ courseInfo: { ...courseInfo, mixOrder: order } })} disabled={!dirty} className="font-body text-xs font-bold px-4 py-2.5 rounded-full text-white disabled:opacity-40" style={{ backgroundColor: FOREST }}>
          Save Fill Order
        </button>
        <button onClick={() => setOrder(defaultOrder)} disabled={JSON.stringify(order) === JSON.stringify(defaultOrder)} className="font-body text-xs font-semibold px-4 py-2.5 rounded-full disabled:opacity-40" style={{ color: '#64748B', border: '1px solid #E2E8F0' }}>
          Reset to default
        </button>
      </div>
    </Card>
  )
}

function AreasSettings({ areas, grassTypes = [], soilTypes = [], courses = [], onSave }) {
  const courseNames = (courses || []).map((c) => c?.name).filter(Boolean)
  const [editing, setEditing] = useState(null)
  const [draft, setDraft] = useState(null)

  const startEdit = (name) => { setEditing(name); setDraft({ name, grasses: [], soilType: '', ...areas[name] }) }
  const startNew = () => {
    setEditing('__new__')
    setDraft({ name: '', gear: '', psi: '', tanks: 1, galTank: 0, sprayRate: 0, nozzle: '', sqft: 0, course: '', grasses: [], soilType: '' })
  }
  const cancel = () => { setEditing(null); setDraft(null) }

  const save = () => {
    if (!draft.name.trim()) return
    const next = { ...areas }
    if (editing !== '__new__' && editing !== draft.name) delete next[editing]
    const galTank = Number(draft.galTank) || 0, sqft = Number(draft.sqft) || 0
    // Water rate (gal per 1,000 sq ft) is DERIVED from tank gal ÷ area per tank,
    // so the carrier volume is always consistent. Also stored as gal/ac for the
    // legacy sprayRate field. Never used to back-calculate area.
    const waterRate = (galTank > 0 && sqft > 0) ? Math.round((galTank / (sqft / 1000)) * 100) / 100 : 0
    // Per-course tank counts for a "both courses" area (e.g. Rough: Blue 8,
    // Gold 9). Only kept when two or more courses have a positive count — that's
    // what makes one program entry create a sheet per course.
    const ct = {}
    Object.entries(draft.courseTanks || {}).forEach(([c, v]) => { const n = Number(v); if (n > 0) ct[c] = Math.round(n * 100) / 100 })
    next[draft.name] = {
      gear: draft.gear, psi: draft.psi,
      tanks: Number(draft.tanks) || 1, galTank, waterRate,
      sprayRate: waterRate > 0 ? Math.round(waterRate * 43.56 * 10) / 10 : (Number(draft.sprayRate) || 0),
      nozzle: draft.nozzle, sqft,
      course: draft.course || '',
      grasses: draft.grasses || [],
      soilType: draft.soilType || '',
      ...(Object.keys(ct).length >= 2 ? { courseTanks: ct } : {}),
    }
    onSave({ areas: next })
    cancel()
  }

  const remove = (name) => {
    const next = { ...areas }
    delete next[name]
    onSave({ areas: next })
  }

  return (
    <div>
      <div className="flex justify-end mb-3">
        <button onClick={startNew} className="font-body text-xs font-bold px-3.5 py-2 rounded-full text-white flex items-center gap-1.5" style={{ backgroundColor: FOREST }}>
          <Plus size={14} /> Add Area
        </button>
      </div>

      {editing && draft && (
        <Card>
          <p className="font-display text-base font-semibold text-slate-900 mb-3">{editing === '__new__' ? 'Add New Area' : `Edit ${editing}`}</p>
          <div className="space-y-3">
            <div>
              <FieldLabel>Area Name</FieldLabel>
              <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><FieldLabel>Gear / Speed</FieldLabel>
                <input value={draft.gear} onChange={(e) => setDraft({ ...draft, gear: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" placeholder="2nd Gear, 5.0 MPH" /></div>
              <div><FieldLabel>PSI</FieldLabel>
                <input value={draft.psi} onChange={(e) => setDraft({ ...draft, psi: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" placeholder="~45 PSI" /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><FieldLabel>Default Tanks</FieldLabel>
                <input type="number" inputMode="decimal" step="any" value={draft.tanks} onChange={(e) => setDraft({ ...draft, tanks: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
                <p className="font-body text-[10px] text-slate-400 mt-1">Typical tanks to cover the whole area. Decimals OK (e.g. 1.5).</p></div>
              <div><FieldLabel>Gal / Tank</FieldLabel>
                <input type="number" inputMode="decimal" value={draft.galTank} onChange={(e) => setDraft({ ...draft, galTank: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><FieldLabel>Area per tank (sq ft)</FieldLabel>
                <input type="number" inputMode="decimal" value={draft.sqft} onChange={(e) => setDraft({ ...draft, sqft: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" placeholder="300000" />
                <p className="font-body text-[10px] text-slate-400 mt-1">The area ONE tank covers — product totals use this × tanks.</p></div>
              <div><FieldLabel>Nozzle</FieldLabel>
                <input value={draft.nozzle} onChange={(e) => setDraft({ ...draft, nozzle: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" placeholder="White Nozzle" /></div>
            </div>
            {courseNames.length >= 2 && (
              <div className="rounded-xl border border-slate-100 p-3" style={{ backgroundColor: '#F3F7F3' }}>
                <FieldLabel noMargin>Spray both courses (one entry → a sheet per course)</FieldLabel>
                <p className="font-body text-[10px] text-slate-400 mb-2">Same products &amp; rates, but each course gets its own tank count and its own sheet (so the crew ticks the right number). Leave both blank for a single-course area. Edit these when the acreage changes.</p>
                <div className="grid grid-cols-2 gap-3">
                  {courseNames.map((cn) => (
                    <div key={cn}><FieldLabel>{cn} tanks</FieldLabel>
                      <input type="number" inputMode="decimal" step="any" value={draft.courseTanks?.[cn] ?? ''} onChange={(e) => setDraft((d) => ({ ...d, courseTanks: { ...(d.courseTanks || {}), [cn]: e.target.value } }))} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="—" /></div>
                  ))}
                </div>
              </div>
            )}
            {(() => {
              const dGal = Number(draft.galTank) || 0, dSqft = Number(draft.sqft) || 0, dTanks = Number(draft.tanks) || 0
              const wrM = (dGal > 0 && dSqft > 0) ? Math.round((dGal / (dSqft / 1000)) * 100) / 100 : null
              const wrA = wrM != null ? Math.round(wrM * 43.56 * 10) / 10 : null
              const totalArea = (dSqft > 0 && dTanks > 0) ? Math.round(dSqft * dTanks) : null
              return (
                <div className="rounded-xl px-3 py-2.5 grid grid-cols-2 gap-2" style={{ backgroundColor: '#F0F6F2' }}>
                  <div>
                    <p className="font-body text-[10px] font-bold uppercase tracking-wide" style={{ color: FERN }}>Total area</p>
                    <p className="font-body text-sm font-semibold text-slate-800 tabular-nums">{totalArea != null ? `${totalArea.toLocaleString()} sq ft` : '—'}</p>
                    <p className="font-body text-[10px] text-slate-400">= area/tank × {dTanks || 0} tank{dTanks !== 1 ? 's' : ''}</p>
                  </div>
                  <div>
                    <p className="font-body text-[10px] font-bold uppercase tracking-wide" style={{ color: FERN }}>Water rate</p>
                    <p className="font-body text-sm font-semibold text-slate-800 tabular-nums">{wrM != null ? `${wrM} gal/M` : '—'}</p>
                    <p className="font-body text-[10px] text-slate-400">{wrA != null ? `≈ ${wrA} gal/ac · from gal/tank ÷ area/tank` : 'set gal/tank & area/tank'}</p>
                  </div>
                </div>
              )
            })()}
            {courseNames.length > 0 && (
              <div>
                <FieldLabel>Course</FieldLabel>
                <div className="flex gap-2 flex-wrap">
                  {[...courseNames.map((c) => [c, c]), ['both', 'Both']].map(([v, l]) => (
                    <button key={v} type="button" onClick={() => setDraft({ ...draft, course: v })} className="flex-1 min-w-[88px] py-2 rounded-xl text-sm font-semibold font-body border" style={(draft.course || '') === v ? { backgroundColor: FOREST, color: '#fff', borderColor: FOREST } : { backgroundColor: '#fff', color: '#64748B', borderColor: '#E2E8F0' }}>{l}</button>
                  ))}
                </div>
                <p className="font-body text-[10px] text-slate-400 mt-1">Which course tab this area shows under. “Both” (e.g. Rough) shows under each course and is counted once.</p>
              </div>
            )}
            <div>
              <FieldLabel>Grasses on this area</FieldLabel>
              <div className="flex flex-wrap gap-2 mt-1">
                {grassTypes.map((g) => {
                  const on = (draft.grasses || []).includes(g)
                  return (
                    <button key={g} type="button" onClick={() => setDraft({ ...draft, grasses: on ? (draft.grasses || []).filter((x) => x !== g) : [...(draft.grasses || []), g] })} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full transition border" style={on ? { backgroundColor: FERN, color: 'white', borderColor: FERN } : { backgroundColor: 'white', color: '#64748B', borderColor: '#E2E8F0' }}>
                      {g}
                    </button>
                  )
                })}
                {grassTypes.length === 0 && <p className="font-body text-xs text-slate-400">Add grass types in the Lists tab first.</p>}
              </div>
            </div>
            <div>
              <FieldLabel>Soil type</FieldLabel>
              <Select value={draft.soilType || ''} onChange={(v) => setDraft({ ...draft, soilType: v })} options={soilTypes} placeholder="None / select…" />
              {soilTypes.length === 0 && <p className="font-body text-xs text-slate-400 mt-1">Add soil types in the Lists tab first.</p>}
            </div>
            <div className="flex gap-2 pt-1">
              <button onClick={cancel} className="flex-1 py-2.5 rounded-xl text-sm font-semibold font-body text-slate-500 border border-slate-200">Cancel</button>
              <button onClick={save} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white" style={{ backgroundColor: FOREST }}>Save Area</button>
            </div>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-2 mt-4 items-start">
        {Object.entries(areas).map(([name, a]) => (
          <div key={name} className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="font-body font-semibold text-sm text-slate-900 truncate">{name}</p>
              <p className="font-body text-[11px] text-slate-400 mt-0.5">
                {a.tanks} tank{a.tanks !== 1 ? 's' : ''} · {a.galTank} gal/tank · {a.sqft?.toLocaleString()} sq ft
              </p>
            </div>
            <div className="flex gap-1 shrink-0">
              <button onClick={() => startEdit(name)} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full" style={{ backgroundColor: '#F0F6F2', color: FERN }}>Edit</button>
              <button onClick={() => remove(name)} className="text-red-400 p-1.5"><Trash2 size={15} /></button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ════════════════════════════════════════════════════════════════════════
//  CREW WHITEBOARD MODULE — the morning job board (who's doing what today).
//  Every row is one job for one day; it's the raw daily-jobs log the efficiency
//  and trend views will be built from once there's history to mine.
// ════════════════════════════════════════════════════════════════════════
const DEFAULT_JOBS = [
  'Mow Greens', 'Mow Tees', 'Mow Fairways', 'Mow Approaches', 'Mow Rough',
  'Roll Greens', 'Change Cups', 'Rake Bunkers', 'Fill Divots', 'Move Tee Markers',
  'Course Setup', 'Blow / Clean', 'Hand Water', 'Irrigation Check', 'Topdress',
  'Verticut', 'Spray Support', 'Detail / Trim',
]
const TASK_STATUS = { todo: { label: 'To do', bg: '#FFFFFF', fg: '#64748B', bd: '#E2E8F0' }, doing: { label: 'Doing', bg: '#FBF1D3', fg: '#92660D', bd: '#F0DFA6' }, done: { label: 'Done ✓', bg: FERN, fg: '#FFFFFF', bd: FERN } }
const nextStatus = (s) => (s === 'todo' ? 'doing' : s === 'doing' ? 'done' : 'todo')
const shiftDate = (d, days) => { const dt = new Date(`${d}T00:00:00`); dt.setDate(dt.getDate() + days); return dt.toISOString().slice(0, 10) }
const prettyDay = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })

// A type-to-filter dropdown that also accepts free text — for lists that can grow
// to hundreds of entries (jobs, equipment) where a chip row would overwhelm. Type
// to narrow the list, tap a match, or keep your own words.
function Combobox({ value, onChange, options = [], placeholder, accent = FOREST, max = 8 }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState(value || '')
  const wrapRef = useRef(null)
  useEffect(() => { setQ(value || '') }, [value])
  useEffect(() => {
    const onDoc = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])
  const query = q.trim().toLowerCase()
  const matches = options.filter((o) => o && String(o).toLowerCase().includes(query)).slice(0, max)
  const exact = options.some((o) => String(o).toLowerCase() === query)
  const pick = (v) => { onChange(v); setQ(v); setOpen(false) }
  return (
    <div ref={wrapRef} className="relative">
      <input
        value={q}
        onChange={(e) => { setQ(e.target.value); onChange(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        placeholder={placeholder}
        className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-base font-body"
      />
      {open && (matches.length > 0 || (query && !exact)) && (
        <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg max-h-56 overflow-y-auto overscroll-contain">
          {matches.map((o) => (
            <button key={o} type="button" onMouseDown={(e) => { e.preventDefault(); pick(o) }} className="w-full text-left px-3 py-2 text-sm font-body hover:bg-slate-50">{o}</button>
          ))}
          {query && !exact && (
            <button type="button" onMouseDown={(e) => { e.preventDefault(); pick(q.trim()) }} className="w-full text-left px-3 py-2 text-sm font-body font-semibold hover:bg-slate-50" style={{ color: accent }}>Use “{q.trim()}”</button>
          )}
        </div>
      )}
    </div>
  )
}

// Multi-select searchable picker — type to filter a list (crew), tap to add each
// as a chip. For "Assign to," where a job can go to several people at once.
function PeoplePicker({ options = [], selected = [], onToggle, placeholder, max = 8 }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const wrapRef = useRef(null)
  useEffect(() => {
    const onDoc = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])
  // Match on all typed words in any order — so "blue 3" finds "Blue Course Green 3".
  const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const matches = options.filter((o) => { const s = String(o).toLowerCase(); return !selected.includes(o) && terms.every((t) => s.includes(t)) }).slice(0, max)
  return (
    <div ref={wrapRef}>
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-2">
          {selected.map((name) => (
            <span key={name} className="font-body text-[11px] font-semibold px-2.5 py-1 rounded-full flex items-center gap-1.5" style={{ backgroundColor: FERN, color: 'white' }}>{name}<button type="button" onClick={() => onToggle(name)} className="opacity-70 hover:opacity-100">×</button></span>
          ))}
        </div>
      )}
      <div className="relative">
        <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true) }} onFocus={() => setOpen(true)} placeholder={placeholder} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
        {open && matches.length > 0 && (
          <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg max-h-56 overflow-y-auto overscroll-contain">
            {matches.map((o) => (
              <button key={o} type="button" onMouseDown={(e) => { e.preventDefault(); onToggle(o); setQ('') }} className="w-full text-left px-3 py-2 text-sm font-body hover:bg-slate-50">{o}</button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// Inline "add a job" slot that lives right in the board (taskTracker-style):
// type or pick a job, it commits and clears so the next blank line is ready.
function AddJobRow({ options = [], groups = {}, recent = [], onAdd, placeholder = 'Add a job…', max = 100 }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const wrapRef = useRef(null)
  const inputRef = useRef(null)
  useEffect(() => {
    const onDoc = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])
  const query = q.trim().toLowerCase()
  const matches = options.filter((o) => o && String(o).toLowerCase().includes(query)).slice(0, max)
  const exact = options.some((o) => String(o).toLowerCase() === query)
  // Pick a job, then keep the box open and focused so a whole slot fills in one go.
  const commit = (v) => { const name = (v || '').trim(); if (!name) return; onAdd(name); setQ(''); setOpen(true); setTimeout(() => inputRef.current?.focus(), 0) }

  // Empty query → "Recently used" first, then the rest grouped by crew group.
  const recentClean = recent.filter((r) => options.includes(r)).slice(0, 8)
  const grouped = []
  if (!query) {
    const seen = new Set(recentClean)
    const byGroup = {}
    options.forEach((o) => { if (seen.has(o)) return; const g = groups[o] || 'Other'; (byGroup[g] = byGroup[g] || []).push(o) })
    const order = [...WB_GROUP_ORDER, 'Other']
    order.forEach((g) => { if (byGroup[g] && byGroup[g].length) grouped.push([g, byGroup[g]]) })
    Object.keys(byGroup).forEach((g) => { if (!order.includes(g)) grouped.push([g, byGroup[g]]) })
  }
  const Head = ({ children }) => <div className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">{children}</div>
  const Item = (o) => <button key={o} type="button" onMouseDown={(e) => { e.preventDefault(); commit(o) }} className="w-full text-left px-3 py-2.5 text-base font-body hover:bg-slate-50">{o}</button>
  return (
    <div ref={wrapRef} className="relative flex items-center gap-2 px-2 py-1.5" style={{ borderTop: '1px dashed #E1E8E3' }}>
      <span className="shrink-0 inline-flex items-center justify-center rounded" style={{ width: 20, height: 20, backgroundColor: '#EAF2EC', color: FERN }}><Plus size={13} /></span>
      <input ref={inputRef} value={q} onChange={(e) => { setQ(e.target.value); setOpen(true) }} onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(q) } else if (e.key === 'Escape') { e.preventDefault(); setOpen(false); e.currentTarget.blur() } }}
        placeholder={placeholder} className="flex-1 min-w-0 border border-slate-200 rounded-lg px-2.5 py-2.5 text-base font-body bg-white" />
      {open && (
        <div className="absolute z-30 left-8 right-2 top-full mt-1 bg-white border border-slate-200 rounded-xl shadow-lg max-h-72 overflow-y-auto overscroll-contain">
          {query ? (
            <>
              {matches.map(Item)}
              {query && !exact && <button type="button" onMouseDown={(e) => { e.preventDefault(); commit(q) }} className="w-full text-left px-3 py-2.5 text-base font-body font-semibold hover:bg-slate-50" style={{ color: FERN }}>Use “{q.trim()}”</button>}
            </>
          ) : (
            <>
              {recentClean.length > 0 && <><Head>Recently used</Head>{recentClean.map(Item)}</>}
              {grouped.map(([g, list]) => <div key={g}><Head>{g}</Head>{list.map(Item)}</div>)}
            </>
          )}
        </div>
      )}
    </div>
  )
}

const WB_SECTIONS = [
  { key: 'workboard', label: 'Workboard', icon: ClipboardList },
  { key: 'mowing', label: 'Mowing', icon: Scissors },
  { key: 'calendar', label: 'Time Off', icon: Calendar, manage: true },
  { key: 'insights', label: 'Job History', icon: BarChart3 },
  { key: 'crew', label: 'Crew', icon: User },
  { key: 'training', label: 'Training', icon: ShieldCheck, manage: true },
  { key: 'equipment', label: 'Equipment', icon: Truck },
  { key: 'jobtypes', label: 'Job Types', icon: Check },
]
// Common crew languages (label + code) for the per-staff native-language pick.
const CREW_LANGS = [['en', 'English'], ['es', 'Spanish'], ['pt', 'Portuguese'], ['ht', 'Haitian Creole'], ['vi', 'Vietnamese'], ['zh', 'Chinese'], ['fr', 'French'], ['ko', 'Korean']]
// Job rounds through the day — 1st (morning), 2nd (afternoon), 3rd/4th (later).
const SLOTS = [['1', '1st Jobs'], ['2', '2nd Jobs'], ['3', '3rd Jobs'], ['4', '4th Jobs']]
const slotLabel = (s) => (SLOTS.find(([k]) => k === String(s)) || [])[1] || '1st Jobs'

// Job/crew groups — used to color and sort the day's work. Each has a default
// color; a person can override with their own hex. Non-breaking: everything
// with no group/color falls back to a neutral slate, so old data still renders.
const WB_GROUPS = [
  ['Greens', '#2E7D4F'], ['Fairways', '#2F6FB0'], ['Tees', '#C27C0E'],
  ['Rough', '#7A5C3E'], ['Bunkers', '#D9A441'], ['Details', '#8B5CF6'],
  ['Equipment', '#0E7490'], ['Irrigation', '#2563EB'], ['Other', '#64748B'],
]
const WB_GROUP_ORDER = WB_GROUPS.map(([n]) => n)
const groupColor = (g) => (WB_GROUPS.find(([n]) => n === g) || [])[1] || '#64748B'
const isHex = (v) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(v || '').trim())
// A person's board color: their own hex if set, else their group's color,
// else a neutral slate (so names with no group still look intentional).
const personColor = (crew, name) => {
  const c = (crew && crew[name]) || {}
  if (isHex(c.color)) return c.color
  if (c.group) return groupColor(c.group)
  return '#94A3B8'
}
// Safety / training cards the crew carries (seeded from the club's list). Stored
// per person in course_info.training; a card is "current" unless its expiry has
// passed. These drive the warn-only check when assigning jobs that require them.
const TRAINING_CARDS = [
  'Blood Pathogen', 'Chain Saw / Wood Chipper', 'General safety rules', 'Heat stress',
  'Lift Safety', 'Portable ladders', 'Push-mow/fly-mow', 'SDS', 'Smoking and fire safety',
  'Turf equipment and Tractors', 'Utility Vehicle', 'Weedwhackers', 'Working near golfers',
]
// Time off is stored in course_info.timeoff as inclusive [start,end] per person
// (a single day = start===end). Someone off a date can't be picked for the board.
const isOffOn = (timeoff, person, dateISO) => (Array.isArray(timeoff) ? timeoff : []).some((e) => e && e.person === person && e.start && e.end && e.start <= dateISO && dateISO <= e.end)
// Training: course_info.training[person] = [{ card, trainedOn, expiresOn }].
// A blank expiry never expires; otherwise it's current while expiry >= today.
const hasCurrentCard = (training, person, card, todayISO) => (((training && training[person]) || []).some((c) => c && c.card === card && (!c.expiresOn || c.expiresOn >= todayISO)))
const missingCardsFor = (training, jobCards, person, job, todayISO) => (((jobCards && jobCards[job]) || []).filter((c) => !hasCurrentCard(training, person, c, todayISO)))

// Parse a small pasted CSV into row objects in the given field order. A header
// row (first cell equal to the first field name) is dropped. Quotes/whitespace
// trimmed; extra columns ignored; blank first-field rows skipped.
function parseCsv(text, fields) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  if (!lines.length) return []
  const clean = (s) => String(s == null ? '' : s).trim().replace(/^"(.*)"$/, '$1').trim()
  const first = lines[0].split(',').map(clean)
  const hasHeader = first.length > 0 && first[0].toLowerCase() === String(fields[0]).toLowerCase()
  const body = hasHeader ? lines.slice(1) : lines
  return body.map((l) => {
    const cells = l.split(',').map(clean)
    const o = {}
    fields.forEach((f, i) => { o[f] = cells[i] || '' })
    return o
  }).filter((o) => o[fields[0]])
}

// Shell for the Whiteboard: a side menu (persistent rail on wide screens, a
// slide-out drawer on iPad/phone) that switches between the daily board, the
// efficiency trends, and the two lists that feed the board (equipment, jobs).
function WhiteboardModule({ user, nav, hideChrome }) {
  const manage = canManage(user.role)
  const [settings, setSettings] = useState({ operators: [], areas: {}, courseInfo: {} })
  const [section, setSection] = useState(nav?.route || 'workboard')
  useEffect(() => { if (nav?.route) setSection(nav.route) }, [nav])
  const [mowSub, setMowSub] = useState('routes')
  const [drawer, setDrawer] = useState(false)
  const [qrOpen, setQrOpen] = useState(false)
  // The Job Board's currently-selected day, lifted up so the header "TV board"
  // links can open the board on that same day (not always today).
  const [boardDate, setBoardDate] = useState(localDateISO())

  const [wbLoaded, setWbLoaded] = useState(false)
  useEffect(() => { (async () => { try { setSettings(await db.fetchSettings()) } catch (e) { console.error(e) } finally { setWbLoaded(true) } })() }, [])

  const courseInfo = settings.courseInfo || {}
  const jobTypes = courseInfo.jobTypes && courseInfo.jobTypes.length ? courseInfo.jobTypes : DEFAULT_JOBS
  const equipment = courseInfo.equipment || []
  const courses = (Array.isArray(courseInfo.courses) ? courseInfo.courses : []).filter((c) => c && c.name && Number(c.holes) > 0)
  const crew = courseInfo.crew || {} // { 'Name': { course, lang } }
  // The board's own crew roster: Spray Ops names are pulled in automatically, plus
  // any grounds crew added here (stored separately so it doesn't touch Spray Ops).
  const operators = settings.operators || []
  const crewMembers = courseInfo.crewMembers || []
  const roster = [...new Set([...operators, ...crewMembers])]
  const saveCourse = async (patch) => {
    setSettings((s) => ({ ...s, courseInfo: { ...courseInfo, ...patch } })) // optimistic
    try { const merged = await db.patchCourseInfo(patch); setSettings((s) => ({ ...s, courseInfo: merged })) } catch (e) { console.error(e) }
  }
  const active = WB_SECTIONS.find((s) => s.key === section) || WB_SECTIONS[0]
  // Build the TV-board URL, carrying the Job Board's selected day (and course).
  // When the selected day is today we leave ?date off so the board stays live.
  const boardHref = (courseName) => {
    const p = new URLSearchParams()
    if (courseName) p.set('course', courseName)
    if (boardDate && boardDate !== localDateISO()) p.set('date', boardDate)
    const qs = p.toString()
    return qs ? `/board?${qs}` : '/board'
  }

  const Nav = ({ onPick }) => (
    <nav className="space-y-1">
      {WB_SECTIONS.filter((s) => !s.manage || manage).map((s) => {
        const on = s.key === section
        const Icon = s.icon
        return (
          <button key={s.key} onClick={() => { setSection(s.key); onPick && onPick() }} className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-body text-sm font-semibold transition text-left" style={on ? { backgroundColor: FOREST, color: 'white' } : { color: '#4B5563' }}>
            <Icon size={16} style={{ color: on ? GOLD : '#94A3B8' }} /> {s.label}
          </button>
        )
      })}
    </nav>
  )

  return (
    <div className="min-h-screen" style={{ backgroundColor: CREAM }}>
      {!hideChrome && (
        <div style={{ backgroundColor: FOREST }} className="text-white">
          <div className={`${PAGE} pt-5 pb-4 flex items-center gap-3`}>
            <button onClick={() => setDrawer(true)} className="md:hidden w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: 'rgba(255,255,255,0.12)' }} aria-label="Open menu"><Menu size={18} /></button>
            <div className="min-w-0">
              <p className="font-display text-[10px] tracking-[0.25em] uppercase" style={{ color: GOLD }}>{courseInfo.clubName || 'Golf Club'}</p>
              <h1 className="font-display text-2xl font-semibold mt-0.5 truncate">{active.label}</h1>
            </div>
            <div className="ml-auto flex items-center gap-1.5 shrink-0">
              {manage && (
                <button onClick={() => setQrOpen(true)} className="font-body text-[11px] font-bold px-3 py-2 rounded-full flex items-center gap-1.5" style={{ backgroundColor: 'rgba(255,255,255,0.12)', color: 'white' }} title="Print QR codes so the crew can see the board & routes on their phones">
                  <QrCode size={13} /> <span className="hidden sm:inline">Crew QR</span>
                </button>
              )}
              {courses.length >= 2 ? (
                <>
                  <span className="font-body text-[10px] font-bold uppercase tracking-wide hidden sm:inline" style={{ color: 'rgba(255,255,255,0.5)' }}>TV</span>
                  {courses.map((c) => (
                    <a key={c.name} href={boardHref(c.name)} target="_blank" rel="noopener noreferrer" className="font-body text-[11px] font-bold px-2.5 py-2 rounded-full shrink-0" style={{ backgroundColor: 'rgba(255,255,255,0.12)', color: 'white' }} title={`Open the ${c.name} board for a shop TV`}>{c.name}</a>
                  ))}
                  <a href={boardHref("")} target="_blank" rel="noopener noreferrer" className="font-body text-[11px] font-bold px-2.5 py-2 rounded-full shrink-0" style={{ backgroundColor: 'rgba(255,255,255,0.12)', color: 'white' }} title="Open the whole-property board">All</a>
                </>
              ) : (
                <a href={boardHref("")} target="_blank" rel="noopener noreferrer" className="font-body text-[11px] font-bold px-3 py-2 rounded-full flex items-center gap-1.5" style={{ backgroundColor: 'rgba(255,255,255,0.12)', color: 'white' }} title="Open the live board for the shop TV">
                  <BarChart3 size={13} /> TV board
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {drawer && (
        <div className="md:hidden fixed inset-0 z-50 flex" onClick={() => setDrawer(false)}>
          <div className="absolute inset-0" style={{ backgroundColor: 'rgba(22,41,31,0.5)' }} />
          <div className="relative bg-white w-64 max-w-[80%] h-full p-4 shadow-xl overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <p className="font-display text-base font-semibold" style={{ color: FOREST }}>Whiteboard</p>
              <button onClick={() => setDrawer(false)} aria-label="Close menu"><X size={18} className="text-slate-400" /></button>
            </div>
            <Nav onPick={() => setDrawer(false)} />
          </div>
        </div>
      )}

      {hideChrome && (
        <div className={`${PAGE} pt-4 flex items-center gap-1.5`}>
          <button onClick={() => setDrawer(true)} className="md:hidden font-body text-[11px] font-bold px-3 py-2 rounded-full flex items-center gap-1.5" style={{ backgroundColor: PAPER, color: FOREST, border: `1px solid ${HAIR}` }} aria-label="Sections"><Menu size={15} /> Sections</button>
          <div className="ml-auto flex items-center gap-1.5">
            {manage && (
              <button onClick={() => setQrOpen(true)} className="font-body text-[11px] font-bold px-3 py-2 rounded-full flex items-center gap-1.5" style={{ backgroundColor: PAPER, color: FOREST, border: `1px solid ${HAIR}` }} title="Print QR codes so the crew can see the board & routes on their phones">
                <QrCode size={13} /> <span className="hidden sm:inline">Crew QR</span>
              </button>
            )}
            {courses.length >= 2 ? (
              <>
                <span className="font-body text-[10px] font-bold uppercase tracking-wide hidden sm:inline" style={{ color: INK_3 }}>TV</span>
                {courses.map((c) => (
                  <a key={c.name} href={boardHref(c.name)} target="_blank" rel="noopener noreferrer" className="font-body text-[11px] font-bold px-2.5 py-2 rounded-full shrink-0" style={{ backgroundColor: PAPER, color: FOREST, border: `1px solid ${HAIR}` }} title={`Open the ${c.name} board for a shop TV`}>{c.name}</a>
                ))}
                <a href={boardHref("")} target="_blank" rel="noopener noreferrer" className="font-body text-[11px] font-bold px-2.5 py-2 rounded-full shrink-0" style={{ backgroundColor: PAPER, color: FOREST, border: `1px solid ${HAIR}` }} title="Open the whole-property board">All</a>
              </>
            ) : (
              <a href={boardHref("")} target="_blank" rel="noopener noreferrer" className="font-body text-[11px] font-bold px-3 py-2 rounded-full flex items-center gap-1.5" style={{ backgroundColor: PAPER, color: FOREST, border: `1px solid ${HAIR}` }} title="Open the live board for the shop TV">
                <BarChart3 size={13} /> TV board
              </a>
            )}
          </div>
        </div>
      )}

      <div className={`${PAGE} pb-24 pt-5 md:flex md:gap-6`}>
        <aside className="hidden md:block w-52 shrink-0">
          <div className="bg-white rounded-2xl border border-black/5 p-2 shadow-sm sticky top-4"><Nav /></div>
        </aside>
        <div className="flex-1 min-w-0">
          {section === 'workboard' && <WorkboardView manage={manage} settings={settings} roster={roster} jobTypes={jobTypes} jobGroups={courseInfo.jobGroups || {}} equipment={equipment} courses={courses} crew={crew} boardMessage={courseInfo.boardMessage || ''} onSaveMessage={(m) => saveCourse({ boardMessage: m })} timeoff={courseInfo.timeoff || []} training={courseInfo.training || {}} jobCards={courseInfo.jobCards || {}} onDateChange={setBoardDate} />}
          {section === 'mowing' && (
            <div>
              <div className="flex gap-1.5 mb-4">
                {[['routes', 'Routes'], ['directions', 'Directions']].map(([k, lab]) => (
                  <button key={k} onClick={() => setMowSub(k)} className="font-body text-sm font-bold px-4 py-2 rounded-full transition"
                    style={mowSub === k ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: INK_2, border: `1px solid ${HAIR}` }}>{lab}</button>
                ))}
              </div>
              {!wbLoaded ? (
                <div className="pt-10 flex justify-center"><Loader2 className="animate-spin text-slate-300" size={26} /></div>
              ) : mowSub === 'routes' ? (
                <MowingRoutes courses={courses} courseInfo={courseInfo} roster={roster} manage={manage} onSave={saveCourse} />
              ) : (
                <MowingDirections courses={courses} courseInfo={courseInfo} manage={manage} onSave={saveCourse} />
              )}
            </div>
          )}
          {section === 'calendar' && manage && <WhiteboardCalendar roster={roster} crew={crew} courses={courses} timeoff={courseInfo.timeoff || []} onSave={(list) => saveCourse({ timeoff: list })} />}
          {section === 'training' && manage && <WhiteboardTraining roster={roster} crew={crew} training={courseInfo.training || {}} jobCards={courseInfo.jobCards || {}} jobTypes={jobTypes} onSave={(next) => saveCourse({ training: next })} />}
          {section === 'insights' && <WhiteboardInsights courses={courses} jobGroups={courseInfo.jobGroups || {}} />}
          {section === 'crew' && <WhiteboardCrew roster={roster} operators={operators} crewMembers={crewMembers} courses={courses} crew={crew} manage={manage} onSaveCrew={(next) => saveCourse({ crew: next })} onSaveMembers={(list) => saveCourse({ crewMembers: list })} onImport={(crewPatch, newNames) => saveCourse({ crew: crewPatch, crewMembers: [...new Set([...crewMembers, ...newNames])] })} onDeletePerson={async (nm) => {
            const nextCrew = { ...crew }; delete nextCrew[nm]
            const nextMembers = crewMembers.filter((x) => x !== nm)
            const nextOps = operators.filter((x) => x !== nm)
            const nextCI = { ...courseInfo, crew: nextCrew, crewMembers: nextMembers }
            setSettings((s) => ({ ...s, operators: nextOps, courseInfo: nextCI }))
            try { await db.saveSettings({ operators: nextOps, courseInfo: nextCI }) } catch (e) { console.error(e) }
          }} />}
          {section === 'equipment' && <WhiteboardListSection title="Equipment" hint="The mowers, rollers, blowers and carts your crew runs. These become quick-pick chips when you add a job." items={equipment} manage={manage} accent={FERN} onSave={(list) => saveCourse({ equipment: list })} importFields={['name', 'type']} importHint="One piece of equipment per line. Optional second column for a type, e.g.  Toro 3550, Greens mower" onImport={(rows) => saveCourse({ equipment: [...new Set([...(equipment || []), ...rows.map((r) => r.name).filter(Boolean)])] })} />}
          {section === 'jobtypes' && <WhiteboardListSection title="Job Types" hint="The everyday jobs that show as one-tap chips on the Workboard. Add the ones your crew runs each morning. A group colors and sorts the job; cards and PPE flag safety needs." items={jobTypes} manage={manage} accent={FOREST} onSave={(list) => saveCourse({ jobTypes: list })} groups={courseInfo.jobGroups || {}} onSetGroup={(job, g) => { const next = { ...(courseInfo.jobGroups || {}) }; if (g) next[job] = g; else delete next[job]; saveCourse({ jobGroups: next }) }} jobCards={courseInfo.jobCards || {}} onSetCards={(job, list) => { const next = { ...(courseInfo.jobCards || {}) }; if (list.length) next[job] = list; else delete next[job]; saveCourse({ jobCards: next }) }} jobPpe={courseInfo.jobPpe || {}} onSetPpe={(job, list) => { const next = { ...(courseInfo.jobPpe || {}) }; if (list.length) next[job] = list; else delete next[job]; saveCourse({ jobPpe: next }) }} />}
        </div>
      </div>
      {qrOpen && <CrewQRModal courseInfo={courseInfo} saveCourse={saveCourse} roster={roster} crew={crew} onClose={() => setQrOpen(false)} />}
    </div>
  )
}

// Print/scan QR codes that open the crew's phone views — the live job board and
// the mowing routes — with no login (the club key rides in the QR link).
function CrewQRModal({ courseInfo, saveCourse, roster = [], crew = {}, onClose }) {
  const [board, setBoard] = useState('')
  const [routes, setRoutes] = useState('')
  const [people, setPeople] = useState([]) // [{ name, img }]
  const club = courseInfo?.clubName || 'Golf Course'
  const sortedRoster = useMemo(() => [...roster].sort((a, b) => a.localeCompare(b)), [roster])
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      let key = courseInfo?.partsKey
      if (!key) {
        key = (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/-/g, '')
        try { await saveCourse({ partsKey: key }) } catch (e) { console.error(e) }
      }
      const origin = process.env.NEXT_PUBLIC_SITE_URL || window.location.origin
      const [b, r] = await Promise.all([
        qrDataUrl(`${origin}/tv?k=${key}`, { width: 520 }),
        qrDataUrl(`${origin}/routes?k=${key}`, { width: 520 }),
      ])
      if (!cancelled) { setBoard(b); setRoutes(r) }
      // Per-person "My Jobs" codes — one each, generated lazily.
      const ppl = []
      for (const name of sortedRoster) {
        if (cancelled) return
        try { const img = await qrDataUrl(`${origin}/me?k=${key}&p=${encodeURIComponent(name)}`, { width: 420 }); ppl.push({ name, img }) } catch (e) { /* skip */ }
      }
      if (!cancelled) setPeople(ppl)
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const printPeople = () => {
    if (!people.length) return
    const iframe = document.createElement('iframe')
    Object.assign(iframe.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' })
    document.body.appendChild(iframe)
    const doc = iframe.contentWindow.document
    const cards = people.map(({ name, img }) => `<div class="card"><div class="nm">${String(name).replace(/[&<>"]/g, '')}</div><img src="${img}"><div class="ft">Scan to see your jobs</div></div>`).join('')
    doc.open()
    doc.write(`<!doctype html><html><head><meta charset="utf-8"><style>@page{margin:0.4in}body{margin:0;font-family:Arial}h1{font-family:Georgia,serif;color:#16291F;text-align:center;font-size:20px;margin:0 0 10px}.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:14px}.card{border:1px solid #DDD;border-radius:12px;padding:12px;text-align:center;break-inside:avoid}.nm{font-weight:700;color:#16291F;font-size:16px;margin-bottom:6px}img{width:2.1in;height:2.1in}.ft{color:#888;font-size:11px;margin-top:6px}</style></head><body><h1>${club.replace(/[&<>"]/g, '')} — Crew Job Cards</h1><div class="grid">${cards}</div></body></html>`)
    doc.close()
    setTimeout(() => { try { iframe.contentWindow.focus(); iframe.contentWindow.print() } finally { setTimeout(() => iframe.remove(), 1000) } }, 400)
  }

  const printOne = (title, img) => {
    if (!img) return
    const iframe = document.createElement('iframe')
    Object.assign(iframe.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' })
    document.body.appendChild(iframe)
    const doc = iframe.contentWindow.document
    doc.open()
    doc.write(`<!doctype html><html><head><meta charset="utf-8"><style>@page{margin:0.5in}body{margin:0;font-family:Arial;text-align:center;padding:30px}h1{font-family:Georgia,serif;color:#16291F;font-size:26px;margin:0 0 4px}.sub{color:#3A6B4A;font-weight:700;font-size:14px;margin-bottom:20px}img{width:3.4in;height:3.4in}.foot{color:#888;font-size:12px;margin-top:14px}</style></head><body><h1>${club.replace(/[&<>"]/g, '')} — ${title}</h1><div class="sub">Scan with your phone camera</div><img src="${img}"><div class="foot">Point your phone camera at the code.</div></body></html>`)
    doc.close()
    setTimeout(() => { try { iframe.contentWindow.focus(); iframe.contentWindow.print() } finally { setTimeout(() => iframe.remove(), 1000) } }, 300)
  }

  const Card = ({ title, blurb, img }) => (
    <div className="rounded-2xl border border-slate-100 p-4 text-center flex flex-col items-center">
      <p className="font-body text-sm font-bold" style={{ color: FOREST }}>{title}</p>
      <p className="font-body text-[11px] text-slate-400 mb-2">{blurb}</p>
      {img ? <img src={img} alt="" className="w-40 h-40" /> : <div className="w-40 h-40 flex items-center justify-center"><Loader2 className="animate-spin text-slate-300" size={22} /></div>}
      <button onClick={() => printOne(title, img)} disabled={!img} className="mt-3 font-body text-xs font-bold px-3.5 py-2 rounded-full flex items-center gap-1.5 disabled:opacity-40" style={{ color: FOREST, border: '1px solid #CBD5E1' }}><Printer size={13} /> Print</button>
    </div>
  )

  return (
    <div className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center p-3 sm:p-4" style={{ backgroundColor: 'rgba(26,26,22,0.5)' }} onClick={onClose}>
      <div className="bg-white rounded-2xl w-full sm:max-w-xl shadow-2xl max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 sticky top-0 bg-white" style={{ borderBottom: '1px solid #EEF0EC' }}>
          <p className="font-display text-base font-bold" style={{ color: FOREST }}>Crew phone QR codes</p>
          <button onClick={onClose} className="text-slate-400"><X size={18} /></button>
        </div>
        <div className="p-4">
          <p className="font-body text-[12px] text-slate-500 mb-3">Print these and post them in the shop (or the crew can scan right off your screen). No login needed — they open straight to the board or routes on a phone.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Card title="Job Board" blurb="Today's live crew board" img={board} />
            <Card title="Mowing Routes" blurb="Locked greens routes per mower" img={routes} />
          </div>

          {sortedRoster.length > 0 && (
            <div className="mt-5">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div>
                  <p className="font-body text-sm font-bold" style={{ color: FOREST }}>Each person’s own jobs</p>
                  <p className="font-body text-[11px] text-slate-400">One code per person — opens just their jobs for today, in their language, with a Done tick.</p>
                </div>
                <button onClick={printPeople} disabled={!people.length} className="font-body text-xs font-bold px-3.5 py-2 rounded-full flex items-center gap-1.5 shrink-0 disabled:opacity-40" style={{ color: FOREST, border: '1px solid #CBD5E1' }}><Printer size={13} /> Print all</button>
              </div>
              {people.length === 0 ? (
                <div className="py-6 flex justify-center"><Loader2 className="animate-spin text-slate-300" size={20} /></div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {people.map(({ name, img }) => (
                    <div key={name} className="rounded-xl border border-slate-100 p-2 text-center flex flex-col items-center">
                      <p className="font-body text-[12px] font-bold truncate w-full" style={{ color: FOREST }}>{name}</p>
                      {crew[name]?.lang && crew[name].lang !== 'en' && <p className="font-body text-[9px] text-slate-400">{(CREW_LANGS.find(([c]) => c === crew[name].lang) || [])[1] || crew[name].lang}</p>}
                      {img ? <img src={img} alt="" className="w-24 h-24 mt-1" /> : <div className="w-24 h-24" />}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// QR that opens the crew's no-login Field Data page — moisture, clippings,
// greens speed and scouting entry only. The club key rides in the link.
function DataQRModal({ courseInfo, saveCourse, onClose }) {
  const [img, setImg] = useState('')
  const [url, setUrl] = useState('')
  const club = courseInfo?.clubName || 'Golf Course'
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      let key = courseInfo?.partsKey
      if (!key) {
        key = (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/-/g, '')
        try { await saveCourse({ partsKey: key }) } catch (e) { console.error(e) }
      }
      const origin = process.env.NEXT_PUBLIC_SITE_URL || window.location.origin
      // One code for everyone — the crew picks the course on the page itself.
      const link = `${origin}/data?k=${key}`
      const q = await qrDataUrl(link, { width: 520 })
      if (!cancelled) { setImg(q); setUrl(link) }
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const print = () => {
    if (!img) return
    const iframe = document.createElement('iframe')
    Object.assign(iframe.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' })
    document.body.appendChild(iframe)
    const doc = iframe.contentWindow.document
    doc.open()
    doc.write(`<!doctype html><html><head><meta charset="utf-8"><style>@page{margin:0.5in}body{margin:0;font-family:Arial;text-align:center;padding:30px}h1{font-family:Georgia,serif;color:#16291F;font-size:26px;margin:0 0 4px}.sub{color:#3A6B4A;font-weight:700;font-size:14px;margin-bottom:20px}img{width:3.4in;height:3.4in}.foot{color:#888;font-size:12px;margin-top:14px}</style></head><body><h1>${club.replace(/[&<>"]/g, '')} — Field Data</h1><div class="sub">Scan with your phone camera</div><img src="${img}"><div class="foot">Pick your course on the page · Moisture · Clippings · Greens Speed · Scouting</div></body></html>`)
    doc.close()
    setTimeout(() => { try { iframe.contentWindow.focus(); iframe.contentWindow.print() } finally { setTimeout(() => iframe.remove(), 1000) } }, 300)
  }

  return (
    <div className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center p-3 sm:p-4" style={{ backgroundColor: 'rgba(26,26,22,0.5)' }} onClick={onClose}>
      <div className="bg-white rounded-2xl w-full sm:max-w-md shadow-2xl max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 sticky top-0 bg-white" style={{ borderBottom: '1px solid #EEF0EC' }}>
          <p className="font-display text-base font-bold" style={{ color: FOREST }}>Crew data QR</p>
          <button onClick={onClose} className="text-slate-400"><X size={18} /></button>
        </div>
        <div className="p-4 text-center">
          <p className="font-body text-[12px] text-slate-500 mb-3">One code for the whole crew. They scan it, <b>pick their course at the top</b> (Blue / Gold), and record moisture, clippings, greens speed and scouting. No login, nothing else reachable.</p>
          {img ? <img src={img} alt="Field data QR" className="w-48 h-48 mx-auto" /> : <div className="w-48 h-48 mx-auto flex items-center justify-center"><Loader2 className="animate-spin text-slate-300" size={22} /></div>}
          {url && <p className="font-body text-[10.5px] text-slate-400 mt-2 break-all">{url}</p>}
          <button onClick={print} disabled={!img} className="mt-3 font-body text-xs font-bold px-4 py-2 rounded-full inline-flex items-center gap-1.5 disabled:opacity-40" style={{ color: FOREST, border: '1px solid #CBD5E1' }}><Printer size={13} /> Print</button>
        </div>
      </div>
    </div>
  )
}

// The daily job board — who's doing what today. Fetches its own tasks by date.
function WorkboardView({ manage, settings, roster = [], jobTypes, jobGroups = {}, equipment, courses = [], crew = {}, boardMessage = '', onSaveMessage, timeoff = [], training = {}, jobCards = {}, onDateChange }) {
  const [date, setDate] = useState(localDateISO())
  // Tell the shell which day is showing, so the header "TV board" links open the
  // board on this same day.
  useEffect(() => { if (onDateChange) onDateChange(date) }, [date, onDateChange])
  const [msgDraft, setMsgDraft] = useState(boardMessage)
  useEffect(() => { setMsgDraft(boardMessage) }, [boardMessage])
  const [tasks, setTasks] = useState([])
  const [loading, setLoading] = useState(true)
  const [msg, setMsg] = useState(null)
  const [course, setCourse] = useState('')
  const [groupBy, setGroupBy] = useState('job') // 'job' (Jobs view) | 'person' (Crew view)
  const [picked, setPicked] = useState(null) // an unassigned task id tapped, waiting for a person to drop it on
  const [idleOpen, setIdleOpen] = useState(false) // "Not assigned yet" collapsed list
  const [busy, setBusy] = useState(false)
  const [openJobs, setOpenJobs] = useState({}) // jobKey -> open? accordion — only one job box open at a time
  const [jobEquipDraft, setJobEquipDraft] = useState({}) // gk -> in-progress "add a tool" text
  const [confirmAssign, setConfirmAssign] = useState(null) // { name, jk, s, others } when adding someone already on a job
  const [crewAddJob, setCrewAddJob] = useState(null) // gk whose crew list the "+" popped straight open
  const [tx, setTx] = useState({})
  const [copyMenu, setCopyMenu] = useState(false)
  const [copyPrompt, setCopyPrompt] = useState(null) // { src } awaiting Replace/Add/Cancel
  const [renaming, setRenaming] = useState(null) // gk of the job whose name is being changed
  const [borrow, setBorrow] = useState(false) // §4b: temporarily show the other course's crew in the pickers
  const [quickTarget, setQuickTarget] = useState(null) // §4 gk of the job being quick-filled from the Not-assigned tray
  const [collapsed, setCollapsed] = useState({}) // gk → true when a job card is collapsed to its header
  const [railSlot, setRailSlot] = useState('1') // which round the right-rail Not-assigned tray is showing
  // On a phone, scroll the Not-assigned tray into view when you start a quick-assign.
  const railRef = useRef(null)
  useEffect(() => { if (quickTarget && typeof window !== 'undefined' && window.innerWidth < 1024 && railRef.current) railRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' }) }, [quickTarget])
  // Accordion: opening a job closes any other that's open, so the board stays tidy.
  const toggleJob = (jk) => { setCrewAddJob(null); setOpenJobs((p) => (p[jk] ? {} : { [jk]: true })) }

  const courseNames = courses.map((c) => c.name)
  const hasCourses = courseNames.length >= 2
  // Just the real courses (no "All") — and it stays data-driven, so adding a
  // course in Settings makes a new tab appear here on the next load.
  const activeCourse = hasCourses ? (courseNames.includes(course) ? course : courseNames[0]) : ''

  // §4b Blue/Gold crews. Pickers show only this course's home crew unless
  // "Borrow" is on, which adds the other course's crew (tagged). Borrow is off
  // every time the board opens or the course changes, and isn't saved.
  useEffect(() => { setBorrow(false); setQuickTarget(null) }, [activeCourse, date])
  const otherCourse = activeCourse ? courseNames.find((c) => c && c !== activeCourse) : ''
  const isHomeCrew = (n) => !activeCourse || !crew[n]?.course || crew[n].course === activeCourse
  const isBorrowedCrew = (n) => !!(activeCourse && crew[n]?.course && crew[n].course !== activeCourse)
  const pickable = (n) => isHomeCrew(n) || (borrow && isBorrowedCrew(n))
  const courseColorFor = (n) => { const cn = crew[n]?.course || activeCourse; return (courses.find((x) => x.name === cn) || {}).color || '#94A3B8' }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLoading(true)
      try { const t = await db.fetchCrewTasks(date, date); if (!cancelled) setTasks(t) }
      catch (e) { console.error(e); if (!cancelled) setMsg({ type: 'err', text: taskErrorText(e) }) }
      if (!cancelled) setLoading(false)
    })()
    return () => { cancelled = true }
  }, [date])

  // After any board edit we re-read today's tasks. didEditRef tells the
  // translation effect this change came from a save, so it may translate new
  // phrases — a plain page load leaves it false and only reads the cache.
  const didEditRef = useRef(false)
  const reload = async () => { didEditRef.current = true; try { setTasks(await db.fetchCrewTasks(date, date)) } catch (e) { console.error(e) } }

  // §6 Undo/redo — snapshots of this day's board for the session (up to 30).
  // Every real change records the previous state; undo/redo rewrites the day to
  // a snapshot. No per-handler wiring needed — it watches `tasks`.
  const [undoStack, setUndoStack] = useState([])
  const [redoStack, setRedoStack] = useState([])
  const prevTasksRef = useRef(tasks)
  const skipHistRef = useRef(false)
  useEffect(() => {
    const prev = prevTasksRef.current
    prevTasksRef.current = tasks
    if (skipHistRef.current) { skipHistRef.current = false; return }
    if (prev !== tasks && prev.length && prev[0].date === date) { setUndoStack((s) => [...s.slice(-29), prev]); setRedoStack([]) }
  }, [tasks, date])
  const snapRows = (arr) => arr.filter((t) => t.date === date).map((t) => ({ date: t.date, job: t.job, area: t.area || '', assignee: t.assignee || '', equipment: t.equipment || '', course: t.course || '', status: t.status || 'todo', sort: t.sort ?? 0, notes: t.notes || '', groupNote: t.groupNote || '', slot: t.slot || '1' }))
  const restoreTo = async (snap) => {
    setBusy(true); skipHistRef.current = true
    try {
      await Promise.all(tasks.filter((t) => t.date === date).map((t) => db.deleteCrewTask(t.id)))
      const rows = snapRows(snap)
      if (rows.length) await db.addCrewTasks(rows)
      didEditRef.current = true; await reload()
    } catch (e) { console.error(e); reload() } finally { setBusy(false) }
  }
  const undo = () => { if (!undoStack.length || busy) return; const target = undoStack[undoStack.length - 1]; setRedoStack((r) => [...r.slice(-29), tasks]); setUndoStack((s) => s.slice(0, -1)); restoreTo(target) }
  const redo = () => { if (!redoStack.length || busy) return; const target = redoStack[redoStack.length - 1]; setUndoStack((s) => [...s.slice(-29), tasks]); setRedoStack((r) => r.slice(0, -1)); restoreTo(target) }
  useEffect(() => {
    const onKey = (e) => { if (!manage) return; if ((e.metaKey || e.ctrlKey) && (e.key || '').toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo() } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Rotation history — the last ~60 days of jobs, so we can show "last did this:
  // 3 days ago" next to each name when assigning (spreads the work around).
  const [history, setHistory] = useState([])
  useEffect(() => {
    let cancelled = false
    ;(async () => { try { const h = await db.fetchCrewTasks(shiftDate(date, -60), shiftDate(date, -1)); if (!cancelled) setHistory(h) } catch (e) { console.error(e) } })()
    return () => { cancelled = true }
  }, [date])
  // Jobs run in the last 7 days on this course, newest first — the "Recently
  // used" list at the top of the Add-a-job picker.
  const recentJobsForAdd = useMemo(() => {
    const cut = addDaysISO(date, -7)
    const seen = new Map()
    history.forEach((t) => { if (!t.job || t.date < cut) return; if (activeCourse && t.course && t.course !== activeCourse) return; const prev = seen.get(t.job); if (!prev || t.date > prev) seen.set(t.job, t.date) })
    return [...seen.entries()].sort((a, b) => (a[1] < b[1] ? 1 : -1)).map(([j]) => j)
  }, [history, date, activeCourse])
  const lastDidByJob = useMemo(() => {
    const m = {}
    history.forEach((t) => { if (!t.assignee || !t.job) return; const j = (m[t.job] ||= {}); if (!j[t.assignee] || t.date > j[t.assignee]) j[t.assignee] = t.date })
    return m
  }, [history])
  const daysAgoLabel = (fromISO, toISO) => {
    const d = Math.round((new Date(`${toISO}T00:00:00`) - new Date(`${fromISO}T00:00:00`)) / 86400000)
    if (d <= 0) return ''
    if (d === 1) return '1d'
    if (d < 14) return `${d}d`
    return `${Math.round(d / 7)}w`
  }
  // { name: "3d" } for a job — how long since each person last did it.
  const rotMeta = (job) => {
    const src = lastDidByJob[job] || {}
    const out = {}
    Object.keys(src).forEach((name) => { const lbl = daysAgoLabel(src[name], date); if (lbl) out[name] = lbl })
    return out
  }

  // Assign (or move) one task row onto a person — used by the Crew view's
  // Unassigned pool (tap a job, then tap a person; or drag it onto a card).
  const assignTaskTo = async (taskId, name) => {
    const t = tasks.find((x) => x.id === taskId)
    if (!t || t.assignee === name) { setPicked(null); return }
    setPicked(null)
    setTasks((prev) => prev.map((x) => (x.id === taskId ? { ...x, assignee: name } : x)))
    try {
      await db.updateCrewTask({ ...t, assignee: name })
      if (isGreensMow(t.job)) await assignGreens(t.job, t.slot || '1')
      warnCardsFor(name, t.job)
      await reload()
    } catch (e) { console.error(e); reload() }
  }


  // §6 Copy board: pull another day's jobs/crew/equipment onto the day in view.
  // Skips anyone on time off today (the job still copies, unassigned) and says so.
  const lastMondayBefore = (iso) => { const d = new Date(addDaysISO(iso, -1) + 'T00:00:00'); while (d.getDay() !== 1) d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10) }
  const jobsInView = () => new Set(view.map((t) => `${t.slot || '1'}::${t.job || '—'}`)).size
  const chooseCopySource = (src) => { setCopyMenu(false); if (view.length > 0) setCopyPrompt({ src }); else copyBoardFrom(src, 'add') }
  const copyBoardFrom = async (src, mode) => {
    setCopyPrompt(null); setBusy(true)
    try {
      const all = await db.fetchCrewTasks(src, src)
      const rows = activeCourse ? all.filter((t) => t.course === activeCourse || !t.course) : all
      if (!rows.length) { setMsg({ type: 'err', text: `Nothing on ${prettyDay(src)} to copy.` }); setBusy(false); return }
      const skipped = []
      const skippedCourse = []
      const toRows = rows.map((t) => {
        let assignee = t.assignee || ''
        if (assignee && isOffOn(timeoff, assignee, date)) { if (!skipped.includes(assignee)) skipped.push(assignee); assignee = '' }
        else if (assignee && !pickable(assignee)) { if (!skippedCourse.includes(assignee)) skippedCourse.push(assignee); assignee = '' } // other course's crew: keep the job, drop the person unless Borrow is on
        return { date, job: t.job, area: t.area || '', assignee, equipment: t.equipment || '', course: t.course || activeCourse, status: 'todo', sort: t.sort ?? 0, slot: t.slot || '1' }
      })
      if (mode === 'replace') await Promise.all(view.map((t) => db.deleteCrewTask(t.id)))
      await db.addCrewTasks(toRows)
      await reload()
      const jobs = new Set(toRows.map((r) => `${r.slot}::${r.job}`)).size
      setMsg({ type: 'ok', text: `Copied ${jobs} job${jobs !== 1 ? 's' : ''}.${skipped.length ? ` Skipped ${skipped.join(', ')} (time off).` : ''}${skippedCourse.length ? ` Left off ${skippedCourse.join(', ')}${otherCourse ? ` (${otherCourse} crew — turn on Borrow to include)` : ''}.` : ''}` })
    } catch (e) { console.error(e); setMsg({ type: 'err', text: taskErrorText(e) }) }
    setBusy(false)
  }

  // Printable daily board (PDF via the browser's print dialog) — one block per
  // person with their jobs by slot, matching the Crew view. No times, ever.
  const printBoard = () => {
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
    const club = settings.courseInfo?.clubName || 'Grounds Operations'
    const jobLine = (t, withName) => {
      const tools = (t.equipment || '').split(',').map((x) => x.trim()).filter(Boolean).join(', ')
      return `<div class="job"><span class="slot">${esc(slotLabel(t.slot || '1').replace(' Jobs', ''))}</span> <b>${esc(t.job)}</b>${withName && t.assignee ? ` — ${esc(t.assignee)}` : ''}${t.notes ? ` — <span class="note">${esc(t.notes)}</span>` : ''}${tools ? ` <span class="eq">[${esc(tools)}]</span>` : ''}</div>`
    }
    const people = workingNames.map((name) => {
      const list = byPerson[name]
      return `<div class="person"><div class="pname" style="border-left:6px solid ${personColor(crew, name)}">${esc(name)} <span class="ct">· ${list.length} job${list.length !== 1 ? 's' : ''}</span></div>${list.map((t) => jobLine(t, false)).join('')}</div>`
    }).join('')
    const un = unassigned.length ? `<div class="person"><div class="pname" style="border-left:6px solid #94A3B8">Unassigned <span class="ct">· ${unassigned.length}</span></div>${unassigned.map((t) => jobLine(t, false)).join('')}</div>` : ''
    if (!people && !un) { setMsg({ type: 'err', text: 'Nothing on the board to print.' }); return }
    const iframe = document.createElement('iframe')
    Object.assign(iframe.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' })
    document.body.appendChild(iframe)
    const doc = iframe.contentWindow.document
    doc.open()
    doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>Job Board</title><style>@page{margin:0.5in}body{margin:0;font-family:Arial,Helvetica,sans-serif;color:#1A2A1F}h1{font-family:Georgia,serif;font-size:22px;margin:0 0 2px}.sub{color:#3A6B4A;font-weight:700;font-size:13px;margin-bottom:14px;text-transform:capitalize}.grid{column-count:2;column-gap:18px}.person{break-inside:avoid;margin-bottom:12px;border:1px solid #E4EBE6;border-radius:8px;overflow:hidden}.pname{font-weight:800;font-size:14px;padding:5px 8px;background:#EAF2EC}.ct{color:#8A9A8E;font-weight:600;font-size:12px}.job{font-size:12.5px;padding:4px 8px;border-top:1px solid #EFEEE6}.slot{display:inline-block;font-size:9px;font-weight:800;text-transform:uppercase;color:#64748B;background:#EEF2F0;border-radius:4px;padding:1px 5px;margin-right:4px}.note{color:#2E7D4F;font-weight:600}.eq{color:#57756A}</style></head><body><h1>${esc(club)} — Job Board</h1><div class="sub">${esc(prettyDay(date))}${activeCourse ? ` · ${esc(activeCourse)}` : ''}</div><div class="grid">${people}${un}</div></body></html>`)
    doc.close()
    setTimeout(() => { try { iframe.contentWindow.focus(); iframe.contentWindow.print() } finally { setTimeout(() => iframe.remove(), 1000) } }, 350)
  }


  // Translations for the crew's languages. Viewing the board only READS the
  // cache (no translator calls on load). After an edit — reload() set
  // didEditRef — run the full loadTranslations once so any new job/note/
  // equipment phrase is translated and cached for the TV and phone to read.
  const crewSig = JSON.stringify(crew || {})
  useEffect(() => {
    let cancelled = false
    const run = didEditRef.current ? loadTranslations : readTranslations
    didEditRef.current = false
    run(tasks, crew).then((m) => { if (!cancelled) setTx(m) }).catch(() => {})
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, crewSig])

  // A "Mow Greens" job splits the locked greens route across whoever's on it —
  // so each person gets their own greens in their note. Recomputed whenever the
  // crew changes, so the split always matches the current head-count.
  const isGreensMow = (jk) => /mow\w*\s+greens/i.test(jk || '')
  const assignGreens = async (jk, s = '1') => {
    const fresh = await db.fetchCrewTasks(date, date)
    const group = fresh
      .filter((t) => (t.job || '—') === jk && (t.slot || '1') === s && (!activeCourse || t.course === activeCourse || !t.course) && t.assignee)
      .sort((a, b) => (a.sort || 0) - (b.sort || 0))
    if (!group.length) return
    const course = courses.find((c) => c.name === activeCourse) || courses[0] || {}
    const cName = course.name || activeCourse || ''
    const lay = labelledLayout(settings.courseInfo || {}, cName, course, group.length)
    await Promise.all(group.map((t, i) => db.updateCrewTask({ ...t, notes: (lay[i] || []).join(', ') })))
  }
  const remove = async (id) => {
    const removed = tasks.find((x) => x.id === id)
    setTasks((prev) => prev.filter((x) => x.id !== id))
    try {
      await db.deleteCrewTask(id)
      if (removed && isGreensMow(removed.job)) await assignGreens(removed.job, removed.slot || '1')
      await reload()
    } catch (e) { console.error(e); reload() }
  }
  // Add a job to a round with no crew yet — a placeholder row you then fill.
  // Picking a job in the inline slot drops it onto the board; the slot clears.
  const quickAddJob = async (name, s = '1') => {
    const jobName = (name || '').trim()
    if (!jobName) return
    // Already on this round? Just open it instead of duplicating.
    if (view.some((t) => (t.job || '') === jobName && (t.slot || '1') === s)) {
      setOpenJobs({ [`${s}::${jobName}`]: true }); return
    }
    try {
      const sort = tasks.length ? Math.max(...tasks.map((t) => t.sort || 0)) + 1 : 0
      await db.addCrewTask({ date, job: jobName, assignee: '', course: activeCourse, status: 'todo', sort, slot: s })
      await reload()
    } catch (e) { console.error(e); setMsg({ type: 'err', text: taskErrorText(e) }) }
  }
  // Warn (don't block) when someone's put on a job that needs a safety card they
  // don't currently hold — the superintendent stays in control.
  const warnCardsFor = (name, job) => {
    const missing = missingCardsFor(training, jobCards, name, job, date)
    if (missing.length) setMsg({ type: 'warn', text: `⚠ ${name} has no current ${missing.join(', ')} card${missing.length > 1 ? 's' : ''}.` })
  }
  // Add one more person onto a job. If the job is still an empty placeholder
  // (one row, nobody on it), fill that row instead of adding a second.
  const addPersonToJob = async (jk, name, s = '1') => {
    try {
      const groupTasks = view.filter((t) => (t.job || '—') === jk && (t.slot || '1') === s)
      const placeholder = groupTasks.length === 1 && !groupTasks[0].assignee ? groupTasks[0] : null
      if (placeholder) {
        await db.updateCrewTask({ ...placeholder, assignee: name })
      } else {
        const sort = tasks.length ? Math.max(...tasks.map((t) => t.sort || 0)) + 1 : 0
        await db.addCrewTask({ date, job: jk, assignee: name, course: activeCourse, status: 'todo', sort, slot: s })
      }
      // Greens mow: re-split the route across everyone now on the job.
      if (isGreensMow(jk)) await assignGreens(jk, s)
      warnCardsFor(name, jk)
      await reload()
    } catch (e) { console.error(e); setMsg({ type: 'err', text: taskErrorText(e) }) }
  }
  // Take a named person off a job (used by the crew checklist — unchecking).
  const removePersonFromJob = (jk, name, s = '1') => {
    const t = view.find((x) => (x.job || '—') === jk && (x.slot || '1') === s && x.assignee === name)
    if (t) remove(t.id)
  }
  // Move a person to this job — take them off every other job first, then add.
  const movePersonToJob = async (name, jk, s = '1') => {
    try {
      // Only move them off their OTHER job in the SAME round — their jobs in
      // other rounds (e.g. a 1st job when this is a 2nd job) stay put.
      const others = view.filter((t) => t.assignee === name && (t.slot || '1') === s && (t.job || '—') !== jk)
      for (const t of others) {
        await db.deleteCrewTask(t.id)
        if (isGreensMow(t.job)) await assignGreens(t.job, t.slot || '1') // re-split the job they left
      }
      await addPersonToJob(jk, name, s) // this reloads at the end
    } catch (e) { console.error(e); setMsg({ type: 'err', text: taskErrorText(e) }) }
  }
  // Edit the note on a whole job group (the note is shared across its people).
  // Whole-crew note — the same message shown to everyone on the job (group_note).
  const saveJobNote = async (jk, text, s = '1') => {
    const inGroup = view.filter((t) => (t.job || '—') === jk && (t.slot || '1') === s)
    setTasks((prev) => prev.map((t) => (inGroup.some((g) => g.id === t.id) ? { ...t, groupNote: text } : t)))
    try { await Promise.all(inGroup.map((t) => db.updateCrewTask({ ...t, groupNote: text }))) } catch (e) { console.error(e); reload() }
  }
  // Individual note for one person on the job (their own `notes` line).
  // Per-person equipment — optional; lets one crew member carry a specific
  // machine (e.g. Greensmower #3) without changing the rest of the job.
  const savePersonEquip = async (id, equip) => {
    const t = tasks.find((x) => x.id === id)
    if (!t) return
    setTasks((prev) => prev.map((x) => (x.id === id ? { ...x, equipment: equip } : x)))
    try { await db.updateCrewTask({ ...t, equipment: equip }) } catch (e) { console.error(e); reload() }
  }
  // Move a person up/down within their job (the ⌃/⌄ on each row). Reorders the
  // tasks in place and renumbers their sort so the order sticks after a reload.
  const movePerson = async (jk, s, idx, dir) => {
    const group = view.filter((t) => (t.job || '—') === jk && (t.slot || '1') === s && t.assignee)
    const j = idx + dir
    if (j < 0 || j >= group.length) return
    const arr = [...group]
    ;[arr[idx], arr[j]] = [arr[j], arr[idx]]
    const sortMap = Object.fromEntries(arr.map((t, i) => [t.id, i]))
    const groupIds = new Set(arr.map((t) => t.id))
    setTasks((prev) => {
      const byId = new Map(prev.map((x) => [x.id, (x.id in sortMap ? { ...x, sort: sortMap[x.id] } : x)]))
      const slots = []
      prev.forEach((x, i) => { if (groupIds.has(x.id)) slots.push(i) })
      const result = prev.map((x) => byId.get(x.id))
      slots.forEach((slotIdx, k) => { result[slotIdx] = byId.get(arr[k].id) })
      return result
    })
    try { await Promise.all(arr.map((t) => db.updateCrewTask({ ...t, sort: sortMap[t.id] }))) } catch (e) { console.error(e); reload() }
  }
  const savePersonNote = async (id, text) => {
    const t = tasks.find((x) => x.id === id)
    if (!t) return
    setTasks((prev) => prev.map((x) => (x.id === id ? { ...x, notes: text } : x)))
    try { await db.updateCrewTask({ ...t, notes: text }) } catch (e) { console.error(e); reload() }
  }
  // Attach / change the equipment on a whole job group (shared across its people).
  const saveJobEquip = async (jk, tools, s = '1') => {
    const inGroup = view.filter((t) => (t.job || '—') === jk && (t.slot || '1') === s)
    const eq = tools.join(', ')
    setTasks((prev) => prev.map((t) => (inGroup.some((g) => g.id === t.id) ? { ...t, equipment: eq } : t)))
    try { await Promise.all(inGroup.map((t) => db.updateCrewTask({ ...t, equipment: eq }))) } catch (e) { console.error(e); reload() }
  }
  // Remove a whole job group (of one round) for the day (only rows in view).
  const removeJobGroup = async (jk, s = '1') => {
    const ids = tasks.filter((t) => (t.job || '—') === jk && (t.slot || '1') === s && (!activeCourse || t.course === activeCourse || !t.course)).map((t) => t.id)
    setTasks((prev) => prev.filter((t) => !ids.includes(t.id)))
    try { await Promise.all(ids.map((id) => db.deleteCrewTask(id))) } catch (e) { console.error(e); reload() }
  }
  // §3 Change a job in place: rename every row of a job group, keeping the same
  // crew, equipment and notes. (New name → didEditRef so it gets translated.)
  const renameJobGroup = async (jk, s, newName) => {
    const name = (newName || '').trim()
    setRenaming(null)
    if (!name || name === jk) return
    const inGroup = tasks.filter((t) => (t.job || '—') === jk && (t.slot || '1') === s && (!activeCourse || t.course === activeCourse || !t.course))
    if (!inGroup.length) return
    didEditRef.current = true
    const ids = new Set(inGroup.map((t) => t.id))
    setTasks((prev) => prev.map((t) => (ids.has(t.id) ? { ...t, job: name } : t)))
    try { await Promise.all(inGroup.map((t) => db.updateCrewTask({ ...t, job: name }))); didEditRef.current = true; reload() } catch (e) { console.error(e); reload() }
  }

  // Course-scoped view: a course tab shows that course's jobs plus property-wide
  // (no-course) jobs; "All" shows everything.
  const view = activeCourse ? tasks.filter((t) => t.course === activeCourse || !t.course) : tasks
  // Anyone with time off on this date can't be picked for the board.
  const offSet = new Set(roster.filter((n) => isOffOn(timeoff, n, date)))
  const operators = roster.filter((n) => !offSet.has(n))

  // §6 warnings — flag a crew row (amber triangle, never blocks): on time off,
  // the same person on two jobs in a slot, or the same tool on two jobs in a slot.
  const slotToolMap = {}
  view.forEach((t) => { const s = t.slot || '1'; (t.equipment || '').split(',').map((x) => x.trim()).filter(Boolean).forEach((tool) => { const k = `${s}::${tool.toLowerCase()}`; (slotToolMap[k] = slotToolMap[k] || []).push({ name: t.assignee || '', job: t.job || '' }) }) })
  const slotShort = (s) => (slotLabel(s) || '').replace(' Jobs', '')
  const warnFor = (t) => {
    if (!t || !t.assignee) return ''
    if (isOffOn(timeoff, t.assignee, date)) return 'On time off today'
    const s = t.slot || '1'
    const dupe = view.find((x) => x.id !== t.id && x.assignee === t.assignee && (x.slot || '1') === s && (x.job || '') !== (t.job || ''))
    if (dupe) return `Also on ${dupe.job} (${slotShort(s)})`
    for (const tool of (t.equipment || '').split(',').map((x) => x.trim()).filter(Boolean)) {
      const other = (slotToolMap[`${s}::${tool.toLowerCase()}`] || []).find((e) => e.name && e.name !== t.assignee && e.job !== (t.job || ''))
      if (other) return `${tool} is also with ${other.name}`
    }
    return ''
  }
  const groupWarn = (arr) => { for (const t of arr) { const w = warnFor(t); if (w) return w } return '' }
  // Staff for the assignee picker: everyone's available on both courses, but the
  // selected course's home crew is listed first. (People off today are left out.)
  const orderedOps = [...operators].filter(pickable).sort((a, b) => (isBorrowedCrew(a) ? 1 : 0) - (isBorrowedCrew(b) ? 1 : 0) || operators.indexOf(a) - operators.indexOf(b))
  const isToday = date === localDateISO()
  // { name: "⚠" } for people missing a required card for a job (picker hint).
  const cardMeta = (job) => {
    const req = (jobCards && jobCards[job]) || []
    if (!req.length) return {}
    const out = {}
    operators.forEach((n) => { if (missingCardsFor(training, jobCards, n, job, date).length) out[n] = '⚠' })
    return out
  }

  const groups = {}
  view.forEach((t) => { const k = t.assignee || '__none'; (groups[k] = groups[k] || []).push(t) })
  const groupKeys = Object.keys(groups).sort((a, b) => (a === '__none' ? -1 : b === '__none' ? 1 : a.localeCompare(b)))

  // Group by job (default): everyone on the same job shares one bubble.
  // Group by job (default): everyone on the same job shares one bubble — split
  // into rounds (1st/2nd/3rd) so the day's later jobs are their own sections.
  const bySlot = {}
  view.forEach((t) => { const s = t.slot || '1'; const k = t.job || '—'; (bySlot[s] = bySlot[s] || {}); (bySlot[s][k] = bySlot[s][k] || []).push(t) })
  const slotsPresent = SLOTS.map(([k]) => k).filter((k) => bySlot[k] && Object.keys(bySlot[k]).length)
  // Everyone already on any job today — used to grey them in the crew checklist
  // so you can see who's spoken for (they're still selectable).
  // Who's already on a job in a given round — 2nd/3rd jobs release people from
  // their earlier rounds, so only the same round counts as "busy" here.
  const assignedInSlot = (s) => [...new Set(view.filter((t) => t.assignee && (t.slot || '1') === s).map((t) => t.assignee))]

  // ── Crew view (one card per person) ──────────────────────────────────────
  // Amber "⚠ also on <name>" when the same tool is on two people in the same
  // round on the same day.
  const conflictFor = (t) => {
    if (!t.assignee) return []
    const tools = (t.equipment || '').split(',').map((s) => s.trim()).filter(Boolean)
    if (!tools.length) return []
    const others = new Set()
    view.forEach((o) => {
      if (o.id === t.id || !o.assignee || o.assignee === t.assignee) return
      if ((o.slot || '1') !== (t.slot || '1')) return
      const ot = (o.equipment || '').split(',').map((s) => s.trim()).filter(Boolean)
      if (tools.some((x) => ot.includes(x))) others.add(o.assignee)
    })
    return [...others]
  }
  const slotRank = (s) => SLOTS.findIndex(([k]) => k === String(s || '1'))
  const byPerson = {}
  view.forEach((t) => { if (t.assignee) (byPerson[t.assignee] = byPerson[t.assignee] || []).push(t) })
  Object.values(byPerson).forEach((list) => list.sort((a, b) => slotRank(a.slot) - slotRank(b.slot) || (a.sort || 0) - (b.sort || 0)))
  const workingNames = Object.keys(byPerson).sort((a, b) => a.localeCompare(b))
  const unassigned = view.filter((t) => !t.assignee).sort((a, b) => slotRank(a.slot) - slotRank(b.slot) || (a.sort || 0) - (b.sort || 0))
  // People on the roster with nothing today — scoped to the selected course's
  // home crew when a course is active, so the list stays relevant. People with
  // time off are kept out of this list and shown separately as "Off today".
  const idleNames = roster.filter((n) => !byPerson[n] && !offSet.has(n) && pickable(n)).sort((a, b) => (isBorrowedCrew(a) ? 1 : 0) - (isBorrowedCrew(b) ? 1 : 0) || a.localeCompare(b))
  const offNames = roster.filter((n) => offSet.has(n) && !byPerson[n]).sort((a, b) => a.localeCompare(b))
  // Who is free to take a job in a given round (not already on one that round,
  // not off) — powers the right-rail "Not assigned" tabs (1st jobs / 2nd jobs).
  const freeForSlot = (s) => { const busyNames = new Set(assignedInSlot(s)); return roster.filter((n) => pickable(n) && !offSet.has(n) && !busyNames.has(n)).sort((a, b) => (isBorrowedCrew(a) ? 1 : 0) - (isBorrowedCrew(b) ? 1 : 0) || a.localeCompare(b)) }

  return (
    <div className="bg-white rounded-2xl border border-black/5 shadow-sm p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-2 mb-4">
        {hasCourses && (
          <div className="inline-flex rounded-full p-0.5 shrink-0" style={{ backgroundColor: '#EEF2F0' }}>
            {courseNames.map((c) => (
              <button key={c} onClick={() => setCourse(c)} className="font-body text-[13px] font-bold px-3.5 py-1.5 rounded-full whitespace-nowrap transition" style={activeCourse === c ? { backgroundColor: 'var(--accent)', color: 'white' } : { color: '#64748B' }}>{c}</button>
            ))}
          </div>
        )}
        <div className="inline-flex items-center rounded-full shrink-0" style={{ border: '1px solid var(--border)', backgroundColor: 'white' }}>
          <button onClick={() => setDate(shiftDate(date, -1))} className="w-9 h-9 rounded-full flex items-center justify-center text-slate-500" aria-label="Previous day"><ChevronRight size={17} style={{ transform: 'rotate(180deg)' }} /></button>
          <label className="relative cursor-pointer px-1.5 text-center whitespace-nowrap" title="Tap to jump to any date">
            <input type="date" value={date} onChange={(e) => { if (e.target.value) setDate(e.target.value) }} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" aria-label="Jump to a date" />
            <span className="font-body text-[13px] font-bold" style={{ color: 'var(--text)' }}>{prettyDay(date)}</span>
          </label>
          <button onClick={() => setDate(shiftDate(date, 1))} className="w-9 h-9 rounded-full flex items-center justify-center text-slate-500" aria-label="Next day"><ChevronRight size={17} /></button>
        </div>
        {(view.length > 0 || manage) && (
          <div className="inline-flex rounded-full p-0.5 shrink-0" style={{ backgroundColor: '#EEF2F0' }}>
            {[['job', 'Jobs', LayoutGrid], ['person', 'Crew', Users]].map(([k, l, Icon]) => (
              <button key={k} onClick={() => { setGroupBy(k); setPicked(null) }} className="font-body text-[13px] font-bold px-3.5 py-1.5 rounded-full transition flex items-center gap-1.5" style={groupBy === k ? { backgroundColor: 'var(--accent)', color: 'white' } : { color: '#64748B' }}><Icon size={14} /> {l}</button>
            ))}
          </div>
        )}
        {manage && hasCourses && otherCourse && (
          <button onClick={() => setBorrow((v) => !v)} className="font-body text-[12px] font-bold px-3 py-2 rounded-full flex items-center gap-1.5 shrink-0" style={borrow ? { backgroundColor: '#FBF3DD', color: '#8A5A12', border: '1px solid #EBD9A8' } : { backgroundColor: 'white', color: FOREST, border: `1px solid ${HAIR}` }} title={borrow ? `Showing ${otherCourse} crew too` : `Also show ${otherCourse} crew in the pickers`}>
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: (courses.find((c) => c.name === otherCourse) || {}).color || '#94A3B8' }} />
            {borrow ? `Showing ${otherCourse}` : `Borrow from ${otherCourse}`}
          </button>
        )}
        <div className="flex items-center gap-2 ml-auto shrink-0">
          {!isToday && <button onClick={() => setDate(localDateISO())} className="font-body text-[12px] font-bold px-3 py-2 rounded-full text-white" style={{ backgroundColor: FERN }}>Today</button>}
          {manage && (
            <div className="relative">
              <button onClick={() => setCopyMenu((v) => !v)} disabled={busy} className="font-body text-[12px] font-bold px-3 py-2 rounded-full disabled:opacity-40 inline-flex items-center gap-1" style={{ backgroundColor: 'white', color: FOREST, border: `1px solid ${HAIR}` }} title="Copy another day's board onto this one">Copy board<ChevronDown size={13} /></button>
              {copyMenu && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setCopyMenu(false)} />
                  <div className="absolute z-30 right-0 top-full mt-1 w-56 bg-white rounded-xl shadow-lg border border-slate-200 py-1">
                    <button onClick={() => chooseCopySource(addDaysISO(date, -1))} className="w-full text-left px-3 py-2.5 text-sm font-body hover:bg-slate-50">Copy from yesterday</button>
                    <button onClick={() => chooseCopySource(lastMondayBefore(date))} className="w-full text-left px-3 py-2.5 text-sm font-body hover:bg-slate-50">Copy from last Monday</button>
                    <div className="px-3 py-2 border-t border-slate-100">
                      <div className="text-[11px] text-slate-400 mb-1">Copy from a date</div>
                      <input type="date" onChange={(e) => { if (e.target.value) chooseCopySource(e.target.value) }} className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-base font-body" />
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
          {manage && undoStack.length > 0 && <button onClick={undo} disabled={busy || !undoStack.length} className="font-body text-[12px] font-bold px-3 py-2 rounded-full disabled:opacity-40" style={{ backgroundColor: 'white', color: FOREST, border: `1px solid ${HAIR}` }} title="Undo (Ctrl/Cmd+Z)">Undo</button>}
          {manage && redoStack.length > 0 && <button onClick={redo} disabled={busy || !redoStack.length} className="font-body text-[12px] font-bold px-3 py-2 rounded-full disabled:opacity-40" style={{ backgroundColor: 'white', color: FOREST, border: `1px solid ${HAIR}` }} title="Redo (Shift+Ctrl/Cmd+Z)">Redo</button>}
          {manage && <button onClick={printBoard} className="font-body text-[12px] font-bold px-3 py-2 rounded-full flex items-center gap-1.5" style={{ backgroundColor: 'white', color: FOREST, border: `1px solid ${HAIR}` }} title="Print the day's board — or save as PDF"><Printer size={12} /> PDF</button>}
        </div>
      </div>

      {copyPrompt && (
        <div className="rounded-xl px-3 py-2.5 mb-4 font-body text-[13px] flex items-center gap-2 flex-wrap" style={{ backgroundColor: '#FEF3C7', color: '#92660D', border: '1px solid #FADF9B' }}>
          <span className="flex-1 min-w-0">This day already has {jobsInView()} job{jobsInView() !== 1 ? 's' : ''}. Copy {prettyDay(copyPrompt.src)} on top?</span>
          <button onClick={() => copyBoardFrom(copyPrompt.src, 'replace')} className="font-bold px-3 py-1.5 rounded-full text-white shrink-0" style={{ backgroundColor: FOREST }}>Replace</button>
          <button onClick={() => copyBoardFrom(copyPrompt.src, 'add')} className="font-bold px-3 py-1.5 rounded-full shrink-0" style={{ backgroundColor: 'white', color: FOREST, border: `1px solid ${HAIR}` }}>Add to them</button>
          <button onClick={() => setCopyPrompt(null)} className="font-bold px-3 py-1.5 rounded-full shrink-0 text-slate-500">Cancel</button>
        </div>
      )}

      {manage && groupBy === 'person' && (
        <div className="bg-white rounded-2xl border border-black/5 p-2.5 shadow-sm mb-4 flex items-center gap-2">
          <BarChart3 size={14} className="shrink-0 text-slate-400" />
          <input value={msgDraft} onChange={(e) => setMsgDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && onSaveMessage) onSaveMessage(msgDraft.trim()) }} placeholder="Shop message shown on the TV board (e.g. Please clean out carts)…" className="flex-1 min-w-0 border-0 text-sm font-body focus:outline-none" />
          {msgDraft.trim() !== boardMessage && <button onClick={() => onSaveMessage && onSaveMessage(msgDraft.trim())} className="font-body text-[11px] font-bold px-2.5 py-1.5 rounded-lg text-white shrink-0" style={{ backgroundColor: FOREST }}>Save</button>}
          {boardMessage && msgDraft.trim() === boardMessage && <button onClick={() => onSaveMessage && onSaveMessage('')} className="font-body text-[11px] font-bold px-2 py-1.5 rounded-lg shrink-0 text-slate-400">Clear</button>}
        </div>
      )}

      {msg &&<div className="rounded-xl px-3 py-2 mb-3 font-body text-[12px] font-semibold flex items-center gap-2" style={msg.type === 'ok' ? { backgroundColor: '#E8F3EC', color: FERN } : msg.type === 'warn' ? { backgroundColor: '#FEF3C7', color: '#92660D' } : { backgroundColor: '#FEE2E2', color: '#B91C1C' }}><span className="flex-1">{msg.text}</span><button onClick={() => setMsg(null)} className="opacity-60 hover:opacity-100 shrink-0" aria-label="Dismiss"><X size={13} /></button></div>}

      {loading ? (
        <div className="pt-10 flex justify-center"><Loader2 className="animate-spin text-slate-300" size={26} /></div>
      ) : (!manage && view.length === 0) ? (
        <div className="bg-white rounded-2xl border border-black/5 p-10 text-center text-slate-400 font-body text-sm">
          No jobs posted for this day yet.
        </div>
      ) : (groupBy === 'person') ? (
        <div className="space-y-3">
          {/* Unassigned pool — jobs with no one on them yet. Tap one, then tap a
              person (or drag it onto their card) to put them on it. */}
          {unassigned.length > 0 && (
            <div className="rounded-2xl border p-3" style={{ borderColor: '#FBE6C6', backgroundColor: '#FFFBF2' }}>
              <div className="flex items-center gap-2 mb-2">
                <AlertTriangle size={14} style={{ color: '#B07A16' }} />
                <p className="font-body text-[12px] font-bold" style={{ color: '#8A5A12' }}>Unassigned · {unassigned.length}</p>
                {picked && <span className="font-body text-[10px] font-semibold ml-auto" style={{ color: '#8A5A12' }}>Tap a person to put them on it</span>}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {unassigned.map((t) => {
                  const on = picked === t.id
                  const tools = (t.equipment || '').split(',').map((s) => s.trim()).filter(Boolean)
                  return (
                    <button key={t.id} draggable={manage} onDragStart={(e) => { e.dataTransfer.setData('text/plain', t.id); setPicked(t.id) }} onDragEnd={() => setPicked(null)}
                      onClick={() => manage && setPicked(on ? null : t.id)} disabled={!manage}
                      className="text-left rounded-xl px-2.5 py-1.5 font-body transition" style={on ? { backgroundColor: FOREST, color: 'white', boxShadow: '0 0 0 2px rgba(22,41,31,0.25)' } : { backgroundColor: 'white', color: '#334155', border: '1px solid #EADFC6' }}>
                      <span className="text-[12px] font-bold">{slotLabel(t.slot || '1').replace(' Jobs', '')} · {t.job}</span>
                      {tools.length > 0 && <span className="text-[10px] opacity-70"> · {tools.join(', ')}</span>}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {workingNames.length === 0 && unassigned.length === 0 ? (
            <div className="bg-white rounded-2xl border border-black/5 p-10 text-center text-slate-400 font-body text-sm">
              No one on the board for this day yet.{manage ? ' Add jobs in the Jobs view.' : ''}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {workingNames.map((name) => {
                const list = byPerson[name]
                const color = personColor(crew, name)
                const lang = crew[name]?.lang
                const isDrop = manage && !!picked
                return (
                  <div key={name} onDragOver={(e) => { if (manage) e.preventDefault() }} onDrop={(e) => { if (!manage) return; e.preventDefault(); const id = e.dataTransfer.getData('text/plain') || picked; if (id) assignTaskTo(id, name) }}
                    onClick={() => { if (manage && picked) assignTaskTo(picked, name) }}
                    className="bg-white rounded-2xl border shadow-sm overflow-hidden transition" style={{ borderColor: isDrop ? FOREST : 'rgba(0,0,0,0.06)', borderLeft: `5px solid ${color}`, cursor: isDrop ? 'pointer' : 'default', boxShadow: isDrop ? '0 0 0 2px rgba(22,41,31,0.12)' : undefined }}>
                    <div className="flex items-center gap-2 px-3 py-2.5" style={{ borderBottom: '1px solid #F1F4F2' }}>
                      <span className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-white font-body text-[12px] font-bold" style={{ backgroundColor: color }}>{(name || '?').trim().charAt(0).toUpperCase()}</span>
                      <p className="font-body font-bold text-sm text-slate-900 truncate">{name}</p>
                      {hasCourses && crew[name]?.course && <span className="font-body text-[9px] font-bold px-1.5 py-0.5 rounded-full shrink-0" style={{ backgroundColor: '#EEF4FF', color: '#3B5BA5' }}>{crew[name].course}</span>}
                      {lang && lang !== 'en' && <span className="font-body text-[9px] font-bold px-1.5 py-0.5 rounded-full shrink-0" style={{ backgroundColor: '#F1F5F3', color: '#57756A' }}>{(CREW_LANGS.find(([c]) => c === lang) || [])[1] || lang}</span>}
                      <span className="font-body text-[11px] font-semibold text-slate-400 ml-auto shrink-0">· {list.length} job{list.length !== 1 ? 's' : ''}</span>
                    </div>
                    <div>
                      {list.map((t, i) => {
                        const tools = (t.equipment || '').split(',').map((s) => s.trim()).filter(Boolean)
                        const jobText = txGet(tx, lang, t.job) || t.job
                        const clash = conflictFor(t)
                        return (
                          <div key={t.id} className="flex items-start gap-2 px-3 py-2" style={{ borderTop: i > 0 ? '1px solid #F4F6F4' : 'none' }}>
                            <span className="font-body text-[9px] font-extrabold uppercase tracking-wide px-1.5 py-0.5 rounded shrink-0 mt-0.5" style={{ backgroundColor: '#EEF2F0', color: '#64748B' }}>{slotLabel(t.slot || '1').replace(' Jobs', '')}</span>
                            <div className="min-w-0 flex-1">
                              <p className="font-body text-[13px] font-semibold text-slate-800">{jobText}</p>
                              {jobText !== t.job && <p className="font-body text-[10px] text-slate-400 italic">{t.job}</p>}
                              {t.notes && <p className="font-body text-[12px] font-semibold mt-0.5" style={{ color: FERN }}>{t.notes}</p>}
                              {tools.length > 0 && (
                                <div className="flex flex-wrap gap-1 mt-1">
                                  {tools.map((tool, j) => <span key={j} className="font-body text-[10px] px-1.5 py-0.5 rounded-full" style={{ backgroundColor: '#F1F5F3', color: '#57756A' }}>{txGet(tx, lang, tool) || tool}</span>)}
                                </div>
                              )}
                              {clash.length > 0 && <p className="font-body text-[10px] font-bold mt-1" style={{ color: '#B45309' }}>⚠ also on {clash.join(', ')}</p>}
                            </div>
                            {manage && <button onClick={(e) => { e.stopPropagation(); remove(t.id) }} className="text-slate-300 hover:text-red-500 transition shrink-0 mt-0.5" aria-label="Remove"><Trash2 size={14} /></button>}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {/* Not assigned yet — roster people with nothing today. Quick assign:
              tap a job's target button, then tap people here to add them to it. */}
          {idleNames.length > 0 && (
            <div className="bg-white rounded-2xl border border-black/5 shadow-sm overflow-hidden" style={quickTarget ? { boxShadow: `0 0 0 2px ${FOREST}` } : undefined}>
              <button onClick={() => setIdleOpen((o) => !o)} className="w-full flex items-center gap-2 px-3 py-2.5 text-left">
                <User size={14} className="text-slate-400" />
                <span className="font-body text-[12px] font-bold text-slate-500">Not assigned yet · {idleNames.length}</span>
                {quickTarget && <span className="font-body text-[11px] font-bold ml-2 truncate" style={{ color: FOREST }}>Tap a person → {quickTarget.split('::').slice(1).join('::')}</span>}
                <ChevronRight size={16} className="text-slate-400 ml-auto transition-transform" style={{ transform: idleOpen ? 'rotate(90deg)' : 'none' }} />
              </button>
              {idleOpen && (
                <div className="px-3 pb-3 flex flex-wrap gap-1.5">
                  {quickTarget && <span className="w-full font-body text-[11px] text-slate-400 -mt-1 mb-0.5">Tap a name to add them to the highlighted job. Tap the target button again to stop.</span>}
                  {idleNames.map((n) => {
                    const active = manage && (!!picked || !!quickTarget)
                    const addToTarget = () => { const parts = quickTarget.split('::'); addPersonToJob(parts.slice(1).join('::'), n, parts[0]) }
                    return (
                      <button key={n} draggable={manage} onDragStart={(e) => { if (manage) e.dataTransfer.setData('person', n) }} onDragOver={(e) => { if (manage) e.preventDefault() }} onDrop={(e) => { if (!manage) return; e.preventDefault(); const id = e.dataTransfer.getData('text/plain') || picked; if (id) assignTaskTo(id, n) }} onClick={() => { if (!manage) return; if (quickTarget) addToTarget(); else if (picked) assignTaskTo(picked, n) }}
                        disabled={!active} className="font-body text-[12px] font-semibold px-2.5 py-1.5 rounded-full transition" style={active ? { backgroundColor: '#EAF2EC', color: FOREST, border: `1px dashed ${FERN}`, cursor: 'pointer' } : { backgroundColor: '#F6F7F6', color: '#64748B' }}>
                        <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full" style={{ backgroundColor: courseColorFor(n) }} />{n}{isBorrowedCrew(n) && <span className="text-[9px] font-bold px-1 py-0.5 rounded" style={{ backgroundColor: '#FBF3DD', color: '#8A5A12' }}>{crew[n].course}</span>}</span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {/* Off today — roster people with time off; not selectable */}
          {offNames.length > 0 && (
            <div className="rounded-2xl border shadow-sm overflow-hidden" style={{ borderColor: '#E5E7EB', backgroundColor: '#FAFAFA' }}>
              <div className="flex items-center gap-2 px-3 py-2.5">
                <Calendar size={14} className="text-slate-400" />
                <span className="font-body text-[12px] font-bold text-slate-400">Off today · {offNames.length}</span>
              </div>
              <div className="px-3 pb-3 flex flex-wrap gap-1.5">
                {offNames.map((n) => (
                  <span key={n} className="font-body text-[12px] font-semibold px-2.5 py-1.5 rounded-full text-slate-400 line-through" style={{ backgroundColor: '#F1F2F4' }}>{n}</span>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (() => {
        // Which rounds to show: managers always get 1st (with an inline add
        // slot), then each next round appears once the one before has a job —
        // 2nd after 1st, 3rd after 2nd, 4th after 3rd — so later rounds reveal
        // themselves instead of needing a round picker.
        const hasRound = (x) => bySlot[x] && Object.keys(bySlot[x]).length > 0
        let roundsToShow = manage ? ['1', ...(hasRound('1') ? ['2'] : []), ...(hasRound('2') ? ['3'] : []), ...(hasRound('3') ? ['4'] : [])] : [...slotsPresent]
        ;['2', '3', '4'].forEach((x) => { if (hasRound(x) && !roundsToShow.includes(x)) roundsToShow.push(x) })
        roundsToShow = [...new Set(roundsToShow)].sort()
        return (
        <>
        <div className="lg:flex lg:gap-4 lg:items-start">
          <div className="flex-1 min-w-0 space-y-5">
          {roundsToShow.map((s) => {
          const sGroups = bySlot[s] || {}
          const sKeys = Object.keys(sGroups).sort((a, b) => sGroups[b].length - sGroups[a].length || a.localeCompare(b))
          const jobCount = Object.keys(sGroups).length
          const crewCount = Object.values(sGroups).reduce((n, g) => n + g.filter((t) => t.assignee).length, 0)
          return (
          <div key={s}>
          {/* Round header — a light "1st jobs" section row with crew-colour legend */}
          <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border)' }}>
            <span className="font-body text-[11px] font-extrabold inline-flex items-center justify-center rounded-full shrink-0" style={{ width: 20, height: 20, backgroundColor: 'var(--accent)', color: '#fff' }}>{s}</span>
            <span className="font-body text-[13px] font-bold" style={{ color: 'var(--text)' }}>{slotLabel(s)}</span>
            <span className="font-body text-[11px] font-semibold truncate" style={{ color: 'var(--muted)' }}>· {jobCount} job{jobCount !== 1 ? 's' : ''} · {crewCount} on · {s === '1' ? 'Morning' : s === '2' ? 'Afternoon' : 'Later'}</span>
            {hasCourses && (
              <span className="ml-auto hidden sm:flex items-center gap-3 shrink-0">
                {courses.map((c) => (
                  <span key={c.name} className="inline-flex items-center gap-1.5 font-body text-[11px] font-semibold" style={{ color: 'var(--muted)' }}>
                    <span style={{ width: 4, height: 13, borderRadius: 2, backgroundColor: c.color || '#94A3B8', display: 'inline-block' }} />{c.name.replace(' Course', '')} crew
                  </span>
                ))}
              </span>
            )}
          </div>
          <div className="mt-2 space-y-2">
          {sKeys.map((jk, jobIdx) => {
            const gk = `${s}::${jk}`
            const list = sGroups[jk]
            const langs = [...new Set(list.map((t) => crew[t.assignee]?.lang).filter((l) => l && l !== 'en'))]
            const open = !!openJobs[gk] // the edit drawer (add crew, notes, equipment); crew rows stay visible either way
            const alreadyOn = list.map((t) => t.assignee).filter(Boolean)
            const groupTools = [...new Set(list.flatMap((t) => (t.equipment || '').split(',').map((x) => x.trim()).filter(Boolean)))]
            const groupNoteVal = (list.find((t) => (t.groupNote || '').trim()) || {}).groupNote || ''
            const cutDir = (() => { const cn = list[0]?.course || activeCourse || ''; return directionForJob(settings.courseInfo || {}, cn, jk, date) })()
            return (
              <div key={gk} className="flex gap-2 items-start">
                {/* Number margin, outside the card */}
                <div className="shrink-0 w-5 flex justify-center pt-3"><span className="font-body text-[15px] font-extrabold tabular-nums" style={{ color: '#CBD5E1' }}>{jobIdx + 1}</span></div>
                <div className="flex-1 min-w-0 bg-white rounded-xl px-2.5 py-2" style={{ border: '1px solid var(--border)', boxShadow: quickTarget === gk ? '0 0 0 2px var(--accent)' : undefined }}
                  onDragOver={(e) => { if (manage && e.dataTransfer.types.includes('person')) e.preventDefault() }}
                  onDrop={(e) => { if (!manage) return; const nm = e.dataTransfer.getData('person'); if (nm && !list.some((t) => t.assignee === nm)) { e.preventDefault(); addPersonToJob(jk, nm, s) } }}>
                  {/* Job header — click the name to change the job */}
                  <div className="flex items-center gap-1.5">
                    {renaming === gk ? (
                      <div className="flex-1 min-w-0"><SearchSelect value={jk} options={jobTypes.map((j) => ({ value: j, label: j }))} onPick={(v) => renameJobGroup(jk, s, v)} placeholder="Change job…" sort={false} /></div>
                    ) : (<>
                      {manage ? (
                        <button onClick={() => setRenaming(gk)} className="font-body font-bold text-[15px] truncate text-left" style={{ color: 'var(--text)' }} title="Click to change this job (keeps the crew)">{jk}</button>
                      ) : (
                        <span className="font-body font-bold text-[15px] truncate" style={{ color: 'var(--text)' }}>{jk}</span>
                      )}
                      <button onClick={() => { if (manage) setCollapsed((p) => ({ ...p, [gk]: !p[gk] })) }} disabled={!manage} className="inline-flex items-center gap-1 font-body text-[12px] font-bold px-2.5 py-1 rounded-full shrink-0 transition" style={{ backgroundColor: 'var(--active)', color: 'var(--accent)' }} title={manage ? (collapsed[gk] ? 'Show crew' : 'Hide crew') : undefined}>
                        {alreadyOn.length}<span className="hidden sm:inline"> {alreadyOn.length === 1 ? 'person' : 'people'}</span>
                        {manage && <ChevronDown size={13} style={{ transform: collapsed[gk] ? 'none' : 'rotate(180deg)', transition: 'transform .15s' }} />}
                      </button>
                    </>)}
                    {groupWarn(list) && renaming !== gk && <span title={groupWarn(list)} className="shrink-0" aria-label={groupWarn(list)}><AlertTriangle size={15} style={{ color: '#D97706' }} /></span>}
                    {manage && (
                      <span className="ml-auto flex items-center shrink-0">
                        {renaming === gk ? (
                          <button onClick={() => setRenaming(null)} className="w-9 h-9 rounded-full flex items-center justify-center text-slate-400" aria-label="Cancel change"><X size={18} /></button>
                        ) : (<>
                          <button onClick={() => { setQuickTarget((cur) => (cur === gk ? null : gk)); setRailSlot(s); setIdleOpen(true) }} className="w-9 h-9 rounded-full flex items-center justify-center active:bg-slate-100 transition" style={quickTarget === gk ? { backgroundColor: 'var(--accent)', color: 'white' } : { color: '#64748B' }} aria-label="Quick assign" title="Quick assign — tap people in Not assigned to add them here"><Target size={17} /></button>
                          <button onClick={() => removeJobGroup(jk, s)} className="w-9 h-9 rounded-full flex items-center justify-center text-slate-300 hover:text-red-500 active:bg-slate-100 transition" aria-label="Remove job" title="Remove job"><Trash2 size={16} /></button>
                          <button onClick={() => setCollapsed((p) => ({ ...p, [gk]: !p[gk] }))} className="w-9 h-9 rounded-full flex items-center justify-center text-slate-400 active:bg-slate-100 transition" aria-label={collapsed[gk] ? 'Expand' : 'Collapse'} title={collapsed[gk] ? 'Expand' : 'Collapse'}><ChevronUp size={18} style={{ transform: collapsed[gk] ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }} /></button>
                        </>)}
                      </span>
                    )}
                  </div>
                  {collapsed[gk] ? (
                    <p className="mt-1 font-body text-[12px] text-slate-400 truncate">{alreadyOn.length ? alreadyOn.join(', ') : 'No one on this job yet.'}</p>
                  ) : manage ? (
                    /* Manager view — the crew edits inline, right on each row */
                    <div className="mt-2 space-y-1.5">
                      <datalist id={`equip-${gk}`}>{equipment.map((eq) => <option key={eq} value={eq} />)}</datalist>
                      <input key={`${gk}:gn:${groupNoteVal}`} defaultValue={groupNoteVal} onBlur={(e) => { const v = e.target.value.trim(); if (v !== groupNoteVal) saveJobNote(jk, v, s) }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} placeholder="Note for the whole crew (optional)…" className="w-full border border-slate-200 rounded-lg px-2.5 py-2 text-base font-body" />
                      {list.filter((t) => t.assignee).map((t, idx, arr) => (
                        <div key={t.id} className="flex flex-wrap sm:flex-nowrap items-center gap-2 rounded-lg px-2 py-1.5" style={{ border: '1px solid var(--border)', borderLeft: `3px solid ${courseColorFor(t.assignee)}` }}>
                          <span className="font-body text-[11px] font-bold tabular-nums text-slate-400 w-3 shrink-0 text-center">{idx + 1}</span>
                          <span className="font-body text-[13px] font-semibold truncate shrink-0" style={{ color: 'var(--text)', minWidth: 72, maxWidth: 150 }}>{t.assignee}</span>
                          {isBorrowedCrew(t.assignee) && <span className="shrink-0 font-bold text-[8px] px-1 py-0.5 rounded" style={{ backgroundColor: '#FBF3DD', color: '#8A5A12' }}>{crew[t.assignee].course}</span>}
                          <input list={`equip-${gk}`} key={`${t.id}:eq:${t.equipment}`} defaultValue={t.equipment} onBlur={(e) => { const v = e.target.value.trim(); if (v !== (t.equipment || '')) savePersonEquip(t.id, v) }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} placeholder="Mower / tool…" className="w-full sm:w-32 shrink-0 border border-slate-200 rounded-lg px-2 py-1.5 text-base font-body" />
                          <input key={`${t.id}:in:${t.notes}`} defaultValue={t.notes} onBlur={(e) => { const v = e.target.value.trim(); if (v !== (t.notes || '')) savePersonNote(t.id, v) }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} placeholder="Holes / note…" className="flex-1 min-w-[90px] border border-slate-200 rounded-lg px-2 py-1.5 text-base font-body" />
                          {warnFor(t) && <span title={warnFor(t)} className="shrink-0" aria-label={warnFor(t)}><AlertTriangle size={14} style={{ color: '#D97706' }} /></span>}
                          <span className="flex flex-col shrink-0 -my-0.5">
                            <button onClick={() => movePerson(jk, s, idx, -1)} disabled={idx === 0} className="h-4 w-6 flex items-center justify-center text-slate-300 hover:text-slate-600 disabled:opacity-20" aria-label="Move up"><ChevronUp size={14} /></button>
                            <button onClick={() => movePerson(jk, s, idx, 1)} disabled={idx === arr.length - 1} className="h-4 w-6 flex items-center justify-center text-slate-300 hover:text-slate-600 disabled:opacity-20" aria-label="Move down"><ChevronDown size={14} /></button>
                          </span>
                          <button onClick={() => remove(t.id)} className="w-8 h-8 flex items-center justify-center text-slate-300 hover:text-red-500 active:bg-slate-100 rounded-full transition shrink-0" aria-label="Remove"><X size={16} /></button>
                        </div>
                      ))}
                      <MultiSelect selected={alreadyOn} options={orderedOps} onToggle={(name) => {
                        if (alreadyOn.includes(name)) { removePersonFromJob(jk, name, s); return }
                        const others = [...new Set(view.filter((t) => t.assignee === name && (t.slot || '1') === s).map((t) => t.job).filter(Boolean))]
                        if (others.length) { setConfirmAssign({ name, jk, s, others }); return }
                        addPersonToJob(jk, name, s)
                      }} hideChips dimmed={assignedInSlot(s)} dimmedLabel={`on ${slotLabel(s).replace(' Jobs', '').toLowerCase()}`} meta={{ ...rotMeta(jk), ...cardMeta(jk) }} placeholder="Add crew…" />
                    </div>
                  ) : (<>
                  {/* Crew-facing read view */}
                  {langs.map((l) => <p key={l} className="font-body text-[11px] text-slate-400 italic mt-0.5">{txGet(tx, l, jk) || jk} <span className="not-italic">· {(CREW_LANGS.find(([c]) => c === l) || [])[1] || l}</span></p>)}
                  {cutDir && (
                    <div className="flex items-center gap-2 mt-1.5 rounded-lg" style={{ backgroundColor: '#F1F7F2', border: '1px solid #D9E7DD', padding: '6px 8px' }}>
                      <MowFlat step={cutDir.step} size={68} />
                      <div><p className="font-body text-[10px] uppercase tracking-wide font-bold" style={{ color: FERN }}>Direction of cut</p><p className="font-body text-[13px] font-bold" style={{ color: FOREST }}>{stepLabel(cutDir.step)}</p></div>
                    </div>
                  )}
                  {groupTools.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {groupTools.map((tool) => (<span key={tool} className="font-body text-[10px] font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1" style={{ backgroundColor: '#F1F5F3', color: '#57756A' }}>{txGet(tx, langs[0], tool) || tool}</span>))}
                    </div>
                  )}
                  {groupNoteVal && (
                    <div className="flex items-start gap-1.5 mt-1.5 rounded-lg" style={{ backgroundColor: '#FFFBEB', border: '1px solid #FDE9C8', padding: '5px 8px' }}>
                      <Info size={12} style={{ color: '#B07A16' }} className="shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <p className="font-body text-[11px]" style={{ color: '#8A5A12' }}>{groupNoteVal}</p>
                        {langs.map((l) => txGet(tx, l, groupNoteVal)).filter((v) => v && v !== groupNoteVal).map((v, i) => <p key={i} className="font-body text-[11px] italic" style={{ color: '#A98547' }}>{v}</p>)}
                      </div>
                    </div>
                  )}
                  <div className="mt-1.5 space-y-1">
                    {list.map((t) => {
                      const tools = (t.equipment || '').split(',').map((x) => x.trim()).filter(Boolean)
                      const lang = crew[t.assignee]?.lang
                      return (
                        <div key={t.id} className="flex items-center gap-2 rounded-lg" style={{ borderLeft: `3px solid ${t.assignee ? courseColorFor(t.assignee) : FERN}`, backgroundColor: 'var(--surface-2)', paddingLeft: 9, paddingRight: 8, paddingTop: 7, paddingBottom: 7 }}>
                          <span className="font-body text-[14px] font-semibold truncate" style={{ color: 'var(--text)' }}>{t.assignee || 'Unassigned'}</span>
                          {isBorrowedCrew(t.assignee) && <span className="shrink-0 font-bold text-[8px] px-1 py-0.5 rounded" style={{ backgroundColor: '#FBF3DD', color: '#8A5A12' }}>{crew[t.assignee].course}</span>}
                          <span className="ml-auto flex items-center gap-2 shrink-0">
                            {tools.length > 0 && <span className="font-body text-[11px] font-semibold px-2 py-0.5 rounded-full truncate max-w-[120px]" style={{ backgroundColor: '#EEF2F0', color: '#57756A' }}>{tools.map((tool) => txGet(tx, lang, tool) || tool).join(', ')}</span>}
                            {t.notes && <span className="font-body text-[12px] text-slate-400 truncate max-w-[130px]">{t.notes}</span>}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                  </>)}
                </div>
              </div>
            )
          })}
          {manage && <div className="flex gap-2 items-start"><div className="shrink-0 w-5" /><div className="flex-1 min-w-0"><AddJobRow options={jobTypes} groups={jobGroups} recent={recentJobsForAdd} onAdd={(name) => quickAddJob(name, s)} placeholder={`Add a job to ${slotLabel(s).toLowerCase()}…`} /></div></div>}
          </div>
          </div>
          )
          })}
          </div>
          {manage && (
            <aside className="lg:w-[300px] shrink-0 space-y-3 mt-4 lg:mt-0">
              {/* Not assigned — per-round, with a 1st/2nd jobs toggle */}
              <div ref={railRef} className="bg-white rounded-2xl border shadow-sm overflow-hidden" style={{ borderColor: quickTarget ? 'var(--accent)' : 'var(--border)', boxShadow: quickTarget ? '0 0 0 2px var(--accent)' : undefined }}>
                <div className="px-3 pt-3">
                  <p className="font-body text-[13px] font-bold mb-2" style={{ color: 'var(--text)' }}>Not assigned</p>
                  <div className="flex rounded-full p-0.5" style={{ backgroundColor: '#EEF2F0' }}>
                    {roundsToShow.map((rs) => (
                      <button key={rs} onClick={() => setRailSlot(rs)} className="flex-1 font-body text-[12px] font-bold px-2 py-1.5 rounded-full transition whitespace-nowrap" style={railSlot === rs ? { backgroundColor: 'var(--accent)', color: '#fff' } : { color: '#64748B' }}>{slotLabel(rs)} · {freeForSlot(rs).length}</button>
                    ))}
                  </div>
                </div>
                <div className="px-3 py-2.5">
                  {quickTarget ? <p className="font-body text-[11px] mb-1.5" style={{ color: 'var(--accent)' }}>Tap a name to add to <b>{quickTarget.split('::').slice(1).join('::')}</b>.</p>
                    : <p className="font-body text-[11px] text-slate-400 mb-1.5">Click a job’s target icon, then tap names here to add them.</p>}
                  <div className="flex flex-wrap gap-1.5">
                    {freeForSlot(railSlot).map((n) => {
                      const addToTarget = () => { if (!quickTarget) return; const parts = quickTarget.split('::'); addPersonToJob(parts.slice(1).join('::'), n, parts[0]) }
                      return (
                        <button key={n} draggable={manage} onDragStart={(e) => { if (manage) e.dataTransfer.setData('person', n) }} onClick={addToTarget}
                          className="font-body text-[13px] font-semibold px-3 py-2 rounded-full transition inline-flex items-center gap-1.5 active:opacity-70" style={quickTarget ? { backgroundColor: '#EAF2EC', color: FOREST, border: `1px dashed ${FERN}`, cursor: 'pointer' } : { backgroundColor: '#F6F7F6', color: '#64748B', cursor: 'grab' }}>
                          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: courseColorFor(n) }} />{n}{isBorrowedCrew(n) && <span className="text-[9px] font-bold px-1 py-0.5 rounded" style={{ backgroundColor: '#FBF3DD', color: '#8A5A12' }}>{crew[n].course}</span>}
                        </button>
                      )
                    })}
                    {offNames.map((n) => (
                      <span key={n} className="font-body text-[13px] font-semibold px-3 py-2 rounded-full inline-flex items-center gap-1.5 text-slate-400" style={{ backgroundColor: '#F6F7F6' }}>
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: courseColorFor(n) }} />{n} · time off
                      </span>
                    ))}
                    {freeForSlot(railSlot).length === 0 && offNames.length === 0 && <span className="font-body text-[12px] text-slate-400">Everyone’s on a job.</span>}
                  </div>
                </div>
              </div>
              <p className="font-body text-[11px] text-slate-400 leading-relaxed px-1">Tap a job’s name to change it, the <b>N people</b> chip to show or hide its crew, or a job’s target icon and then tap names here to add them. Every change saves on its own.</p>
            </aside>
          )}
        </div>
        {manage && (
          <div className="bg-white rounded-2xl border p-3 shadow-sm mt-3" style={{ borderColor: 'var(--border)' }}>
            <p className="font-body text-[13px] font-bold mb-1.5 flex items-center gap-1.5" style={{ color: 'var(--text)' }}><BarChart3 size={14} /> Message for the TV</p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input value={msgDraft} onChange={(e) => setMsgDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && onSaveMessage) onSaveMessage(msgDraft.trim()) }} placeholder="Shown on the crew TV — e.g. Please clean out carts at the end of the day…" className="flex-1 min-w-0 border border-slate-200 rounded-lg px-2.5 py-2.5 text-base font-body" />
              <div className="flex gap-2 shrink-0">
                {msgDraft.trim() !== boardMessage && <button onClick={() => onSaveMessage && onSaveMessage(msgDraft.trim())} className="font-body text-[12px] font-bold px-4 py-2 rounded-lg text-white" style={{ backgroundColor: 'var(--accent)' }}>Save</button>}
                {boardMessage && msgDraft.trim() === boardMessage && <button onClick={() => onSaveMessage && onSaveMessage('')} className="font-body text-[12px] font-bold px-4 py-2 rounded-lg text-slate-400 border border-slate-200">Clear</button>}
              </div>
            </div>
          </div>
        )}
        </>
        )
        })()}

      {confirmAssign && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-6" style={{ backgroundColor: 'rgba(15,23,42,0.45)' }} onClick={() => setConfirmAssign(null)}>
          <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-5" onClick={(e) => e.stopPropagation()}>
            <p className="font-body text-sm text-slate-700 text-center leading-relaxed">
              <b>{confirmAssign.name}</b> is on {confirmAssign.others.join(', ')}. Move {confirmAssign.name} to <b>{confirmAssign.jk}</b>?
            </p>
            <p className="font-body text-[11px] text-slate-400 text-center mt-1">They'll be taken off {confirmAssign.others.length > 1 ? 'those jobs' : 'that job'}.</p>
            <div className="flex gap-2 mt-4">
              <button type="button" onClick={() => setConfirmAssign(null)} className="flex-1 py-2.5 rounded-xl text-sm font-semibold font-body text-slate-600 border border-slate-200">Cancel</button>
              <button type="button" onClick={() => { const c = confirmAssign; setConfirmAssign(null); movePersonToJob(c.name, c.jk, c.s) }} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white" style={{ backgroundColor: FOREST }}>Move here</button>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}

// Crew section — the board's own roster. Add anyone on the grounds crew here
// (Spray Ops names come in automatically), and give each a home course (so they
// sort first on that course's board) and their native language (for translation).
function WhiteboardCrew({ roster = [], operators = [], crewMembers = [], courses = [], crew = {}, manage, onSaveCrew, onSaveMembers, onImport, onDeletePerson }) {
  const [name, setName] = useState('')
  const [importOpen, setImportOpen] = useState(false)
  const [csv, setCsv] = useState('')
  const [filling, setFilling] = useState(false)
  const [fillMsg, setFillMsg] = useState('')
  const courseNames = courses.map((c) => c.name)

  // Backfill each person's home course from the course they worked most over the
  // last 60 days, for anyone who doesn't have one set yet. Lists who it couldn't
  // work out so they can be set by hand.
  const fillHomeCourse = async () => {
    setFilling(true); setFillMsg('')
    try {
      const to = localDateISO()
      const hist = await db.fetchCrewTasks(addDaysISO(to, -60), to)
      const tally = {}
      hist.forEach((t) => { if (!t.assignee || !t.course) return; (tally[t.assignee] ||= {}); tally[t.assignee][t.course] = (tally[t.assignee][t.course] || 0) + 1 })
      const next = { ...crew }
      const unknown = []
      let filled = 0
      roster.forEach((n) => {
        if (crew[n]?.course) return
        const counts = tally[n]
        const best = counts ? Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] : null
        if (best && courseNames.includes(best)) { next[n] = { ...(crew[n] || {}), course: best }; filled += 1 }
        else unknown.push(n)
      })
      if (filled) onSaveCrew(next)
      setFillMsg(`Set home course for ${filled} ${filled === 1 ? 'person' : 'people'}.${unknown.length ? ` Still needs setting: ${unknown.join(', ')}.` : ''}`)
    } catch (e) { console.error(e); setFillMsg('Could not read the history.') }
    setFilling(false)
  }
  const langLabel = (code) => (CREW_LANGS.find(([c]) => c === code) || [])[1] || ''
  const setField = (person, key, value) => onSaveCrew({ ...crew, [person]: { ...(crew[person] || {}), [key]: value } })
  const addMember = () => { const v = name.trim(); if (!v) { return } if (!roster.includes(v)) onSaveMembers([...crewMembers, v]); setName('') }
  const removeMember = (v) => onSaveMembers(crewMembers.filter((x) => x !== v))

  // Resolve a CSV "language" cell (code OR label) to a code; a "group" cell to a
  // canonical group name. Unknown values fall back sensibly.
  const toLangCode = (v) => { const s = String(v || '').trim().toLowerCase(); if (!s) return ''; const hit = CREW_LANGS.find(([c, l]) => c === s || l.toLowerCase() === s); return hit ? hit[0] : '' }
  const toGroup = (v) => { const s = String(v || '').trim().toLowerCase(); return WB_GROUP_ORDER.find((g) => g.toLowerCase() === s) || '' }
  const toCourse = (v) => { const s = String(v || '').trim().toLowerCase(); return courseNames.find((c) => c.toLowerCase() === s || c.toLowerCase().startsWith(s)) || '' }
  const runImport = () => {
    const rows = parseCsv(csv, ['name', 'course', 'language', 'group'])
    if (!rows.length || !onImport) { setImportOpen(false); return }
    const nextCrew = { ...crew }
    const newNames = []
    rows.forEach((r) => {
      const nm = r.name.trim()
      if (!nm) return
      const cur = nextCrew[nm] || {}
      const patch = { ...cur }
      const course = toCourse(r.course); if (course) patch.course = course
      const lang = toLangCode(r.language); if (lang) patch.lang = lang
      const group = toGroup(r.group); if (group) patch.group = group
      nextCrew[nm] = patch
      if (!roster.includes(nm) && !newNames.includes(nm)) newNames.push(nm)
    })
    onImport(nextCrew, newNames)
    setCsv(''); setImportOpen(false)
  }

  return (
    <div className="space-y-2">
      <p className="font-body text-[12px] text-slate-500 mb-1">Your grounds crew. Spray Ops people are pulled in automatically; add everyone else here. Set each person's home course, native language, crew group and board color.</p>
      {manage && (
        <>
          <div className="flex gap-2 mb-2">
            <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addMember() } }} placeholder="Add a crew member…" className="flex-1 min-w-0 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
            <button type="button" onClick={addMember} disabled={!name.trim()} className="font-body text-xs font-bold px-4 rounded-xl text-white disabled:opacity-40 shrink-0" style={{ backgroundColor: FOREST }}>Add</button>
            <button type="button" onClick={() => setImportOpen(true)} className="font-body text-xs font-bold px-3 rounded-xl flex items-center gap-1.5 shrink-0" style={{ backgroundColor: 'white', color: FOREST, border: `1px solid ${HAIR}` }} title="Import crew from a CSV"><Upload size={13} /> <span className="hidden sm:inline">Import CSV</span></button>
          </div>
          {courseNames.length >= 2 && (
            <div className="flex items-center gap-2 mb-2 flex-wrap">
              <button type="button" onClick={fillHomeCourse} disabled={filling} className="font-body text-xs font-bold px-3 py-2 rounded-xl flex items-center gap-1.5 disabled:opacity-50" style={{ backgroundColor: 'white', color: FOREST, border: `1px solid ${HAIR}` }} title="Set each person's home course from the last 60 days">{filling ? 'Working…' : 'Fill home course from history'}</button>
              {fillMsg && <span className="font-body text-[11px] text-slate-500">{fillMsg}</span>}
            </div>
          )}
        </>
      )}
      {roster.length === 0 ? (
        <div className="bg-white rounded-2xl border border-black/5 p-8 text-center text-slate-400 font-body text-sm">No crew yet. Add your first crew member above.</div>
      ) : roster.map((person) => {
        const isOwn = !operators.includes(person) // added here, not from Spray Ops
        const c = crew[person] || {}
        const swatch = personColor(crew, person)
        return (
          <div key={person} className="bg-white rounded-2xl border border-black/5 p-3 shadow-sm">
            <div className="flex items-center gap-3">
              <span className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-white font-body text-[13px] font-bold" style={{ backgroundColor: swatch }}>{(person || '?').trim().charAt(0).toUpperCase()}</span>
              <p className="font-body text-sm font-semibold text-slate-800 flex-1 min-w-0 truncate">{person}</p>
              {!manage && (
                <div className="flex items-center gap-1.5 shrink-0">
                  {c.course && <span className="font-body text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: '#EEF4FF', color: '#3B5BA5' }}>{c.course}</span>}
                  {c.group && <span className="font-body text-[10px] font-bold px-2 py-0.5 rounded-full text-white" style={{ backgroundColor: groupColor(c.group) }}>{c.group}</span>}
                  <span className="font-body text-[10px] px-2 py-0.5 rounded-full" style={{ backgroundColor: '#F1F5F3', color: '#57756A' }}>{langLabel(c.lang || 'en')}</span>
                </div>
              )}
              {manage && <button type="button" onClick={() => { if (typeof window !== 'undefined' && !window.confirm(`Remove ${person} from the crew?${operators.includes(person) ? '\n\nThey are also a Spray Ops applicator and will be removed from there too.' : ''}`)) return; if (onDeletePerson) onDeletePerson(person); else removeMember(person) }} className="w-9 h-9 flex items-center justify-center rounded-full text-slate-300 hover:text-red-500 active:bg-slate-100 transition shrink-0" aria-label={`Remove ${person}`} title="Remove this person"><Trash2 size={17} /></button>}
            </div>
            {manage && (
              <div className="flex flex-wrap items-center gap-2 mt-2.5 pl-11">
                {courseNames.length >= 2 && (
                  <div className="shrink-0" style={{ width: 150 }}>
                    {/* Picking the home course auto-fills their board colour to that course's colour. */}
                    <SearchSelect value={c.course || ''} options={[{ value: '', label: 'No home course' }, ...courseNames]} onPick={(v) => { const cc = (courses.find((x) => x && x.name === v) || {}).color; onSaveCrew({ ...crew, [person]: { ...(crew[person] || {}), course: v, ...(isHex(cc) ? { color: cc } : {}) } }) }} sort={false} />
                  </div>
                )}
                <div className="shrink-0" style={{ width: 140 }}>
                  <SearchSelect value={c.lang || 'en'} options={CREW_LANGS.map(([code, label]) => ({ value: code, label }))} onPick={(v) => setField(person, 'lang', v)} sort={false} />
                </div>
                <div className="shrink-0" style={{ width: 140 }}>
                  <SearchSelect value={c.group || ''} options={[{ value: '', label: 'No group' }, ...WB_GROUP_ORDER.map((g) => ({ value: g, label: g }))]} onPick={(v) => setField(person, 'group', v)} sort={false} />
                </div>
                <label className="shrink-0 inline-flex items-center gap-1.5 cursor-pointer" title="Board color (left border on their card). Defaults to the group color.">
                  <input type="color" value={isHex(swatch) ? swatch : '#94A3B8'} onChange={(e) => setField(person, 'color', e.target.value)} className="w-7 h-7 rounded-lg border border-slate-200 p-0 bg-white cursor-pointer" aria-label={`Board color for ${person}`} />
                  {isHex(c.color) && <button type="button" onClick={() => setField(person, 'color', '')} className="font-body text-[10px] font-semibold text-slate-400 hover:text-slate-600">reset</button>}
                </label>
              </div>
            )}
          </div>
        )
      })}

      {importOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-3 sm:p-6" style={{ backgroundColor: 'rgba(15,23,42,0.45)' }} onClick={() => setImportOpen(false)}>
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid #EEF0EC' }}>
              <p className="font-display text-base font-bold" style={{ color: FOREST }}>Import crew (CSV)</p>
              <button onClick={() => setImportOpen(false)} className="text-slate-400"><X size={18} /></button>
            </div>
            <div className="p-4">
              <p className="font-body text-[12px] text-slate-500 mb-2">One person per line: <code className="font-mono text-[11px]">name, course, language, group</code>. A header row is fine. Existing names are updated, not duplicated. Course, language and group are optional.</p>
              <textarea value={csv} onChange={(e) => setCsv(e.target.value)} rows={7} placeholder={'name, course, language, group\nNelson, Blue, Spanish, Bunkers\nGerber, Gold, English, Greens'} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-[13px] font-mono" />
              <div className="flex gap-2 mt-3">
                <button type="button" onClick={() => setImportOpen(false)} className="flex-1 py-2.5 rounded-xl text-sm font-semibold font-body text-slate-600 border border-slate-200">Cancel</button>
                <button type="button" onClick={runImport} disabled={!csv.trim()} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white disabled:opacity-40" style={{ backgroundColor: FOREST }}>Import</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// Time Off — a manager-only crew calendar. Anyone with time off on a date can't
// be picked for that day's board (they drop into "Off today" on the Workboard).
const DOW = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
function WhiteboardCalendar({ roster = [], crew = {}, timeoff = [], onSave }) {
  const today = localDateISO()
  const [ym, setYm] = useState(() => today.slice(0, 7)) // "YYYY-MM"
  const [person, setPerson] = useState('')
  const [start, setStart] = useState(today)
  const [end, setEnd] = useState(today)
  const [reason, setReason] = useState('')
  const [y, m] = ym.split('-').map(Number)
  const daysInMonth = new Date(y, m, 0).getDate()
  const lead = new Date(y, m - 1, 1).getDay()
  const cells = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)]
  const iso = (d) => `${ym}-${String(d).padStart(2, '0')}`
  const offOn = (dateISO) => (timeoff || []).filter((e) => e && e.person && e.start <= dateISO && dateISO <= e.end)
  const shiftMonth = (delta) => { const dt = new Date(y, m - 1 + delta, 1); setYm(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`) }
  const monthLabel = new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
  const sortedRoster = [...roster].sort((a, b) => a.localeCompare(b))
  const add = () => {
    const p = (person || '').trim()
    if (!p || !start || !end) return
    const s = start <= end ? start : end
    const e = start <= end ? end : start
    const id = (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()))
    onSave([...(timeoff || []), { id, person: p, start: s, end: e, reason: (reason || '').trim() }])
    setReason('')
  }
  const del = (id) => onSave((timeoff || []).filter((e) => e.id !== id))
  const offToday = (timeoff || []).filter((e) => e.start <= today && today <= e.end)
  const upcoming = [...(timeoff || [])].filter((e) => e.end >= today).sort((a, b) => (a.start || '').localeCompare(b.start || ''))
  const pretty = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

  return (
    <div className="space-y-3">
      <p className="font-body text-[12px] text-slate-500">Put in days off and anyone off that day can’t be picked for the board — they show as “Off today” on the Workboard. Only managers see this.</p>

      <div className="bg-white rounded-2xl border border-black/5 p-3 shadow-sm">
        <div className="flex items-center gap-2 mb-1">
          <span className="font-body text-[11px] font-bold uppercase tracking-wide" style={{ color: offToday.length ? '#B45309' : '#94A3B8' }}>Off today</span>
          {offToday.length === 0 ? <span className="font-body text-[12px] text-slate-400">Everyone’s available.</span> : (
            <div className="flex flex-wrap gap-1.5">{offToday.map((e) => <span key={e.id} className="font-body text-[11px] font-semibold px-2 py-0.5 rounded-full" style={{ backgroundColor: '#FEF3C7', color: '#92660D' }}>{e.person}{e.reason ? ` · ${e.reason}` : ''}</span>)}</div>
          )}
        </div>
      </div>

      {/* Month calendar */}
      <div className="bg-white rounded-2xl border border-black/5 p-3 shadow-sm">
        <div className="flex items-center justify-between mb-2">
          <button onClick={() => shiftMonth(-1)} className="w-8 h-8 rounded-full flex items-center justify-center bg-slate-100" aria-label="Previous month"><ChevronRight size={16} className="text-slate-500" style={{ transform: 'rotate(180deg)' }} /></button>
          <p className="font-body text-sm font-bold text-slate-800">{monthLabel}</p>
          <button onClick={() => shiftMonth(1)} className="w-8 h-8 rounded-full flex items-center justify-center bg-slate-100" aria-label="Next month"><ChevronRight size={16} className="text-slate-500" /></button>
        </div>
        <div className="grid grid-cols-7 gap-1">
          {DOW.map((d, i) => <div key={i} className="text-center font-body text-[10px] font-bold text-slate-400 py-1">{d}</div>)}
          {cells.map((d, i) => {
            if (!d) return <div key={`b${i}`} />
            const list = offOn(iso(d))
            const isToday = iso(d) === today
            return (
              <button key={d} onClick={() => { setStart(iso(d)); setEnd(iso(d)) }} className="rounded-lg border p-1 text-left min-h-[48px] transition" style={{ borderColor: isToday ? FERN : '#EEF2F0', backgroundColor: start <= iso(d) && iso(d) <= end ? '#EAF2EC' : 'white' }} title="Tap to set the time-off start/end to this day">
                <span className="font-body text-[11px] font-bold" style={{ color: isToday ? FERN : '#64748B' }}>{d}</span>
                <div className="flex flex-wrap gap-0.5 mt-0.5">
                  {list.slice(0, 4).map((e) => <span key={e.id} className="w-2 h-2 rounded-full" style={{ backgroundColor: personColor(crew, e.person) }} title={e.person} />)}
                  {list.length > 4 && <span className="font-body text-[8px] text-slate-400">+{list.length - 4}</span>}
                </div>
              </button>
            )
          })}
        </div>
      </div>

      {/* Add time off */}
      <div className="bg-white rounded-2xl border border-black/5 p-3 shadow-sm">
        <p className="font-body text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-2">Add time off</p>
        <div className="flex flex-wrap items-end gap-2">
          <div style={{ width: 160 }}>
            <p className="font-body text-[10px] text-slate-400 mb-0.5">Person</p>
            <SearchSelect value={person} options={[{ value: '', label: 'Pick a person…' }, ...sortedRoster]} onPick={setPerson} sort={false} />
          </div>
          <div>
            <p className="font-body text-[10px] text-slate-400 mb-0.5">From</p>
            <input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="border border-slate-200 rounded-lg px-2.5 py-2 text-sm font-body" />
          </div>
          <div>
            <p className="font-body text-[10px] text-slate-400 mb-0.5">To</p>
            <input type="date" value={end} onChange={(e) => setEnd(e.target.value)} className="border border-slate-200 rounded-lg px-2.5 py-2 text-sm font-body" />
          </div>
          <div className="flex-1 min-w-[120px]">
            <p className="font-body text-[10px] text-slate-400 mb-0.5">Reason (optional)</p>
            <input value={reason} onChange={(e) => setReason(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add() }} placeholder="Vacation, sick…" className="w-full border border-slate-200 rounded-lg px-2.5 py-2 text-sm font-body" />
          </div>
          <button onClick={add} disabled={!person} className="font-body text-xs font-bold px-4 py-2 rounded-xl text-white disabled:opacity-40" style={{ backgroundColor: FOREST }}>Add</button>
        </div>
      </div>

      {/* Upcoming list */}
      <div className="bg-white rounded-2xl border border-black/5 p-3 shadow-sm">
        <p className="font-body text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-2">Scheduled time off</p>
        {upcoming.length === 0 ? <p className="font-body text-sm text-slate-400">Nothing scheduled.</p> : (
          <div className="space-y-1.5">
            {upcoming.map((e) => (
              <div key={e.id} className="flex items-center gap-2.5 py-1" style={{ borderTop: '1px solid #F4F6F4' }}>
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: personColor(crew, e.person) }} />
                <span className="font-body text-[13px] font-semibold text-slate-700 shrink-0" style={{ minWidth: 90 }}>{e.person}</span>
                <span className="font-body text-[12px] text-slate-500 flex-1 min-w-0 truncate">{pretty(e.start)}{e.end !== e.start ? ` – ${pretty(e.end)}` : ''}{e.reason ? ` · ${e.reason}` : ''}</span>
                <button onClick={() => del(e.id)} className="text-slate-300 hover:text-red-500 transition shrink-0" aria-label="Remove"><Trash2 size={15} /></button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// Training — each person's safety cards and expiries. Job Types say which cards a
// job needs; assigning someone without a current one warns (never blocks).
function WhiteboardTraining({ roster = [], crew = {}, training = {}, jobCards = {}, onSave }) {
  const today = localDateISO()
  const [open, setOpen] = useState(null)
  const requiredCards = new Set(Object.values(jobCards || {}).flat())
  const cardsFor = (p) => (training[p] || [])
  const statusOf = (c) => (!c ? 'none' : (!c.expiresOn || c.expiresOn >= today ? 'current' : 'expired'))
  const toggle = (p, card) => {
    const list = cardsFor(p)
    const has = list.find((c) => c.card === card)
    const next = has ? list.filter((c) => c.card !== card) : [...list, { card, trainedOn: today, expiresOn: '' }]
    onSave({ ...training, [p]: next })
  }
  const setExpiry = (p, card, val) => onSave({ ...training, [p]: cardsFor(p).map((c) => (c.card === card ? { ...c, expiresOn: val } : c)) })
  const sortedRoster = [...roster].sort((a, b) => a.localeCompare(b))
  // Sort cards: ones required by a job first, then the rest.
  const orderedCards = [...TRAINING_CARDS].sort((a, b) => (requiredCards.has(b) - requiredCards.has(a)) || a.localeCompare(b))

  return (
    <div className="space-y-2">
      <p className="font-body text-[12px] text-slate-500">Each person’s safety cards. Set an expiry if the card renews; blank means it doesn’t. Cards a job needs are set in Job Types, and come first here (★).</p>
      {sortedRoster.length === 0 ? (
        <div className="bg-white rounded-2xl border border-black/5 p-8 text-center text-slate-400 font-body text-sm">No crew yet. Add people in the Crew tab.</div>
      ) : sortedRoster.map((person) => {
        const list = cardsFor(person)
        const held = list.length
        const expired = list.filter((c) => statusOf(c) === 'expired').length
        const isOpen = open === person
        return (
          <div key={person} className="bg-white rounded-2xl border border-black/5 shadow-sm overflow-hidden">
            <button onClick={() => setOpen(isOpen ? null : person)} className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left">
              <span className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-white font-body text-[12px] font-bold" style={{ backgroundColor: personColor(crew, person) }}>{(person || '?').trim().charAt(0).toUpperCase()}</span>
              <span className="font-body text-sm font-semibold text-slate-800 flex-1 min-w-0 truncate">{person}</span>
              {expired > 0 && <span className="font-body text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0" style={{ backgroundColor: '#FEE2E2', color: '#B91C1C' }}>{expired} expired</span>}
              <span className="font-body text-[11px] font-semibold text-slate-400 shrink-0">{held} card{held !== 1 ? 's' : ''}</span>
              <ChevronRight size={16} className="text-slate-400 shrink-0 transition-transform" style={{ transform: isOpen ? 'rotate(90deg)' : 'none' }} />
            </button>
            {isOpen && (
              <div className="px-3 pb-3 space-y-1">
                {orderedCards.map((card) => {
                  const c = list.find((x) => x.card === card)
                  const st = statusOf(c)
                  const req = requiredCards.has(card)
                  return (
                    <div key={card} className="flex items-center gap-2 py-1" style={{ borderTop: '1px solid #F4F6F4' }}>
                      <button onClick={() => toggle(person, card)} className="w-5 h-5 rounded shrink-0 flex items-center justify-center" style={{ border: `1.5px solid ${c ? FERN : '#CBD5E1'}`, backgroundColor: c ? FERN : 'white' }} aria-label={c ? 'Remove card' : 'Add card'}>{c && <Check size={12} color="white" />}</button>
                      <span className="font-body text-[13px] flex-1 min-w-0 truncate" style={{ color: c ? '#334155' : '#94A3B8', fontWeight: req ? 700 : 500 }}>{req && <span style={{ color: GOLD }}>★ </span>}{card}</span>
                      {c && (
                        <>
                          {st === 'expired' && <span className="font-body text-[9px] font-bold px-1.5 py-0.5 rounded-full shrink-0" style={{ backgroundColor: '#FEE2E2', color: '#B91C1C' }}>Expired</span>}
                          <input type="date" value={c.expiresOn || ''} onChange={(e) => setExpiry(person, card, e.target.value)} className="border border-slate-200 rounded-lg px-2 py-1 text-[12px] font-body shrink-0" title="Expiry (blank = never)" style={{ width: 140 }} />
                        </>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

// Job History — how many times each job ran in a window, broken down by person,
// plus workload per person. Counts jobs, never hours (no time data anywhere).
function WhiteboardInsights({ courses = [], jobGroups = {} }) {
  const [range, setRange] = useState('30')
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [course, setCourse] = useState('')
  const [filter, setFilter] = useState('')
  const courseNames = courses.map((c) => c.name)
  const hasCourses = courseNames.length >= 2
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLoading(true)
      const to = localDateISO()
      const from = shiftDate(to, -(Number(range) - 1))
      try { const t = await db.fetchCrewTasks(from, to); if (!cancelled) setRows(t) } catch (e) { console.error(e) }
      if (!cancelled) setLoading(false)
    })()
    return () => { cancelled = true }
  }, [range])

  const scoped = (course ? rows.filter((t) => t.course === course || !t.course) : rows).filter((t) => t.assignee || t.job)
  const q = filter.trim().toLowerCase()
  const done = scoped.filter((t) => t.status === 'done').length
  const people = new Set(scoped.filter((t) => t.assignee).map((t) => t.assignee)).size

  // Per job: total count + a per-person tally (the headline breakdown).
  const byJob = {}
  scoped.forEach((t) => { const k = t.job || '—'; const g = (byJob[k] ||= { job: k, count: 0, people: {} }); g.count++; if (t.assignee) g.people[t.assignee] = (g.people[t.assignee] || 0) + 1 })
  let jobRows = Object.values(byJob).map((g) => ({ ...g, breakdown: Object.entries(g.people).sort((a, b) => b[1] - a[1]) })).sort((a, b) => b.count - a.count)
  if (q) jobRows = jobRows.filter((r) => r.job.toLowerCase().includes(q))
  const jobMax = Math.max(1, ...jobRows.map((r) => r.count))

  // Per group (from Job Types groups) — the "by group" roll-up.
  const byGroup = {}
  scoped.forEach((t) => { const g = jobGroups[t.job] || 'Ungrouped'; byGroup[g] = (byGroup[g] || 0) + 1 })
  const groupRows = Object.entries(byGroup).sort((a, b) => b[1] - a[1])

  const byPerson = {}
  scoped.forEach((t) => { if (!t.assignee) return; const g = (byPerson[t.assignee] ||= { name: t.assignee, count: 0, done: 0 }); g.count++; if (t.status === 'done') g.done++ })
  const personRows = Object.values(byPerson).sort((a, b) => b.count - a.count)

  const tile = (label, value) => (
    <div className="bg-white rounded-2xl border border-black/5 p-3 shadow-sm text-center">
      <p className="font-display text-2xl font-bold text-slate-900 leading-none">{value}</p>
      <p className="font-body text-[10px] uppercase tracking-wide text-slate-400 mt-1">{label}</p>
    </div>
  )

  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-3">
        {[['30', '30 days'], ['90', '90 days'], ['365', 'Season']].map(([k, l]) => (
          <button key={k} onClick={() => setRange(k)} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full transition" style={range === k ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>{l}</button>
        ))}
        {hasCourses && <span className="w-px self-stretch bg-slate-200 mx-0.5" />}
        {hasCourses && ['', ...courseNames].map((c) => (
          <button key={c || 'all'} onClick={() => setCourse(c)} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full transition" style={course === c ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>{c || 'All'}</button>
        ))}
      </div>

      {loading ? (
        <div className="pt-10 flex justify-center"><Loader2 className="animate-spin text-slate-300" size={26} /></div>
      ) : scoped.length === 0 ? (
        <div className="bg-white rounded-2xl border border-black/5 p-10 text-center text-slate-400 font-body text-sm">No jobs in this window yet. As the crew works the board, history builds here.</div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            {tile('Jobs', scoped.length)}
            {tile('Completed', done)}
            {tile('People', people)}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          <div className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
            <div className="flex items-center justify-between gap-2 mb-1">
              <p className="font-body font-semibold text-sm text-slate-900">By job</p>
              <span className="font-body text-[10px] text-slate-400">{range === '365' ? 'this season' : `last ${range} days`}</span>
            </div>
            <p className="font-body text-[10px] text-slate-400 mb-2">How many times each job ran, and who did it. Filter to answer “who’s been on bunkers?”</p>
            <div className="relative mb-3">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter jobs…" className="w-full border border-slate-200 rounded-lg pl-8 pr-2.5 py-2 text-sm font-body" />
            </div>
            <div className="space-y-2.5">
              {jobRows.length === 0 ? <p className="font-body text-[12px] text-slate-400">No jobs match “{filter}”.</p> : jobRows.map((r) => (
                <div key={r.job}>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <p className="font-body text-[12px] font-semibold text-slate-700 truncate">{r.job}</p>
                    <p className="font-body text-[11px] font-bold text-slate-600 shrink-0 tabular-nums">{r.count}×</p>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden mb-1"><div className="h-full rounded-full" style={{ width: `${Math.max(3, Math.round((r.count / jobMax) * 100))}%`, backgroundColor: FERN }} /></div>
                  {r.breakdown.length > 0 && <p className="font-body text-[11px] text-slate-500">{r.breakdown.map(([n, c]) => `${n} ${c}`).join(', ')}</p>}
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <div className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
              <p className="font-body font-semibold text-sm text-slate-900 mb-3">By person</p>
              <div className="space-y-2">
                {personRows.map((p) => (
                  <div key={p.name} className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-6 h-6 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: '#E8F3EC' }}><User size={12} style={{ color: FERN }} /></div>
                      <p className="font-body text-[13px] font-semibold text-slate-700 truncate">{p.name}</p>
                    </div>
                    <p className="font-body text-[11px] text-slate-500 shrink-0 tabular-nums">{p.count} job{p.count !== 1 ? 's' : ''} · {p.done} done</p>
                  </div>
                ))}
              </div>
            </div>
            {groupRows.length > 0 && (
              <div className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
                <p className="font-body font-semibold text-sm text-slate-900 mb-3">By group</p>
                <div className="space-y-1.5">
                  {groupRows.map(([g, c]) => (
                    <div key={g} className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: g === 'Ungrouped' ? '#CBD5E1' : groupColor(g) }} />
                        <p className="font-body text-[13px] font-semibold text-slate-700 truncate">{g}</p>
                      </div>
                      <p className="font-body text-[11px] text-slate-500 shrink-0 tabular-nums">{c}×</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          </div>
        </div>
      )}
    </div>
  )
}

// A managed list (equipment, job types) that feeds the Workboard's quick-picks.
// Optional: `onImport` adds a CSV import, and `groups`/`onSetGroup` add a
// per-item group picker (used by Job Types to color/sort the board).
function WhiteboardListSection({ title, hint, items, manage, accent, onSave, importFields, importHint, onImport, groups, onSetGroup, jobCards, onSetCards, jobPpe, onSetPpe }) {
  const [importOpen, setImportOpen] = useState(false)
  const [csv, setCsv] = useState('')
  const [openRules, setOpenRules] = useState(null) // which job's cards/PPE are expanded
  const runImport = () => {
    const rows = parseCsv(csv, importFields || ['name'])
    if (rows.length && onImport) onImport(rows)
    setCsv(''); setImportOpen(false)
  }
  return (
    <div className="space-y-2">
      <div className="flex items-start gap-2">
        <p className="font-body text-[12px] text-slate-500 flex-1">{hint}</p>
        {manage && onImport && <button type="button" onClick={() => setImportOpen(true)} className="font-body text-[11px] font-bold px-3 py-1.5 rounded-full flex items-center gap-1.5 shrink-0" style={{ backgroundColor: 'white', color: FOREST, border: `1px solid ${HAIR}` }}><Upload size={12} /> Import CSV</button>}
      </div>
      {manage ? (
        <NameListEditor title={title} items={items} accent={accent} onSave={onSave} />
      ) : (
        <div className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
          <p className="font-display text-base font-semibold text-slate-900 mb-2">{title}</p>
          <div className="flex flex-wrap gap-2">
            {items.length ? items.map((i) => <span key={i} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full" style={{ backgroundColor: `${accent}15`, color: accent }}>{i}</span>) : <p className="font-body text-sm text-slate-400">Nothing set yet.</p>}
          </div>
        </div>
      )}

      {manage && onSetGroup && items.length > 0 && (
        <div className="bg-white rounded-2xl border border-black/5 p-3 shadow-sm">
          <p className="font-body text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-2">Job rules <span className="font-normal normal-case tracking-normal">· group colors &amp; sorts; cards &amp; PPE flag safety (all optional)</span></p>
          <div className="space-y-1">
            {items.map((job) => {
              const g = (groups || {})[job] || ''
              const cards = (jobCards || {})[job] || []
              const ppe = (jobPpe || {})[job] || []
              const rulesOpen = openRules === job
              const hasRules = !!onSetCards || !!onSetPpe
              return (
                <div key={job} style={{ borderTop: '1px solid #F4F6F4' }} className="pt-1.5">
                  <div className="flex items-center gap-2">
                    {g && <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: groupColor(g) }} />}
                    <span className="font-body text-[13px] font-semibold text-slate-700 flex-1 min-w-0 truncate">{job}</span>
                    <div className="shrink-0" style={{ width: 150 }}>
                      <SearchSelect value={g} options={[{ value: '', label: 'No group' }, ...WB_GROUP_ORDER.map((x) => ({ value: x, label: x }))]} onPick={(v) => onSetGroup(job, v)} sort={false} />
                    </div>
                    {hasRules && <button type="button" onClick={() => setOpenRules(rulesOpen ? null : job)} className="shrink-0 font-body text-[10px] font-bold px-2 py-1.5 rounded-full flex items-center gap-1" style={rulesOpen ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: '#F1F5F3', color: '#57756A' }} title="Required cards & PPE for this job"><ShieldCheck size={12} />{(cards.length + ppe.length) > 0 ? cards.length + ppe.length : ''}</button>}
                  </div>
                  {hasRules && rulesOpen && (
                    <div className="mt-2 mb-1 ml-1 pl-3 space-y-2" style={{ borderLeft: `2px solid ${HAIR}` }}>
                      {onSetCards && (
                        <div>
                          <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-1">Requires card</p>
                          <MultiSelect selected={cards} options={TRAINING_CARDS} onToggle={(c) => onSetCards(job, cards.includes(c) ? cards.filter((x) => x !== c) : [...cards, c])} accent={FOREST} compact placeholder="Add a required card…" />
                        </div>
                      )}
                      {onSetPpe && (
                        <div>
                          <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-1">PPE</p>
                          <MultiSelect selected={ppe} options={PPE_OPTIONS} onToggle={(p) => onSetPpe(job, ppe.includes(p) ? ppe.filter((x) => x !== p) : [...ppe, p])} accent={FERN} compact placeholder="Add PPE…" />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {importOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-3 sm:p-6" style={{ backgroundColor: 'rgba(15,23,42,0.45)' }} onClick={() => setImportOpen(false)}>
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid #EEF0EC' }}>
              <p className="font-display text-base font-bold" style={{ color: FOREST }}>Import {title} (CSV)</p>
              <button onClick={() => setImportOpen(false)} className="text-slate-400"><X size={18} /></button>
            </div>
            <div className="p-4">
              <p className="font-body text-[12px] text-slate-500 mb-2">{importHint || 'One per line. A header row is fine.'}</p>
              <textarea value={csv} onChange={(e) => setCsv(e.target.value)} rows={7} placeholder={'Toro 3550\nToro 5800 sprayer'} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-[13px] font-mono" />
              <div className="flex gap-2 mt-3">
                <button type="button" onClick={() => setImportOpen(false)} className="flex-1 py-2.5 rounded-xl text-sm font-semibold font-body text-slate-600 border border-slate-200">Cancel</button>
                <button type="button" onClick={runImport} disabled={!csv.trim()} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white disabled:opacity-40" style={{ backgroundColor: FOREST }}>Import</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function taskErrorText(e) {
  return saveErrorText(e, 'supabase/phase13.sql')
}

// ════════════════════════════════════════════════════════════════════════
//  TURF PERFORMANCE MODULE — scaffold only (features come in a later phase).
// ════════════════════════════════════════════════════════════════════════
// ── FIELD DATA HUB ──────────────────────────────────────────────────────────
// One place for everything the crew collects on morning maintenance — moisture,
// clipping yields, greens speed, scouting. This is also what the crew's no-login
// QR page mirrors. Managers get a "Crew QR" button to print/share the link.
// ── FIRMNESS ────────────────────────────────────────────────────────────────
// Surface firmness (Gravities), recorded by the crew via the field QR and the
// DEACON / sensor feed. Read-only here, exactly as it was inside Field Data —
// now its own Data page: latest reading, a season trend and the full history.
function FirmnessPage({ firmness = [], courseInfo = {}, courseFilter = '', areas = {}, manage = false, err = '', onAdd, onDelete }) {
  const [histOpen, setHistOpen] = useState(false)
  const areaKeys = Object.keys(areas || {})
  const [addForm, setAddForm] = useState({ area: '', date: localDateISO(), firmness: '' })
  const [addBusy, setAddBusy] = useState(false)
  const [addErr, setAddErr] = useState('')
  const submitAdd = async () => {
    if (addBusy || !onAdd) return
    const area = (addForm.area || '').trim()
    const val = Number(addForm.firmness)
    if (!area || !addForm.date || !Number.isFinite(val)) { setAddErr('Pick a green, a date and a number.'); return }
    setAddBusy(true); setAddErr('')
    try { await onAdd({ area, date: addForm.date, firmness: val }); setAddForm({ area, date: addForm.date, firmness: '' }) }
    catch (e) { console.error(e); setAddErr('Could not save — try again.') }
    setAddBusy(false)
  }
  const tok = (s) => String(s || '').trim().split(/\s+/)[0].toLowerCase()
  const fmtD = (d) => { const p = String(d || '').split('-'); return p.length === 3 ? `${Number(p[1])}/${Number(p[2])}` : String(d || '') }
  const scoped = courseFilter ? (firmness || []).filter((f) => tok(f.area) === tok(courseFilter)) : (firmness || [])
  const rows = scoped.filter((f) => f.firmness != null && f.firmness !== '' && !isNaN(Number(f.firmness)))
  const unit = (scoped.find((f) => f.unit) || {}).unit || 'Gravities'
  const latestDate = rows.length ? rows.map((f) => f.date).sort().pop() : null
  const lNums = latestDate ? rows.filter((f) => f.date === latestDate).map((f) => Number(f.firmness)) : []
  const avg = lNums.length ? Math.round((lNums.reduce((a, b) => a + b, 0) / lNums.length) * 10) / 10 : null
  const chartPts = [...rows].sort((a, b) => String(a.date).localeCompare(String(b.date))).map((f) => ({ date: f.date, value: Number(f.firmness), rec: f }))
  const byDateSorted = [...rows].sort((a, b) => String(b.date).localeCompare(String(a.date)))

  return (
    <div className="max-w-3xl">
      <h2 className="font-display text-lg font-semibold mb-1" style={{ color: INK }}>Firmness</h2>
      <p className="font-body text-xs mb-4" style={{ color: INK_3 }}>Surface firmness in {unit}, from the crew’s field readings and the DEACON / sensor feed.</p>
      {err && <div className="mb-3 rounded-lg px-3 py-2 font-body text-[12px]" style={{ backgroundColor: '#FDECEC', color: '#B91C1C' }}>{err}</div>}
      {manage && onAdd && (
        <div className="bg-white rounded-2xl border border-black/5 p-3 shadow-sm mb-4">
          <p className="font-body text-[11px] font-bold uppercase tracking-wide mb-2" style={{ color: INK_3 }}>Add a reading by hand</p>
          <div className="flex flex-wrap items-end gap-2">
            <div><span className="font-body text-[10px] font-bold uppercase block mb-0.5" style={{ color: INK_3 }}>Green / area</span>
              <input list="firmness-areas" value={addForm.area} onChange={(e) => setAddForm((f) => ({ ...f, area: e.target.value }))} placeholder="e.g. Blue Greens" className="rounded-lg px-2.5 py-2 text-sm font-body" style={{ border: `1px solid ${HAIR}`, minWidth: 150 }} />
              <datalist id="firmness-areas">{areaKeys.map((a) => <option key={a} value={a} />)}</datalist></div>
            <div><span className="font-body text-[10px] font-bold uppercase block mb-0.5" style={{ color: INK_3 }}>Date</span>
              <input type="date" value={addForm.date} onChange={(e) => setAddForm((f) => ({ ...f, date: e.target.value }))} className="rounded-lg px-2.5 py-2 text-sm font-body" style={{ border: `1px solid ${HAIR}` }} /></div>
            <div><span className="font-body text-[10px] font-bold uppercase block mb-0.5" style={{ color: INK_3 }}>{unit}</span>
              <input inputMode="decimal" value={addForm.firmness} onChange={(e) => setAddForm((f) => ({ ...f, firmness: e.target.value.replace(/[^\d.]/g, '') }))} className="rounded-lg px-2.5 py-2 text-sm font-body tnum" style={{ border: `1px solid ${HAIR}`, width: 90 }} /></div>
            <button onClick={submitAdd} disabled={addBusy} className="font-body text-xs font-bold px-4 py-2 rounded-full text-white disabled:opacity-50" style={{ backgroundColor: FOREST }}>{addBusy ? 'Saving…' : 'Add'}</button>
          </div>
          {addErr && <p className="font-body text-[11px] text-red-600 mt-1.5">{addErr}</p>}
        </div>
      )}
      {rows.length === 0 ? (
        <div className="bg-white rounded-2xl border p-8 text-center" style={{ borderColor: HAIR }}>
          <p className="font-body text-sm" style={{ color: INK_2 }}>No firmness readings yet. They arrive from Greens Today → Add readings{manage ? ', the box above,' : ''} and the DEACON / sensor feed.</p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-2xl p-4 text-white shadow-sm" style={{ backgroundColor: FOREST }}>
            <p className="font-body text-[11px] font-bold uppercase tracking-wide opacity-70">Average firmness · {fmtD(latestDate)}</p>
            <p className="font-display text-3xl font-bold mt-0.5">{avg} <span className="text-lg font-semibold opacity-80">{unit}</span></p>
            <p className="font-body text-[10px] opacity-70">avg of {lNums.length} green{lNums.length !== 1 ? 's' : ''}</p>
          </div>
          {chartPts.length >= 2 && (
            <div className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
              <p className="font-display text-base font-semibold mb-2" style={{ color: INK }}>Firmness trend</p>
              <TrailingOverlayChart points={chartPts} unit={unit} guides={guidesFor(courseInfo, 'firmness')} />
            </div>
          )}
          <div className="bg-white rounded-2xl border border-black/5 shadow-sm overflow-hidden">
            <button onClick={() => setHistOpen((o) => !o)} className="w-full flex items-center justify-between px-4 py-3 text-left">
              <span className="font-body text-sm font-semibold" style={{ color: FOREST }}>All readings · {rows.length}</span>
              <span className="flex items-center gap-1.5 font-body text-[11px] font-semibold" style={{ color: INK_3 }}>{histOpen ? 'Hide' : 'View'} <ChevronDown size={15} style={{ transform: histOpen ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }} /></span>
            </button>
            {histOpen && (
              <div className="px-4 pb-4 pt-1 border-t border-black/5 space-y-0">
                {byDateSorted.map((f, i) => (
                  <div key={f.id || i} className="flex items-center justify-between py-1.5 border-b last:border-0" style={{ borderColor: 'rgba(0,0,0,0.05)' }}>
                    <span className="font-body text-[13px] flex-1 min-w-0 truncate" style={{ color: INK }}>{f.area}</span>
                    <span className="font-body text-[12px] w-16 text-right shrink-0" style={{ color: INK_3 }}>{fmtD(f.date)}</span>
                    <span className="font-body text-[13px] font-semibold tnum w-24 text-right shrink-0" style={{ color: FOREST }}>{Number(f.firmness)} {unit}</span>
                    {manage && onDelete && f.id && (
                      <button onClick={() => { if (typeof window === 'undefined' || window.confirm('Delete this firmness reading?')) onDelete(f.id) }} className="ml-2 shrink-0 text-slate-300 hover:text-red-500" aria-label="Delete reading"><Trash2 size={14} /></button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function FieldDataHub({ clippings, speeds, firmness = [], practices = [], scouting, daily, turf, saveTurfCourse, course = '', onClip, onClipDel, onSpeed, onSpeedUpd, onSpeedDel, onScout, onScoutUpd, onScoutDel }) {
  const [tab, setTab] = useState('moisture')
  const [qrOpen, setQrOpen] = useState(false)
  const tabs = [['moisture', 'Moisture'], ['clippings', 'Clipping Yields'], ['speed', 'Greens Speed'], ['scouting', 'Scouting']]

  // The course comes from the global course bar; scope the area pickers to it.
  const cTok = (s) => String(s || '').trim().split(/\s+/)[0].toLowerCase()
  const areas = !course ? turf.areas : Object.fromEntries(Object.entries(turf.areas || {}).filter(([name]) => cTok(name) === cTok(course)))

  return (
    <div>
      <div className="flex items-center justify-between gap-3 flex-wrap mb-1">
        <div>
          <h2 className="font-display text-lg font-semibold" style={{ color: INK }}>Field Data</h2>
          <p className="font-body text-xs" style={{ color: INK_3 }}>Everything the crew records on morning rounds — in one place.</p>
        </div>
        <button onClick={() => setQrOpen(true)} className="font-body text-xs font-bold px-3.5 py-2 rounded-full flex items-center gap-1.5 text-white" style={{ backgroundColor: FOREST }}>
          <QrCode size={14} /> Crew QR
        </button>
      </div>

      <div className="flex gap-1.5 mt-4 mb-4 flex-wrap">
        {tabs.map(([k, lab]) => (
          <button key={k} onClick={() => setTab(k)} className="font-body text-sm font-bold px-4 py-2 rounded-full transition"
            style={tab === k ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: INK_2, border: `1px solid ${HAIR}` }}>{lab}</button>
        ))}
      </div>

      {tab === 'moisture' && <WettingAgent key={course || 'all'} daily={daily} areas={areas} courseInfo={turf.courseInfo} location={turf.location} onSaveCourse={saveTurfCourse} initialView="read" courseFilter={course} />}
      {tab === 'clippings' && <ClippingsTab key={course || 'all'} clippings={clippings} areas={areas} courseInfo={turf.courseInfo} onSaveCourse={saveTurfCourse} onAddMany={onClip} onDelete={onClipDel} courseFilter={course} />}
      {tab === 'speed' && <GreensSpeedTab key={course || 'all'} speeds={speeds} firmness={firmness} practices={practices} courseInfo={turf.courseInfo} onSaveCourse={saveTurfCourse} onAddMany={onSpeed} onUpdate={onSpeedUpd} onDelete={onSpeedDel} courseFilter={course} />}
      {tab === 'scouting' && <ScoutingTab key={course || 'all'} scouting={scouting} areas={areas} courseInfo={turf.courseInfo} onAdd={onScout} onUpdate={onScoutUpd} onDelete={onScoutDel} courseFilter={course} />}

      {qrOpen && <DataQRModal courseInfo={turf.courseInfo} saveCourse={saveTurfCourse} onClose={() => setQrOpen(false)} />}
    </div>
  )
}

function TurfPerformanceModule({ user, nav, hideChrome, course = '', onAppNav }) {
  const [route, setRoute] = useState(nav?.route || 'dashboard')
  useEffect(() => { if (nav?.route) setRoute(nav.route) }, [nav])
  // Scope the areas passed to each tab to the selected course, so the course bar
  // filters what the agronomy screens show and enter. Honors each area's Course
  // tag ('both' shows everywhere), same rule the rest of the app uses.
  const scopeAreas = (areas) => (!course ? areas : Object.fromEntries(Object.entries(areas || {}).filter(([n]) => areaInCourse(areas, n, course))))
  const [turf, setTurf] = useState({ location: null, sheets: [], products: [], areas: {} })
  const [daily, setDaily] = useState([])
  const [clippings, setClippings] = useState([])
  const [practices, setPractices] = useState([])
  const [soilTests, setSoilTests] = useState([])
  const [speeds, setSpeeds] = useState([])
  const [firmness, setFirmness] = useState([])
  const [firmnessErr, setFirmnessErr] = useState('')
  const [scouting, setScouting] = useState([])
  const [soilSeries, setSoilSeries] = useState([])
  const [loadingTurf, setLoadingTurf] = useState(true)

  useEffect(() => {
    (async () => {
      setLoadingTurf(true)
      try {
        const [settings, sheets, products, clips, pracs, soils, spds, scts] = await Promise.all([db.fetchSettings(), db.fetchSheets(), db.fetchProducts(), db.fetchClippings().catch(() => []), db.fetchCulturalPractices().catch(() => []), db.fetchSoilTests().catch(() => []), db.fetchGreensSpeeds().catch(() => []), db.fetchScouting().catch(() => [])])
        // Prefer the grasses actually on site (from onboarding) for the pickers;
        // fall back to the full library when the club hasn't selected any yet.
        const siteGrasses = settings.courseInfo?.siteGrasses || []
        const grassChoices = siteGrasses.length ? siteGrasses : (settings.grassTypes || [])
        setTurf({ location: settings.location, sheets, products, areas: settings.areas, grassTypes: grassChoices, soilTypes: settings.soilTypes || [], courseInfo: settings.courseInfo || {} })
        setClippings(clips)
        setPractices(pracs)
        setSoilTests(soils)
        setSpeeds(spds)
        setScouting(scts)
        db.fetchGreensFirmness().then((f) => { setFirmness(f); setFirmnessErr('') }).catch((e) => { console.error(e); setFirmnessErr('Couldn’t load firmness readings — reload to try again.') })
        if (settings.location?.lat != null) {
          const { lat, lng } = settings.location
          // Season archive + forecast merged: the archive lags a few days and has
          // no future, so we patch it with the forecast (recent + next ~14 days).
          // That keeps season GDD current and lets Growth-Reg project a reapply date.
          try {
            const wxData = await fetchWeather(lat, lng)
            let season = []
            try { season = await fetchSeasonDaily(lat, lng) } catch { /* ignore */ }
            let merged = mergeDaily(season, dailyFromForecastBlock(wxData))
            // US courses: overlay the NWS blend (NBM) so forecast highs match
            // what the crew sees on their phones. No-ops outside CONUS.
            try { const nbm = await fetchNbmForecast(lat, lng); merged = overlayForecastTemps(merged, nbm) } catch { /* keep default */ }
            setDaily(merged)
          } catch { try { setDaily(await fetchSeasonDaily(lat, lng)) } catch (e) { console.error(e) } }
          try { setSoilSeries(await fetchBreakdownTemps(lat, lng)) } catch (e) { console.error(e) }
        }
      } catch (e) { console.error(e) }
      setLoadingTurf(false)
    })()
  }, [])

  async function reloadClippings() {
    try { setClippings(await db.fetchClippings()) } catch (e) { console.error(e) }
  }
  async function reloadPractices() {
    try { setPractices(await db.fetchCulturalPractices()) } catch (e) { console.error(e) }
  }
  async function reloadSoilTests() {
    try { setSoilTests(await db.fetchSoilTests()) } catch (e) { console.error(e) }
  }
  async function reloadSpeeds() {
    try { setSpeeds(await db.fetchGreensSpeeds()) } catch (e) { console.error(e) }
  }
  async function reloadScouting() {
    try { setScouting(await db.fetchScouting()) } catch (e) { console.error(e) }
  }
  async function reloadFirmness() {
    try { setFirmness(await db.fetchGreensFirmness()); setFirmnessErr('') } catch (e) { console.error(e); setFirmnessErr('Couldn’t load firmness readings — reload to try again.') }
  }
  // Save a patch onto courseInfo (e.g. tuned PGR curve targets) and persist.
  async function saveTurfCourse(patch) {
    const prev = turf.courseInfo || {}
    setTurf((t) => ({ ...t, courseInfo: { ...prev, ...patch } })) // optimistic
    try {
      const merged = await db.patchCourseInfo(patch) // merge just these keys
      setTurf((t) => ({ ...t, courseInfo: merged }))
    } catch (e) {
      console.error(e)
      setTurf((t) => ({ ...t, courseInfo: prev })) // roll back
      throw e // rethrow so callers show success only after the write resolves
    }
  }

  return (
    <div className="min-h-screen" style={{ backgroundColor: CREAM }}>
      {!hideChrome && (
        <div style={{ backgroundColor: FOREST }} className="text-white">
          <div className={`${PAGE} pt-5 pb-4`}>
            <div className="mb-4">
              <p className="font-display text-[10px] tracking-[0.25em] uppercase" style={{ color: GOLD }}>{turf.courseInfo?.clubName || 'Golf Club'}</p>
              <h1 className="font-display text-2xl font-semibold mt-0.5">Turf Performance</h1>
            </div>
            <div className="flex gap-1 font-body text-sm overflow-x-auto">
              {[['dashboard', 'Dashboard'], ['report', 'Weekly Report'], ['gdd', 'Growing Degree Days'], ['timing', 'Timing'], ['soil', 'Soil Tests'], ['clippings', 'Clipping Yields'], ['practices', 'Practices'], ['speed', 'Greens Speed'], ['hoc', 'Height of Cut'], ['scouting', 'Scouting'], ['timeline', 'Timeline'], ['knowledge', 'Reference']].map(([key, label]) => (
                <button key={key} onClick={() => setRoute(key)} className="px-3.5 py-1.5 rounded-full font-medium transition whitespace-nowrap" style={route === key ? { backgroundColor: 'rgba(255,255,255,0.12)', color: 'white' } : { color: 'rgba(255,255,255,0.5)' }}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className={`${PAGE} pb-24 pt-6`}>
        {route === 'dashboard' && (
          loadingTurf ? <div className="pt-10 flex justify-center"><Loader2 className="animate-spin text-slate-300" size={26} /></div>
          : <TurfDashboard daily={daily} sheets={turf.sheets} products={turf.products} areas={scopeAreas(turf.areas)} clippings={clippings} soilTests={soilTests} practices={practices} speeds={speeds} soilSeries={soilSeries} courseInfo={turf.courseInfo || {}} hasLocation={turf.location?.lat != null} onGo={setRoute} />
        )}
        {route === 'knowledge' && <KnowledgeTab courseInfo={turf.courseInfo} products={turf.products} />}
        {route === 'brief' && (
          loadingTurf ? <div className="pt-10 flex justify-center"><Loader2 className="animate-spin text-slate-300" size={26} /></div>
          : <TurfBrief daily={daily} clippings={clippings} speeds={speeds} soilTests={soilTests} sheets={turf.sheets} practices={practices} products={turf.products} areas={turf.areas} courseInfo={turf.courseInfo} course={course} location={turf.location} onSaveCourse={saveTurfCourse} />
        )}
        {route === 'report' && (
          loadingTurf ? <div className="pt-10 flex justify-center"><Loader2 className="animate-spin text-slate-300" size={26} /></div>
          : <WeeklyReport daily={daily} clippings={clippings} practices={practices} speeds={speeds} areas={turf.areas} courseInfo={turf.courseInfo} onSaveCourse={saveTurfCourse} userEmail={user?.email} userName={user?.fullName} courseFilter={course} />
        )}
        {route === 'hoc' && (
          loadingTurf ? <div className="pt-10 flex justify-center"><Loader2 className="animate-spin text-slate-300" size={26} /></div>
          : <div className="max-w-3xl">
              <h2 className="font-display text-lg font-semibold text-slate-900 mb-1">Height of Cut</h2>
              <p className="font-body text-xs text-slate-400 mb-3">Your maintained height of cut per surface. Edited here or on the Weekly Report — both stay in sync.</p>
              <HocEditor courseInfo={turf.courseInfo} areas={scopeAreas(turf.areas)} practices={practices} onSaveCourse={saveTurfCourse} />
            </div>
        )}
        {route === 'gdd' && (
          loadingTurf ? <div className="pt-10 flex justify-center"><Loader2 className="animate-spin text-slate-300" size={26} /></div>
          : <GddGrowthTab
              daily={daily} clippings={clippings} sheets={turf.sheets} products={turf.products}
              areas={turf.areas} scopedAreas={scopeAreas(turf.areas)} hasLocation={turf.location?.lat != null}
              courseInfo={turf.courseInfo} course={course}
              onSaveTargets={(pgrTargets) => saveTurfCourse({ pgrTargets })} onSaveCourse={saveTurfCourse} />
        )}
        {route === 'wetting' && (
          loadingTurf ? <div className="pt-10 flex justify-center"><Loader2 className="animate-spin text-slate-300" size={26} /></div>
          : <WettingAgent daily={daily} areas={scopeAreas(turf.areas)} courseInfo={turf.courseInfo} location={turf.location} onSaveCourse={saveTurfCourse} courseFilter={course} onAppNav={onAppNav} />
        )}
        {route === 'data' && (
          loadingTurf ? <div className="pt-10 flex justify-center"><Loader2 className="animate-spin text-slate-300" size={26} /></div>
          : <FieldDataHub
              clippings={clippings} speeds={speeds} firmness={firmness} practices={practices} scouting={scouting} daily={daily} turf={turf} saveTurfCourse={saveTurfCourse} course={course}
              onClip={async (list) => { await db.addClippings(list); await reloadClippings() }}
              onClipDel={async (id) => { await db.deleteClipping(id); await reloadClippings() }}
              onSpeed={async (list) => { await db.addGreensSpeeds(list); await reloadSpeeds() }}
              onSpeedUpd={async (id, patch) => { await db.updateGreensSpeed(id, patch); await reloadSpeeds() }}
              onSpeedDel={async (id) => { await db.deleteGreensSpeed(id); await reloadSpeeds() }}
              onScout={async (s) => { await db.addScouting(s); await reloadScouting() }}
              onScoutUpd={async (id, patch) => { await db.updateScouting(id, patch); await reloadScouting() }}
              onScoutDel={async (id) => { await db.deleteScouting(id); await reloadScouting() }}
            />
        )}
        {route === 'clippings' && (
          loadingTurf ? <div className="pt-10 flex justify-center"><Loader2 className="animate-spin text-slate-300" size={26} /></div>
          : <ClippingsTab clippings={clippings} areas={turf.areas} courseInfo={turf.courseInfo} onSaveCourse={saveTurfCourse}
              onAddMany={async (list) => { await db.addClippings(list); await reloadClippings() }}
              onDelete={async (id) => { await db.deleteClipping(id); await reloadClippings() }} />
        )}
        {route === 'timing' && (
          loadingTurf ? <div className="pt-10 flex justify-center"><Loader2 className="animate-spin text-slate-300" size={26} /></div>
          : <TimingTab soilSeries={soilSeries} hasLocation={turf.location?.lat != null} products={turf.products} />
        )}
        {route === 'soil' && (
          loadingTurf ? <div className="pt-10 flex justify-center"><Loader2 className="animate-spin text-slate-300" size={26} /></div>
          : <SoilLabScreen course={course}
              soilTab={<SoilTestsTab soilTests={soilTests} areas={scopeAreas(turf.areas)} grassTypes={turf.grassTypes || []} soilTypes={turf.soilTypes || []} courseInfo={turf.courseInfo} courseFilter={course}
                onAdd={async (t) => { await db.addSoilTest(t); await reloadSoilTests() }}
                onUpdate={async (t) => { await db.updateSoilTest(t); await reloadSoilTests() }}
                onDelete={async (id) => { await db.deleteSoilTest(id); await reloadSoilTests() }} />}
              omTab={<OrganicMatterTab courseInfo={turf.courseInfo} onSaveCourse={saveTurfCourse} courseFilter={course} />}
            />
        )}
        {route === 'practices' && (
          loadingTurf ? <div className="pt-10 flex justify-center"><Loader2 className="animate-spin text-slate-300" size={26} /></div>
          : <PracticesTab practices={practices} areas={scopeAreas(turf.areas)}
              onAddMany={async (list) => { await db.addCulturalPractices(list); await reloadPractices() }}
              onDelete={async (id) => { await db.deleteCulturalPractice(id); await reloadPractices() }} />
        )}
        {route === 'speed' && (
          loadingTurf ? <div className="pt-10 flex justify-center"><Loader2 className="animate-spin text-slate-300" size={26} /></div>
          : <GreensSpeedTab speeds={speeds} courseInfo={turf.courseInfo} onSaveCourse={saveTurfCourse}
              onAddMany={async (list) => { await db.addGreensSpeeds(list); await reloadSpeeds() }}
              onUpdate={async (id, patch) => { await db.updateGreensSpeed(id, patch); await reloadSpeeds() }}
              onDelete={async (id) => { await db.deleteGreensSpeed(id); await reloadSpeeds() }} />
        )}
        {route === 'firmness' && (
          loadingTurf ? <div className="pt-10 flex justify-center"><Loader2 className="animate-spin text-slate-300" size={26} /></div>
          : <FirmnessPage firmness={firmness} courseInfo={turf.courseInfo} courseFilter={course} areas={turf.areas} manage={canManage(user?.role)} err={firmnessErr}
              onAdd={async (row) => { await db.addGreensFirmness([row]); await reloadFirmness() }}
              onDelete={async (id) => { await db.deleteGreensFirmness(id); await reloadFirmness() }} />
        )}
        {route === 'scouting' && (
          loadingTurf ? <div className="pt-10 flex justify-center"><Loader2 className="animate-spin text-slate-300" size={26} /></div>
          : <ScoutingTab scouting={scouting} areas={turf.areas} courseInfo={turf.courseInfo}
              onAdd={async (s) => { await db.addScouting(s); await reloadScouting() }}
              onUpdate={async (id, patch) => { await db.updateScouting(id, patch); await reloadScouting() }}
              onDelete={async (id) => { await db.deleteScouting(id); await reloadScouting() }} />
        )}
        {route === 'timeline' && (
          loadingTurf ? <div className="pt-10 flex justify-center"><Loader2 className="animate-spin text-slate-300" size={26} /></div>
          : <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 mb-1">Season Timeline</h2>
              <p className="font-body text-xs text-slate-400 mb-3">Everything you did this season on one dated line — sprays, topdressing, aeration and scouting. Overlay the story behind the trends.</p>
              <div className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
                <SeasonTimeline sheets={turf.sheets} practices={practices} scouting={scouting} courseFilter={course} />
              </div>
            </div>
        )}
      </div>
    </div>
  )
}

// ── SCOUTING LOG ────────────────────────────────────────────────────────────
// Snap and tag what you find on the course — disease, weeds, insects, wear —
// with a photo, area, date and notes. Builds a searchable scouting history.
const SCOUT_KINDS = ['Disease', 'Weed', 'Insect', 'Wear', 'Nutrient', 'Other']
const SCOUT_KIND_STYLE = {
  Disease: { bg: '#FDE7E4', fg: '#B23A2E' }, Weed: { bg: '#E4EFE5', fg: '#2E7D46' },
  Insect: { bg: '#FEF3DD', fg: '#92660D' }, Wear: { bg: '#EEF2F7', fg: '#475569' },
  Nutrient: { bg: '#E8EEF6', fg: '#3A6187' }, Other: { bg: '#F1F5F9', fg: '#64748B' },
}
// Downscale/compress a picked image file to a data URL (shared by add + edit).
function compressScoutPhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const img = new window.Image()
      img.onload = () => {
        const scale = Math.min(1, 1400 / img.width)
        const w = Math.round(img.width * scale), h = Math.round(img.height * scale)
        const c = document.createElement('canvas'); c.width = w; c.height = h
        c.getContext('2d').drawImage(img, 0, 0, w, h)
        resolve(c.toDataURL('image/jpeg', 0.72))
      }
      img.onerror = reject
      img.src = reader.result
    }
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

function ScoutingTab({ scouting = [], areas = {}, courseInfo = {}, onAdd, onUpdate, onDelete }) {
  const areaKeys = Object.keys(areas)
  const [form, setForm] = useState({ area: areaKeys[0] || '', date: localDateISO(), kind: 'Disease', target: '', severity: '', notes: '', photo: '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [filter, setFilter] = useState('All')
  const [selected, setSelected] = useState(null) // observation open in the detail/edit modal
  const fileRef = useRef(null)

  const pickPhoto = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try { const url = await compressScoutPhoto(file); setForm((f) => ({ ...f, photo: url })) } catch (err) { console.error(err) }
  }

  const save = async () => {
    if (!form.area && areaKeys.length) { /* allow blank if no areas */ }
    setBusy(true); setErr('')
    try { await onAdd(form); setForm({ area: form.area, date: localDateISO(), kind: form.kind, target: '', severity: '', notes: '', photo: '' }) }
    catch (e) { console.error(e); setErr('Could not save this observation — check your connection and try again.') }
    setBusy(false)
  }

  const list = filter === 'All' ? scouting : scouting.filter((s) => s.kind === filter)

  return (
    <div className="pt-2 pb-10">
      <SectionHeader title="Scouting" subtitle="Photo-log what you find — disease, weeds, insects, wear — by area and date" />

      <Card className="mt-2">
        <p className="font-display text-base font-semibold text-slate-900 mb-3">Log an observation</p>
        <div className="grid grid-cols-2 gap-3">
          <div><FieldLabel>Area</FieldLabel><Select value={form.area} onChange={(v) => setForm({ ...form, area: v })} options={areaKeys} placeholder="Area…" /></div>
          <div><FieldLabel>Date</FieldLabel><input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-base font-body bg-white" /></div>
        </div>
        <div className="grid grid-cols-2 gap-3 mt-3">
          <div><FieldLabel>Type</FieldLabel><SearchSelect value={form.kind} options={SCOUT_KINDS} onPick={(v) => setForm({ ...form, kind: v })} sort={false} /></div>
          <div><FieldLabel>Severity</FieldLabel><SearchSelect value={form.severity} options={['', 'Low', 'Moderate', 'High']} onPick={(v) => setForm({ ...form, severity: v })} sort={false} /></div>
        </div>
        <div className="mt-3"><FieldLabel>What is it? (e.g. Dollar Spot, Poa Annua)</FieldLabel><input value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-base font-body bg-white" /></div>
        <div className="mt-3"><FieldLabel>Notes</FieldLabel><textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-base font-body bg-white" style={{ resize: 'vertical' }} /></div>
        <input ref={fileRef} type="file" accept="image/*" onChange={pickPhoto} className="hidden" />
        <div className="mt-3 flex items-center gap-3">
          {form.photo ? (
            <div className="relative">
              <img src={form.photo} alt="" className="w-20 h-20 rounded-lg object-cover border border-slate-200" />
              <button onClick={() => setForm({ ...form, photo: '' })} className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-white border border-slate-200 shadow flex items-center justify-center text-red-500"><X size={13} /></button>
            </div>
          ) : (
            <button onClick={() => fileRef.current?.click()} className="font-body text-xs font-bold px-3.5 py-2.5 rounded-xl border flex items-center gap-1.5" style={{ color: FERN, borderColor: '#E2E8F0' }}><ImageIcon size={14} /> Add photo</button>
          )}
          <button onClick={save} disabled={busy} className="ml-auto font-body text-sm font-bold px-5 py-2.5 rounded-full text-white disabled:opacity-50" style={{ backgroundColor: FOREST }}>{busy ? 'Saving…' : 'Log it'}</button>
        </div>
        {err && <p className="font-body text-[12px] text-red-600 mt-2">{err}</p>}
      </Card>

      <div className="flex gap-1.5 overflow-x-auto pb-1 mt-4">
        {['All', ...SCOUT_KINDS].map((k) => (
          <button key={k} onClick={() => setFilter(k)} className="font-body text-[11px] font-bold px-3 py-1.5 rounded-full whitespace-nowrap transition" style={filter === k ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid #E2E8F0' }}>{k}</button>
        ))}
      </div>

      {list.length === 0 ? (
        <Card><p className="font-body text-sm text-slate-400 text-center py-8">No observations yet. Snap a photo of anything you spot on the course.</p></Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {list.map((s) => {
            const st = SCOUT_KIND_STYLE[s.kind] || SCOUT_KIND_STYLE.Other
            return (
              <button key={s.id} onClick={() => setSelected(s)} className="text-left bg-white rounded-2xl border border-black/5 shadow-sm overflow-hidden hover:shadow-md transition">
                {s.photo && <img src={s.photo} alt="" className="w-full h-44 object-cover" />}
                <div className="p-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-body text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: st.bg, color: st.fg }}>{s.kind}</span>
                    {s.target && <span className="font-body text-sm font-bold text-slate-900">{s.target}</span>}
                    {s.severity && <span className="font-body text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: '#F1F5F9', color: '#64748B' }}>{s.severity}</span>}
                    <span className="ml-auto font-body text-[11px] font-bold shrink-0" style={{ color: FERN }}>Open ›</span>
                  </div>
                  <p className="font-body text-[11px] text-slate-400 mt-1">{[s.area, fmtDate(s.date)].filter(Boolean).join(' · ')}</p>
                  {s.notes && <p className="font-body text-[13px] text-slate-600 mt-1.5 whitespace-pre-wrap line-clamp-2">{s.notes}</p>}
                </div>
              </button>
            )
          })}
        </div>
      )}

      {selected && (
        <ScoutingDetail obs={selected} areaKeys={areaKeys} onClose={() => setSelected(null)}
          onSave={async (patch) => { await onUpdate(selected.id, patch); setSelected((cur) => cur ? { ...cur, ...patch } : cur) }}
          onDelete={async () => { await onDelete(selected.id); setSelected(null) }} />
      )}
    </div>
  )
}

// Detail / edit view for one scouting observation — big photo, all fields
// editable, replace/remove the photo, or delete the observation.
function ScoutingDetail({ obs, areaKeys = [], onClose, onSave, onDelete }) {
  const [d, setD] = useState(obs)
  const [dirty, setDirty] = useState(false)
  // The photo is a big base64 string; only re-send it when it actually changed,
  // so editing just the notes doesn't re-upload a 1-2 MB image every time.
  const [photoDirty, setPhotoDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [zoom, setZoom] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const fileRef = useRef(null)
  const set = (patch) => { setD((p) => ({ ...p, ...patch })); setDirty(true) }
  const setPhoto = (url) => { set({ photo: url }); setPhotoDirty(true) }
  const replacePhoto = async (e) => {
    const file = e.target.files?.[0]; e.target.value = ''
    if (!file) return
    try { const url = await compressScoutPhoto(file); setPhoto(url) } catch (err) { console.error(err) }
  }
  const save = async () => {
    setSaving(true)
    try {
      const patch = { area: d.area, date: d.date, kind: d.kind, target: d.target, severity: d.severity, notes: d.notes }
      if (photoDirty) patch.photo = d.photo
      await onSave(patch)
      setDirty(false); setPhotoDirty(false)
    } catch (e) { console.error(e) }
    setSaving(false)
  }
  const inp = 'w-full border border-slate-200 rounded-xl px-3 py-2 text-base font-body bg-white'

  return (
    <div className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center p-3 sm:p-4" style={{ backgroundColor: 'rgba(26,26,22,0.5)' }} onClick={onClose}>
      <div className="bg-white rounded-2xl w-full sm:max-w-2xl shadow-2xl max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 sticky top-0 bg-white z-10" style={{ borderBottom: '1px solid #EEF0EC' }}>
          <p className="font-display text-base font-bold" style={{ color: FOREST }}>Observation</p>
          <div className="flex items-center gap-2">
            <button onClick={save} disabled={!dirty || saving} className="font-body text-xs font-bold px-3.5 py-1.5 rounded-full text-white flex items-center gap-1.5 disabled:opacity-40" style={{ backgroundColor: FOREST }}>{saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Save</button>
            <button onClick={onClose} className="text-slate-400"><X size={18} /></button>
          </div>
        </div>
        <div className="p-4">
          {d.photo ? (
            <div className="relative mb-3">
              <img src={d.photo} alt="" onClick={() => setZoom(true)} className="w-full max-h-[46vh] object-contain rounded-xl bg-slate-50 cursor-zoom-in" />
              <div className="absolute top-2 right-2 flex gap-1.5">
                <button onClick={() => fileRef.current?.click()} className="font-body text-[11px] font-bold px-2.5 py-1 rounded-full bg-white/90 shadow" style={{ color: FOREST }}>Replace</button>
                <button onClick={() => setPhoto('')} className="font-body text-[11px] font-bold px-2.5 py-1 rounded-full bg-white/90 shadow text-red-500">Remove</button>
              </div>
              <p className="font-body text-[10px] text-slate-400 mt-1 text-center">Tap the photo to zoom in</p>
            </div>
          ) : (
            <button onClick={() => fileRef.current?.click()} className="w-full mb-3 py-8 rounded-xl border-2 border-dashed flex flex-col items-center gap-2" style={{ borderColor: '#E2E8F0', color: FERN }}><ImageIcon size={22} /> <span className="font-body text-sm font-bold">Add a photo</span></button>
          )}
          <input ref={fileRef} type="file" accept="image/*" onChange={replacePhoto} className="hidden" />

          <div className="grid grid-cols-2 gap-3">
            <div><FieldLabel>Area</FieldLabel><Select value={d.area} onChange={(v) => set({ area: v })} options={areaKeys} placeholder="Area…" /></div>
            <div><FieldLabel>Date</FieldLabel><input type="date" value={d.date || ''} onChange={(e) => set({ date: e.target.value })} className={inp} /></div>
          </div>
          <div className="grid grid-cols-2 gap-3 mt-3">
            <div><FieldLabel>Type</FieldLabel><SearchSelect value={d.kind} options={SCOUT_KINDS} onPick={(v) => set({ kind: v })} sort={false} /></div>
            <div><FieldLabel>Severity</FieldLabel><SearchSelect value={d.severity} options={['', 'Low', 'Moderate', 'High']} onPick={(v) => set({ severity: v })} sort={false} /></div>
          </div>
          <div className="mt-3"><FieldLabel>What is it?</FieldLabel><input value={d.target} onChange={(e) => set({ target: e.target.value })} className={inp} placeholder="e.g. Dollar Spot" /></div>
          <div className="mt-3"><FieldLabel>Notes</FieldLabel><textarea value={d.notes} onChange={(e) => set({ notes: e.target.value })} rows={4} className={inp} style={{ resize: 'vertical' }} placeholder="Add detail — what you saw, conditions, what you did…" /></div>

          <div className="mt-4 flex items-center">
            {!confirmDel ? (
              <button onClick={() => setConfirmDel(true)} className="font-body text-xs font-bold px-3 py-2 rounded-full flex items-center gap-1.5" style={{ color: '#B91C1C', border: '1px solid #F3C6C6' }}><Trash2 size={13} /> Delete</button>
            ) : (
              <div className="flex items-center gap-2"><span className="font-body text-[12px] text-slate-500">Delete this observation?</span><button onClick={onDelete} className="font-body text-xs font-bold px-3 py-2 rounded-full text-white" style={{ backgroundColor: '#DC2626' }}>Yes, delete</button><button onClick={() => setConfirmDel(false)} className="font-body text-xs font-bold px-3 py-2 rounded-full text-slate-500 border border-slate-200">Keep</button></div>
            )}
            {dirty && <span className="ml-auto font-body text-[11px] text-amber-600">Unsaved changes</span>}
          </div>
        </div>
      </div>
      {zoom && d.photo && (
        // stopPropagation so tapping to zoom back out doesn't bubble to the
        // outer backdrop's onClose and exit the whole observation.
        <div className="fixed inset-0 z-[1100] flex items-center justify-center p-2 bg-black/90" onClick={(e) => { e.stopPropagation(); setZoom(false) }}>
          <img src={d.photo} alt="" className="max-w-full max-h-full object-contain" />
          <button onClick={(e) => { e.stopPropagation(); setZoom(false) }} className="absolute top-4 right-4 text-white/80"><X size={26} /></button>
        </div>
      )}
    </div>
  )
}

// ── GDD + GROWTH-REG TRACKER ────────────────────────────────────────────────
// ── Knowledge Center ─────────────────────────────────────────────────────────
// Reference library: turf disease/weed/insect profiles + the essential plant
// nutrients. Profiles share ids with the risk models so they can cross-link.
const KIND_STYLE = {
  Grass: { bg: '#E4EFE5', fg: '#2E7D46' },
  Disease: { bg: '#FDE7E4', fg: '#B23A2E' },
  Weed: { bg: '#FCEFD2', fg: '#9A6B12' },
  Insect: { bg: '#EDE6FA', fg: '#6D4AC2' },
}
// Field labels read differently for a grass than for a pest.
const KIND_LABELS = {
  Grass: { favoredBy: 'Adaptation & climate', identify: 'How to identify', manage: 'Management & culture' },
  _default: { favoredBy: 'Favored by', identify: 'How to identify', manage: 'How to manage' },
}
const TIER_STYLE = {
  Primary: { bg: '#E4EFE5', fg: FERN },
  Secondary: { bg: '#EAF1F6', fg: '#2B6C8F' },
  Micro: { bg: '#F1EEE6', fg: '#8A7A4C' },
}
function KnowledgeTab({ courseInfo, products = [] }) {
  const [sub, setSub] = useState('pests') // 'pests' | 'nutrients'
  const [q, setQ] = useState('')
  const [kind, setKind] = useState('All')
  const [openId, setOpenId] = useState(null)
  const [fungAll, setFungAll] = useState(false)
  const [ownedOnly, setOwnedOnly] = useState(false)
  const openProfile = (id) => { setFungAll(false); setOwnedOnly(false); setOpenId(id) }
  const club = (courseInfo?.siteGrasses || []).map((g) => String(g).toLowerCase())
  const applies = (grasses) => !club.length || grasses.includes('any') || grasses.some((tok) => club.some((g) => g.includes(tok)))
  const term = q.trim().toLowerCase()

  const pests = PROFILES
    .filter((p) => kind === 'All' || p.kind === kind)
    .filter((p) => !term || `${p.name} ${p.pathogen} ${p.blurb}`.toLowerCase().includes(term))
  const nutrients = NUTRIENTS.filter((n) => !term || `${n.name} ${n.sym} ${n.role}`.toLowerCase().includes(term))

  return (
    <div className="space-y-4">
      <div>
        <p className="font-display text-lg font-semibold text-slate-900">Reference</p>
        <p className="font-body text-[11px] text-slate-400">Turfgrass, disease, weed &amp; insect profiles and the essential plant nutrients — what it is, what favors it, and what to do.</p>
      </div>

      <div className="flex gap-2">
        {[['pests', 'Diseases & Pests'], ['nutrients', 'Nutrients']].map(([k, label]) => (
          <button key={k} onClick={() => { setSub(k); setOpenId(null); setQ('') }} className="font-body text-xs font-bold px-3.5 py-2 rounded-full transition" style={sub === k ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>{label}</button>
        ))}
      </div>

      <div className="relative">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-300" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={sub === 'pests' ? 'Search grasses, diseases, weeds, insects…' : 'Search nutrients…'} className="w-full border border-slate-200 rounded-xl pl-9 pr-3 py-2.5 text-sm font-body" />
      </div>

      {sub === 'pests' ? (
        <>
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {['All', 'Grass', 'Disease', 'Weed', 'Insect'].map((k) => (
              <button key={k} onClick={() => setKind(k)} className="font-body text-[11px] font-bold px-3 py-1.5 rounded-full whitespace-nowrap transition" style={kind === k ? { backgroundColor: FERN, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>{k === 'All' ? 'All' : k === 'Grass' ? 'Grasses' : `${k}s`}</button>
            ))}
          </div>
          <div className="space-y-2.5">
            {pests.map((p) => {
              const open = openId === p.id
              const ks = KIND_STYLE[p.kind] || KIND_STYLE.Disease
              const relevant = applies(p.grasses)
              return (
                <div key={p.id} className="bg-white rounded-2xl border border-black/5 shadow-sm overflow-hidden" style={{ opacity: relevant ? 1 : 0.62 }}>
                  <button onClick={() => (open ? setOpenId(null) : openProfile(p.id))} className="w-full text-left p-4">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="font-display text-base font-semibold text-slate-900">{p.name}</span>
                      <span className="font-body text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0" style={{ backgroundColor: ks.bg, color: ks.fg }}>{p.kind}</span>
                    </div>
                    <p className="font-body text-[12px] text-slate-500">{p.blurb}</p>
                    {!relevant && <p className="font-body text-[10px] text-slate-400 mt-1">Not your turf types</p>}
                  </button>
                  {open && (
                    <div className="px-4 pb-4 -mt-1 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-body text-[11px] italic text-slate-400 min-w-0 truncate">{p.pathogen}</p>
                        <a href={photoSearchUrl(p)} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="font-body text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0 flex items-center gap-1" style={{ backgroundColor: '#EFF6FF', color: '#2563EB' }}>
                          <ImageIcon size={12} /> See photos ↗
                        </a>
                      </div>
                      {(() => { const kl = KIND_LABELS[p.kind] || KIND_LABELS._default; return (<>
                        <Kv label={kl.favoredBy} value={p.favoredBy} />
                        <Kv label={kl.identify} value={p.identify} />
                        <Kv label={kl.manage} value={p.manage} accent />
                      </>) })()}
                      {(() => {
                        const src = ratingsSourceFor(p.id)
                        if (!src) return null
                        const all = fungicidesFor(p.id, src).map((f) => ({ ...f, owned: ownedMatch(f, products) }))
                        const ownedCount = all.filter((f) => f.owned).length
                        const list = ownedOnly ? all.filter((f) => f.owned) : all
                        const shown = fungAll ? list : list.slice(0, 6)
                        return (
                          <div className="rounded-xl p-2.5" style={{ backgroundColor: '#F5F3FB' }}>
                            <div className="flex items-center justify-between gap-2 mb-1.5">
                              <p className="font-body text-[10px] font-bold uppercase tracking-wide" style={{ color: '#6D4AC2' }}>Rated fungicides · {src === 'Rutgers' ? 'Rutgers PPA-1 (pro)' : 'NC State (home lawn)'}</p>
                              {ownedCount > 0 && (
                                <button onClick={(e) => { e.stopPropagation(); setOwnedOnly((v) => !v) }} className="font-body text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0" style={ownedOnly ? { backgroundColor: '#2E7D46', color: 'white' } : { backgroundColor: '#DDEEDF', color: '#2E7D46' }}>{ownedOnly ? 'Showing yours' : `You have ${ownedCount}`}</button>
                              )}
                            </div>
                            <div className="space-y-1.5">
                              {shown.map((f, i) => {
                                const sc = f.score >= 3.5 ? { bg: '#DDEEDF', fg: '#2E7D46' } : f.score >= 2.5 ? { bg: '#FBF0D5', fg: '#9A6B12' } : { bg: '#EEF1F4', fg: '#64748B' }
                                return (
                                  <div key={i} className="flex items-center gap-2">
                                    <span className="font-body text-[11px] font-bold rounded px-1.5 py-0.5 shrink-0 w-9 text-center" style={{ backgroundColor: sc.bg, color: sc.fg }}>{f.rating}</span>
                                    <div className="min-w-0 flex-1">
                                      <p className="font-body text-[12px] font-semibold text-slate-800 truncate">{f.trade || f.ai}{f.owned && <span className="font-body text-[10px] font-bold ml-1.5" style={{ color: '#2E7D46' }}>✓ in library</span>}</p>
                                      <p className="font-body text-[10px] text-slate-400 truncate">{f.ai}{f.frac ? ` · FRAC ${f.frac}` : ''}{f.interval ? ` · every ${f.interval} d` : ''}</p>
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                            {list.length > 6 && (
                              <button onClick={(e) => { e.stopPropagation(); setFungAll((v) => !v) }} className="font-body text-[11px] font-bold mt-2" style={{ color: '#6D4AC2' }}>{fungAll ? 'Show fewer' : `Show all ${list.length}`}</button>
                            )}
                            <p className="font-body text-[10px] text-slate-400 mt-2">{src === 'Rutgers' ? 'Scale 1–4 (4 best), L = limited data. ' : 'Scale ++++ (best) to +. '}Rotate FRAC codes to prevent resistance. Always follow the label.</p>
                          </div>
                        )
                      })()}
                    </div>
                  )}
                </div>
              )
            })}
            {pests.length === 0 && <p className="font-body text-sm text-slate-400 text-center py-6">No matches.</p>}
          </div>
        </>
      ) : (
        <div className="space-y-2.5">
          {['Primary', 'Secondary', 'Micro'].map((tier) => {
            const list = nutrients.filter((n) => n.tier === tier)
            if (list.length === 0) return null
            return (
              <div key={tier}>
                <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-1.5 mt-1">{tier === 'Micro' ? 'Micronutrients' : tier === 'Primary' ? 'Primary macronutrients' : 'Secondary macronutrients'}</p>
                <div className="space-y-2">
                  {list.map((n) => {
                    const open = openId === n.sym
                    const ts = TIER_STYLE[n.tier]
                    return (
                      <div key={n.sym} className="bg-white rounded-2xl border border-black/5 shadow-sm overflow-hidden">
                        <button onClick={() => setOpenId(open ? null : n.sym)} className="w-full text-left p-3.5 flex items-center gap-3">
                          <span className="w-9 h-9 rounded-xl flex items-center justify-center font-display font-bold shrink-0" style={{ backgroundColor: ts.bg, color: ts.fg }}>{n.sym}</span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-body text-sm font-semibold text-slate-900">{n.name}</span>
                              <span className="font-body text-[9px] font-bold px-1.5 py-0.5 rounded-full" style={{ backgroundColor: '#F1F5F9', color: '#64748B' }}>{n.mobile ? 'mobile' : 'immobile'}</span>
                            </div>
                            <p className="font-body text-[11px] text-slate-500 truncate">{n.role}</p>
                          </div>
                        </button>
                        {open && (
                          <div className="px-3.5 pb-3.5 space-y-2.5">
                            <Kv label="What it does" value={n.role} />
                            <Kv label="Deficiency signs" value={n.deficiency} />
                            <Kv label="Common sources" value={n.sources} accent />
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      )}
      <p className="font-body text-[10px] text-slate-400">General agronomic reference — always follow the product label and your local extension recommendations.</p>
    </div>
  )
}
function Kv({ label, value, accent }) {
  return (
    <div className="rounded-xl p-2.5" style={{ backgroundColor: accent ? '#F0F6F2' : '#F8FAFC' }}>
      <p className="font-body text-[10px] font-bold uppercase tracking-wide mb-0.5" style={{ color: accent ? FERN : '#94A3B8' }}>{label}</p>
      <p className="font-body text-[12px] text-slate-700 leading-relaxed">{value}</p>
    </div>
  )
}

// Season GDD, plus GDD accumulated since each area's last growth-regulator
// application (base 32°F) against a reapply target — the Primo/Anuew model.
// GDD & Growth — the two sides of the same story on one screen: the GDD timing
// (when to reapply, per-product suppression curves) and the Growth Management
// read (clip volume vs. Growth Potential, program suppression).
function GddGrowthTab({ daily, clippings, sheets, products, areas, scopedAreas, hasLocation, courseInfo, course, onSaveTargets, onSaveCourse }) {
  const [tab, setTab] = useState('timing')
  return (
    <div>
      <div className="flex gap-1.5 mb-5">
        {[['timing', 'Timing'], ['growth', 'Growth']].map(([k, lab]) => (
          <button key={k} onClick={() => setTab(k)} className="font-body text-sm font-bold px-4 py-2 rounded-full transition"
            style={tab === k ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: INK_2, border: `1px solid ${HAIR}` }}>{lab}</button>
        ))}
      </div>
      {tab === 'timing'
        ? <GddPgrTab daily={daily} sheets={sheets} products={products} areas={scopedAreas} hasLocation={hasLocation} courseInfo={courseInfo} onSaveTargets={onSaveTargets} onSaveCourse={onSaveCourse} clippings={clippings} course={course} />
        : <Growth daily={daily} clippings={clippings} sheets={sheets} products={products} areas={areas} courseInfo={courseInfo} onSaveCourse={onSaveCourse} courseFilter={course} />}
    </div>
  )
}

function GddPgrTab({ daily, sheets, products, areas, hasLocation, courseInfo = {}, onSaveTargets, onSaveCourse, clippings = [], course = '' }) {
  const pgrTargets = courseInfo.pgrTargets || {}
  const [editTargets, setEditTargets] = useState(false)
  // The classic Primo model: 200 GDD, base 0°C. Temps are °F, so we accumulate
  // base 32°F and convert to °C (÷1.8) for display against this target. Both the
  // target and the reapply lead persist to courseInfo so they can be dialled in.
  const [target, setTarget] = useState(Number(courseInfo.gddTarget) > 0 ? Number(courseInfo.gddTarget) : 200)
  // Reapply lead: spray this many GDD before target so you're ahead of the
  // rebound growth surge, never chasing it after the spike.
  const [lead, setLead] = useState(courseInfo.gddLead != null ? Number(courseInfo.gddLead) : 20)
  useEffect(() => { if (Number(courseInfo.gddTarget) > 0) setTarget(Number(courseInfo.gddTarget)); if (courseInfo.gddLead != null) setLead(Number(courseInfo.gddLead)) }, [courseInfo.gddTarget, courseInfo.gddLead])
  const saveTarget2 = (v) => { setTarget(v); onSaveCourse?.({ gddTarget: v }) }
  const saveLead = (v) => { setLead(v); onSaveCourse?.({ gddLead: v }) }
  const reapplyAt = Math.max(1, target - lead)

  if (!hasLocation) {
    return <ComingSoonCard title="Set your location first" desc="Growing Degree Days come from your course location. Add your address in Spray Ops → Settings → Location, then come back." />
  }

  const gddSeries = gddFromDaily(daily)
  const seasonGdd = gddSeries.length ? gddSeries[gddSeries.length - 1].acc : 0
  // Season GDD counts observed days only (gddFromDaily caps at today), so the day
  // count is days of real weather since Jan 1 — not the forecast rows.
  const seasonDays = gddSeries.length
  const forecastGdd = Math.round((daily || []).filter((d) => d.date > localDateISO() && d.tMax != null && d.tMin != null).slice(0, 7).reduce((s, d) => s + Math.max(0, (d.tMax + d.tMin) / 2 - 50), 0))

  // Both PGRs and DMI (FRAC 3) fungicides suppress growth, so either resets the
  // clock — but only for areas actually running a PGR program (a DMI on the rough
  // shouldn't create a growth-reg task there).
  const supMap = suppressionMap(products)
  // A sheet marked sprayed but dated in the future (planned ahead) hasn't gone
  // out yet, so it must not reset the growth-reg clock until its own date.
  const todayIso = localDateISO()
  const appliedByDate = (s) => sheetApplied(s) && s.date && s.date <= todayIso
  const lastByArea = {}
  const areaHasPGR = {}
  ;(sheets || [])
    .filter(appliedByDate)
    .forEach((s) => {
      const sup = (s.products || []).filter((p) => supMap[p.product])
      if (sup.length === 0) return
      if (sup.some((p) => supMap[p.product] === 'pgr')) areaHasPGR[s.area] = true
      const dmiOnly = sup.every((p) => supMap[p.product] === 'dmi')
      if (!lastByArea[s.area] || s.date > lastByArea[s.area].date) lastByArea[s.area] = { date: s.date, products: sup.map((p) => p.product), dmiOnly }
    })
  Object.keys(lastByArea).forEach((a) => { if (!areaHasPGR[a]) delete lastByArea[a] })

  // For the curve model, track the LAST date EACH regulating product hit EACH
  // area — so a DMI and a PGR sprayed on different days each ride their own
  // curve, instead of the most recent spray hiding the earlier one.
  const regProdByArea = {} // { area: { productName: lastDate } }
  ;(sheets || []).filter(appliedByDate).forEach((s) => {
    ;(s.products || []).forEach((p) => {
      if (!supMap[p.product]) return
      const a = regProdByArea[s.area] = regProdByArea[s.area] || {}
      if (!a[p.product] || s.date > a[p.product]) a[p.product] = s.date
    })
  })

  const areaRows = Object.keys(areas).map((area) => {
    const last = lastByArea[area]
    const gddF = last ? gddSince(daily, last.date, 32) : null
    const gdd = gddF == null ? null : Math.round(gddF / 1.8) // °F-GDD → °C-GDD
    const pct = gdd != null && reapplyAt > 0 ? Math.min(100, Math.round((gdd / reapplyAt) * 100)) : 0
    let status = 'none'
    if (gdd != null) status = gdd >= reapplyAt ? 'due' : gdd >= reapplyAt * 0.85 ? 'soon' : 'ok'
    // Projected reapply date — remaining °C-GDD to the lead-adjusted point, back to °F.
    const est = gdd == null ? null : projectGddReachDate((reapplyAt - gdd) * 1.8, daily, 32, todayIso)
    return { area, last, gdd, pct, status, est }
  }).sort((a, b) => (b.gdd ?? -1) - (a.gdd ?? -1))

  const statusStyle = { due: { bg: '#FEE2E2', fg: '#B91C1C', label: 'Reapply now' }, soon: { bg: '#FEF3DD', fg: '#92660D', label: 'Soon' }, ok: { bg: '#E8F3EC', fg: FERN, label: 'On track' } }

  // Per-product suppression-curve model (GreenKeeper-style): for each area with a
  // regulating spray, walk each product's own curve at the area's GDD-since.
  const areaSurface = (name) => { const s = String(name || '').toLowerCase(); if (s.includes('green')) return 'green'; if (s.includes('tee')) return 'tee'; if (s.includes('fairway') || s.includes("f'way") || s.includes('fwy')) return 'fairway'; if (s.includes('rough')) return 'rough'; return 'green' }
  const modelRows = Object.keys(regProdByArea).filter((area) => areas[area] !== undefined).map((area) => {
    const sk = areaSurface(area)
    const prods = Object.entries(regProdByArea[area]).map(([name, date]) => {
      const prod = (products || []).find((p) => p.name === name) || { name }
      const base = modelForProduct(prod, supMap[name])
      const model = withTargets(base, pgrTargets[base?.id])
      const gdd = gddSince(daily, date, 32)
      const st = model ? regulationStatus(model, gdd, sk) : null
      return { name, model, st, gdd, date, suppression: st ? st.suppression : 0 }
    }).filter((x) => x.model && x.st && x.st.pct < 2) // drop products fully worn off (past rebound)
      .sort((a, b) => (b.st.target || 0) - (a.st.target || 0))
    const combined = combinedSuppression(prods)
    const primary = prods[0]
    return { area, sk, prods, combined, primary }
  }).filter((r) => r.prods.length).sort((a, b) => b.combined - a.combined)

  // Save an edited reapply-GDD target (blank or "= default" reverts to default).
  const saveTarget = (modelId, surf, val, base) => {
    const num = val === '' ? null : Number(val)
    const forModel = { ...(pgrTargets[modelId] || {}) }
    if (num == null || isNaN(num) || num === base) delete forModel[surf]
    else forModel[surf] = num
    const next = { ...pgrTargets }
    if (Object.keys(forModel).length) next[modelId] = forModel; else delete next[modelId]
    onSaveTargets?.(next)
  }

  // ── Clipping yield vs growth-reg GDD, over time ───────────────────────────
  // Two solid lines on the same days: the average of that day's greens clipping
  // readings, and the GDD built up since the last greens growth-suppressing
  // spray. Between sprays both climb together; a spray resets the GDD and the
  // clippings ease off — so the two lines track through each regulation cycle.
  const courseTok = (s) => String(s || '').trim().split(/\s+/)[0].toLowerCase()
  const gddBetween = (start, end, base = 32) => {
    let acc = 0
    ;(daily || []).forEach((x) => { if (x.date > start && x.date <= end && x.tMax != null && x.tMin != null) acc += Math.max(0, (x.tMax + x.tMin) / 2 - base) })
    return acc
  }
  const greensSprays = (sheets || []).filter((s) => appliedByDate(s) && areaSurface(s.area) === 'green' && (s.products || []).some((p) => supMap[p.product]))
  const wantTok = course ? courseTok(course) : ''
  const greensSprayDates = [...new Set(greensSprays.filter((s) => (!wantTok || courseTok(s.area) === wantTok)).map((s) => s.date))].sort()
  // average every greens clipping reading logged on a given day → one point/day
  const clipByDay = {}
  ;(clippings || [])
    .filter((c) => c.date && clipLitres(c) != null && areaSurface(c.area) === 'green' && (!wantTok || courseTok(c.area) === wantTok))
    .forEach((c) => { (clipByDay[c.date] = clipByDay[c.date] || []).push(clipLitres(c)) }) // litres, so mL readings don't dwarf L ones
  const clipDaily = Object.keys(clipByDay).sort().map((date) => ({ date, value: clipByDay[date].reduce((a, b) => a + b, 0) / clipByDay[date].length }))
  // GDD-since-last-greens-spray on each of those same days
  const gddDaily = clipDaily.map(({ date }) => {
    const prior = greensSprays.filter((s) => (!wantTok || courseTok(s.area) === wantTok) && s.date <= date).map((s) => s.date).sort()
    const last = prior[prior.length - 1]
    return last ? { date, value: Math.round(gddBetween(last, date, 32) / 1.8) } : null
  }).filter(Boolean)
  // Futures — project the current cycle forward on the forecast temps: keep
  // accruing GDD since the spray that's in effect right now until it reaches the
  // reapply target, so you can see the next reapply coming.
  const lastGreensSpray = greensSprays.filter((s) => (!wantTok || courseTok(s.area) === wantTok)).map((s) => s.date).sort().pop()
  // Full current cycle: from the spray in effect, day by day through today and on
  // into the forecast, until GDD reaches the reapply target. Each day carries its
  // mean temp (°C) so the futures graph can show the heat driving the projection.
  const cycleGdd = []
  if (lastGreensSpray) {
    const days = (daily || []).filter((d) => d.date >= lastGreensSpray && d.tMax != null && d.tMin != null).sort((a, b) => a.date.localeCompare(b.date))
    for (const d of days) {
      const v = Math.round(gddBetween(lastGreensSpray, d.date, 32) / 1.8)
      cycleGdd.push({ date: d.date, value: v, future: d.date > todayIso, temp: Math.round((((d.tMax + d.tMin) / 2) - 32) * 5 / 9) })
      if (reapplyAt > 0 && v >= reapplyAt && d.date > todayIso) break // a little past the reapply (lead) crossing
    }
  }

  // Context for the AI "program read": last 3 weeks of greens clip yield, the
  // growth-reg GDD status per surface, recent regulating sprays, rainfall, and
  // the forecast (rain can flush growth and wash a fresh PGR off, so it matters).
  const adviceContext = () => {
    const cut = new Date(Date.now() - 21 * 86400000).toISOString().slice(0, 10)
    const clip3wk = clipDaily.filter((d) => d.date >= cut)
    const forecast = (daily || []).filter((d) => d.date >= todayIso && d.tMax != null).slice(0, 10).map((d) => ({ date: d.date, hi: d.tMax, lo: d.tMin, precip: d.precip ?? 0 }))
    const recentRain = (daily || []).filter((d) => d.date >= cut && d.date <= todayIso && d.precip != null && Number(d.precip) > 0).map((d) => ({ date: d.date, precip: Math.round(Number(d.precip) * 100) / 100 }))
    const rainSince = (start) => start ? Math.round((daily || []).filter((d) => d.date > start && d.date <= todayIso).reduce((s, d) => s + (Number(d.precip) || 0), 0) * 100) / 100 : null
    const growthReg = areaRows.filter((r) => r.gdd != null).map((r) => ({ area: r.area, gddC: r.gdd, reapplyAt, target, status: r.status, projReapply: r.est?.date || null, daysToReapply: r.est?.days ?? null, lastSpray: r.last?.date || null, lastProducts: r.last?.products || [], rainSinceSprayIn: rainSince(r.last?.date) }))
    const fracOf = (name) => { const p = (products || []).find((x) => x?.name === name); return p?.frac || p?.fracGroup || null }
    const recentSprays = (sheets || []).filter((s) => appliedByDate(s) && s.date >= cut).sort((a, b) => String(b.date).localeCompare(a.date)).slice(0, 12).map((s) => ({ date: s.date, area: s.area, products: (s.products || []).map((p) => ({ name: p.product, frac: fracOf(p.product), kind: supMap[p.product] || null })).filter((p) => p.name) }))
    const grasses = [...new Set([...(courseInfo?.siteGrasses || []), ...Object.values(areas || {}).flatMap((a) => a?.grasses || [])])]
    return { course: course || null, grasses, target, lead, reapplyAt, note: 'clip values are volume as logged (rising = more growth); precip in inches', clipDailyLast3wk: clip3wk, forecast, recentRain, growthReg, recentSprays }
  }

  return (
    <div className="space-y-4">
      <SectionHeader title="GDD & Growth" subtitle="Season heat and growth-regulator timing — when to re-apply, by surface" />
      <div className="rounded-2xl p-4 text-white shadow-sm" style={{ backgroundColor: FOREST }}>
        <p className="font-body text-[11px] font-bold uppercase tracking-wide opacity-70">Season GDD (base 50°F)</p>
        <p className="font-display text-3xl font-bold mt-0.5">{Math.round(seasonGdd).toLocaleString()}</p>
        <p className="font-body text-[11px] opacity-70 mt-0.5">Accumulated since Jan 1 · {seasonDays} days of weather{forecastGdd > 0 ? ` · +${forecastGdd} forecast next 7 days` : ''}</p>
      </div>

      {/* Parked for now — the "Program read · AI" card is hidden. The
          ProgramAdvice component and /api/turf-advice remain; restore by
          uncommenting this line (and the Weekly Report echo in WeeklyReport.jsx). */}
      {/* <ProgramAdvice getContext={adviceContext} courseInfo={courseInfo} onSaveCourse={onSaveCourse} /> */}

      {/* Running total — season heat accumulating over the year */}
      {gddSeries.length >= 2 && (
        <div className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
          <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-1">Season GDD · running total</p>
          <TrendChart points={gddSeries.map((g) => ({ date: g.date, value: g.acc }))} unit="GDD" baseline={0} showAvg={false} trailing />
        </div>
      )}

      <div className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
        <p className="font-display text-base font-semibold text-slate-900 mb-2">Growth-Reg Timing</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-2">
          <div className="flex items-center gap-1.5">
            <span className="font-body text-[11px] text-slate-400">Target</span>
            <input type="number" inputMode="decimal" value={target} onChange={(e) => saveTarget2(Number(e.target.value) || 0)} className="w-16 border border-slate-200 rounded-lg px-2 py-1 text-sm font-body text-center" />
            <span className="font-body text-[11px] text-slate-400">GDD °C</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="font-body text-[11px] text-slate-400">Reapply lead</span>
            <input type="number" inputMode="decimal" value={lead} onChange={(e) => saveLead(Math.max(0, Number(e.target.value) || 0))} className="w-14 border border-slate-200 rounded-lg px-2 py-1 text-sm font-body text-center" />
            <span className="font-body text-[11px] text-slate-400">GDD early</span>
          </div>
        </div>
        <p className="font-body text-[11px] text-slate-400 mb-3">GDD since each area's last growth-suppressing spray — a PGR <b>or</b> a DMI (FRAC 3) fungicide, which also regulates growth. <b>200 GDD, base 0°C</b> is the classic greens target (the Primo model). The <b>reapply lead</b> flags you {lead} GDD early (at {reapplyAt}) so you stay ahead of the rebound instead of chasing it after the spike.</p>
        <div className="space-y-3">
          {areaRows.map((r) => (
            <div key={r.area}>
              <div className="flex items-center justify-between mb-1">
                <span className="font-body text-sm font-semibold text-slate-800">{r.area}</span>
                {r.gdd != null ? (
                  <span className="font-body text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: statusStyle[r.status].bg, color: statusStyle[r.status].fg }}>
                    {r.gdd} / {reapplyAt} · {statusStyle[r.status].label}
                  </span>
                ) : (
                  <span className="font-body text-[10px] text-slate-400">No growth-reg app logged</span>
                )}
              </div>
              <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                <div className="h-full rounded-full transition-all" style={{ width: `${r.pct}%`, backgroundColor: r.gdd == null ? '#E2E8F0' : statusStyle[r.status].fg }} />
              </div>
              {r.last && <p className="font-body text-[10px] text-slate-400 mt-0.5">Last: {r.last.products.join(', ')}{r.last.dmiOnly && <span className="font-bold" style={{ color: '#6D4AC2' }}> · DMI (also regulates)</span>} · {fmtDate(r.last.date)}</p>}
              {r.est && (
                <p className="font-body text-[10px] font-semibold mt-0.5" style={{ color: r.status === 'due' ? '#B91C1C' : FERN }}>
                  {r.status === 'due' ? 'Reapply now — target reached' : `Est. reapply ~${fmtDate(r.est.date)} · ${r.est.days} days out (from forecast)`}
                </p>
              )}
            </div>
          ))}
          {areaRows.length === 0 && <p className="font-body text-sm text-slate-400">No areas set up yet.</p>}
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
        <p className="font-display text-base font-semibold text-slate-900 mb-1">Clipping yield vs growth-reg GDD</p>
        <p className="font-body text-[11px] text-slate-400 mb-3">Daily average greens clipping yield against the GDD built up since the last growth-suppressing spray. They rise together through a cycle and reset when you reapply — if clippings keep climbing while GDD runs past target, growth is getting away between sprays.</p>
        <ClipGddTrend clip={clipDaily} gdd={gddDaily} sprays={greensSprayDates} target={target} />
      </div>

      <div className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
        <p className="font-display text-base font-semibold text-slate-900 mb-1">Next reapply — forecast</p>
        <p className="font-body text-[11px] text-slate-400 mb-3">The current cycle projected forward on the forecast: GDD since the spray in effect ({lastGreensSpray ? fmtDate(lastGreensSpray) : '—'}) climbing toward the {reapplyAt} °C reapply point ({lead} GDD ahead of your {target} target, to beat the rebound). Solid is banked, dashed is forecast, and the ring marks the projected reapply.</p>
        <GddForecastChart cycle={cycleGdd} target={reapplyAt} reference={target} />
      </div>

      <div className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
        <div className="flex items-center justify-between mb-1">
          <p className="font-display text-base font-semibold text-slate-900">Regulation model — by product</p>
          {onSaveTargets && <button onClick={() => setEditTargets((v) => !v)} className="font-body text-[11px] font-bold" style={{ color: FERN }}>{editTargets ? 'Done' : 'Adjust targets'}</button>}
        </div>
        <p className="font-body text-[11px] text-slate-400 mb-3">Each product on its own suppression curve (like the GreenKeeper GDD models): strong right after the spray, fading to zero at the reapply point, then a <b>rebound</b> growth surge if you run past it. Stacked products (a PGR + a DMI) read as intensified.</p>

        {editTargets && (
          <div className="rounded-xl p-3 mb-3" style={{ backgroundColor: '#F8FAF9' }}>
            <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-2">Reapply GDD by product &amp; surface (base 0°C)</p>
            <div className="space-y-2.5">
              {PGR_MODELS.map((m) => (
                <div key={m.id}>
                  <p className="font-body text-[12px] font-semibold text-slate-700 mb-1">{m.label}</p>
                  <div className="grid grid-cols-4 gap-1.5">
                    {['green', 'tee', 'fairway', 'rough'].map((surf) => (
                      <div key={surf}>
                        <label className="font-body text-[9px] uppercase tracking-wide text-slate-400 block mb-0.5">{surf}</label>
                        <input type="number" inputMode="numeric" key={`${m.id}:${surf}:${pgrTargets[m.id]?.[surf] ?? m.gdd[surf]}`} defaultValue={Math.round((pgrTargets[m.id]?.[surf] ?? m.gdd[surf]) / 1.8)}
                          onBlur={(e) => { const v = e.target.value.trim(); saveTarget(m.id, surf, v === '' ? '' : String(Math.round(Number(v) * 1.8)), m.gdd[surf]) }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
                          className="w-full border border-slate-200 rounded-lg px-1.5 py-1.5 text-base font-body text-center" />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <p className="font-body text-[10px] text-slate-400 mt-2">Higher GDD = longer before reapply. Leave a box blank (or matching the default) to use the built-in estimate.</p>
          </div>
        )}

        {modelRows.length === 0 ? (
          <p className="font-body text-sm text-slate-400">Log a PGR or DMI spray on an area to see its curve here.</p>
        ) : (
          <div className="space-y-4">
            {modelRows.map((r) => (
              <div key={r.area} className="rounded-xl p-3" style={{ backgroundColor: '#F8FAF9' }}>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-body text-sm font-semibold text-slate-800">{r.area}</span>
                  <span className="font-body text-[11px] font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: '#EAF2EC', color: FERN }}>~{Math.round(r.combined * 100)}% suppression now</span>
                </div>
                {r.primary && <SuppressionCurve model={r.primary.model} gdd={r.primary.gdd} surfaceKind={r.sk} />}
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {r.prods.map((p) => {
                    const ph = PHASE_STYLE[p.st.phase] || PHASE_STYLE.regulated
                    return (
                      <span key={p.name} className="font-body text-[10px] font-semibold px-2 py-0.5 rounded-full" style={{ backgroundColor: ph.bg, color: ph.fg }}>
                        {p.model.label.split(' (')[0]} · {ph.label} · {Math.round(p.gdd / 1.8)}/{Math.round(p.st.target / 1.8)}
                      </span>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <p className="font-body text-[10px] text-slate-400">Weather is pulled from your course location (Open-Meteo). GDD updates daily.</p>
    </div>
  )
}

// Small suppression curve (the "sinewave"): plots a product's growth suppression
// across GDD from the spray out to 2× its reapply target, with a marker showing
// where you are today and the reapply line. Above the zero line = regulated,
// below = rebound growth.
function SuppressionCurve({ model, gdd, surfaceKind }) {
  const [wrapRef, W] = useMeasuredWidth(560)
  if (!model) return null
  const target = model.gdd[surfaceCol(surfaceKind)] || model.gdd.green
  if (!target) return null
  const maxG = target * 2
  const H = 88, padT = 12, padB = 20
  const midY = (padT + (H - padB)) / 2
  const amp = ((H - padB) - padT) / 2
  const xAt = (g) => (Math.min(g, maxG) / maxG) * W
  const yAt = (s) => midY - (s / model.peak) * amp
  const n = 96
  const path = Array.from({ length: n + 1 }, (_, i) => { const g = (maxG * i) / n; const s = suppressionAt(model, g, surfaceKind); return `${i ? 'L' : 'M'}${xAt(g).toFixed(1)},${yAt(s).toFixed(1)}` }).join(' ')
  const curX = xAt(gdd)
  return (
    <div ref={wrapRef}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} style={{ display: 'block' }}>
        {/* zero (regulation gone) line */}
        <line x1="0" y1={midY} x2={W} y2={midY} stroke="#E2E8F0" strokeWidth="1" strokeDasharray="3 3" />
        {/* reapply target line */}
        <line x1={xAt(target)} y1={padT} x2={xAt(target)} y2={H - padB} stroke="#CBD5E1" strokeWidth="1" />
        <text x={xAt(target)} y={H - 6} fontSize="10" fill="#94A3B8" textAnchor="middle" fontFamily="system-ui">reapply</text>
        {/* suppression curve */}
        <path d={path} fill="none" stroke={FERN} strokeWidth="2" />
        {/* you-are-here */}
        <line x1={curX} y1={padT} x2={curX} y2={H - padB} stroke="#B07A16" strokeWidth="1.5" />
        <circle cx={curX} cy={yAt(suppressionAt(model, gdd, surfaceKind))} r="4" fill="#B07A16" />
        <text x={Math.min(Math.max(curX, 16), W - 16)} y="9" fontSize="10" fill="#B07A16" textAnchor="middle" fontFamily="system-ui">today</text>
      </svg>
    </div>
  )
}

// ── CLIPPING YIELDS ─────────────────────────────────────────────────────────
// Log clipping volume per area over time — the feedback loop for growth-reg
// performance. Each area shows its recent entries as simple bars.
// Reusable mini line chart (pure SVG, no libraries). Feed it points in time order
// and it draws a filled trend line with a dashed average and an emphasized latest
// point — used for clipping yields and available for any other metric.
// ── Shared chart system ──────────────────────────────────────────────────
// One consistent look across the whole app (approved with Jock). It draws a
// time-based line chart with a labeled Y-axis + gridlines, dated X-axis ticks,
// an optional target line (refLine) OR shaded Min/Max band, and supports one or
// many series (raw + 7/14/30-day trailing averages) with a legend.
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
// Fixed multi-series color order (CVD-safe categorical slots).
const SERIES_COLORS = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#4a3aa7', '#e34948', '#e87ba4', '#008300']
const chartMs = (d) => { if (typeof d === 'number') return d; const p = String(d || '').split('-').map(Number); return p.length === 3 ? new Date(p[0], (p[1] || 1) - 1, p[2] || 1).getTime() : NaN }
const chartMmDd = (ms) => { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()}` }
// Trailing average over the last `win` points — for dense metrics (clippings, speed).
function trailingAvg(pts, win) {
  const clean = (pts || []).filter((p) => p.value != null && p.value !== '' && !isNaN(Number(p.value)))
  return clean.map((p, i) => { const s = Math.max(0, i - win + 1); const sl = clean.slice(s, i + 1); return { date: p.date, value: sl.reduce((a, b) => a + Number(b.value), 0) / sl.length } })
}

function TrendChart({ points = null, series = null, color = FERN, height = 170, unit = '', showAvg = true, refLine = null, band = null, guides = null, baseline = null, legend = true, onPick = null, shadeGuides = true, trailing = false }) {
  const [wrapRef, W] = useMeasuredWidth(560)
  // `trailing` turns a single-series chart into the Style-2 overlay: average to
  // one point/day, then a faint daily line behind smooth 7/14/30-day trackers.
  let baseSeries = series
  if (trailing && (!series || !series.length) && points && points.length) {
    const byDay = {}
    points.forEach((p) => { const v = Number(p && p.value); if (!p || !p.date || p.value == null || p.value === '' || isNaN(v)) return; (byDay[p.date] = byDay[p.date] || { s: 0, n: 0 }); byDay[p.date].s += v; byDay[p.date].n++ })
    const daily = Object.keys(byDay).sort().map((d) => ({ date: d, value: byDay[d].s / byDay[d].n }))
    if (daily.length >= 4) {
      const dt = daily.map((p) => ({ t: chartMs(p.date), value: p.value, date: p.date })).filter((p) => !isNaN(p.t)).sort((a, b) => a.t - b.t)
      const roll = (days) => { const win = days * 86400000; return dt.map((p, i) => { let s = 0, c = 0; for (let j = i; j >= 0 && p.t - dt[j].t <= win; j--) { s += dt[j].value; c++ } return { date: p.date, value: s / c } }) }
      baseSeries = [
        { name: 'Daily', color: '#B7B2A8', vals: daily, width: 1, opacity: 0.5 },
        { name: '30-day', color: '#5B8DB8', vals: roll(30), width: 2.4 },
        { name: '14-day', color: '#C08A2E', vals: roll(14), width: 2.4 },
        { name: '7-day', color: FERN, vals: roll(7), width: 2.6, callout: true },
      ]
    }
  }
  // Normalise to a list of series. Single-series callers keep passing `points`
  // and get the classic filled trend with a called-out latest value.
  const rawSeries = (baseSeries && baseSeries.length)
    ? baseSeries
    : [{ color, vals: points || [], width: 2, area: true, dots: true, callout: true, showAvg, pickable: !!onPick }]
  const srs = rawSeries.map((s, i) => ({
    ...s,
    color: s.color || SERIES_COLORS[i % SERIES_COLORS.length],
    data: (s.vals || []).filter((p) => p.value != null && p.value !== '' && !isNaN(Number(p.value))).map((p) => ({ t: chartMs(p.date), value: Number(p.value), raw: p })).filter((p) => !isNaN(p.t)),
  })).filter((s) => s.data.length)
  if (!srs.length) return <p ref={wrapRef} className="font-body text-[11px] text-slate-400">No data yet.</p>

  const padL = 34, padR = 30, padT = 12, padB = 20, plotW = W - padL - padR
  const allV = srs.flatMap((s) => s.data.map((p) => p.value))
  const ref = refLine && refLine.value != null && !isNaN(Number(refLine.value)) ? Number(refLine.value) : null
  const bMin = band && band.min != null && band.min !== '' && !isNaN(Number(band.min)) ? Number(band.min) : null
  const bMax = band && band.max != null && band.max !== '' && !isNaN(Number(band.max)) ? Number(band.max) : null
  // Guide lines: any number of labelled reference lines (label + value + color).
  const gs = (guides || []).map((g) => ({ value: Number(g.value), label: g.label, color: g.color || '#B7791F' })).filter((g) => !isNaN(g.value))
  const scaleVals = [...allV]
  if (ref != null) scaleVals.push(ref)
  if (bMin != null) scaleVals.push(bMin)
  if (bMax != null) scaleVals.push(bMax)
  gs.forEach((g) => scaleVals.push(g.value))
  if (baseline != null) scaleVals.push(baseline)
  let min = Math.min(...scaleVals), max = Math.max(...scaleVals)
  const spanPad = (max - min) * 0.12 || Math.abs(max) * 0.1 || 1
  max += spanPad
  if (baseline != null) min = Math.min(min, baseline); else min -= spanPad
  const range = max - min || Math.abs(max) || 1
  const allT = srs.flatMap((s) => s.data.map((p) => p.t))
  const tMin = Math.min(...allT), tMax = Math.max(...allT)
  const X = (t) => padL + (tMax === tMin ? plotW / 2 : ((t - tMin) / (tMax - tMin)) * plotW)
  const Y = (v) => padT + (1 - (v - min) / range) * (height - padT - padB)
  const decs = range >= 20 ? 0 : range >= 3 ? 1 : 2
  const fmtY = (v) => v.toFixed(decs)
  const yTicks = [0, 1, 2, 3].map((t) => min + (t / 3) * range)
  // X ticks: each date when there are few, month starts when dense.
  const times = [...new Set(allT)].sort((a, b) => a - b)
  let xticks
  if (times.length <= 6) { xticks = times.map((t) => ({ t, label: chartMmDd(t) })) }
  else {
    xticks = []; const d = new Date(times[0]); d.setDate(1); if (d.getTime() < times[0]) d.setMonth(d.getMonth() + 1)
    while (d.getTime() <= times[times.length - 1]) { xticks.push({ t: d.getTime(), label: MONTHS_SHORT[d.getMonth()] }); d.setMonth(d.getMonth() + 1) }
    if (!xticks.length) xticks = [{ t: times[0], label: chartMmDd(times[0]) }, { t: times[times.length - 1], label: chartMmDd(times[times.length - 1]) }]
  }
  const legendItems = []
  srs.forEach((s) => { if (s.name) legendItems.push({ name: s.name, color: s.color, dash: s.dash }) })
  if (bMin != null && bMax != null) legendItems.push({ name: band.label || `target ${fmtY(bMin)}–${fmtY(bMax)}`, color: band.color || FERN, band: true })
  if (ref != null) legendItems.push({ name: refLine.label || `target ${fmtY(ref)}`, color: refLine.color || '#B7791F', dash: true })
  gs.forEach((g) => legendItems.push({ name: g.label || fmtY(g.value), color: g.color, dash: true }))
  const showLegend = legend && legendItems.length > 1
  // Freight-study look: a value tag at the end of every prominent line, in the
  // right margin, nudged apart vertically so stacked lines each stay readable.
  const endLabels = srs.map((s, si) => {
    const last = s.data[s.data.length - 1]
    const show = last && (s.opacity == null || s.opacity >= 0.8) && (s.callout || s.name || srs.length === 1)
    return show ? { si, x: X(last.t), y: Y(last.value), color: s.color, text: fmtY(last.value) } : null
  }).filter(Boolean).sort((a, b) => a.y - b.y)
  for (let i = 1; i < endLabels.length; i++) { if (endLabels[i].y - endLabels[i - 1].y < 11) endLabels[i].y = endLabels[i - 1].y + 11 }
  const labeledSi = new Set(endLabels.map((e) => e.si))

  return (
    <div ref={wrapRef}>
      <svg viewBox={`0 0 ${W} ${height}`} width="100%" height={height} style={{ display: 'block', overflow: 'visible' }}>
        {yTicks.map((v, i) => (
          <g key={`y${i}`}>
            <line x1={padL} x2={W - padR} y1={Y(v)} y2={Y(v)} stroke="#EDF0ED" strokeWidth="1" />
            <text x={padL - 5} y={Y(v) + 3} textAnchor="end" fontSize="8.5" fill="#9AA6A0" style={{ fontVariantNumeric: 'tabular-nums' }}>{fmtY(v)}</text>
          </g>
        ))}
        {bMin != null && bMax != null && (
          <>
            <rect x={padL} y={Y(bMax)} width={plotW} height={Math.max(1, Y(bMin) - Y(bMax))} fill={band.color || '#3A6B4A'} opacity="0.1" />
            <line x1={padL} x2={W - padR} y1={Y(bMax)} y2={Y(bMax)} stroke={band.color || '#3A6B4A'} strokeWidth="1" strokeDasharray="3 2" opacity="0.6" />
            <line x1={padL} x2={W - padR} y1={Y(bMin)} y2={Y(bMin)} stroke={band.color || '#3A6B4A'} strokeWidth="1" strokeDasharray="3 2" opacity="0.6" />
          </>
        )}
        {ref != null && (
          <>
            <line x1={padL} x2={W - padR} y1={Y(ref)} y2={Y(ref)} stroke={refLine.color || '#B7791F'} strokeWidth="1.2" strokeDasharray="4 2" />
            <text x={W - padR} y={Y(ref) - 3} textAnchor="end" fontSize="8" fill={refLine.color || '#B7791F'} style={{ fontVariantNumeric: 'tabular-nums' }}>{refLine.label || fmtY(ref)}</text>
          </>
        )}
        {shadeGuides && gs.length >= 2 && (() => { const lo = Math.min(...gs.map((g) => g.value)), hi = Math.max(...gs.map((g) => g.value)); return (
          <rect x={padL} y={Y(hi)} width={plotW} height={Math.max(1, Y(lo) - Y(hi))} fill={FERN} opacity="0.09" />
        ) })()}
        {gs.map((g, i) => (
          <g key={`g${i}`}>
            <line x1={padL} x2={W - padR} y1={Y(g.value)} y2={Y(g.value)} stroke={g.color} strokeWidth="1.2" strokeDasharray="4 2" opacity="0.9" />
            <text x={W - padR} y={Y(g.value) - 3} textAnchor="end" fontSize="8" fill={g.color} style={{ fontVariantNumeric: 'tabular-nums' }}>{g.label || fmtY(g.value)}</text>
          </g>
        ))}
        {srs.map((s, si) => {
          const n = s.data.length
          const path = s.data.map((d, i) => `${i ? 'L' : 'M'}${X(d.t).toFixed(1)},${Y(d.value).toFixed(1)}`).join(' ')
          const last = s.data[n - 1]
          const mean = s.data.reduce((a, b) => a + b.value, 0) / n
          return (
            <g key={`s${si}`}>
              {s.area && <path d={`${path} L${X(s.data[n - 1].t).toFixed(1)},${(height - padB).toFixed(1)} L${X(s.data[0].t).toFixed(1)},${(height - padB).toFixed(1)} Z`} fill={s.color} opacity="0.12" />}
              {s.showAvg && n > 1 && <line x1={padL} x2={W - padR} y1={Y(mean)} y2={Y(mean)} stroke="#C7CFC9" strokeWidth="1" strokeDasharray="4 3" />}
              {!s.dotsOnly && <path d={path} fill="none" stroke={s.color} strokeWidth={s.width || 2} opacity={s.opacity || 1} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={s.dash || 'none'} />}
              {(s.dots || s.dotsOnly) && s.data.map((d, i) => <circle key={i} cx={X(d.t)} cy={Y(d.value)} r={s.callout && i === n - 1 ? 3.5 : (s.r || 1.8)} fill={s.color} opacity={s.opacity || 1} />)}
              {onPick && s.pickable && s.data.map((d, i) => (
                <circle key={`hit${i}`} cx={X(d.t)} cy={Y(d.value)} r="12" fill="transparent" style={{ cursor: 'pointer' }} onClick={(e) => { e.stopPropagation(); onPick(d.raw) }}>
                  <title>Tap to edit {chartMmDd(d.t)}</title>
                </circle>
              ))}
              {labeledSi.has(si) && <circle cx={X(last.t)} cy={Y(last.value)} r="3.4" fill={s.color} stroke="#fff" strokeWidth="1.2" />}
            </g>
          )
        })}
        {endLabels.map((e, i) => (
          <text key={`el${i}`} x={Math.min(e.x + 6, W - 1)} y={e.y + 3} textAnchor="start" fontSize="10.5" fontWeight="700" fill={e.color} style={{ fontVariantNumeric: 'tabular-nums' }}>{e.text}</text>
        ))}
        {xticks.map((tk, i) => (
          <text key={`x${i}`} x={X(tk.t)} y={height - 5} textAnchor={X(tk.t) <= padL + 2 ? 'start' : X(tk.t) >= W - padR - 2 ? 'end' : 'middle'} fontSize="8.5" fill="#9AA6A0" style={{ fontVariantNumeric: 'tabular-nums' }}>{tk.label}</text>
        ))}
      </svg>
      {showLegend ? (
        <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 font-body text-[10.5px]" style={{ color: INK_3 }}>
          {legendItems.map((it, i) => (
            <span key={i} className="inline-flex items-center gap-1.5">
              <span style={it.band
                ? { width: 13, height: 9, borderRadius: 2, background: it.color, opacity: 0.4, flexShrink: 0 }
                : { width: 14, height: 0, borderTop: `${it.dash ? '2px dashed' : '3px solid'} ${it.color}`, flexShrink: 0 }} />
              {it.name}
            </span>
          ))}
        </div>
      ) : (!series && showAvg && srs[0].data.length > 1 && (
        <div className="text-right font-body text-[9px] text-slate-400 mt-1" style={{ fontVariantNumeric: 'tabular-nums' }}>avg {fmtY(srs[0].data.reduce((a, b) => a + b.value, 0) / srs[0].data.length)}{unit ? ` ${unit}` : ''}</div>
      ))}
    </div>
  )
}

// Style-2 overlay: a faint daily series behind smooth 7/14/30-day trailing
// trackers, inside a shaded target window (between the lowest and highest guide).
// Soft palette, values labelled on the line ends. Tapping a daily point edits it.
const OV_RAW = '#B7B2A8', OV_7 = FERN, OV_14 = '#C08A2E', OV_30 = '#5B8DB8'
function TrailingOverlayChart({ points = [], unit = '', guides = [], onPick = null, height = 250, markers = [] }) {
  const [wrapRef, W] = useMeasuredWidth(560)
  // Aggregate to ONE point per day (average across greens) so the daily line is
  // clean, then smooth from there.
  const byDay = {}
  points.forEach((p) => { if (!p.date || p.value == null || p.value === '' || isNaN(Number(p.value))) return; (byDay[p.date] = byDay[p.date] || { sum: 0, n: 0, recs: [] }); byDay[p.date].sum += Number(p.value); byDay[p.date].n++; byDay[p.date].recs.push(p) })
  const raw = Object.keys(byDay).sort().map((d) => ({ t: chartMs(d), value: byDay[d].sum / byDay[d].n, recs: byDay[d].recs })).filter((p) => !isNaN(p.t)).sort((a, b) => a.t - b.t)
  if (raw.length < 2) return <p ref={wrapRef} className="font-body text-[11px] text-slate-400">Log a few readings and the trailing trackers fill in.</p>
  const dayTrail = (days) => { const win = days * 86400000; return raw.map((p, i) => { let s = 0, c = 0; for (let j = i; j >= 0 && p.t - raw[j].t <= win; j--) { s += raw[j].value; c++ } return { t: p.t, value: s / c } }) }
  const t7 = dayTrail(7), t14 = dayTrail(14), t30 = dayTrail(30)
  const gv = (guides || []).map((g) => Number(g.value)).filter((v) => !isNaN(v))
  const bandLo = gv.length >= 2 ? Math.min(...gv) : null, bandHi = gv.length >= 2 ? Math.max(...gv) : null
  const padL = 34, padR = 52, padT = 12, padB = 22, plotW = W - padL - padR, plotH = height - padT - padB
  const allV = [...raw, ...t7, ...t14, ...t30].map((p) => p.value)
  if (bandLo != null) allV.push(bandLo, bandHi)
  const mn = Math.min(0, ...allV), mx = Math.max(...allV) * 1.08 || 1
  const tMin = raw[0].t, tMax = raw[raw.length - 1].t
  const X = (t) => padL + (tMax === tMin ? plotW / 2 : ((t - tMin) / (tMax - tMin)) * plotW)
  const Y = (v) => padT + (1 - (v - mn) / ((mx - mn) || 1)) * plotH
  const dec = mx >= 20 ? 0 : mx >= 3 ? 1 : 2
  const path = (arr) => arr.map((d, i) => `${i ? 'L' : 'M'}${X(d.t).toFixed(1)},${Y(d.value).toFixed(1)}`).join(' ')
  // month ticks
  const times = raw.map((p) => p.t); let last = -1, xt = []
  times.forEach((t) => { const mo = new Date(t).getMonth(); if (mo !== last) { xt.push({ t, label: MONTHS_SHORT[mo] }); last = mo } })
  // end labels, staggered
  const lab = [{ y: Y(t7[t7.length - 1].value), c: OV_7, v: t7[t7.length - 1].value }, { y: Y(t14[t14.length - 1].value), c: OV_14, v: t14[t14.length - 1].value }, { y: Y(t30[t30.length - 1].value), c: OV_30, v: t30[t30.length - 1].value }]
  lab.sort((a, b) => a.y - b.y); for (let i = 1; i < lab.length; i++) if (lab[i].y - lab[i - 1].y < 13) lab[i].y = lab[i - 1].y + 13
  const legend = [['Daily', OV_RAW], ['7-day', OV_7], ['14-day', OV_14], ['30-day', OV_30]]
  return (
    <div ref={wrapRef}>
      <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 mb-1 font-body text-[11px] font-semibold" style={{ color: INK_2 }}>
        {legend.map(([n, c]) => <span key={n} className="inline-flex items-center gap-1.5"><span style={{ width: 16, height: 3, borderRadius: 2, background: c, flexShrink: 0 }} />{n}</span>)}
      </div>
      <svg viewBox={`0 0 ${W} ${height}`} width="100%" height={height} style={{ display: 'block', overflow: 'visible' }}>
        {[0, 1, 2, 3].map((g) => { const v = mn + (g / 3) * (mx - mn); return (
          <g key={g}><line x1={padL} x2={W - padR} y1={Y(v)} y2={Y(v)} stroke="#EDF0ED" strokeWidth="1" />
            <text x={padL - 5} y={Y(v) + 3} textAnchor="end" fontSize="8.5" fill="#9AA6A0" style={{ fontVariantNumeric: 'tabular-nums' }}>{v.toFixed(dec)}</text></g>) })}
        {bandLo != null && (
          <>
            <rect x={padL} y={Y(bandHi)} width={plotW} height={Math.max(1, Y(bandLo) - Y(bandHi))} fill={FERN} opacity="0.09" />
            <line x1={padL} x2={W - padR} y1={Y(bandHi)} y2={Y(bandHi)} stroke={FERN} strokeWidth="1" strokeDasharray="4 3" opacity="0.5" />
            <line x1={padL} x2={W - padR} y1={Y(bandLo)} y2={Y(bandLo)} stroke={FERN} strokeWidth="1" strokeDasharray="4 3" opacity="0.5" />
            <text x={W - padR} y={Y(bandHi) - 3} textAnchor="end" fontSize="8" fill={FERN} style={{ fontVariantNumeric: 'tabular-nums' }}>target {bandLo.toFixed(dec)}–{bandHi.toFixed(dec)}</text>
          </>
        )}
        <path d={path(raw)} fill="none" stroke={OV_RAW} strokeWidth="1" opacity="0.5" strokeLinejoin="round" strokeLinecap="round" />
        <path d={path(t30)} fill="none" stroke={OV_30} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
        <path d={path(t14)} fill="none" stroke={OV_14} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
        <path d={path(t7)} fill="none" stroke={OV_7} strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" />
        {[[t7, OV_7], [t14, OV_14], [t30, OV_30]].map(([a, c], i) => <circle key={i} cx={X(a[a.length - 1].t)} cy={Y(a[a.length - 1].value)} r="3" fill={c} />)}
        {lab.map((o, i) => <text key={i} x={W - padR + 6} y={o.y + 3} fontSize="9.5" fontWeight="700" fill={o.c} style={{ fontVariantNumeric: 'tabular-nums' }}>{o.v.toFixed(dec)}</text>)}
        {onPick && raw.map((d, i) => (
          <circle key={`h${i}`} cx={X(d.t)} cy={Y(d.value)} r="10" fill="transparent" style={{ cursor: 'pointer' }} onClick={(e) => { e.stopPropagation(); onPick(d.recs[d.recs.length - 1]) }}><title>Tap to edit {chartMmDd(d.t)}</title></circle>
        ))}
        {/* Cultural-input markers along the baseline — a tick per input day, so
            mow/roll/brush line up under the speed they produced. */}
        {markers.filter((m) => m.t >= tMin && m.t <= tMax).map((m, i) => (
          <g key={`mk${i}`}>
            <line x1={X(m.t)} x2={X(m.t)} y1={padT + plotH} y2={padT + plotH + 6} stroke={m.color} strokeWidth="2" />
            <circle cx={X(m.t)} cy={padT + plotH + 8} r="2.6" fill={m.color}><title>{m.label}</title></circle>
          </g>
        ))}
        {xt.map((tk, i) => <text key={i} x={X(tk.t)} y={height - 5} textAnchor={X(tk.t) <= padL + 2 ? 'start' : X(tk.t) >= W - padR - 2 ? 'end' : 'middle'} fontSize="8.5" fill="#9AA6A0" style={{ fontVariantNumeric: 'tabular-nums' }}>{tk.label}</text>)}
      </svg>
    </div>
  )
}

// Map a cultural practice to a marker color by type, for the inputs-vs-speed
// overlay. Keyword match so new practice names still land somewhere sensible.
const PRACTICE_MARKER_COLORS = [
  [/mow|cut/, FERN], [/roll/, '#2563EB'], [/brush|groom|verticut|vertical/, AMBER],
  [/topdress|sand|dress/, GOLD], [/aerif|aerat|punch|tine|vent/, '#7C3AED'],
]
function practiceColor(name) {
  const n = String(name || '').toLowerCase()
  const hit = PRACTICE_MARKER_COLORS.find(([re]) => re.test(n))
  return hit ? hit[1] : INK_3
}

// Two solid lines over time on their own axes: daily average clip yield (left)
// and GDD-since-last-greens-spray (right). Time-based like TrendChart, but with
// a second Y scale so two very different units (litres vs GDD) can track in one
// frame. A window control pans/zooms across the year and spray applications show
// as markers. (The forecast projection lives in its own GddForecastChart card.)
const CLIP_COLOR = FERN, GDD_COLOR = AMBER
const DAY_MS = 86400000
const WINDOWS = [['all', 'Season', 0], ['12w', '12 wk', 84], ['8w', '8 wk', 56], ['4w', '4 wk', 28], ['2w', '2 wk', 14], ['1w', '1 wk', 7]]
function ClipGddTrend({ clip = [], gdd = [], sprays = [], target = 0, height = 200 }) {
  const [wrapRef, W] = useMeasuredWidth(560)
  const [winKey, setWinKey] = useState('all')
  const [pan, setPan] = useState(100) // 0 = start of year, 100 = most recent
  const cAll = clip.map((p) => ({ t: chartMs(p.date), value: Number(p.value) })).filter((p) => !isNaN(p.t) && !isNaN(p.value)).sort((a, b) => a.t - b.t)
  const gAll = gdd.map((p) => ({ t: chartMs(p.date), value: Number(p.value) })).filter((p) => !isNaN(p.t) && !isNaN(p.value)).sort((a, b) => a.t - b.t)
  const sAll = [...new Set(sprays.map((d) => chartMs(d)).filter((t) => !isNaN(t)))].sort((a, b) => a - b)
  if (!cAll.length) return <p ref={wrapRef} className="font-body text-[11px] text-slate-400">Log greens clipping yields (Field Data → Clipping Yields) after a growth-reg spray and this fills in.</p>

  // Full data span, then the visible window the user has scrubbed to.
  const fullMin = Math.min(...[...cAll, ...gAll].map((p) => p.t), ...(sAll.length ? sAll : [Infinity]))
  const fullMax = Math.max(...[...cAll, ...gAll].map((p) => p.t))
  const winDays = (WINDOWS.find((w) => w[0] === winKey) || WINDOWS[0])[2]
  const winMs = winDays * DAY_MS
  let t0 = fullMin, t1 = fullMax
  if (winMs > 0 && winMs < fullMax - fullMin) { t0 = fullMin + (pan / 100) * (fullMax - fullMin - winMs); t1 = t0 + winMs }
  const inWin = (p) => p.t >= t0 && p.t <= t1
  const cData = cAll.filter(inWin), gData = gAll.filter(inWin)
  const sIn = sAll.filter((t) => t >= t0 && t <= t1)

  const padL = 34, padR = 34, padT = 12, padB = 22, plotW = W - padL - padR, plotH = height - padT - padB
  const X = (t) => padL + (t1 === t0 ? plotW / 2 : ((t - t0) / (t1 - t0)) * plotW)
  const cMax = Math.max(...cData.map((p) => p.value), 1) * 1.14
  const gMax = Math.max(...gData.map((p) => p.value), target || 0, 1) * 1.14
  const YL = (v) => padT + (1 - v / cMax) * plotH
  const YR = (v) => padT + (1 - v / gMax) * plotH
  const cDec = cMax >= 20 ? 0 : 1
  const tk = [0, 1, 2, 3]
  const winT = [...new Set([...cData, ...gData].map((p) => p.t))].sort((a, b) => a - b)
  let xticks
  if (winT.length <= 6) { xticks = winT.map((t) => ({ t, label: chartMmDd(t) })) }
  else {
    xticks = []; const d = new Date(winT[0]); d.setDate(1); if (d.getTime() < winT[0]) d.setMonth(d.getMonth() + 1)
    while (d.getTime() <= winT[winT.length - 1]) { xticks.push({ t: d.getTime(), label: MONTHS_SHORT[d.getMonth()] }); d.setMonth(d.getMonth() + 1) }
    if (!xticks.length) xticks = [{ t: winT[0], label: chartMmDd(winT[0]) }, { t: winT[winT.length - 1], label: chartMmDd(winT[winT.length - 1]) }]
  }
  const cPath = cData.map((d, i) => `${i ? 'L' : 'M'}${X(d.t).toFixed(1)},${YL(d.value).toFixed(1)}`).join(' ')
  const gPath = gData.map((d, i) => `${i ? 'L' : 'M'}${X(d.t).toFixed(1)},${YR(d.value).toFixed(1)}`).join(' ')
  // Minor tick each week of the month (1st, 8th, 15th, 22nd, 29th) so you can
  // read weeks within each month span.
  const weekTicks = []
  { const d = new Date(winT[0] || t0); d.setDate(1)
    while (d.getTime() <= t1) { for (const day of [1, 8, 15, 22, 29]) { const wt = new Date(d.getFullYear(), d.getMonth(), day).getTime(); if (wt >= t0 && wt <= t1) weekTicks.push(wt) } d.setMonth(d.getMonth() + 1) } }
  const zoomed = winMs > 0 && winMs < fullMax - fullMin
  return (
    <div ref={wrapRef}>
      <div className="flex flex-wrap items-center gap-1.5 mb-2">
        {WINDOWS.map(([k, lab]) => (
          <button key={k} type="button" onClick={() => setWinKey(k)} className="font-body text-[11px] font-bold px-2.5 py-1 rounded-full transition"
            style={winKey === k ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: INK_2, border: `1px solid ${HAIR}` }}>{lab}</button>
        ))}
      </div>
      <svg viewBox={`0 0 ${W} ${height}`} width="100%" height={height} style={{ display: 'block', overflow: 'visible' }}>
        {tk.map((i) => {
          const cv = (i / 3) * cMax, gv = (i / 3) * gMax
          return (
            <g key={`y${i}`}>
              <line x1={padL} x2={W - padR} y1={YL(cv)} y2={YL(cv)} stroke="#EDF0ED" strokeWidth="1" />
              <text x={padL - 5} y={YL(cv) + 3} textAnchor="end" fontSize="8.5" fill={CLIP_COLOR} style={{ fontVariantNumeric: 'tabular-nums' }}>{cv.toFixed(cDec)}</text>
              <text x={W - padR + 5} y={YR(gv) + 3} textAnchor="start" fontSize="8.5" fill={GDD_COLOR} style={{ fontVariantNumeric: 'tabular-nums' }}>{Math.round(gv)}</text>
            </g>
          )
        })}
        {target > 0 && target <= gMax && (
          <line x1={padL} x2={W - padR} y1={YR(target)} y2={YR(target)} stroke={GDD_COLOR} strokeWidth="1" strokeDasharray="4 2" opacity="0.5" />
        )}
        {/* spray applications */}
        {sIn.map((t, i) => (
          <g key={`sp${i}`}>
            <line x1={X(t)} x2={X(t)} y1={padT} y2={height - padB} stroke="#6D4AC2" strokeWidth="1" strokeDasharray="2 2" opacity="0.55" />
            <path d={`M${X(t)},${height - padB} l-3,5 h6 z`} fill="#6D4AC2" opacity="0.8" />
          </g>
        ))}
        <path d={gPath} fill="none" stroke={GDD_COLOR} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        {gData.map((d, i) => <circle key={`gc${i}`} cx={X(d.t)} cy={YR(d.value)} r="2" fill={GDD_COLOR} />)}
        <path d={cPath} fill="none" stroke={CLIP_COLOR} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        {cData.map((d, i) => <circle key={`cc${i}`} cx={X(d.t)} cy={YL(d.value)} r="2" fill={CLIP_COLOR} />)}
        {/* Freight-study endpoint value tags on both lines */}
        {gData.length > 0 && (() => { const d = gData[gData.length - 1]; return (<g><circle cx={X(d.t)} cy={YR(d.value)} r="3.4" fill={GDD_COLOR} stroke="#fff" strokeWidth="1.2" /><text x={X(d.t)} y={YR(d.value) - 7} textAnchor="end" fontSize="10.5" fontWeight="700" fill={GDD_COLOR} style={{ fontVariantNumeric: 'tabular-nums' }}>{Math.round(d.value)}</text></g>) })()}
        {cData.length > 0 && (() => { const d = cData[cData.length - 1]; return (<g><circle cx={X(d.t)} cy={YL(d.value)} r="3.4" fill={CLIP_COLOR} stroke="#fff" strokeWidth="1.2" /><text x={X(d.t)} y={YL(d.value) - 7} textAnchor="end" fontSize="10.5" fontWeight="700" fill={CLIP_COLOR} style={{ fontVariantNumeric: 'tabular-nums' }}>{d.value.toFixed(cDec)}</text></g>) })()}
        {weekTicks.map((t, i) => (
          <line key={`wk${i}`} x1={X(t)} x2={X(t)} y1={height - padB} y2={height - padB + 3} stroke="#C7CFC9" strokeWidth="1" />
        ))}
        {xticks.map((tick, i) => (
          <text key={`x${i}`} x={X(tick.t)} y={height - 5} textAnchor={X(tick.t) <= padL + 2 ? 'start' : X(tick.t) >= W - padR - 2 ? 'end' : 'middle'} fontSize="8.5" fill="#9AA6A0" style={{ fontVariantNumeric: 'tabular-nums' }}>{tick.label}</text>
        ))}
      </svg>
      {zoomed && (
        <input type="range" min="0" max="100" value={pan} onChange={(e) => setPan(Number(e.target.value))} className="w-full mt-1" style={{ accentColor: FERN }} aria-label="Scrub across the year" />
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 font-body text-[10.5px]" style={{ color: INK_3 }}>
        <span className="inline-flex items-center gap-1.5"><span style={{ width: 14, height: 0, borderTop: `3px solid ${CLIP_COLOR}`, flexShrink: 0 }} />Clip yield (L)</span>
        <span className="inline-flex items-center gap-1.5"><span style={{ width: 14, height: 0, borderTop: `3px solid ${GDD_COLOR}`, flexShrink: 0 }} />Growth-reg GDD (°C)</span>
        {sIn.length > 0 && <span className="inline-flex items-center gap-1.5"><span style={{ width: 9, height: 9, background: '#6D4AC2', flexShrink: 0, clipPath: 'polygon(50% 100%, 0 0, 100% 0)' }} />spray applied</span>}
      </div>
    </div>
  )
}

// Futures: the current growth-reg cycle projected forward on the forecast. The
// GDD line runs solid up to today then dashed through the forecast until it hits
// the reapply target (ringed). A faint temp line shows the heat driving it.
const TEMP_COLOR = '#2a78d6'
function GddForecastChart({ cycle = [], target = 0, reference = 0, height = 190 }) {
  const [wrapRef, W] = useMeasuredWidth(560)
  const data = cycle.map((p) => ({ t: chartMs(p.date), value: Number(p.value), future: !!p.future, temp: p.temp })).filter((p) => !isNaN(p.t) && !isNaN(p.value)).sort((a, b) => a.t - b.t)
  if (data.length < 2) return <p ref={wrapRef} className="font-body text-[11px] text-slate-400">Once a greens growth-reg spray is in effect, this projects the GDD forward on the forecast to the next reapply.</p>
  const padL = 34, padR = 34, padT = 12, padB = 22, plotW = W - padL - padR, plotH = height - padT - padB
  const tMin = data[0].t, tMax = data[data.length - 1].t
  const X = (t) => padL + (tMax === tMin ? plotW / 2 : ((t - tMin) / (tMax - tMin)) * plotW)
  const gMax = Math.max(...data.map((p) => p.value), target || 0, reference || 0, 1) * 1.1
  const YG = (v) => padT + (1 - v / gMax) * plotH
  const temps = data.map((p) => p.temp).filter((v) => v != null && !isNaN(v))
  const tHi = temps.length ? Math.max(...temps) : null, tLo = temps.length ? Math.min(...temps) : null
  const YT = (v) => (tHi == null || tHi === tLo) ? padT + plotH * 0.5 : padT + (1 - (v - tLo) / (tHi - tLo)) * plotH
  const past = data.filter((p) => !p.future), fut = data.filter((p) => p.future)
  const futJoin = past.length && fut.length ? [past[past.length - 1], ...fut] : fut
  const boundaryT = fut.length ? fut[0].t : null
  const reapply = target > 0 ? data.find((p) => p.value >= target) : null
  const gPast = past.map((d, i) => `${i ? 'L' : 'M'}${X(d.t).toFixed(1)},${YG(d.value).toFixed(1)}`).join(' ')
  const gFut = futJoin.map((d, i) => `${i ? 'L' : 'M'}${X(d.t).toFixed(1)},${YG(d.value).toFixed(1)}`).join(' ')
  const tempPath = temps.length ? data.filter((p) => p.temp != null).map((d, i) => `${i ? 'L' : 'M'}${X(d.t).toFixed(1)},${YT(d.temp).toFixed(1)}`).join(' ') : ''
  const tk = [0, 1, 2, 3]
  const xticks = [0, 1, 2, 3, 4].map((i) => { const t = tMin + (i / 4) * (tMax - tMin); return { t, label: chartMmDd(t) } })
  return (
    <div ref={wrapRef}>
      <svg viewBox={`0 0 ${W} ${height}`} width="100%" height={height} style={{ display: 'block', overflow: 'visible' }}>
        {tk.map((i) => {
          const gv = (i / 3) * gMax
          return (
            <g key={`y${i}`}>
              <line x1={padL} x2={W - padR} y1={YG(gv)} y2={YG(gv)} stroke="#EDF0ED" strokeWidth="1" />
              <text x={padL - 5} y={YG(gv) + 3} textAnchor="end" fontSize="8.5" fill={GDD_COLOR} style={{ fontVariantNumeric: 'tabular-nums' }}>{Math.round(gv)}</text>
            </g>
          )
        })}
        {reference > 0 && reference !== target && reference <= gMax && (
          <>
            <line x1={padL} x2={W - padR} y1={YG(reference)} y2={YG(reference)} stroke={INK_3} strokeWidth="1" strokeDasharray="2 3" opacity="0.6" />
            <text x={padL + 3} y={YG(reference) - 4} textAnchor="start" fontSize="8" fill={INK_3} style={{ fontVariantNumeric: 'tabular-nums' }}>target {reference}</text>
          </>
        )}
        {target > 0 && target <= gMax && (
          <>
            <line x1={padL} x2={W - padR} y1={YG(target)} y2={YG(target)} stroke={GDD_COLOR} strokeWidth="1.2" strokeDasharray="4 2" opacity="0.7" />
            <text x={padL + 3} y={YG(target) + 11} textAnchor="start" fontSize="8" fill={GDD_COLOR} style={{ fontVariantNumeric: 'tabular-nums' }}>reapply {target}</text>
          </>
        )}
        {boundaryT != null && <line x1={X(boundaryT)} x2={X(boundaryT)} y1={padT} y2={height - padB} stroke={INK_3} strokeWidth="1" opacity="0.4" />}
        {boundaryT != null && <text x={X(boundaryT)} y={padT - 2} textAnchor="middle" fontSize="8" fill={INK_3}>today</text>}
        {tempPath && <path d={tempPath} fill="none" stroke={TEMP_COLOR} strokeWidth="1.5" opacity="0.35" strokeLinejoin="round" strokeLinecap="round" />}
        {gPast && <path d={gPast} fill="none" stroke={GDD_COLOR} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />}
        {gFut && <path d={gFut} fill="none" stroke={GDD_COLOR} strokeWidth="2" strokeDasharray="5 3" strokeLinejoin="round" strokeLinecap="round" opacity="0.9" />}
        {past.length > 0 && (() => { const d = past[past.length - 1]; return (<g><circle cx={X(d.t)} cy={YG(d.value)} r="3.4" fill={GDD_COLOR} stroke="#fff" strokeWidth="1.2" /><text x={X(d.t)} y={YG(d.value) - 7} textAnchor="middle" fontSize="10.5" fontWeight="700" fill={GDD_COLOR} style={{ fontVariantNumeric: 'tabular-nums' }}>{Math.round(d.value)}</text></g>) })()}
        {reapply && (() => {
          const rx = X(reapply.t), anc = rx > W - padR - 30 ? 'end' : 'middle', lx = anc === 'end' ? rx - 6 : rx
          return (
            <g>
              <circle cx={rx} cy={YG(reapply.value)} r="4.5" fill="#fff" stroke={GDD_COLOR} strokeWidth="1.8" />
              <text x={lx} y={YG(reapply.value) - 9} textAnchor={anc} fontSize="9.5" fontWeight="700" fill={GDD_COLOR} style={{ fontVariantNumeric: 'tabular-nums' }}>reapply {chartMmDd(reapply.t)}</text>
            </g>
          )
        })()}
        {xticks.map((tick, i) => (
          <text key={`x${i}`} x={X(tick.t)} y={height - 5} textAnchor={i === 0 ? 'start' : i === xticks.length - 1 ? 'end' : 'middle'} fontSize="8.5" fill="#9AA6A0" style={{ fontVariantNumeric: 'tabular-nums' }}>{tick.label}</text>
        ))}
      </svg>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 font-body text-[10.5px]" style={{ color: INK_3 }}>
        <span className="inline-flex items-center gap-1.5"><span style={{ width: 14, height: 0, borderTop: `3px solid ${GDD_COLOR}`, flexShrink: 0 }} />GDD banked</span>
        <span className="inline-flex items-center gap-1.5"><span style={{ width: 14, height: 0, borderTop: `2px dashed ${GDD_COLOR}`, flexShrink: 0 }} />forecast</span>
        {temps.length > 0 && <span className="inline-flex items-center gap-1.5"><span style={{ width: 14, height: 0, borderTop: `2px solid ${TEMP_COLOR}`, opacity: 0.5, flexShrink: 0 }} />mean temp (°C)</span>}
      </div>
    </div>
  )
}

// Guide lines the user places on a metric's charts (as many as they like), each
// a label + value + color. Stored in courseInfo.guides[metric] and passed to
// TrendChart's `guides` prop.
const GUIDE_COLORS = ['#B7791F', '#C0392B', '#3A6B4A', '#2a78d6', '#8A94A0']
function guidesFor(courseInfo, metric) {
  const all = courseInfo && typeof courseInfo.guides === 'object' && courseInfo.guides ? courseInfo.guides : {}
  return Array.isArray(all[metric]) ? all[metric] : []
}
function GuidesEditor({ metric, courseInfo, onSaveCourse, unit = '', title = 'Guide lines' }) {
  const all = courseInfo && typeof courseInfo.guides === 'object' && courseInfo.guides ? courseInfo.guides : {}
  const list = Array.isArray(all[metric]) ? all[metric] : []
  const [open, setOpen] = useState(false)
  const save = (next) => onSaveCourse({ guides: { ...all, [metric]: next } })
  const add = () => save([...list, { id: uid(), label: '', value: '', color: GUIDE_COLORS[list.length % GUIDE_COLORS.length] }])
  const upd = (id, patch) => save(list.map((g) => (g.id === id ? { ...g, ...patch } : g)))
  const del = (id) => save(list.filter((g) => g.id !== id))
  return (
    <div className="bg-white rounded-2xl border border-black/5 shadow-sm overflow-hidden">
      <button onClick={() => setOpen((o) => !o)} className="w-full flex items-center justify-between px-4 py-2.5 text-left">
        <span className="font-body text-[11px] font-bold uppercase tracking-wide" style={{ color: INK_3 }}>{title}{list.length ? ` · ${list.length}` : ''}</span>
        <ChevronDown size={15} style={{ color: INK_3, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }} />
      </button>
      {open && (
        <div className="px-4 pb-4 pt-1 border-t border-black/5 space-y-2">
          {list.length === 0 && <p className="font-body text-[12px] text-slate-400">No guides yet — add reference lines like “Members 10.5” or “Action 6”.</p>}
          {list.map((g) => (
            <div key={g.id} className="rounded-xl p-2.5" style={{ backgroundColor: '#F8FAF9' }}>
              <div className="flex gap-2 items-center">
                <input value={g.label} onChange={(e) => upd(g.id, { label: e.target.value })} placeholder="Label (e.g. Members)" className="flex-1 min-w-0 border border-slate-200 rounded-lg px-2.5 py-1.5 text-sm font-body bg-white" />
                <input value={g.value} onChange={(e) => upd(g.id, { value: e.target.value })} inputMode="decimal" placeholder={unit || 'value'} className="w-20 border border-slate-200 rounded-lg px-2.5 py-1.5 text-sm font-body tnum text-center bg-white" />
                <button onClick={() => del(g.id)} className="shrink-0 p-1.5 rounded-lg" style={{ color: '#C0392B' }} aria-label="Remove guide"><Trash2 size={15} /></button>
              </div>
              <div className="flex gap-1.5 mt-2">
                {GUIDE_COLORS.map((c) => (
                  <button key={c} onClick={() => upd(g.id, { color: c })} className="w-6 h-6 rounded-full" style={{ backgroundColor: c, outline: g.color === c ? `2px solid ${INK_2}` : '1px solid rgba(0,0,0,0.08)', outlineOffset: 1 }} aria-label={`color ${c}`} />
                ))}
              </div>
            </div>
          ))}
          <button onClick={add} className="font-body text-xs font-bold px-3 py-2 rounded-full flex items-center gap-1.5" style={{ color: FOREST, border: `1px solid ${HAIR}` }}><Plus size={13} /> Add guide</button>
        </div>
      )}
    </div>
  )
}

// Season timeline (shape ③): the things you DID — sprays, topdressing, aeration
// and scouting — as color-coded markers on one dated timeline.
function SeasonTimeline({ sheets = [], practices = [], scouting = [], courseFilter = '' }) {
  const [wrapRef, W] = useMeasuredWidth(560)
  const cTok = (s) => String(s || '').trim().split(/\s+/)[0].toLowerCase()
  const inC = (a) => !courseFilter || cTok(a) === cTok(courseFilter)
  const pm = (p, re) => re.test(String(p.practice || ''))
  const lanes = [
    { type: 'Sprays', color: '#eb6834', dates: (sheets || []).filter((s) => sheetApplied(s) && s.date && inC(s.area)).map((s) => s.date) },
    { type: 'Topdress', color: '#1baf7a', dates: (practices || []).filter((p) => p.date && inC(p.area) && pm(p, /topdress|sand/i)).map((p) => p.date) },
    { type: 'Aeration', color: '#2a78d6', dates: (practices || []).filter((p) => p.date && inC(p.area) && pm(p, /aer|vent|tine|core|verti/i)).map((p) => p.date) },
    { type: 'Scouting', color: '#4a3aa7', dates: (scouting || []).filter((s) => s.date && inC(s.area)).map((s) => s.date) },
  ].filter((l) => l.dates.length)
  if (!lanes.length) return <div ref={wrapRef} className="bg-white rounded-2xl border border-black/5 p-8 text-center text-slate-400 font-body text-sm">No sprays, cultural practices or scouting logged yet — they’ll appear here on a season timeline.</div>
  const allMs = lanes.flatMap((l) => l.dates.map((d) => chartMs(d))).filter((t) => !isNaN(t))
  const tMin = Math.min(...allMs), tMax = Math.max(...allMs)
  const H = 40 + lanes.length * 42, padL = 78, padR = 16, padT = 14, padB = 22, plotW = W - padL - padR
  const X = (t) => padL + (tMax === tMin ? plotW / 2 : ((t - tMin) / (tMax - tMin)) * plotW)
  const laneH = (H - padT - padB) / lanes.length
  const monthTicks = []
  { const d = new Date(tMin); d.setDate(1); if (d.getTime() < tMin) d.setMonth(d.getMonth() + 1); while (d.getTime() <= tMax) { monthTicks.push(d.getTime()); d.setMonth(d.getMonth() + 1) } }
  return (
    <div ref={wrapRef}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} style={{ display: 'block', overflow: 'visible' }}>
        {monthTicks.map((t, i) => (
          <g key={`m${i}`}>
            <line x1={X(t)} x2={X(t)} y1={padT} y2={H - padB} stroke="#EDF0ED" strokeWidth="1" />
            <text x={X(t)} y={H - 7} textAnchor="middle" fontSize="8.5" fill="#9AA6A0">{MONTHS_SHORT[new Date(t).getMonth()]}</text>
          </g>
        ))}
        {lanes.map((l, li) => {
          const cy = padT + li * laneH + laneH / 2
          return (
            <g key={l.type}>
              <text x={padL - 10} y={cy + 4} textAnchor="end" fontSize="11" fontWeight="700" fill="#16291F">{l.type}</text>
              <line x1={padL} x2={W - padR} y1={cy} y2={cy} stroke="#E4E1D4" strokeWidth="1" />
              {l.dates.map((d, i) => <circle key={i} cx={X(chartMs(d))} cy={cy} r="4.5" fill={l.color} stroke="#fff" strokeWidth="1.5" />)}
              <text x={W - padR} y={cy - 8} textAnchor="end" fontSize="9" fontWeight="700" fill={l.color}>{l.dates.length}×</text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

const GREEN_EXTRAS = ['Practice Green', 'Putting Green', 'Chipping Green', 'Short Game Green', 'Nursery Green']
// Course/hole-aware greens list for the pickers. Zero or one course → plain
// "Green 1..N" from the configured hole count; several courses → course-prefixed
// holes ("Blue Green 1", "Gold Green 1", …) so a 36- or 54-hole club stays clear.
function greenOptionsFor(courseInfo) {
  const courses = Array.isArray(courseInfo?.courses)
    ? courseInfo.courses.filter((c) => c && Number(c.holes) > 0)
    : []
  if (courses.length > 1) {
    const list = []
    courses.forEach((c) => {
      const n = Math.min(Number(c.holes) || 0, 99)
      const name = String(c.name || 'Course').trim()
      for (let i = 1; i <= n; i++) list.push(`${name} Green ${i}`)
    })
    return [...list, ...GREEN_EXTRAS]
  }
  const holes = courses.length === 1 ? Number(courses[0].holes) : (Number(courseInfo?.holes) || 18)
  const n = Math.min(Math.max(holes || 18, 1), 99)
  return [...Array.from({ length: n }, (_, i) => `Green ${i + 1}`), ...GREEN_EXTRAS]
}
const greenNum = (s) => { const m = String(s).match(/\d+/); return m ? Number(m[0]) : 999 }
const sortGreens = (a, b) => greenNum(a) - greenNum(b) || String(a).localeCompare(String(b))

// Turn a Supabase save error into something the crew can act on. A missing table
// is the common one — it means the phase migration hasn't been run yet.
function saveErrorText(e, migration) {
  const m = String(e?.message || e || '').toLowerCase()
  if (e?.code === '42P01' || m.includes('does not exist') || m.includes('could not find the table') || m.includes('schema cache')) {
    return `The database table isn't set up yet. Run ${migration} once in Supabase → SQL Editor, then try again.`
  }
  return e?.message ? `Could not save: ${e.message}` : 'Could not save — check your connection and try again.'
}
const clipErrorText = (e) => saveErrorText(e, 'supabase/phase10.sql')
const practiceErrorText = (e) => saveErrorText(e, 'supabase/phase11.sql')

function ClippingsTab({ clippings, areas, courseInfo, onSaveCourse, onAddMany, onDelete, courseFilter = '' }) {
  const greenOptions = greenOptionsFor(courseInfo)
  const courseNames = (Array.isArray(courseInfo?.courses) ? courseInfo.courses : []).filter((c) => c && c.name && Number(c.holes) > 0).map((c) => c.name)
  const cfTok = (s) => String(s || '').trim().split(/\s+/)[0].toLowerCase()
  // The global course bar drives the course when one is picked; only fall back to
  // internal course tabs on "All".
  const barCourse = courseFilter ? (courseNames.find((n) => cfTok(n) === cfTok(courseFilter)) || courseFilter) : ''
  const hasCourses = courseNames.length >= 2 && !barCourse
  const [courseTab, setCourseTab] = useState(barCourse || courseNames[0] || 'all')
  useEffect(() => { if (barCourse) setCourseTab(barCourse) }, [barCourse])
  const shortGreen = (g) => { const c = courseNames.find((n) => g.startsWith(n)); return c ? g.slice(c.length).trim() : g }
  // Greens shown in the picker for the active course tab (kept fully separate so
  // Blue and Gold never mix). "Other" holds the practice/putting greens.
  const pickerGreens = !hasCourses ? greenOptions
    : courseTab === 'other' ? greenOptions.filter((g) => !courseNames.some((n) => g.startsWith(n)))
    : greenOptions.filter((g) => g.startsWith(courseTab))
  const [date, setDate] = useState(localDateISO())
  const [unit] = useState('L') // we log clippings in litres
  const [notes, setNotes] = useState('')
  const [selected, setSelected] = useState([]) // green names being logged
  const [vols, setVols] = useState({}) // green -> volume
  const [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState('all')
  const [histOpen, setHistOpen] = useState(false) // full logs list stays tucked away until asked for
  const [picked, setPicked] = useState(null) // a log opened by tapping its point on the graph
  const [msg, setMsg] = useState(null) // { type: 'ok' | 'err', text }

  const toggleGreen = (g) => setSelected((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]))
  const setVol = (g, v) => setVols((prev) => ({ ...prev, [g]: v }))

  const entries = selected.filter((g) => vols[g] !== '' && vols[g] != null)
  const save = async () => {
    if (entries.length === 0) return
    setBusy(true)
    setMsg(null)
    try {
      await onAddMany(entries.map((g) => ({ area: g, date, volume: Number(vols[g]), unit, notes })))
      setVols({})
      setNotes('')
      setMsg({ type: 'ok', text: `Logged ${entries.length} green${entries.length !== 1 ? 's' : ''}.` })
      // keep the selected greens so the same set is ready next time
    } catch (e) {
      console.error(e)
      setMsg({ type: 'err', text: clipErrorText(e) })
    }
    setBusy(false)
  }

  // Scope the history to the course bar (Blue/Gold), matched by first word of the
  // green's name. "All" (no barCourse) shows everything.
  const scoped = barCourse ? clippings.filter((c) => cfTok(c.area) === cfTok(barCourse)) : clippings
  const shown = filter === 'all' ? scoped : scoped.filter((c) => c.area === filter)
  const byArea = {}
  scoped.forEach((c) => { (byArea[c.area] = byArea[c.area] || []).push(c) })

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border-2 p-4 shadow-sm" style={{ borderColor: GOLD }}>
        <p className="font-display text-base font-semibold text-slate-900 mb-1">Log clipping yield</p>
        <p className="font-body text-[11px] text-slate-400 mb-3">Pick every green you collected today, then enter each one's volume — logs them all at once.</p>

        <FieldLabel>Greens</FieldLabel>
        {hasCourses && (
          <div className="flex gap-2 mt-1 mb-2 overflow-x-auto pb-1">
            {[...courseNames, 'other'].map((c) => (
              <button key={c} type="button" onClick={() => setCourseTab(c)} className="font-body text-xs font-bold px-3.5 py-1.5 rounded-full whitespace-nowrap transition" style={courseTab === c ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>{c === 'other' ? 'Practice / Other' : c}</button>
            ))}
          </div>
        )}
        <div className="mt-1 mb-3">
          <PeoplePicker options={pickerGreens} selected={selected} onToggle={toggleGreen} placeholder={hasCourses ? `Search ${courseTab === 'other' ? 'practice' : courseTab} greens…` : 'Search greens — e.g. Blue 3, Gold, Putting…'} max={40} />
        </div>

        {selected.length > 0 && (
          <div className="rounded-xl p-3 mb-3" style={{ backgroundColor: '#F8FAF9' }}>
            <FieldLabel>Volume per green ({unit})</FieldLabel>
            <div className="grid gap-2 mt-1" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(112px,1fr))' }}>
              {[...selected].sort(sortGreens).map((g) => (
                <div key={g}>
                  <span className="block font-body text-[11px] font-semibold text-slate-500 mb-1 truncate" title={g}>{shortGreen(g)}</span>
                  <input type="number" inputMode="decimal" step="any" value={vols[g] ?? ''} onChange={(e) => setVol(g, e.target.value)} className="w-full border border-slate-200 rounded-lg px-3 py-2.5 text-base font-semibold tnum bg-white text-center" placeholder="0" />
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 mb-3">
          <div>
            <FieldLabel>Date</FieldLabel>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
          </div>
          <div>
            <FieldLabel>Unit</FieldLabel>
            <div className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body bg-slate-50 text-slate-600">L (litres)</div>
          </div>
        </div>
        <div className="mb-3">
          <FieldLabel>Notes (optional)</FieldLabel>
          <input value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" placeholder="e.g. damp, double-cut" />
        </div>
        {msg && (
          <div className="rounded-xl px-3 py-2 mb-2 font-body text-[12px] font-semibold" style={msg.type === 'ok' ? { backgroundColor: '#E8F3EC', color: FERN } : { backgroundColor: '#FEE2E2', color: '#B91C1C' }}>
            {msg.text}
          </div>
        )}
        {entries.some((g) => Number(vols[g]) > 50) && (
          <div className="rounded-xl px-3 py-2 mb-2 font-body text-[12px] font-semibold" style={{ backgroundColor: '#FEF3DD', color: '#92660D' }}>
            Some values are over 50&nbsp;L — did you mean mL? Clippings are logged in litres (one green is usually a few litres).
          </div>
        )}
        <button onClick={save} disabled={busy || entries.length === 0} className="w-full py-2.5 rounded-xl text-sm font-bold font-body text-white disabled:opacity-50" style={{ backgroundColor: FOREST }}>
          {busy ? 'Saving…' : `Log ${entries.length || ''} green${entries.length !== 1 ? 's' : ''}`.trim()}
        </button>
        {entries.length === 0 && selected.length > 0 && (
          <p className="font-body text-[11px] text-slate-400 mt-1.5 text-center">Enter a volume for at least one green to save.</p>
        )}
      </div>

      {/* Guide lines (your reference thresholds for these charts) */}
      {onSaveCourse && Object.keys(byArea).length > 0 && (
        <GuidesEditor metric="clip" courseInfo={courseInfo} onSaveCourse={onSaveCourse} unit="vol" title="Clipping guide lines" />
      )}

      {/* Clipping volume & GvX — the single smoothed overlay (Style 2) */}
      {(() => {
        const allLogs = [...shown].filter((c) => c.volume != null && c.volume !== '' && !isNaN(Number(c.volume)))
          .sort((a, b) => String(a.date).localeCompare(String(b.date)))
          .map((c) => ({ date: c.date, value: clipLitres(c), rec: c }))
        if (allLogs.length < 2) return null
        return (
          <div className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
            <div className="flex items-center justify-between mb-1">
              <p className="font-display text-base font-semibold text-slate-900">Clipping volume &amp; GvX{filter !== 'all' ? ` — ${shortGreen(filter)}` : ''}</p>
              <p className="font-body text-[10px] text-slate-400">tap a point to edit</p>
            </div>
            <p className="font-body text-[11px] text-slate-400 mb-2">Daily readings with 7 / 14 / 30-day trailing trackers, inside your target window.</p>
            <TrailingOverlayChart points={allLogs} unit="vol" guides={guidesFor(courseInfo, 'clip')} onPick={(p) => setPicked(p.rec)} />
          </div>
        )
      })()}

      {/* History — tucked behind a toggle so it doesn't fill the screen */}
      {(() => {
        const total = Object.values(byArea).reduce((n, l) => n + l.length, 0)
        return (
          <div className="bg-white rounded-2xl border border-black/5 shadow-sm overflow-hidden">
            <button onClick={() => setHistOpen((o) => !o)} className="w-full flex items-center justify-between px-4 py-3 text-left">
              <span className="font-body text-sm font-semibold" style={{ color: FOREST }}>All logs{total ? ` · ${total}` : ''}</span>
              <span className="flex items-center gap-1.5 font-body text-[11px] font-semibold" style={{ color: INK_3 }}>{histOpen ? 'Hide' : 'View'} <ChevronDown size={15} style={{ transform: histOpen ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }} /></span>
            </button>
            {histOpen && (
              <div className="px-4 pb-4 pt-1 border-t border-black/5">
                <div className="flex gap-2 mb-2 overflow-x-auto pb-1">
                  <button onClick={() => setFilter('all')} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full whitespace-nowrap" style={filter === 'all' ? { backgroundColor: FERN, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>All</button>
                  {Object.keys(byArea).sort(sortGreens).map((a) => (
                    <button key={a} onClick={() => setFilter(a)} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full whitespace-nowrap" style={filter === a ? { backgroundColor: FERN, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>{a}</button>
                  ))}
                </div>
                {shown.length === 0 ? (
                  <div className="text-center text-slate-400 font-body text-sm py-6">No clipping logs yet.</div>
                ) : (
                  <div className="space-y-2">
                    {shown.map((c) => (
                      <div key={c.id} className="bg-white rounded-2xl border border-black/5 p-3 shadow-sm flex items-center gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="font-body text-sm font-semibold text-slate-800 truncate">{c.area}</p>
                          <p className="font-body text-[11px] text-slate-400">{fmtDate(c.date)}{c.notes ? ` · ${c.notes}` : ''}</p>
                        </div>
                        <p className="font-display text-base font-bold text-slate-900 shrink-0">{c.volume} <span className="font-body text-[11px] font-medium text-slate-400">{c.unit}</span></p>
                        <button onClick={() => onDelete(c.id)} className="text-slate-300 hover:text-red-500 transition shrink-0" aria-label="Delete"><Trash2 size={15} /></button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )
      })()}

      {picked && (
        <div className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center p-3" style={{ backgroundColor: 'rgba(26,26,22,0.45)' }} onClick={() => setPicked(null)}>
          <div className="w-full sm:max-w-sm rounded-2xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-1">
              <h3 className="font-display text-base font-semibold" style={{ color: FOREST }}>{picked.area}</h3>
              <button onClick={() => setPicked(null)} aria-label="Close"><X size={18} style={{ color: INK_3 }} /></button>
            </div>
            <p className="font-body text-[12px] mb-4" style={{ color: INK_3 }}>{fmtDate(picked.date)} · {picked.volume} {picked.unit}</p>
            <p className="font-body text-[12px] mb-4" style={{ color: INK_2 }}>To change a clipping log, delete this one and re-log it from the form above.</p>
            <div className="flex gap-2">
              <button onClick={() => setPicked(null)} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body" style={{ color: INK_2, border: `1px solid ${HAIR}` }}>Close</button>
              <button onClick={async () => { if (confirm('Delete this log?')) { await onDelete(picked.id); setPicked(null) } }} className="py-2.5 px-4 rounded-xl text-sm font-bold font-body text-white" style={{ backgroundColor: '#C0392B' }}><Trash2 size={15} /></button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const speedErrorText = (e) => saveErrorText(e, 'supabase/phase18.sql')

// ── GREENS SPEED (STIMPMETER) ───────────────────────────────────────────────
// Log each green's speed (feet) by date. The win is consistency: the day's
// spread across greens (fastest vs slowest) matters as much as the average.
function GreensSpeedTab({ speeds, firmness = [], practices = [], courseInfo, onSaveCourse, onAddMany, onUpdate, onDelete, courseFilter = '' }) {
  const greenOptions = greenOptionsFor(courseInfo)
  const courseNames = (Array.isArray(courseInfo?.courses) ? courseInfo.courses : []).filter((c) => c && c.name && Number(c.holes) > 0).map((c) => c.name)
  const cfTok = (s) => String(s || '').trim().split(/\s+/)[0].toLowerCase()
  const barCourse = courseFilter ? (courseNames.find((n) => cfTok(n) === cfTok(courseFilter)) || courseFilter) : ''
  const hasCourses = courseNames.length >= 2 && !barCourse
  const [courseTab, setCourseTab] = useState(barCourse || courseNames[0] || 'all')
  useEffect(() => { if (barCourse) setCourseTab(barCourse) }, [barCourse])
  const shortGreen = (g) => { const c = courseNames.find((n) => g.startsWith(n)); return c ? g.slice(c.length).trim() : g }
  const pickerGreens = !hasCourses ? greenOptions
    : courseTab === 'other' ? greenOptions.filter((g) => !courseNames.some((n) => g.startsWith(n)))
    : greenOptions.filter((g) => g.startsWith(courseTab))
  const [date, setDate] = useState(localDateISO())
  const [notes, setNotes] = useState('')
  const [selected, setSelected] = useState([])
  const [vals, setVals] = useState({}) // green -> { ft, in } (Stimp feet + inches)
  const [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState('all')
  const [msg, setMsg] = useState(null)
  const [histOpen, setHistOpen] = useState(false) // full readings list stays tucked away until asked for
  const [picked, setPicked] = useState(null) // a reading opened by tapping its point on the graph
  const [camOpen, setCamOpen] = useState(false) // camera roll-out measure (beta)

  const toggleGreen = (g) => setSelected((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]))
  const setVal = (g, part, v) => setVals((prev) => ({ ...prev, [g]: { ...(prev[g] || {}), [part]: v } }))
  const hasReading = (g) => { const v = vals[g] || {}; return (v.ft !== '' && v.ft != null) || (v.in !== '' && v.in != null) }
  // Camera measured a roll-out (decimal feet) → drop it into the first selected
  // green that's still blank, so the crew can eyeball it before saving.
  const applyMeasure = (feet) => {
    const ordered = [...selected].sort(sortGreens)
    const target = ordered.find((g) => !hasReading(g)) || ordered[0]
    if (!target) { setMsg({ type: 'err', text: 'Pick a green first, then measure.' }); return }
    const parts = feetToParts(feet)
    setVal(target, 'ft', parts.ft); setVal(target, 'in', parts.inch)
    setMsg({ type: 'ok', text: `Measured ${fmtStimp(feet)} → ${shortGreen(target)}. Check it, then Save.` })
  }

  const entries = selected.filter(hasReading)
  const save = async () => {
    if (entries.length === 0) return
    setBusy(true); setMsg(null)
    try {
      await onAddMany(entries.map((g) => ({ area: g, date, speed: stimpToFeet(vals[g].ft, vals[g].in), notes })))
      setVals({}); setNotes('')
      setMsg({ type: 'ok', text: `Logged ${entries.length} green${entries.length !== 1 ? 's' : ''}.` })
    } catch (e) { console.error(e); setMsg({ type: 'err', text: speedErrorText(e) }) }
    setBusy(false)
  }

  // Scope every summary/history readout to the course bar (Blue/Gold), matched by
  // the first word of the green's name. "All" (no barCourse) shows everything.
  const scoped = barCourse ? speeds.filter((s) => cfTok(s.area) === cfTok(barCourse)) : speeds

  // Latest reading date and its spread across greens (consistency).
  const latestDate = scoped.length ? scoped.map((s) => s.date).sort().pop() : null
  const latestSet = latestDate ? scoped.filter((s) => s.date === latestDate && s.speed != null) : []
  const nums = latestSet.map((s) => Number(s.speed)).filter((n) => !isNaN(n))
  const avg = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null
  const fast = nums.length ? Math.max(...nums) : null
  const slow = nums.length ? Math.min(...nums) : null
  const spread = fast != null ? Math.round((fast - slow) * 100) / 100 : null
  const fastGreen = latestSet.find((s) => Number(s.speed) === fast)
  const slowGreen = latestSet.find((s) => Number(s.speed) === slow)

  // Latest firmness (Gravities), scoped to the same course bar — shown next to
  // speed so the crew reads speed and firmness together, like DEACON/Playbooks.
  const fScoped = barCourse ? (firmness || []).filter((f) => cfTok(f.area) === cfTok(barCourse)) : (firmness || [])
  const fLatestDate = fScoped.length ? fScoped.map((f) => f.date).sort().pop() : null
  const fNums = fLatestDate ? fScoped.filter((f) => f.date === fLatestDate && f.firmness != null).map((f) => Number(f.firmness)).filter((n) => !isNaN(n)) : []
  const fAvg = fNums.length ? Math.round((fNums.reduce((a, b) => a + b, 0) / fNums.length) * 10) / 10 : null
  const fUnit = (fScoped.find((f) => f.unit) || {}).unit || 'Gravities'

  const shown = filter === 'all' ? scoped : scoped.filter((c) => c.area === filter)
  const byArea = {}
  scoped.forEach((c) => { (byArea[c.area] = byArea[c.area] || []).push(c) })

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border-2 p-4 shadow-sm" style={{ borderColor: GOLD }}>
        <p className="font-display text-base font-semibold text-slate-900 mb-1">Log greens speed</p>
        <p className="font-body text-[11px] text-slate-400 mb-3">Pick the greens you Stimped, then enter each one's reading in feet — logs them all at once.</p>

        <FieldLabel>Greens</FieldLabel>
        {hasCourses && (
          <div className="flex gap-2 mt-1 mb-2 overflow-x-auto pb-1">
            {[...courseNames, 'other'].map((c) => (
              <button key={c} type="button" onClick={() => setCourseTab(c)} className="font-body text-xs font-bold px-3.5 py-1.5 rounded-full whitespace-nowrap transition" style={courseTab === c ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>{c === 'other' ? 'Practice / Other' : c}</button>
            ))}
          </div>
        )}
        <div className="mt-1 mb-3">
          <PeoplePicker options={pickerGreens} selected={selected} onToggle={toggleGreen} placeholder={hasCourses ? `Search ${courseTab === 'other' ? 'practice' : courseTab} greens…` : 'Search greens — e.g. Blue 3, Gold, Putting…'} max={40} />
        </div>

        {selected.length > 0 && (
          <div className="rounded-xl p-3 mb-3" style={{ backgroundColor: '#F8FAF9' }}>
            <FieldLabel>Speed per green (ft &amp; in)</FieldLabel>
            <div className="grid gap-2 mt-1" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(132px,1fr))' }}>
              {[...selected].sort(sortGreens).map((g) => (
                <div key={g}>
                  <span className="block font-body text-[11px] font-semibold text-slate-500 mb-1 truncate" title={g}>{shortGreen(g)}</span>
                  <div className="flex items-center gap-1">
                    <input type="number" inputMode="numeric" value={vals[g]?.ft ?? ''} onChange={(e) => setVal(g, 'ft', e.target.value)} className="w-full min-w-0 border border-slate-200 rounded-lg px-2 py-2.5 text-base font-semibold tnum bg-white text-center" placeholder="9" />
                    <span className="font-body text-sm text-slate-400">'</span>
                    <input type="number" inputMode="numeric" min="0" max="11" value={vals[g]?.in ?? ''} onChange={(e) => setVal(g, 'in', e.target.value)} className="w-full min-w-0 border border-slate-200 rounded-lg px-2 py-2.5 text-base font-semibold tnum bg-white text-center" placeholder="10" />
                    <span className="font-body text-sm text-slate-400">"</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {selected.length > 0 && (
          <button type="button" onClick={() => setCamOpen(true)} className="w-full mb-3 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-bold font-body" style={{ backgroundColor: 'white', color: FOREST, border: `1.5px solid ${GOLD}` }}>
            <Camera size={16} style={{ color: GOLD }} /> Measure roll-out with camera <span style={{ fontSize: 9, fontWeight: 800, color: GOLD, border: `1px solid ${GOLD}`, borderRadius: 5, padding: '1px 4px' }}>BETA</span>
          </button>
        )}

        <div className="mb-3">
          <FieldLabel>Date</FieldLabel>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-base font-body" />
        </div>
        <div className="mb-3">
          <FieldLabel>Notes (optional)</FieldLabel>
          <input value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-base font-body" placeholder="e.g. morning, after roll, before tournament" />
        </div>
        {msg && (
          <div className="rounded-xl px-3 py-2 mb-2 font-body text-[12px] font-semibold" style={msg.type === 'ok' ? { backgroundColor: '#E8F3EC', color: FERN } : { backgroundColor: '#FEE2E2', color: '#B91C1C' }}>{msg.text}</div>
        )}
        <button onClick={save} disabled={busy || entries.length === 0} className="w-full py-2.5 rounded-xl text-sm font-bold font-body text-white disabled:opacity-50" style={{ backgroundColor: FOREST }}>
          {busy ? 'Saving…' : `Log ${entries.length || ''} green${entries.length !== 1 ? 's' : ''}`.trim()}
        </button>
        {entries.length === 0 && selected.length > 0 && (
          <p className="font-body text-[11px] text-slate-400 mt-1.5 text-center">Enter a reading for at least one green to save.</p>
        )}
      </div>

      {/* Latest-day consistency roll-up */}
      {nums.length > 0 && (
        <div className="rounded-2xl p-4 text-white shadow-sm" style={{ backgroundColor: FOREST }}>
          <div className="flex items-center justify-between">
            <div>
              <p className="font-body text-[11px] font-bold uppercase tracking-wide opacity-70">Average speed · {fmtDate(latestDate)}</p>
              <p className="font-display text-3xl font-bold mt-0.5">{fmtStimp(avg)}</p>
            </div>
            <div className="text-right">
              <p className="font-body text-[11px] font-bold uppercase tracking-wide opacity-70">Spread</p>
              <p className="font-display text-2xl font-bold mt-0.5">{spread === 0 ? 'Even' : `${Math.round(spread * 12)}"`}</p>
              <p className="font-body text-[10px] opacity-70">{nums.length} green{nums.length !== 1 ? 's' : ''}</p>
            </div>
          </div>
          {spread > 0 && fastGreen && slowGreen && (
            <p className="font-body text-[11px] opacity-80 mt-2 pt-2" style={{ borderTop: '1px solid rgba(255,255,255,0.15)' }}>
              Fastest {fastGreen.area.replace('Green ', '')} ({fmtStimp(fast)}) · Slowest {slowGreen.area.replace('Green ', '')} ({fmtStimp(slow)})
            </p>
          )}
          {fAvg != null && (
            <p className="font-body text-[11px] opacity-80 mt-2 pt-2" style={{ borderTop: '1px solid rgba(255,255,255,0.15)' }}>
              Firmness {fAvg} {fUnit} · avg of {fNums.length} green{fNums.length !== 1 ? 's' : ''}{fLatestDate !== latestDate ? ` · ${fmtDate(fLatestDate)}` : ''}
            </p>
          )}
        </div>
      )}
      {/* Firmness with no speed logged yet still deserves a readout */}
      {!nums.length && fAvg != null && (
        <div className="rounded-2xl p-4 text-white shadow-sm" style={{ backgroundColor: FOREST }}>
          <p className="font-body text-[11px] font-bold uppercase tracking-wide opacity-70">Firmness · {fmtDate(fLatestDate)}</p>
          <p className="font-display text-3xl font-bold mt-0.5">{fAvg} <span className="text-lg font-semibold opacity-80">{fUnit}</span></p>
          <p className="font-body text-[10px] opacity-70">avg of {fNums.length} green{fNums.length !== 1 ? 's' : ''}</p>
        </div>
      )}

      {/* Guide lines (e.g. Members 10.5, Tournament 12) */}
      {onSaveCourse && Object.keys(byArea).length > 0 && (
        <GuidesEditor metric="speed" courseInfo={courseInfo} onSaveCourse={onSaveCourse} unit="ft" title="Speed guide lines" />
      )}

      {/* Green speed — single smoothed overlay (Style 2) */}
      {(() => {
        const allLogs = [...shown].filter((c) => c.speed != null && c.speed !== '' && !isNaN(Number(c.speed)))
          .sort((a, b) => String(a.date).localeCompare(String(b.date)))
          .map((c) => ({ date: c.date, value: Number(c.speed), rec: c }))
        if (allLogs.length < 2) return null
        // Cultural inputs (mow/roll/brush…) as baseline markers under the speed
        // line — scoped to the same course bar so inputs and speed line up.
        const pracScoped = barCourse ? (practices || []).filter((p) => cfTok(p.area) === cfTok(barCourse)) : (practices || [])
        const markers = pracScoped.filter((p) => p.date).map((p) => ({ t: chartMs(p.date), label: `${p.practice || 'Input'} · ${shortGreen(p.area || '')} ${p.date}`, color: practiceColor(p.practice) }))
        const pracTypes = [...new Set(pracScoped.map((p) => p.practice).filter(Boolean))].slice(0, 8)
        return (
          <div className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
            <div className="flex items-center justify-between mb-1">
              <p className="font-display text-base font-semibold text-slate-900">Green speed{filter !== 'all' ? ` — ${shortGreen(filter)}` : ''}</p>
              <p className="font-body text-[10px] text-slate-400">tap a point to edit</p>
            </div>
            <p className="font-body text-[11px] text-slate-400 mb-2">Daily readings with 7 / 14 / 30-day trailing trackers{markers.length ? '; ticks below mark the day’s mow / roll / brush inputs' : ''}.</p>
            <TrailingOverlayChart points={allLogs} unit="ft" guides={guidesFor(courseInfo, 'speed')} onPick={(p) => setPicked(p.rec)} markers={markers} />
            {pracTypes.length > 0 && (
              <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 justify-center">
                {pracTypes.map((t) => (
                  <span key={t} className="inline-flex items-center gap-1.5 font-body text-[10.5px] font-semibold" style={{ color: INK_2 }}>
                    <span style={{ width: 8, height: 8, borderRadius: '50%', background: practiceColor(t), flexShrink: 0 }} />{t}
                  </span>
                ))}
              </div>
            )}
          </div>
        )
      })()}

      {/* History — tucked behind a toggle so it doesn't fill the screen */}
      {(() => {
        const total = Object.values(byArea).reduce((n, l) => n + l.length, 0)
        return (
          <div className="bg-white rounded-2xl border border-black/5 shadow-sm overflow-hidden">
            <button onClick={() => setHistOpen((o) => !o)} className="w-full flex items-center justify-between px-4 py-3 text-left">
              <span className="font-body text-sm font-semibold" style={{ color: FOREST }}>All readings{total ? ` · ${total}` : ''}</span>
              <span className="flex items-center gap-1.5 font-body text-[11px] font-semibold" style={{ color: INK_3 }}>{histOpen ? 'Hide' : 'View'} <ChevronDown size={15} style={{ transform: histOpen ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }} /></span>
            </button>
            {histOpen && (
              <div className="px-4 pb-4 pt-1 border-t border-black/5">
                <div className="flex gap-2 mb-2 overflow-x-auto pb-1">
                  <button onClick={() => setFilter('all')} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full whitespace-nowrap" style={filter === 'all' ? { backgroundColor: FERN, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>All</button>
                  {Object.keys(byArea).sort(sortGreens).map((a) => (
                    <button key={a} onClick={() => setFilter(a)} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full whitespace-nowrap" style={filter === a ? { backgroundColor: FERN, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>{a.replace('Green ', '')}</button>
                  ))}
                </div>
                {shown.length === 0 ? (
                  <div className="text-center text-slate-400 font-body text-sm py-6">No greens-speed readings yet.</div>
                ) : (
                  <div className="space-y-2">
                    {shown.map((c) => (
                      <SpeedRow key={c.id} c={c} onUpdate={onUpdate} onDelete={onDelete} />
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )
      })()}

      {picked && (
        <SpeedPointEditor
          reading={picked}
          onClose={() => setPicked(null)}
          onUpdate={async (patch) => { await onUpdate(picked.id, patch); setPicked(null) }}
          onDelete={async () => { await onDelete(picked.id); setPicked(null) }}
        />
      )}

      {camOpen && <StimpCam onClose={() => setCamOpen(false)} onResult={applyMeasure} />}
    </div>
  )
}

// Tap-a-point editor — opened from the graph to fix or delete one reading.
function SpeedPointEditor({ reading, onClose, onUpdate, onDelete }) {
  const parts = feetToParts(reading.speed)
  const [ft, setFt] = useState(String(parts.ft))
  const [inch, setInch] = useState(String(parts.inch))
  const [busy, setBusy] = useState(false)
  const save = async () => { if (busy) return; setBusy(true); try { await onUpdate({ speed: stimpToFeet(ft, inch) }) } catch (e) { console.error(e); setBusy(false) } }
  const del = async () => { if (busy) return; if (!confirm('Delete this reading?')) return; setBusy(true); try { await onDelete() } catch (e) { console.error(e); setBusy(false) } }
  return (
    <div className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center p-3" style={{ backgroundColor: 'rgba(26,26,22,0.45)' }} onClick={onClose}>
      <div className="w-full sm:max-w-sm rounded-2xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-1">
          <h3 className="font-display text-base font-semibold" style={{ color: FOREST }}>{reading.area}</h3>
          <button onClick={onClose} aria-label="Close"><X size={18} style={{ color: INK_3 }} /></button>
        </div>
        <p className="font-body text-[12px] mb-4" style={{ color: INK_3 }}>{fmtDate(reading.date)} · edit this reading</p>
        <div className="flex items-center gap-2 mb-4">
          <input type="number" inputMode="numeric" value={ft} onChange={(e) => setFt(e.target.value)} className="w-16 border border-slate-200 rounded-lg px-2 py-2.5 text-lg font-semibold tnum text-center" />
          <span className="font-body text-slate-400">'</span>
          <input type="number" inputMode="numeric" min="0" max="11" value={inch} onChange={(e) => setInch(e.target.value)} className="w-16 border border-slate-200 rounded-lg px-2 py-2.5 text-lg font-semibold tnum text-center" />
          <span className="font-body text-slate-400">"</span>
        </div>
        <div className="flex gap-2">
          <button onClick={save} disabled={busy} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white disabled:opacity-50" style={{ backgroundColor: FOREST }}>{busy ? 'Saving…' : 'Save'}</button>
          <button onClick={del} disabled={busy} className="py-2.5 px-4 rounded-xl text-sm font-bold font-body" style={{ color: '#C0392B', border: '1px solid #E9C9C2' }}><Trash2 size={15} /></button>
        </div>
      </div>
    </div>
  )
}

// One greens-speed history row — tap the reading to fix a mistyped Stimp (ft + in).
function SpeedRow({ c, onUpdate, onDelete }) {
  const [edit, setEdit] = useState(false)
  const [busy, setBusy] = useState(false)
  const parts = feetToParts(c.speed)
  const [ft, setFt] = useState(String(parts.ft))
  const [inch, setInch] = useState(String(parts.inch))

  const start = () => { const p = feetToParts(c.speed); setFt(String(p.ft)); setInch(String(p.inch)); setEdit(true) }
  const save = async () => {
    if (busy) return
    setBusy(true)
    try { await onUpdate(c.id, { speed: stimpToFeet(ft, inch) }); setEdit(false) } catch (e) { console.error(e) }
    setBusy(false)
  }

  if (edit) {
    return (
      <div className="bg-white rounded-2xl border p-3 shadow-sm flex items-center gap-3" style={{ borderColor: FERN }}>
        <div className="min-w-0 flex-1">
          <p className="font-body text-sm font-semibold text-slate-800 truncate">{c.area}</p>
          <p className="font-body text-[11px] text-slate-400">{fmtDate(c.date)}</p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <input type="number" inputMode="numeric" value={ft} onChange={(e) => setFt(e.target.value)} className="w-14 border border-slate-200 rounded-lg px-2 py-2 text-base font-semibold tnum text-center" />
          <span className="font-body text-sm text-slate-400">'</span>
          <input type="number" inputMode="numeric" min="0" max="11" value={inch} onChange={(e) => setInch(e.target.value)} className="w-14 border border-slate-200 rounded-lg px-2 py-2 text-base font-semibold tnum text-center" />
          <span className="font-body text-sm text-slate-400">"</span>
        </div>
        <button onClick={save} disabled={busy} className="w-8 h-8 rounded-full flex items-center justify-center text-white shrink-0 disabled:opacity-50" style={{ backgroundColor: FERN }} aria-label="Save"><Check size={16} /></button>
        <button onClick={() => setEdit(false)} className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 shrink-0" aria-label="Cancel"><X size={16} /></button>
      </div>
    )
  }
  return (
    <div className="bg-white rounded-2xl border border-black/5 p-3 shadow-sm flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <p className="font-body text-sm font-semibold text-slate-800 truncate">{c.area}</p>
        <p className="font-body text-[11px] text-slate-400">{fmtDate(c.date)}{c.notes ? ` · ${c.notes}` : ''}</p>
      </div>
      <button onClick={start} className="font-display text-base font-bold text-slate-900 shrink-0 hover:opacity-70 transition" title="Tap to edit">{fmtStimp(c.speed)}</button>
      <button onClick={start} className="text-slate-300 hover:text-slate-600 transition shrink-0" aria-label="Edit"><Pencil size={14} /></button>
      <button onClick={() => onDelete(c.id)} className="text-slate-300 hover:text-red-500 transition shrink-0" aria-label="Delete"><Trash2 size={15} /></button>
    </div>
  )
}

// Training — print any spray sheet as an intern worksheet (rate blanked, room to
// research the product and work the rate backwards), plus a trainer answer key.
function TrainingTab({ sheets = [], products = [], areas = {}, courseInfo = {} }) {
  const [q, setQ] = useState('')
  const list = [...(sheets || [])].filter((s) => (s.products || []).some((p) => p.product)).sort((a, b) => (b.date || '').localeCompare(a.date || ''))
  const shown = q ? list.filter((s) => `${s.area} ${s.date}`.toLowerCase().includes(q.toLowerCase())) : list
  const printFor = (s, answers) => {
    const area = resolveArea(areas, s.area) || areas[Object.keys(areas)[0]] || {}
    // Scale-to-fit one page (same one-page printer the spray record uses).
    printRecordSinglePage(sheetTrainingHTML(s, area, products, courseInfo, { answers }))
  }
  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <h2 className="font-display text-lg font-semibold text-slate-900">Training</h2>
        <p className="font-body text-xs text-slate-400 mt-0.5">Print any spray sheet as an intern worksheet — the rate is blanked so they work it <b>backwards</b> from the amount per tank, with space to research what each product is and does. Print the answer key for yourself.</p>
      </div>
      <div className="bg-white rounded-2xl border-2 p-3 shadow-sm" style={{ borderColor: GOLD }}>
        <div className="flex items-center gap-2 rounded-xl px-3 py-2" style={{ backgroundColor: '#F8FAF9' }}>
          <Search size={15} className="text-slate-400 shrink-0" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search sheets — area or date…" className="w-full bg-transparent outline-none font-body text-sm" />
        </div>
      </div>
      {shown.length === 0 ? (
        <div className="bg-white rounded-2xl border border-black/5 p-8 text-center text-slate-400 font-body text-sm">No spray sheets yet — build one in Spray Sheets and it'll show here to print for training.</div>
      ) : (
        <div className="space-y-2">
          {shown.map((s) => (
            <div key={s.id} className="bg-white rounded-2xl border border-black/5 p-3 shadow-sm flex items-center gap-3 flex-wrap">
              <div className="min-w-0 flex-1">
                <p className="font-body text-sm font-semibold text-slate-800 truncate">{s.area}</p>
                <p className="font-body text-[11px] text-slate-400">{fmtDate(s.date)} · {(s.products || []).filter((p) => p.product).length} products{s.operator ? ` · ${s.operator}` : ''}</p>
              </div>
              <button onClick={() => printFor(s, false)} className="font-body text-xs font-bold px-3.5 py-2 rounded-full text-white flex items-center gap-1.5 shrink-0" style={{ backgroundColor: FOREST }}><Printer size={13} />Worksheet</button>
              <button onClick={() => printFor(s, true)} className="font-body text-xs font-bold px-3.5 py-2 rounded-full shrink-0" style={{ color: FOREST, border: '1px solid #E2E8F0' }}>Answer key</button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// Soil-lab screen — one home for the two lab reports off the same sample:
// fertility (MLSN nutrients) and organic matter by depth.
function SoilLabScreen({ soilTab, omTab }) {
  const [view, setView] = useState('fertility')
  return (
    <div>
      <div className="flex gap-1.5 mb-4">
        {[['fertility', 'Fertility · MLSN'], ['om', 'Organic Matter']].map(([k, label]) => (
          <button key={k} onClick={() => setView(k)} className="font-body text-sm font-bold px-4 py-2 rounded-full transition"
            style={view === k ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.1)' }}>{label}</button>
        ))}
      </div>
      {view === 'fertility' ? soilTab : omTab}
    </div>
  )
}

// ── ORGANIC MATTER (the greens "2-4-6" test) ────────────────────────────────
// Lab OM% by depth segment (0–2", 2–4", 4–6") per green, tracked over time. The
// top 0–2" drives surface firmness and thatch; you manage it down over years
// with sand topdressing and aeration, so the trend is the whole point. Stored in
// courseInfo.om (no separate table) as [{ id, area, date, method, d02, d24, d46, notes }].
const omTok = (s) => String(s || '').trim().split(/\s+/)[0].toLowerCase()
const omNum = (v) => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v))

function OrganicMatterTab({ courseInfo = {}, onSaveCourse, courseFilter = '' }) {
  const om = Array.isArray(courseInfo.om) ? courseInfo.om : []
  const courseNames = (Array.isArray(courseInfo.courses) ? courseInfo.courses : []).filter((c) => c && c.name && Number(c.holes) > 0).map((c) => c.name)
  const greenOptions = greenOptionsFor(courseInfo).filter((g) => !courseFilter || omTok(g) === omTok(courseFilter))
  const shortGreen = (g) => { const c = courseNames.find((n) => g.startsWith(n)); return c ? g.slice(c.length).trim() : g }

  const [date, setDate] = useState(localDateISO())
  const [method, setMethod] = useState('440') // LOI 360°C or 440°C
  const [selected, setSelected] = useState([])
  const [vals, setVals] = useState({}) // green -> { d02, d24, d46 }
  const [notes, setNotes] = useState('')
  const [msg, setMsg] = useState(null)
  const [logOpen, setLogOpen] = useState(false) // logging form hidden until needed — data + graphs lead
  const [expanded, setExpanded] = useState(() => new Set()) // greens showing the full chart + tests
  const [picked, setPicked] = useState(null) // an OM test opened by tapping its point on a graph
  const toggleExpand = (a) => setExpanded((prev) => { const n = new Set(prev); n.has(a) ? n.delete(a) : n.add(a); return n })

  const scoped = courseFilter ? om.filter((r) => omTok(r.area) === omTok(courseFilter)) : om
  const target = courseInfo.omTarget != null ? courseInfo.omTarget : ''

  const toggleGreen = (g) => setSelected((p) => (p.includes(g) ? p.filter((x) => x !== g) : [...p, g]))
  const setDepth = (g, part, v) => setVals((p) => ({ ...p, [g]: { ...(p[g] || {}), [part]: v } }))
  const hasAny = (g) => { const v = vals[g] || {}; return [v.d02, v.d24, v.d46].some((x) => x !== '' && x != null) }
  const entries = selected.filter(hasAny)

  const save = async () => {
    if (!entries.length) return
    const rows = entries.map((g) => ({ id: uid(), area: g, date, method, d02: omNum(vals[g].d02), d24: omNum(vals[g].d24), d46: omNum(vals[g].d46), notes }))
    setMsg(null)
    try {
      await onSaveCourse({ om: [...om, ...rows] })
      setVals({}); setNotes('')
      setMsg({ type: 'ok', text: `Logged ${rows.length} green${rows.length !== 1 ? 's' : ''}.` })
    } catch (e) {
      console.error(e)
      setMsg({ type: 'err', text: 'Could not save — check your connection and try again.' })
    }
  }
  const updateRow = (id, patch) => onSaveCourse({ om: om.map((r) => (r.id === id ? { ...r, ...patch } : r)) })
  const removeRow = (id) => onSaveCourse({ om: om.filter((r) => r.id !== id) })

  // Group latest-first by green for the summary cards.
  const byArea = {}
  scoped.forEach((r) => { (byArea[r.area] = byArea[r.area] || []).push(r) })
  const areaList = Object.keys(byArea).sort(sortGreens)

  return (
    <div className="space-y-3 max-w-3xl">
      {/* Compact header + log toggle — data and graphs lead, the form is one tap away */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-semibold text-slate-900">Organic Matter{courseFilter ? ` — ${courseFilter}` : ''}</h2>
          <p className="font-body text-[11px] text-slate-400 mt-0.5">The greens “2-4-6” OM% test by depth. Watch the surface 0–2&quot; trend down as you topdress and aerate.</p>
        </div>
        <button onClick={() => setLogOpen((o) => !o)} className="shrink-0 font-body text-xs font-bold px-3.5 py-2 rounded-full text-white flex items-center gap-1.5" style={{ backgroundColor: FOREST }}>
          {logOpen ? <ChevronUp size={14} /> : <Plus size={14} />} {logOpen ? 'Close' : 'Log test'}
        </button>
      </div>

      {/* Collapsible: surface target + log form */}
      {logOpen && (
        <div className="bg-white rounded-2xl border-2 p-4 shadow-sm space-y-3" style={{ borderColor: GOLD }}>
          <div className="flex items-end gap-3 flex-wrap pb-3 border-b border-black/5">
            <div>
              <FieldLabel>Surface (0–2&quot;) target OM%</FieldLabel>
              <input inputMode="decimal" defaultValue={target} onBlur={(e) => onSaveCourse({ omTarget: e.target.value.trim() === '' ? null : Number(e.target.value) })} placeholder="e.g. 4" className="w-24 border border-slate-200 rounded-lg px-3 py-2 text-base font-body tnum" />
            </div>
            <p className="font-body text-[11px] text-slate-400 flex-1 min-w-[180px]">Sand greens often hold ~3–5%. Set yours and every trend shows a target line.</p>
          </div>

          <div>
            <FieldLabel>Greens</FieldLabel>
            <div className="mt-1">
              <PeoplePicker options={greenOptions} selected={selected} onToggle={toggleGreen} placeholder="Search greens — e.g. 5, 12, 15…" max={40} />
            </div>
          </div>

          {selected.length > 0 && (
            <div className="rounded-xl p-3 space-y-2" style={{ backgroundColor: '#F8FAF9' }}>
              <div className="grid gap-2 items-center" style={{ gridTemplateColumns: '1fr repeat(3, 64px)' }}>
                <span className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400">Green</span>
                <span className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400 text-center">0–2&quot;</span>
                <span className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400 text-center">2–4&quot;</span>
                <span className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400 text-center">4–6&quot;</span>
              </div>
              {[...selected].sort(sortGreens).map((g) => (
                <div key={g} className="grid gap-2 items-center" style={{ gridTemplateColumns: '1fr repeat(3, 64px)' }}>
                  <span className="font-body text-[13px] font-semibold text-slate-700 truncate" title={g}>{shortGreen(g)}</span>
                  {['d02', 'd24', 'd46'].map((d) => (
                    <input key={d} type="number" step="0.01" inputMode="decimal" value={vals[g]?.[d] ?? ''} onChange={(e) => setDepth(g, d, e.target.value)} className="w-full border border-slate-200 rounded-lg px-2 py-2 text-base font-semibold tnum bg-white text-center" placeholder="—" />
                  ))}
                </div>
              ))}
            </div>
          )}

          <div className="flex gap-3 flex-wrap">
            <div>
              <FieldLabel>Date</FieldLabel>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="border border-slate-200 rounded-xl px-3 py-2.5 text-base font-body" />
            </div>
            <div>
              <FieldLabel>Method</FieldLabel>
              <div className="flex gap-1.5">
                {['360', '440'].map((m) => (
                  <button key={m} type="button" onClick={() => setMethod(m)} className="font-body text-xs font-bold px-3 py-2.5 rounded-xl transition" style={method === m ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.1)' }}>LOI {m}°</button>
                ))}
              </div>
            </div>
            <div className="flex-1 min-w-[160px]">
              <FieldLabel>Notes (optional)</FieldLabel>
              <input value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-base font-body" placeholder="e.g. Brookside file #28489" />
            </div>
          </div>
          {msg && <div className="rounded-xl px-3 py-2 font-body text-[12px] font-semibold" style={{ backgroundColor: '#E8F3EC', color: FERN }}>{msg.text}</div>}
          <button onClick={save} disabled={!entries.length} className="w-full py-2.5 rounded-xl text-sm font-bold font-body text-white disabled:opacity-50" style={{ backgroundColor: FOREST }}>
            {entries.length ? `Log ${entries.length} green${entries.length !== 1 ? 's' : ''}` : 'Enter at least one depth to save'}
          </button>
        </div>
      )}

      {/* Guide lines for the OM charts (surface target + any extra thresholds) */}
      {areaList.length > 0 && (
        <GuidesEditor metric="om" courseInfo={courseInfo} onSaveCourse={onSaveCourse} unit="%" title="OM guide lines" />
      )}

      {/* Hero — every green's surface 0–2% on one timeline (appears once there
          are tests on 2+ dates so there's an actual trend to draw). */}
      {new Set(scoped.map((r) => r.date)).size >= 2 && (
        <div className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
          <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-1">Surface 0–2% · all greens</p>
          <TrendChart
            unit="%" baseline={0}
            refLine={target !== '' ? { value: Number(target), label: `target ${target}%`, color: '#B7791F' } : null}
            guides={guidesFor(courseInfo, 'om')}
            onPick={(p) => setPicked(p.rec)}
            series={areaList.map((area) => ({
              name: area, pickable: true,
              vals: [...byArea[area]].sort((a, b) => (a.date || '').localeCompare(b.date || '')).filter((r) => r.d02 != null).map((r) => ({ date: r.date, value: r.d02, rec: r })),
              width: 2.2, dots: true,
            }))}
          />
        </div>
      )}

      {/* Per-green — compact rows with an inline sparkline; tap to open the full chart + tests */}
      {areaList.length === 0 ? (
        <div className="bg-white rounded-2xl border border-black/5 p-8 text-center text-slate-400 font-body text-sm">No organic-matter tests logged yet — tap “Log test”.</div>
      ) : (
        <div className="space-y-2">
          {areaList.map((area) => {
            const rows = [...byArea[area]].sort((a, b) => (a.date || '').localeCompare(b.date || ''))
            const latest = rows[rows.length - 1]
            const surfSeries = rows.filter((r) => r.d02 != null).map((r) => ({ date: r.date, value: r.d02, rec: r }))
            const isOpen = expanded.has(area)
            const dv = (v) => (v == null ? '—' : v)
            const over = target !== '' && latest.d02 != null && Number(latest.d02) > Number(target)
            return (
              <div key={area} className="bg-white rounded-2xl border border-black/5 shadow-sm overflow-hidden">
                <button onClick={() => toggleExpand(area)} className="w-full text-left px-4 py-3 flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className="font-body font-semibold text-sm text-slate-900 truncate">{area}</span>
                      <span className="font-body text-[10px] text-slate-400 shrink-0">{rows.length} test{rows.length !== 1 ? 's' : ''} · {fmtDate(latest.date)}</span>
                    </div>
                    <div className="flex items-center gap-3 mt-1 font-body tnum">
                      <span className="text-[15px] font-bold" style={{ color: over ? '#B7791F' : FERN }}>{latest.d02 != null ? `${latest.d02}%` : '—'}</span>
                      <span className="text-[11px] text-slate-400">0–2&quot;</span>
                      <span className="text-[12px] text-slate-500">{dv(latest.d24)} <span className="text-slate-300">2–4</span></span>
                      <span className="text-[12px] text-slate-500">{dv(latest.d46)} <span className="text-slate-300">4–6</span></span>
                    </div>
                  </div>
                  {surfSeries.length >= 2 && <MiniSpark points={surfSeries} color={over ? '#B7791F' : FERN} />}
                  <ChevronDown size={16} className="shrink-0 text-slate-300" style={{ transform: isOpen ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }} />
                </button>
                {isOpen && (
                  <div className="px-4 pb-4 pt-1 border-t border-black/5 space-y-3">
                    <OmProfile row={latest} target={target !== '' ? Number(target) : null} />
                    {surfSeries.length >= 2 && (
                      <div>
                        <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-1">Surface 0–2&quot; OM · trend</p>
                        <TrendChart points={surfSeries} unit="%" baseline={0} refLine={target !== '' ? { value: Number(target), label: `target ${target}%`, color: '#B7791F' } : null} guides={guidesFor(courseInfo, 'om')} shadeGuides onPick={(p) => setPicked(p.rec)} />
                      </div>
                    )}
                    <div>
                      <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-1.5">This green&apos;s tests</p>
                      <div className="space-y-2">
                        {[...byArea[area]].sort((a, b) => (b.date || '').localeCompare(a.date || '')).map((r) => (
                          <OmRow key={r.id} r={r} onUpdate={updateRow} onDelete={removeRow} />
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {picked && (
        <OmPointEditor
          row={picked}
          onClose={() => setPicked(null)}
          onSave={async (patch) => { await updateRow(picked.id, patch); setPicked(null) }}
          onDelete={async () => { await removeRow(picked.id); setPicked(null) }}
        />
      )}
    </div>
  )
}

// Tap-a-point editor for one OM test (the three depths), opened from a graph.
function OmPointEditor({ row, onClose, onSave, onDelete }) {
  const [d02, setD02] = useState(row.d02 ?? '')
  const [d24, setD24] = useState(row.d24 ?? '')
  const [d46, setD46] = useState(row.d46 ?? '')
  const [busy, setBusy] = useState(false)
  const save = async () => { if (busy) return; setBusy(true); try { await onSave({ d02: omNum(d02), d24: omNum(d24), d46: omNum(d46) }) } catch (e) { console.error(e); setBusy(false) } }
  const del = async () => { if (busy) return; if (!confirm('Delete this test?')) return; setBusy(true); try { await onDelete() } catch (e) { console.error(e); setBusy(false) } }
  const F = (label, v, set) => (
    <div className="flex-1">
      <FieldLabel>{label}</FieldLabel>
      <input type="number" step="0.01" inputMode="decimal" value={v} onChange={(e) => set(e.target.value)} className="w-full border border-slate-200 rounded-lg px-2 py-2 text-base font-semibold tnum text-center" placeholder="—" />
    </div>
  )
  return (
    <div className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center p-3" style={{ backgroundColor: 'rgba(26,26,22,0.45)' }} onClick={onClose}>
      <div className="w-full sm:max-w-sm rounded-2xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-1">
          <h3 className="font-display text-base font-semibold" style={{ color: FOREST }}>{row.area}</h3>
          <button onClick={onClose} aria-label="Close"><X size={18} style={{ color: INK_3 }} /></button>
        </div>
        <p className="font-body text-[12px] mb-4" style={{ color: INK_3 }}>{fmtDate(row.date)}{row.method ? ` · LOI ${row.method}°` : ''} · edit this test</p>
        <div className="flex gap-2 mb-4">{F('0–2"', d02, setD02)}{F('2–4"', d24, setD24)}{F('4–6"', d46, setD46)}</div>
        <div className="flex gap-2">
          <button onClick={save} disabled={busy} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white disabled:opacity-50" style={{ backgroundColor: FOREST }}>{busy ? 'Saving…' : 'Save'}</button>
          <button onClick={del} disabled={busy} className="py-2.5 px-4 rounded-xl text-sm font-bold font-body" style={{ color: '#C0392B', border: '1px solid #E9C9C2' }}><Trash2 size={15} /></button>
        </div>
      </div>
    </div>
  )
}

// Tiny inline trend line for the compact green rows — a graph you can see without
// opening the card. Full detail lives in TrendChart when the row is expanded.
function MiniSpark({ points = [], color = FERN, width = 92, height = 30 }) {
  const data = points.filter((p) => p.value != null && !isNaN(Number(p.value))).map((p) => Number(p.value))
  if (data.length < 2) return null
  const min = Math.min(...data), max = Math.max(...data)
  const range = (max - min) || Math.abs(max) || 1
  const n = data.length
  const X = (i) => 2 + (i / (n - 1)) * (width - 4)
  const Y = (v) => 3 + (1 - (v - min) / range) * (height - 6)
  const line = data.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0" style={{ display: 'block' }} aria-hidden="true">
      <path d={line} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={X(n - 1)} cy={Y(data[n - 1])} r="2.4" fill={color} />
    </svg>
  )
}

// The depth profile — three bars (0–2 / 2–4 / 4–6) on a shared 0→max scale so
// the surface vs. deeper contrast reads at a glance.
function OmProfile({ row, target }) {
  const depths = [['0–2"', row.d02, true], ['2–4"', row.d24, false], ['4–6"', row.d46, false]]
  const scaleMax = Math.max(6, ...depths.map((d) => Number(d[1]) || 0)) * 1.1
  return (
    <div className="space-y-1.5">
      {depths.map(([label, v, surf]) => {
        const val = v == null ? null : Number(v)
        const over = surf && target != null && val != null && val > target
        const color = over ? '#B7791F' : surf ? FERN : '#9CA3AF'
        return (
          <div key={label} className="flex items-center gap-2">
            <span className="font-body text-[11px] font-semibold text-slate-500 w-10 shrink-0 tnum">{label}</span>
            <div className="flex-1 h-5 rounded" style={{ backgroundColor: '#F1F4F1', position: 'relative', overflow: 'hidden' }}>
              {val != null && <div className="h-full rounded" style={{ width: `${Math.max(2, (val / scaleMax) * 100)}%`, backgroundColor: color }} />}
            </div>
            <span className="font-body text-[13px] font-bold tnum w-12 text-right shrink-0" style={{ color: over ? '#B7791F' : '#1A1A16' }}>{val != null ? `${val}%` : '—'}</span>
          </div>
        )
      })}
      {target != null && row.d02 != null && Number(row.d02) > target && (
        <p className="font-body text-[11px]" style={{ color: '#B7791F' }}>Surface is above your {target}% target — keep topdressing and aerating to bring it down.</p>
      )}
    </div>
  )
}

// One history row — tap to edit the three depths, or delete.
function OmRow({ r, onUpdate, onDelete }) {
  const [edit, setEdit] = useState(false)
  const [d02, setD02] = useState(r.d02 ?? '')
  const [d24, setD24] = useState(r.d24 ?? '')
  const [d46, setD46] = useState(r.d46 ?? '')
  const start = () => { setD02(r.d02 ?? ''); setD24(r.d24 ?? ''); setD46(r.d46 ?? ''); setEdit(true) }
  const save = () => { onUpdate(r.id, { d02: omNum(d02), d24: omNum(d24), d46: omNum(d46) }); setEdit(false) }
  if (edit) {
    return (
      <div className="bg-white rounded-2xl border p-3 shadow-sm flex items-center gap-2 flex-wrap" style={{ borderColor: FERN }}>
        <span className="font-body text-sm font-semibold text-slate-800 flex-1 min-w-[100px]">{r.area} · {fmtDate(r.date)}</span>
        {[[d02, setD02], [d24, setD24], [d46, setD46]].map(([v, set], i) => (
          <input key={i} type="number" step="0.01" inputMode="decimal" value={v} onChange={(e) => set(e.target.value)} className="w-16 border border-slate-200 rounded-lg px-2 py-2 text-base font-semibold tnum text-center" />
        ))}
        <button onClick={save} className="w-8 h-8 rounded-full flex items-center justify-center text-white" style={{ backgroundColor: FERN }} aria-label="Save"><Check size={16} /></button>
        <button onClick={() => setEdit(false)} className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400" aria-label="Cancel"><X size={16} /></button>
      </div>
    )
  }
  return (
    <div className="bg-white rounded-2xl border border-black/5 p-3 shadow-sm flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <p className="font-body text-sm font-semibold text-slate-800 truncate">{r.area}</p>
        <p className="font-body text-[11px] text-slate-400">{fmtDate(r.date)}{r.method ? ` · LOI ${r.method}°` : ''}{r.notes ? ` · ${r.notes}` : ''}</p>
      </div>
      <p className="font-body text-[13px] tnum text-slate-700 shrink-0">
        <span className="font-bold text-slate-900">{r.d02 != null ? `${r.d02}%` : '—'}</span>
        <span className="text-slate-400"> · {r.d24 != null ? `${r.d24}` : '—'} · {r.d46 != null ? `${r.d46}` : '—'}</span>
      </p>
      <button onClick={start} className="text-slate-300 hover:text-slate-600 transition shrink-0" aria-label="Edit"><Pencil size={14} /></button>
      <button onClick={() => onDelete(r.id)} className="text-slate-300 hover:text-red-500 transition shrink-0" aria-label="Delete"><Trash2 size={15} /></button>
    </div>
  )
}

// ── SOIL TESTS + MLSN FERTILITY RECOMMENDATIONS ─────────────────────────────
// Enter a soil test per area, and the app turns it into a plain fertilizer plan
// using the MLSN guidelines (keep each nutrient above a proven floor; feed what
// the plant uses over the year).
const SOIL_STATUS = {
  deficient: { bg: '#FEE2E2', fg: '#B91C1C', bar: '#DC2626', label: 'Below MLSN — build up' },
  maintain: { bg: '#FEF3DD', fg: '#92660D', bar: '#D97706', label: 'OK — feed to maintain' },
  adequate: { bg: '#E8F3EC', fg: FERN, bar: FERN, label: 'Plenty in reserve' },
  notest: { bg: '#F1F5F9', fg: '#64748B', bar: '#CBD5E1', label: 'Not tested' },
}
// MLSN works in Mehlich-3 ppm (elemental). Some labs (e.g. Logan Labs) report in
// lb/acre, with phosphorus as P₂O₅. Convert entered values to ppm so the engine
// stays consistent no matter which report the user is reading from.
//   ppm = lb/acre ÷ 2  ·  elemental P = P₂O₅ × 0.4364
const LBAC_TO_PPM = 0.5
const P2O5_TO_P = 0.4364
function convertSoilToPpm(form) {
  const n = (v) => (v === '' || v == null || isNaN(Number(v)) ? '' : Number(v))
  const r1 = (v) => (v === '' ? '' : Math.round(v * 10) / 10)
  if (form.units !== 'logan') return { p: form.p, k: form.k, ca: form.ca, mg: form.mg, s: form.s, na: form.na }
  const p = n(form.p), k = n(form.k), ca = n(form.ca), mg = n(form.mg), na = n(form.na)
  return {
    p: r1(p === '' ? '' : p * P2O5_TO_P * LBAC_TO_PPM),
    k: r1(k === '' ? '' : k * LBAC_TO_PPM),
    ca: r1(ca === '' ? '' : ca * LBAC_TO_PPM),
    mg: r1(mg === '' ? '' : mg * LBAC_TO_PPM),
    na: r1(na === '' ? '' : na * LBAC_TO_PPM),
    s: form.s, // Logan reports sulfur (and micros) in ppm already
  }
}

// Plain-English meaning for each soil field, keyed by its form key. Shown on tap
// (iPad) or hover (desktop) so the crew doesn't need to remember the shorthand.
const SOIL_GLOSSARY = {
  p: 'Phosphorus — root development and energy transfer.',
  k: 'Potassium — wear/heat/drought tolerance and water regulation.',
  ca: 'Calcium — cell-wall strength and root growth.',
  mg: 'Magnesium — the core of chlorophyll (green color).',
  s: 'Sulfur — proteins and chlorophyll; mildly acidifying.',
  ph: 'pH — acidity/alkalinity. Ideal ~6.0–6.5; drives how available other nutrients are.',
  cec: 'CEC / TEC — the soil’s nutrient-holding capacity. Low (≈ sand) means nutrients leach.',
  om: 'Organic Matter — decomposed material; helps hold moisture and nutrients.',
  na: 'Sodium — too much harms soil structure and roots; flush it on sand.',
  fe: 'Iron — deep green color without pushing extra growth.',
  mn: 'Manganese — enzyme and chlorophyll function.',
  cu: 'Copper — enzyme function; deficiency is rare.',
  zn: 'Zinc — growth hormones and enzymes.',
  b: 'Boron — cell walls and growing points; needed in tiny amounts.',
  bsCa: 'Calcium base saturation — % of the soil’s exchange sites held by calcium.',
  bsMg: 'Magnesium base saturation — % of exchange sites held by magnesium.',
  bsK: 'Potassium base saturation — % of exchange sites held by potassium.',
  bsNa: 'Sodium base saturation — % held by sodium; keep this low.',
  bsH: 'Exchangeable hydrogen — the acidity-holding portion of the exchange sites.',
}

// A little "i" that reveals a definition on tap (mobile) or hover (desktop).
function InfoTip({ text }) {
  const [open, setOpen] = useState(false)
  if (!text) return null
  return (
    <span className="relative inline-flex align-middle">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onBlur={() => setOpen(false)}
        className="ml-1 text-slate-300 hover:text-slate-500"
        aria-label="What is this?"
      >
        <Info size={11} />
      </button>
      {open && (
        <span className="absolute z-30 left-0 top-full mt-1 w-44 rounded-lg px-2.5 py-1.5 shadow-lg font-body text-[10px] leading-snug normal-case tracking-normal font-medium" style={{ backgroundColor: '#1A1A16', color: '#F7F5EF' }}>
          {text}
        </span>
      )}
    </span>
  )
}

// A numeric field for the soil form. Defined at module scope (not inside the tab)
// so its identity is stable across renders — otherwise React remounts the input
// on every keystroke and it loses focus after one character.
function SoilNum({ label, ph, value, onChange, tip }) {
  return (
    <div>
      <FieldLabel><span className="inline-flex items-center">{label}<InfoTip text={tip} /></span></FieldLabel>
      <input type="number" step="any" inputMode="decimal" value={value ?? ''} onChange={(e) => onChange(e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder={ph} />
    </div>
  )
}

function SoilTestsTab({ soilTests, areas, grassTypes = [], soilTypes = [], courseInfo, courseFilter = '', onAdd, onUpdate, onDelete }) {
  const greenOptions = greenOptionsFor(courseInfo)
  const areaNames = Object.keys(areas || {})
  // The location can be a settings area (Blue Greens) OR an individual green /
  // hole (Green 5), just like clipping yields — so soil can be tracked per hole.
  const areaOptions = [...areaNames, ...greenOptions.filter((g) => !areaNames.includes(g))]
  // Multi-course isolation: which course an area belongs to (by course name /
  // first word), so Blue and Gold tests never average together.
  const courseNames = (Array.isArray(courseInfo?.courses) ? courseInfo.courses : []).filter((c) => c && c.name && Number(c.holes) > 0).map((c) => c.name)
  const hasCourses = courseNames.length >= 2
  // The course picked on the global course bar drives which course's tests show,
  // so Soil Tests follows the same filter as every other screen. Match by first
  // word so "Blue" lines up with a course named "Blue Course".
  const cTok = (s) => String(s || '').trim().split(/\s+/)[0].toLowerCase()
  const filterCourse = courseFilter ? (courseNames.find((n) => cTok(n) === cTok(courseFilter)) || courseNames[0] || 'all') : null
  const [courseTab, setCourseTab] = useState(filterCourse || courseNames[0] || 'all')
  useEffect(() => { if (filterCourse) setCourseTab(filterCourse) }, [filterCourse])
  // Which course an area belongs to (legacy fallback). Greens from the picker are
  // prefixed with the course name; settings areas / generic names fall back to a
  // first-word match. Anything unmatched (practice greens, pre-multi-course
  // "Green 5" entries) is "other".
  const courseOf = (name) => {
    const a = String(name || '').toLowerCase()
    return courseNames.find((n) => a.startsWith(String(n).toLowerCase()))
      || courseNames.find((n) => a.includes(String(n).toLowerCase()))
      || courseNames.find((n) => a.includes(String(n).split(' ')[0].toLowerCase()))
      || ''
  }
  // The course a test is filed under. The course chosen when the test was saved
  // is authoritative (so a test never lands in the wrong tab because its area
  // name didn't match); older tests without one fall back to name inference.
  const courseOfTest = (t) => t.course || courseOf(t.area)

  // Grass + soil context for a chosen location. Settings areas carry it directly;
  // an individual green inherits from the course's greens settings-area so its
  // plan is still variety/soil-aware.
  const greensSeed = () => {
    const key = areaNames.find((a) => /green/i.test(a))
    return key ? { grasses: areas[key]?.grasses || [], soilType: areas[key]?.soilType || '' } : { grasses: [], soilType: '' }
  }
  const contextFor = (name) => (areas[name] ? { grasses: areas[name].grasses || [], soilType: areas[name].soilType || '' } : greensSeed())

  const seed0 = contextFor(areaOptions[0] || '')
  const blank = { area: areaOptions[0] || '', course: courseNames[0] || '', date: localDateISO(), annualN: String(suggestedAnnualN(seed0.grasses).n), units: 'ppm', ph: '', bufferPh: '', om: '', cec: '', p: '', k: '', ca: '', mg: '', s: '', na: '', fe: '', mn: '', cu: '', zn: '', b: '', bsCa: '', bsMg: '', bsK: '', bsNa: '', bsH: '', lab: '', notes: '', grasses: seed0.grasses, soilType: seed0.soilType }
  const [showMicros, setShowMicros] = useState(false)
  const [showBaseSat, setShowBaseSat] = useState(false)
  const [form, setForm] = useState(blank)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState(null) // soil test being edited, or null for a new one
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  // Load an existing test into the form for editing. Stored values are already
  // ppm, so edit in ppm mode (no re-conversion).
  const editTest = (t) => {
    setForm({
      area: t.area, course: t.course || courseOf(t.area) || '', date: t.date || localDateISO(), units: 'ppm',
      annualN: t.annualN != null ? String(t.annualN) : '',
      ph: t.ph ?? '', bufferPh: t.bufferPh ?? '', om: t.om ?? '', cec: t.cec ?? '',
      p: t.p ?? '', k: t.k ?? '', ca: t.ca ?? '', mg: t.mg ?? '', s: t.s ?? '', na: t.na ?? '',
      fe: t.micros?.fe ?? '', mn: t.micros?.mn ?? '', cu: t.micros?.cu ?? '', zn: t.micros?.zn ?? '', b: t.micros?.b ?? '',
      bsCa: t.baseSat?.ca ?? '', bsMg: t.baseSat?.mg ?? '', bsK: t.baseSat?.k ?? '', bsNa: t.baseSat?.na ?? '', bsH: t.baseSat?.h ?? '',
      lab: t.lab ?? '', notes: t.notes ?? '', grasses: t.grasses ?? [], soilType: t.soilType ?? '',
    })
    setEditingId(t.id)
    setShowForm(true)
    setMsg(null)
  }
  // Seed a new test's course from the tab you're viewing (so a test added while
  // looking at Blue is filed under Blue), defaulting to the first course.
  const openNew = () => { setForm({ ...blank, course: hasCourses ? (courseTab === 'all' ? courseNames[0] : (courseTab === 'other' ? '' : courseTab)) : '' }); setEditingId(null); setShowForm(true); setMsg(null) }
  const toggleGrass = (g) => setForm((f) => ({ ...f, grasses: (f.grasses || []).includes(g) ? f.grasses.filter((x) => x !== g) : [...(f.grasses || []), g] }))

  const nSuggest = suggestedAnnualN(form.grasses || [])

  // When the location changes, pull in its grass + soil context and re-suggest N
  // (unless the user hand-typed an N value).
  const pickArea = (v) => setForm((f) => {
    const ctx = contextFor(v)
    const wasSuggested = f.annualN === '' || f.annualN === String(suggestedAnnualN(f.grasses || []).n)
    return { ...f, area: v, grasses: ctx.grasses, soilType: ctx.soilType, annualN: wasSuggested ? String(suggestedAnnualN(ctx.grasses).n) : f.annualN }
  })

  // Settings areas + greens available for the form's currently-selected course.
  // Picking a course here is what files the test — the area is just the spot.
  // Honor each area's Course tag (so Natives, Rough, Driving Range show under the
  // course they're tagged to), not just a first-word name match. "Other" = areas
  // that belong to no course at all.
  const matchesAnyCourse = (name) => courseNames.some((c) => areaInCourse(areas, name, c))
  const belongsToForm = (name, course) => (course ? areaInCourse(areas, name, course) : !matchesAnyCourse(name))
  const formAreaNames = !hasCourses ? areaNames : areaNames.filter((a) => belongsToForm(a, form.course))
  const formGreens = !hasCourses ? greenOptions
    : form.course ? greenOptions.filter((g) => g.startsWith(form.course))
    : greenOptions.filter((g) => !courseNames.some((n) => g.startsWith(n)))
  // Switch the form to another course and jump to that course's first location.
  const pickCourse = (c) => {
    const course = c === 'other' ? '' : c
    const list = !hasCourses ? areaOptions
      : course ? [...areaNames.filter((a) => courseOf(a) === course), ...greenOptions.filter((g) => g.startsWith(course))]
      : [...areaNames.filter((a) => !courseOf(a)), ...greenOptions.filter((g) => !courseNames.some((n) => g.startsWith(n)))]
    const first = list[0] || ''
    const ctx = contextFor(first)
    setForm((f) => ({ ...f, course, area: first, grasses: ctx.grasses, soilType: ctx.soilType, annualN: String(suggestedAnnualN(ctx.grasses).n) }))
  }

  const save = async () => {
    if (!form.area || !form.date) { setMsg({ type: 'err', text: 'Pick a location and a date first.' }); return }
    setBusy(true); setMsg(null)
    try {
      // Store macronutrients as ppm so the engine is unit-agnostic; sodium and
      // micros ride in `extras` for the record (they don't drive the MLSN plan).
      const conv = convertSoilToPpm(form)
      const payload = { ...form, ...conv, extras: {
        na: conv.na, fe: form.fe, mn: form.mn, cu: form.cu, zn: form.zn, b: form.b,
        baseSat: { ca: form.bsCa, mg: form.bsMg, k: form.bsK, na: form.bsNa, h: form.bsH },
      } }
      if (editingId) await onUpdate({ ...payload, id: editingId })
      else await onAdd(payload)
      setForm((f) => ({ ...blank, area: f.area, course: f.course, grasses: f.grasses, soilType: f.soilType, annualN: f.annualN, units: f.units }))
      setShowForm(false)
      setMsg({ type: 'ok', text: editingId ? `Soil test updated for ${form.area}.` : `Soil test saved for ${form.area}.` })
      setEditingId(null)
    } catch (e) {
      console.error(e)
      setMsg({ type: 'err', text: saveErrorText(e, 'supabase/phase12.sql') })
    }
    setBusy(false)
  }

  // Only this course's tests feed the sections/averages/trends — full isolation.
  const courseTests = hasCourses && courseTab !== 'all'
    ? soilTests.filter((t) => (courseTab === 'other' ? !courseOfTest(t) : courseOfTest(t) === courseTab))
    : soilTests

  // Group everything by course section (Greens / Tees / Fairways / …) for tabs.
  // Always show the common sections, plus any others that have data.
  const presentSections = SECTION_ORDER.filter((sec) => courseTests.some((t) => soilSection(t.area) === sec))
  const sections = SECTION_ORDER.filter((sec) => DEFAULT_SECTIONS.includes(sec) || presentSections.includes(sec))
  const [section, setSection] = useState(null)
  const [trendKey, setTrendKey] = useState('k')
  const [areaPick, setAreaPick] = useState('all') // 'all' = whole section, else one hole
  const activeSection = section && sections.includes(section) ? section : (presentSections[0] || 'Greens')
  const sectionTests = courseTests.filter((t) => soilSection(t.area) === activeSection)

  // Holes/areas that have tests in this section, for the individual-area picker.
  const sectionAreas = [...new Set(sectionTests.map((t) => t.area))].sort(sortGreens)
  const pick = areaPick !== 'all' && sectionAreas.includes(areaPick) ? areaPick : 'all'
  const viewTests = pick === 'all' ? sectionTests : sectionTests.filter((t) => t.area === pick)

  // Latest test per hole/area in view...
  const latestByArea = {}
  viewTests.forEach((t) => { if (!latestByArea[t.area]) latestByArea[t.area] = t })
  const latest = Object.values(latestByArea)
  // ...combined into ONE reading (the whole section averaged, or a single hole).
  const sectionAvg = latest.length ? averageTests(latest, pick === 'all' ? activeSection : pick) : null

  // Trend: one point per test date, averaged across whatever is in view.
  // Every metric that gets entered is graphable (accessor handles nested fields).
  const TREND_KEYS = [
    { k: 'ph', label: 'pH', val: (t) => t.ph },
    { k: 'om', label: 'OM%', val: (t) => t.om, unit: '%' },
    { k: 'cec', label: 'CEC', val: (t) => t.cec },
    { k: 'p', label: 'P', val: (t) => t.p, floor: MLSN.P },
    { k: 'k', label: 'K', val: (t) => t.k, floor: MLSN.K },
    { k: 'ca', label: 'Ca', val: (t) => t.ca, floor: MLSN.Ca },
    { k: 'mg', label: 'Mg', val: (t) => t.mg, floor: MLSN.Mg },
    { k: 's', label: 'S', val: (t) => t.s, floor: MLSN.S },
    { k: 'na', label: 'Na', val: (t) => t.na },
  ]
  const trendDef = TREND_KEYS.find((x) => x.k === trendKey) || TREND_KEYS[4]
  const seriesForDef = (def, tests) => {
    const byDate = {}
    tests.forEach((t) => { (byDate[t.date] ||= []).push(t) })
    return Object.keys(byDate).sort().map((d) => {
      const nums = byDate[d].map(def.val).filter((v) => v != null && v !== '' && !isNaN(Number(v))).map(Number)
      return { date: d, value: nums.length ? Math.round((nums.reduce((s, v) => s + v, 0) / nums.length) * 100) / 100 : null }
    }).filter((p) => p.value != null)
  }
  const trendSeries = seriesForDef(trendDef, viewTests)

  // Render a numeric field bound to a form key. Called as a function (not <Num/>)
  // so it renders the stable module-level SoilNum directly and keeps focus.
  const num = (k, label, ph) => <SoilNum key={k} label={label} ph={ph} tip={SOIL_GLOSSARY[k]} value={form[k]} onChange={(v) => set(k, v)} />

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="font-display text-lg font-semibold text-slate-900">Soil Tests</p>
          <p className="font-body text-[11px] text-slate-400">Enter lab results in ppm (Mehlich-3) — the app builds an MLSN fertility plan.</p>
        </div>
        <button onClick={() => { if (showForm) { setShowForm(false); setEditingId(null) } else openNew() }} className="font-body text-xs font-bold px-3.5 py-2 rounded-full text-white flex items-center gap-1.5 shrink-0" style={{ backgroundColor: FOREST }}>
          <Plus size={14} /> {showForm ? 'Close' : 'Add test'}
        </button>
      </div>

      {msg && (
        <div className="rounded-xl px-3 py-2 font-body text-[12px] font-semibold" style={msg.type === 'ok' ? { backgroundColor: '#E8F3EC', color: FERN } : { backgroundColor: '#FEE2E2', color: '#B91C1C' }}>{msg.text}</div>
      )}

      {showForm && (
        <div className="bg-white rounded-2xl border-2 p-4 shadow-sm" style={{ borderColor: GOLD }}>
          {editingId && <p className="font-display text-base font-semibold text-slate-900 mb-2">Edit soil test — {form.area}</p>}
          <div className="mb-3">
            <FieldLabel>Where was this sampled?</FieldLabel>
            {hasCourses && (
              <>
                <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400 mt-1 mb-1">Course</p>
                <div className="flex gap-2 mb-2 overflow-x-auto pb-1">
                  {[...courseNames, 'other'].map((c) => {
                    const on = (form.course || 'other') === c
                    return <button key={c} type="button" onClick={() => pickCourse(c)} className="font-body text-xs font-bold px-3.5 py-1.5 rounded-full whitespace-nowrap transition" style={on ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>{c === 'other' ? 'Practice / Other' : c}</button>
                  })}
                </div>
              </>
            )}
            {formAreaNames.length > 0 && (
              <>
                <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400 mt-1 mb-1">Areas</p>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {formAreaNames.map((a) => {
                    const on = form.area === a
                    return <button key={a} type="button" onClick={() => pickArea(a)} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full transition border" style={on ? { backgroundColor: FOREST, color: 'white', borderColor: FOREST } : { backgroundColor: 'white', color: '#64748B', borderColor: '#E2E8F0' }}>{a}</button>
                  })}
                </div>
              </>
            )}
            <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-1">Greens / holes</p>
            <Combobox value={formGreens.includes(form.area) ? form.area : ''} onChange={(v) => pickArea(v)} options={formGreens} accent={FERN} placeholder={hasCourses ? `Search a ${form.course || 'practice'} green…` : 'Search a green — Blue 3, Gold 12, Putting…'} />
          </div>

          <div className="mb-3">
            <FieldLabel>Test date</FieldLabel>
            <input type="date" value={form.date} onChange={(e) => set('date', e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
          </div>

          <div className="rounded-xl p-3 mb-3" style={{ backgroundColor: '#F5FAF6' }}>
            <p className="font-body text-[11px] font-bold uppercase tracking-wide mb-1" style={{ color: FERN }}>Grass &amp; soil (drives the plan)</p>
            <p className="font-body text-[10px] text-slate-400 mb-2">Prefilled from the area — adjust for an individual hole. Grass sets the N target; sandy soil bumps K &amp; S.</p>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {grassTypes.map((g) => {
                const on = (form.grasses || []).includes(g)
                return (
                  <button key={g} type="button" onClick={() => toggleGrass(g)} className="font-body text-[11px] font-semibold px-2.5 py-1 rounded-full transition border" style={on ? { backgroundColor: FERN, color: 'white', borderColor: FERN } : { backgroundColor: 'white', color: '#64748B', borderColor: '#E2E8F0' }}>{g}</button>
                )
              })}
              {grassTypes.length === 0 && <span className="font-body text-[11px] text-slate-400">Add grass types in Settings → Lists.</span>}
            </div>
            <Select value={form.soilType || ''} onChange={(v) => set('soilType', v)} options={soilTypes} placeholder="Soil type (optional)" />
          </div>

          <div className="rounded-xl p-3 mb-3" style={{ backgroundColor: '#F0F6F2' }}>
            <div className="flex items-center justify-between mb-2 gap-2">
              <p className="font-body text-[11px] font-bold uppercase tracking-wide" style={{ color: FERN }}>Nutrients</p>
              <div className="flex rounded-full overflow-hidden border" style={{ borderColor: '#CFE0D5' }}>
                {[['ppm', 'ppm (Mehlich-3)'], ['logan', 'lb/ac (Logan)']].map(([k, l]) => (
                  <button key={k} type="button" onClick={() => set('units', k)} className="font-body text-[10px] font-bold px-2.5 py-1 transition" style={form.units === k ? { backgroundColor: FERN, color: 'white' } : { backgroundColor: 'white', color: FERN }}>{l}</button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              {num('p', form.units === 'logan' ? 'P₂O₅' : 'P', form.units === 'logan' ? 'lb/ac' : 'ppm')}
              {num('k', 'K', form.units === 'logan' ? 'lb/ac' : 'ppm')}
              {num('ca', 'Ca', form.units === 'logan' ? 'lb/ac' : 'ppm')}
              {num('mg', 'Mg', form.units === 'logan' ? 'lb/ac' : 'ppm')}
              {num('s', 'S', 'ppm')}
            </div>
            {form.units === 'logan' && (
              <p className="font-body text-[10px] text-slate-400 mt-2">Logan reports P as P₂O₅ and K/Ca/Mg in lb/acre — the app converts them to ppm on save (sulfur is already ppm). Use the “Value Found” numbers.</p>
            )}
          </div>

          <div className="rounded-xl p-3 mb-3" style={{ backgroundColor: '#F8FAFC' }}>
            <p className="font-body text-[11px] font-bold uppercase tracking-wide mb-2 text-slate-500">Soil chemistry</p>
            <div className="grid grid-cols-4 gap-2.5">
              {num('ph', 'pH', '6.3')}
              {num('cec', 'CEC / TEC', 'opt.')}
              {num('om', 'OM %', 'opt.')}
              {num('na', 'Na', form.units === 'logan' ? 'lb/ac' : 'ppm')}
            </div>
          </div>

          <div className="rounded-xl p-3 mb-3" style={{ backgroundColor: '#FBF7EF' }}>
            <button type="button" onClick={() => setShowMicros((v) => !v)} className="w-full flex items-center justify-between">
              <span className="font-body text-[11px] font-bold uppercase tracking-wide" style={{ color: '#92660D' }}>Micronutrients (ppm) — optional</span>
              <ChevronRight size={14} className="text-slate-400" style={{ transform: showMicros ? 'rotate(90deg)' : 'none' }} />
            </button>
            {showMicros && (
              <div className="grid grid-cols-5 gap-2 mt-2">
                {num('fe', 'Fe', 'ppm')}
                {num('mn', 'Mn', 'ppm')}
                {num('cu', 'Cu', 'ppm')}
                {num('zn', 'Zn', 'ppm')}
                {num('b', 'B', 'ppm')}
              </div>
            )}
          </div>

          <div className="rounded-xl p-3 mb-3" style={{ backgroundColor: '#F1F5F9' }}>
            <button type="button" onClick={() => setShowBaseSat((v) => !v)} className="w-full flex items-center justify-between">
              <span className="font-body text-[11px] font-bold uppercase tracking-wide text-slate-500">Base saturation (%) — optional</span>
              <ChevronRight size={14} className="text-slate-400" style={{ transform: showBaseSat ? 'rotate(90deg)' : 'none' }} />
            </button>
            {showBaseSat && (
              <div className="grid grid-cols-5 gap-2 mt-2">
                {num('bsCa', 'Ca', '%')}
                {num('bsMg', 'Mg', '%')}
                {num('bsK', 'K', '%')}
                {num('bsNa', 'Na', '%')}
                {num('bsH', 'H', '%')}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 mb-3">
            <div>
              <FieldLabel>Annual N target (lb / M / yr)</FieldLabel>
              <input type="number" inputMode="decimal" step="any" value={form.annualN ?? ''} onChange={(e) => set('annualN', e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="e.g. 4" />
              <p className="font-body text-[10px] text-slate-400 mt-1">{nSuggest.matched ? `Typical for ${(form.grasses || []).join(', ')}: ${nSuggest.n} — adjust as needed.` : 'Set your season N goal for this area.'}</p>
            </div>
            <div>
              <FieldLabel>Lab (optional)</FieldLabel>
              <input value={form.lab} onChange={(e) => set('lab', e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="e.g. Waypoint" />
            </div>
          </div>
          <div className="mb-3">
            <FieldLabel>Notes (optional)</FieldLabel>
            <input value={form.notes} onChange={(e) => set('notes', e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="e.g. sampled greens 0–4 inch" />
          </div>
          <p className="font-body text-[10px] text-slate-400 mb-3">Annual N drives how much nutrient the plant will use over the year. The recommendation keeps each nutrient at or above its MLSN floor (P {MLSN.P}, K {MLSN.K}, Ca {MLSN.Ca}, Mg {MLSN.Mg}, S {MLSN.S} ppm) while covering that use.</p>
          <button onClick={save} disabled={busy} className="w-full py-2.5 rounded-xl text-sm font-bold font-body text-white disabled:opacity-50" style={{ backgroundColor: FOREST }}>{busy ? 'Saving…' : editingId ? 'Update soil test' : 'Save soil test'}</button>
        </div>
      )}

      {/* Course tabs — keep each course's tests fully separate */}
      {hasCourses && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {[...courseNames, 'other'].map((c) => (
            <button key={c} onClick={() => { setCourseTab(c); setSection(null); setAreaPick('all') }} className="font-body text-xs font-bold px-3.5 py-2 rounded-full whitespace-nowrap transition" style={courseTab === c ? { backgroundColor: GOLD, color: FOREST } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>{c === 'other' ? 'Practice / Other' : c}</button>
          ))}
        </div>
      )}

      {/* Section tabs — Greens / Tees / Fairways / … (always shown) */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {sections.map((sec) => {
          const has = presentSections.includes(sec)
          return (
            <button key={sec} onClick={() => setSection(sec)} className="font-body text-xs font-bold px-3.5 py-2 rounded-full whitespace-nowrap transition" style={sec === activeSection ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: has ? '#64748B' : '#B4BAC4', border: '1px solid rgba(0,0,0,0.08)' }}>
              {sec}
            </button>
          )
        })}
      </div>

      {/* Area picker — whole section average, or one hole on its own */}
      {sectionAreas.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto pb-1 -mt-1">
          <button onClick={() => setAreaPick('all')} className="font-body text-[11px] font-bold px-3 py-1.5 rounded-full whitespace-nowrap transition" style={pick === 'all' ? { backgroundColor: FERN, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>All (avg)</button>
          {sectionAreas.map((a) => (
            <button key={a} onClick={() => setAreaPick(a)} className="font-body text-[11px] font-bold px-3 py-1.5 rounded-full whitespace-nowrap transition" style={pick === a ? { backgroundColor: FERN, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>{a.replace('Green ', '#')}</button>
          ))}
        </div>
      )}

      {sectionAvg ? (
        <>
          {/* One combined reading — the whole section averaged, or a single hole */}
          <SoilRecCard test={sectionAvg} area={resolveArea(areas, latest[0]?.area)} titleOverride={pick === 'all' ? `${activeSection} — average of ${sectionAvg.count} sample${sectionAvg.count !== 1 ? 's' : ''}` : pick} />

          {/* Trend graph — pick any metric; the card stays put so you can switch */}
          <div className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
            <div className="flex items-center justify-between mb-1">
              <p className="font-body text-sm font-semibold text-slate-900">{pick === 'all' ? activeSection : pick} trend</p>
              <p className="font-body text-[10px] text-slate-400">{pick === 'all' ? `avg across ${activeSection.toLowerCase()} each test` : 'this location over time'}</p>
            </div>
            <div className="flex flex-wrap gap-1.5 mb-3">
              {TREND_KEYS.map((t) => (
                <button key={t.k} onClick={() => setTrendKey(t.k)} className="font-body text-[11px] font-semibold px-2.5 py-1 rounded-full transition" style={t.k === trendKey ? { backgroundColor: FERN, color: 'white' } : { backgroundColor: '#F0F6F2', color: FERN }}>{t.label}</button>
              ))}
            </div>
            {trendSeries.length === 0 ? (
              <p className="font-body text-[12px] text-slate-400 py-4 text-center">No {trendDef.label} entered on these tests yet.</p>
            ) : (
              <>
                <TrendChart points={trendSeries} unit={trendDef.unit || 'ppm'} refLine={trendDef.floor ? { value: trendDef.floor, label: `MLSN ${trendDef.floor}` } : null} trailing />
                {trendSeries.length < 2 && <p className="font-body text-[10px] text-slate-400 mt-1.5 text-center">Add another test date to draw the trend line.</p>}
              </>
            )}
          </div>

          {/* The individual samples that make up this section (to review / delete) */}
          <div className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
            <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-2">Samples in {activeSection.toLowerCase()}</p>
            <div className="space-y-1.5">
              {latest.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-2">
                  <span className="font-body text-sm text-slate-700 truncate flex-1">{t.area}</span>
                  <span className="font-body text-[11px] text-slate-400 shrink-0">{fmtDate(t.date)}</span>
                  <button onClick={() => editTest(t)} className="font-body text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0" style={{ backgroundColor: '#F0F6F2', color: FERN }}>Edit</button>
                  <button onClick={() => onDelete(t.id)} className="text-slate-300 hover:text-red-500 transition shrink-0" aria-label="Delete"><Trash2 size={14} /></button>
                </div>
              ))}
            </div>
          </div>
        </>
      ) : (
        !showForm && <div className="bg-white rounded-2xl border border-black/5 p-8 text-center text-slate-400 font-body text-sm">No soil tests in {activeSection} yet. Tap “Add test” and pick a {activeSection === 'Greens' ? 'green/hole' : activeSection.toLowerCase().replace(/s$/, '')}.</div>
      )}
    </div>
  )
}

function SoilRecCard({ test, area = {}, onDelete, titleOverride }) {
  // Prefer the grass/soil captured on the test (works for per-hole tests); fall
  // back to the settings area if an older test didn't store it.
  const grasses = (test.grasses && test.grasses.length ? test.grasses : area.grasses) || []
  const soilType = test.soilType || area.soilType || ''
  const rec = recommend(test, test.annualN, { grasses, soilType })
  const tested = rec.rows.filter((r) => r.status !== 'notest')
  const context = [grasses.join(', '), soilType].filter(Boolean).join(' · ')
  return (
    <div className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="min-w-0">
          <p className="font-body text-sm font-semibold text-slate-900 truncate">{titleOverride || test.area}</p>
          <p className="font-body text-[11px] text-slate-400">{test.date ? `Latest ${fmtDate(test.date)}` : ''}{test.lab ? ` · ${test.lab}` : ''} · N {rec.annualN} lb/M/yr{rec.nSource === 'grass' ? ' (from grass)' : ''}</p>
          {context && <p className="font-body text-[10px] text-slate-400 truncate">{context}</p>}
        </div>
        {onDelete && <button onClick={() => onDelete(test.id)} className="text-slate-300 hover:text-red-500 transition shrink-0" aria-label="Delete"><Trash2 size={15} /></button>}
      </div>

      {rec.soil?.note && (
        <div className="rounded-xl px-3 py-2 mb-2 font-body text-[11px]" style={{ backgroundColor: rec.soil.sandy ? '#FEF3DD' : '#F0F6F2', color: rec.soil.sandy ? '#92660D' : FERN }}>
          {rec.soil.note}
        </div>
      )}

      {rec.ph && (
        <div className="rounded-xl px-3 py-2 mb-3 font-body text-[12px]" style={{ backgroundColor: rec.ph.status === 'ok' ? '#E8F3EC' : '#FEF3DD', color: rec.ph.status === 'ok' ? FERN : '#92660D' }}>
          {rec.ph.text}
        </div>
      )}

      {tested.length === 0 ? (
        <p className="font-body text-[12px] text-slate-400">No nutrient values entered on this test.</p>
      ) : (
        <div className="space-y-2.5">
          {tested.map((r) => {
            const st = SOIL_STATUS[r.status]
            return (
              <div key={r.key}>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-body text-sm font-semibold text-slate-800">{r.label}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    {r.applyLbM > 0 && <span className="font-body text-[12px] font-bold" style={{ color: st.fg }}>Apply {r.applyLbM} lb/M</span>}
                    <span className="font-body text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: st.bg, color: st.fg }}>{st.label}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${Math.max(3, Math.min(100, Math.round((r.soilPpm / (r.mlsnPpm * 2)) * 100)))}%`, backgroundColor: st.bar }} />
                  </div>
                  <span className="font-body text-[10px] text-slate-400 shrink-0 w-24 text-right">{r.soilPpm} / {r.mlsnPpm} ppm min</span>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {(() => {
        const na = test.na
        const hasNa = na != null && na !== ''
        const highNa = hasNa && Number(na) >= 50
        const micros = test.micros || {}
        const microChips = Object.entries({ Fe: micros.fe, Mn: micros.mn, Cu: micros.cu, Zn: micros.zn, B: micros.b }).filter(([, v]) => v != null && v !== '')
        if (!hasNa && microChips.length === 0) return null
        return (
          <div className="mt-3 pt-3 border-t border-slate-100">
            {hasNa && (
              <div className="rounded-xl px-3 py-2 mb-2 font-body text-[11px]" style={highNa ? { backgroundColor: '#FEF3DD', color: '#92660D' } : { backgroundColor: '#F8FAFC', color: '#64748B' }}>
                Sodium {na} ppm{highNa ? ' — elevated for a sand green; flush with irrigation and consider gypsum to displace it.' : ' — in a comfortable range.'}
              </div>
            )}
            {microChips.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                <span className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400 self-center">Micros:</span>
                {microChips.map(([k, v]) => (
                  <span key={k} className="font-body text-[10px] px-2 py-0.5 rounded-full" style={{ backgroundColor: '#FBF7EF', color: '#92660D' }}>{k} {v}</span>
                ))}
              </div>
            )}
          </div>
        )
      })()}

      {(() => {
        const bs = baseSaturation(test.baseSat || {})
        if (bs.length === 0) return null
        const tone = { ok: { bg: '#E8F3EC', fg: FERN }, low: { bg: '#FEF3DD', fg: '#92660D' }, high: { bg: '#FEE2E2', fg: '#B91C1C' } }
        return (
          <div className="mt-3 pt-3 border-t border-slate-100">
            <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-1.5">Base saturation (ideal band)</p>
            <div className="flex flex-wrap gap-1.5">
              {bs.map((r) => {
                const t = tone[r.status] || tone.ok
                const range = r.key === 'na' ? `<${r.hi}%` : `${r.lo}–${r.hi}%`
                return <span key={r.key} className="font-body text-[10px] font-semibold px-2 py-0.5 rounded-full" style={{ backgroundColor: t.bg, color: t.fg }}>{r.label} {r.value}% <span className="opacity-60">({range})</span></span>
              })}
            </div>
            <p className="font-body text-[9px] text-slate-400 mt-1.5">Informational — MLSN drives the plan above, not base saturation.</p>
          </div>
        )
      })()}

      <p className="font-body text-[10px] text-slate-400 mt-3">MLSN plan — “Apply” is pounds of the nutrient per 1,000 sq ft for the year. Split it across your fertilizer applications. Guidance only; pair with agronomic judgment.</p>
    </div>
  )
}

// ── CULTURAL PRACTICES ──────────────────────────────────────────────────────
// Log the non-spray work — mow, roll, topdress, aerify and the rest — across
// several areas at once, so the record shows everything that touched the turf,
// not just chemicals.
const PRACTICE_OPTIONS = ['Mow', 'Roll', 'Brush', 'Groom', 'Verticut', 'Topdress', 'Aerify', 'Spike/Slice', 'Blow/Drag', 'Water-in']
function PracticesTab({ practices, areas, onAddMany, onDelete }) {
  const areaNames = Object.keys(areas || {})
  const [practice, setPractice] = useState('Mow')
  const [date, setDate] = useState(localDateISO())
  const [selected, setSelected] = useState([])
  const [value, setValue] = useState('')
  const [unit, setUnit] = useState('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState('all')
  const [histOpen, setHistOpen] = useState(false) // full log list stays tucked away until asked for
  const [msg, setMsg] = useState(null) // { type: 'ok' | 'err', text }

  const toggleArea = (a) => setSelected((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]))
  const allOn = selected.length === areaNames.length && areaNames.length > 0
  const toggleAll = () => setSelected(allOn ? [] : [...areaNames])

  const save = async () => {
    if (selected.length === 0) return
    setBusy(true)
    setMsg(null)
    try {
      await onAddMany(selected.map((a) => ({ area: a, practice, date, value: value === '' ? null : Number(value), unit, notes })))
      setValue(''); setNotes('')
      setMsg({ type: 'ok', text: `Logged ${practice} on ${selected.length} area${selected.length !== 1 ? 's' : ''}.` })
      // keep the practice + selected areas ready for the next log
    } catch (e) {
      console.error(e)
      setMsg({ type: 'err', text: practiceErrorText(e) })
    }
    setBusy(false)
  }

  const shown = filter === 'all' ? practices : practices.filter((p) => p.practice === filter)
  const usedPractices = [...new Set(practices.map((p) => p.practice))]
  // Last-14-days count per practice, for the quick summary strip.
  const cutoff = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10)
  const recentCounts = {}
  practices.filter((p) => p.date >= cutoff).forEach((p) => { recentCounts[p.practice] = (recentCounts[p.practice] || 0) + 1 })
  const summary = Object.entries(recentCounts).sort((a, b) => b[1] - a[1])

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border-2 p-4 shadow-sm" style={{ borderColor: GOLD }}>
        <p className="font-display text-base font-semibold text-slate-900 mb-1">Log a practice</p>
        <p className="font-body text-[11px] text-slate-400 mb-3">Pick what you did and every area it happened on — logs them all at once.</p>

        <FieldLabel>Practice</FieldLabel>
        <div className="flex flex-wrap gap-1.5 mt-1 mb-3">
          {PRACTICE_OPTIONS.map((p) => {
            const on = practice === p
            return (
              <button key={p} type="button" onClick={() => setPractice(p)} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full transition border" style={on ? { backgroundColor: FOREST, color: 'white', borderColor: FOREST } : { backgroundColor: 'white', color: '#64748B', borderColor: '#E2E8F0' }}>
                {p}
              </button>
            )
          })}
        </div>

        <div className="flex items-center justify-between mb-1">
          <FieldLabel>Areas</FieldLabel>
          {areaNames.length > 0 && (
            <button type="button" onClick={toggleAll} className="font-body text-[11px] font-bold" style={{ color: FERN }}>{allOn ? 'Clear all' : 'Select all'}</button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5 mt-1 mb-3">
          {areaNames.map((a) => {
            const on = selected.includes(a)
            return (
              <button key={a} type="button" onClick={() => toggleArea(a)} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full transition border" style={on ? { backgroundColor: FERN, color: 'white', borderColor: FERN } : { backgroundColor: 'white', color: '#64748B', borderColor: '#E2E8F0' }}>
                {a}
              </button>
            )
          })}
          {areaNames.length === 0 && <p className="font-body text-xs text-slate-400">Add areas in Spray Ops → Settings first.</p>}
        </div>

        <div className="grid grid-cols-3 gap-3 mb-3">
          <div>
            <FieldLabel>Date</FieldLabel>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
          </div>
          <div>
            <FieldLabel>Amount (opt.)</FieldLabel>
            <input type="number" inputMode="decimal" step="any" value={value} onChange={(e) => setValue(e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" placeholder="e.g. 2" />
          </div>
          <div>
            <FieldLabel>Unit (opt.)</FieldLabel>
            <input value={unit} onChange={(e) => setUnit(e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" placeholder="passes, lbs/M" />
          </div>
        </div>
        <div className="mb-3">
          <FieldLabel>Notes (optional)</FieldLabel>
          <input value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" placeholder="e.g. .100 HOC, double-cut, sand topdress" />
        </div>
        {msg && (
          <div className="rounded-xl px-3 py-2 mb-2 font-body text-[12px] font-semibold" style={msg.type === 'ok' ? { backgroundColor: '#E8F3EC', color: FERN } : { backgroundColor: '#FEE2E2', color: '#B91C1C' }}>
            {msg.text}
          </div>
        )}
        <button onClick={save} disabled={busy || selected.length === 0} className="w-full py-2.5 rounded-xl text-sm font-bold font-body text-white disabled:opacity-50" style={{ backgroundColor: FOREST }}>
          {busy ? 'Saving…' : `Log ${practice}${selected.length ? ` · ${selected.length} area${selected.length !== 1 ? 's' : ''}` : ''}`}
        </button>
      </div>

      {summary.length > 0 && (
        <div className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
          <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-2">Last 14 days</p>
          <div className="flex flex-wrap gap-1.5">
            {summary.map(([p, n]) => (
              <span key={p} className="font-body text-[11px] font-semibold px-2.5 py-1 rounded-full" style={{ backgroundColor: '#F0F6F2', color: FERN }}>{p} · {n}</span>
            ))}
          </div>
        </div>
      )}

      {/* Full log — tucked behind a toggle so it doesn't fill the screen */}
      <div className="bg-white rounded-2xl border border-black/5 shadow-sm overflow-hidden">
        <button onClick={() => setHistOpen((o) => !o)} className="w-full flex items-center justify-between px-4 py-3 text-left">
          <span className="font-body text-sm font-semibold" style={{ color: FOREST }}>All practice logs{practices?.length ? ` · ${practices.length}` : ''}</span>
          <span className="flex items-center gap-1.5 font-body text-[11px] font-semibold" style={{ color: INK_3 }}>{histOpen ? 'Hide' : 'View'} <ChevronDown size={15} style={{ transform: histOpen ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }} /></span>
        </button>
        {histOpen && (
          <div className="px-4 pb-4 pt-1 border-t border-black/5">
            <div className="flex gap-2 mb-2 overflow-x-auto pb-1">
              <button onClick={() => setFilter('all')} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full whitespace-nowrap" style={filter === 'all' ? { backgroundColor: FERN, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>All</button>
              {usedPractices.map((p) => (
                <button key={p} onClick={() => setFilter(p)} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full whitespace-nowrap" style={filter === p ? { backgroundColor: FERN, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>{p}</button>
              ))}
            </div>
            {shown.length === 0 ? (
              <div className="text-center text-slate-400 font-body text-sm py-6">No practices logged yet.</div>
            ) : (
              <div className="space-y-2">
                {shown.map((p) => (
                  <div key={p.id} className="bg-white rounded-2xl border border-black/5 p-3 shadow-sm flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-body text-sm font-semibold text-slate-800 truncate">{p.practice} · {p.area}</p>
                      <p className="font-body text-[11px] text-slate-400 truncate">{fmtDate(p.date)}{p.value != null ? ` · ${p.value}${p.unit ? ` ${p.unit}` : ''}` : ''}{p.notes ? ` · ${p.notes}` : ''}</p>
                    </div>
                    <button onClick={() => onDelete(p.id)} className="text-slate-300 hover:text-red-500 transition shrink-0" aria-label="Delete"><Trash2 size={15} /></button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

// ── SOIL-TEMP APPLICATION TIMING ────────────────────────────────────────────
const MONTH_ABBR = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const monthRange = (months = []) => (months.length ? `${MONTH_ABBR[months[0]]}–${MONTH_ABBR[months[months.length - 1]]}` : '')
const TIMING_STATUS_STYLE = {
  now: { bg: '#E8F3EC', fg: '#2C5238', dot: '#3A6B4A', label: 'Apply now' },
  soon: { bg: '#FEF3DD', fg: '#7A5E12', dot: '#C9A84C', label: 'Getting close' },
  later: { bg: '#F1F5F9', fg: '#64748B', dot: '#CBD5E1', label: 'Not yet' },
  passed: { bg: '#F3E0D9', fg: '#8A3520', dot: '#B4553D', label: 'Window passed' },
  offseason: { bg: '#F8FAFC', fg: '#94A3B8', dot: '#E2E8F0', label: 'Out of season' },
  unknown: { bg: '#F1F5F9', fg: '#64748B', dot: '#CBD5E1', label: '—' },
}
// Soil-temp timing window id → Knowledge/fungicide disease id (only disease
// windows with efficacy ratings).
const TIMING_DISEASE_ID = { dollarspot: 'dollar_spot', brownpatch: 'brown_patch', pythium: 'pythium', anthracnose: 'anthracnose', fairyring: 'fairy_ring' }
function TimingTab({ soilSeries, hasLocation, products = [] }) {
  const [openFung, setOpenFung] = useState(null)
  if (!hasLocation) return <ComingSoonCard title="Set your location first" desc="Soil temperature comes from your course location. Add it in Spray Ops → Settings → Location, then come back." />
  const soilNow = currentSoilTemp(soilSeries)
  const trend = soilTrend(soilSeries)
  const rate = soilRate(soilSeries)
  const now = new Date()
  const WIN_BY_ID = Object.fromEntries(TIMING_WINDOWS.map((w) => [w.id, w]))
  // Show every window here (including out-of-season), so the whole list is visible.
  const timings = applicationTimings(soilNow, trend, now, {}, true)
  const recent = (soilSeries || []).slice(-30).map((d) => ({ date: d.date, value: d.soil != null ? d.soil : d.temp }))

  return (
    <div className="space-y-4">
      <div className="rounded-2xl p-4 text-white shadow-sm flex items-center justify-between flex-wrap gap-3" style={{ backgroundColor: FOREST }}>
        <div>
          <p className="font-body text-[11px] font-bold uppercase tracking-wide opacity-70">Soil temperature · 2&quot;</p>
          <p className="font-display text-3xl font-bold mt-0.5">{soilNow != null ? `${soilNow}°F` : '—'}</p>
        </div>
        <span className="font-body text-xs font-bold px-3 py-1.5 rounded-full" style={{ backgroundColor: 'rgba(255,255,255,0.15)' }}>
          {trend === 'rising' ? '↑ Warming' : trend === 'falling' ? '↓ Cooling' : '→ Holding'}
        </span>
      </div>

      {recent.length >= 2 && (
        <div className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
          <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-2">Soil temp · last {recent.length} days</p>
          <TrendChart points={recent} unit="°F" trailing />
        </div>
      )}

      {timings.length === 0 ? (
        <div className="bg-white rounded-2xl border border-black/5 p-8 text-center text-slate-400 font-body text-sm">No application windows in season right now.</div>
      ) : (
        <div className="space-y-2">
          {timings.map((t) => {
            const st = TIMING_STATUS_STYLE[t.status] || TIMING_STATUS_STYLE.unknown
            return (
              <div key={t.id} className="bg-white rounded-2xl border border-black/5 p-3.5 shadow-sm">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-body text-sm font-semibold text-slate-800 truncate">{t.label}</span>
                  <span className="font-body text-[11px] font-bold px-2.5 py-1 rounded-full flex items-center gap-1.5 shrink-0" style={{ backgroundColor: st.bg, color: st.fg }}>
                    <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: st.dot }} />{t.status === 'offseason' ? monthRange(t.months) : st.label}
                  </span>
                </div>
                <p className="font-body text-[11px] text-slate-400">Trigger ~{t.threshold}°F ({t.direction === 'falling' ? 'cooling' : 'warming'}){t.months ? ` · ${monthRange(t.months)}` : ''} · {t.note}</p>
                {(() => {
                  // Predictive countdown for pre-emergent windows — project when the
                  // soil crosses the germination threshold and the apply-by date.
                  if (t.status === 'offseason') return null
                  const w = WIN_BY_ID[t.id]
                  const proj = projectWindow(w, soilNow, rate, now)
                  if (!proj) return null
                  let tone, title, line
                  if (proj.crossed) {
                    const rising = t.direction !== 'falling'
                    // The "too late — use a post-emergent" message only makes sense
                    // for PRE-EMERGENT HERBICIDES. For disease preventives (snow
                    // mold, take-all), PGR/seedhead, seeding and fertilization
                    // windows, crossing the threshold means the apply window is
                    // OPEN, not missed — and a risk "watch" means pressure is on.
                    const isPreEm = w.type === 'preEmRising' || w.id === 'fallpreem'
                    const isWatch = w.type === 'watchWarm'
                    if (isPreEm) {
                      tone = { bg: '#FDECEA', fg: '#B23A2E', dot: '#B23A2E' }
                      title = rising ? 'Germination underway' : 'Flush underway'
                      line = `Soil is already ${rising ? 'at/above' : 'at/below'} ~${t.threshold}°F. A pre-emergent now only catches seed that hasn’t germinated — treat young plants with a post-emergent.`
                    } else if (isWatch) {
                      tone = { bg: '#FEF3DD', fg: '#92660D', dot: '#B7791F' }
                      title = 'Pressure building'
                      line = `Soil is ${rising ? 'at/above' : 'at/below'} ~${t.threshold}°F — conditions favor it now.${t.note ? ` ${t.note}` : ''}`
                    } else {
                      tone = { bg: '#E8F3EC', fg: '#2C5238', dot: '#3A6B4A' }
                      title = 'In the window — apply now'
                      line = `Soil is ${rising ? 'at/above' : 'at/below'} ~${t.threshold}°F — you’re in the window.${t.note ? ` ${t.note}` : ''}`
                    }
                  } else if (proj.stalled) {
                    return null // soil isn't moving toward the threshold — nothing to project
                  } else if (proj.overdue) {
                    tone = { bg: '#FEF3DD', fg: '#92660D', dot: '#B7791F' }
                    title = 'Apply now'
                    line = `Soil crosses ~${t.threshold}°F in ~${proj.daysToThreshold} days (est. ${fmtDate(proj.thresholdDate)}). You're inside the ${proj.lead}-day watering-in lead — get it down now.`
                  } else {
                    tone = { bg: '#EAF2FB', fg: '#1E5BB8', dot: '#2563EB' }
                    title = `Apply by ${fmtDate(proj.applyByDate)}`
                    line = `Soil crosses ~${t.threshold}°F in ~${proj.daysToThreshold} days (est. ${fmtDate(proj.thresholdDate)}). Apply ~${proj.applyDays} days out so it's watered in first.`
                  }
                  return (
                    <div className="mt-1.5 rounded-lg p-2 flex gap-2" style={{ backgroundColor: tone.bg }}>
                      <span className="w-1.5 h-1.5 rounded-full mt-1 shrink-0" style={{ backgroundColor: tone.dot }} />
                      <div className="min-w-0">
                        <p className="font-body text-[11px] font-bold" style={{ color: tone.fg }}>{title}{rate != null && !proj.crossed ? ` · soil ${rate > 0 ? '+' : ''}${rate}°/day` : ''}</p>
                        <p className="font-body text-[11px] text-slate-600 leading-relaxed mt-0.5">{line}</p>
                        {w.split && !proj.crossed && <p className="font-body text-[10px] text-slate-500 mt-0.5">Split app: follow up ~3–4 weeks later to extend control through the germination window.</p>}
                        {w.phenology && <p className="font-body text-[10px] text-slate-400 mt-0.5">🌱 {w.phenology}</p>}
                      </div>
                    </div>
                  )
                })()}
                {(() => {
                  const active = t.status === 'now' || t.status === 'soon'
                  const body = active ? t.control : t.watch
                  if (!body) return null
                  const did = TIMING_DISEASE_ID[t.id]
                  const src = active && did ? ratingsSourceFor(did) : null
                  const open = openFung === t.id
                  const list = src ? fungicidesFor(did, src).map((f) => ({ ...f, owned: !!ownedMatch(f, products) })).sort((a, b) => (b.owned ? 1 : 0) - (a.owned ? 1 : 0) || b.score - a.score) : []
                  return (
                    <div className="mt-1.5 rounded-lg p-2" style={{ backgroundColor: active ? '#F0F6F2' : '#F8FAFC' }}>
                      <p className="font-body text-[9px] font-bold uppercase tracking-wide mb-0.5" style={{ color: active ? FERN : '#94A3B8' }}>{active ? 'How to control' : 'Watch for'}</p>
                      <p className="font-body text-[11px] text-slate-600 leading-relaxed">{body}</p>
                      {src && list.length > 0 && (
                        <>
                          <button onClick={() => setOpenFung(open ? null : t.id)} className="font-body text-[11px] font-bold mt-1.5" style={{ color: '#6D4AC2' }}>{open ? 'Hide rated fungicides' : `See rated fungicides (${list.length})`}</button>
                          {open && (
                            <div className="space-y-1.5 mt-1.5">
                              {(list.slice(0, 6)).map((f, i) => {
                                const sc = f.score >= 3.5 ? { bg: '#DDEEDF', fg: '#2E7D46' } : f.score >= 2.5 ? { bg: '#FBF0D5', fg: '#9A6B12' } : { bg: '#EEF1F4', fg: '#64748B' }
                                return (
                                  <div key={i} className="flex items-center gap-2">
                                    <span className="font-body text-[11px] font-bold rounded px-1.5 py-0.5 shrink-0 w-9 text-center" style={{ backgroundColor: sc.bg, color: sc.fg }}>{f.rating}</span>
                                    <div className="min-w-0 flex-1">
                                      <p className="font-body text-[12px] font-semibold text-slate-800 truncate">{f.trade || f.ai}{f.owned && <span className="font-body text-[10px] font-bold ml-1.5" style={{ color: '#2E7D46' }}>✓ in library</span>}</p>
                                      <p className="font-body text-[10px] text-slate-400 truncate">{f.ai}{f.frac ? ` · FRAC ${f.frac}` : ''}{f.interval ? ` · every ${f.interval} d` : ''}</p>
                                    </div>
                                  </div>
                                )
                              })}
                              <p className="font-body text-[10px] text-slate-400">{src === 'Rutgers' ? 'Rutgers 1–4 (4 best)' : 'NC State ++'} · rotate FRAC codes · follow the label.</p>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )
                })()}
              </div>
            )
          })}
        </div>
      )}
      <p className="font-body text-[10px] text-slate-400">Soil temp is a 2-inch estimate from your location. Windows are published transition-zone starting points — pair with your own read and local extension guidance.</p>
    </div>
  )
}

// The Turf Performance home — an at-a-glance roll-up of everything the other
// tabs track (GDD, growth-reg timing, clippings, soil, practices), each tile
// tappable to jump into the detail tab.
function TurfDashboard({ daily = [], sheets = [], products = [], areas = {}, clippings = [], soilTests = [], practices = [], speeds = [], soilSeries = [], courseInfo = {}, hasLocation, onGo }) {
  // Use the GDD tab's saved target/lead (stored in °C-days) rather than a fixed
  // number. The dashboard accumulates GDD in °F-days (base 32°F), so convert
  // the °C target with ×1.8 (0°C ≡ 32°F; 200 °C-days = 360 °F-days, the old
  // default). "Soon" starts once within the saved lead window.
  const gddTargetC = Number(courseInfo.gddTarget) > 0 ? Number(courseInfo.gddTarget) : 200
  const gddLeadC = courseInfo.gddLead != null ? Number(courseInfo.gddLead) : 20
  const PGR_TARGET = Math.round(gddTargetC * 1.8)
  const PGR_SOON = Math.round(Math.max(0, gddTargetC - gddLeadC) * 1.8)
  const gddSeries = gddFromDaily(daily)
  const seasonGdd = gddSeries.length ? gddSeries[gddSeries.length - 1].acc : 0
  const seasonDays = gddSeries.length
  const forecastGdd = Math.round((daily || []).filter((d) => d.date > localDateISO() && d.tMax != null && d.tMin != null).slice(0, 7).reduce((s, d) => s + Math.max(0, (d.tMax + d.tMin) / 2 - 50), 0))

  // Pre-emergent nudge — the nearest actionable germination window, so Home
  // flags it without opening the Timing tab. Only surfaces when it's in season
  // and the soil is close to (or past) the germination threshold.
  const preemNow = currentSoilTemp(soilSeries)
  const preemRate = soilRate(soilSeries)
  const PREEM_IDS = ['crabgrass', 'goosegrass', 'fallpreem']
  let preem = null
  if (preemNow != null) {
    const month = new Date().getMonth() + 1
    const rankProj = (p) => (p.crossed ? 0 : p.overdue ? 1 : (p.applyDays ?? 999))
    const cands = TIMING_WINDOWS
      .filter((w) => PREEM_IDS.includes(w.id) && w.months.includes(month))
      .map((w) => ({ w, proj: projectWindow(w, preemNow, preemRate, new Date()) }))
      .filter((x) => x.proj && !x.proj.stalled)
      .sort((a, b) => rankProj(a.proj) - rankProj(b.proj))
    preem = cands[0] || null
  }

  // Growth-reg timing — GDD since each area's last growth-suppressing spray.
  const supMap = suppressionMap(products)
  // Ignore future-dated sprays (planned but not yet out) so tomorrow's spray
  // doesn't reset the growth-reg clock before it actually happens.
  const todayIsoPgr = localDateISO()
  const lastByArea = {}
  const areaHasPGR = {}
  ;(sheets || []).filter((s) => sheetApplied(s) && s.date && s.date <= todayIsoPgr).forEach((s) => {
    const sup = (s.products || []).filter((p) => supMap[p.product])
    if (!sup.length) return
    if (sup.some((p) => supMap[p.product] === 'pgr')) areaHasPGR[s.area] = true
    if (!lastByArea[s.area] || s.date > lastByArea[s.area]) lastByArea[s.area] = s.date
  })
  const pgrRows = Object.keys(areaHasPGR).map((area) => {
    const gdd = gddSince(daily, lastByArea[area], 32)
    return { area, gdd, status: gdd >= PGR_TARGET ? 'due' : gdd >= PGR_SOON ? 'soon' : 'ok' }
  }).sort((a, b) => b.gdd - a.gdd)
  const dueCount = pgrRows.filter((r) => r.status === 'due').length
  const soonCount = pgrRows.filter((r) => r.status === 'soon').length
  const topPgr = pgrRows[0]

  // Clippings — latest reading + direction against the one before it (same area).
  const clipsSorted = [...clippings].sort((a, b) => (a.date || '').localeCompare(b.date || ''))
  const lastClip = clipsSorted[clipsSorted.length - 1]
  const prevSameArea = lastClip ? clipsSorted.filter((c) => c.area === lastClip.area && c.date < lastClip.date).pop() : null
  // Compare in litres so a mL reading vs an L one doesn't flip the direction.
  const clipDir = lastClip && prevSameArea ? ((clipLitres(lastClip) ?? 0) > (clipLitres(prevSameArea) ?? 0) ? 'up' : (clipLitres(lastClip) ?? 0) < (clipLitres(prevSameArea) ?? 0) ? 'down' : 'flat') : null

  const lastSoil = [...soilTests].sort((a, b) => (a.date || '').localeCompare(b.date || '')).pop()
  const lastPractice = [...practices].filter((p) => p.date).sort((a, b) => a.date.localeCompare(b.date)).pop()
  // Greens speed — average across the most recent reading date.
  const speedDate = speeds.length ? speeds.map((s) => s.date).sort().pop() : null
  const speedNums = speedDate ? speeds.filter((s) => s.date === speedDate && s.speed != null).map((s) => Number(s.speed)) : []
  const speedAvg = speedNums.length ? speedNums.reduce((a, b) => a + b, 0) / speedNums.length : null
  const daysAgo = (d) => { if (!d) return null; const n = Math.round((Date.now() - new Date(d + 'T00:00:00').getTime()) / 86400000); return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago` }

  const Tile = ({ onClick, icon, label, value, sub, tint = '#F0F6F2', fg = FERN }) => (
    <button onClick={onClick} className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm text-left w-full hover:shadow-md transition">
      <div className="flex items-center gap-2 mb-2">
        <span className="w-8 h-8 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: tint, color: fg }}>{icon}</span>
        <span className="font-body text-[11px] font-bold uppercase tracking-wide text-slate-400">{label}</span>
      </div>
      <p className="font-display text-xl font-bold text-slate-900 leading-tight">{value}</p>
      {sub && <p className="font-body text-[12px] text-slate-400 mt-0.5">{sub}</p>}
    </button>
  )

  return (
    <div className="space-y-4">
      {/* Season GDD hero */}
      <button onClick={() => onGo('gdd')} className="w-full text-left rounded-2xl p-4 text-white shadow-sm" style={{ backgroundColor: FOREST }}>
        <p className="font-body text-[11px] font-bold uppercase tracking-wide opacity-70">Season GDD (base 50°F)</p>
        <p className="font-display text-3xl font-bold mt-0.5">{hasLocation ? Math.round(seasonGdd).toLocaleString() : '—'}</p>
        <p className="font-body text-[11px] opacity-70 mt-0.5">{hasLocation ? `Accumulated since Jan 1 · ${seasonDays} days of weather${forecastGdd > 0 ? ` · +${forecastGdd} forecast next 7 days` : ''}` : 'Add your course location in Settings to track GDD'}</p>
      </button>

      {preem && (() => {
        const { w, proj } = preem
        let tone, head, line
        if (proj.crossed) {
          tone = { bg: '#FDECEA', fg: '#B23A2E', dot: '#B23A2E' }
          head = `${w.label} · germination underway`
          line = `Soil already past ~${w.threshold}°F. A pre-emergent now only catches un-germinated seed — treat young plants post-emergent.`
        } else if (proj.overdue) {
          tone = { bg: '#FEF3DD', fg: '#92660D', dot: '#B7791F' }
          head = `${w.label} · apply now`
          line = `Soil crosses ~${w.threshold}°F in ~${proj.daysToThreshold} days (est. ${fmtDate(proj.thresholdDate)}). You're inside the ${proj.lead}-day watering-in lead.`
        } else {
          tone = { bg: '#EAF2FB', fg: '#1E5BB8', dot: '#2563EB' }
          head = `${w.label} · apply by ${fmtDate(proj.applyByDate)}`
          line = `Soil crosses ~${w.threshold}°F in ~${proj.daysToThreshold} days (est. ${fmtDate(proj.thresholdDate)}). Apply ~${proj.applyDays} days out to water in first.`
        }
        return (
          <button onClick={() => onGo('timing')} className="w-full text-left rounded-2xl p-4 shadow-sm flex items-start gap-3 hover:shadow-md transition" style={{ backgroundColor: tone.bg }}>
            <span className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 mt-0.5" style={{ backgroundColor: '#fff', color: tone.fg }}><Bug size={16} /></span>
            <div className="min-w-0 flex-1">
              <p className="font-body text-[10px] font-bold uppercase tracking-wide" style={{ color: tone.fg }}>Pre-emergent window{preemRate != null && !proj.crossed ? ` · soil ${preemRate > 0 ? '+' : ''}${preemRate}°/day` : ''}</p>
              <p className="font-body text-sm font-semibold text-slate-800 mt-0.5">{head}</p>
              <p className="font-body text-[12px] text-slate-500 leading-relaxed mt-0.5">{line}</p>
            </div>
            <ChevronRight size={18} className="text-slate-300 shrink-0 mt-1" />
          </button>
        )
      })()}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Tile
          onClick={() => onGo('gdd')}
          icon={<TrendingUp size={16} />}
          label="Growth-Reg Timing"
          tint={dueCount ? '#FEE2E2' : '#F0F6F2'} fg={dueCount ? '#B91C1C' : FERN}
          value={pgrRows.length === 0 ? 'No PGR logged' : dueCount ? `${dueCount} area${dueCount !== 1 ? 's' : ''} due` : soonCount ? `${soonCount} due soon` : 'All on track'}
          sub={topPgr ? `${topPgr.area}: ${topPgr.gdd} / ${PGR_TARGET} GDD` : 'Log a growth-reg spray to start the clock'}
        />
        <Tile
          onClick={() => onGo('clippings')}
          icon={<ClipboardList size={16} />}
          label="Clipping Yield"
          value={lastClip ? `${lastClip.volume} ${lastClip.unit || ''}`.trim() : 'No logs yet'}
          sub={lastClip ? `${lastClip.area} · ${daysAgo(lastClip.date)}${clipDir ? ` · ${clipDir === 'up' ? '▲ up' : clipDir === 'down' ? '▼ down' : '– flat'}` : ''}` : 'Log clipping volumes to track growth'}
        />
        <Tile
          onClick={() => onGo('soil')}
          icon={<Droplet size={16} />}
          label="Soil Tests"
          value={soilTests.length ? `${soilTests.length} on file` : 'No tests yet'}
          sub={lastSoil ? `Last: ${lastSoil.area || 'test'} · ${daysAgo(lastSoil.date)}` : 'Add a soil test to track nutrients'}
        />
        <Tile
          onClick={() => onGo('practices')}
          icon={<Scissors size={16} />}
          label="Cultural Practices"
          value={lastPractice ? lastPractice.practice : 'None logged'}
          sub={lastPractice ? `${lastPractice.area || ''}${lastPractice.area ? ' · ' : ''}${daysAgo(lastPractice.date)}` : 'Log aeration, topdressing, rolling…'}
        />
      </div>

      <button onClick={() => onGo('speed')} className="w-full bg-white rounded-2xl border border-black/5 p-4 shadow-sm flex items-center gap-3 text-left hover:shadow-md transition">
        <span className="w-8 h-8 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: '#F0F6F2', color: FERN }}><Gauge size={16} /></span>
        <div className="min-w-0 flex-1">
          <p className="font-body text-sm font-semibold text-slate-800">Greens Speed{speedAvg != null ? ` · ${fmtStimp(speedAvg)} avg` : ''}</p>
          <p className="font-body text-[12px] text-slate-400">{speedAvg != null ? `${speedNums.length} green${speedNums.length !== 1 ? 's' : ''} · ${daysAgo(speedDate)}` : 'Log Stimpmeter readings to track consistency'}</p>
        </div>
        <ChevronRight size={18} className="text-slate-300 shrink-0" />
      </button>
    </div>
  )
}

function ComingSoonCard({ title, desc }) {
  return (
    <div className="bg-white rounded-2xl border border-black/5 p-10 text-center shadow-sm">
      <p className="font-display text-lg font-semibold text-slate-900 mb-2">{title}</p>
      <p className="font-body text-sm text-slate-400 max-w-sm mx-auto">{desc}</p>
    </div>
  )
}
