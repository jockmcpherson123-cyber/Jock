'use client'

// The live crew board — a read-only, TV-optimized view of today's Whiteboard for
// the shop screen. It fetches today's jobs, then subscribes to Realtime so any
// change made on an iPad shows up here within a second, no refresh needed. Big
// type, high contrast, and it rolls over to the new day on its own overnight.
import { useState, useEffect, useCallback, useRef, useLayoutEffect, useMemo } from 'react'
import * as db from '@/lib/db'
import { readTranslations, txGet } from '@/lib/translate'
import { toEs } from '@/lib/es'
import { fetchCurrent } from '@/lib/weather'
import { localDateISO } from '@/lib/dates'
import { directionForJob, stepLabel, surfaceKind } from '@/lib/mowdir'
import MowFlat from '@/components/MowFlat'
import HoleMap from '@/components/HoleMap'

import { FOREST, FERN, GOLD } from '@/lib/theme'

// Local calendar date so the board rolls over at local midnight, not UTC
// midnight (which is early evening in US timezones).
const todayStr = () => localDateISO()
const prettyDay = (d, lang) => new Date(`${d}T00:00:00`).toLocaleDateString(lang === 'es' ? 'es-ES' : 'en-US', { weekday: 'long', month: 'long', day: 'numeric' })

// Spanish for the board's fixed labels (the job text itself is AI-translated).
const ES = {
  'Crew Board': 'Tablero de Trabajo',
  Afternoon: 'Tarde', Later: 'Más tarde',
  'Direction of cut': 'Dirección de corte',
  Unassigned: 'Sin asignar',
  'Loading the board…': 'Cargando el tablero…',
  "Couldn't load the board.": 'No se pudo cargar el tablero.',
  job: 'trabajo', jobs: 'trabajos', on: 'en labor',
  'No jobs posted yet today.': 'No hay trabajos publicados hoy.',
  "Today's Cut": 'Corte de hoy',
}
const SLOT_ES = { '1': 'Trabajos 1', '2': 'Trabajos 2', '3': 'Trabajos 3', '4': 'Trabajos 4' }
const SLOT_SHORT = { '1': '1st', '2': '2nd', '3': '3rd', '4': '4th' }

// A person's board color (matches the Workboard's Crew view): own hex, else
// their group's color, else a neutral.
const CB_GROUP_COLORS = { Greens: '#2E7D4F', Fairways: '#2F6FB0', Tees: '#C27C0E', Rough: '#7A5C3E', Bunkers: '#D9A441', Details: '#8B5CF6', Equipment: '#0E7490', Irrigation: '#2563EB', Other: '#64748B' }
const cbHex = (v) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(v || '').trim())
const cbPersonColor = (crew, name) => { const c = (crew && crew[name]) || {}; if (cbHex(c.color)) return c.color; if (c.group && CB_GROUP_COLORS[c.group]) return CB_GROUP_COLORS[c.group]; return '#8AA394' }

// `pub` (a club key) turns this into the no-login phone view: it reads today's
// board from the public /api/crew endpoint and polls instead of using Realtime.
export default function CrewBoard({ pub = null, initial = null }) {
  const [date, setDate] = useState(initial?.date || todayStr())
  // Optional ?course=Blue in the URL sets the starting course; the on-screen
  // All / Blue / Gold toggle can switch it live on the screen too.
  const [course, setCourse] = useState(() => (typeof window !== 'undefined' ? (new URLSearchParams(window.location.search).get('course') || '') : ''))
  const [tasks, setTasks] = useState(initial?.tasks || [])
  const [club, setClub] = useState(initial?.clubName || '')
  const [crew, setCrew] = useState(initial?.crew || {})
  const [tx, setTx] = useState({})
  const [location, setLocation] = useState(initial?.location || null)
  const [weather, setWeather] = useState(null)
  const [boardMessage, setBoardMessage] = useState(initial?.boardMessage || '')
  const [courseInfo, setCourseInfo] = useState(initial?.courseInfo || {})
  const [clock, setClock] = useState('')
  const [status, setStatus] = useState(initial?.tasks ? 'ok' : 'loading') // loading | ok | error
  const [live, setLive] = useState(false)
  // Whole-board language toggle (independent of each person's own language).
  const [lang] = useState('en')
  // Board layout: grouped by job (default) or one card per person (Crew). A TV
  // can be pinned to the Crew layout with ?view=crew (or ?layout=crew) in its URL.
  const [view] = useState(() => {
    if (typeof window === 'undefined') return 'jobs'
    const sp = new URLSearchParams(window.location.search)
    const v = (sp.get('view') || sp.get('layout') || '').toLowerCase()
    return v === 'crew' ? 'crew' : 'jobs'
  })
  const T = (en) => (lang === 'es' ? (ES[en] || en) : en)
  // Dynamic text (job names, notes, message): prefer an AI translation if one is
  // cached, otherwise fall back to the built-in Spanish dictionary so it still
  // flips without an AI key.
  const D = (x) => (lang === 'es' ? (txGet(tx, 'es', x) || toEs(x)) : x)
  // §4b: a person borrowed from the other course gets their home-course tag.
  const borrowTag = (nm) => { const hc = crew[nm] && crew[nm].course; return (course && hc && hc !== course) ? hc : '' }
  // Each name's left edge is their home-course colour (blue crew / gold borrowed).
  const crewEdge = (nm) => { const cn = crew[nm] && crew[nm].course; const c = (courseInfo.courses || []).find((x) => x && x.name === cn); return (c && c.color) || '#3F6B4E' }
  const dateRef = useRef(date)
  useEffect(() => { dateRef.current = date }, [date])

  // The shop TV can't scroll, so shrink the whole board just enough to fit the
  // screen as more rounds/jobs get added — everything always stays on one page.
  const fitWrapRef = useRef(null)
  const fitContentRef = useRef(null)
  useLayoutEffect(() => {
    const fit = () => {
      const wrap = fitWrapRef.current, content = fitContentRef.current
      if (!wrap || !content) return
      const availW = wrap.clientWidth, availH = wrap.clientHeight
      if (!availW || !availH) return
      // Lay the board out WIDER than the screen (availW / scale), then scale it
      // back down to the screen width — so it always fills the full width, and
      // shrinks only as much as needed to fit the height. Converges in a few
      // passes because a wider layout reflows into more/shorter columns.
      content.style.transformOrigin = 'top left'
      let scale = 1
      for (let i = 0; i < 10; i++) {
        content.style.width = Math.round(availW / scale) + 'px'
        const ch = content.scrollHeight
        const target = Math.min(1, availH / (ch || 1))
        if (Math.abs(target - scale) < 0.005) { scale = target; break }
        scale = scale + (target - scale) * 0.7
      }
      content.style.width = Math.round(availW / scale) + 'px'
      if (content.scrollHeight * scale > availH + 1) scale = availH / content.scrollHeight
      scale = Math.max(0.2, Math.min(1, scale))
      content.style.width = Math.round(availW / scale) + 'px'
      content.style.transform = `scale(${scale})`
    }
    fit()
    const ro = new ResizeObserver(fit)
    if (fitWrapRef.current) ro.observe(fitWrapRef.current)
    window.addEventListener('resize', fit)
    const t = setTimeout(fit, 350) // catch late layout (fonts, hole SVG)
    return () => { ro.disconnect(); window.removeEventListener('resize', fit); clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, tx, boardMessage, course])

  const load = useCallback(async (d) => {
    try {
      if (pub) {
        const params = new URLSearchParams({ view: 'board', k: pub, date: d })
        if (course) params.set('course', course)
        const r = await fetch(`/api/crew?${params.toString()}`, { cache: 'no-store' })
        if (r.status === 401) { setStatus('denied'); return }
        if (!r.ok) throw new Error('load failed')
        const j = await r.json()
        setTasks(j.tasks || [])
        setClub(j.club || ''); setCrew(j.crew || {}); setBoardMessage(j.boardMessage || ''); setLocation(j.location || null); setCourseInfo(j.courseInfo || {})
        setStatus('ok')
      } else {
        const t = await db.fetchCrewTasks(d, d)
        setTasks(t)
        setStatus('ok')
      }
    } catch (e) {
      console.error(e)
      setStatus('error')
    }
  }, [pub, course])

  // Club name, crew languages, location + shop message — refreshed every 30s so
  // the TV picks up setting changes (e.g. a new shop message) without a reload.
  useEffect(() => {
    if (pub) return // phone view gets club/crew/message/location from load()
    let cancelled = false
    const pull = async () => {
      try {
        const s = await db.fetchSettings()
        if (cancelled) return
        setClub(s.courseInfo?.clubName || '')
        setCrew(s.courseInfo?.crew || {})
        setLocation(s.location || null)
        setBoardMessage(s.courseInfo?.boardMessage || '')
        setCourseInfo(s.courseInfo || {})
      } catch (e) { console.error(e) }
    }
    pull()
    const id = setInterval(pull, 30000)
    return () => { cancelled = true; clearInterval(id) }
  }, [pub])

  // Live weather for the header, refreshed every 10 minutes.
  useEffect(() => {
    if (location?.lat == null) return
    let cancelled = false
    const pull = async () => { try { const w = await fetchCurrent(location.lat, location.lng); if (!cancelled) setWeather(w) } catch (e) { console.error(e) } }
    pull()
    const id = setInterval(pull, 600000)
    return () => { cancelled = true; clearInterval(id) }
  }, [location])

  // Translate each person's jobs into their language (AI, cached). When the whole
  // board is flipped to Spanish, force every task's language to 'es' so all the
  // job text comes back translated regardless of each person's own setting.
  const effCrew = useMemo(() => {
    if (lang !== 'es') return crew
    const forced = { ...crew }
    ;(tasks || []).forEach((t) => { if (t.assignee) forced[t.assignee] = { ...(crew[t.assignee] || {}), lang: 'es' } })
    return forced
  }, [lang, crew, tasks])
  const crewSig = JSON.stringify(effCrew || {})
  useEffect(() => {
    let cancelled = false
    readTranslations(tasks, effCrew).then((m) => { if (!cancelled) setTx(m) }).catch(() => {})
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, crewSig])

  // Load the day, and reload whenever the date rolls over.
  useEffect(() => { load(date) }, [date, load])

  // Live updates. The signed-in TV uses Realtime; the no-login phone view can't,
  // so it polls every 20s instead.
  useEffect(() => {
    if (pub) {
      setLive(true)
      const id = setInterval(() => load(dateRef.current), 20000)
      return () => clearInterval(id)
    }
    let unsub = () => {}
    try {
      unsub = db.subscribeCrewTasks(() => load(dateRef.current))
      setLive(true)
    } catch (e) { console.error(e); setLive(false) }
    // Fallback: re-fetch every 60s in case a Realtime event is missed.
    const id = setInterval(() => load(dateRef.current), 60000)
    return () => { clearInterval(id); try { unsub() } catch (e) { /* noop */ } }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pub])

  // Reload the whole page at 03:00 each night so a TV left on for weeks stays
  // fresh (new day, any deploy, cleared memory).
  useEffect(() => {
    const id = setInterval(() => {
      const now = new Date()
      if (now.getHours() === 3 && now.getMinutes() === 0) { try { window.location.reload() } catch (e) { /* noop */ } }
    }, 60000)
    return () => clearInterval(id)
  }, [])

  // Tick the clock and roll the day over at midnight.
  useEffect(() => {
    const tick = () => {
      const now = new Date()
      setClock(now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }))
      const t = todayStr()
      if (t !== dateRef.current) setDate(t)
    }
    tick()
    const id = setInterval(tick, 15000)
    return () => clearInterval(id)
  }, [])

  // Scope to this TV's course (its own jobs plus property-wide ones); no course
  // param = whole property.
  const shown = course ? tasks.filter((t) => t.course === course || !t.course) : tasks
  const courseNames = (courseInfo?.courses || []).map((c) => c && c.name).filter(Boolean)

  // Group by job (one bubble each), split into rounds — 1st / 2nd / 3rd jobs —
  // so the day's later work shows as its own section on the board.
  const bySlot = {}
  shown.forEach((t) => { const s = t.slot || '1'; const k = t.job || '—'; (bySlot[s] = bySlot[s] || {}); (bySlot[s][k] = bySlot[s][k] || []).push(t) })
  const SLOT_LABELS = { '1': '1st Jobs', '2': '2nd Jobs', '3': '3rd Jobs', '4': '4th Jobs' }
  const slotsPresent = ['1', '2', '3', '4'].filter((k) => bySlot[k] && Object.keys(bySlot[k]).length)

  // Crew layout — one card per person, jobs in slot order.
  const slotRank = (s) => ['1', '2', '3', '4'].indexOf(String(s || '1'))
  const cbByPerson = {}
  shown.forEach((t) => { if (t.assignee) (cbByPerson[t.assignee] = cbByPerson[t.assignee] || []).push(t) })
  Object.values(cbByPerson).forEach((l) => l.sort((a, b) => slotRank(a.slot) - slotRank(b.slot) || (a.sort || 0) - (b.sort || 0)))
  const cbNames = Object.keys(cbByPerson).sort((a, b) => a.localeCompare(b))

  // §7 right-panel mow clocks: one per surface that has a direction today.
  const mowAreas = []
  { const seen = new Set(); slotsPresent.forEach((sk) => Object.keys(bySlot[sk]).forEach((jk) => { const cn = bySlot[sk][jk][0]?.course || course || ''; const dir = directionForJob(courseInfo, cn, jk, date); const label = dir && dir.surface && (dir.surface.label || dir.surface.key); if (dir && label && !seen.has(label)) { seen.add(label); mowAreas.push({ surface: label, step: dir.step }) } })) }
  const ZONE = { '1': '1st jobs', '2': '2nd jobs', '3': '3rd jobs', '4': '4th jobs' }
  const TIMEL = { '1': 'Morning', '2': 'Afternoon', '3': 'Later', '4': 'Later' }
  const cap = (s) => { const t = s == null ? '' : String(s); return t ? t.charAt(0).toUpperCase() + t.slice(1) : t }

  return (
    <div style={{ height: '100vh', overflow: 'hidden', display: 'flex', flexDirection: 'column', background: '#FFFFFF', color: '#1A1F36', fontFamily: 'Inter, system-ui, -apple-system, sans-serif' }}>
      <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
        {/* MAIN — zones, 1st on top then 2nd under, each in up to 3 columns */}
        <div ref={fitWrapRef} style={{ flex: 1, minWidth: 0, overflow: 'hidden', padding: '1.2vw 1.4vw' }}>
          {status === 'loading' ? (
            <div style={{ textAlign: 'center', padding: '12vh 0', color: '#687385', fontSize: '1.8vw' }}>{T('Loading the board…')}</div>
          ) : status === 'denied' ? (
            <div style={{ textAlign: 'center', padding: '12vh 0', color: '#B42318', fontSize: '1.6vw' }}>This board link is invalid or expired.<br />Ask for a fresh QR code.</div>
          ) : status === 'error' ? (
            <div style={{ textAlign: 'center', padding: '10vh 0', color: '#B42318', fontSize: '1.6vw' }}>Couldn&apos;t load the board.</div>
          ) : shown.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '14vh 0', color: '#687385', fontSize: '2vw' }}>{T('No jobs posted yet today.')}</div>
          ) : (
            <div ref={fitContentRef} style={{ transformOrigin: 'top left' }}>
              {slotsPresent.map((sk, zi) => {
                const groups = bySlot[sk]
                const jkeys = Object.keys(groups).sort((a, b) => groups[b].length - groups[a].length || a.localeCompare(b))
                const onN = Object.values(groups).reduce((n, g) => n + g.filter((t) => t.assignee).length, 0)
                const cols = Math.min(3, Math.max(1, jkeys.length))
                return (
                  <div key={sk} style={{ marginTop: zi > 0 ? '1.1vw' : 0, paddingTop: zi > 0 ? '1vw' : 0, borderTop: zi > 0 ? '2px solid #E3E8EE' : 'none' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, paddingBottom: 8, marginBottom: '0.8vw' }}>
                      <span style={{ width: '1.9vw', height: '1.9vw', minWidth: 28, minHeight: 28, borderRadius: '50%', background: '#1E3A5F', color: '#fff', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.05vw' }}>{sk}</span>
                      <span style={{ fontSize: 'clamp(16px,1.5vw,26px)', fontWeight: 800, color: '#1A1F36' }}>{ZONE[sk]}</span>
                      <span style={{ fontSize: 'clamp(12px,1vw,18px)', color: '#687385' }}>{TIMEL[sk]}</span>
                      <div style={{ flex: 1 }} />
                      <span style={{ fontSize: 'clamp(12px,1vw,18px)', color: '#687385', fontWeight: 700 }}>{jkeys.length} jobs · {onN} on</span>
                    </div>
                    <div style={{ columnCount: cols, columnGap: '1vw' }}>
                      {jkeys.map((jk) => {
                        const list = groups[jk]
                        const esName = txGet(tx, 'es', jk)
                        const groupNoteVal = (list.find((t) => (t.groupNote || '').trim()) || {}).groupNote || ''
                        const esNote = groupNoteVal ? txGet(tx, 'es', groupNoteVal) : ''
                        return (
                          <div key={jk} style={{ breakInside: 'avoid', marginBottom: '0.9vw', background: '#fff', border: '1px solid #E3E8EE', borderRadius: 10, overflow: 'hidden' }}>
                            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, padding: '0.4vw 0.7vw', borderBottom: '1px solid #EEF1F5' }}>
                              <span style={{ fontSize: 'clamp(14px,1.25vw,22px)', fontWeight: 800, color: '#1A1F36', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{jk}</span>
                              {esName && <span style={{ fontSize: 'clamp(11px,0.95vw,17px)', color: '#0F766E', fontStyle: 'italic', whiteSpace: 'nowrap' }}>· {esName}</span>}
                              <span style={{ marginLeft: 'auto', fontSize: 'clamp(11px,0.95vw,17px)', fontWeight: 800, color: '#687385' }}>{list.length}</span>
                            </div>
                            {(() => {
                              const dir = directionForJob(courseInfo, list[0]?.course || course || '', jk, date)
                              if (!dir) return null
                              return (
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0.3vw 0.6vw', background: '#F1F7F2', borderBottom: '1px solid #E3E8EE' }}>
                                  <MowFlat step={dir.step} size={46} />
                                  <div>
                                    <div style={{ fontSize: 'clamp(9px,0.72vw,13px)', textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 700, color: '#2E7D4F' }}>Direction of cut</div>
                                    <div style={{ fontSize: 'clamp(12px,1vw,18px)', fontWeight: 800, color: '#1A1F36' }}>{stepLabel(dir.step)}</div>
                                  </div>
                                </div>
                              )
                            })()}
                            {groupNoteVal && (
                              <div style={{ padding: '0.3vw 0.7vw', background: '#F7F9FB', borderBottom: '1px solid #EEF1F5' }}>
                                <div style={{ fontSize: 'clamp(11px,0.9vw,16px)', color: '#44506A', fontStyle: 'italic' }}>{groupNoteVal}</div>
                                {esNote && <div style={{ fontSize: 'clamp(10px,0.85vw,15px)', color: '#0F766E', fontStyle: 'italic' }}>{esNote}</div>}
                              </div>
                            )}
                            <div style={{ display: 'grid', gridTemplateColumns: list.length > 1 ? '1fr 1fr' : '1fr' }}>
                              {list.map((t, i) => (
                                <div key={t.id} style={{ padding: '0.26vw 0.6vw 0.26vw 0.5vw', borderLeft: '4px solid ' + crewEdge(t.assignee), borderBottom: '1px solid #F1F3F6', borderRight: (list.length > 1 && i % 2 === 0) ? '1px solid #F1F3F6' : 'none', display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '1px 6px', minWidth: 0 }}>
                                  <span style={{ fontSize: 'clamp(12px,1.1vw,20px)', fontWeight: 600, color: '#1A1F36' }}>{t.assignee || T('Unassigned')}</span>
                                  {t.notes && <span style={{ fontSize: 'clamp(11px,0.9vw,16px)', fontWeight: 600, color: '#687385' }}>{t.notes}</span>}
                                  {borrowTag(t.assignee) && <span style={{ fontSize: 'clamp(10px,0.85vw,15px)', fontWeight: 700, color: '#B5830F' }}>· {borrowTag(t.assignee)}</span>}
                                </div>
                              ))}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* RIGHT panel — identity, clock, weather, mow patterns, hole */}
        <div style={{ flex: '0 0 22vw', minWidth: 300, maxWidth: 460, background: '#fff', borderLeft: '1px solid #E3E8EE', padding: '1.5vw', display: 'flex', flexDirection: 'column', gap: '0.9vw', overflow: 'hidden' }}>
          <div>
            <div style={{ fontSize: 'clamp(10px,0.8vw,14px)', letterSpacing: '0.1em', textTransform: 'uppercase', color: '#8A94A6', fontWeight: 700 }}>{club ? `${club} · Crew board` : 'Crew board'}</div>
            <div style={{ fontSize: 'clamp(22px,2vw,34px)', fontWeight: 800, marginTop: 2, color: '#1A1F36' }}>{course || 'All courses'}</div>
            <div style={{ fontSize: 'clamp(13px,1.1vw,20px)', color: '#687385', textTransform: 'capitalize' }}>{prettyDay(date, lang)}</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
            <div style={{ fontSize: 'clamp(34px,3.8vw,58px)', fontWeight: 800, fontVariantNumeric: 'tabular-nums', lineHeight: 1, color: '#1A1F36', whiteSpace: 'nowrap' }}>{clock}</div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginBottom: '0.5vw', fontSize: 'clamp(11px,0.95vw,16px)', color: live ? '#16A34A' : '#8A94A6', fontWeight: 700 }}>
              <span style={{ width: 10, height: 10, borderRadius: '50%', background: live ? '#16A34A' : '#CBD2DC', animation: live ? 'pulse 2s infinite' : 'none', display: 'inline-block' }} />
              {live ? 'Live' : 'Connecting…'}
            </div>
          </div>
          {weather && weather.temp != null && (
            <div style={{ display: 'flex', gap: '0.6vw' }}>
              <div style={{ flex: 1, background: '#F7F9FB', border: '1px solid #E3E8EE', borderRadius: 8, padding: '0.55vw 0.7vw' }}>
                <div style={{ fontSize: 'clamp(9px,0.72vw,13px)', color: '#8A94A6', textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 700 }}>Now</div>
                <div style={{ fontSize: 'clamp(18px,1.6vw,28px)', fontWeight: 800, color: '#1A1F36' }}>{weather.temp}°</div>
                <div style={{ fontSize: 'clamp(10px,0.82vw,15px)', color: '#687385' }}>{[weather.humidity && `${weather.humidity}% hum`, weather.wind && `wind ${weather.wind} mph ${weather.windDir || ''}`].filter(Boolean).join(' · ')}</div>
              </div>
              {(weather.hi != null || weather.lo != null) && (
                <div style={{ flex: 1, background: '#F7F9FB', border: '1px solid #E3E8EE', borderRadius: 8, padding: '0.55vw 0.7vw' }}>
                  <div style={{ fontSize: 'clamp(9px,0.72vw,13px)', color: '#8A94A6', textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 700 }}>Today</div>
                  <div style={{ fontSize: 'clamp(18px,1.6vw,28px)', fontWeight: 800, color: '#1A1F36' }}>{[weather.hi, weather.lo].filter((x) => x != null).map((x) => `${x}°`).join('/')}</div>
                  {weather.rain != null && <div style={{ fontSize: 'clamp(10px,0.82vw,15px)', color: '#687385' }}>{weather.rain}% rain</div>}
                </div>
              )}
            </div>
          )}
          {mowAreas.length > 0 && (
            <div style={{ borderTop: '1px solid #E3E8EE', paddingTop: '0.7vw' }}>
              <div style={{ fontSize: 'clamp(10px,0.8vw,14px)', letterSpacing: '0.1em', textTransform: 'uppercase', color: '#8A94A6', fontWeight: 700, marginBottom: '0.5vw' }}>Mow patterns</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5vw' }}>
                {mowAreas.map((m) => (
                  <div key={m.surface} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <MowFlat step={m.step} size={72} />
                    <div><div style={{ fontSize: 'clamp(11px,0.95vw,16px)', color: '#687385' }}>{cap(m.surface)}</div><div style={{ fontSize: 'clamp(15px,1.3vw,24px)', fontWeight: 800, color: '#1A1F36' }}>{stepLabel(m.step)}</div></div>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', paddingTop: '0.3vw' }}>
            <div style={{ width: '100%', maxWidth: 150 }}>
              <HoleMap courseInfo={courseInfo} courseName={course} orientation="vertical" />
            </div>
          </div>
          {courseNames.length >= 2 && (
            <div style={{ display: 'flex', gap: 6 }}>
              {['', ...courseNames].map((c) => (
                <button key={c || 'all'} onClick={() => setCourse(c)} style={{ fontSize: 'clamp(10px,0.85vw,14px)', fontWeight: 700, padding: '5px 12px', borderRadius: 999, border: course === c ? 'none' : '1px solid #E3E8EE', background: course === c ? '#1E3A5F' : '#fff', color: course === c ? '#fff' : '#687385', cursor: 'pointer' }}>{c || 'All'}</button>
              ))}
            </div>
          )}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 12px', fontSize: 'clamp(9px,0.72vw,13px)', fontWeight: 600, color: '#8A94A6', borderTop: '1px solid #E3E8EE', paddingTop: '0.5vw' }}>
            {(courseInfo.courses || []).filter((c) => c && c.name).map((c) => (
              <span key={c.name} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span style={{ width: 11, height: 11, borderRadius: 3, background: c.color || '#3F6B4E', display: 'inline-block' }} />
                {c.name}{course && c.name !== course ? ' (borrowed)' : ''}
              </span>
            ))}
            <span style={{ opacity: 0.8 }}>· Left edge = home course</span>
          </div>
        </div>
      </div>
      {boardMessage && (
        <div style={{ flexShrink: 0, background: '#B42318', color: '#fff', padding: '0.7vw 2vw', fontSize: 'clamp(15px,1.5vw,30px)', fontWeight: 800, display: 'flex', alignItems: 'center', gap: 14 }}>
          <span>🔔</span>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{D(boardMessage)}</span>
        </div>
      )}
      <style>{`@keyframes pulse { 0% { box-shadow: 0 0 0 0 rgba(22,163,74,0.6) } 70% { box-shadow: 0 0 0 10px rgba(22,163,74,0) } 100% { box-shadow: 0 0 0 0 rgba(22,163,74,0) } }`}</style>
    </div>
  )
}
