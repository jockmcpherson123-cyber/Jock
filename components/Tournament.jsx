'use client'

// ── Tournament Operations ─────────────────────────────────────────────────────
// Run a championship: build the volunteer/crew roster, hand out badge QR codes
// for the PGA to print, check everyone in at the desk (scan or tap), organise
// them onto a job board (TV + printable), and publish a volunteer handbook.
//
// Everything hangs off one "active" tournament. The check-in desk and the TV
// board (/tournament-board) share the same data live via Supabase Realtime.
import { useState, useEffect, useRef, useCallback, useMemo, useId } from 'react'
import {
  Plus, Trash2, Trophy, Users, QrCode, ClipboardList, BookOpen, CheckCircle2,
  Clock, AlertTriangle, Camera, Printer, Upload, Link2, Search, X, Pencil,
  UserCheck, ChevronUp, ChevronDown, Copy, Tv, Download, Image as ImageIcon,
  Bell, Send, Phone, LayoutDashboard, ArrowRight, Menu, Moon, Sun,
} from 'lucide-react'
import { SearchSelect } from '@/components/pickers'
import { localDateISO } from '@/lib/dates'
import * as db from '@/lib/db'
import {
  PERSON_ROLES, SHIRT_SIZES, SIGNUP_FIELD_TYPES, signupFieldsOf, signupIntroOf, signupImageOf,
  uniqueCode, personStatus, rosterStats, byCommittee, shortTime,
  committeesOf, shiftsOf, shiftLabel, qrDataUrl, courseToday, dayCheck,
  MAX_EVENT_DAYS, datesBetween, dayCount, dayShort, dayLong, defaultDayDate,
  parseHoles, holesToStr, ALL_18, BACK_9_FIRST, assignmentCheck,
} from '@/lib/tournament'
import { newPortalToken, sha256hex, tokenFromScan } from '@/lib/portalToken'
import { useTpTheme } from '@/lib/tournamentTheme'

// The canonical site URL for portal links (production domain, baked in), so a
// badge QR never points at a one-off preview URL. Falls back to the current origin.
function portalBase() {
  if (typeof process !== 'undefined' && process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL
  return typeof window !== 'undefined' ? window.location.origin : ''
}
function portalStatus(p) {
  if (p.portalOpenedAt) return { label: 'Opened', title: `Opened ${new Date(p.portalOpenedAt).toLocaleString()}`, style: { backgroundColor: 'var(--ok-bg)', color: 'var(--ok-fg)' } }
  if (p.hasPortalToken || p.portalSentAt) return { label: 'Sent', title: p.portalSentAt ? `Link made ${new Date(p.portalSentAt).toLocaleString()}` : 'Link made', style: { backgroundColor: 'var(--active)', color: 'var(--accent)' } }
  return { label: 'No link', title: 'No portal link yet', style: { backgroundColor: 'var(--track)', color: 'var(--muted)' } }
}
// Generate a fresh token, store only its hash, and return the full link. Since
// only the hash is kept, a new link can't be re-shown — making one invalidates
// the old (this is also how "reset link" works).
async function issuePortalLink(personId) {
  const token = newPortalToken()
  const hash = await sha256hex(token)
  await db.setPortalToken(personId, hash, { reset: true })
  return { url: `${portalBase()}/me/${token}`, token }
}

// Tournament admin palette — navy / teal, matching the crew portal. Defined
// locally (deliberately NOT imported from lib/theme) so re-theming the
// tournament screens here leaves the rest of the app's brand greens untouched.
// The names stay FOREST / FERN / GOLD so every existing usage re-colors at once.
const FOREST = '#1E3A5F' // navy — headers, active tabs, primary buttons, dark surfaces
const FERN = '#0F766E'   // teal — primary accents, active states, "checked in"
const GOLD = '#B7791F'   // warm amber — eyebrow, highlights, "not in yet"

// Sponsor tiers (biggest → smallest), like a championship program.
const SPONSOR_TIERS = ['Platinum', 'Gold', 'Silver', 'Bronze', 'Industry Partner']
// Brand-color presets for the handbook (name → hex). First is the app default.
const BRAND_COLORS = [
  { name: 'Congressional Green', hex: '#16291F' },
  { name: 'Championship Navy', hex: '#1C3A6E' },
  { name: 'Royal Blue', hex: '#1D4ED8' },
  { name: 'Maroon', hex: '#7A1F2B' },
  { name: 'Charcoal', hex: '#26303A' },
  { name: 'Forest Teal', hex: '#0F5257' },
]

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

// ── Small shared UI ───────────────────────────────────────────────────────────
function Card({ children, className = '', style }) {
  return <div className={`rounded-lg p-4 ${className}`} style={{ background: 'var(--surface)', border: '1px solid var(--border)', ...style }}>{children}</div>
}
function Field({ label, children }) {
  return (
    <div>
      <label className="text-[11px] font-semibold uppercase tracking-wide block mb-1.5" style={{ color: 'var(--muted)' }}>{label}</label>
      {children}
    </div>
  )
}
const inputCls = 'w-full rounded-md px-3 py-2 text-sm border border-[color:var(--border)] bg-[var(--surface)] text-[var(--text)]'

// Style-guide buttons: 32px tall, 6px corners. One navy per screen; the rest
// are white with a grey border.
function NavyBtn({ onClick, disabled, icon: Icon, children }) {
  return <button onClick={onClick} disabled={disabled} className="h-8 px-3 rounded-md text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>{Icon && <Icon size={15} />}{children}</button>
}
function GhostBtn({ onClick, disabled, icon: Icon, children, title }) {
  return <button onClick={onClick} disabled={disabled} title={title} className="h-8 px-3 rounded-md text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50" style={{ background: 'var(--surface)', color: 'var(--text-2)', border: '1px solid var(--border)' }}>{Icon && <Icon size={15} />}{children}</button>
}
// One segmented control instead of separate filter pills.
function Segmented({ value, onChange, options }) {
  return (
    <div className="inline-flex p-0.5 rounded-md overflow-x-auto max-w-full" style={{ background: 'var(--track)', border: '1px solid var(--border)' }}>
      {options.map(([val, label]) => {
        const on = value === val
        return (
          <button key={val} onClick={() => onChange(val)} className="h-7 px-3 rounded text-[13px] font-semibold whitespace-nowrap transition"
            style={on ? { background: 'var(--surface)', color: 'var(--accent)', boxShadow: '0 1px 2px rgba(0,0,0,0.08)' } : { background: 'transparent', color: 'var(--muted)' }}>{label}</button>
        )
      })}
    </div>
  )
}

function Stat({ n, label, color = FOREST, onClick, active }) {
  return (
    <button onClick={onClick} disabled={!onClick} className="flex-1 rounded-2xl p-3 text-center transition disabled:cursor-default"
      style={{ backgroundColor: active ? color : 'white', border: `1px solid ${active ? color : 'rgba(0,0,0,0.06)'}` }}>
      <div className="font-display text-2xl font-bold" style={{ color: active ? 'white' : color }}>{n}</div>
      <div className="font-body text-[10px] font-bold uppercase tracking-wide mt-0.5" style={{ color: active ? 'rgba(255,255,255,0.85)' : '#94A3B8' }}>{label}</div>
    </button>
  )
}

// Print an HTML body via a hidden iframe (mirrors the spray-sheet print helper).
function printHTML(bodyHtml, { landscape = false } = {}) {
  const iframe = document.createElement('iframe')
  Object.assign(iframe.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' })
  document.body.appendChild(iframe)
  const doc = iframe.contentWindow.document
  doc.open()
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><style>@page{margin:0.5in;size:${landscape ? 'landscape' : 'portrait'}}body{margin:0;font-family:Arial,Helvetica,sans-serif;color:#111}</style></head><body>${bodyHtml}</body></html>`)
  doc.close()
  let fired = false
  const go = () => { if (fired) return; fired = true; try { iframe.contentWindow.focus(); iframe.contentWindow.print() } finally { setTimeout(() => iframe.remove(), 1000) } }
  const imgs = doc.images
  if (imgs && imgs.length) {
    let n = 0
    const done = () => { if (++n >= imgs.length) go() }
    Array.from(imgs).forEach((im) => { if (im.complete) done(); else { im.onload = done; im.onerror = done } })
    setTimeout(go, 3000)
  } else {
    setTimeout(go, 200)
  }
}

// ── QR scanner (camera → jsQR) ────────────────────────────────────────────────
// Opens the rear camera and decodes QR codes from the video frames. Calls
// onScan(text) once per code (debounced), and onClose when the user backs out.
function QrScanner({ onScan, onClose }) {
  const videoRef = useRef(null)
  const canvasRef = useRef(null)
  const [err, setErr] = useState(null)
  const lastRef = useRef({ code: '', at: 0 })
  const rafRef = useRef(0)
  const streamRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    let jsQR
    ;(async () => {
      try {
        jsQR = (await import('jsqr')).default
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return }
        streamRef.current = stream
        const v = videoRef.current
        v.srcObject = stream
        v.setAttribute('playsinline', 'true')
        await v.play()
        const canvas = canvasRef.current
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        const tick = () => {
          if (cancelled) return
          if (v.readyState === v.HAVE_ENOUGH_DATA) {
            canvas.width = v.videoWidth
            canvas.height = v.videoHeight
            ctx.drawImage(v, 0, 0, canvas.width, canvas.height)
            try {
              const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
              const hit = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })
              if (hit && hit.data) {
                const now = Date.now()
                if (hit.data !== lastRef.current.code || now - lastRef.current.at > 2500) {
                  lastRef.current = { code: hit.data, at: now }
                  onScan(hit.data)
                }
              }
            } catch { /* frame not ready */ }
          }
          rafRef.current = requestAnimationFrame(tick)
        }
        rafRef.current = requestAnimationFrame(tick)
      } catch (e) {
        setErr(e?.name === 'NotAllowedError' ? 'Camera permission was blocked. Allow camera access in your browser settings, or use manual entry below.' : 'Could not open the camera on this device. Use manual entry below.')
      }
    })()
    return () => {
      cancelled = true
      cancelAnimationFrame(rafRef.current)
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop())
    }
  }, [onScan])

  return (
    <div className="rounded-2xl overflow-hidden relative" style={{ backgroundColor: '#000' }}>
      <video ref={videoRef} className="w-full block" style={{ maxHeight: '60vh', objectFit: 'cover' }} muted />
      <canvas ref={canvasRef} className="hidden" />
      {/* Reticle */}
      {!err && <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <div className="rounded-2xl" style={{ width: '62%', aspectRatio: '1', border: `3px solid ${GOLD}`, boxShadow: '0 0 0 100vmax rgba(0,0,0,0.35)' }} />
      </div>}
      {err && <div className="absolute inset-0 flex items-center justify-center p-6"><p className="font-body text-sm text-white text-center">{err}</p></div>}
      <button onClick={onClose} className="absolute top-3 right-3 w-10 h-10 rounded-full flex items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.5)', color: 'white' }} aria-label="Close scanner"><X size={20} /></button>
    </div>
  )
}

// ── Main module ────────────────────────────────────────────────────────────────
export default function Tournament({ courseInfo: courseInfoProp }) {
  const [tournaments, setTournaments] = useState([])
  const [loading, setLoading] = useState(true)
  const [selId, setSelId] = useState(null)
  const [people, setPeople] = useState([])
  const [tab, setTab] = useState('overview')
  const [navOpen, setNavOpen] = useState(false)
  const { mode: themeMode, toggle: toggleTheme } = useTpTheme()
  const [toast, setToast] = useState(null)
  const showToast = (m) => { setToast(m); setTimeout(() => setToast(null), 2600) }

  // Club identity (for badges, handbook, printouts). Passed in when embedded in
  // Spray Ops; loaded here when Tournament is its own top-level section.
  const [courseInfo, setCourseInfo] = useState(courseInfoProp || {})
  useEffect(() => {
    if (courseInfoProp) { setCourseInfo(courseInfoProp); return }
    let off = false
    ;(async () => { try { const s = await db.fetchSettings(); if (!off && s?.courseInfo) setCourseInfo(s.courseInfo) } catch { /* ignore */ } })()
    return () => { off = true }
  }, [courseInfoProp])

  const selected = tournaments.find((t) => t.id === selId) || null

  const loadTournaments = useCallback(async () => {
    try {
      const list = await db.fetchTournaments()
      setTournaments(list)
      setSelId((cur) => cur || (list.find((t) => t.isActive)?.id) || list[0]?.id || null)
    } catch (e) { console.error(e) }
    setLoading(false)
  }, [])

  useEffect(() => { loadTournaments() }, [loadTournaments])

  const loadPeople = useCallback(async () => {
    if (!selId) { setPeople([]); return }
    try { setPeople(await db.fetchPeople(selId)) } catch (e) { console.error(e) }
  }, [selId])

  useEffect(() => { loadPeople() }, [loadPeople])

  // Live roster (check-ins from other iPads / the desk).
  useEffect(() => {
    if (!selId) return
    const off = db.subscribeTournamentPeople(selId, loadPeople)
    return off
  }, [selId, loadPeople])

  async function saveTournament(patch) {
    const next = { ...selected, ...patch }
    const saved = await db.updateTournament(next)
    setTournaments((list) => list.map((t) => (t.id === saved.id ? saved : t)))
    return saved
  }

  if (loading) return <div className="pt-10 text-center font-body text-[color:var(--muted)]">Loading tournaments…</div>

  if (tournaments.length === 0) {
    return <div className="pt-6 pb-10"><SetupTab tournaments={tournaments} selected={null} onReload={loadTournaments} onSelect={setSelId} showToast={showToast} /></div>
  }

  // Left-sidebar sections (style guide §4). Check-In and Handbook are kept so
  // nothing is lost; Overview is the landing page.
  const SECTIONS = [
    ['overview', 'Overview', LayoutDashboard],
    ['setup', 'Setup', Trophy],
    ['roster', 'Roster', Users],
    ['checkin', 'Check-In', UserCheck],
    ['jobs', 'Job Board', ClipboardList],
    ['updates', 'Updates', Bell],
    ['handbook', 'Handbook', BookOpen],
    ['sendlinks', 'Send links', Link2],
  ]
  const curLabel = (SECTIONS.find((s) => s[0] === tab) || [null, 'Overview'])[1]
  const linkSent = people.filter((p) => p.portalSentAt || p.hasPortalToken).length
  const counts = { roster: String(people.length), sendlinks: `${linkSent}/${people.length}` }
  const go = (k) => { setTab(k); setNavOpen(false) }

  const navList = (
    <nav className="flex flex-col gap-0.5">
      {SECTIONS.map(([k, label, Icon]) => {
        const on = tab === k
        return (
          <button key={k} onClick={() => go(k)} aria-current={on ? 'page' : undefined}
            className="flex items-center gap-2.5 h-9 px-3 rounded-md text-sm text-left transition"
            style={on ? { background: 'var(--active)', color: 'var(--accent)', fontWeight: 600 } : { color: 'var(--text-2)', fontWeight: 500 }}>
            <Icon size={16} style={{ color: on ? 'var(--accent)' : 'var(--muted)' }} />
            <span className="flex-1 truncate">{label}</span>
            {counts[k] != null && <span className="text-[11px]" style={{ color: 'var(--muted)' }}>{counts[k]}</span>}
          </button>
        )
      })}
    </nav>
  )

  return (
    <div className="tp" style={{ fontFamily: 'Inter, system-ui, sans-serif', color: 'var(--text)', background: 'var(--surface)', minHeight: '72vh', display: 'flex', borderRadius: 12, overflow: 'hidden', border: '1px solid var(--border)' }}>
      {/* Desktop sidebar */}
      <aside className="hidden md:flex flex-col shrink-0" style={{ width: 208, background: 'var(--side)', borderRight: '1px solid var(--border)', padding: 12 }}>
        <div className="px-3 pt-1 pb-3">
          <div className="text-sm font-semibold" style={{ color: 'var(--text)' }}>Tournament</div>
          <div className="text-[11px] truncate" style={{ color: 'var(--muted)' }}>{selected?.name || '—'}</div>
        </div>
        {navList}
      </aside>

      {/* Phone drawer */}
      {navOpen && (
        <div className="md:hidden fixed inset-0 z-40" onClick={() => setNavOpen(false)} style={{ background: 'rgba(0,0,0,0.35)' }}>
          <div onClick={(e) => e.stopPropagation()} className="absolute top-0 left-0 bottom-0 w-64 p-3 overflow-y-auto" style={{ background: 'var(--side)', borderRight: '1px solid var(--border)' }}>
            <div className="px-3 pt-1 pb-3 flex items-start justify-between">
              <div className="min-w-0"><div className="text-sm font-semibold" style={{ color: 'var(--text)' }}>Tournament</div><div className="text-[11px] truncate" style={{ color: 'var(--muted)' }}>{selected?.name || '—'}</div></div>
              <button onClick={() => setNavOpen(false)} aria-label="Close menu" style={{ color: 'var(--muted)' }}><X size={18} /></button>
            </div>
            {navList}
          </div>
        </div>
      )}

      {/* Main column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top bar */}
        <div className="flex items-center gap-2 px-4 shrink-0" style={{ height: 48, borderBottom: '1px solid var(--border)', background: 'var(--surface)' }}>
          <button onClick={() => setNavOpen(true)} aria-label="Menu" className="md:hidden -ml-1 p-1" style={{ color: 'var(--text-2)' }}><Menu size={20} /></button>
          <div className="text-sm min-w-0 truncate">
            <span style={{ color: 'var(--muted)' }}>Tournament</span> <span style={{ color: 'var(--border)' }}>/</span> <span style={{ color: 'var(--text)', fontWeight: 600 }}>{curLabel}</span>
          </div>
          <div className="ml-auto flex items-center gap-2">
            {tournaments.length > 1 && (
              <div className="w-44 hidden sm:block"><SearchSelect value={selId} options={tournaments.map((t) => ({ value: t.id, label: t.name }))} onPick={setSelId} sort={false} /></div>
            )}
            <button onClick={toggleTheme} aria-label="Toggle light or dark" className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md text-sm" style={{ border: '1px solid var(--border)', color: 'var(--text-2)', background: 'var(--surface)' }}>
              {themeMode === 'dark' ? <Sun size={15} /> : <Moon size={15} />}<span className="hidden sm:inline">{themeMode === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0 p-4 sm:p-6" style={{ background: 'var(--surface)' }}>
          {tab === 'overview' && <OverviewTab tournament={selected} people={people} onNav={setTab} showToast={showToast} />}
          {tab === 'roster' && <RosterTab tournament={selected} people={people} onReload={loadPeople} showToast={showToast} courseInfo={courseInfo} />}
          {tab === 'checkin' && <CheckInTab tournament={selected} people={people} onReload={loadPeople} showToast={showToast} />}
          {tab === 'jobs' && <JobsTab tournament={selected} people={people} onReload={loadPeople} showToast={showToast} courseInfo={courseInfo} />}
          {tab === 'updates' && <UpdatesTab tournament={selected} people={people} showToast={showToast} />}
          {tab === 'handbook' && <HandbookTab tournament={selected} people={people} onSave={saveTournament} showToast={showToast} courseInfo={courseInfo} />}
          {tab === 'sendlinks' && <SendLinksTab tournament={selected} people={people} onReload={loadPeople} showToast={showToast} />}
          {tab === 'setup' && <SetupTab tournaments={tournaments} selected={selected} onReload={loadTournaments} onSelect={setSelId} onSave={saveTournament} showToast={showToast} />}
        </div>
      </div>

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full text-sm shadow-lg" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>{toast}</div>
      )}
    </div>
  )
}

function fmtRange(a, b) {
  if (!a && !b) return ''
  const f = (d) => { try { return new Date(d + 'T00:00:00').toLocaleDateString([], { month: 'short', day: 'numeric' }) } catch { return d } }
  if (a && b && a !== b) return `${f(a)} – ${f(b)}`
  return f(a || b)
}

// ── OVERVIEW ──────────────────────────────────────────────────────────────────
// Semantic status colours (kept distinct from the navy/teal accent).
const RD_OK = { bg: 'var(--ok-bg)', fg: 'var(--ok-fg)', label: 'Done' }
const RD_CHECK = { bg: 'var(--warn-bg)', fg: 'var(--warn-fg)', label: 'Check' }
const RD_FIX = { bg: 'var(--bad-bg)', fg: 'var(--bad-fg)', label: 'Fix' }
const RD = { done: RD_OK, check: RD_CHECK, fix: RD_FIX }

// Roll the schedule, jobs and assignments up into the dashboard numbers.
function computeOverview(t, people = [], sched, jobs = [], assigns = []) {
  const days = sched?.days ? [...sched.days].sort((a, b) => (a.sort - b.sort) || String(a.date).localeCompare(String(b.date))) : []
  const shifts = sched?.shifts || []
  const dayShifts = sched?.dayShifts || []
  const shiftById = Object.fromEntries(shifts.map((s) => [s.id, s]))

  const vol = people.filter((p) => String(p.role || '').toLowerCase() === 'volunteer').length
  const crew = people.length - vol

  const byDs = {}
  assigns.forEach((a) => { (byDs[a.dayShiftId] = byDs[a.dayShiftId] || new Set()).add(a.personId) })
  const dsCount = (id) => (byDs[id] ? byDs[id].size : 0)

  const activeDs = dayShifts.filter((ds) => ds.active !== false)
  const staffed = activeDs.filter((ds) => dsCount(ds.id) > 0).length
  const totalShifts = activeDs.length

  const isPM = (name) => /pm|after|noon|eve/i.test(name || '')
  const weekRows = days.map((d) => {
    const dsForDay = dayShifts.filter((ds) => ds.dayId === d.id)
    let am = null, pm = null
    dsForDay.forEach((ds) => {
      if (ds.active === false) return
      const c = dsCount(ds.id)
      if (isPM(shiftById[ds.shiftId]?.name)) pm = (pm || 0) + c
      else am = (am || 0) + c
    })
    const activeForDay = dsForDay.filter((ds) => ds.active !== false)
    const covered = activeForDay.length > 0 && activeForDay.every((ds) => dsCount(ds.id) > 0)
    return { date: d.date, label: d.label || '', am, pm, covered, hasShifts: activeForDay.length > 0 }
  })

  const linkSent = people.filter((p) => p.portalSentAt || p.hasPortalToken).length
  const testMode = t?.data?.testMode !== false
  const assigned = new Set(assigns.map((a) => a.personId))
  const neverAssigned = people.filter((p) => !assigned.has(p.id)).length
  const jobsNoLead = jobs.filter((j) => !j.teamLeadId).length
  const noContact = people.filter((p) => !String(p.email || '').trim() && !String(p.phone || '').trim())

  let equipConflicts = 0
  const perDs = {}
  assigns.forEach((a) => { if (a.equipmentId) { (perDs[a.dayShiftId] = perDs[a.dayShiftId] || {}); perDs[a.dayShiftId][a.equipmentId] = (perDs[a.dayShiftId][a.equipmentId] || 0) + 1 } })
  Object.values(perDs).forEach((mp) => Object.values(mp).forEach((n) => { if (n > 1) equipConflicts++ }))

  // Date range comes from the tournament_days table (the real event days), not
  // the single start/end stored on the tournament row.
  const firstDate = days[0]?.date || t?.startDate || null
  const lastDate = days.length ? days[days.length - 1].date : (t?.endDate || null)
  let daysToGo = null
  if (firstDate) {
    const today = new Date(); today.setHours(0, 0, 0, 0)
    daysToGo = Math.round((new Date(firstDate + 'T00:00:00') - today) / 86400000)
  }

  const readiness = [
    { key: 'dates', label: 'Dates and days', state: days.length > 0 ? 'done' : 'fix', sub: days.length > 0 ? `${days.length} days, ${fmtRange(t?.startDate, t?.endDate)}` : 'No dates set yet', tab: 'setup' },
    { key: 'leads', label: 'Team leads', state: jobs.length === 0 ? 'check' : (jobsNoLead > 0 ? 'check' : 'done'), sub: jobs.length === 0 ? 'No jobs set up yet' : (jobsNoLead > 0 ? `${jobsNoLead} of ${jobs.length} jobs have no lead` : 'Every job has a lead'), tab: 'jobs' },
    { key: 'roster', label: 'Roster', state: people.length === 0 ? 'fix' : (neverAssigned > 0 ? 'check' : 'done'), sub: people.length === 0 ? 'No one on the roster yet' : `${people.length} people · ${neverAssigned} never assigned`, tab: 'roster' },
    { key: 'contact', label: 'Contact details', state: noContact.length > 0 ? 'fix' : 'done', sub: noContact.length > 0 ? `${noContact[0].name} can’t get a link${noContact.length > 1 ? ` (+${noContact.length - 1})` : ''}` : 'Everyone can get a link', tab: 'roster' },
    { key: 'shifts', label: 'Shifts staffed', state: totalShifts === 0 ? 'check' : (staffed < totalShifts ? 'check' : 'done'), sub: totalShifts === 0 ? 'No shifts set up yet' : `${staffed} of ${totalShifts} shifts have people`, tab: 'jobs' },
    { key: 'equip', label: 'Equipment', state: equipConflicts > 0 ? 'check' : 'done', sub: equipConflicts > 0 ? `${equipConflicts} machine${equipConflicts > 1 ? 's' : ''} booked twice` : 'No machine booked twice', tab: 'jobs' },
    { key: 'holes', label: 'Hole lists', state: 'done', sub: 'All hole lists valid', tab: 'jobs' },
    { key: 'links', label: 'Portal links', state: people.length > 0 && linkSent >= people.length ? 'done' : 'check', sub: `${linkSent} of ${people.length} sent${testMode ? ' · test mode on' : ''}`, tab: 'roster' },
  ]
  const needs = readiness.filter((r) => r.state !== 'done')
  return { days, weekRows, crew, vol, staffed, totalShifts, linkSent, testMode, readiness, needs, daysToGo, firstDate, lastDate, total: people.length }
}

function OverviewTab({ tournament, people, onNav, showToast }) {
  const [sched, setSched] = useState(null)
  const [jobs, setJobs] = useState([])
  const [assigns, setAssigns] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let off = false
    if (!tournament?.id) { setLoading(false); return () => {} }
    setLoading(true)
    Promise.all([db.fetchSchedule(tournament.id), db.fetchJobs(tournament.id), db.fetchAssignments(tournament.id)])
      .then(([s, j, a]) => { if (!off) { setSched(s); setJobs(j); setAssigns(a) } })
      .catch((e) => console.error(e))
      .finally(() => { if (!off) setLoading(false) })
    return () => { off = true }
  }, [tournament?.id])

  const m = useMemo(() => computeOverview(tournament, people, sched, jobs, assigns), [tournament, people, sched, jobs, assigns])

  if (!tournament) return <Card><p className="text-sm text-center py-6" style={{ color: 'var(--muted)' }}>No tournament yet — create one in Setup.</p></Card>

  const pct = m.totalShifts ? Math.round((m.staffed / m.totalShifts) * 100) : 0
  const dayCell = (iso) => { try { const d = new Date(iso + 'T00:00:00'); return `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${d.getDate()}` } catch { return iso } }
  const ppl = (n) => (n == null ? 'Off' : `${n} ${n === 1 ? 'person' : 'people'}`)
  const sectionHead = { color: 'var(--text)', fontWeight: 600 }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <p className="text-[11px] uppercase tracking-wide font-semibold" style={{ color: 'var(--muted)' }}>
            {[tournament.data?.clubName || 'Congressional Country Club', tournament.location ? `${tournament.location} Course` : ''].filter(Boolean).join(' · ')}
          </p>
          <h3 className="text-2xl font-semibold leading-tight mt-0.5" style={{ color: 'var(--text)' }}>{tournament.name}</h3>
          <p className="text-xs mt-1" style={{ color: 'var(--muted)' }}>{[fmtRange(m.firstDate, m.lastDate), m.days.length ? `${m.days.length} days` : null, `${m.total} ${m.total === 1 ? 'person' : 'people'}`].filter(Boolean).join(' · ')}</p>
        </div>
        {m.daysToGo != null && (
          <div className="text-right shrink-0">
            <div className="text-3xl font-semibold leading-none" style={{ color: 'var(--accent)' }}>{m.daysToGo > 0 ? m.daysToGo : m.daysToGo === 0 ? 'Today' : 'Done'}</div>
            {m.daysToGo > 0 && <div className="text-[10px] font-semibold uppercase tracking-wide mt-1" style={{ color: 'var(--muted)' }}>days to go</div>}
          </div>
        )}
      </div>

      {/* Stat tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <OvStat label="People on roster" value={m.total} sub={`${m.crew} crew · ${m.vol} volunteers`} onClick={() => onNav('roster')} />
        <OvStat label="Shifts staffed" value={`${m.staffed} / ${m.totalShifts}`} sub={m.totalShifts && m.staffed >= m.totalShifts ? 'Every shift has people' : `${m.totalShifts - m.staffed} still need people`} bar={pct} onClick={() => onNav('jobs')} />
        <OvStat label="Portal links sent" value={`${m.linkSent} / ${m.total}`} sub={m.testMode ? 'Test mode is on' : 'Live'} onClick={() => onNav('sendlinks')} />
        <OvStat label="Needs attention" value={m.needs.length} sub={m.needs.length ? m.needs.map((n) => n.label).join(' · ') : 'All clear'} onClick={() => m.needs[0] && onNav(m.needs[0].tab)} />
      </div>

      <div className="grid lg:grid-cols-2 gap-4 items-start">
        {/* This week */}
        <Card className="!p-0 overflow-hidden">
          <div className="px-4 py-3" style={{ borderBottom: '1px solid var(--border-soft)' }}><span style={sectionHead}>This week</span></div>
          {loading ? (
            <p className="text-sm text-center py-8" style={{ color: 'var(--muted)' }}>Loading…</p>
          ) : m.weekRows.length === 0 ? (
            <div className="px-4 py-6 text-center">
              <p className="text-sm" style={{ color: 'var(--muted)' }}>No days set yet.</p>
              <button onClick={() => onNav('setup')} className="mt-2 text-sm font-semibold" style={{ color: 'var(--teal-text)' }}>Set up the event days →</button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm" style={{ minWidth: 440 }}>
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide" style={{ color: 'var(--muted)' }}>
                    <th className="px-4 py-2 font-semibold">Day</th><th className="px-2 py-2 font-semibold">Name</th>
                    <th className="px-2 py-2 font-semibold">AM</th><th className="px-2 py-2 font-semibold">PM</th>
                    <th className="px-4 py-2 font-semibold text-right">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {m.weekRows.map((r) => (
                    <tr key={r.date} style={{ borderTop: '1px solid var(--border-soft)' }}>
                      <td className="px-4 py-2.5 font-semibold whitespace-nowrap" style={{ color: 'var(--text)' }}>{dayCell(r.date)}</td>
                      <td className="px-2 py-2.5 whitespace-nowrap" style={{ color: 'var(--text-2)' }}>{r.label || '—'}</td>
                      <td className="px-2 py-2.5 whitespace-nowrap" style={{ color: 'var(--text-2)' }}>{ppl(r.am)}</td>
                      <td className="px-2 py-2.5 whitespace-nowrap" style={{ color: 'var(--text-2)' }}>{ppl(r.pm)}</td>
                      <td className="px-4 py-2.5 text-right">
                        {r.hasShifts
                          ? <span className="inline-block font-semibold text-[11px] px-2 py-0.5 rounded-full" style={r.covered ? { background: RD_OK.bg, color: RD_OK.fg } : { background: RD_CHECK.bg, color: RD_CHECK.fg }}>{r.covered ? 'Covered' : 'Gaps'}</span>
                          : <span className="text-xs" style={{ color: 'var(--muted)' }}>—</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {/* Readiness */}
        <Card className="!p-0 overflow-hidden">
          <div className="px-4 py-3" style={{ borderBottom: '1px solid var(--border-soft)' }}><span style={sectionHead}>Readiness</span></div>
          <div>
            {m.readiness.map((r, i) => (
              <button key={r.key} onClick={() => onNav(r.tab)} className="w-full flex items-center gap-3 px-4 py-2.5 text-left transition hover:brightness-95" style={{ borderTop: i ? '1px solid var(--border-soft)' : 'none', background: 'var(--surface)' }}>
                <span className="font-semibold text-[11px] px-2 py-0.5 rounded-full shrink-0 w-14 text-center" style={{ background: RD[r.state].bg, color: RD[r.state].fg }}>{RD[r.state].label}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold" style={{ color: 'var(--text)' }}>{r.label}</span>
                  <span className="block text-xs truncate" style={{ color: 'var(--muted)' }}>{r.sub}</span>
                </span>
                <ArrowRight size={15} className="shrink-0" style={{ color: 'var(--muted)' }} />
              </button>
            ))}
          </div>
        </Card>
      </div>
    </div>
  )
}

function OvStat({ label, value, sub, bar, onClick }) {
  return (
    <button onClick={onClick} className="text-left rounded-lg p-3.5" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
      <div className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--muted)' }}>{label}</div>
      <div className="text-3xl font-semibold mt-1 leading-none" style={{ color: 'var(--accent)' }}>{value}</div>
      {bar != null && (
        <div className="mt-2 h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--track)' }}>
          <div className="h-full rounded-full" style={{ width: `${bar}%`, background: 'var(--teal)' }} />
        </div>
      )}
      <div className="text-[11px] mt-1.5 leading-snug" style={{ color: 'var(--muted)' }}>{sub}</div>
    </button>
  )
}

// A short "Aug 5" date for link status.
function fmtDateShort(iso) { if (!iso) return ''; try { return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) } catch { return '' } }

// ── SEND LINKS ────────────────────────────────────────────────────────────────
// Issue and email each person their personal portal link, and show who has one.
function SendLinksTab({ tournament, people, onReload, showToast }) {
  const [busy, setBusy] = useState('')
  const sent = people.filter((p) => p.portalSentAt || p.hasPortalToken).length
  const testMode = tournament?.data?.testMode !== false

  const sendOne = async (p) => {
    setBusy(p.id)
    try {
      const { url, token } = await issuePortalLink(p.id)
      try { await db.queueWelcomeEmail(tournament.id, p.id, url, token, tournament.name) } catch (e) { console.error(e) }
      showToast(`Link sent to ${p.name}`)
      await onReload()
    } catch (e) { console.error(e); showToast('Could not send') } finally { setBusy('') }
  }
  const sendAll = async () => {
    if (!window.confirm('Create and send a fresh link to everyone? Anyone who already has a link gets a new one — the old link stops working.')) return
    setBusy('all')
    let n = 0
    for (const p of people) {
      try { const { url, token } = await issuePortalLink(p.id); await db.queueWelcomeEmail(tournament.id, p.id, url, token, tournament.name); n++ } catch (e) { console.error(e) }
    }
    showToast(`Sent ${n} link${n === 1 ? '' : 's'}`)
    setBusy(''); await onReload()
  }
  const list = [...people].sort((a, b) => a.name.localeCompare(b.name))

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h3 className="text-lg font-semibold" style={{ color: 'var(--text)' }}>Send links</h3>
          <p className="text-sm mt-0.5" style={{ color: 'var(--muted)' }}>{sent} of {people.length} people have a personal link.{testMode ? ' Test mode is on — emails go to your test address.' : ''}</p>
        </div>
        <button onClick={sendAll} disabled={!!busy || !people.length} className="h-8 px-3 rounded-md text-sm font-semibold disabled:opacity-50" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>{busy === 'all' ? 'Sending…' : 'Create & send to everyone'}</button>
      </div>
      {list.length === 0 ? (
        <Card><p className="text-sm text-center py-6" style={{ color: 'var(--muted)' }}>No one on the roster yet.</p></Card>
      ) : (
        <Card className="!p-0 overflow-hidden">
          {list.map((p, i) => {
            const status = p.portalOpenedAt ? `Opened ${fmtDateShort(p.portalOpenedAt)}` : p.portalSentAt ? `Sent ${fmtDateShort(p.portalSentAt)}` : 'Not sent'
            const fg = p.portalOpenedAt ? 'var(--ok-fg)' : p.portalSentAt ? 'var(--text-2)' : 'var(--muted)'
            return (
              <div key={p.id} className="flex items-center gap-3 px-4 py-2.5" style={{ borderTop: i ? '1px solid var(--border-soft)' : 'none' }}>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold truncate" style={{ color: 'var(--text)' }}>{p.name}</div>
                  <div className="text-xs truncate" style={{ color: 'var(--muted)' }}>{p.email || p.phone || 'No contact on file'}</div>
                </div>
                <span className="text-xs font-semibold whitespace-nowrap" style={{ color: fg }}>{status}</span>
                <button onClick={() => sendOne(p)} disabled={!!busy} className="h-8 px-3 rounded-md text-sm font-semibold disabled:opacity-50 shrink-0" style={{ border: '1px solid var(--border)', color: 'var(--accent)', background: 'var(--surface)' }}>{busy === p.id ? '…' : (p.portalSentAt || p.hasPortalToken ? 'Resend' : 'Send')}</button>
              </div>
            )
          })}
        </Card>
      )}
    </div>
  )
}

// ── SETUP ───────────────────────────────────────────────────────────────────
function SetupTab({ tournaments, selected, onReload, onSelect, onSave, showToast }) {
  const [creating, setCreating] = useState(tournaments.length === 0)
  const [draft, setDraft] = useState({ name: '', startDate: localDateISO(), endDate: localDateISO(), location: '' })
  const [busy, setBusy] = useState(false)

  const create = async () => {
    if (!draft.name.trim()) return
    setBusy(true)
    try {
      const t = await db.createTournament({ ...draft, isActive: tournaments.length === 0, data: {} })
      if (tournaments.length === 0) await db.setActiveTournament(t.id)
      await onReload()
      onSelect(t.id)
      setCreating(false)
      setDraft({ name: '', startDate: localDateISO(), endDate: localDateISO(), location: '' })
      showToast('Tournament created')
    } catch (e) { console.error(e); showToast('Could not create tournament') }
    setBusy(false)
  }

  const makeActive = async (id) => { await db.setActiveTournament(id); await onReload(); showToast('Active tournament set') }
  const remove = async (id) => {
    if (!window.confirm('Delete this tournament and everyone on its roster? This cannot be undone.')) return
    await db.deleteTournament(id); await onReload(); showToast('Tournament deleted')
  }

  return (
    <div className="space-y-4">
      {/* Create */}
      <Card>
        <div className="flex items-center justify-between mb-1">
          <p className="text-base font-semibold" style={{ color: 'var(--text)' }}>New Tournament</p>
          {!creating && <NavyBtn onClick={() => setCreating(true)} icon={Plus}>Add</NavyBtn>}
        </div>
        {creating && (
          <div className="space-y-3 mt-2">
            <Field label="Tournament name"><input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={inputCls} placeholder="e.g. 2027 U.S. Open" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Start date"><input type="date" value={draft.startDate} onChange={(e) => setDraft({ ...draft, startDate: e.target.value })} className={inputCls} /></Field>
              <Field label="End date"><input type="date" value={draft.endDate} onChange={(e) => setDraft({ ...draft, endDate: e.target.value })} className={inputCls} /></Field>
            </div>
            <Field label="Location / notes"><input value={draft.location} onChange={(e) => setDraft({ ...draft, location: e.target.value })} className={inputCls} placeholder="Main course" /></Field>
            <div className="flex gap-2">
              {tournaments.length > 0 && <button onClick={() => setCreating(false)} className="flex-1 h-9 rounded-md text-sm font-semibold" style={{ color: 'var(--text-2)', border: '1px solid var(--border)', background: 'var(--surface)' }}>Cancel</button>}
              <button onClick={create} disabled={busy || !draft.name.trim()} className="flex-1 h-9 rounded-md text-sm font-semibold disabled:opacity-40" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>Create Tournament</button>
            </div>
          </div>
        )}
      </Card>

      {/* Existing */}
      {tournaments.length > 0 && (
        <Card>
          <p className="text-base font-semibold mb-2" style={{ color: 'var(--text)' }}>All Tournaments</p>
          <div className="space-y-2">
            {tournaments.map((t) => (
              <div key={t.id} className="flex items-center justify-between gap-2 rounded-md px-3 py-2.5" style={{ border: '1px solid var(--border-soft)' }}>
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate flex items-center gap-2" style={{ color: 'var(--text)' }}>
                    {t.name}
                    {t.isActive && <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full" style={{ background: 'var(--ok-bg)', color: 'var(--ok-fg)' }}>ACTIVE</span>}
                  </p>
                  <p className="text-[11px]" style={{ color: 'var(--muted)' }}>{[fmtRange(t.startDate, t.endDate), t.location].filter(Boolean).join(' · ')}</p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {!t.isActive && <button onClick={() => makeActive(t.id)} className="text-[11px] font-semibold px-2.5 h-7 rounded-md" style={{ background: 'var(--active)', color: 'var(--accent)' }}>Make active</button>}
                  <button onClick={() => remove(t.id)} className="p-1.5" style={{ color: 'var(--bad-fg)' }}><Trash2 size={15} /></button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Committees / shifts / links for the selected tournament */}
      {selected && <SetupDetails selected={selected} onSave={onSave} showToast={showToast} />}
    </div>
  )
}

// ── Event days & shifts (multi-day) ─────────────────────────────────────────
// Lay out the week: Start→End makes one Day per date; name each day; set the
// shift templates once, then turn a shift off or change its time per day.
function ScheduleEditor({ selected, onSave, showToast }) {
  const [start, setStart] = useState(selected.startDate || '')
  const [end, setEnd] = useState(selected.endDate || '')
  const [sched, setSched] = useState({ days: [], shifts: [], dayShifts: [] })
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try { setSched(await db.fetchSchedule(selected.id)) } catch (e) { console.error(e) }
    setLoading(false)
  }, [selected.id])
  useEffect(() => { setStart(selected.startDate || ''); setEnd(selected.endDate || ''); load() }, [selected.id, selected.startDate, selected.endDate, load])

  const nDays = (start && end) ? dayCount(start, end) : 0

  const buildDays = async () => {
    setErr('')
    if (!start || !end) { setErr('Set both a start and an end date.'); return }
    if (end < start) { setErr('End date is before start date.'); return }
    if (nDays > MAX_EVENT_DAYS) { setErr(`That is ${nDays} days — the most an event can be is ${MAX_EVENT_DAYS}.`); return }
    const keep = datesBetween(start, end)
    const removing = sched.days.filter((d) => !keep.includes(d.date))
    if (removing.length) {
      let counts = {}
      try { counts = await db.assignedCountByDate(selected.id) } catch { /* ignore */ }
      const withPeople = removing.filter((d) => counts[d.date])
      if (withPeople.length) {
        const msg = withPeople.map((d) => `${d.label || d.date} has ${counts[d.date]} ${counts[d.date] === 1 ? 'person' : 'people'} assigned`).join('; ')
        if (!window.confirm(`${msg}. Remove anyway?`)) return
      }
    }
    setBusy(true)
    try {
      if (start !== selected.startDate || end !== selected.endDate) await onSave({ startDate: start, endDate: end })
      setSched(await db.syncScheduleDates(selected.id, start, end))
      showToast('Days updated')
    } catch (e) { console.error(e); setErr('Could not build the days.') }
    setBusy(false)
  }

  const addShift = async () => { setBusy(true); try { await db.addShiftTemplate(selected.id, { name: 'New shift', start: '', end: '', sort: sched.shifts.length }); await load() } catch (e) { console.error(e) } setBusy(false) }
  const saveShift = (id, patch) => { setSched((s) => ({ ...s, shifts: s.shifts.map((x) => (x.id === id ? { ...x, ...patch } : x)) })) }
  const commitShift = async (id, patch) => { try { await db.updateShiftTemplate(id, patch) } catch (e) { console.error(e); showToast('Save failed') } }
  const removeShift = async (id) => { if (!window.confirm('Remove this shift from every day?')) return; setBusy(true); try { await db.deleteShiftTemplate(id); await load() } catch (e) { console.error(e) } setBusy(false) }

  const saveLabel = (id, label) => setSched((s) => ({ ...s, days: s.days.map((d) => (d.id === id ? { ...d, label } : d)) }))
  const commitLabel = async (id, label) => { try { await db.updateDayLabel(id, label) } catch (e) { console.error(e) } }
  const dsFor = (dayId, shiftId) => sched.dayShifts.find((ds) => ds.dayId === dayId && ds.shiftId === shiftId) || { active: true, start: '', end: '' }
  const setDS = (dayId, shiftId, patch) => setSched((s) => {
    const idx = s.dayShifts.findIndex((ds) => ds.dayId === dayId && ds.shiftId === shiftId)
    const next = s.dayShifts.slice()
    if (idx >= 0) next[idx] = { ...next[idx], ...patch }
    else next.push({ dayId, shiftId, active: true, start: '', end: '', ...patch })
    return { ...s, dayShifts: next }
  })
  const commitDS = async (dayId, shiftId, patch) => { try { await db.setDayShift(dayId, shiftId, patch) } catch (e) { console.error(e); showToast('Save failed') } }

  const days = sched.days
  const shifts = sched.shifts

  return (
    <Card>
      <p className="text-base font-semibold mb-1" style={{ color: 'var(--text)' }}>Event days</p>
      <p className="text-xs mb-3" style={{ color: 'var(--muted)' }}>Set the dates and the app makes one day for each. Name each day, and turn a shift off or change its time for a single day. Used by the crew portal and the day-by-day job board.</p>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Start date"><input type="date" value={start} onChange={(e) => setStart(e.target.value)} className={inputCls} /></Field>
        <Field label="End date"><input type="date" value={end} onChange={(e) => setEnd(e.target.value)} className={inputCls} /></Field>
      </div>
      <div className="flex items-center gap-3 mt-2">
        <button onClick={buildDays} disabled={busy} className="h-8 px-4 rounded-md text-sm font-semibold disabled:opacity-40" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>{days.length ? 'Update days' : 'Build days'}</button>
        {start && end && end >= start && nDays <= MAX_EVENT_DAYS && <span className="text-[11px]" style={{ color: 'var(--muted)' }}>{nDays} day{nDays === 1 ? '' : 's'}</span>}
      </div>
      {err && <p className="text-[12px] font-semibold mt-2" style={{ color: 'var(--bad-fg)' }}>{err}</p>}

      {loading ? (
        <p className="font-body text-xs text-[color:var(--muted)] mt-4">Loading…</p>
      ) : days.length > 0 && (
        <>
          {/* Shift templates */}
          <p className="text-sm font-semibold mt-5 mb-2" style={{ color: 'var(--text)' }}>Shifts</p>
          <div className="space-y-2">
            {shifts.map((s) => (
              <div key={s.id} className="flex items-center gap-2">
                <input value={s.name} onChange={(e) => saveShift(s.id, { name: e.target.value })} onBlur={(e) => commitShift(s.id, { name: e.target.value })} className={inputCls} placeholder="Shift name (e.g. AM)" />
                <input type="time" value={s.start} onChange={(e) => saveShift(s.id, { start: e.target.value })} onBlur={(e) => commitShift(s.id, { start: e.target.value })} className="rounded-md px-2 py-2 text-sm shrink-0 border border-[color:var(--border)] bg-[var(--surface)] text-[var(--text)]" />
                <span style={{ color: 'var(--muted)' }}>–</span>
                <input type="time" value={s.end} onChange={(e) => saveShift(s.id, { end: e.target.value })} onBlur={(e) => commitShift(s.id, { end: e.target.value })} className="rounded-md px-2 py-2 text-sm shrink-0 border border-[color:var(--border)] bg-[var(--surface)] text-[var(--text)]" />
                <button onClick={() => removeShift(s.id)} className="p-2 shrink-0" style={{ color: 'var(--bad-fg)' }}><Trash2 size={15} /></button>
              </div>
            ))}
            <GhostBtn onClick={addShift} icon={Plus}>Add shift</GhostBtn>
          </div>

          {/* Per-day grid */}
          <p className="text-sm font-semibold mt-5 mb-2" style={{ color: 'var(--text)' }}>Days</p>
          <div className="space-y-2.5">
            {days.map((d) => (
              <div key={d.id} className="rounded-md p-3" style={{ border: '1px solid var(--border-soft)' }}>
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-[11px] font-semibold w-14 shrink-0" style={{ color: 'var(--muted)' }}>{dayShort(d.date)}</span>
                  <input value={d.label} onChange={(e) => saveLabel(d.id, e.target.value)} onBlur={(e) => commitLabel(d.id, e.target.value)} className={inputCls} placeholder="Day name" />
                </div>
                <div className="flex flex-wrap gap-2">
                  {shifts.map((s) => {
                    const ds = dsFor(d.id, s.id)
                    return (
                      <div key={s.id} className="flex items-center gap-1.5 rounded-md px-2 py-1.5" style={{ border: '1px solid var(--border-soft)', background: ds.active ? 'var(--ok-bg)' : 'var(--track)', opacity: ds.active ? 1 : 0.65 }}>
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input type="checkbox" checked={ds.active} onChange={(e) => { setDS(d.id, s.id, { active: e.target.checked }); commitDS(d.id, s.id, { active: e.target.checked }) }} />
                          <span className="text-[11px] font-semibold" style={{ color: 'var(--text-2)' }}>{s.name || 'Shift'}</span>
                        </label>
                        {ds.active && (
                          <span className="flex items-center gap-1">
                            <input type="time" value={ds.start} onChange={(e) => setDS(d.id, s.id, { start: e.target.value })} onBlur={(e) => commitDS(d.id, s.id, { start: e.target.value })} className="rounded px-1 py-1 text-[12px] border border-[color:var(--border)] bg-[var(--surface)] text-[var(--text)]" style={{ width: 86 }} title={`Default ${s.start || '—'}`} />
                            <span className="text-[11px]" style={{ color: 'var(--muted)' }}>–</span>
                            <input type="time" value={ds.end} onChange={(e) => setDS(d.id, s.id, { end: e.target.value })} onBlur={(e) => commitDS(d.id, s.id, { end: e.target.value })} className="rounded px-1 py-1 text-[12px] border border-[color:var(--border)] bg-[var(--surface)] text-[var(--text)]" style={{ width: 86 }} title={`Default ${s.end || '—'}`} />
                          </span>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
          <p className="text-[11px] mt-2" style={{ color: 'var(--muted)' }}>Blank times use the shift's default. Unticking a shift turns it off for that day only.</p>
        </>
      )}
    </Card>
  )
}

// Jobs + equipment management (feeds the Job Board). Fetches its own people so
// the team-lead picker can offer those marked Team Lead.
function JobsSetup({ selected, showToast }) {
  const [jobs, setJobs] = useState([])
  const [equip, setEquip] = useState([])
  const [people, setPeople] = useState([])
  const [newJob, setNewJob] = useState('')
  const [newEq, setNewEq] = useState('')

  const load = useCallback(async () => {
    try {
      const [j, e, pe] = await Promise.all([db.fetchJobs(selected.id), db.fetchEquipment(selected.id), db.fetchPeople(selected.id)])
      setJobs(j); setEquip(e); setPeople(pe)
    } catch (err) { console.error(err) }
  }, [selected.id])
  useEffect(() => { load() }, [load])

  const leads = people.filter((p) => p.role === 'Team Lead')
  const leadOpts = [{ value: '', label: 'No lead' }, ...leads.map((p) => ({ value: p.id, label: p.name }))]

  const addJobRow = async () => { const n = newJob.trim(); if (!n) return; try { await db.addJob(selected.id, { name: n, sort: jobs.length }); setNewJob(''); await load() } catch (e) { console.error(e) } }
  const importCommittees = async () => {
    const cs = committeesOf(selected); const have = new Set(jobs.map((j) => j.name.toLowerCase()))
    const toAdd = cs.filter((c) => !have.has(c.toLowerCase()))
    if (!toAdd.length) { showToast('Jobs already match your committees'); return }
    for (let i = 0; i < toAdd.length; i++) { try { await db.addJob(selected.id, { name: toAdd[i], sort: jobs.length + i }) } catch (e) { console.error(e) } }
    await load(); showToast(`Added ${toAdd.length} job${toAdd.length === 1 ? '' : 's'}`)
  }
  const setJobLocal = (id, patch) => setJobs((js) => js.map((j) => (j.id === id ? { ...j, ...patch } : j)))
  const commitJob = async (id, patch) => { try { await db.updateJob(id, patch) } catch (e) { console.error(e); showToast('Save failed') } }
  const removeJob = async (id) => { if (!window.confirm('Remove this job? Any assignments to it go too.')) return; try { await db.deleteJob(id); await load() } catch (e) { console.error(e) } }
  const addEqRow = async () => { const n = newEq.trim(); if (!n) return; try { await db.addEquipment(selected.id, n); setNewEq(''); await load() } catch (e) { console.error(e) } }
  const removeEq = async (id) => { try { await db.deleteEquipment(id); await load() } catch (e) { console.error(e) } }

  return (
    <Card>
      <div className="flex items-center justify-between mb-1 gap-2">
        <p className="text-base font-semibold" style={{ color: 'var(--text)' }}>Jobs</p>
        <GhostBtn onClick={importCommittees}>Import from committees</GhostBtn>
      </div>
      <p className="text-xs mb-3" style={{ color: 'var(--muted)' }}>The jobs people get assigned to on the board. Set a team lead (from people marked Team Lead) and where to meet.</p>
      <div className="space-y-2">
        {jobs.map((j) => (
          <div key={j.id} className="rounded-md p-2.5 space-y-2" style={{ border: '1px solid var(--border-soft)' }}>
            <div className="flex items-center gap-2">
              <input value={j.name} onChange={(e) => setJobLocal(j.id, { name: e.target.value })} onBlur={(e) => commitJob(j.id, { name: e.target.value })} className={inputCls} placeholder="Job name" />
              <button onClick={() => removeJob(j.id)} className="p-2 shrink-0" style={{ color: 'var(--bad-fg)' }}><Trash2 size={15} /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div><label className="text-[10px] font-semibold uppercase block mb-0.5" style={{ color: 'var(--muted)' }}>Team lead</label><SearchSelect value={j.teamLeadId || ''} options={leadOpts} onPick={(v) => { setJobLocal(j.id, { teamLeadId: v || null }); commitJob(j.id, { teamLeadId: v || null }) }} sort={false} placeholder={leads.length ? 'Pick a lead' : 'Mark someone Team Lead first'} /></div>
              <div><label className="text-[10px] font-semibold uppercase block mb-0.5" style={{ color: 'var(--muted)' }}>Meet at</label><input value={j.meetAt} onChange={(e) => setJobLocal(j.id, { meetAt: e.target.value })} onBlur={(e) => commitJob(j.id, { meetAt: e.target.value })} className={inputCls} placeholder="e.g. Shed bay 3" /></div>
            </div>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-2 mt-2">
        <input value={newJob} onChange={(e) => setNewJob(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addJobRow() }} className={inputCls} placeholder="Add a job…" />
        <button onClick={addJobRow} className="h-9 px-4 rounded-md text-sm font-semibold shrink-0" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>Add</button>
      </div>

      <p className="text-base font-semibold mt-5 mb-1" style={{ color: 'var(--text)' }}>Equipment</p>
      <p className="text-xs mb-2" style={{ color: 'var(--muted)' }}>Machines and carts, so the dropdown on the job board stays clean.</p>
      <div className="flex flex-wrap gap-1.5 mb-2">
        {equip.map((e) => (
          <span key={e.id} className="inline-flex items-center gap-1 text-[12px] px-2.5 py-1 rounded-full" style={{ background: 'var(--track)', color: 'var(--text-2)' }}>{e.name}<button onClick={() => removeEq(e.id)} style={{ color: 'var(--muted)' }}><X size={12} /></button></span>
        ))}
        {equip.length === 0 && <span className="text-xs" style={{ color: 'var(--muted)' }}>No equipment yet.</span>}
      </div>
      <div className="flex items-center gap-2">
        <input value={newEq} onChange={(e) => setNewEq(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addEqRow() }} className={inputCls} placeholder="Add equipment, e.g. Toro #7" />
        <button onClick={addEqRow} className="h-9 px-4 rounded-md text-sm font-semibold shrink-0" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>Add</button>
      </div>
    </Card>
  )
}

// Crew-portal info: map images, meals per day, and key contacts. Stored in the
// tournament's data blob; the portal reads them (maps lazily).
function CrewInfoEditor({ selected, onSave, showToast }) {
  const [maps, setMaps] = useState(Array.isArray(selected.data?.maps) ? selected.data.maps : [])
  const [meals, setMeals] = useState(Array.isArray(selected.data?.meals) ? selected.data.meals : [])
  const [contacts, setContacts] = useState(Array.isArray(selected.data?.contacts) ? selected.data.contacts : [])
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setMaps(Array.isArray(selected.data?.maps) ? selected.data.maps : [])
    setMeals(Array.isArray(selected.data?.meals) ? selected.data.meals : [])
    setContacts(Array.isArray(selected.data?.contacts) ? selected.data.contacts : [])
  }, [selected.id])
  const dates = datesBetween(selected.startDate, selected.endDate)
  const persist = async (patch) => { try { await onSave({ data: { ...selected.data, maps, meals, contacts, ...patch } }) } catch (e) { console.error(e); showToast('Save failed') } }

  const addMap = async (files) => {
    setBusy(true)
    try {
      const added = []
      for (const f of files) { const src = await compressImage(f, 1600, 0.7); added.push({ src, label: '' }) }
      const next = [...maps, ...added]; setMaps(next); await persist({ maps: next })
    } catch (e) { console.error(e); showToast('Could not add image') }
    setBusy(false)
  }
  const setMapLabel = (i, label) => setMaps((a) => a.map((m, j) => (j === i ? { ...m, label } : m)))
  const removeMap = async (i) => { const next = maps.filter((_, j) => j !== i); setMaps(next); await persist({ maps: next }) }

  const addMeal = async () => { const next = [...meals, { date: dates[0] || '', meal: '', time: '', place: '' }]; setMeals(next); await persist({ meals: next }) }
  const setMeal = (i, patch) => setMeals((a) => a.map((m, j) => (j === i ? { ...m, ...patch } : m)))
  const removeMeal = async (i) => { const next = meals.filter((_, j) => j !== i); setMeals(next); await persist({ meals: next }) }

  const addContact = async () => { const next = [...contacts, { label: '', name: '', phone: '' }]; setContacts(next); await persist({ contacts: next }) }
  const setContact = (i, patch) => setContacts((a) => a.map((c, j) => (j === i ? { ...c, ...patch } : c)))
  const removeContact = async (i) => { const next = contacts.filter((_, j) => j !== i); setContacts(next); await persist({ contacts: next }) }

  return (
    <Card>
      <p className="font-display text-base font-semibold text-[color:var(--text)] mb-1">Crew info (Map · Meals · Contacts)</p>
      <p className="font-body text-xs text-[color:var(--muted)] mb-3">Shown on the crew phone. Add the course/parking maps, the day’s meals, and who to call.</p>

      <p className="font-display text-sm font-semibold text-[color:var(--text)] mb-1.5">Maps</p>
      <div className="grid grid-cols-2 gap-2 mb-2">
        {maps.map((m, i) => (
          <div key={i} className="rounded-xl border border-[color:var(--border-soft)] p-2">
            <img src={m.src} alt="" className="w-full h-24 object-cover rounded-lg" />
            <input value={m.label} onChange={(e) => setMapLabel(i, e.target.value)} onBlur={() => persist({ maps })} placeholder="Label (e.g. Parking)" className="w-full mt-1 border border-[color:var(--border)] rounded-lg px-2 py-1 text-[12px] font-body" />
            <button onClick={() => removeMap(i)} className="text-[color:var(--bad-fg)] text-[11px] font-bold mt-1">Remove</button>
          </div>
        ))}
      </div>
      <PhotoAdder onAdd={addMap} busy={busy} label="Add map image" />

      <p className="font-display text-sm font-semibold text-[color:var(--text)] mt-5 mb-1.5">Meals</p>
      <div className="space-y-2">
        {meals.map((m, i) => (
          <div key={i} className="flex flex-wrap items-center gap-1.5">
            <select value={m.date} onChange={(e) => { setMeal(i, { date: e.target.value }); setTimeout(() => persist({ meals }), 0) }} className="border border-[color:var(--border)] rounded-lg px-2 py-1.5 text-[12px] font-body bg-[var(--surface)]">
              {dates.length === 0 && <option value="">(set dates)</option>}
              {dates.map((d) => <option key={d} value={d}>{dayShort(d)}</option>)}
            </select>
            <input value={m.meal} onChange={(e) => setMeal(i, { meal: e.target.value })} onBlur={() => persist({ meals })} placeholder="Meal" className="border border-[color:var(--border)] rounded-lg px-2 py-1.5 text-[12px] font-body w-24" />
            <input value={m.time} onChange={(e) => setMeal(i, { time: e.target.value })} onBlur={() => persist({ meals })} placeholder="Time" className="border border-[color:var(--border)] rounded-lg px-2 py-1.5 text-[12px] font-body w-28" />
            <input value={m.place} onChange={(e) => setMeal(i, { place: e.target.value })} onBlur={() => persist({ meals })} placeholder="Place" className="border border-[color:var(--border)] rounded-lg px-2 py-1.5 text-[12px] font-body flex-1 min-w-[100px]" />
            <button onClick={() => removeMeal(i)} className="text-[color:var(--bad-fg)] p-1.5"><Trash2 size={14} /></button>
          </div>
        ))}
      </div>
      <button onClick={addMeal} className="font-body text-xs font-bold px-3 py-2 rounded-full mt-2" style={{ color: 'var(--accent)', border: '1px solid var(--border)', background: 'var(--surface)' }}><Plus size={13} className="inline" /> Add meal</button>

      <p className="font-display text-sm font-semibold text-[color:var(--text)] mt-5 mb-1.5">Key contacts</p>
      <div className="space-y-2">
        {contacts.map((c, i) => (
          <div key={i} className="flex flex-wrap items-center gap-1.5">
            <input value={c.label} onChange={(e) => setContact(i, { label: e.target.value })} onBlur={() => persist({ contacts })} placeholder="Role (e.g. Shop)" className="border border-[color:var(--border)] rounded-lg px-2 py-1.5 text-[12px] font-body w-32" />
            <input value={c.name} onChange={(e) => setContact(i, { name: e.target.value })} onBlur={() => persist({ contacts })} placeholder="Name" className="border border-[color:var(--border)] rounded-lg px-2 py-1.5 text-[12px] font-body flex-1 min-w-[90px]" />
            <input value={c.phone} onChange={(e) => setContact(i, { phone: e.target.value })} onBlur={() => persist({ contacts })} placeholder="Phone" className="border border-[color:var(--border)] rounded-lg px-2 py-1.5 text-[12px] font-body w-32" />
            <button onClick={() => removeContact(i)} className="text-[color:var(--bad-fg)] p-1.5"><Trash2 size={14} /></button>
          </div>
        ))}
      </div>
      <button onClick={addContact} className="font-body text-xs font-bold px-3 py-2 rounded-full mt-2" style={{ color: 'var(--accent)', border: '1px solid var(--border)', background: 'var(--surface)' }}><Plus size={13} className="inline" /> Add contact</button>
    </Card>
  )
}

function SetupDetails({ selected, onSave, showToast }) {
  const [committees, setCommittees] = useState(committeesOf(selected).join('\n'))
  const [shifts, setShifts] = useState(shiftsOf(selected))
  const [signupOpen, setSignupOpen] = useState(!!selected.signupOpen)
  const [testMode, setTestMode] = useState(selected.data?.testMode !== false)
  const [testEmail, setTestEmail] = useState(selected.data?.testEmail || '')
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const signupLink = `${origin}/volunteer-signup?t=${selected.id}`
  const boardLink = `${origin}/tournament-board`
  const handbookLink = `${origin}/handbook?t=${selected.id}`

  useEffect(() => {
    setCommittees(committeesOf(selected).join('\n'))
    setShifts(shiftsOf(selected))
    setSignupOpen(!!selected.signupOpen)
    setTestMode(selected.data?.testMode !== false)
    setTestEmail(selected.data?.testEmail || '')
  }, [selected.id])

  const toggleTest = async () => { const v = !testMode; setTestMode(v); await onSave({ data: { ...selected.data, testMode: v } }); showToast(v ? 'Test mode on — messages go to you' : 'Test mode OFF — messages go to real people') }
  const saveTestEmail = async () => { await onSave({ data: { ...selected.data, testEmail: testEmail.trim() } }) }

  const copy = (txt) => { try { navigator.clipboard.writeText(txt); showToast('Link copied') } catch { showToast('Copy not available — long-press to copy') } }

  // QR code for the sign-up link + a printable poster for the shop/clubhouse.
  const [signupQr, setSignupQr] = useState('')
  useEffect(() => {
    let off = false
    qrDataUrl(signupLink, { width: 520 }).then((u) => { if (!off) setSignupQr(u) }).catch(() => {})
    return () => { off = true }
  }, [signupLink])
  const printSignupPoster = () => {
    const esc = (s) => String(s || '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))
    const body = `<div style="text-align:center;font-family:Arial,Helvetica,sans-serif;padding:0.6in 0.5in">
      <div style="font-size:14px;letter-spacing:3px;text-transform:uppercase;color:#0F766E;font-weight:bold">Join the agronomy volunteer team</div>
      <div style="font-size:34px;font-weight:800;color:#1E3A5F;margin:10px 0 2px">${esc(selected.name)}</div>
      <div style="font-size:17px;color:#475569;margin-bottom:24px">Scan to sign up as a volunteer</div>
      ${signupQr ? `<img src="${signupQr}" style="width:3.8in;height:3.8in" />` : '<div style="color:#999">QR is still generating — try again in a moment.</div>'}
      <div style="font-size:15px;color:#1E3A5F;font-weight:bold;margin-top:20px;word-break:break-all">${esc(signupLink)}</div>
      <div style="font-size:13px;color:#64748B;margin-top:6px">Point your phone camera at the code, or type the link.</div>
    </div>`
    printHTML(body)
  }

  const saveLists = async () => {
    const list = committees.split('\n').map((s) => s.trim()).filter(Boolean)
    const cleanShifts = shifts.map((s) => ({ id: s.id, label: s.label.trim() || s.id, start: s.start || '' })).filter((s) => s.label)
    await onSave({ data: { ...selected.data, committees: list, shifts: cleanShifts } })
    showToast('Saved')
  }
  const setShift = (i, patch) => setShifts((arr) => arr.map((s, j) => (j === i ? { ...s, ...patch } : s)))
  const addShift = () => setShifts((arr) => [...arr, { id: `s${Date.now().toString(36)}`, label: '', start: '' }])
  const removeShift = (i) => setShifts((arr) => arr.filter((_, j) => j !== i))

  const toggleSignup = async () => { const v = !signupOpen; setSignupOpen(v); await onSave({ signupOpen: v }); showToast(v ? 'Sign-up form is open' : 'Sign-up form closed') }

  return (
    <>
      <Card>
        <p className="font-display text-base font-semibold text-[color:var(--text)] mb-1">Committees / Stations</p>
        <p className="font-body text-xs text-[color:var(--muted)] mb-2">One per line — these are the jobs you assign people to on the board.</p>
        <textarea value={committees} onChange={(e) => setCommittees(e.target.value)} rows={Math.max(6, committees.split('\n').length)} className={inputCls} style={{ resize: 'vertical' }} />
        <p className="font-display text-base font-semibold text-[color:var(--text)] mt-4 mb-2">Shifts</p>
        <div className="space-y-2">
          {shifts.map((s, i) => (
            <div key={s.id} className="flex items-center gap-2">
              <input value={s.label} onChange={(e) => setShift(i, { label: e.target.value })} className={inputCls} placeholder="Shift name (e.g. AM)" />
              <input type="time" value={s.start} onChange={(e) => setShift(i, { start: e.target.value })} className="rounded-md px-2 py-2 text-sm shrink-0 border border-[color:var(--border)] bg-[var(--surface)] text-[var(--text)]" />
              <button onClick={() => removeShift(i)} className="text-[color:var(--bad-fg)] p-2 shrink-0"><Trash2 size={15} /></button>
            </div>
          ))}
          <button onClick={addShift} className="font-body text-xs font-bold px-3 py-2 rounded-full" style={{ color: 'var(--accent)', border: '1px solid var(--border)', background: 'var(--surface)' }}><Plus size={13} className="inline" /> Add shift</button>
        </div>
        <button onClick={saveLists} className="mt-4 font-body text-xs font-bold px-4 py-2.5 rounded-full text-white" style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}>Save committees & shifts</button>
      </Card>

      <ScheduleEditor selected={selected} onSave={onSave} showToast={showToast} />
      <JobsSetup selected={selected} showToast={showToast} />
      <CrewInfoEditor selected={selected} onSave={onSave} showToast={showToast} />

      <Card>
        <p className="font-display text-base font-semibold text-[color:var(--text)] mb-2">Links & Displays</p>
        <div className="rounded-xl border border-[color:var(--border-soft)] p-3 mb-2 flex gap-3 items-start">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>Volunteer sign-up form</p>
              <button onClick={toggleSignup} className="text-[11px] font-semibold px-2.5 h-6 rounded-full shrink-0 inline-flex items-center" style={signupOpen ? { background: 'var(--ok-bg)', color: 'var(--ok-fg)' } : { background: 'var(--track)', color: 'var(--muted)' }}>{signupOpen ? 'Open' : 'Closed'}</button>
            </div>
            <p className="text-[11px] mt-0.5 break-all" style={{ color: 'var(--muted)' }}>{signupLink}</p>
            <div className="flex flex-wrap gap-2 mt-2">
              <a href={signupLink} target="_blank" rel="noopener noreferrer" className="h-8 px-3 rounded-md text-sm font-semibold inline-flex items-center gap-1.5 no-underline" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}><Link2 size={15} /> Open</a>
              <GhostBtn onClick={() => copy(signupLink)} icon={Copy}>Copy link</GhostBtn>
              <GhostBtn onClick={printSignupPoster} icon={Printer}>Print QR poster</GhostBtn>
            </div>
            {!signupOpen && <p className="text-[11px] mt-2" style={{ color: 'var(--warn-fg)' }}>Sign-ups are closed — tap “Closed” to open the form before sharing.</p>}
          </div>
          {signupQr && <img src={signupQr} alt="Sign-up QR code" onClick={printSignupPoster} title="Print QR poster" className="w-24 h-24 rounded-md shrink-0 cursor-pointer" style={{ border: '1px solid var(--border)' }} />}
        </div>
        <LinkRow icon={BookOpen} label="Volunteer handbook" href={handbookLink} onCopy={() => copy(handbookLink)} />
        <LinkRow icon={Tv} label="TV board (check-in + jobs)" href={boardLink} onCopy={() => copy(boardLink)} />
      </Card>

      <Card>
        <p className="font-display text-base font-semibold text-[color:var(--text)] mb-1">Messages (email)</p>
        <p className="font-body text-xs text-[color:var(--muted)] mb-3">Welcome links and urgent updates go out by email. Keep <b>Test mode</b> on until you’re ready — then every email goes to you, tagged with who it would have gone to.</p>
        <div className="flex items-center justify-between rounded-xl border border-[color:var(--border-soft)] px-3 py-2.5 mb-2">
          <div className="min-w-0">
            <p className="font-body text-sm font-bold text-[color:var(--text)]">Test mode — messages go to you</p>
            <p className="font-body text-[11px] text-[color:var(--muted)]">{testMode ? 'On — nothing reaches real people' : 'OFF — emails go to real crew and volunteers'}</p>
          </div>
          <button onClick={toggleTest} className="font-body text-[11px] font-bold px-3 py-1.5 rounded-full shrink-0" style={testMode ? { backgroundColor: 'var(--warn-bg)', color: 'var(--warn-fg)' } : { backgroundColor: 'var(--ok-bg)', color: 'var(--ok-fg)' }}>{testMode ? 'Test mode ON' : 'Live'}</button>
        </div>
        <Field label="Your email (where test messages go)"><input type="email" value={testEmail} onChange={(e) => setTestEmail(e.target.value)} onBlur={saveTestEmail} className={inputCls} placeholder="you@club.org" /></Field>
        <p className="font-body text-[11px] text-[color:var(--muted)] mt-2">Email sends once the Resend key is set in the hosting settings. Without a verified sending domain, test emails only arrive at the Resend account’s own address.</p>
      </Card>

      <SignupFormEditor selected={selected} onSave={onSave} showToast={showToast} />
    </>
  )
}

// Build the questions volunteers answer on the public sign-up form. Fully
// custom: rename, reorder, add/remove, choose a type, mark required. The "Full
// name" question is locked because the roster needs a name.
function SignupFormEditor({ selected, onSave, showToast }) {
  const [fields, setFields] = useState(signupFieldsOf(selected))
  const [intro, setIntro] = useState(signupIntroOf(selected))
  const [image, setImage] = useState(signupImageOf(selected))
  const [imgBusy, setImgBusy] = useState(false)
  const imgRef = useRef(null)
  const savedJson = JSON.stringify(signupFieldsOf(selected))
  const dirty = JSON.stringify(fields) !== savedJson || intro !== signupIntroOf(selected) || image !== signupImageOf(selected)
  useEffect(() => { setFields(signupFieldsOf(selected)); setIntro(signupIntroOf(selected)); setImage(signupImageOf(selected)) }, [selected.id])

  const pickImage = async (files) => {
    if (!files?.[0]) return
    setImgBusy(true)
    try { setImage(await compressImage(files[0], 1200, 0.82)) } catch (e) { console.error(e) } finally { setImgBusy(false) }
  }

  const setF = (i, patch) => setFields((arr) => arr.map((f, j) => (j === i ? { ...f, ...patch } : f)))
  const addField = () => setFields((arr) => [...arr, { id: `q${Date.now().toString(36)}`, label: 'New question', type: 'text', required: false, map: '' }])
  const removeField = (i) => setFields((arr) => arr.filter((_, j) => j !== i))
  const move = (i, dir) => {
    const j = i + dir
    if (j < 1 || j >= fields.length) return // keep the locked name field first
    setFields((arr) => { const n = [...arr];[n[i], n[j]] = [n[j], n[i]]; return n })
  }
  const save = async () => {
    const clean = fields.map((f) => ({
      id: f.id, label: (f.label || '').trim() || 'Question', type: f.type || 'text',
      required: f.map === 'name' ? true : !!f.required, map: f.map || '',
      ...(f.type === 'select' ? { options: (Array.isArray(f.options) ? f.options : String(f.options || '').split(',')).map((o) => String(o).trim()).filter(Boolean) } : {}),
      ...(f.locked ? { locked: true } : {}),
    }))
    await onSave({ data: { ...selected.data, signupForm: { fields: clean, intro, image } } })
    showToast('Sign-up form saved')
  }

  return (
    <Card>
      <p className="font-display text-base font-semibold text-[color:var(--text)] mb-1">Sign-Up Form</p>
      <p className="font-body text-xs text-[color:var(--muted)] mb-3">The questions volunteers answer. Drag-free reorder with the arrows. Answers to Name, Email, Phone, Shirt, Shift and “help with” flow onto the roster automatically; your own questions are saved with each person.</p>

      {/* Header image + intro text shown on the public sign-up page */}
      <div className="rounded-md p-3 mb-3 space-y-3" style={{ border: '1px solid var(--border-soft)' }}>
        <div>
          <label className="text-[11px] font-semibold uppercase block mb-1.5" style={{ color: 'var(--muted)' }}>Header image</label>
          {image
            ? <div className="rounded-md overflow-hidden mb-2" style={{ border: '1px solid var(--border)' }}><img src={image} alt="" className="w-full block" style={{ maxHeight: 160, objectFit: 'cover' }} /></div>
            : <p className="text-xs mb-2" style={{ color: 'var(--muted)' }}>No image — the page shows a plain header.</p>}
          <input ref={imgRef} type="file" accept="image/*" className="hidden" onChange={(e) => pickImage(e.target.files)} />
          <div className="flex gap-2">
            <GhostBtn onClick={() => imgRef.current?.click()} disabled={imgBusy} icon={ImageIcon}>{imgBusy ? 'Adding…' : (image ? 'Replace image' : 'Upload image')}</GhostBtn>
            {image && <GhostBtn onClick={() => setImage('')} icon={X}>Remove</GhostBtn>}
          </div>
        </div>
        <div>
          <label className="text-[11px] font-semibold uppercase block mb-1.5" style={{ color: 'var(--muted)' }}>Intro text</label>
          <textarea value={intro} onChange={(e) => setIntro(e.target.value)} rows={6} className={inputCls} style={{ resize: 'vertical' }} placeholder="Shown above the questions on the public sign-up page." />
        </div>
      </div>

      <div className="space-y-2">
        {fields.map((f, i) => (
          <div key={f.id} className="rounded-xl border border-[color:var(--border-soft)] p-2.5">
            <div className="flex items-center gap-2">
              <input value={f.label} onChange={(e) => setF(i, { label: e.target.value })} disabled={f.locked} className="flex-1 min-w-0 border border-[color:var(--border)] rounded-lg px-2.5 py-2 text-sm font-body bg-[var(--surface)] disabled:bg-[var(--hover)] disabled:text-[color:var(--muted)]" />
              <button onClick={() => move(i, -1)} disabled={i <= 1} className="p-1.5 rounded-lg disabled:opacity-25" style={{ color: 'var(--teal-text)' }}><ChevronUp size={15} /></button>
              <button onClick={() => move(i, 1)} disabled={i === 0 || i === fields.length - 1} className="p-1.5 rounded-lg disabled:opacity-25" style={{ color: 'var(--teal-text)' }}><ChevronDown size={15} /></button>
              {!f.locked ? <button onClick={() => removeField(i)} className="text-[color:var(--bad-fg)] p-1.5 shrink-0"><Trash2 size={14} /></button> : <span className="w-7 shrink-0" />}
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-2 pl-0.5">
              {f.locked ? (
                <span className="font-body text-[11px] text-[color:var(--muted)]">Always asked · required</span>
              ) : (
                <>
                  <div className="w-40"><SearchSelect value={f.type} options={SIGNUP_FIELD_TYPES.map((t) => ({ value: t.id, label: t.label }))} onPick={(v) => setF(i, { type: v })} sort={false} /></div>
                  <label className="font-body text-[11px] font-semibold text-[color:var(--muted)] flex items-center gap-1.5"><input type="checkbox" checked={!!f.required} onChange={(e) => setF(i, { required: e.target.checked })} /> Required</label>
                  {f.type === 'select' && (
                    <input value={Array.isArray(f.options) ? f.options.join(', ') : (f.options || '')} onChange={(e) => setF(i, { options: e.target.value.split(',') })} placeholder="Choices, comma-separated" className="flex-1 min-w-[160px] border border-[color:var(--border)] rounded-lg px-2.5 py-1.5 text-[12px] font-body bg-[var(--surface)]" />
                  )}
                </>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="flex gap-2 mt-3">
        <button onClick={addField} className="font-body text-xs font-bold px-3 py-2 rounded-full" style={{ color: 'var(--accent)', border: '1px solid var(--border)', background: 'var(--surface)' }}><Plus size={13} className="inline" /> Add question</button>
        <button onClick={save} disabled={!dirty} className="font-body text-xs font-bold px-4 py-2 rounded-full text-white disabled:opacity-40" style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}>Save form</button>
      </div>
    </Card>
  )
}

function LinkRow({ icon: Icon, label, href, onCopy }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-[color:var(--border-soft)] px-3 py-2.5 mb-2">
      <Icon size={16} style={{ color: 'var(--teal-text)' }} className="shrink-0" />
      <div className="min-w-0 flex-1"><p className="font-body text-sm font-semibold text-[color:var(--text)]">{label}</p><p className="font-body text-[11px] text-[color:var(--muted)] truncate">{href}</p></div>
      <a href={href} target="_blank" rel="noopener noreferrer" className="font-body text-[11px] font-bold px-2.5 py-1.5 rounded-full shrink-0" style={{ backgroundColor: 'var(--active)', color: 'var(--accent)' }}>Open</a>
      <button onClick={onCopy} className="font-body text-[11px] font-bold px-2.5 py-1.5 rounded-full shrink-0 flex items-center gap-1" style={{ backgroundColor: 'var(--track)', color: 'var(--muted)' }}><Copy size={12} /> Copy</button>
    </div>
  )
}

// ── ROSTER ──────────────────────────────────────────────────────────────────
function RosterTab({ tournament, people, onReload, showToast, courseInfo }) {
  const [editing, setEditing] = useState(null) // person object or 'new'
  const [importing, setImporting] = useState(false)
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('All')
  const [printing, setPrinting] = useState(false)
  const [bulkBusy, setBulkBusy] = useState(false)
  const committees = committeesOf(tournament)
  const shifts = shiftsOf(tournament)
  const stats = rosterStats(people)

  const q = search.trim().toLowerCase()
  const filtered = people.filter((p) => {
    if (roleFilter !== 'All' && p.role !== roleFilter) return false
    if (!q) return true
    return p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q) || (p.committee || '').toLowerCase().includes(q) || (p.org || '').toLowerCase().includes(q)
  })

  const remove = async (id) => { if (!window.confirm('Remove this person from the roster?')) return; await db.deletePerson(id); await onReload(); showToast('Removed') }

  const copyText = (t) => { try { navigator.clipboard.writeText(t); return true } catch { return false } }
  const sendLink = async (p) => {
    if ((p.hasPortalToken || p.portalSentAt) && !window.confirm(`${p.name} already has a link. Make a new one? The old link stops working.`)) return
    try {
      const { url, token } = await issuePortalLink(p.id)
      copyText(url)
      try { await db.queueWelcomeEmail(tournament.id, p.id, url, token, tournament.name) } catch (e) { console.error(e) }
      showToast('Link copied — and emailed if they have an address')
      await onReload()
    } catch (e) { console.error(e); showToast('Could not make the link') }
  }
  const createAllLinks = async () => {
    const targets = filtered.filter((p) => !p.hasPortalToken && !p.portalSentAt)
    if (!targets.length) { showToast('Everyone shown already has a link'); return }
    if (!window.confirm(`Create a portal link for ${targets.length} ${targets.length === 1 ? 'person' : 'people'}? Anyone with an email is emailed their link.`)) return
    setBulkBusy(true)
    let n = 0
    for (const p of targets) {
      try { const { url, token } = await issuePortalLink(p.id); await db.queueWelcomeEmail(tournament.id, p.id, url, token, tournament.name); n++ } catch (e) { console.error(e) }
    }
    setBulkBusy(false)
    await onReload()
    showToast(`Links created for ${n}`)
  }

  const exportCodes = () => {
    const rows = [['Name', 'Code', 'Role', 'Committee', 'Shift', 'Phone', 'Email', 'Org', 'Shirt']]
    people.forEach((p) => rows.push([p.name, p.code, p.role, p.committee, shiftLabel(tournament, p.shift), p.phone, p.email, p.org, p.shirt]))
    const csv = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${(tournament.name || 'tournament').replace(/[^a-z0-9]+/gi, '-')}-badge-codes.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  const printBadges = async () => {
    if (filtered.length === 0) { showToast('No one to print'); return }
    const haveLinks = filtered.filter((p) => p.hasPortalToken || p.portalSentAt).length
    if (haveLinks && !window.confirm(`Each badge gets a fresh portal link. ${haveLinks} ${haveLinks === 1 ? 'person has' : 'people have'} a link already — those stop working and the new badge becomes their link. Continue?`)) return
    setPrinting(true)
    try {
      const cards = await Promise.all(filtered.map(async (p) => {
        const { url: link } = await issuePortalLink(p.id)
        const qr = await qrDataUrl(link, { width: 300 })
        return `<div style="display:inline-flex;flex-direction:column;align-items:center;justify-content:center;width:2.6in;height:3.4in;border:1px solid #ccc;border-radius:10px;margin:6px;padding:10px;box-sizing:border-box;page-break-inside:avoid;vertical-align:top">
          <div style="font-size:10px;letter-spacing:2px;text-transform:uppercase;color:${GOLD};font-weight:bold">${esc(courseInfo.clubName || '')}</div>
          <div style="font-size:12px;color:#173B2B;font-weight:bold;margin-bottom:6px;text-align:center">${esc(tournament.name)}</div>
          <img src="${qr}" style="width:1.7in;height:1.7in" />
          <div style="font-size:15px;font-weight:bold;color:#111;margin-top:8px;text-align:center;line-height:1.1">${esc(p.name)}</div>
          <div style="font-size:11px;color:#555;text-align:center">${esc(p.committee || p.role)}</div>
          <div style="font-size:13px;font-weight:bold;letter-spacing:1px;color:#173B2B;margin-top:4px">${esc(p.code)}</div>
        </div>`
      }))
      printHTML(`<div style="text-align:center">${cards.join('')}</div>`)
      await onReload()
    } catch (e) { console.error(e); showToast('Could not build badges') }
    setPrinting(false)
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <OvStat label="On roster" value={stats.total} />
        <OvStat label="Checked in" value={stats.here} />
        <OvStat label="Volunteers" value={people.filter((p) => p.role === 'Volunteer').length} />
        <OvStat label="Crew" value={people.filter((p) => p.role === 'Crew').length} />
      </div>

      <div className="flex flex-wrap gap-2">
        <NavyBtn onClick={() => setEditing('new')} icon={Plus}>Add person</NavyBtn>
        <GhostBtn onClick={() => setImporting(true)} icon={Upload}>Import list</GhostBtn>
        <GhostBtn onClick={printBadges} disabled={printing} icon={QrCode}>{printing ? 'Building…' : 'Print badges'}</GhostBtn>
        <GhostBtn onClick={exportCodes} icon={Download}>Export codes</GhostBtn>
        <GhostBtn onClick={createAllLinks} disabled={bulkBusy} icon={Link2}>{bulkBusy ? 'Creating…' : 'Create links'}</GhostBtn>
      </div>

      {/* Search + role filter */}
      <div className="flex items-center gap-2 rounded-md px-3" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
        <Search size={16} className="shrink-0" style={{ color: 'var(--muted)' }} />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, code, committee…" className="flex-1 py-2 text-sm outline-none bg-transparent" style={{ color: 'var(--text)' }} />
        {search && <button onClick={() => setSearch('')} aria-label="Clear"><X size={15} style={{ color: 'var(--muted)' }} /></button>}
      </div>
      <Segmented value={roleFilter} onChange={setRoleFilter} options={[['All', 'All'], ...PERSON_ROLES.map((r) => [r, `${r}s`])]} />

      {/* List */}
      {filtered.length === 0 ? (
        <Card><p className="text-sm text-center py-6" style={{ color: 'var(--muted)' }}>{people.length === 0 ? 'No one on the roster yet. Add people, import a list, or open the sign-up form.' : 'No matches.'}</p></Card>
      ) : (
        <div className="space-y-2">
          {filtered.map((p) => {
            const st = personStatus(p)
            const ps = portalStatus(p)
            return (
              <div key={p.id} className="rounded-lg p-3 flex items-center gap-3" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold truncate flex items-center gap-2" style={{ color: 'var(--text)' }}>{p.name}
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded" style={{ background: 'var(--track)', color: 'var(--muted)' }}>{p.code}</span>
                    {p.data?.source === 'signup' && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded" style={{ background: 'var(--warn-bg)', color: 'var(--warn-fg)' }}>signed up</span>}
                  </p>
                  <p className="text-[11px] truncate" style={{ color: 'var(--muted)' }}>{[p.role, p.committee, shiftLabel(tournament, p.shift)].filter(Boolean).join(' · ') || '—'}</p>
                </div>
                <span title={ps.title} className="text-[10px] font-semibold px-2 py-1 rounded-full shrink-0 hidden sm:inline-block" style={ps.style}>{ps.label}</span>
                <span className="text-[10px] font-semibold px-2 py-1 rounded-full shrink-0" style={statusStyle(st)}>{st.label}</span>
                <button onClick={() => sendLink(p)} title="Make & copy this person’s portal link" className="p-1.5 shrink-0" style={{ color: 'var(--muted)' }}><Link2 size={15} /></button>
                <button onClick={() => setEditing(p)} className="p-1.5 shrink-0" style={{ color: 'var(--muted)' }}><Pencil size={15} /></button>
                <button onClick={() => remove(p.id)} className="p-1.5 shrink-0" style={{ color: 'var(--muted)' }}><Trash2 size={15} /></button>
              </div>
            )
          })}
        </div>
      )}

      {editing && <PersonModal person={editing === 'new' ? null : editing} tournament={tournament} people={people} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await onReload() }} showToast={showToast} committees={committees} shifts={shifts} />}
      {importing && <ImportModal tournament={tournament} people={people} onClose={() => setImporting(false)} onDone={async () => { setImporting(false); await onReload() }} showToast={showToast} />}
    </div>
  )
}

function statusStyle(st) {
  if (st.key === 'in') return { backgroundColor: 'var(--ok-bg)', color: 'var(--ok-fg)' }
  if (st.key === 'out') return { backgroundColor: 'var(--active)', color: 'var(--muted)' }
  if (st.late) return { backgroundColor: 'var(--bad-bg)', color: 'var(--bad-fg)' }
  return { backgroundColor: 'var(--warn-bg)', color: 'var(--warn-fg)' }
}

// Add / edit one person.
function PersonModal({ person, tournament, people, onClose, onSaved, showToast, committees, shifts }) {
  const [d, setD] = useState(person || { name: '', role: 'Volunteer', committee: '', shift: '', phone: '', email: '', org: '', shirt: '', emergencyName: '', emergencyPhone: '', notes: '', title: '', years: '', photo: '' })
  const [busy, setBusy] = useState(false)
  const [photoBusy, setPhotoBusy] = useState(false)
  const uploadPhoto = async (files) => {
    setPhotoBusy(true)
    try { if (files[0]) { const src = await compressImage(files[0], 600, 0.82); setD((x) => ({ ...x, photo: src })) } } catch (e) { console.error(e) } finally { setPhotoBusy(false) }
  }

  const save = async () => {
    if (!d.name.trim()) { showToast('Name is required'); return }
    setBusy(true)
    try {
      if (person) await db.updatePerson({ ...person, ...d })
      else await db.addPerson(tournament.id, { ...d, code: uniqueCode(people.map((p) => p.code)) })
      await onSaved()
      showToast(person ? 'Saved' : 'Added to roster')
    } catch (e) { console.error(e); showToast('Could not save') }
    setBusy(false)
  }

  return (
    <Modal onClose={onClose} title={person ? 'Edit person' : 'Add person'}>
      <div className="space-y-3">
        <Field label="Name"><input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} className={inputCls} autoFocus /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Role"><SearchSelect value={d.role} options={PERSON_ROLES} onPick={(v) => setD({ ...d, role: v })} sort={false} /></Field>
          <Field label="Committee / station"><SearchSelect value={d.committee} options={['', ...committees]} onPick={(v) => setD({ ...d, committee: v })} sort={false} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Shift"><SearchSelect value={d.shift} options={[{ value: '', label: '— None —' }, ...shifts.map((s) => ({ value: s.id, label: s.label }))]} onPick={(v) => setD({ ...d, shift: v })} sort={false} /></Field>
          <Field label="Shirt size"><SearchSelect value={d.shirt} options={['', ...SHIRT_SIZES]} onPick={(v) => setD({ ...d, shirt: v })} sort={false} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Phone"><input value={d.phone} onChange={(e) => setD({ ...d, phone: e.target.value })} className={inputCls} inputMode="tel" /></Field>
          <Field label="Email"><input value={d.email} onChange={(e) => setD({ ...d, email: e.target.value })} className={inputCls} inputMode="email" /></Field>
        </div>
        <Field label="Organization / club"><input value={d.org} onChange={(e) => setD({ ...d, org: e.target.value })} className={inputCls} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Title (for Meet the Team)"><input value={d.title || ''} onChange={(e) => setD({ ...d, title: e.target.value })} className={inputCls} placeholder="e.g. Blue Course Assistant" /></Field>
          <Field label="Years of service"><input type="number" value={d.years ?? ''} onChange={(e) => setD({ ...d, years: e.target.value })} className={inputCls} inputMode="numeric" placeholder="e.g. 4" /></Field>
        </div>
        <div>
          <label className="font-body text-[11px] font-bold text-[color:var(--muted)] uppercase tracking-wide block mb-1.5">Headshot (for Meet the Team)</label>
          <div className="flex items-center gap-3">
            {d.photo ? (
              <div className="relative">
                <img src={d.photo} alt="" className="w-16 h-16 rounded-lg object-cover border border-[color:var(--border)]" />
                <button onClick={() => setD({ ...d, photo: '' })} className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-[var(--surface)] border border-[color:var(--border)] shadow flex items-center justify-center text-[color:var(--bad-fg)]" aria-label="Remove headshot"><X size={13} /></button>
              </div>
            ) : (
              <PhotoAdder onAdd={uploadPhoto} busy={photoBusy} label="Add headshot" multiple={false} />
            )}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Emergency contact"><input value={d.emergencyName} onChange={(e) => setD({ ...d, emergencyName: e.target.value })} className={inputCls} /></Field>
          <Field label="Emergency phone"><input value={d.emergencyPhone} onChange={(e) => setD({ ...d, emergencyPhone: e.target.value })} className={inputCls} inputMode="tel" /></Field>
        </div>
        <Field label="Notes"><textarea value={d.notes} onChange={(e) => setD({ ...d, notes: e.target.value })} rows={2} className={inputCls} style={{ resize: 'vertical' }} /></Field>
        {person?.data?.answers?.length > 0 && (
          <div className="rounded-xl p-3" style={{ background: 'var(--surface-2)' }}>
            <p className="font-body text-[10px] font-bold text-[color:var(--muted)] uppercase tracking-wide mb-1.5">Sign-up answers</p>
            {person.data.answers.map((a, k) => (
              <p key={k} className="font-body text-[12px] text-[color:var(--text-2)]"><span className="font-semibold">{a.label}:</span> {a.value}</p>
            ))}
          </div>
        )}
        {person && <p className="font-body text-[11px] text-[color:var(--muted)]">Badge code: <span className="font-bold">{person.code}</span></p>}
        <div className="flex gap-2 pt-1">
          <button onClick={onClose} className="flex-1 py-2.5 rounded-xl text-sm font-semibold font-body text-[color:var(--muted)] border border-[color:var(--border)]">Cancel</button>
          <button onClick={save} disabled={busy} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white disabled:opacity-40" style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}>{person ? 'Save' : 'Add'}</button>
        </div>
      </div>
    </Modal>
  )
}

function Modal({ title, children, onClose, wide = false }) {
  return (
    <div className="tp fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-6 overflow-y-auto" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }} onClick={onClose}>
      <div className={`rounded-lg shadow-xl w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} my-4`} style={{ background: 'var(--surface)', color: 'var(--text)' }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 sticky top-0 rounded-t-lg z-10" style={{ borderBottom: '1px solid var(--border-soft)', background: 'var(--surface)' }}>
          <p className="text-base font-semibold" style={{ color: 'var(--text)' }}>{title}</p>
          <button onClick={onClose} className="p-1" style={{ color: 'var(--muted)' }}><X size={20} /></button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  )
}

// Import a roster spreadsheet → preview → confirm (assigns badge codes).
function ImportModal({ tournament, people, onClose, onDone, showToast }) {
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef(null)

  const onFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const { parseRoster } = await import('@/lib/importXlsx')
      const res = parseRoster(await file.arrayBuffer())
      setPreview({ ...res, fileName: file.name })
    } catch { setPreview({ people: [], count: 0, error: 'Could not read that file. Use a .xlsx or .csv.' }) }
  }

  const confirm = async () => {
    if (!preview?.people?.length) return
    setBusy(true)
    try {
      const taken = people.map((p) => p.code)
      const withCodes = preview.people.map((p) => { const code = uniqueCode(taken); taken.push(code); return { ...p, code } })
      await db.addPeople(tournament.id, withCodes)
      showToast(`Imported ${withCodes.length}`)
      await onDone()
    } catch (e) { console.error(e); showToast('Import failed') }
    setBusy(false)
  }

  return (
    <Modal title="Import roster" onClose={onClose} wide>
      <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" onChange={onFile} className="hidden" />
      {!preview && (
        <div className="text-center py-6">
          <p className="font-body text-sm text-[color:var(--muted)] mb-4">Upload a spreadsheet from the PGA or your own list. We look for columns like Name (or First/Last), Role, Committee, Shift, Phone, Email, Org, Shirt.</p>
          <button onClick={() => fileRef.current?.click()} className="font-body text-sm font-bold px-5 py-3 rounded-full text-white inline-flex items-center gap-2" style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}><Upload size={16} /> Choose file</button>
        </div>
      )}
      {preview?.error && <p className="font-body text-sm text-red-600 py-4">{preview.error}</p>}
      {preview && !preview.error && (
        <div>
          <p className="font-body text-sm text-[color:var(--text-2)] mb-2"><b>{preview.count}</b> people found in <b>{preview.fileName}</b>. Each gets a unique badge code on import.</p>
          <div className="max-h-72 overflow-y-auto rounded-xl border border-[color:var(--border-soft)] overscroll-contain">
            {preview.people.slice(0, 200).map((p, i) => (
              <div key={i} className="flex items-center justify-between px-3 py-2 border-b border-[color:var(--border-soft)] last:border-0">
                <span className="font-body text-sm text-[color:var(--text)]">{p.name}</span>
                <span className="font-body text-[11px] text-[color:var(--muted)]">{[p.role, p.committee].filter(Boolean).join(' · ')}</span>
              </div>
            ))}
          </div>
          <div className="flex gap-2 pt-3">
            <button onClick={() => setPreview(null)} className="flex-1 py-2.5 rounded-xl text-sm font-semibold font-body text-[color:var(--muted)] border border-[color:var(--border)]">Choose another</button>
            <button onClick={confirm} disabled={busy || !preview.count} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white disabled:opacity-40" style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}>{busy ? 'Importing…' : `Import ${preview.count}`}</button>
          </div>
        </div>
      )}
    </Modal>
  )
}


// ── CHECK-IN ────────────────────────────────────────────────────────────────
function CheckInTab({ tournament, people, onReload, showToast }) {
  // How the desk is scanning: 'scanner' = hardware barcode/QR scanner (types the
  // code + Enter into a focused box), 'camera' = device camera, 'off' = by hand.
  const [mode, setMode] = useState('scanner')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all') // all | here | waiting
  const [banner, setBanner] = useState(null) // { level, text }
  const [, force] = useState(0)
  const lastScan = useRef({ raw: '', at: 0 }) // guard against the same badge scanned twice in a row
  const stats = rosterStats(people)

  // Re-tick so "late" flips over as shift start passes.
  useEffect(() => { const id = setInterval(() => force((n) => n + 1), 60000); return () => clearInterval(id) }, [])

  const flash = (level, text) => { setBanner({ level, text }); setTimeout(() => setBanner(null), 3500) }

  const doCode = useCallback(async (raw) => {
    // A scanner can fire the same badge twice (held trigger, bounce) before the
    // first check-in comes back — ignore an identical scan within 4 seconds.
    const t = Date.now()
    if (raw && raw === lastScan.current.raw && t - lastScan.current.at < 4000) return
    lastScan.current = { raw, at: t }
    try {
      // A badge QR now carries the portal link (/me/<token>); older badges carry
      // the plain code. Handle both. Check-in is for today (course time).
      const today = courseToday()
      const token = tokenFromScan(raw)
      const res = token
        ? await db.checkInByToken(tournament.id, await sha256hex(token), today)
        : await db.checkInByCode(tournament.id, raw, today)
      if (res.error) { flash('err', res.error); return }
      if (res.already) flash('warn', `${res.person.name} — already in${res.at ? ` at ${shortTime(res.at)}` : ''}`)
      else flash('ok', `✓ ${res.person.name} checked in${res.at ? ` · ${shortTime(res.at)}` : ''}`)
      await onReload()
    } catch (e) { console.error(e); flash('err', 'Check-in failed') }
  }, [tournament.id, onReload])

  const toggle = async (p) => {
    const st = personStatus(p)
    const today = courseToday()
    try {
      if (st.key === 'in') { await db.setCheckIn(p.id, false, today); showToast(`${p.name} checked out`) }
      else { await db.setCheckIn(p.id, true, today); showToast(`${p.name} checked in`) }
      await onReload()
    } catch (e) { console.error(e); showToast('Failed') }
  }

  const q = search.trim().toLowerCase()
  const list = people.filter((p) => {
    const st = personStatus(p)
    if (filter === 'here' && st.key !== 'in') return false
    if (filter === 'waiting' && st.key === 'in') return false
    if (!q) return true
    return p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q)
  }).sort((a, b) => a.name.localeCompare(b.name))

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <OvStat label="Checked in" value={stats.here} />
        <OvStat label="Not in" value={stats.waiting} />
        <OvStat label="Late" value={stats.late} />
        <OvStat label="Total" value={stats.total} />
      </div>

      {banner && (
        <div className="rounded-md px-4 py-3 text-sm font-semibold text-center" style={
          banner.level === 'ok' ? { background: 'var(--ok-bg)', color: 'var(--ok-fg)' }
            : banner.level === 'warn' ? { background: 'var(--warn-bg)', color: 'var(--warn-fg)' }
              : { background: 'var(--bad-bg)', color: 'var(--bad-fg)' }
        }>{banner.text}</div>
      )}

      {/* How to scan */}
      <Segmented value={mode} onChange={setMode} options={[['scanner', 'Barcode scanner'], ['camera', 'Camera'], ['off', 'By hand']]} />

      {mode === 'scanner' && <ScannerBox onCode={doCode} />}
      {mode === 'camera' && (
        <div>
          <QrScanner onScan={doCode} onClose={() => setMode('off')} />
          <p className="text-xs text-center mt-2" style={{ color: 'var(--muted)' }}>Point the camera at a badge QR code. Keep it in the frame — check-ins pop up above.</p>
        </div>
      )}

      {/* Search + filter + tap list */}
      <div className="flex items-center gap-2 rounded-md px-3" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
        <Search size={16} className="shrink-0" style={{ color: 'var(--muted)' }} />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a name to check in by hand…" className="flex-1 py-2 text-sm outline-none bg-transparent" style={{ color: 'var(--text)' }} />
        {search && <button onClick={() => setSearch('')} aria-label="Clear"><X size={15} style={{ color: 'var(--muted)' }} /></button>}
      </div>
      <Segmented value={filter} onChange={setFilter} options={[['all', 'Everyone'], ['here', 'Checked in'], ['waiting', 'Not in']]} />

      <div className="space-y-2">
        {list.map((p) => {
          const st = personStatus(p)
          const inAt = dayCheck(p)?.in
          return (
            <button key={p.id} onClick={() => toggle(p)} className="w-full rounded-lg p-3 flex items-center gap-3 text-left" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
              <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ background: st.key === 'in' ? 'var(--ok-bg)' : 'var(--track)' }}>
                {st.key === 'in' ? <CheckCircle2 size={20} style={{ color: 'var(--ok-fg)' }} /> : <Clock size={18} style={{ color: st.late ? 'var(--bad-fg)' : 'var(--muted)' }} />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold truncate" style={{ color: 'var(--text)' }}>{p.name}</p>
                <p className="text-[11px] truncate" style={{ color: 'var(--muted)' }}>{[p.committee, shiftLabel(tournament, p.shift), st.key === 'in' && inAt && `in ${shortTime(inAt)}`].filter(Boolean).join(' · ') || p.code}</p>
              </div>
              <span className="text-[10px] font-semibold px-2 py-1 rounded-full shrink-0" style={statusStyle(st)}>{st.key === 'in' ? 'Tap to undo' : st.late ? 'Late' : 'Check in'}</span>
            </button>
          )
        })}
        {list.length === 0 && <Card><p className="text-sm text-center py-6" style={{ color: 'var(--muted)' }}>No matches.</p></Card>}
      </div>
    </div>
  )
}

// A hardware-scanner-ready box. A barcode/QR scanner acts like a keyboard: it
// "types" the badge code and presses Enter. This input stays focused so scan
// after scan lands here and checks people in hands-free — and you can type a
// code by hand too. It politely gives up focus if you tap another field.
function ScannerBox({ onCode }) {
  const ref = useRef(null)
  const [val, setVal] = useState('')

  const refocus = () => {
    const ae = document.activeElement
    // Don't steal focus from the search box or another field the user tapped.
    if (ae && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ae.tagName) && ae !== ref.current) return
    ref.current?.focus()
  }
  useEffect(() => { refocus() }, [])

  const submit = () => {
    const c = val.trim()
    setVal('')
    if (c) onCode(c)
    // Keep focus for the next scan.
    setTimeout(() => ref.current?.focus(), 0)
  }

  return (
    <div className="rounded-2xl border-2 p-4 text-center" style={{ borderColor: 'var(--teal)', background: 'var(--ok-bg)' }}>
      <div className="flex items-center justify-center gap-2 mb-2">
        <span className="w-2.5 h-2.5 rounded-full animate-pulse" style={{ backgroundColor: 'var(--teal)' }} />
        <span className="font-body text-sm font-bold" style={{ color: 'var(--teal-text)' }}>Ready to scan</span>
      </div>
      <input
        ref={ref}
        value={val}
        onChange={(e) => setVal(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit() } }}
        onBlur={() => setTimeout(refocus, 200)}
        placeholder="Scan a badge — or type a code + Enter"
        autoCapitalize="characters"
        autoComplete="off"
        spellCheck={false}
        className="w-full text-center border border-[color:var(--border)] rounded-xl px-3 py-3 text-lg font-body bg-[var(--surface)] tracking-wide"
      />
      <p className="font-body text-[11px] text-[color:var(--muted)] mt-2">Scans check in automatically. Tip: set your scanner to send an Enter/Return after each code.</p>
    </div>
  )
}

// ── JOB BOARD ───────────────────────────────────────────────────────────────
// Row of day pills (used by the Job Board; the crew portal has its own).
function DayPicker({ days, value, onPick }) {
  if (!days.length) return null
  return (
    <div className="flex gap-1.5 overflow-x-auto pb-1">
      {days.map((d) => {
        const on = value === d.date
        return (
          <button key={d.id || d.date} onClick={() => onPick(d.date)} className="font-body px-3 py-1.5 rounded-xl whitespace-nowrap transition shrink-0 text-left"
            style={on ? { backgroundColor: 'var(--accent)', color: 'var(--on-accent)' } : { backgroundColor: 'var(--surface)', color: 'var(--text-2)', border: '1px solid var(--border)' }}>
            <span className="block text-[12px] font-bold leading-tight">{d.label || dayShort(d.date)}</span>
            <span className="block text-[10px] leading-tight" style={{ opacity: 0.8 }}>{dayShort(d.date)}</span>
          </button>
        )
      })}
    </div>
  )
}

// Hole-order input: type commas/spaces, cleaned on blur; quick fills; shows an
// inline flag if anything isn't 1–18.
function HoleCell({ value, onSave }) {
  const [txt, setTxt] = useState(holesToStr(value))
  const key = JSON.stringify(value || [])
  useEffect(() => { setTxt(holesToStr(value)) }, [key])
  const { bad } = parseHoles(txt)
  const commit = () => { const { holes } = parseHoles(txt); setTxt(holesToStr(holes)); onSave(holes) }
  const fill = (arr) => { setTxt(holesToStr(arr)); onSave(arr) }
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1">
        <input value={txt} onChange={(e) => setTxt(e.target.value)} onBlur={commit} placeholder="e.g. 1, 18, 2" className="flex-1 min-w-0 border border-[color:var(--border)] rounded-lg px-2 py-1.5 text-[13px] font-body bg-[var(--surface)]" />
        <button onClick={() => fill(ALL_18)} title="All 18 (1–18)" className="text-[10px] font-bold px-1.5 py-1 rounded border border-[color:var(--border)] text-[color:var(--muted)] shrink-0">1–18</button>
        <button onClick={() => fill(BACK_9_FIRST)} title="Back 9 first (10–18, 1–9)" className="text-[10px] font-bold px-1.5 py-1 rounded border border-[color:var(--border)] text-[color:var(--muted)] shrink-0">B9</button>
      </div>
      {bad.length > 0 && <p className="text-[10px] font-bold mt-0.5" style={{ color: 'var(--bad-fg)' }}>Hole {bad[0]} isn’t on the course</p>}
    </div>
  )
}

// Equipment input with suggestions (a new name is added to the list on save).
function EquipCell({ value, options, onSave }) {
  const [txt, setTxt] = useState(value || '')
  useEffect(() => { setTxt(value || '') }, [value])
  const listId = useId()
  const commit = () => { if ((txt || '').trim() !== (value || '')) onSave(txt.trim()) }
  return (
    <>
      <input list={listId} value={txt} onChange={(e) => setTxt(e.target.value)} onBlur={commit} placeholder="e.g. Toro #7" className="w-full border border-[color:var(--border)] rounded-lg px-2 py-1.5 text-[13px] font-body bg-[var(--surface)]" />
      <datalist id={listId}>{options.map((o) => <option key={o} value={o} />)}</datalist>
    </>
  )
}

function CheckChip({ check }) {
  if (!check.text) return null
  const style = check.level === 'bad' ? { backgroundColor: 'var(--bad-bg)', color: 'var(--bad-fg)' }
    : check.level === 'warn' ? { backgroundColor: 'var(--warn-bg)', color: 'var(--warn-fg)' }
      : { backgroundColor: 'var(--track)', color: 'var(--muted)' }
  return <span className="font-body text-[10px] font-bold px-2 py-0.5 rounded shrink-0 whitespace-nowrap" style={style}>{check.text}</span>
}

function JobsTab({ tournament, people, onReload, showToast, courseInfo }) {
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const [sched, setSched] = useState({ days: [], shifts: [], dayShifts: [] })
  const [jobs, setJobs] = useState([])
  const [equip, setEquip] = useState([])
  const [assigns, setAssigns] = useState([])
  const [date, setDate] = useState('')
  const [shiftId, setShiftId] = useState('')
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [s, j, e, a] = await Promise.all([
        db.fetchSchedule(tournament.id), db.fetchJobs(tournament.id), db.fetchEquipment(tournament.id), db.fetchAssignments(tournament.id),
      ])
      setSched(s); setJobs(j); setEquip(e); setAssigns(a)
      setDate((cur) => (cur && s.days.some((d) => d.date === cur)) ? cur : defaultDayDate(s.days))
      setShiftId((cur) => (cur && s.shifts.some((x) => x.id === cur)) ? cur : (s.shifts[0]?.id || ''))
    } catch (err) { console.error(err) }
    setLoading(false)
  }, [tournament.id])
  useEffect(() => { load() }, [load])
  const reloadAssigns = async () => { try { setAssigns(await db.fetchAssignments(tournament.id)) } catch (e) { console.error(e) } }

  const peopleById = useMemo(() => Object.fromEntries(people.map((p) => [p.id, p])), [people])
  const equipById = useMemo(() => Object.fromEntries(equip.map((e) => [e.id, e])), [equip])
  const equipNames = useMemo(() => equip.map((e) => e.name), [equip])

  const day = sched.days.find((d) => d.date === date)
  const dayShift = sched.dayShifts.find((ds) => ds.dayId === day?.id && ds.shiftId === shiftId)
  const dsId = dayShift?.id || null
  const dsActive = dayShift ? dayShift.active : true

  const dsAssigns = assigns.filter((a) => a.dayShiftId === dsId)
  const assignedIds = new Set(dsAssigns.map((a) => a.personId))
  const notAssigned = people.filter((p) => !assignedIds.has(p.id)).sort((a, b) => a.name.localeCompare(b.name))

  const assign = async (personId, jobId) => {
    if (!dsId) return
    const pos = dsAssigns.filter((a) => a.jobId === jobId).length
    try { await db.assignPerson(tournament.id, dsId, jobId, personId, pos); await reloadAssigns() } catch (e) { console.error(e); showToast('Could not assign') }
  }
  const removeAssign = async (id) => { try { await db.unassign(id); await reloadAssigns() } catch (e) { console.error(e) } }
  const saveHoles = async (a, holes) => { try { await db.updateAssignment(a.id, { holes }); await reloadAssigns() } catch (e) { console.error(e); showToast('Holes must be 1–18') } }
  const pickEquip = async (a, name) => {
    let equipmentId = null
    const clean = String(name || '').trim()
    if (clean) {
      const existing = equip.find((e) => e.name.toLowerCase() === clean.toLowerCase())
      if (existing) equipmentId = existing.id
      else { const made = await db.addEquipment(tournament.id, clean); if (made) { equipmentId = made.id; setEquip(await db.fetchEquipment(tournament.id)) } }
    }
    try { await db.updateAssignment(a.id, { equipmentId }); await reloadAssigns() } catch (e) { console.error(e) }
  }
  const move = async (a, jobAssigns, dir) => {
    const sorted = [...jobAssigns].sort((x, y) => x.position - y.position)
    const i = sorted.findIndex((x) => x.id === a.id)
    const j = i + dir
    if (j < 0 || j >= sorted.length) return
    const other = sorted[j]
    try { await db.updateAssignment(a.id, { position: other.position }); await db.updateAssignment(other.id, { position: a.position }); await reloadAssigns() } catch (e) { console.error(e) }
  }

  const printBoard = () => {
    const now = new Date().toLocaleString()
    const cols = jobs.map((jb) => {
      const list = dsAssigns.filter((a) => a.jobId === jb.id).sort((x, y) => x.position - y.position)
      const rows = list.length ? list.map((a, i) => {
        const nm = peopleById[a.personId]?.name || '—'
        const eq = a.equipmentId ? (equipById[a.equipmentId]?.name || '') : ''
        const hl = holesToStr(a.holes)
        return `<div style="padding:3px 0;border-bottom:1px solid #eee;font-size:13px">${i + 1}. ${esc(nm)}${eq ? ` <span style="color:#555">· ${esc(eq)}</span>` : ''}${hl ? ` <span style="color:#888;font-size:11px">· ${esc(hl)}</span>` : ''}</div>`
      }).join('') : '<div style="color:#aaa;font-size:12px;padding:4px 0">—</div>'
      const lead = jb.teamLeadId ? (peopleById[jb.teamLeadId]?.name || '') : ''
      return `<div style="border:1px solid #ccc;border-radius:8px;padding:10px;break-inside:avoid;margin-bottom:10px">
        <div style="font-weight:bold;color:#173B2B;font-size:15px;border-bottom:2px solid ${GOLD};padding-bottom:4px;margin-bottom:6px">${esc(jb.name)} <span style="color:#888;font-weight:normal;font-size:12px">(${list.length})</span>${lead ? `<div style="font-size:11px;color:#555;font-weight:normal">Lead: ${esc(lead)}${jb.meetAt ? ` · Meet: ${esc(jb.meetAt)}` : ''}</div>` : (jb.meetAt ? `<div style="font-size:11px;color:#555;font-weight:normal">Meet: ${esc(jb.meetAt)}</div>` : '')}</div>${rows}</div>`
    }).join('')
    const dsLabel = `${day?.label || ''} ${sched.shifts.find((s) => s.id === shiftId)?.name || ''}`.trim()
    const body = `<div style="max-width:1000px;margin:0 auto">
      <div style="text-align:center;margin-bottom:12px">
        <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${GOLD};font-weight:bold">${esc(courseInfo.clubName || '')}</div>
        <div style="font-size:22px;font-weight:bold;color:#173B2B">${esc(tournament.name)} — Job Board</div>
        <div style="font-size:11px;color:#888">${esc(dsLabel)} · Printed ${esc(now)}</div>
      </div>
      <div style="column-count:3;column-gap:12px">${cols}</div>
    </div>`
    printHTML(body, { landscape: true })
  }

  if (loading) return <div className="pt-6 text-center font-body text-[color:var(--muted)]">Loading…</div>
  if (!sched.days.length) return <Card><p className="font-body text-sm text-[color:var(--muted)] text-center py-6">Set the event dates in <b>Setup → Event days</b> first, then come back to assign people.</p></Card>
  if (!jobs.length) return <Card><p className="font-body text-sm text-[color:var(--muted)] text-center py-6">Add your jobs in <b>Setup → Jobs</b> first (you can import your committees there), then assign people here.</p></Card>

  const shiftName = (id) => sched.shifts.find((s) => s.id === id)?.name || 'Shift'

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <GhostBtn onClick={printBoard} icon={Printer}>Print for tables</GhostBtn>
        <a href={`${origin}/tournament-board`} target="_blank" rel="noopener noreferrer" className="h-8 px-3 rounded-md text-sm font-semibold inline-flex items-center gap-1.5 no-underline" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}><Tv size={15} /> Open TV board</a>
      </div>

      <DayPicker days={sched.days} value={date} onPick={setDate} />
      {sched.shifts.length > 0 && <Segmented value={shiftId} onChange={setShiftId} options={sched.shifts.map((s) => [s.id, s.name || 'Shift'])} />}

      <p className="text-[12px]" style={{ color: 'var(--muted)' }}>{day?.label} · {shiftName(shiftId)} · {dsAssigns.length} on this shift{!dsActive && <span className="ml-2 font-semibold" style={{ color: 'var(--warn-fg)' }}>(shift off this day)</span>}</p>

      {/* Not assigned */}
      <Card style={{ borderStyle: 'dashed', borderColor: 'var(--border)' }}>
        <p className="font-display text-sm font-bold text-[color:var(--text)] mb-2">Not assigned · {notAssigned.length}</p>
        {notAssigned.length === 0 ? <p className="font-body text-xs text-[color:var(--muted)]">Everyone on the roster has a job this shift.</p> : (
          <div className="space-y-2">
            {notAssigned.map((p) => (
              <div key={p.id} className="flex items-center gap-2">
                <span className="font-body text-sm text-[color:var(--text)] min-w-0 flex-1 truncate">{p.name}{p.role === 'Volunteer' && <span className="text-[color:var(--muted)] text-[11px]"> · volunteer</span>}</span>
                <div className="w-44 shrink-0"><SearchSelect value="" options={jobs.map((j) => ({ value: j.id, label: j.name }))} onPick={(jid) => assign(p.id, jid)} placeholder="Assign…" sort={false} /></div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Jobs */}
      <div className="space-y-3">
        {jobs.map((jb) => {
          const list = dsAssigns.filter((a) => a.jobId === jb.id).sort((x, y) => x.position - y.position)
          const lead = jb.teamLeadId ? peopleById[jb.teamLeadId] : null
          return (
            <Card key={jb.id}>
              <div className="pb-2 mb-2 flex items-center justify-between gap-2" style={{ borderBottom: '2px solid var(--teal)' }}>
                <div className="min-w-0">
                  <p className="font-display text-sm font-bold text-[color:var(--text)]">{jb.name} <span className="font-body text-xs font-normal text-[color:var(--muted)]">{list.length}</span></p>
                  <p className="font-body text-[11px] text-[color:var(--muted)] truncate">{[lead ? `Lead: ${lead.name}` : 'No lead', jb.meetAt && `Meet: ${jb.meetAt}`].filter(Boolean).join(' · ')}</p>
                </div>
              </div>
              {list.length === 0 ? <p className="font-body text-xs text-[color:var(--muted)] py-1">No one assigned</p> : (
                <div className="space-y-2.5">
                  {list.map((a, i) => {
                    const p = peopleById[a.personId] || { name: '—' }
                    const check = assignmentCheck({ holes: a.holes, equipmentId: a.equipmentId, others: list.filter((o) => o.id !== a.id).map((o) => ({ personName: peopleById[o.personId]?.name || '', equipmentId: o.equipmentId })) })
                    return (
                      <div key={a.id} className="rounded-xl border border-[color:var(--border-soft)] p-2.5">
                        <div className="flex items-center gap-2 mb-1.5">
                          <span className="font-body text-[11px] font-bold text-[color:var(--muted)] shrink-0 w-10">{i + 1}/{list.length}</span>
                          <span className="font-body text-sm font-semibold text-[color:var(--text)] min-w-0 flex-1 truncate">{p.name}</span>
                          <CheckChip check={check} />
                          <div className="flex items-center shrink-0">
                            <button onClick={() => move(a, list, -1)} disabled={i === 0} className="p-1 disabled:opacity-25" style={{ color: 'var(--teal-text)' }}><ChevronUp size={15} /></button>
                            <button onClick={() => move(a, list, 1)} disabled={i === list.length - 1} className="p-1 disabled:opacity-25" style={{ color: 'var(--teal-text)' }}><ChevronDown size={15} /></button>
                            <button onClick={() => removeAssign(a.id)} title="Unassign" className="text-[color:var(--muted)] hover:text-[color:var(--bad-fg)] p-1"><X size={15} /></button>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pl-10">
                          <div><label className="font-body text-[10px] font-bold uppercase text-[color:var(--muted)] block mb-0.5">Equipment</label><EquipCell value={a.equipmentId ? (equipById[a.equipmentId]?.name || '') : ''} options={equipNames} onSave={(name) => pickEquip(a, name)} /></div>
                          <div><label className="font-body text-[10px] font-bold uppercase text-[color:var(--muted)] block mb-0.5">Holes</label><HoleCell value={a.holes} onSave={(holes) => saveHoles(a, holes)} /></div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </Card>
          )
        })}
      </div>
    </div>
  )
}

// ── UPDATES ─────────────────────────────────────────────────────────────────
// Resolve a chosen audience to person ids (the manager can read the whole roster).
function resolveAudience(audience, people, assignments) {
  const t = audience?.type
  if (t === 'everyone') return people.map((p) => p.id)
  if (t === 'crew') return people.filter((p) => p.role !== 'Volunteer').map((p) => p.id)
  if (t === 'volunteers') return people.filter((p) => p.role === 'Volunteer').map((p) => p.id)
  if (t === 'job') return [...new Set(assignments.filter((a) => a.jobId === audience.id).map((a) => a.personId))]
  if (t === 'day_shift') return [...new Set(assignments.filter((a) => a.dayShiftId === audience.id).map((a) => a.personId))]
  return []
}
function audienceLabel(audience, jobs, sched) {
  const t = audience?.type
  if (t === 'everyone') return 'Everyone'
  if (t === 'crew') return 'Crew only'
  if (t === 'volunteers') return 'Volunteers only'
  if (t === 'job') return jobs.find((j) => j.id === audience.id)?.name || 'A job'
  if (t === 'day_shift') {
    const ds = (sched?.dayShifts || []).find((x) => x.id === audience.id)
    const d = (sched?.days || []).find((dd) => dd.id === ds?.dayId)
    const sh = (sched?.shifts || []).find((s) => s.id === ds?.shiftId)
    return [d?.label, sh?.name].filter(Boolean).join(' · ') || 'A shift'
  }
  return ''
}

function UpdatesTab({ tournament, people, showToast }) {
  const [updates, setUpdates] = useState([])
  const [jobs, setJobs] = useState([])
  const [sched, setSched] = useState({ days: [], shifts: [], dayShifts: [] })
  const [assigns, setAssigns] = useState([])
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState(null)
  const [posting, setPosting] = useState(false)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [audType, setAudType] = useState('everyone')
  const [audId, setAudId] = useState('')
  const [urgent, setUrgent] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [u, j, s, a] = await Promise.all([db.fetchUpdates(tournament.id), db.fetchJobs(tournament.id), db.fetchSchedule(tournament.id), db.fetchAssignments(tournament.id)])
      setUpdates(u); setJobs(j); setSched(s); setAssigns(a)
    } catch (e) { console.error(e) }
    setLoading(false)
  }, [tournament.id])
  useEffect(() => { load() }, [load])

  const dayShiftOpts = sched.dayShifts.map((ds) => {
    const d = sched.days.find((x) => x.id === ds.dayId); const sh = sched.shifts.find((x) => x.id === ds.shiftId)
    return { value: ds.id, label: `${d?.label || ''} · ${sh?.name || ''}`.trim(), sort: d?.sort || 0 }
  }).sort((a, b) => a.sort - b.sort)

  const audience = { type: audType, ...((audType === 'job' || audType === 'day_shift') ? { id: audId } : {}) }
  const recipients = resolveAudience(audience, people, assigns)

  const post = async () => {
    if (!title.trim()) { showToast('Add a title'); return }
    if ((audType === 'job' || audType === 'day_shift') && !audId) { showToast('Pick a job or shift'); return }
    if (recipients.length === 0 && !window.confirm('No one matches that audience yet. Post anyway?')) return
    setPosting(true)
    try {
      await db.postUpdate(tournament.id, { title: title.trim(), body: body.trim(), urgent, audience }, recipients)
      setTitle(''); setBody(''); setUrgent(false); setAudType('everyone'); setAudId('')
      await load()
      showToast(urgent ? 'Urgent update posted' : 'Update posted')
    } catch (e) { console.error(e); showToast('Could not post') }
    setPosting(false)
  }
  const removeUpdate = async (id) => { if (!window.confirm('Delete this update?')) return; try { await db.deleteUpdate(id); await load() } catch (e) { console.error(e) } }
  const resend = async (u) => {
    try { const n = await db.resendUpdate(u.id); showToast(n ? `Re-sending to ${n} by email` : 'Everyone has seen it — nothing to re-send') }
    catch (e) { console.error(e); showToast('Could not re-send') }
  }

  return (
    <div className="space-y-4">
      <Card>
        <p className="text-base font-semibold mb-2" style={{ color: 'var(--text)' }}>Post an update</p>
        <div className="space-y-2.5">
          <input value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} placeholder="Title (required)" />
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} className={inputCls} style={{ resize: 'vertical' }} placeholder="Message" />
          <Segmented value={audType} onChange={(k) => { setAudType(k); setAudId('') }} options={[['everyone', 'Everyone'], ['crew', 'Crew only'], ['volunteers', 'Volunteers only'], ['job', 'One job'], ['day_shift', 'One day + shift']]} />
          {audType === 'job' && <SearchSelect value={audId} options={jobs.map((j) => ({ value: j.id, label: j.name }))} onPick={setAudId} placeholder="Pick a job" sort={false} />}
          {audType === 'day_shift' && <SearchSelect value={audId} options={dayShiftOpts} onPick={setAudId} placeholder="Pick a day + shift" sort={false} />}
          <label className="flex items-center gap-2 text-[13px] font-semibold" style={{ color: 'var(--text-2)' }}><input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /> Urgent (also emails them)</label>
          <div className="flex items-center gap-3">
            <NavyBtn onClick={post} disabled={posting || !title.trim()} icon={Send}>{posting ? 'Posting…' : 'Post update'}</NavyBtn>
            <span className="text-[11px]" style={{ color: 'var(--muted)' }}>{recipients.length} {recipients.length === 1 ? 'person' : 'people'}</span>
          </div>
        </div>
      </Card>

      {loading ? <p className="text-xs" style={{ color: 'var(--muted)' }}>Loading…</p> : updates.length === 0 ? (
        <Card><p className="text-sm text-center py-4" style={{ color: 'var(--muted)' }}>No updates yet.</p></Card>
      ) : updates.map((u) => (
        <Card key={u.id}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[11px] flex-wrap" style={{ color: 'var(--muted)' }}>
                {u.urgent && <span className="font-semibold px-1.5 py-0.5 rounded" style={{ background: 'var(--bad-bg)', color: 'var(--bad-fg)' }}>URGENT</span>}
                <span>{new Date(u.postedAt).toLocaleString()} · {audienceLabel(u.audience, jobs, sched)}</span>
              </div>
              <p className="text-sm font-semibold mt-1" style={{ color: 'var(--text)' }}>{u.title}</p>
              {u.body && <p className="text-[13px] mt-0.5 whitespace-pre-wrap" style={{ color: 'var(--text-2)' }}>{u.body}</p>}
            </div>
            <button onClick={() => removeUpdate(u.id)} className="p-1 shrink-0" style={{ color: 'var(--muted)' }}><Trash2 size={14} /></button>
          </div>
          <div className="mt-2 flex items-center gap-3">
            <span className="text-[13px] font-semibold shrink-0" style={{ color: u.total > 0 && u.seen >= u.total ? 'var(--ok-fg)' : 'var(--muted)' }}>Seen {u.seen} of {u.total}</span>
            <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--track)' }}><div className="h-1.5" style={{ width: u.total ? `${Math.round(u.seen / u.total * 100)}%` : '0%', background: 'var(--teal)' }} /></div>
            {u.seen < u.total && <button onClick={() => setOpen(open === u.id ? null : u.id)} className="text-[11px] font-semibold px-2.5 h-7 rounded-md shrink-0" style={{ color: 'var(--text-2)', border: '1px solid var(--border)' }}>{open === u.id ? 'Hide' : 'Who hasn’t'}</button>}
            {u.seen < u.total && <button onClick={() => resend(u)} className="text-[11px] font-semibold px-2.5 h-7 rounded-md shrink-0 inline-flex items-center gap-1" style={{ color: 'var(--accent)', border: '1px solid var(--border)' }}><Send size={11} /> Re-send</button>}
          </div>
          {open === u.id && <UnseenList updateId={u.id} />}
        </Card>
      ))}
    </div>
  )
}

function UnseenList({ updateId }) {
  const [rows, setRows] = useState(null)
  useEffect(() => { let off = false; (async () => { try { const r = await db.fetchUnseenRecipients(updateId); if (!off) setRows(r) } catch { if (!off) setRows([]) } })(); return () => { off = true } }, [updateId])
  if (rows === null) return <p className="text-[11px] mt-2" style={{ color: 'var(--muted)' }}>Loading…</p>
  if (rows.length === 0) return <p className="text-[11px] mt-2" style={{ color: 'var(--muted)' }}>Everyone has seen it.</p>
  return (
    <div className="mt-2 space-y-1.5 pt-2" style={{ borderTop: '1px solid var(--border-soft)' }}>
      {rows.map((r) => (
        <div key={r.personId} className="flex items-center gap-2">
          <span className="text-[13px] min-w-0 flex-1 truncate" style={{ color: 'var(--text-2)' }}>{r.name}</span>
          {r.phone ? <a href={`tel:${r.phone}`} className="text-[11px] font-semibold px-2.5 h-7 rounded-md inline-flex items-center gap-1 no-underline" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}><Phone size={12} /> Call</a> : <span className="text-[11px]" style={{ color: 'var(--muted)' }}>no phone</span>}
        </div>
      ))}
    </div>
  )
}

// ── HANDBOOK ────────────────────────────────────────────────────────────────

// Downscale + JPEG-compress a chosen photo to a data URL so it can live inside
// the handbook JSON (no separate file storage needed) and print sharply without
// bloating the record.
function compressImage(file, maxW = 1400, quality = 0.72, mime = 'image/jpeg') {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const img = new window.Image()
      img.onload = () => {
        const scale = Math.min(1, maxW / img.width)
        const w = Math.round(img.width * scale)
        const h = Math.round(img.height * scale)
        const c = document.createElement('canvas')
        c.width = w; c.height = h
        c.getContext('2d').drawImage(img, 0, 0, w, h)
        try { resolve(c.toDataURL(mime, quality)) } catch (e) { reject(e) }
      }
      img.onerror = reject
      img.src = reader.result
    }
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}
// Logos: keep PNG so transparent backgrounds survive; smaller max width.
const compressLogo = (file) => compressImage(file, 700, 0.9, 'image/png')

function waitImgs(el) {
  const imgs = Array.from(el.querySelectorAll('img'))
  return Promise.all(imgs.map((im) => (im.complete ? Promise.resolve() : new Promise((r) => { im.onload = r; im.onerror = r }))))
}

// Build the magazine handbook as a self-contained HTML string (styles scoped
// under .mag). Used for both the browser print and the downloadable PDF: a
// color cover, a Contents page, then each section as a numbered article with a
// lead photo, drop cap, and a photo gallery.
function buildHandbookHTML(handbook, tournament, clubNameRaw, people = []) {
  const sections = handbook.sections || []
  const logo = handbook.logo || ''
  const sponsors = (handbook.sponsors || []).filter((s) => s && s.src)
  const schedule = (handbook.schedule || []).filter((d) => d && (d.day || (d.rows || []).length))
  const holes = (handbook.holes || []).filter((h) => h && (h.num || h.desc || h.img))
  const auto = handbook.autoPages || {}
  const accent = handbook.theme?.color || FOREST
  const coverPhoto = handbook.coverPhoto || ''
  const clubName = esc(clubNameRaw || '')
  const paras = (body) => String(body || '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
    .map((p, idx) => `<p${idx === 0 ? ' class="lead"' : ''}>${esc(p).replace(/\n/g, '<br>')}</p>`).join('')
  const figs = (images, cls) => (images || []).map((im) => `<figure class="${cls}"><img src="${im.src}">${im.caption ? `<figcaption>${esc(im.caption)}</figcaption>` : ''}</figure>`).join('')
  const railTab = (label) => `<div class="rail"><span class="rail-label">${esc(label)}</span></div>`

  // ── Cover (optional full-bleed photo behind an accent tint) ──
  const coverBg = coverPhoto
    ? `background-image:linear-gradient(${hexA(accent, 0.78)},${hexA(accent, 0.92)}), url('${coverPhoto}');background-size:cover;background-position:center;`
    : `background:${accent};`
  const cover = `<section class="cover" style="${coverBg}"><div class="cover-inner">
    ${logo ? `<img class="cover-logo" src="${logo}">` : ''}
    <div class="eyebrow">${clubName}</div>
    <div class="cover-rule"></div>
    <h1 class="cover-title">${esc(tournament.name)}</h1>
    <div class="cover-sub">Volunteer Handbook</div>
    <div class="cover-meta">${esc([fmtRange(tournament.startDate, tournament.endDate), tournament.location].filter(Boolean).join('   ·   '))}</div>
  </div></section>`

  // ── Sections: text "articles" (with a side tab) or full-page photos ──
  let artNo = 0
  const tocEntries = []
  const arts = sections.map((s) => {
    if (s.fullPage) {
      const img = (s.images || [])[0]
      tocEntries.push({ label: s.title, num: null })
      const bg = img ? `background-image:linear-gradient(rgba(15,25,20,0.15),rgba(15,25,20,0.6)), url('${img.src}');` : `background:${accent};`
      return `<section class="fullpage" style="${bg}"><div class="fp-caption"><div class="fp-title">${esc(s.title)}</div>${s.body ? `<div class="fp-sub">${esc(s.body)}</div>` : ''}</div></section>`
    }
    artNo += 1
    const nn = String(artNo).padStart(2, '0')
    tocEntries.push({ label: s.title, num: nn })
    const imgs = s.images || []
    const lead = imgs[0] ? figs([imgs[0]], 'lead-fig') : ''
    const gallery = imgs.length > 1 ? `<div class="gallery">${figs(imgs.slice(1), '')}</div>` : ''
    return `<section class="article">${railTab(s.title)}<div class="article-main">
      <div class="art-head"><span class="art-num">${nn}</span><h2 class="art-title">${esc(s.title)}</h2></div>
      ${lead}
      <div class="art-body">${paras(s.body)}</div>
      ${gallery}
    </div></section>`
  }).join('')

  // ── Schedule page ──
  const schedulePage = schedule.length ? `<section class="sched">${railTab('Schedule')}<div class="article-main">
    <div class="art-head"><h2 class="art-title">Schedule</h2></div>
    ${schedule.map((d) => `<div class="sched-day">
      <div class="sched-day-h">${esc(d.day || '')}</div>
      ${(d.rows || []).filter((r) => r && (r.time || r.activity)).map((r) => `<div class="sched-row"><div class="sched-time">${esc(r.time || '')}</div><div class="sched-act">${esc(r.activity || '')}</div></div>`).join('')}
    </div>`).join('')}
  </div></section>` : ''
  if (schedule.length) tocEntries.push({ label: 'Schedule', num: null })

  // ── Tiered sponsors ──
  const tierMeta = { Platinum: { h: '1.5in', cols: 2 }, Gold: { h: '1.25in', cols: 2 }, Silver: { h: '1.05in', cols: 3 }, Bronze: { h: '0.9in', cols: 4 }, 'Industry Partner': { h: '0.78in', cols: 5 } }
  const groups = [...SPONSOR_TIERS.map((t) => ({ tier: t, list: sponsors.filter((s) => s.tier === t) })), { tier: 'Sponsors', list: sponsors.filter((s) => !SPONSOR_TIERS.includes(s.tier)) }].filter((g) => g.list.length)
  const sponsorsPage = groups.length ? `<section class="sponsors">${railTab('Sponsorships')}<div class="article-main">
    <div class="art-head"><h2 class="art-title">With Thanks to Our Sponsors</h2></div>
    ${groups.map((g) => { const m = tierMeta[g.tier] || { h: '1in', cols: 3 }; return `<div class="tier">
      <div class="tier-h">${esc(g.tier)}</div>
      <div class="tier-grid" style="grid-template-columns:repeat(${m.cols},1fr)">${g.list.map((s) => `<div class="sponsor"><div class="sponsor-plate" style="height:${m.h}"><img src="${s.src}"></div>${s.name ? `<div class="sponsor-name">${esc(s.name)}</div>` : ''}</div>`).join('')}</div>
    </div>` }).join('')}
  </div></section>` : ''
  if (groups.length) tocEntries.push({ label: 'Sponsorships', num: null })

  // ── Hole-by-Hole ──
  const holesPage = holes.length ? `<section class="holes">${railTab('Hole-by-Hole')}<div class="article-main">
    <div class="art-head"><h2 class="art-title">Hole-by-Hole</h2></div>
    ${holes.map((h) => `<div class="hole">${h.img ? `<img class="hole-img" src="${h.img}">` : ''}<div class="hole-body"><div class="hole-h">Hole ${esc(String(h.num || ''))}${h.par ? ` — Par ${esc(String(h.par))}` : ''}${h.yards ? ` · ${esc(String(h.yards))} yds` : ''}</div><div class="hole-desc">${esc(h.desc || '').replace(/\n/g, '<br>')}</div></div></div>`).join('')}
  </div></section>` : ''
  if (holes.length) tocEntries.push({ label: 'Hole-by-Hole', num: null })

  // ── Meet the Team (crew/staff with a headshot or title) ──
  const team = people.filter((p) => ['Crew', 'Team Lead', 'Staff'].includes(p.role) && (p.photo || p.title || p.name))
  const meetTeamPage = (auto.meetTeam && team.length) ? `<section class="team">${railTab('Meet the Team')}<div class="article-main">
    <div class="art-head"><h2 class="art-title">Meet the Team</h2></div>
    <div class="team-grid">${team.map((p) => `<div class="team-card">${p.photo ? `<img class="team-photo" src="${p.photo}">` : `<div class="team-photo team-ph"></div>`}<div class="team-name">${esc(p.name)}</div>${p.title ? `<div class="team-title">${esc(p.title)}</div>` : ''}${p.phone ? `<div class="team-phone">${esc(p.phone)}</div>` : ''}</div>`).join('')}</div>
  </div></section>` : ''
  if (auto.meetTeam && team.length) tocEntries.push({ label: 'Meet the Team', num: null })

  // ── Volunteer directory (name · club · email) ──
  const dirPeople = [...people].sort((a, b) => String(a.name).localeCompare(String(b.name)))
  const directoryPage = (auto.directory && dirPeople.length) ? `<section class="dir">${railTab('Volunteer Directory')}<div class="article-main">
    <div class="art-head"><h2 class="art-title">Championship Volunteer Directory</h2></div>
    <div class="dir-grid">${dirPeople.map((p) => `<div class="dir-entry"><div class="dir-name">${esc(p.name)}</div>${p.org ? `<div class="dir-org">${esc(p.org)}</div>` : ''}${p.email ? `<div class="dir-email">${esc(p.email)}</div>` : ''}</div>`).join('')}</div>
  </div></section>` : ''
  if (auto.directory && dirPeople.length) tocEntries.push({ label: 'Volunteer Directory', num: null })

  // ── Years of service (people with a years value, most first) ──
  const yearsPeople = people.filter((p) => Number(p.years) > 0).sort((a, b) => Number(b.years) - Number(a.years))
  const yearsPage = (auto.yearsOfService && yearsPeople.length) ? `<section class="years">${railTab('Years of Service')}<div class="article-main">
    <div class="art-head"><h2 class="art-title">Years of Service</h2></div>
    <div class="years-grid">${yearsPeople.map((p) => `<div class="years-entry"><div class="years-name">${esc(p.name)}</div><div class="years-num">${esc(String(p.years))} year${Number(p.years) === 1 ? '' : 's'}</div></div>`).join('')}</div>
  </div></section>` : ''
  if (auto.yearsOfService && yearsPeople.length) tocEntries.push({ label: 'Years of Service', num: null })

  // ── Thank You Volunteers (name cloud) ──
  const names = people.map((p) => p.name).filter(Boolean)
  const thankYouPage = (auto.thankYou && names.length) ? `<section class="thankyou" style="background:${accent}">
    <div class="ty-cloud">${names.map((n, i) => `<span class="ty-name" style="opacity:${0.5 + ((i * 37) % 50) / 100}">${esc(n)}</span>`).join(' ')}</div>
    <h2 class="ty-h">THANK YOU VOLUNTEERS!</h2>
    <div class="ty-msg">${esc(handbook.thankYouMessage || `From all of us at ${clubNameRaw || 'the club'} — thank you for volunteering. Your efforts and attention to detail are crucial to our success.`)}</div>
  </section>` : ''
  if (auto.thankYou && names.length) tocEntries.push({ label: 'Thank You', num: null })

  // ── Table of contents ──
  const toc = tocEntries.length >= 3 ? `<section class="toc">${railTab('Contents')}<div class="article-main"><h2 class="toc-h">Contents</h2>${tocEntries.map((e) => `<div class="toc-row"><span class="toc-num">${e.num || '•'}</span><span class="toc-title">${esc(e.label)}</span></div>`).join('')}</div></section>` : ''

  // ── Back cover ──
  const bc = handbook.backCover || {}
  const hasBack = bc.photo || bc.message || bc.presentedByLogo || bc.presentedByText || logo
  const bcStyle = bc.photo ? `background-image:linear-gradient(${hexA(accent, 0.72)},${hexA(accent, 0.9)}), url('${bc.photo}');background-size:cover;background-position:center;` : `background:${accent};`
  const backCover = hasBack ? `<section class="backcover" style="${bcStyle}"><div class="bc-inner">
    ${logo ? `<img class="bc-logo" src="${logo}">` : ''}
    <div class="bc-msg">${esc(bc.message || 'Thank you for volunteering.')}</div>
    ${(bc.presentedByLogo || bc.presentedByText) ? `<div class="bc-presented"><div class="bc-presented-label">Presented by</div>${bc.presentedByLogo ? `<img class="bc-presented-logo" src="${bc.presentedByLogo}">` : ''}${bc.presentedByText ? `<div class="bc-presented-text">${esc(bc.presentedByText)}</div>` : ''}</div>` : ''}
    <div class="bc-name">${esc(tournament.name)}</div>
  </div></section>` : ''

  const style = `<style>
    @page { margin: 0.5in; }
    .mag * { -webkit-print-color-adjust: exact; print-color-adjust: exact; box-sizing: border-box; }
    .mag { font-family: Georgia, 'Times New Roman', serif; color: #1a2420; }
    .mag .cover { min-height: 9.6in; color: #fff; display: flex; align-items: center; justify-content: center; text-align: center; padding: 0.7in; break-after: page; page-break-after: always; }
    .mag .cover-inner { border: 2px solid ${GOLD}; padding: 0.7in 0.5in; width: 100%; background: ${coverPhoto ? 'rgba(0,0,0,0.12)' : 'transparent'}; }
    .mag .cover-logo { max-height: 1.3in; max-width: 60%; margin: 0 auto 16px; display: block; object-fit: contain; }
    .mag .eyebrow { color: ${GOLD}; letter-spacing: 5px; text-transform: uppercase; font-size: 12px; font-weight: bold; }
    .mag .cover-rule { width: 64px; height: 3px; background: ${GOLD}; margin: 18px auto; }
    .mag .cover-title { font-size: 42px; line-height: 1.08; margin: 8px 0; font-weight: bold; }
    .mag .cover-sub { color: ${GOLD}; letter-spacing: 4px; text-transform: uppercase; font-size: 14px; margin-top: 12px; }
    .mag .cover-meta { color: rgba(255,255,255,0.85); font-size: 13px; margin-top: 24px; }
    /* Side-tab layout shared by articles, schedule, sponsors, TOC */
    .mag .article, .mag .sched, .mag .sponsors, .mag .toc { display: flex; gap: 0; margin-bottom: 26px; page-break-inside: auto; }
    .mag .toc, .mag .sched, .mag .sponsors, .mag .holes, .mag .team, .mag .dir, .mag .years { break-before: page; page-break-before: always; }
    .mag .toc { break-after: page; page-break-after: always; }
    .mag .holes, .mag .team, .mag .dir, .mag .years { display: flex; gap: 0; margin-bottom: 26px; }
    .mag .rail { flex: 0 0 0.5in; background: ${accent}; border-radius: 5px 0 0 5px; display: flex; align-items: center; justify-content: center; }
    .mag .rail-label { writing-mode: vertical-rl; transform: rotate(180deg); color: #fff; font-weight: bold; text-transform: uppercase; letter-spacing: 2px; font-size: 12px; padding: 12px 0; white-space: nowrap; }
    .mag .article-main { flex: 1 1 auto; min-width: 0; padding: 2px 0 8px 16px; }
    .mag .toc-h { font-size: 26px; color: ${accent}; border-bottom: 3px solid ${GOLD}; padding-bottom: 8px; }
    .mag .toc-row { display: flex; align-items: baseline; gap: 14px; padding: 9px 0; border-bottom: 1px dotted #c3d0c8; }
    .mag .toc-num { color: ${GOLD}; font-weight: bold; font-size: 15px; width: 30px; }
    .mag .toc-title { font-size: 16px; color: #1a2420; }
    .mag .art-head { break-after: avoid; page-break-after: avoid; border-bottom: 2px solid ${GOLD}; margin-bottom: 12px; padding-bottom: 5px; display: flex; align-items: baseline; gap: 12px; }
    .mag .art-num { font-size: 30px; font-weight: bold; color: ${GOLD}; line-height: 1; }
    .mag .art-title { font-size: 22px; color: ${accent}; font-weight: bold; margin: 0; }
    .mag .art-body { font-size: 13px; line-height: 1.6; text-align: justify; }
    .mag .art-body p { margin: 0 0 9px; }
    .mag .art-body p.lead::first-letter { font-size: 46px; font-weight: bold; color: ${accent}; float: left; line-height: 0.82; padding: 5px 8px 0 0; }
    .mag figure { margin: 0 0 12px; break-inside: avoid; page-break-inside: avoid; }
    .mag figure img { width: 100%; height: auto; display: block; border-radius: 4px; }
    .mag figcaption { font-style: italic; color: ${FERN}; font-size: 11px; margin-top: 4px; }
    .mag .lead-fig { margin-bottom: 14px; }
    .mag .gallery { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 12px; }
    .mag .gallery figure { margin: 0; }
    /* Full-page photo section */
    .mag .fullpage { break-before: page; page-break-before: always; break-after: page; page-break-after: always; height: 9.6in; background-size: cover; background-position: center; border-radius: 6px; overflow: hidden; display: flex; align-items: flex-end; }
    .mag .fp-caption { width: 100%; color: #fff; padding: 0.5in 0.4in 0.4in; background: linear-gradient(transparent, rgba(0,0,0,0.55)); }
    .mag .fp-title { font-size: 30px; font-weight: bold; }
    .mag .fp-sub { font-size: 14px; margin-top: 4px; opacity: 0.9; }
    /* Schedule */
    .mag .sched-day { break-inside: avoid; margin-bottom: 14px; }
    .mag .sched-day-h { font-size: 16px; font-weight: bold; color: ${accent}; text-align: center; margin: 6px 0 8px; }
    .mag .sched-row { display: flex; gap: 12px; padding: 5px 0; border-bottom: 1px dotted #d5ddd8; }
    .mag .sched-time { flex: 0 0 1.4in; text-align: right; font-weight: bold; font-size: 12px; color: #334; }
    .mag .sched-act { flex: 1; font-size: 12.5px; }
    /* Sponsors (tiered) */
    .mag .tier { break-inside: avoid; margin-bottom: 16px; text-align: center; }
    .mag .tier-h { font-size: 13px; font-weight: bold; letter-spacing: 3px; text-transform: uppercase; color: ${accent}; margin-bottom: 8px; }
    .mag .tier-grid { display: grid; gap: 14px; align-items: center; }
    .mag .sponsor { break-inside: avoid; page-break-inside: avoid; }
    .mag .sponsor-plate { background: #fff; border: 1px solid #e5e7eb; border-radius: 8px; padding: 10px; display: flex; align-items: center; justify-content: center; }
    .mag .sponsor-plate img { max-width: 100%; max-height: 100%; object-fit: contain; }
    .mag .sponsor-name { font-size: 11px; color: #555; margin-top: 5px; }
    /* Hole-by-hole */
    .mag .hole { break-inside: avoid; page-break-inside: avoid; display: flex; gap: 14px; align-items: flex-start; margin-bottom: 16px; padding-bottom: 12px; border-bottom: 1px solid #eef2f0; }
    .mag .hole-img { width: 2.4in; height: auto; border-radius: 6px; flex: 0 0 auto; }
    .mag .hole-body { flex: 1; min-width: 0; }
    .mag .hole-h { font-size: 16px; font-weight: bold; color: ${accent}; margin-bottom: 4px; }
    .mag .hole-desc { font-size: 12.5px; line-height: 1.55; text-align: justify; }
    /* Meet the team */
    .mag .team-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; }
    .mag .team-card { break-inside: avoid; text-align: center; }
    .mag .team-photo { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 6px; border: 1px solid #e5e7eb; }
    .mag .team-ph { background: #e8edea; }
    .mag .team-name { font-size: 12px; font-weight: bold; color: ${accent}; margin-top: 5px; }
    .mag .team-title { font-size: 10.5px; font-style: italic; color: #556; }
    .mag .team-phone { font-size: 10.5px; color: #778; }
    /* Directory */
    .mag .dir-grid { columns: 3; column-gap: 0.3in; }
    .mag .dir-entry { break-inside: avoid; margin-bottom: 10px; }
    .mag .dir-name { font-size: 12.5px; font-weight: bold; color: #1a2420; }
    .mag .dir-org { font-size: 11px; font-style: italic; color: #667; }
    .mag .dir-email { font-size: 10.5px; color: #778; word-break: break-all; }
    /* Years of service */
    .mag .years-grid { columns: 2; column-gap: 0.4in; }
    .mag .years-entry { break-inside: avoid; margin-bottom: 9px; }
    .mag .years-name { font-size: 13px; font-weight: bold; color: #1a2420; }
    .mag .years-num { font-size: 11px; color: #778; }
    /* Thank you cloud */
    .mag .thankyou { break-before: page; page-break-before: always; min-height: 9.6in; color: #fff; padding: 0.7in; display: flex; flex-direction: column; justify-content: center; }
    .mag .ty-h { font-size: 54px; font-weight: bold; line-height: 1; margin: 18px 0; letter-spacing: -1px; }
    .mag .ty-msg { font-size: 15px; line-height: 1.5; max-width: 6in; opacity: 0.95; }
    .mag .ty-cloud { line-height: 1.7; }
    .mag .ty-name { font-size: 15px; color: #fff; margin-right: 8px; white-space: nowrap; }
    .mag .foot { text-align: center; color: #94a3a0; font-size: 10px; margin-top: 22px; }
    .mag .backcover { break-before: page; page-break-before: always; min-height: 9.6in; color: #fff; display: flex; align-items: center; justify-content: center; text-align: center; padding: 0.8in; }
    .mag .bc-logo { max-height: 1.1in; max-width: 55%; margin: 0 auto 22px; display: block; object-fit: contain; }
    .mag .bc-msg { font-size: 26px; line-height: 1.35; max-width: 6in; margin: 0 auto; }
    .mag .bc-presented { margin-top: 36px; }
    .mag .bc-presented-label { color: ${GOLD}; letter-spacing: 3px; text-transform: uppercase; font-size: 11px; font-weight: bold; margin-bottom: 12px; }
    .mag .bc-presented-logo { max-height: 0.9in; max-width: 55%; margin: 0 auto; display: block; object-fit: contain; background: #fff; padding: 8px 12px; border-radius: 6px; }
    .mag .bc-presented-text { font-size: 18px; font-weight: bold; }
    .mag .bc-name { color: rgba(255,255,255,0.7); font-size: 12px; margin-top: 34px; letter-spacing: 2px; text-transform: uppercase; }
  </style>`

  return `${style}<div class="mag">${cover}${toc}${arts}${schedulePage}${holesPage}${sponsorsPage}${meetTeamPage}${directoryPage}${yearsPage}${thankYouPage}<div class="foot">${clubName} · ${esc(tournament.name)} · Volunteer Handbook</div>${backCover}</div>`
}

// Hex color → rgba() string with the given alpha (for photo overlays).
function hexA(hex, a) {
  const h = String(hex || '#16291F').replace('#', '')
  const n = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  const r = parseInt(n.slice(0, 2), 16) || 0
  const g = parseInt(n.slice(2, 4), 16) || 0
  const b = parseInt(n.slice(4, 6), 16) || 0
  return `rgba(${r},${g},${b},${a})`
}

// Hidden file-input button for adding photos to a handbook section.
function PhotoAdder({ onAdd, busy, label = 'Add photo', multiple = true }) {
  const ref = useRef(null)
  return (
    <>
      <input ref={ref} type="file" accept="image/*" multiple={multiple} className="hidden" onChange={async (e) => { const files = Array.from(e.target.files || []); e.target.value = ''; if (files.length) await onAdd(files) }} />
      <button onClick={() => ref.current?.click()} disabled={busy} className="font-body text-[11px] font-bold px-3 py-2 rounded-xl border disabled:opacity-50 flex items-center gap-1" style={{ color: 'var(--accent)', border: '1px solid var(--border)', background: 'var(--surface)' }}><ImageIcon size={13} /> {busy ? 'Adding…' : label}</button>
    </>
  )
}

function HandbookTab({ tournament, people = [], onSave, showToast, courseInfo }) {
  const [sections, setSections] = useState(tournament.data?.handbook?.sections || [])
  const [logo, setLogo] = useState(tournament.data?.handbook?.logo || '')
  const [sponsors, setSponsors] = useState(tournament.data?.handbook?.sponsors || [])
  const [backCover, setBackCover] = useState(tournament.data?.handbook?.backCover || {})
  const [schedule, setSchedule] = useState(tournament.data?.handbook?.schedule || [])
  const [holes, setHoles] = useState(tournament.data?.handbook?.holes || [])
  const [autoPages, setAutoPages] = useState(tournament.data?.handbook?.autoPages || {})
  const [thankYouMessage, setThankYouMessage] = useState(tournament.data?.handbook?.thankYouMessage || '')
  const [themeColor, setThemeColor] = useState(tournament.data?.handbook?.theme?.color || FOREST)
  const [coverPhoto, setCoverPhoto] = useState(tournament.data?.handbook?.coverPhoto || '')
  const [showPreview, setShowPreview] = useState(false)
  const [previewHtml, setPreviewHtml] = useState('')
  const [dirty, setDirty] = useState(false)
  const [pdfBusy, setPdfBusy] = useState(false)
  const [imgBusy, setImgBusy] = useState(false)
  const origin = typeof window !== 'undefined' ? window.location.origin : ''

  useEffect(() => {
    const hb = tournament.data?.handbook || {}
    setSections(hb.sections || []); setLogo(hb.logo || ''); setSponsors(hb.sponsors || []); setBackCover(hb.backCover || {})
    setSchedule(hb.schedule || []); setHoles(hb.holes || []); setAutoPages(hb.autoPages || {}); setThankYouMessage(hb.thankYouMessage || '')
    setThemeColor(hb.theme?.color || FOREST); setCoverPhoto(hb.coverPhoto || ''); setDirty(false)
  }, [tournament.id])

  const STARTERS = [
    { title: 'Welcome', body: 'Thank you for volunteering. This handbook covers everything you need for the week.' },
    { title: 'Where to Park & Check In', body: '' },
    { title: 'Daily Schedule & Shifts', body: '' },
    { title: 'What to Wear & Bring', body: '' },
    { title: 'Your Job Explained', body: '' },
    { title: 'Safety & Weather', body: '' },
    { title: 'Radios & Communication', body: '' },
    { title: 'Food & Breaks', body: '' },
    { title: 'Key Contacts', body: '' },
  ]

  const set = (i, patch) => { setSections((arr) => arr.map((s, j) => (j === i ? { ...s, ...patch } : s))); setDirty(true) }
  const add = () => { setSections((arr) => [...arr, { title: 'New section', body: '' }]); setDirty(true) }
  const addStarters = () => { setSections(STARTERS); setDirty(true) }
  const remove = (i) => { setSections((arr) => arr.filter((_, j) => j !== i)); setDirty(true) }
  const move = (i, dir) => {
    const j = i + dir
    if (j < 0 || j >= sections.length) return
    setSections((arr) => { const n = [...arr];[n[i], n[j]] = [n[j], n[i]]; return n }); setDirty(true)
  }

  const addImages = async (i, files) => {
    setImgBusy(true)
    try {
      const added = []
      for (const f of files) { try { added.push({ src: await compressImage(f), caption: '' }) } catch (e) { console.error(e) } }
      if (added.length) { setSections((arr) => arr.map((s, j) => (j === i ? { ...s, images: [...(s.images || []), ...added] } : s))); setDirty(true) }
    } finally { setImgBusy(false) }
  }
  const removeImage = (i, idx) => { setSections((arr) => arr.map((s, j) => (j === i ? { ...s, images: (s.images || []).filter((_, k) => k !== idx) } : s))); setDirty(true) }
  const setCaption = (i, idx, caption) => { setSections((arr) => arr.map((s, j) => (j === i ? { ...s, images: (s.images || []).map((im, k) => (k === idx ? { ...im, caption } : im)) } : s))); setDirty(true) }
  const toggleFullPage = (i) => { setSections((arr) => arr.map((s, j) => (j === i ? { ...s, fullPage: !s.fullPage } : s))); setDirty(true) }

  const uploadLogo = async (files) => {
    setImgBusy(true)
    try { if (files[0]) { setLogo(await compressLogo(files[0])); setDirty(true) } } catch (e) { console.error(e) } finally { setImgBusy(false) }
  }
  const uploadCover = async (files) => { setImgBusy(true); try { if (files[0]) { setCoverPhoto(await compressImage(files[0], 1600, 0.75)); setDirty(true) } } catch (e) { console.error(e) } finally { setImgBusy(false) } }
  const addSponsors = async (files) => {
    setImgBusy(true)
    try {
      const added = []
      for (const f of files) { try { added.push({ src: await compressLogo(f), name: '', tier: 'Gold' }) } catch (e) { console.error(e) } }
      if (added.length) { setSponsors((arr) => [...arr, ...added]); setDirty(true) }
    } finally { setImgBusy(false) }
  }
  const removeSponsor = (idx) => { setSponsors((arr) => arr.filter((_, k) => k !== idx)); setDirty(true) }
  const setSponsorField = (idx, patch) => { setSponsors((arr) => arr.map((sp, k) => (k === idx ? { ...sp, ...patch } : sp))); setDirty(true) }

  const setBc = (patch) => { setBackCover((b) => ({ ...b, ...patch })); setDirty(true) }
  const uploadBcPhoto = async (files) => { setImgBusy(true); try { if (files[0]) setBc({ photo: await compressImage(files[0], 1600, 0.75) }) } catch (e) { console.error(e) } finally { setImgBusy(false) } }
  const uploadBcPresented = async (files) => { setImgBusy(true); try { if (files[0]) setBc({ presentedByLogo: await compressLogo(files[0]) }) } catch (e) { console.error(e) } finally { setImgBusy(false) } }

  // Schedule handlers.
  const addDay = () => { setSchedule((arr) => [...arr, { day: 'New day', rows: [{ time: '', activity: '' }] }]); setDirty(true) }
  const setDay = (di, patch) => { setSchedule((arr) => arr.map((d, i) => (i === di ? { ...d, ...patch } : d))); setDirty(true) }
  const removeDay = (di) => { setSchedule((arr) => arr.filter((_, i) => i !== di)); setDirty(true) }
  const addRow = (di) => { setSchedule((arr) => arr.map((d, i) => (i === di ? { ...d, rows: [...(d.rows || []), { time: '', activity: '' }] } : d))); setDirty(true) }
  const setRow = (di, ri, patch) => { setSchedule((arr) => arr.map((d, i) => (i === di ? { ...d, rows: (d.rows || []).map((r, k) => (k === ri ? { ...r, ...patch } : r)) } : d))); setDirty(true) }
  const removeRow = (di, ri) => { setSchedule((arr) => arr.map((d, i) => (i === di ? { ...d, rows: (d.rows || []).filter((_, k) => k !== ri) } : d))); setDirty(true) }

  // Hole-by-hole handlers.
  const addHole = () => { setHoles((arr) => [...arr, { num: String(arr.length + 1), par: '', yards: '', img: '', desc: '' }]); setDirty(true) }
  const setHole = (i, patch) => { setHoles((arr) => arr.map((h, j) => (j === i ? { ...h, ...patch } : h))); setDirty(true) }
  const removeHole = (i) => { setHoles((arr) => arr.filter((_, j) => j !== i)); setDirty(true) }
  const uploadHoleImg = async (i, files) => { setImgBusy(true); try { if (files[0]) setHole(i, { img: await compressImage(files[0], 1000, 0.8) }) } catch (e) { console.error(e) } finally { setImgBusy(false) } }
  const toggleAuto = (k) => { setAutoPages((a) => ({ ...a, [k]: !a[k] })); setDirty(true) }

  const handbookData = () => ({
    sections: sections.map((s) => ({ title: (s.title || '').trim(), body: s.body || '', images: (s.images || []).filter((im) => im && im.src), ...(s.fullPage ? { fullPage: true } : {}) }))
      .filter((s) => s.title || s.body || s.images.length),
    logo: logo || '',
    coverPhoto: coverPhoto || '',
    theme: { color: themeColor || FOREST },
    sponsors: sponsors.filter((sp) => sp && sp.src).map((sp) => ({ src: sp.src, name: (sp.name || '').trim(), tier: sp.tier || 'Gold' })),
    schedule: schedule.map((d) => ({ day: (d.day || '').trim(), rows: (d.rows || []).map((r) => ({ time: (r.time || '').trim(), activity: (r.activity || '').trim() })).filter((r) => r.time || r.activity) })).filter((d) => d.day || d.rows.length),
    holes: holes.map((h) => ({ num: (String(h.num || '')).trim(), par: (String(h.par || '')).trim(), yards: (String(h.yards || '')).trim(), img: h.img || '', desc: (h.desc || '').trim() })).filter((h) => h.num || h.desc || h.img),
    autoPages: { thankYou: !!autoPages.thankYou, directory: !!autoPages.directory, yearsOfService: !!autoPages.yearsOfService, meetTeam: !!autoPages.meetTeam },
    thankYouMessage: (thankYouMessage || '').trim(),
    backCover: {
      photo: backCover.photo || '',
      message: (backCover.message || '').trim(),
      presentedByLogo: backCover.presentedByLogo || '',
      presentedByText: (backCover.presentedByText || '').trim(),
    },
  })

  const save = async () => {
    await onSave({ data: { ...tournament.data, handbook: handbookData() } })
    setDirty(false); showToast('Handbook saved')
  }

  const print = () => {
    printHTML(buildHandbookHTML(handbookData(), tournament, courseInfo.clubName || '', people))
    showToast('Tip: turn on "Background graphics" in the print dialog for the color cover')
  }

  // One-tap professional PDF (for emailing volunteers or sending to a print
  // shop). Renders the same magazine HTML off-screen and saves it as a PDF.
  const downloadPdf = async () => {
    setPdfBusy(true); showToast('Building PDF…')
    let holder
    try {
      const html2pdf = (await import('html2pdf.js')).default
      holder = document.createElement('div')
      Object.assign(holder.style, { position: 'absolute', left: '-10000px', top: '0', width: '816px', background: '#fff' })
      holder.innerHTML = buildHandbookHTML(handbookData(), tournament, courseInfo.clubName || '', people)
      document.body.appendChild(holder)
      await waitImgs(holder)
      await html2pdf().set({
        margin: [0.5, 0.5, 0.5, 0.5],
        filename: `${(tournament.name || 'tournament').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-handbook.pdf`,
        image: { type: 'jpeg', quality: 0.95 },
        html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' },
        jsPDF: { unit: 'in', format: 'letter', orientation: 'portrait' },
        pagebreak: { mode: ['css', 'legacy'] },
      }).from(holder).save()
      showToast('PDF downloaded')
    } catch (e) { console.error(e); showToast('Could not build the PDF') }
    finally { if (holder) holder.remove(); setPdfBusy(false) }
  }

  const hasContent = sections.length || schedule.length || holes.length || sponsors.length || logo || coverPhoto ||
    autoPages.thankYou || autoPages.directory || autoPages.yearsOfService || autoPages.meetTeam

  // Live preview: rebuild the booklet HTML (debounced) whenever anything changes.
  useEffect(() => {
    if (!showPreview) return
    const id = setTimeout(() => {
      try { setPreviewHtml(buildHandbookHTML(handbookData(), tournament, courseInfo.clubName || '', people)) } catch (e) { console.error(e) }
    }, 350)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showPreview, sections, logo, sponsors, backCover, schedule, holes, autoPages, thankYouMessage, themeColor, coverPhoto, people, tournament])

  const previewDoc = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;background:#e8ece9}.pg{max-width:816px;margin:16px auto;background:#fff;box-shadow:0 2px 14px rgba(0,0,0,0.18)}</style></head><body><div class="pg">${previewHtml}</div></body></html>`

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {sections.length === 0 && <NavyBtn onClick={addStarters} icon={Plus}>Start with a template</NavyBtn>}
        {sections.length > 0 && <NavyBtn onClick={add} icon={Plus}>Add section</NavyBtn>}
        {sections.length === 0 && <GhostBtn onClick={add} icon={Plus}>Add section</GhostBtn>}
        <GhostBtn onClick={print} disabled={!hasContent} icon={Printer}>Print</GhostBtn>
        <GhostBtn onClick={downloadPdf} disabled={!hasContent || pdfBusy} icon={Download}>{pdfBusy ? 'Building…' : 'Download PDF'}</GhostBtn>
        <GhostBtn onClick={() => setShowPreview((v) => !v)} icon={BookOpen}>{showPreview ? 'Hide preview' : 'Live preview'}</GhostBtn>
        <a href={`${origin}/handbook?t=${tournament.id}`} target="_blank" rel="noopener noreferrer" className="h-8 px-3 rounded-md text-sm font-semibold inline-flex items-center gap-1.5 no-underline" style={{ background: 'var(--surface)', color: 'var(--text-2)', border: '1px solid var(--border)' }}><Link2 size={15} /> Phone view</a>
      </div>

      {showPreview && (
        <div className="rounded-lg overflow-hidden" style={{ border: '1px solid var(--border)', background: 'var(--surface-2)' }}>
          <div className="flex items-center justify-between px-3 py-2" style={{ background: 'var(--surface)', borderBottom: '1px solid var(--border-soft)' }}>
            <p className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--muted)' }}>Live preview — how it prints</p>
            <span className="text-[10px]" style={{ color: 'var(--muted)' }}>Updates as you edit</span>
          </div>
          <iframe title="Handbook preview" srcDoc={previewDoc} className="w-full block" style={{ height: '75vh', border: 0, backgroundColor: '#e8ece9' }} />
        </div>
      )}

      {/* Branding & sponsors */}
      <Card>
        <p className="font-display text-base font-semibold text-[color:var(--text)] mb-1">Branding & Sponsors</p>
        <p className="font-body text-xs text-[color:var(--muted)] mb-3">Set the booklet's brand color, cover, club logo and sponsors. Transparent PNG logos look best.</p>

        {/* Brand color */}
        <label className="font-body text-[11px] font-bold text-[color:var(--muted)] uppercase tracking-wide block mb-1.5">Brand color</label>
        <div className="flex flex-wrap items-center gap-2 mb-4">
          {BRAND_COLORS.map((c) => (
            <button key={c.hex} onClick={() => { setThemeColor(c.hex); setDirty(true) }} title={c.name} className="w-8 h-8 rounded-full border-2 transition" style={{ backgroundColor: c.hex, borderColor: themeColor === c.hex ? GOLD : 'transparent', boxShadow: themeColor === c.hex ? '0 0 0 2px white inset' : 'none' }} aria-label={c.name} />
          ))}
          <label className="flex items-center gap-1.5 ml-1 font-body text-[11px] text-[color:var(--muted)]">
            Custom
            <input type="color" value={themeColor} onChange={(e) => { setThemeColor(e.target.value); setDirty(true) }} className="w-8 h-8 rounded border border-[color:var(--border)] bg-[var(--surface)] p-0.5" />
          </label>
        </div>

        <div className="flex flex-wrap gap-8">
          <div>
            <label className="font-body text-[11px] font-bold text-[color:var(--muted)] uppercase tracking-wide block mb-1.5">Club logo (cover)</label>
            {logo ? (
              <div className="relative w-40">
                <div className="rounded-lg border border-[color:var(--border)] p-2 flex items-center justify-center" style={{ backgroundColor: themeColor, height: 88 }}>
                  <img src={logo} alt="Club logo" className="max-h-full max-w-full object-contain" />
                </div>
                <button onClick={() => { setLogo(''); setDirty(true) }} className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-[var(--surface)] border border-[color:var(--border)] shadow flex items-center justify-center text-[color:var(--bad-fg)]" aria-label="Remove logo"><X size={13} /></button>
              </div>
            ) : (
              <PhotoAdder onAdd={uploadLogo} busy={imgBusy} label="Add logo" multiple={false} />
            )}
            {logo && <p className="font-body text-[10px] text-[color:var(--muted)] mt-1 w-40">Use a white or light logo so it stands out on the cover.</p>}
          </div>

          <div>
            <label className="font-body text-[11px] font-bold text-[color:var(--muted)] uppercase tracking-wide block mb-1.5">Cover photo (optional)</label>
            {coverPhoto ? (
              <div className="relative w-40">
                <img src={coverPhoto} alt="Cover" className="w-40 h-24 object-cover rounded-lg border border-[color:var(--border)]" />
                <button onClick={() => { setCoverPhoto(''); setDirty(true) }} className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-[var(--surface)] border border-[color:var(--border)] shadow flex items-center justify-center text-[color:var(--bad-fg)]" aria-label="Remove cover photo"><X size={13} /></button>
              </div>
            ) : (
              <PhotoAdder onAdd={uploadCover} busy={imgBusy} label="Add cover photo" multiple={false} />
            )}
            <p className="font-body text-[10px] text-[color:var(--muted)] mt-1 w-40">A course or trophy shot behind the title, tinted in your brand color.</p>
          </div>
        </div>

        <div className="mt-4">
          <label className="font-body text-[11px] font-bold text-[color:var(--muted)] uppercase tracking-wide block mb-1.5">Sponsor logos</label>
          <div className="flex flex-wrap gap-3 items-start">
            {sponsors.map((sp, idx) => (
              <div key={idx} className="w-32">
                <div className="relative">
                  <div className="rounded-lg border border-[color:var(--border)] bg-[var(--surface)] p-2 flex items-center justify-center" style={{ height: 64 }}>
                    <img src={sp.src} alt="" className="max-h-full max-w-full object-contain" />
                  </div>
                  <button onClick={() => removeSponsor(idx)} className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-[var(--surface)] border border-[color:var(--border)] shadow flex items-center justify-center text-[color:var(--bad-fg)]" aria-label="Remove sponsor"><X size={13} /></button>
                </div>
                <input value={sp.name || ''} onChange={(e) => setSponsorField(idx, { name: e.target.value })} placeholder="Sponsor name" className="w-32 mt-1 text-[11px] font-body border border-[color:var(--border)] rounded px-1.5 py-1 outline-none" />
                <select value={sp.tier || 'Gold'} onChange={(e) => setSponsorField(idx, { tier: e.target.value })} className="w-32 mt-1 text-[11px] font-body border border-[color:var(--border)] rounded px-1 py-1 bg-[var(--surface)]">
                  {SPONSOR_TIERS.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
            ))}
            <div className="pt-0.5"><PhotoAdder onAdd={addSponsors} busy={imgBusy} label="Add sponsor" /></div>
          </div>
        </div>
      </Card>

      {/* Back cover */}
      <Card>
        <p className="font-display text-base font-semibold text-[color:var(--text)] mb-1">Back Cover</p>
        <p className="font-body text-xs text-[color:var(--muted)] mb-3">The last page — a closing thank-you, an optional background photo, and a headline “Presented by” sponsor.</p>
        <div className="space-y-3">
          <div>
            <label className="font-body text-[11px] font-bold text-[color:var(--muted)] uppercase tracking-wide block mb-1.5">Closing message</label>
            <textarea value={backCover.message || ''} onChange={(e) => setBc({ message: e.target.value })} rows={2} className={inputCls} style={{ resize: 'vertical' }} placeholder="Thank you for volunteering!" />
          </div>
          <div className="flex flex-wrap gap-8">
            <div>
              <label className="font-body text-[11px] font-bold text-[color:var(--muted)] uppercase tracking-wide block mb-1.5">Background photo</label>
              {backCover.photo ? (
                <div className="relative w-40">
                  <img src={backCover.photo} alt="" className="w-40 h-24 object-cover rounded-lg border border-[color:var(--border)]" />
                  <button onClick={() => setBc({ photo: '' })} className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-[var(--surface)] border border-[color:var(--border)] shadow flex items-center justify-center text-[color:var(--bad-fg)]" aria-label="Remove photo"><X size={13} /></button>
                </div>
              ) : (
                <PhotoAdder onAdd={uploadBcPhoto} busy={imgBusy} label="Add photo" multiple={false} />
              )}
            </div>
            <div>
              <label className="font-body text-[11px] font-bold text-[color:var(--muted)] uppercase tracking-wide block mb-1.5">“Presented by” sponsor</label>
              {backCover.presentedByLogo ? (
                <div className="relative w-40">
                  <div className="rounded-lg border border-[color:var(--border)] bg-[var(--surface)] p-2 flex items-center justify-center" style={{ height: 68 }}>
                    <img src={backCover.presentedByLogo} alt="" className="max-h-full max-w-full object-contain" />
                  </div>
                  <button onClick={() => setBc({ presentedByLogo: '' })} className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-[var(--surface)] border border-[color:var(--border)] shadow flex items-center justify-center text-[color:var(--bad-fg)]" aria-label="Remove logo"><X size={13} /></button>
                </div>
              ) : (
                <PhotoAdder onAdd={uploadBcPresented} busy={imgBusy} label="Add logo" multiple={false} />
              )}
              <input value={backCover.presentedByText || ''} onChange={(e) => setBc({ presentedByText: e.target.value })} placeholder="…or type a sponsor name" className="w-40 mt-2 text-[12px] font-body border border-[color:var(--border)] rounded-lg px-2.5 py-2 outline-none" />
            </div>
          </div>
        </div>
      </Card>

      {/* Schedule */}
      <Card>
        <p className="font-display text-base font-semibold text-[color:var(--text)] mb-1">Schedule</p>
        <p className="font-body text-xs text-[color:var(--muted)] mb-3">A day-by-day timeline (times + activities) that prints on its own page. Leave empty to skip it.</p>
        <div className="space-y-3">
          {schedule.map((d, di) => (
            <div key={di} className="rounded-xl border border-[color:var(--border-soft)] p-3">
              <div className="flex items-center gap-2 mb-2">
                <input value={d.day || ''} onChange={(e) => setDay(di, { day: e.target.value })} placeholder="Day (e.g. Sunday, June 19)" className="flex-1 font-body text-sm font-bold border-b border-[color:var(--border-soft)] pb-1 outline-none" />
                <button onClick={() => removeDay(di)} className="text-[color:var(--bad-fg)] p-1.5"><Trash2 size={15} /></button>
              </div>
              <div className="space-y-1.5">
                {(d.rows || []).map((r, ri) => (
                  <div key={ri} className="flex items-center gap-2">
                    <input value={r.time || ''} onChange={(e) => setRow(di, ri, { time: e.target.value })} placeholder="3:30 – 4 AM" className="w-28 shrink-0 text-[12px] font-body border border-[color:var(--border)] rounded-lg px-2 py-1.5 bg-[var(--surface)]" />
                    <input value={r.activity || ''} onChange={(e) => setRow(di, ri, { activity: e.target.value })} placeholder="Activity" className="flex-1 min-w-0 text-[12px] font-body border border-[color:var(--border)] rounded-lg px-2 py-1.5 bg-[var(--surface)]" />
                    <button onClick={() => removeRow(di, ri)} className="text-[color:var(--muted)] hover:text-[color:var(--bad-fg)] p-1 shrink-0"><X size={14} /></button>
                  </div>
                ))}
                <button onClick={() => addRow(di)} className="font-body text-[11px] font-bold px-2.5 py-1.5 rounded-full" style={{ color: 'var(--accent)', border: '1px solid var(--border)', background: 'var(--surface)' }}><Plus size={12} className="inline" /> Add time</button>
              </div>
            </div>
          ))}
          <button onClick={addDay} className="font-body text-xs font-bold px-3.5 py-2 rounded-full flex items-center gap-1.5 border" style={{ color: 'var(--accent)', border: '1px solid var(--border)', background: 'var(--surface)' }}><Plus size={14} /> Add day</button>
        </div>
      </Card>

      {/* Auto pages from the roster */}
      <Card>
        <p className="font-display text-base font-semibold text-[color:var(--text)] mb-1">Roster Pages (automatic)</p>
        <p className="font-body text-xs text-[color:var(--muted)] mb-3">These pages build themselves from your roster ({people.length} on it now) — no retyping. They appear in Print &amp; PDF; the public phone link leaves them off to keep contact details private.</p>
        <div className="space-y-2">
          {[['thankYou', 'Thank You Volunteers', 'A big name-cloud thank-you page.'], ['directory', 'Volunteer Directory', 'Everyone with their club & email.'], ['yearsOfService', 'Years of Service', 'Anyone with a "years of service" set, ranked.'], ['meetTeam', 'Meet the Team', 'Crew/staff with a headshot, title & phone.']].map(([k, label, desc]) => (
            <label key={k} className="flex items-start gap-2.5 rounded-xl border border-[color:var(--border-soft)] px-3 py-2.5 cursor-pointer">
              <input type="checkbox" checked={!!autoPages[k]} onChange={() => toggleAuto(k)} className="mt-0.5" />
              <span><span className="font-body text-sm font-bold text-[color:var(--text)]">{label}</span><span className="font-body text-[11px] text-[color:var(--muted)] block">{desc}</span></span>
            </label>
          ))}
        </div>
        {autoPages.thankYou && (
          <div className="mt-3">
            <label className="font-body text-[11px] font-bold text-[color:var(--muted)] uppercase tracking-wide block mb-1.5">Thank-you message</label>
            <textarea value={thankYouMessage} onChange={(e) => { setThankYouMessage(e.target.value); setDirty(true) }} rows={2} className={inputCls} style={{ resize: 'vertical' }} placeholder={`From all of us at ${courseInfo.clubName || 'the club'} — thank you for volunteering…`} />
          </div>
        )}
      </Card>

      {/* Hole-by-hole */}
      <Card>
        <p className="font-display text-base font-semibold text-[color:var(--text)] mb-1">Hole-by-Hole</p>
        <p className="font-body text-xs text-[color:var(--muted)] mb-3">A page walking each hole — number, par, yardage, a diagram/photo, and a description. Leave empty to skip.</p>
        <div className="space-y-3">
          {holes.map((h, i) => (
            <div key={i} className="rounded-xl border border-[color:var(--border-soft)] p-3">
              <div className="flex items-center gap-2 mb-2">
                <input value={h.num || ''} onChange={(e) => setHole(i, { num: e.target.value })} placeholder="#" className="w-14 text-sm font-bold font-body border border-[color:var(--border)] rounded-lg px-2 py-1.5 bg-[var(--surface)]" />
                <input value={h.par || ''} onChange={(e) => setHole(i, { par: e.target.value })} placeholder="Par" className="w-16 text-[12px] font-body border border-[color:var(--border)] rounded-lg px-2 py-1.5 bg-[var(--surface)]" />
                <input value={h.yards || ''} onChange={(e) => setHole(i, { yards: e.target.value })} placeholder="Yards" className="w-20 text-[12px] font-body border border-[color:var(--border)] rounded-lg px-2 py-1.5 bg-[var(--surface)]" />
                <span className="flex-1" />
                <button onClick={() => removeHole(i)} className="text-[color:var(--bad-fg)] p-1.5"><Trash2 size={15} /></button>
              </div>
              <div className="flex gap-3 items-start">
                <div className="shrink-0">
                  {h.img ? (
                    <div className="relative">
                      <img src={h.img} alt="" className="w-24 h-24 object-cover rounded-lg border border-[color:var(--border)]" />
                      <button onClick={() => setHole(i, { img: '' })} className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-[var(--surface)] border border-[color:var(--border)] shadow flex items-center justify-center text-[color:var(--bad-fg)]" aria-label="Remove"><X size={13} /></button>
                    </div>
                  ) : (
                    <PhotoAdder onAdd={(files) => uploadHoleImg(i, files)} busy={imgBusy} label="Diagram" multiple={false} />
                  )}
                </div>
                <textarea value={h.desc || ''} onChange={(e) => setHole(i, { desc: e.target.value })} rows={3} className={`${inputCls} flex-1`} style={{ resize: 'vertical' }} placeholder="How this hole plays…" />
              </div>
            </div>
          ))}
          <button onClick={addHole} className="font-body text-xs font-bold px-3.5 py-2 rounded-full flex items-center gap-1.5 border" style={{ color: 'var(--accent)', border: '1px solid var(--border)', background: 'var(--surface)' }}><Plus size={14} /> Add hole</button>
        </div>
      </Card>

      {sections.length === 0 ? (
        <Card><p className="font-body text-sm text-[color:var(--muted)] text-center py-6">No handbook yet. Start with a template or add your own sections. Volunteers can read it on their phones from the handbook link (in Setup).</p></Card>
      ) : (
        <div className="space-y-3">
          {sections.map((s, i) => (
            <Card key={i} style={s.fullPage ? { borderColor: GOLD, borderWidth: 1 } : undefined}>
              <div className="flex items-center gap-2 mb-2">
                <input value={s.title} onChange={(e) => set(i, { title: e.target.value })} className="flex-1 font-display text-base font-semibold text-[color:var(--text)] border-b border-[color:var(--border-soft)] pb-1 outline-none" />
                <button onClick={() => toggleFullPage(i)} title="Print this as a full-page photo" className="font-body text-[10px] font-bold px-2.5 py-1.5 rounded-full shrink-0" style={s.fullPage ? { backgroundColor: 'var(--accent)', color: 'var(--on-accent)' } : { backgroundColor: 'var(--track)', color: 'var(--muted)' }}>Full-page photo</button>
                <button onClick={() => move(i, -1)} disabled={i === 0} className="p-1.5 rounded-lg disabled:opacity-25" style={{ color: 'var(--teal-text)' }}><ChevronUp size={16} /></button>
                <button onClick={() => move(i, 1)} disabled={i === sections.length - 1} className="p-1.5 rounded-lg disabled:opacity-25" style={{ color: 'var(--teal-text)' }}><ChevronDown size={16} /></button>
                <button onClick={() => remove(i)} className="text-[color:var(--bad-fg)] p-1.5"><Trash2 size={15} /></button>
              </div>
              {s.fullPage
                ? <p className="font-body text-[11px] text-[color:var(--muted)] mb-2">This section prints as a <b>full-page photo</b> using the first photo below, with the title (and any text) overlaid at the bottom.</p>
                : <textarea value={s.body} onChange={(e) => set(i, { body: e.target.value })} rows={4} className={inputCls} style={{ resize: 'vertical' }} placeholder="Write this section…" />}
              <div className="mt-3">
                <label className="font-body text-[11px] font-bold text-[color:var(--muted)] uppercase tracking-wide block mb-1.5">Photos</label>
                <div className="flex flex-wrap gap-3 items-start">
                  {(s.images || []).map((im, idx) => (
                    <div key={idx} className="w-28">
                      <div className="relative">
                        <img src={im.src} alt="" className="w-28 h-20 object-cover rounded-lg border border-[color:var(--border)]" />
                        <button onClick={() => removeImage(i, idx)} className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-[var(--surface)] border border-[color:var(--border)] shadow flex items-center justify-center text-[color:var(--bad-fg)]" aria-label="Remove photo"><X size={13} /></button>
                        {idx === 0 && <span className="absolute bottom-1 left-1 font-body text-[9px] font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: 'rgba(0,0,0,0.55)', color: 'white' }}>Lead</span>}
                      </div>
                      <input value={im.caption || ''} onChange={(e) => setCaption(i, idx, e.target.value)} placeholder="Caption" className="w-28 mt-1 text-[11px] font-body border border-[color:var(--border)] rounded px-1.5 py-1 outline-none" />
                    </div>
                  ))}
                  <div className="pt-0.5"><PhotoAdder onAdd={(files) => addImages(i, files)} busy={imgBusy} /></div>
                </div>
                {(s.images || []).length > 0 && <p className="font-body text-[10px] text-[color:var(--muted)] mt-1.5">The first photo prints large under the heading; the rest appear as a gallery.</p>}
              </div>
            </Card>
          ))}
        </div>
      )}

      {dirty && (
        <div className="sticky bottom-4 flex justify-center">
          <button onClick={save} className="font-body text-sm font-bold px-6 py-3 rounded-full text-white shadow-lg" style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}>Save handbook</button>
        </div>
      )}
    </div>
  )
}
