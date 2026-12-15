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
  GripVertical, CheckSquare, Square, Table as TableIcon, Handshake, LayoutGrid,
} from 'lucide-react'
import { DndContext, closestCorners, PointerSensor, useSensor, useSensors, useDroppable } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { SearchSelect } from '@/components/pickers'
import { localDateISO } from '@/lib/dates'
import * as db from '@/lib/db'
import {
  PERSON_ROLES, SHIRT_SIZES, SIGNUP_FIELD_TYPES, signupFieldsOf, signupIntroOf, signupImageOf,
  uniqueCode, personStatus, rosterStats, byCommittee, shortTime,
  committeesOf, shiftsOf, shiftLabel, qrDataUrl, courseToday, courseHalf, dayCheck,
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
    ['signups', 'Sign-ups', TableIcon],
    ['shiftboard', 'Shift Board', LayoutGrid],
    ['vendors', 'Vendors', Handshake],
    ['checkin', 'Check-In', UserCheck],
    ['updates', 'Updates', Bell],
    ['handbook', 'Handbook', BookOpen],
    ['sendlinks', 'Send links', Link2],
  ]
  const curLabel = (SECTIONS.find((s) => s[0] === tab) || [null, 'Overview'])[1]
  // A new sign-up waits as `pending` until the desk approves it in Sign-ups —
  // until then it's kept off the active roster and out of link-sending/mail.
  const activePeople = people.filter((p) => !p.data?.pending)
  const pendingCount = people.length - activePeople.length
  const linkSent = activePeople.filter((p) => p.portalSentAt || p.hasPortalToken).length
  const counts = { roster: String(activePeople.length), signups: pendingCount ? `${pendingCount} new` : String(people.filter((p) => p.data?.source === 'signup').length), sendlinks: `${linkSent}/${activePeople.length}` }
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
          {tab === 'overview' && <OverviewTab tournament={selected} people={activePeople} onNav={setTab} showToast={showToast} />}
          {tab === 'roster' && <RosterTab tournament={selected} people={activePeople} onReload={loadPeople} showToast={showToast} courseInfo={courseInfo} />}
          {tab === 'signups' && <SignupsTab tournament={selected} people={people} onReload={loadPeople} showToast={showToast} />}
          {tab === 'shiftboard' && <ShiftBoardTab tournament={selected} people={activePeople} showToast={showToast} onSave={saveTournament} />}
          {tab === 'vendors' && <VendorsTab tournament={selected} onSave={saveTournament} showToast={showToast} />}
          {tab === 'checkin' && <CheckInTab tournament={selected} people={activePeople} onReload={loadPeople} showToast={showToast} onSave={saveTournament} />}
          {tab === 'updates' && <UpdatesTab tournament={selected} people={activePeople} showToast={showToast} />}
          {tab === 'handbook' && <HandbookTab tournament={selected} people={activePeople} onSave={saveTournament} showToast={showToast} courseInfo={courseInfo} />}
          {tab === 'sendlinks' && <SendLinksTab tournament={selected} people={activePeople} onReload={loadPeople} showToast={showToast} />}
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

// ── SIGN-UPS SHEET ───────────────────────────────────────────────────────────
// One row per person, one column per sign-up question, with a tally row along
// the bottom (shirt-size counts, housing Yes/No, travel, etc.) so you can read
// totals at a glance and download the whole thing as a spreadsheet.

// What this person answered for one question: mapped questions read their roster
// field; the rest come from the free-form answers saved at sign-up.
const ROSTER_FIELDS = ['name', 'email', 'phone', 'org', 'committee', 'shift', 'shirt', 'notes']
function signupValue(p, f, tournament) {
  if (f.map && ROSTER_FIELDS.includes(f.map)) {
    if (f.map === 'shift') return shiftLabel(tournament, p.shift) || ''
    return p[f.map] || ''
  }
  const a = (p.data?.answers || []).find((x) => x && x.label === f.label)
  return a ? (a.value || '') : ''
}
// The bottom-row tally for one question across the shown people.
function signupTotals(rows, f, tournament) {
  const vals = rows.map((p) => String(signupValue(p, f, tournament) || '').trim()).filter(Boolean)
  if (f.map === 'name') return `${rows.length} total`
  if (f.type === 'select' || f.type === 'yesno') {
    const opts = f.type === 'yesno' ? ['Yes', 'No'] : (f.options || [])
    const counts = new Map()
    opts.forEach((o) => counts.set(o, 0))
    vals.forEach((v) => counts.set(v, (counts.get(v) || 0) + 1))
    const parts = []
    opts.forEach((o) => parts.push(`${o} ${counts.get(o) || 0}`))
    counts.forEach((n, k) => { if (!opts.includes(k)) parts.push(`${k} ${n}`) })
    return parts.join(' · ')
  }
  return `${vals.length} answered`
}
// Option→count breakdown for a pick-from-list / yes-no question, for the compact
// totals panel (keeps zero-count options so you can see which shirt sizes have none).
function signupTally(rows, f, tournament) {
  const vals = rows.map((p) => String(signupValue(p, f, tournament) || '').trim()).filter(Boolean)
  const opts = f.type === 'yesno' ? ['Yes', 'No'] : (f.options || [])
  const counts = new Map()
  opts.forEach((o) => counts.set(o, 0))
  vals.forEach((v) => counts.set(v, (counts.get(v) || 0) + 1))
  return [...counts.entries()].map(([opt, n]) => ({ opt, n }))
}

function SignupsTab({ tournament, people, showToast, onReload }) {
  // New sign-ups wait as pending until the desk approves them here.
  const pending = useMemo(() => people.filter((p) => p.data?.pending), [people])
  const approvePending = async (p) => {
    try {
      const { pending: _drop, ...restData } = p.data || {}
      await db.updatePerson({ ...p, data: restData })
      showToast && showToast(`Approved ${p.name || 'sign-up'} — added to the roster`)
      onReload && (await onReload())
    } catch (e) { console.error(e); showToast && showToast('Could not approve — try again') }
  }
  const declinePending = async (p) => {
    if (typeof window !== 'undefined' && !window.confirm(`Remove ${p.name || 'this sign-up'}? They won't be added to the roster.`)) return
    try { await db.deletePerson(p.id); showToast && showToast('Removed'); onReload && (await onReload()) }
    catch (e) { console.error(e); showToast && showToast('Could not remove — try again') }
  }
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('all') // all | Volunteer | Crew
  const [open, setOpen] = useState(() => new Set()) // expanded people
  const toggle = (id) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const fields = useMemo(() => signupFieldsOf(tournament), [tournament])
  const nameField = fields.find((f) => f.map === 'name')
  const cols = fields.filter((f) => f.map !== 'name') // name is the row header
  const countable = cols.filter((f) => f.type === 'select' || f.type === 'yesno') // tally these up top

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return people
      .filter((p) => !p.data?.pending) // pending sign-ups show in the approval banner, not the list
      .filter((p) => roleFilter === 'all' || p.role === roleFilter)
      .filter((p) => {
        if (!q) return true
        if ((p.name || '').toLowerCase().includes(q)) return true
        return fields.some((f) => String(signupValue(p, f, tournament)).toLowerCase().includes(q))
      })
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
  }, [people, search, roleFilter, fields, tournament])

  const download = () => {
    const header = ['Name', ...cols.map((f) => f.label)]
    const body = rows.map((p) => [p.name || '', ...cols.map((f) => signupValue(p, f, tournament))])
    const totals = ['TOTALS', ...cols.map((f) => signupTotals(rows, f, tournament))]
    const all = [header, ...body, [], totals]
    const csv = all.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${(tournament.name || 'tournament').replace(/[^a-z0-9]+/gi, '-')}-signups.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    showToast && showToast(`Downloaded ${rows.length} ${rows.length === 1 ? 'person' : 'people'}`)
  }

  if (people.length === 0) {
    return <Card><p className="text-sm text-center py-6" style={{ color: 'var(--muted)' }}>No one has signed up yet. Answers show here the moment people submit the sign-up form.</p></Card>
  }

  const orgField = fields.find((f) => f.map === 'org')
  const shirtField = fields.find((f) => f.map === 'shirt')
  const subtitleOf = (p) => [orgField && signupValue(p, orgField, tournament), shirtField && signupValue(p, shirtField, tournament)].filter(Boolean).join(' · ')

  return (
    <div className="space-y-4">
      {/* New sign-ups awaiting approval — approve to add to the roster, or remove. */}
      {pending.length > 0 && (
        <Card>
          <p className="font-body text-sm font-bold mb-1" style={{ color: 'var(--text)' }}>{pending.length} new sign-up{pending.length !== 1 ? 's' : ''} to review</p>
          <p className="font-body text-[12px] mb-3" style={{ color: 'var(--muted)' }}>These came in from the public form. Approve to add them to the roster; they get no link or mail until you do.</p>
          <div className="space-y-2">
            {pending.map((p) => (
              <div key={p.id} className="flex items-center gap-2 flex-wrap rounded-md px-3 py-2" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
                <div className="min-w-0 flex-1">
                  <p className="font-body text-sm font-semibold truncate" style={{ color: 'var(--text)' }}>{p.name || 'Unnamed'}</p>
                  <p className="font-body text-[11px] truncate" style={{ color: 'var(--muted)' }}>{[p.data?.email, p.data?.phone, p.data?.org].filter(Boolean).join(' · ') || 'No contact details'}</p>
                </div>
                <button onClick={() => approvePending(p)} className="font-body text-xs font-bold px-3 py-1.5 rounded-full text-white shrink-0" style={{ background: 'var(--accent)' }}>Approve</button>
                <button onClick={() => declinePending(p)} className="font-body text-xs font-bold px-3 py-1.5 rounded-full shrink-0" style={{ color: '#B91C1C', border: '1px solid #F3C6C6' }}>Remove</button>
              </div>
            ))}
          </div>
        </Card>
      )}
      {/* Controls */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2 rounded-md px-3 flex-1 min-w-[180px]" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
          <Search size={15} style={{ color: 'var(--muted)' }} />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or any answer…" className="flex-1 py-2 text-sm outline-none bg-transparent" style={{ color: 'var(--text)' }} />
        </div>
        <div className="flex rounded-md overflow-hidden" style={{ border: '1px solid var(--border)' }}>
          {[['all', 'All'], ['Volunteer', 'Volunteers'], ['Crew', 'Crew']].map(([k, lb]) => (
            <button key={k} onClick={() => setRoleFilter(k)} className="px-3 py-2 text-xs font-semibold" style={roleFilter === k ? { background: 'var(--accent)', color: 'var(--on-accent)' } : { background: 'var(--surface)', color: 'var(--text-2)' }}>{lb}</button>
          ))}
        </div>
        <GhostBtn onClick={download} icon={Download}>Download sheet</GhostBtn>
      </div>

      {/* Totals — light flowing text, no boxes */}
      {countable.length > 0 && (
        <div className="py-1">
          <p className="font-body text-[11px] font-bold uppercase tracking-wide mb-2.5" style={{ color: 'var(--muted)' }}>Totals · {rows.length} {rows.length === 1 ? 'person' : 'people'}</p>
          <div className="space-y-2">
            {countable.map((f) => {
              const tally = signupTally(rows, f, tournament)
              const present = tally.filter((t) => t.n > 0).sort((a, b) => b.n - a.n)
              const zeros = tally.filter((t) => t.n === 0).map((t) => t.opt)
              return (
                <div key={f.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1" style={{ borderBottom: '1px solid var(--border)', paddingBottom: 7 }}>
                  <span className="font-body text-[13px] font-semibold" style={{ color: 'var(--text)', minWidth: 130 }}>{f.label}</span>
                  <span className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5">
                    {present.length === 0 && <span className="font-body text-[12px]" style={{ color: 'var(--muted)' }}>no answers yet</span>}
                    {present.map((t) => (
                      <span key={t.opt} className="font-body text-[13px]" style={{ color: 'var(--text-2)' }}>{t.opt} <b className="tnum" style={{ color: 'var(--accent)' }}>{t.n}</b></span>
                    ))}
                    {zeros.length > 0 && <span className="font-body text-[11px]" style={{ color: 'var(--muted)' }}>· none: {zeros.join(', ')}</span>}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* People — one line each, tap to open full answers (no sideways scroll) */}
      <p className="text-[12px]" style={{ color: 'var(--muted)' }}>{rows.length} {rows.length === 1 ? 'person' : 'people'} · tap a name to see all their answers.</p>
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        {rows.length === 0 && <p className="text-sm text-center py-6" style={{ color: 'var(--muted)' }}>No one matches.</p>}
        {rows.map((p) => {
          const isOpen = open.has(p.id)
          const sub = subtitleOf(p)
          return (
            <div key={p.id} style={{ borderBottom: '1px solid var(--border)' }}>
              <button onClick={() => toggle(p.id)} className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left">
                <div className="min-w-0">
                  <div className="font-body text-sm font-semibold truncate" style={{ color: 'var(--text)' }}>{p.name || '—'}</div>
                  {sub && <div className="font-body text-[12px] truncate" style={{ color: 'var(--muted)' }}>{sub}</div>}
                </div>
                <ChevronDown size={16} style={{ color: 'var(--muted)', transform: isOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s', flexShrink: 0 }} />
              </button>
              {isOpen && (
                <div className="px-4 pb-3 grid gap-y-1.5">
                  {cols.map((f) => {
                    const v = signupValue(p, f, tournament)
                    return (
                      <div key={f.id} className="flex items-start justify-between gap-4">
                        <span className="font-body text-[12px] shrink-0" style={{ color: 'var(--muted)' }}>{f.label}</span>
                        <span className="font-body text-[13px] text-right font-medium" style={{ color: v ? 'var(--text)' : 'var(--border)' }}>{v || '—'}</span>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </Card>
    </div>
  )
}

// ── SHIFT BOARD ──────────────────────────────────────────────────────────────
// The tournament's daily job plan, imported from the workbook. Looks like the
// grounds Workboard: course toggle + day arrows + AM/PM, jobs with people
// stacked underneath. Separate from the daily crew_tasks board. Editable live.
const TSB_COURSES = ['Front 9', 'Back 9', 'Gold Course']
const TSB_DOW = ['', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

// Admin controls for the live TV board: an alert/note band, a weather toggle,
// and sponsor logos — all stored on tournament.data and read by ShiftBoardTV.
function TvDisplayPanel({ tournament, onSave, showToast, onClose }) {
  const data = tournament?.data || {}
  const alert = data.tvAlert || {}
  const [text, setText] = useState(alert.text || '')
  const [level, setLevel] = useState(alert.level || 'info')
  const [busy, setBusy] = useState(false)
  const logoRef = useRef(null)
  const sponsors = (data.sponsors || []).filter((s) => s && s.src)
  const weatherOn = data.tvWeather !== false

  // Re-seed the alert fields if the active tournament changes.
  useEffect(() => { setText(tournament?.data?.tvAlert?.text || ''); setLevel(tournament?.data?.tvAlert?.level || 'info') }, [tournament?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (patch) => { try { await onSave({ data: { ...(tournament.data || {}), ...patch } }) } catch (e) { console.error(e); showToast?.('Save failed') } }
  const saveAlert = async () => { await save({ tvAlert: text.trim() ? { text: text.trim(), level, at: new Date().toISOString() } : null }); showToast?.(text.trim() ? 'Alert posted to the TV' : 'Alert cleared') }
  const clearAlert = async () => { setText(''); await save({ tvAlert: null }); showToast?.('Alert cleared') }
  const toggleWeather = async () => { await save({ tvWeather: !weatherOn }) }

  const addLogos = async (files) => {
    setBusy(true)
    try {
      const added = []
      for (const f of files) {
        if (!/^image\//.test(f.type)) continue
        const src = await compressImage(f, 500, 0.9, 'image/png')
        added.push({ id: Math.random().toString(36).slice(2, 9), src, name: f.name.replace(/\.[^.]+$/, '') })
      }
      if (added.length) await save({ sponsors: [...sponsors, ...added] })
    } catch (e) { console.error(e); showToast?.('Could not add that image') }
    finally { setBusy(false) }
  }
  const removeLogo = async (id) => { await save({ sponsors: sponsors.filter((s) => s.id !== id) }) }

  const LVL = [['info', 'Note'], ['warn', 'Heads-up'], ['urgent', 'Alert']]

  return (
    <div className="rounded-xl p-3.5 space-y-4" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2"><Tv size={15} style={{ color: 'var(--accent)' }} /><span className="text-[13px] font-bold" style={{ color: 'var(--text)' }}>TV display</span></div>
        <button onClick={onClose} aria-label="Close"><X size={15} style={{ color: 'var(--muted)' }} /></button>
      </div>

      {/* Alert / note band */}
      <div>
        <p className="text-[11px] font-bold uppercase tracking-wide mb-1.5" style={{ color: 'var(--muted)' }}>Alert / note band</p>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Lightning hold — clear the course. Lunch pushed to 12:30."
          className="w-full text-sm rounded-md px-3 py-2 mb-2" style={{ background: 'var(--side)', border: '1px solid var(--border)', color: 'var(--text)' }} />
        <div className="flex flex-wrap items-center gap-2">
          <div style={{ display: 'inline-flex', borderRadius: 8, overflow: 'hidden', border: '1px solid var(--border)' }}>
            {LVL.map(([k, lbl]) => (
              <button key={k} onClick={() => setLevel(k)} style={{ padding: '6px 12px', fontSize: 12, fontWeight: 700, background: level === k ? 'var(--accent)' : 'var(--surface)', color: level === k ? 'var(--on-accent)' : 'var(--text-2)', border: 'none' }}>{lbl}</button>
            ))}
          </div>
          <div className="flex-1" />
          {(data.tvAlert?.text) && <button onClick={clearAlert} className="text-[12px] font-semibold px-3 py-1.5 rounded-md" style={{ color: 'var(--muted)', border: '1px solid var(--border)' }}>Clear</button>}
          <button onClick={saveAlert} className="text-[12px] font-bold px-3 py-1.5 rounded-md" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>Post to TV</button>
        </div>
      </div>

      {/* Weather tile */}
      <div className="flex items-center justify-between pt-1" style={{ borderTop: '1px solid var(--border)' }}>
        <div className="pt-3">
          <p className="text-[12px] font-bold" style={{ color: 'var(--text)' }}>Weather tile</p>
          <p className="text-[11px]" style={{ color: 'var(--muted)' }}>Shows the current temp &amp; conditions in the TV header.</p>
        </div>
        <button onClick={toggleWeather} className="text-[11px] font-bold px-3 py-1.5 rounded-full mt-3" style={weatherOn ? { background: 'var(--ok-bg)', color: 'var(--ok-fg)' } : { background: 'var(--track)', color: 'var(--muted)' }}>{weatherOn ? 'On' : 'Off'}</button>
      </div>

      {/* Sponsor logos */}
      <div className="pt-3" style={{ borderTop: '1px solid var(--border)' }}>
        <div className="flex items-center justify-between mb-2">
          <div>
            <p className="text-[12px] font-bold" style={{ color: 'var(--text)' }}>Sponsor logos</p>
            <p className="text-[11px]" style={{ color: 'var(--muted)' }}>A strip along the bottom of the TV board.</p>
          </div>
          <input ref={logoRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { const f = Array.from(e.target.files || []); e.target.value = ''; if (f.length) addLogos(f) }} />
          <button onClick={() => logoRef.current?.click()} disabled={busy} className="text-[12px] font-bold px-3 py-1.5 rounded-md inline-flex items-center gap-1.5 disabled:opacity-50" style={{ color: 'var(--accent)', border: '1px solid var(--border)' }}><ImageIcon size={13} /> {busy ? 'Adding…' : 'Add logo'}</button>
        </div>
        {sponsors.length === 0
          ? <p className="text-[11px] italic" style={{ color: 'var(--muted)' }}>No logos yet.</p>
          : (
            <div className="flex flex-wrap gap-2">
              {sponsors.map((s) => (
                <div key={s.id} className="relative rounded-md p-2 flex items-center justify-center" style={{ background: 'var(--side)', border: '1px solid var(--border)', height: 54, width: 96 }}>
                  <img src={s.src} alt={s.name || ''} style={{ maxHeight: 36, maxWidth: 84, objectFit: 'contain' }} />
                  <button onClick={() => removeLogo(s.id)} aria-label="Remove" className="absolute -top-1.5 -right-1.5 rounded-full w-5 h-5 flex items-center justify-center" style={{ background: 'var(--bad-fg)', color: '#fff' }}><X size={11} /></button>
                </div>
              ))}
            </div>
          )}
      </div>
    </div>
  )
}

function ShiftBoardTab({ tournament, people, showToast, onSave }) {
  const selId = tournament?.id
  const [tvOpen, setTvOpen] = useState(false)
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [day, setDay] = useState(1)
  const [half, setHalf] = useState('AM')
  const [course, setCourse] = useState('Front 9')
  const [view, setView] = useState('Jobs')
  const [picking, setPicking] = useState(null)   // slot id awaiting a person
  const [seeding, setSeeding] = useState(false)
  const [copyOpen, setCopyOpen] = useState(false)
  const [addingJob, setAddingJob] = useState(false)
  const [newJob, setNewJob] = useState('')

  const load = useCallback(async () => {
    if (!selId) { setRows([]); setLoading(false); return }
    try { setRows(await db.fetchShiftAssignments(selId)) } catch (e) { console.error(e) }
    setLoading(false)
  }, [selId])
  useEffect(() => { setLoading(true); load() }, [load])
  useEffect(() => { if (!selId) return; const off = db.subscribeShiftAssignments(selId, load); return off }, [selId, load])

  const shiftRows = rows.filter((r) => r.day === day && r.half === half && r.course === course)
  const groups = useMemo(() => {
    const m = new Map()
    for (const r of [...shiftRows].sort((a, b) => a.sort - b.sort)) {
      if (!m.has(r.assignment)) m.set(r.assignment, { assignment: r.assignment, tools: r.tools, slots: [] })
      const g = m.get(r.assignment); if (!g.tools && r.tools) g.tools = r.tools; g.slots.push(r)
    }
    return [...m.values()]
  }, [shiftRows])
  const supervisor = shiftRows.find((r) => r.supervisor)?.supervisor || ''
  const nextSort = shiftRows.length ? Math.max(...shiftRows.map((r) => r.sort)) + 1 : 0
  // All shifts that exist (distinct day+AM/PM), for the quick-jump strip.
  const shifts = useMemo(() => {
    const m = new Map()
    rows.forEach((r) => { const k = r.day + '|' + r.half; if (!m.has(k)) m.set(k, { day: r.day, half: r.half }) })
    return [...m.values()].sort((a, b) => a.day - b.day || (a.half === 'AM' ? 0 : 1) - (b.half === 'AM' ? 0 : 1))
  }, [rows])
  // Land on a real shift if the current day/half has none (e.g. Day 1 is PM-only).
  useEffect(() => { if (shifts.length && !shifts.some((s) => s.day === day && s.half === half)) { setDay(shifts[0].day); setHalf(shifts[0].half) } }, [shifts]) // eslint-disable-line react-hooks/exhaustive-deps
  // Real calendar date for a tournament day (Day 1 = start date), with its weekday.
  const dayDate = (d) => { const s = tournament?.start_date; if (!s) return null; const dt = new Date(s + 'T00:00:00'); dt.setDate(dt.getDate() + (d - 1)); return dt }
  const dowFor = (d) => { const dt = dayDate(d); return dt ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dt.getDay()] : (TSB_DOW[d] || '') }
  const dateFor = (d) => { const dt = dayDate(d); return dt ? `${dt.getMonth() + 1}/${dt.getDate()}` : '' }

  // Crew view: group this day+shift's slots by person (across all courses).
  const byPerson = useMemo(() => {
    const m = new Map()
    for (const r of rows.filter((x) => x.day === day && x.half === half)) {
      const key = r.personName || '— Unassigned —'
      if (!m.has(key)) m.set(key, [])
      m.get(key).push(r)
    }
    return [...m.entries()].sort((a, b) => (a[0] === '— Unassigned —' ? 1 : b[0] === '— Unassigned —' ? -1 : a[0].localeCompare(b[0])))
  }, [rows, day, half])

  // People available to assign — hide a Morning-only person on PM, etc.
  const assignable = (people || []).filter((p) => {
    const sc = (p.data?.schedule || p.schedule || '').toLowerCase()
    if (half === 'PM' && /morning/.test(sc)) return false
    if (half === 'AM' && /afternoon|evening/.test(sc)) return false
    return true
  })
  const assignedNames = new Set(shiftRows.filter((r) => r.personName).map((r) => r.personName))

  const assign = async (slot, p) => { setPicking(null); try { await db.updateShiftAssignment(slot.id, { personId: p.id, personName: p.name }); load() } catch (e) { console.error(e); showToast && showToast('Save failed') } }
  const unassign = async (slot) => { try { await db.updateShiftAssignment(slot.id, { personId: null, personName: '' }); load() } catch (e) { console.error(e) } }
  const editField = async (id, patch) => { try { await db.updateShiftAssignment(id, patch); load() } catch (e) { console.error(e) } }
  const renameJob = async (g, name) => { if (!name || name === g.assignment) return; try { await Promise.all(g.slots.map((s) => db.updateShiftAssignment(s.id, { assignment: name }))); load() } catch (e) { console.error(e) } }
  const setToolsForJob = async (g, tools) => { try { await Promise.all(g.slots.map((s) => db.updateShiftAssignment(s.id, { tools }))); load() } catch (e) { console.error(e) } }
  const addSlot = async (g) => { try { await db.addShiftAssignment(selId, { day, half, course, assignment: g.assignment, tools: g.tools, area: '', supervisor, sort: nextSort }); load() } catch (e) { console.error(e) } }
  const delSlot = async (slot) => { try { await db.deleteShiftAssignment(slot.id); load() } catch (e) { console.error(e) } }
  const delJob = async (g) => { if (!window.confirm(`Remove "${g.assignment}" and its ${g.slots.length} slot(s)?`)) return; try { await Promise.all(g.slots.map((s) => db.deleteShiftAssignment(s.id))); load() } catch (e) { console.error(e) } }
  const addJob = async () => { const n = newJob.trim(); if (!n) return; setAddingJob(false); setNewJob(''); try { await db.addShiftAssignment(selId, { day, half, course, assignment: n, supervisor, sort: nextSort }); load() } catch (e) { console.error(e) } }
  const saveSup = async (name) => { try { await db.setShiftSupervisor(selId, day, half, course, name); load() } catch (e) { console.error(e) } }

  const doSeed = async () => {
    if (seeding) return
    if (!window.confirm('Load the full shift plan from the workbook? This replaces any shift-board data for this tournament.')) return
    setSeeding(true)
    try {
      const res = await fetch('/tournament-shift-seed.json'); const j = await res.json()
      const n = await db.seedShiftAssignments(selId, j.rows || [])
      showToast && showToast(`Loaded ${n} job slots`); await load()
    } catch (e) { console.error(e); showToast && showToast('Load failed') }
    setSeeding(false)
  }
  const doCopy = async (toDay, toHalf) => {
    setCopyOpen(false)
    if (toDay === day && toHalf === half) return
    try { const n = await db.copyShift(selId, { day, half }, { day: toDay, half: toHalf }); showToast && showToast(`Copied ${n} jobs to Day ${toDay} ${toHalf}`); setDay(toDay); setHalf(toHalf); load() }
    catch (e) { console.error(e); showToast && showToast('Copy failed') }
  }
  const printShift = () => {
    const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))
    const body = groups.map((g) => `<div class="job"><div class="jh">${esc(g.assignment)} <span class="tl">${esc(g.tools)}</span></div>${g.slots.map((s) => `<div class="pr"><span>${esc(s.personName || '—')}</span><span class="ar">${esc(s.area)}</span></div>`).join('')}</div>`).join('')
    const w = window.open('', '_blank'); if (!w) return
    w.document.write(`<html><head><title>${esc(tournament.name)} — ${course} · Day ${day} ${half}</title><style>
      body{font-family:-apple-system,Helvetica,Arial,sans-serif;margin:24px;color:#13293D}
      h1{font-size:17px;margin:0 0 2px} .sub{color:#666;font-size:12px;margin-bottom:12px}
      .wrap{column-width:230px;column-gap:14px} .job{break-inside:avoid;border:1px solid #ccc;border-radius:7px;margin-bottom:8px;overflow:hidden}
      .jh{background:#eef;padding:5px 8px;font-weight:700;font-size:12px} .jh .tl{color:#888;font-weight:400;font-size:10px}
      .pr{display:flex;justify-content:space-between;padding:3px 8px;border-top:1px solid #eee;font-size:12px} .pr .ar{color:#888;font-size:10px}
    </style></head><body><h1>${esc(tournament.name)}</h1><div class="sub">${esc(course)} · Day ${day} (${TSB_DOW[day]}) · ${half} · Supervisor: ${esc(supervisor || '—')}</div><div class="wrap">${body}</div></body></html>`)
    w.document.close(); w.focus(); setTimeout(() => { try { w.print() } catch { /* ignore */ } }, 300)
  }

  if (loading) return <Card><p className="text-sm text-center py-6" style={{ color: 'var(--muted)' }}>Loading shift board…</p></Card>

  if (rows.length === 0) {
    return (
      <Card>
        <div className="text-center py-8">
          <LayoutGrid size={30} style={{ color: 'var(--muted)' }} className="mx-auto mb-3" />
          <p className="font-body text-base font-semibold mb-1" style={{ color: 'var(--text)' }}>No shift board yet</p>
          <p className="font-body text-sm mb-4" style={{ color: 'var(--muted)' }}>Load the whole-week job plan from the workbook — every Front 9 / Back 9 / Gold Course job, as open slots you then staff.</p>
          <NavyBtn onClick={doSeed} disabled={seeding} icon={Upload}>{seeding ? 'Loading…' : 'Load the plan from the workbook'}</NavyBtn>
        </div>
      </Card>
    )
  }

  const pill = (on) => ({ padding: '6px 12px', fontSize: 12, fontWeight: 700, background: on ? 'var(--accent)' : 'var(--surface)', color: on ? 'var(--on-accent)' : 'var(--text-2)', border: 'none', cursor: 'pointer' })
  const seg = { display: 'inline-flex', borderRadius: 8, overflow: 'hidden', border: '1px solid var(--border)' }

  return (
    <div className="space-y-3">
      {/* Quick-jump strip — every shift (day + AM/PM) as a tappable chip */}
      {shifts.length > 0 && (
        <div className="flex gap-1.5 overflow-x-auto pb-1" style={{ scrollbarWidth: 'thin' }}>
          {shifts.map((s) => {
            const on = s.day === day && s.half === half
            return (
              <button key={`${s.day}${s.half}`} onClick={() => { setDay(s.day); setHalf(s.half) }}
                style={{ flexShrink: 0, minWidth: 58, padding: '5px 10px', borderRadius: 8, textAlign: 'center', lineHeight: 1.15,
                  border: `1px solid ${on ? 'var(--accent)' : 'var(--border)'}`, background: on ? 'var(--accent)' : 'var(--surface)', color: on ? 'var(--on-accent)' : 'var(--text-2)' }}>
                <div style={{ fontSize: 12, fontWeight: 700 }}>{dowFor(s.day)} {s.half}</div>
                {dateFor(s.day) && <div style={{ fontSize: 9.5, fontWeight: 600, opacity: 0.8 }}>{dateFor(s.day)}</div>}
              </button>
            )
          })}
        </div>
      )}
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div style={seg}>{TSB_COURSES.map((c) => <button key={c} onClick={() => setCourse(c)} style={{ ...pill(course === c), padding: '6px 11px' }}>{c}</button>)}</div>
        <div style={seg}>{['Jobs', 'Crew'].map((v) => <button key={v} onClick={() => setView(v)} style={pill(view === v)}>{v}</button>)}</div>
        <div className="flex-1" />
        <div className="relative">
          <GhostBtn onClick={() => setCopyOpen((o) => !o)} icon={Copy}>Copy shift</GhostBtn>
          {copyOpen && (
            <div className="absolute right-0 mt-1 z-20 rounded-lg p-2" style={{ background: 'var(--surface)', border: '1px solid var(--border)', boxShadow: '0 8px 24px rgba(0,0,0,0.15)', width: 220 }}>
              <p className="text-[11px] font-semibold mb-1.5" style={{ color: 'var(--muted)' }}>Copy this {half} shift to…</p>
              <div className="grid grid-cols-2 gap-1">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((d) => ['AM', 'PM'].map((h) => (
                  <button key={`${d}${h}`} onClick={() => doCopy(d, h)} disabled={d === day && h === half} className="text-[11px] py-1 rounded disabled:opacity-30" style={{ border: '1px solid var(--border)', color: 'var(--text-2)' }}>D{d} {h}</button>
                )))}
              </div>
            </div>
          )}
        </div>
        <GhostBtn onClick={printShift} icon={Printer}>PDF</GhostBtn>
        <GhostBtn onClick={() => setTvOpen((o) => !o)} icon={Bell}>TV display</GhostBtn>
        <a href={`/shift-board?t=${selId}&course=${encodeURIComponent(course)}&day=${day}&half=${half}`} target="_blank" rel="noopener noreferrer"
          className="h-8 px-3 rounded-md text-sm font-semibold inline-flex items-center gap-1.5 no-underline" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}
          title="Open this shift on a TV (live)"><Tv size={15} /> TV</a>
      </div>

      {tvOpen && <TvDisplayPanel tournament={tournament} onSave={onSave} showToast={showToast} onClose={() => setTvOpen(false)} />}

      {/* Supervisor line */}
      <div className="flex items-center justify-between">
        <div className="text-[11px] font-bold uppercase tracking-wide" style={{ color: 'var(--muted)' }}>{course} · {half} · Day {day}</div>
        {view === 'Jobs' && (
          <div className="text-[12px]" style={{ color: 'var(--text-2)' }}>Supervisor:{' '}
            <input defaultValue={supervisor} key={`${course}-${day}-${half}-${supervisor}`} onBlur={(e) => saveSup(e.target.value.trim())} placeholder="—" className="font-semibold px-1.5 py-0.5 rounded" style={{ color: 'var(--text)', background: 'transparent', border: '1px solid transparent', width: 130 }} onFocus={(e) => (e.target.style.border = '1px solid var(--border)')} />
          </div>
        )}
      </div>

      {view === 'Jobs' ? (
        <>
          <div style={{ columnWidth: 240, columnGap: 11 }}>
            {groups.map((g, gi) => (
              <div key={g.assignment + gi} style={{ breakInside: 'avoid', border: '1px solid var(--border)', borderLeft: `3px solid var(--accent)`, borderRadius: 8, background: 'var(--surface)', marginBottom: 9, overflow: 'hidden', display: 'inline-block', width: '100%' }}>
                <div className="flex items-start justify-between gap-2 px-2.5 py-1.5" style={{ background: 'var(--side)', borderBottom: '1px solid var(--border)' }}>
                  <input defaultValue={g.assignment} key={g.assignment} onBlur={(e) => renameJob(g, e.target.value.trim())} className="font-bold text-[12.5px] bg-transparent min-w-0 flex-1" style={{ color: 'var(--text)', border: 'none', outline: 'none' }} />
                  <button onClick={() => delJob(g)} title="Remove job" style={{ color: 'var(--muted)' }}><Trash2 size={13} /></button>
                </div>
                <input defaultValue={g.tools} key={'t' + g.assignment} onBlur={(e) => setToolsForJob(g, e.target.value.trim())} placeholder="tools…" className="w-full text-[10px] px-2.5 py-1 bg-transparent" style={{ color: 'var(--muted)', border: 'none', borderBottom: '1px solid var(--border)', outline: 'none' }} />
                {g.slots.map((s) => (
                  <div key={s.id} className="flex items-center gap-1.5 px-2.5 py-1" style={{ borderBottom: '1px solid var(--active)' }}>
                    {s.personName
                      ? <span className="text-[11.5px] font-semibold truncate flex-1" style={{ color: 'var(--text)' }}>{s.personName}</span>
                      : (picking === s.id
                        ? <span className="flex-1"><SearchSelect autoFocus value="" options={assignable.map((p) => ({ value: p.id, label: p.name + (assignedNames.has(p.name) ? ' ✓' : '') }))} onPick={(id) => { const p = assignable.find((x) => x.id === id); if (p) assign(s, p) }} placeholder="pick…" sort /></span>
                        : <button onClick={() => setPicking(s.id)} className="text-[11.5px] italic flex-1 text-left" style={{ color: 'var(--muted)' }}>＋ assign</button>)}
                    {s.area !== undefined && <input defaultValue={s.area} key={'a' + s.id} onBlur={(e) => editField(s.id, { area: e.target.value.trim() })} placeholder="area" className="text-[10px] text-right bg-transparent w-20" style={{ color: 'var(--muted)', border: 'none', outline: 'none' }} />}
                    {s.personName && <button onClick={() => unassign(s)} title="Unassign" style={{ color: 'var(--muted)' }}><X size={12} /></button>}
                    <button onClick={() => delSlot(s)} title="Remove slot" style={{ color: 'var(--border)' }}><Trash2 size={11} /></button>
                  </div>
                ))}
                <button onClick={() => addSlot(g)} className="w-full text-[10.5px] py-1" style={{ color: 'var(--accent)', fontWeight: 600 }}>＋ slot</button>
              </div>
            ))}
          </div>
          {addingJob
            ? <div className="flex items-center gap-2"><input autoFocus value={newJob} onChange={(e) => setNewJob(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addJob()} placeholder="Job name (e.g. Mow Greens)" className="flex-1 px-3 py-2 rounded-lg text-sm" style={{ border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)' }} /><NavyBtn onClick={addJob} icon={Plus}>Add</NavyBtn><GhostBtn onClick={() => { setAddingJob(false); setNewJob('') }}>Cancel</GhostBtn></div>
            : <GhostBtn onClick={() => setAddingJob(true)} icon={Plus}>Add job</GhostBtn>}
        </>
      ) : (
        <div style={{ columnWidth: 260, columnGap: 11 }}>
          {byPerson.map(([name, list]) => (
            <div key={name} style={{ breakInside: 'avoid', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--surface)', marginBottom: 9, overflow: 'hidden', display: 'inline-block', width: '100%' }}>
              <div className="px-2.5 py-1.5 font-bold text-[12.5px]" style={{ background: 'var(--side)', borderBottom: '1px solid var(--border)', color: name.startsWith('—') ? 'var(--muted)' : 'var(--text)' }}>{name} <span style={{ color: 'var(--muted)', fontWeight: 600 }}>· {list.length}</span></div>
              {list.map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-2 px-2.5 py-1" style={{ borderBottom: '1px solid var(--active)' }}>
                  <span className="text-[11.5px]" style={{ color: 'var(--text)' }}>{r.course.replace(' Course', '')} · {r.assignment}</span>
                  <span className="text-[10px]" style={{ color: 'var(--muted)' }}>{r.area}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── VENDORS / SPONSORS ───────────────────────────────────────────────────────
// Sponsorship tracker: who's on board, at what tier and dollar amount, whether
// the money's in and the logo's collected — with live totals and a budget panel
// (money in vs what it's spent on). All saved on the tournament (no new table).
const VENDOR_TIERS = [
  { name: 'Platinum', bg: '#9DC3E6', fg: '#13293D' },
  { name: 'Gold', bg: '#FFE000', fg: '#3D3600' },
  { name: 'Silver', bg: '#C9CDD3', fg: '#1F2430' },
  { name: 'Bronze', bg: '#FFDF9E', fg: '#4A3410' },
  { name: 'Industry Partner', bg: '#1FA463', fg: '#ffffff' },
]
const TIER_STYLE = Object.fromEntries(VENDOR_TIERS.map((t) => [t.name, t]))
const DEFAULT_TIER_AMOUNTS = { Platinum: 0, Gold: 0, Silver: 0, Bronze: 0, 'Industry Partner': 0 }
const vid = () => 'v_' + Math.random().toString(36).slice(2, 9)
const money = (n) => `$${Number(n || 0).toLocaleString('en-US')}`
const numOf = (x) => { const n = Number(String(x ?? '').replace(/[^0-9.-]/g, '')); return isNaN(n) ? 0 : n }
// A vendor's dollar amount: their own amount if set, else the tier's price.
const vendorAmount = (v, tierAmounts) => {
  if (v.amount !== '' && v.amount != null && !isNaN(Number(v.amount))) return Number(v.amount)
  return Number(tierAmounts?.[v.tier] || 0)
}

function VendorsTab({ tournament, onSave, showToast }) {
  const data = tournament.data || {}
  const [vendors, setVendors] = useState(() => (Array.isArray(data.vendors) ? data.vendors : []))
  const [tierAmounts, setTierAmounts] = useState(() => ({ ...DEFAULT_TIER_AMOUNTS, ...(data.vendorTiers || {}) }))
  const [budget, setBudget] = useState(() => (Array.isArray(data.vendorBudget) ? data.vendorBudget
    : [{ id: vid(), label: 'Uniforms', amount: '' }, { id: vid(), label: 'Meals', amount: '' }, { id: vid(), label: 'Hotels', amount: '' }]))
  const [search, setSearch] = useState('')
  const [tierFilter, setTierFilter] = useState('all')
  const [tiersOpen, setTiersOpen] = useState(false)

  // Resync when the selected tournament changes.
  const tidRef = useRef(tournament.id)
  useEffect(() => {
    if (tidRef.current === tournament.id) return
    tidRef.current = tournament.id
    const d = tournament.data || {}
    setVendors(Array.isArray(d.vendors) ? d.vendors : [])
    setTierAmounts({ ...DEFAULT_TIER_AMOUNTS, ...(d.vendorTiers || {}) })
    setBudget(Array.isArray(d.vendorBudget) ? d.vendorBudget : [{ id: vid(), label: 'Uniforms', amount: '' }, { id: vid(), label: 'Meals', amount: '' }, { id: vid(), label: 'Hotels', amount: '' }])
  }, [tournament.id, tournament.data])

  const persist = async (patch) => {
    try { await onSave({ data: { ...(tournament.data || {}), vendors, vendorTiers: tierAmounts, vendorBudget: budget, ...patch } }) }
    catch (e) { console.error(e); showToast && showToast('Save failed') }
  }
  const commitVendors = (next) => { setVendors(next); persist({ vendors: next }) }
  const commitTiers = (next) => { setTierAmounts(next); persist({ vendorTiers: next }) }
  const commitBudget = (next) => { setBudget(next); persist({ vendorBudget: next }) }

  const addVendor = () => commitVendors([...vendors, { id: vid(), name: '', contact: '', phone: '', tier: '', amount: '', note: '', received: false, logo: false }])
  const setV = (i, patch) => setVendors((vs) => vs.map((v, j) => (j === i ? { ...v, ...patch } : v)))
  const commitV = (i, patch) => commitVendors(vendors.map((v, j) => (j === i ? { ...v, ...patch } : v)))
  const removeVendor = (i) => { if (!window.confirm('Remove this vendor?')) return; commitVendors(vendors.filter((_, j) => j !== i)) }

  // Totals.
  const totalHave = vendors.reduce((s, v) => s + vendorAmount(v, tierAmounts), 0)
  const receivedTotal = vendors.filter((v) => v.received).reduce((s, v) => s + vendorAmount(v, tierAmounts), 0)
  const outstanding = totalHave - receivedTotal
  const committed = vendors.filter((v) => v.tier).length
  const logos = vendors.filter((v) => v.logo).length
  const tierRollup = VENDOR_TIERS.map((t) => {
    const list = vendors.filter((v) => v.tier === t.name)
    return { ...t, count: list.length, sum: list.reduce((s, v) => s + vendorAmount(v, tierAmounts), 0) }
  }).filter((t) => t.count > 0)
  const budgetSum = budget.reduce((s, b) => s + numOf(b.amount), 0)
  const remaining = totalHave - budgetSum

  const shown = vendors
    .map((v, i) => ({ v, i }))
    .filter(({ v }) => tierFilter === 'all' || (tierFilter === 'prospect' ? !v.tier : v.tier === tierFilter))
    .filter(({ v }) => {
      const q = search.trim().toLowerCase()
      if (!q) return true
      return [v.name, v.contact, v.phone, v.tier, v.note].some((x) => String(x || '').toLowerCase().includes(q))
    })

  const download = () => {
    const header = ['Vendor', 'Contact', 'Phone', 'Tier', 'Amount', 'Gift / note', 'Received', 'Logo']
    const body = shown.map(({ v }) => [v.name, v.contact, v.phone, v.tier, vendorAmount(v, tierAmounts), v.note, v.received ? 'Yes' : '', v.logo ? 'Yes' : ''])
    const totals = ['TOTALS', '', '', `${committed} committed`, totalHave, '', `${money(receivedTotal)} in / ${money(outstanding)} out`, `${logos} logos`]
    const csv = [header, ...body, [], totals].map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${(tournament.name || 'tournament').replace(/[^a-z0-9]+/gi, '-')}-vendors.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    showToast && showToast('Downloaded vendor sheet')
  }

  const TierChip = ({ name }) => {
    const s = TIER_STYLE[name]
    if (!s) return <span className="text-[11px]" style={{ color: 'var(--muted)' }}>Prospect</span>
    return <span className="inline-block px-2 py-0.5 rounded text-[11px] font-bold" style={{ background: s.bg, color: s.fg }}>{name}</span>
  }
  const inp = 'border border-[color:var(--border)] rounded-lg px-2 py-1.5 text-[12px] font-body bg-[var(--surface)] text-[var(--text)]'
  const td = { padding: '6px 8px', borderBottom: '1px solid var(--border)', verticalAlign: 'middle' }
  const th = { padding: '8px', textAlign: 'left', fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.03em', color: 'var(--muted)', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap', background: 'var(--side)' }

  return (
    <div className="space-y-4">
      {/* Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <OvStat label="Total committed" value={money(totalHave)} sub={`${committed} vendor${committed === 1 ? '' : 's'}`} />
        <OvStat label="Received" value={money(receivedTotal)} sub={`${vendors.filter((v) => v.received).length} paid`} />
        <OvStat label="Outstanding" value={money(outstanding)} sub={`${vendors.filter((v) => v.tier && !v.received).length} to collect`} />
        <OvStat label="Logos in" value={`${logos}/${committed}`} sub="for signage" />
      </div>

      {/* Tier rollup */}
      {tierRollup.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {tierRollup.map((t) => (
            <span key={t.name} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] font-semibold" style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text-2)' }}>
              <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: t.bg }} />{t.name} · {t.count} · {money(t.sum)}
            </span>
          ))}
        </div>
      )}

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-2">
        <NavyBtn onClick={addVendor} icon={Plus}>Add vendor</NavyBtn>
        <GhostBtn onClick={() => setTiersOpen((o) => !o)} icon={Pencil}>Tier prices</GhostBtn>
        <GhostBtn onClick={download} icon={Download}>Download</GhostBtn>
        <div className="flex items-center gap-2 rounded-md px-3 flex-1 min-w-[160px]" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
          <Search size={15} style={{ color: 'var(--muted)' }} />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search vendor, contact…" className="flex-1 py-2 text-sm outline-none bg-transparent" style={{ color: 'var(--text)' }} />
        </div>
      </div>

      {/* Tier price editor */}
      {tiersOpen && (
        <Card>
          <p className="font-body text-[12px] font-semibold mb-2" style={{ color: 'var(--text)' }}>Set each tier's sponsorship price — every vendor on that tier uses it (unless you type a custom amount on their row).</p>
          <div className="flex flex-wrap gap-3">
            {VENDOR_TIERS.map((t) => (
              <label key={t.name} className="flex items-center gap-2">
                <TierChip name={t.name} />
                <span style={{ color: 'var(--muted)' }}>$</span>
                <input type="number" value={tierAmounts[t.name] ?? ''} onChange={(e) => setTierAmounts((ta) => ({ ...ta, [t.name]: e.target.value === '' ? '' : Number(e.target.value) }))} onBlur={() => commitTiers(tierAmounts)} className={`${inp} w-24`} />
              </label>
            ))}
          </div>
        </Card>
      )}

      {/* Tier filter */}
      <div className="flex flex-wrap gap-1.5">
        {[['all', 'All'], ...VENDOR_TIERS.map((t) => [t.name, t.name]), ['prospect', 'Prospects']].map(([k, lb]) => (
          <button key={k} onClick={() => setTierFilter(k)} className="px-2.5 py-1 rounded-full text-[12px] font-semibold" style={tierFilter === k ? { background: 'var(--accent)', color: 'var(--on-accent)' } : { background: 'var(--surface)', color: 'var(--text-2)', border: '1px solid var(--border)' }}>{lb}</button>
        ))}
      </div>

      {/* Vendor table */}
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 'max-content' }}>
            <thead>
              <tr>
                <th style={th}>Vendor</th><th style={th}>Contact</th><th style={th}>Phone</th>
                <th style={th}>Tier</th><th style={th}>Amount</th><th style={th}>Gift / note</th>
                <th style={{ ...th, textAlign: 'center' }}>Rec'd</th><th style={{ ...th, textAlign: 'center' }}>Logo</th><th style={th}></th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && (
                <tr><td colSpan={9} style={{ ...td, textAlign: 'center', color: 'var(--muted)', padding: 24 }}>{vendors.length === 0 ? 'No vendors yet — tap “Add vendor” to start.' : 'No vendors match.'}</td></tr>
              )}
              {shown.map(({ v, i }) => {
                const ts = TIER_STYLE[v.tier]
                return (
                  <tr key={v.id}>
                    <td style={td}><input value={v.name} onChange={(e) => setV(i, { name: e.target.value })} onBlur={() => persist({})} placeholder="Company" className={`${inp} w-36`} /></td>
                    <td style={td}><input value={v.contact} onChange={(e) => setV(i, { contact: e.target.value })} onBlur={() => persist({})} placeholder="Contact" className={`${inp} w-36`} /></td>
                    <td style={td}><input value={v.phone} onChange={(e) => setV(i, { phone: e.target.value })} onBlur={() => persist({})} placeholder="Phone" className={`${inp} w-32`} /></td>
                    <td style={td}>
                      <select value={v.tier} onChange={(e) => commitV(i, { tier: e.target.value })} className={inp} style={ts ? { background: ts.bg, color: ts.fg, fontWeight: 700, borderColor: ts.bg } : {}}>
                        <option value="">— Prospect —</option>
                        {VENDOR_TIERS.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
                      </select>
                    </td>
                    <td style={td}><input type="number" value={v.amount} onChange={(e) => setV(i, { amount: e.target.value })} onBlur={() => persist({})} placeholder={v.tier ? String(tierAmounts[v.tier] || 0) : '0'} className={`${inp} w-24`} /></td>
                    <td style={td}><input value={v.note} onChange={(e) => setV(i, { note: e.target.value })} onBlur={() => persist({})} placeholder="e.g. Knives" className={`${inp} w-32`} /></td>
                    <td style={{ ...td, textAlign: 'center' }}><input type="checkbox" checked={!!v.received} onChange={(e) => commitV(i, { received: e.target.checked })} style={{ width: 18, height: 18 }} /></td>
                    <td style={{ ...td, textAlign: 'center' }}><input type="checkbox" checked={!!v.logo} onChange={(e) => commitV(i, { logo: e.target.checked })} style={{ width: 18, height: 18 }} /></td>
                    <td style={{ ...td, textAlign: 'center' }}><button onClick={() => removeVendor(i)} aria-label="Remove vendor" style={{ color: 'var(--muted)' }}><Trash2 size={15} /></button></td>
                  </tr>
                )
              })}
            </tbody>
            {vendors.length > 0 && (
              <tfoot>
                <tr>
                  <td style={{ ...td, fontWeight: 800, color: 'var(--accent)', background: 'var(--active)', borderTop: '2px solid var(--border)' }}>Totals</td>
                  <td style={{ ...td, background: 'var(--active)', borderTop: '2px solid var(--border)' }} colSpan={3}><span style={{ fontSize: 12, color: 'var(--text-2)' }}>{committed} committed · {vendors.length} rows</span></td>
                  <td style={{ ...td, fontWeight: 800, background: 'var(--active)', borderTop: '2px solid var(--border)' }}>{money(totalHave)}</td>
                  <td style={{ ...td, background: 'var(--active)', borderTop: '2px solid var(--border)' }}></td>
                  <td style={{ ...td, textAlign: 'center', fontWeight: 700, background: 'var(--active)', borderTop: '2px solid var(--border)' }}>{vendors.filter((v) => v.received).length}</td>
                  <td style={{ ...td, textAlign: 'center', fontWeight: 700, background: 'var(--active)', borderTop: '2px solid var(--border)' }}>{logos}</td>
                  <td style={{ ...td, background: 'var(--active)', borderTop: '2px solid var(--border)' }}></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </Card>

      {/* Budget panel */}
      <Card>
        <div className="flex items-center justify-between mb-3">
          <p className="font-body text-base font-semibold" style={{ color: 'var(--text)' }}>Budget — where it goes</p>
          <GhostBtn onClick={() => commitBudget([...budget, { id: vid(), label: '', amount: '' }])} icon={Plus}>Add line</GhostBtn>
        </div>
        <div className="flex items-center justify-between py-1.5 px-2 rounded-md mb-2" style={{ background: 'var(--active)' }}>
          <span className="font-body text-sm font-bold" style={{ color: 'var(--accent)' }}>Money in (from vendors)</span>
          <span className="font-body text-sm font-extrabold tnum" style={{ color: 'var(--accent)' }}>{money(totalHave)}</span>
        </div>
        <div className="space-y-2">
          {budget.map((b, i) => (
            <div key={b.id} className="flex items-center gap-2">
              <input value={b.label} onChange={(e) => setBudget((bs) => bs.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} onBlur={() => persist({})} placeholder="What it's for (e.g. Uniforms)" className={`${inp} flex-1 min-w-[120px]`} />
              <span style={{ color: 'var(--muted)' }}>$</span>
              <input type="number" value={b.amount} onChange={(e) => setBudget((bs) => bs.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} onBlur={() => persist({})} placeholder="0" className={`${inp} w-28 tnum`} />
              <button onClick={() => commitBudget(budget.filter((_, j) => j !== i))} aria-label="Remove line" style={{ color: 'var(--muted)' }}><Trash2 size={15} /></button>
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between mt-3 pt-3" style={{ borderTop: '1px solid var(--border)' }}>
          <span className="font-body text-sm" style={{ color: 'var(--muted)' }}>Allocated: <b style={{ color: 'var(--text)' }}>{money(budgetSum)}</b></span>
          <span className="font-body text-base font-extrabold tnum" style={{ color: remaining < 0 ? 'var(--bad-fg)' : 'var(--good-fg, #1FA463)' }}>Remaining {money(remaining)}</span>
        </div>
      </Card>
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
// Set the site geo-fence (center + radius) so crew get auto checked-in when they
// reach the course from their My Day link.
function GeofenceSetup({ tournament, onSave, showToast }) {
  const fence = tournament?.data?.geofence || null
  const [lat, setLat] = useState(fence?.lat != null ? String(fence.lat) : '')
  const [lng, setLng] = useState(fence?.lng != null ? String(fence.lng) : '')
  const [radius, setRadius] = useState(String(fence?.radiusYd || 300))
  const [busy, setBusy] = useState(false)
  const useMyLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) { showToast && showToast('No location on this device'); return }
    setBusy(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => { setLat(pos.coords.latitude.toFixed(6)); setLng(pos.coords.longitude.toFixed(6)); setBusy(false); showToast && showToast('Center set to your location') },
      () => { setBusy(false); showToast && showToast('Could not read your location') },
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }
  const save = async () => {
    const la = parseFloat(lat), ln = parseFloat(lng), r = parseInt(radius, 10)
    if (!isFinite(la) || !isFinite(ln)) { showToast && showToast('Set a location first'); return }
    try { await onSave({ data: { ...(tournament.data || {}), geofence: { lat: la, lng: ln, radiusYd: r > 0 ? r : 300 } } }); showToast && showToast('Geo check-in saved') }
    catch (e) { console.error(e); showToast && showToast('Save failed') }
  }
  const inp = { border: '1px solid var(--border)', borderRadius: 8, padding: '7px 9px', fontSize: 13, background: 'var(--surface)', color: 'var(--text)', width: 120 }
  return (
    <Card>
      <p className="font-body text-base font-semibold" style={{ color: 'var(--text)' }}>Geo check-in</p>
      <p className="font-body text-[12px] mb-3" style={{ color: 'var(--muted)' }}>Crew get checked in automatically when they open their link on site. Stand at the course and tap “Use my location,” then set how far out counts as “here.”</p>
      <div className="flex flex-wrap items-end gap-2">
        <GhostBtn onClick={useMyLocation} disabled={busy} icon={Phone}>{busy ? 'Locating…' : 'Use my location'}</GhostBtn>
        <label className="text-[11px]" style={{ color: 'var(--muted)' }}>Lat<br /><input value={lat} onChange={(e) => setLat(e.target.value)} placeholder="38.9…" style={inp} /></label>
        <label className="text-[11px]" style={{ color: 'var(--muted)' }}>Lng<br /><input value={lng} onChange={(e) => setLng(e.target.value)} placeholder="-77.1…" style={inp} /></label>
        <label className="text-[11px]" style={{ color: 'var(--muted)' }}>Radius (yds)<br /><input value={radius} onChange={(e) => setRadius(e.target.value)} type="number" style={{ ...inp, width: 90 }} /></label>
        <NavyBtn onClick={save} icon={CheckCircle2}>Save</NavyBtn>
      </div>
      {fence?.lat != null && <p className="font-body text-[11px] mt-2" style={{ color: 'var(--muted)' }}>Current: {Number(fence.lat).toFixed(5)}, {Number(fence.lng).toFixed(5)} · {fence.radiusYd || 300} yds</p>}
    </Card>
  )
}

function CheckInTab({ tournament, people, onReload, showToast, onSave }) {
  // How the desk is scanning: 'scanner' = hardware barcode/QR scanner (types the
  // code + Enter into a focused box), 'camera' = device camera, 'off' = by hand.
  const [mode, setMode] = useState('scanner')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all') // all | here | waiting
  const [banner, setBanner] = useState(null) // { level, text }
  const [, force] = useState(0)
  // Which shift the desk is checking in for. Defaults to the current half; Jock
  // can flip it (e.g. to catch early afternoon arrivals before noon). Once he
  // flips it by hand, the auto midday roll-over stops fighting him.
  const [half, setHalf] = useState(courseHalf())
  const touchedHalf = useRef(false)
  const pickHalf = (h) => { touchedHalf.current = true; setHalf(h) }
  const lastScan = useRef({ raw: '', at: 0 }) // guard against the same badge scanned twice in a row
  const today = courseToday()
  const stats = rosterStats(people, new Date(), today, half)

  // Re-tick so "late" flips over as shift start passes, and roll the desk to the
  // afternoon shift on its own at midday (unless Jock set it himself).
  useEffect(() => { const id = setInterval(() => { force((n) => n + 1); if (!touchedHalf.current) setHalf(courseHalf()) }, 60000); return () => clearInterval(id) }, [])

  const flash = (level, text) => { setBanner({ level, text }); setTimeout(() => setBanner(null), 3500) }

  const doCode = useCallback(async (raw) => {
    // A scanner can fire the same badge twice (held trigger, bounce) before the
    // first check-in comes back — ignore an identical scan within 4 seconds.
    const t = Date.now()
    if (raw && raw === lastScan.current.raw && t - lastScan.current.at < 4000) return
    lastScan.current = { raw, at: t }
    try {
      // A badge QR now carries the portal link (/me/<token>); older badges carry
      // the plain code. Handle both. Check-in is for today's current half.
      const token = tokenFromScan(raw)
      const res = token
        ? await db.checkInByToken(tournament.id, await sha256hex(token), today, half)
        : await db.checkInByCode(tournament.id, raw, today, half)
      if (res.error) { flash('err', res.error); return }
      if (res.already) flash('warn', `${res.person.name} — already in${res.at ? ` at ${shortTime(res.at)}` : ''}`)
      else flash('ok', `✓ ${res.person.name} checked in${res.at ? ` · ${shortTime(res.at)}` : ''}`)
      await onReload()
    } catch (e) { console.error(e); flash('err', 'Check-in failed') }
  }, [tournament.id, onReload])

  const toggle = async (p) => {
    const st = personStatus(p, new Date(), today, half)
    try {
      if (st.key === 'in') { await db.setCheckIn(p.id, false, today, half); showToast(`${p.name} checked out`) }
      else { await db.setCheckIn(p.id, true, today, half); showToast(`${p.name} checked in`) }
      await onReload()
    } catch (e) { console.error(e); showToast('Failed') }
  }

  const q = search.trim().toLowerCase()
  const list = people.filter((p) => {
    const st = personStatus(p, new Date(), today, half)
    if (filter === 'here' && st.key !== 'in') return false
    if (filter === 'waiting' && st.key === 'in') return false
    if (!q) return true
    return p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q)
  }).sort((a, b) => a.name.localeCompare(b.name))

  return (
    <div className="space-y-4">
      <GeofenceSetup tournament={tournament} onSave={onSave} showToast={showToast} />
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="text-[12px] font-semibold" style={{ color: 'var(--muted)' }}>Checking in for the <span style={{ color: 'var(--text)' }}>{half === 'AM' ? 'morning' : 'afternoon'}</span> shift</div>
        <Segmented value={half} onChange={pickHalf} options={[['AM', 'Morning'], ['PM', 'Afternoon']]} />
      </div>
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

      {/* Search + filter + tap list */}
      <div className="flex items-center gap-2 rounded-md px-3" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
        <Search size={16} className="shrink-0" style={{ color: 'var(--muted)' }} />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a name to check in by hand…" className="flex-1 py-2 text-sm outline-none bg-transparent" style={{ color: 'var(--text)' }} />
        {search && <button onClick={() => setSearch('')} aria-label="Clear"><X size={15} style={{ color: 'var(--muted)' }} /></button>}
      </div>
      <Segmented value={filter} onChange={setFilter} options={[['all', 'Everyone'], ['here', 'Checked in'], ['waiting', 'Not in']]} />

      <div className="space-y-2">
        {list.map((p) => {
          const st = personStatus(p, new Date(), today, half)
          const cell = dayCheck(p, today, half)
          const inAt = cell?.in
          const method = cell?.method
          const mLabel = method === 'geo' ? 'Geo' : method === 'manual' ? 'Manual' : method === 'qr' ? 'QR' : ''
          return (
            <button key={p.id} onClick={() => toggle(p)} className="w-full rounded-lg p-3 flex items-center gap-3 text-left" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
              <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ background: st.key === 'in' ? 'var(--ok-bg)' : 'var(--track)' }}>
                {st.key === 'in' ? <CheckCircle2 size={20} style={{ color: 'var(--ok-fg)' }} /> : <Clock size={18} style={{ color: st.late ? 'var(--bad-fg)' : 'var(--muted)' }} />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="text-sm font-semibold truncate" style={{ color: 'var(--text)' }}>{p.name}</p>
                  {st.key === 'in' && mLabel && <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full shrink-0" style={method === 'geo' ? { background: '#E7F6EE', color: '#1FA463' } : method === 'manual' ? { background: '#FFF3D6', color: '#9A6B12' } : { background: 'var(--active)', color: 'var(--accent)' }}>{mLabel}</span>}
                </div>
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

// A job container that can receive a dragged person (so empty jobs accept drops).
function JobDrop({ id, children }) {
  const { setNodeRef, isOver } = useDroppable({ id })
  return <div ref={setNodeRef} style={isOver ? { background: 'var(--hover)' } : undefined}>{children}</div>
}

// One assignment row on the board — draggable by its grip handle (works with
// mouse and touch), with inline equipment/holes. Kept as its own component so
// the drag hook (useSortable) has a stable home.
function AssignRow({ a, index, person, check, equipValue, equipNames, onEquip, onHoles, onRemove }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: a.id })
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.4 : 1, position: 'relative', zIndex: isDragging ? 20 : 'auto', background: 'var(--surface)' }
  return (
    <div ref={setNodeRef} style={{ ...style, borderColor: 'var(--border-soft)' }} className="px-3 py-2 border-t first:border-t-0">
      <div className="flex items-center gap-1.5">
        <button type="button" {...attributes} {...listeners} aria-label="Drag to reorder or move" className="p-1 -ml-1 cursor-grab active:cursor-grabbing shrink-0" style={{ color: 'var(--muted)', touchAction: 'none' }}><GripVertical size={16} /></button>
        <span className="text-[11px] tabular-nums w-4 text-right shrink-0" style={{ color: 'var(--muted)' }}>{index + 1}</span>
        <span className="text-sm font-medium min-w-0 flex-1 truncate" style={{ color: 'var(--text)' }}>{person.name}</span>
        <CheckChip check={check} />
        <button onClick={onRemove} title="Unassign" className="p-1 shrink-0 hover:text-[color:var(--bad-fg)]" style={{ color: 'var(--muted)' }} aria-label="Unassign"><X size={15} /></button>
      </div>
      <div className="flex items-center gap-2 mt-1.5" style={{ paddingLeft: 28 }}>
        <span className="text-[10px] shrink-0 w-9" style={{ color: 'var(--muted)' }}>Equip</span>
        <div className="flex-1 min-w-0"><EquipCell value={equipValue} options={equipNames} onSave={onEquip} /></div>
        <span className="text-[10px] shrink-0" style={{ color: 'var(--muted)' }}>Holes</span>
        <div className="w-[42%] min-w-0"><HoleCell value={a.holes} onSave={onHoles} /></div>
      </div>
    </div>
  )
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
  const [selected, setSelected] = useState(() => new Set())
  const [selectMode, setSelectMode] = useState(false)
  const [copyOpen, setCopyOpen] = useState(false)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))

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

  // Reset multi-select / copy UI when the day or shift changes.
  useEffect(() => { setSelected(new Set()); setSelectMode(false); setCopyOpen(false) }, [dsId])

  // Optimistic updates — change local state instantly and write in the
  // background, re-syncing from the server only if a write fails. No full
  // refetch per click, so the board stays snappy even on a slow connection.
  const patchLocal = (id, patch) => setAssigns((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)))

  const assign = async (personId, jobId) => {
    if (!dsId) return
    const pos = dsAssigns.filter((a) => a.jobId === jobId).length
    const tempId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    setAssigns((prev) => [...prev, { id: tempId, personId, dayShiftId: dsId, jobId, equipmentId: null, holes: [], position: pos }])
    try {
      const made = await db.assignPerson(tournament.id, dsId, jobId, personId, pos)
      setAssigns((prev) => prev.map((a) => (a.id === tempId ? made : a)))
    } catch (e) { console.error(e); showToast('Could not assign'); setAssigns((prev) => prev.filter((a) => a.id !== tempId)) }
  }
  const removeAssign = async (id) => {
    const snapshot = assigns
    setAssigns((prev) => prev.filter((a) => a.id !== id))
    try { await db.unassign(id) } catch (e) { console.error(e); setAssigns(snapshot) }
  }
  const saveHoles = async (a, holes) => {
    patchLocal(a.id, { holes: holes || [] })
    try { await db.updateAssignment(a.id, { holes }) } catch (e) { console.error(e); showToast('Could not save holes'); reloadAssigns() }
  }
  const pickEquip = async (a, name) => {
    const clean = String(name || '').trim()
    const existing = clean ? equip.find((e) => e.name.toLowerCase() === clean.toLowerCase()) : null
    let equipmentId = existing ? existing.id : null
    if (equipmentId || !clean) patchLocal(a.id, { equipmentId })
    try {
      if (clean && !equipmentId) {
        const made = await db.addEquipment(tournament.id, clean)
        if (made) { equipmentId = made.id; setEquip((prev) => (prev.some((e) => e.id === made.id) ? prev : [...prev, made])) }
      }
      patchLocal(a.id, { equipmentId })
      await db.updateAssignment(a.id, { equipmentId })
    } catch (e) { console.error(e); reloadAssigns() }
  }
  // Drag-and-drop: reorder within a job, or drop onto another job to reassign.
  const onDragEnd = (event) => {
    const { active, over } = event
    if (!over || active.id === over.id) return
    const a = assigns.find((x) => x.id === active.id)
    if (!a) return
    const overAssign = assigns.find((x) => x.id === over.id)
    let targetJobId = overAssign ? overAssign.jobId : (typeof over.id === 'string' && over.id.startsWith('job-') ? over.id.slice(4) : null)
    if (!targetJobId) return
    const sourceJobId = a.jobId
    const targetList = dsAssigns.filter((x) => x.jobId === targetJobId && x.id !== a.id).sort((x, y) => x.position - y.position)
    let insertAt = targetList.length
    if (overAssign && overAssign.jobId === targetJobId) {
      const k = targetList.findIndex((x) => x.id === overAssign.id)
      if (k >= 0) insertAt = k
    }
    if (sourceJobId === targetJobId && insertAt === dsAssigns.filter((x) => x.jobId === targetJobId).sort((x, y) => x.position - y.position).findIndex((x) => x.id === a.id)) return
    const newList = [...targetList]
    newList.splice(insertAt, 0, a)
    const changes = []
    newList.forEach((x, idx) => {
      const jobChanged = x.id === a.id && sourceJobId !== targetJobId
      if (x.position !== idx || jobChanged) changes.push({ id: x.id, patch: jobChanged ? { position: idx, jobId: targetJobId } : { position: idx } })
    })
    if (sourceJobId !== targetJobId) {
      dsAssigns.filter((x) => x.jobId === sourceJobId && x.id !== a.id).sort((x, y) => x.position - y.position)
        .forEach((x, idx) => { if (x.position !== idx) changes.push({ id: x.id, patch: { position: idx } }) })
    }
    if (!changes.length) return
    setAssigns((prev) => prev.map((x) => { const c = changes.find((ch) => ch.id === x.id); return c ? { ...x, ...c.patch } : x }))
    Promise.all(changes.map((c) => db.updateAssignment(c.id, c.patch))).catch((e) => { console.error(e); reloadAssigns() })
  }

  // Assign everyone currently selected to one job, in a single insert.
  const assignManyTo = async (jobId) => {
    if (!dsId || !selected.size || !jobId) return
    const ids = [...selected]
    const startPos = dsAssigns.filter((a) => a.jobId === jobId).length
    const temps = ids.map((pid, i) => ({ id: `tmp-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`, personId: pid, dayShiftId: dsId, jobId, equipmentId: null, holes: [], position: startPos + i }))
    setAssigns((prev) => [...prev, ...temps])
    setSelected(new Set()); setSelectMode(false)
    try {
      const made = await db.assignMany(tournament.id, dsId, jobId, ids, startPos)
      setAssigns((prev) => [...prev.filter((a) => !temps.some((t) => t.id === a.id)), ...made])
    } catch (e) { console.error(e); showToast('Could not assign'); setAssigns((prev) => prev.filter((a) => !temps.some((t) => t.id === a.id))) }
  }
  const toggleSelected = (pid) => setSelected((prev) => { const n = new Set(prev); n.has(pid) ? n.delete(pid) : n.add(pid); return n })

  // Copy another day/shift's assignments onto this one (fills the gaps).
  const copyFrom = async (sourceDsId) => {
    if (!dsId) return
    setCopyOpen(false)
    try {
      const made = await db.copyDayShiftAssignments(tournament.id, sourceDsId, dsId)
      if (made.length) setAssigns((prev) => [...prev, ...made])
      showToast(made.length ? `Copied ${made.length} ${made.length === 1 ? 'person' : 'people'}` : 'Nothing to copy — everyone here already has a job')
    } catch (e) { console.error(e); showToast('Could not copy') }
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
  const copySources = sched.dayShifts
    .map((ds) => {
      const d = sched.days.find((x) => x.id === ds.dayId)
      const sh = sched.shifts.find((x) => x.id === ds.shiftId)
      return { id: ds.id, label: `${d?.label || dayShort(d?.date)} · ${sh?.name || 'Shift'}`, count: assigns.filter((a) => a.dayShiftId === ds.id).length }
    })
    .filter((s) => s.id !== dsId && s.count > 0)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {dsId && copySources.length > 0 && (
          <div className="relative">
            <GhostBtn onClick={() => setCopyOpen((v) => !v)} icon={Copy}>Copy a day</GhostBtn>
            {copyOpen && (
              <div className="absolute z-30 mt-1 w-56 rounded-lg py-1 shadow-lg" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
                <p className="px-3 py-1.5 text-[11px]" style={{ color: 'var(--muted)' }}>Copy people from…</p>
                {copySources.map((s) => (
                  <button key={s.id} onClick={() => copyFrom(s.id)} className="w-full text-left px-3 py-2 text-sm flex items-center justify-between gap-2 hover:bg-[color:var(--hover)]" style={{ color: 'var(--text)' }}>
                    <span className="truncate">{s.label}</span><span className="text-xs tabular-nums shrink-0" style={{ color: 'var(--muted)' }}>{s.count}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <GhostBtn onClick={printBoard} icon={Printer}>Print for tables</GhostBtn>
        <a href={`${origin}/tournament-board`} target="_blank" rel="noopener noreferrer" className="h-8 px-3 rounded-md text-sm font-semibold inline-flex items-center gap-1.5 no-underline" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}><Tv size={15} /> Open TV board</a>
      </div>

      <DayPicker days={sched.days} value={date} onPick={setDate} />
      {sched.shifts.length > 0 && <Segmented value={shiftId} onChange={setShiftId} options={sched.shifts.map((s) => [s.id, s.name || 'Shift'])} />}

      <p className="text-[12px]" style={{ color: 'var(--muted)' }}>{day?.label} · {shiftName(shiftId)} · {dsAssigns.length} on this shift{!dsActive && <span className="ml-2 font-semibold" style={{ color: 'var(--warn-fg)' }}>(shift off this day)</span>}</p>

      {/* Not assigned */}
      <Card>
        <div className="flex items-center justify-between mb-1.5 gap-2">
          <div className="flex items-baseline gap-2 min-w-0">
            <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>Not assigned</p>
            <span className="text-xs tabular-nums" style={{ color: 'var(--muted)' }}>{notAssigned.length}</span>
          </div>
          {notAssigned.length > 0 && (
            <button onClick={() => { setSelectMode((v) => !v); setSelected(new Set()) }} className="text-xs font-semibold shrink-0" style={{ color: selectMode ? 'var(--muted)' : 'var(--teal-text)' }}>
              {selectMode ? 'Cancel' : 'Select multiple'}
            </button>
          )}
        </div>
        {notAssigned.length === 0 ? <p className="text-xs" style={{ color: 'var(--muted)' }}>Everyone on the roster has a job this shift.</p> : (
          <div>
            {notAssigned.map((p) => (
              <div key={p.id} className="flex items-center gap-2 py-1.5 border-t first:border-t-0" style={{ borderColor: 'var(--border-soft)' }}>
                {selectMode && (
                  <button onClick={() => toggleSelected(p.id)} className="shrink-0 p-0.5" style={{ color: selected.has(p.id) ? 'var(--accent)' : 'var(--muted)' }} aria-label="Select">
                    {selected.has(p.id) ? <CheckSquare size={18} /> : <Square size={18} />}
                  </button>
                )}
                <span className="text-sm min-w-0 flex-1 truncate" style={{ color: 'var(--text)' }}>{p.name}{p.role === 'Volunteer' && <span className="text-[11px]" style={{ color: 'var(--muted)' }}> · volunteer</span>}</span>
                {!selectMode && <div className="w-40 shrink-0"><SearchSelect value="" options={jobs.map((j) => ({ value: j.id, label: j.name }))} onPick={(jid) => assign(p.id, jid)} placeholder="Assign…" sort={false} /></div>}
              </div>
            ))}
          </div>
        )}
        {selectMode && selected.size > 0 && (
          <div className="flex items-center gap-2 mt-3 pt-3" style={{ borderTop: '1px solid var(--border-soft)' }}>
            <span className="text-xs font-semibold shrink-0" style={{ color: 'var(--text)' }}>{selected.size} selected</span>
            <div className="flex-1 min-w-0"><SearchSelect value="" options={jobs.map((j) => ({ value: j.id, label: j.name }))} onPick={(jid) => assignManyTo(jid)} placeholder="Assign all to…" sort={false} /></div>
          </div>
        )}
      </Card>

      <p className="text-[11px]" style={{ color: 'var(--muted)' }}>Drag the <GripVertical size={12} className="inline align-text-bottom" /> handle to reorder, or onto another job to move someone.</p>

      {/* Jobs */}
      <DndContext sensors={sensors} collisionDetection={closestCorners} onDragEnd={onDragEnd}>
        <div className="space-y-2.5">
          {jobs.map((jb) => {
            const list = dsAssigns.filter((a) => a.jobId === jb.id).sort((x, y) => x.position - y.position)
            const lead = jb.teamLeadId ? peopleById[jb.teamLeadId] : null
            const meta = [lead ? `Lead: ${lead.name}` : null, jb.meetAt ? `Meet: ${jb.meetAt}` : null].filter(Boolean).join('  ·  ')
            return (
              <div key={jb.id} className="rounded-lg overflow-hidden" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
                <div className="flex items-baseline justify-between gap-3 px-3.5 py-2.5" style={{ borderBottom: list.length ? '1px solid var(--border)' : 'none' }}>
                  <div className="flex items-baseline gap-2 min-w-0">
                    <h3 className="text-[15px] font-semibold truncate" style={{ color: 'var(--text)' }}>{jb.name}</h3>
                    <span className="text-xs tabular-nums shrink-0" style={{ color: 'var(--muted)' }}>{list.length}</span>
                  </div>
                  {meta && <span className="text-[11px] truncate shrink-0 max-w-[55%] text-right" style={{ color: 'var(--muted)' }}>{meta}</span>}
                </div>
                <SortableContext items={list.map((a) => a.id)} strategy={verticalListSortingStrategy}>
                  <JobDrop id={`job-${jb.id}`}>
                    {list.length === 0 ? (
                      <p className="text-xs px-3.5 py-4" style={{ color: 'var(--muted)' }}>No one assigned — drop someone here</p>
                    ) : list.map((a, i) => {
                      const p = peopleById[a.personId] || { name: '—' }
                      const check = assignmentCheck({ holes: a.holes, equipmentId: a.equipmentId, others: list.filter((o) => o.id !== a.id).map((o) => ({ personName: peopleById[o.personId]?.name || '', equipmentId: o.equipmentId })) })
                      return (
                        <AssignRow key={a.id} a={a} index={i} person={p} check={check}
                          equipValue={a.equipmentId ? (equipById[a.equipmentId]?.name || '') : ''} equipNames={equipNames}
                          onEquip={(name) => pickEquip(a, name)} onHoles={(holes) => saveHoles(a, holes)} onRemove={() => removeAssign(a.id)} />
                      )
                    })}
                  </JobDrop>
                </SortableContext>
              </div>
            )
          })}
        </div>
      </DndContext>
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

// Volunteer handbook — upload one document (a PDF or PowerPoint) that volunteers
// open from their phones. No in-app page building: whatever is uploaded here is
// the handbook, served from the public /handbook link (and QR) in Setup.
function HandbookTab({ tournament, onSave, showToast }) {
  const [busy, setBusy] = useState(false)
  const [drag, setDrag] = useState(false)
  const inputRef = useRef(null)
  const file = tournament.data?.handbook?.file || null
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const handbookLink = `${origin}/handbook?t=${tournament.id}`

  const pick = async (f) => {
    if (!f) return
    if (!/\.(pdf|ppt|pptx|key|doc|docx)$/i.test(f.name)) { showToast?.('Please choose a PDF or PowerPoint file.'); return }
    if (f.size > 40 * 1024 * 1024) { showToast?.('That file is over 40 MB — please upload a smaller PDF.'); return }
    setBusy(true)
    try {
      const prev = tournament.data?.handbook?.file
      const rec = await db.uploadPlaybookFile(f)
      await onSave({ data: { ...tournament.data, handbook: { file: { ...rec, size: f.size, uploadedAt: new Date().toISOString() } } } })
      if (prev?.path && prev.path !== rec.path) { try { await db.deletePlaybookFile(prev.path) } catch { /* ignore */ } }
      showToast?.('Handbook uploaded.')
    } catch (e) { console.error(e); showToast?.('Upload failed — please try again.') }
    finally { setBusy(false) }
  }

  const remove = async () => {
    const prev = file
    try {
      await onSave({ data: { ...tournament.data, handbook: {} } })
      if (prev?.path) { try { await db.deletePlaybookFile(prev.path) } catch { /* ignore */ } }
      showToast?.('Handbook removed.')
    } catch (e) { console.error(e); showToast?.('Could not remove — please try again.') }
  }

  const isPdf = file && (file.kind === 'pdf' || /\.pdf$/i.test(file.name || ''))
  const sizeMb = file?.size ? `${(file.size / 1048576).toFixed(1)} MB` : ''

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold" style={{ color: 'var(--text)' }}>Volunteer handbook</h2>
        <p className="text-sm mt-0.5" style={{ color: 'var(--muted)' }}>Upload your handbook as a PDF or PowerPoint. Whatever you upload here is what volunteers see when they open the handbook link.</p>
      </div>

      <input ref={inputRef} type="file" accept=".pdf,.ppt,.pptx,.key,.doc,.docx,application/pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) pick(f) }} />

      {file ? (
        <Card>
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-md shrink-0 flex items-center justify-center" style={{ background: 'var(--active)', color: 'var(--accent)', fontWeight: 700, fontSize: 12 }}>{isPdf ? 'PDF' : 'DOC'}</div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold truncate" style={{ color: 'var(--text)' }}>{file.name || 'Handbook'}</p>
              <p className="text-xs" style={{ color: 'var(--muted)' }}>{[sizeMb, file.uploadedAt ? `uploaded ${new Date(file.uploadedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}` : ''].filter(Boolean).join(' · ')}</p>
            </div>
            <a href={file.url} target="_blank" rel="noopener noreferrer" className="h-8 px-3 rounded-md text-sm font-semibold inline-flex items-center gap-1.5 no-underline shrink-0" style={{ background: 'var(--surface)', color: 'var(--text-2)', border: '1px solid var(--border)' }}><Download size={15} /> Open</a>
          </div>
          <div className="flex items-center gap-2 mt-3">
            <NavyBtn onClick={() => inputRef.current?.click()} disabled={busy} icon={Upload}>{busy ? 'Uploading…' : 'Replace file'}</NavyBtn>
            <GhostBtn onClick={remove} disabled={busy} icon={Trash2}>Remove</GhostBtn>
          </div>
        </Card>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f) pick(f) }}
          disabled={busy}
          className="w-full rounded-lg p-10 flex flex-col items-center justify-center text-center disabled:opacity-60"
          style={{ background: drag ? 'var(--active)' : 'var(--surface)', border: `2px dashed ${drag ? 'var(--accent)' : 'var(--border)'}` }}
        >
          <Upload size={28} style={{ color: 'var(--accent)' }} />
          <p className="text-sm font-semibold mt-3" style={{ color: 'var(--text)' }}>{busy ? 'Uploading…' : 'Upload handbook'}</p>
          <p className="text-xs mt-1" style={{ color: 'var(--muted)' }}>Tap to choose a file, or drag one here · PDF or PowerPoint · up to 40 MB</p>
        </button>
      )}

      <Card>
        <p className="text-sm font-semibold mb-1" style={{ color: 'var(--text)' }}>Volunteer link</p>
        <p className="text-xs mb-3" style={{ color: 'var(--muted)' }}>Volunteers open the handbook here (same link and QR code in Setup → Links).</p>
        <div className="flex items-center gap-2">
          <a href={handbookLink} target="_blank" rel="noopener noreferrer" className="h-8 px-3 rounded-md text-sm font-semibold inline-flex items-center gap-1.5 no-underline" style={{ background: 'var(--surface)', color: 'var(--text-2)', border: '1px solid var(--border)' }}><Link2 size={15} /> Open volunteer view</a>
          <GhostBtn onClick={() => { try { navigator.clipboard.writeText(handbookLink); showToast?.('Link copied.') } catch { /* ignore */ } }} icon={Copy}>Copy link</GhostBtn>
        </div>
      </Card>
    </div>
  )
}
