'use client'

// Read-only live TV display for one tournament shift board (a course + day + AM/PM).
// Opened from the Shift Board tab's "TV" button: /shift-board?t=…&course=…&day=…&half=…
// Built to match the daily Crew Board: an auto-fitting job area on the left and a
// right panel with the clock, Live dot, weather and mow patterns — plus a bottom
// alert band. Stays fresh over Supabase Realtime (plus a slow poll).
//
// Add-ons, all driven from the admin "TV display" panel (tournament.data):
//   • Alert band   — data.tvAlert { text, level }  (lightning hold, lunch moved…)
//   • Weather tiles— live, unless data.tvWeather === false
//   • Sponsor logos— data.sponsors [{ src, name }] in the right panel
// Mow directions are read from the club's Mowing setup for the shift's date, so
// they match what the crew is actually cutting that day.
import { useEffect, useState, useMemo, useRef, useLayoutEffect, useCallback } from 'react'
import * as db from '@/lib/db'
import { fetchCurrent } from '@/lib/weather'
import { directionForJob, stepLabel } from '@/lib/mowdir'
import { courseHalf, courseToday } from '@/lib/tournament'
import { parseDay } from '@/lib/dates'
import MowFlat from '@/components/MowFlat'

const C = { accent: '#1E3A5F', onAccent: '#ffffff', bg: '#ffffff', side: '#F7F9FB', text: '#1A1F36', muted: '#687385', faint: '#8A94A6', border: '#E3E8EE' }
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

// Full-width alert band tones (matches the crew board's red message band).
const ALERT = {
  info: { background: C.accent, color: '#fff', label: 'Note' },
  warn: { background: '#B5740A', color: '#fff', label: 'Heads-up' },
  urgent: { background: '#B42318', color: '#fff', label: 'Alert' },
}
const cap = (s) => { const t = s == null ? '' : String(s); return t ? t.charAt(0).toUpperCase() + t.slice(1) : t }

export default function ShiftBoardTV() {
  const [p, setP] = useState(null)
  const [rows, setRows] = useState([])
  const [tourn, setTourn] = useState(null)
  const [clock, setClock] = useState('')
  const [weather, setWeather] = useState(null)
  const [location, setLocation] = useState(null)
  const [courseInfo, setCourseInfo] = useState({})
  const [live, setLive] = useState(false)

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search)
    const dayParam = sp.get('day')
    const halfParam = sp.get('half')
    // Remember whether the URL pinned a day/half; if not, the board follows the
    // live day and half on its own.
    setP({ t: sp.get('t'), course: sp.get('course') || 'Front 9', day: Number(dayParam) || 1, half: halfParam || 'AM', dayPinned: dayParam != null, halfPinned: halfParam != null })
  }, [])

  // Follow the current day and half unless the URL pinned them. Tied to the
  // clock so it rolls over at noon (AM→PM) and at midnight (next event day).
  useEffect(() => {
    if (!p || (p.dayPinned && p.halfPinned)) return
    const s = tourn?.startDate || tourn?.start_date
    const half = p.halfPinned ? p.half : courseHalf()
    let day = p.day
    if (!p.dayPinned && s) {
      const diff = Math.floor((parseDay(courseToday()) - parseDay(s)) / 86400000)
      day = Math.max(1, diff + 1)
    }
    if (day !== p.day || half !== p.half) setP((prev) => (prev ? { ...prev, day, half } : prev))
  }, [tourn, clock, p])

  const load = useCallback(async () => { if (!p?.t) return; try { setRows(await db.fetchShiftAssignments(p.t)) } catch (e) { console.error(e) } }, [p?.t])
  useEffect(() => {
    if (!p?.t) return
    let off = () => {}
    load()
    try { off = db.subscribeShiftAssignments(p.t, load); setLive(true) } catch { setLive(false) }
    const id = setInterval(load, 60000)
    return () => { try { off() } catch { /* ignore */ } clearInterval(id) }
  }, [p?.t, load])

  useEffect(() => { if (!p?.t) return; db.fetchTournaments().then((list) => setTourn((list || []).find((x) => x.id === p.t) || null)).catch(() => {}) }, [p?.t])
  useEffect(() => { db.fetchSettings().then((s) => { setLocation(s?.location || null); setCourseInfo(s?.courseInfo || {}) }).catch(() => {}) }, [])
  useEffect(() => { const tick = () => setClock(new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })); tick(); const id = setInterval(tick, 15000); return () => clearInterval(id) }, [])

  // Live weather (unless turned off), refreshed every 10 min.
  const wxOn = tourn ? tourn.data?.tvWeather !== false : true
  useEffect(() => {
    if (!wxOn || location?.lat == null) { setWeather(null); return }
    let off = false
    const get = () => fetchCurrent(location.lat, location.lng).then((w) => { if (!off) setWeather(w) }).catch(() => {})
    get()
    const id = setInterval(get, 600000)
    return () => { off = true; clearInterval(id) }
  }, [wxOn, location])

  const groups = useMemo(() => {
    if (!p) return []
    const mine = rows.filter((r) => r.course === p.course && r.day === p.day && r.half === p.half).sort((a, b) => a.sort - b.sort)
    const m = new Map()
    for (const r of mine) { if (!m.has(r.assignment)) m.set(r.assignment, { assignment: r.assignment, tools: r.tools, slots: [] }); const g = m.get(r.assignment); if (!g.tools && r.tools) g.tools = r.tools; g.slots.push(r) }
    return [...m.values()]
  }, [rows, p])
  const supervisor = useMemo(() => (p ? rows.find((r) => r.course === p.course && r.day === p.day && r.half === p.half && r.supervisor)?.supervisor : '') || '', [rows, p])
  const filled = useMemo(() => groups.reduce((n, g) => n + g.slots.filter((s) => s.personName).length, 0), [groups])
  const totalSlots = useMemo(() => groups.reduce((n, g) => n + g.slots.length, 0), [groups])

  // The shift's real calendar date (Day 1 = start date) — for the header and for
  // looking up the day's mow directions.
  const shiftDate = useMemo(() => { const s = tourn?.startDate || tourn?.start_date; if (!s || !p) return null; const dt = new Date(s + 'T00:00:00'); dt.setDate(dt.getDate() + (p.day - 1)); return dt }, [tourn, p])
  const shiftISO = useMemo(() => { if (!shiftDate) return ''; const z = (n) => String(n).padStart(2, '0'); return `${shiftDate.getFullYear()}-${z(shiftDate.getMonth() + 1)}-${z(shiftDate.getDate())}` }, [shiftDate])

  // Map the tournament course (Front 9 / Back 9 / Gold) to a real agronomy course
  // so the mow-direction schedule resolves. Gold → a Gold course; otherwise the
  // first non-Gold course on the property.
  const agroCourse = useMemo(() => {
    const names = (courseInfo?.courses || []).map((c) => c && c.name).filter(Boolean)
    if (!names.length) return p?.course || ''
    if (/gold/i.test(p?.course || '')) return names.find((n) => /gold/i.test(n)) || names[0]
    return names.find((n) => !/gold/i.test(n)) || names[0]
  }, [courseInfo, p?.course])

  const dirFor = useCallback((job) => directionForJob(courseInfo, agroCourse, job, shiftISO || undefined), [courseInfo, agroCourse, shiftISO])
  // Distinct mow patterns in play this shift, for the right-panel dials.
  const mowAreas = useMemo(() => {
    const seen = new Set(), out = []
    groups.forEach((g) => { const dir = dirFor(g.assignment); const label = dir && dir.surface && (dir.surface.label || dir.surface.key); if (dir && label && !seen.has(label)) { seen.add(label); out.push({ surface: label, step: dir.step }) } })
    return out
  }, [groups, dirFor])

  // Shrink the board to always fit one screen — no scrolling. Laying it out at a
  // wider width packs the jobs into MORE columns (shorter), then we scale the
  // whole thing down to the available height. More names/jobs → it shrinks itself.
  const fitWrapRef = useRef(null)
  const fitContentRef = useRef(null)
  const colsRef = useRef(null)
  useLayoutEffect(() => {
    const fit = () => {
      const wrap = fitWrapRef.current, content = fitContentRef.current, colEl = colsRef.current
      if (!wrap || !content || !colEl) return
      const availW = wrap.clientWidth, availH = wrap.clientHeight
      if (!availW || !availH) return
      content.style.transformOrigin = 'top left'
      content.style.transform = 'none'
      content.style.width = availW + 'px'
      const maxCols = Math.max(1, Math.min(8, Math.floor(availW / 210)))
      // Use the FEWEST columns whose natural height still fits — so the columns
      // run as tall as the screen allows and the text stays as big as possible.
      let picked = maxCols, h = 0
      for (let cols = 1; cols <= maxCols; cols++) {
        colEl.style.columnCount = String(cols)
        h = content.scrollHeight
        if (h <= availH) { picked = cols; break }
        picked = cols
      }
      colEl.style.columnCount = String(picked)
      h = content.scrollHeight
      // If even the max columns overflow, scale the whole board down to fit.
      let scale = h > availH ? availH / h : 1
      scale = Math.max(0.15, Math.min(1, scale))
      content.style.transform = `scale(${scale})`
    }
    fit()
    const ro = new ResizeObserver(fit)
    if (fitWrapRef.current) ro.observe(fitWrapRef.current)
    window.addEventListener('resize', fit)
    const t = setTimeout(fit, 400)
    return () => { ro.disconnect(); window.removeEventListener('resize', fit); clearTimeout(t) }
  }, [groups, mowAreas, p])

  if (!p) return <div style={{ minHeight: '100vh', background: C.bg }} />
  if (!p.t) return <div style={{ minHeight: '100vh', background: C.bg, color: C.muted, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'Inter, system-ui, sans-serif' }}>This TV link is missing its tournament.</div>

  const dateStr = shiftDate ? `${DOW[shiftDate.getDay()]}, ${shiftDate.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}` : `Day ${p.day}`
  const alert = tourn?.data?.tvAlert
  const aStyle = alert?.text ? (ALERT[alert.level] || ALERT.info) : null
  const sponsors = (tourn?.data?.sponsors || []).filter((s) => s && s.src)

  return (
    <div style={{ height: '100vh', overflow: 'hidden', display: 'flex', flexDirection: 'column', background: C.bg, color: C.text, fontFamily: 'Inter, system-ui, -apple-system, sans-serif' }}>
      <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
        {/* MAIN — the jobs, auto-fit to one screen */}
        <div ref={fitWrapRef} style={{ flex: 1, minWidth: 0, overflow: 'hidden', padding: '1vw 1.1vw' }}>
          {groups.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '14vh 0', color: C.muted, fontSize: '2vw' }}>No jobs posted for this shift yet.</div>
          ) : (
            <div ref={fitContentRef} style={{ transformOrigin: 'top left' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                <span style={{ fontSize: 22, fontWeight: 800, color: C.text }}>{p.course}</span>
                <span style={{ fontSize: 15, color: C.muted }}>{p.half === 'AM' ? 'Morning' : 'Afternoon'}</span>
              </div>
              <div ref={colsRef} style={{ columnCount: 1, columnGap: 12 }}>
                {groups.map((g, gi) => {
                  const dir = dirFor(g.assignment)
                  return (
                    <div key={g.assignment + gi} style={{ breakInside: 'avoid', marginBottom: 10, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 9, overflow: 'hidden' }}>
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, padding: '5px 9px', borderBottom: '1px solid #EEF1F5' }}>
                        <span style={{ fontSize: 16, fontWeight: 800, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.assignment}</span>
                        <span style={{ marginLeft: 'auto', fontSize: 13, fontWeight: 800, color: C.muted }}>{g.slots.length}</span>
                      </div>
                      {dir && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 9px', background: '#F1F7F2', borderBottom: `1px solid ${C.border}` }}>
                          <MowFlat step={dir.step} size={38} />
                          <div>
                            <div style={{ fontSize: 9, textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 700, color: '#2E7D4F' }}>Direction of cut</div>
                            <div style={{ fontSize: 13, fontWeight: 800, color: C.text }}>{stepLabel(dir.step)}</div>
                          </div>
                        </div>
                      )}
                      {g.tools && (
                        <div style={{ padding: '3px 9px', background: '#F7F9FB', borderBottom: '1px solid #EEF1F5', fontSize: 11, fontWeight: 700, color: '#44506A' }}>{g.tools}</div>
                      )}
                      <div>
                        {g.slots.map((s) => (
                          <div key={s.id} style={{ padding: '3px 9px 3px 7px', borderLeft: `4px solid ${s.personName ? C.accent : C.border}`, borderBottom: '1px solid #F1F3F6', display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '0px 7px', minWidth: 0 }}>
                            <span style={{ fontSize: 14, fontWeight: s.personName ? 600 : 400, fontStyle: s.personName ? 'normal' : 'italic', color: s.personName ? C.text : C.muted }}>{s.personName || 'open'}</span>
                            {s.area && <span style={{ fontSize: 12, fontWeight: 600, color: C.muted }}>{s.area}</span>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        {/* RIGHT panel — identity, clock, weather, mow patterns, this shift, sponsors */}
        <div style={{ flex: '0 0 22vw', minWidth: 300, maxWidth: 460, background: C.bg, borderLeft: `1px solid ${C.border}`, padding: '1.5vw', display: 'flex', flexDirection: 'column', gap: '0.9vw', overflow: 'hidden' }}>
          <div>
            <div style={{ fontSize: 'clamp(10px,0.8vw,14px)', letterSpacing: '0.1em', textTransform: 'uppercase', color: C.faint, fontWeight: 700 }}>{tourn?.name || 'Tournament'} · Shift board</div>
            <div style={{ fontSize: 'clamp(22px,2vw,34px)', fontWeight: 800, marginTop: 2, color: C.text }}>{p.course}</div>
            <div style={{ fontSize: 'clamp(13px,1.1vw,20px)', color: C.muted }}>{dateStr} · {p.half === 'AM' ? 'Morning' : 'Afternoon'}</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
            <div style={{ fontSize: 'clamp(34px,3.8vw,58px)', fontWeight: 800, fontVariantNumeric: 'tabular-nums', lineHeight: 1, color: C.text, whiteSpace: 'nowrap' }}>{clock}</div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginBottom: '0.5vw', fontSize: 'clamp(11px,0.95vw,16px)', color: live ? '#16A34A' : C.faint, fontWeight: 700 }}>
              <span style={{ width: 10, height: 10, borderRadius: '50%', background: live ? '#16A34A' : '#CBD2DC', animation: live ? 'pulse 2s infinite' : 'none', display: 'inline-block' }} />
              {live ? 'Live' : 'Connecting…'}
            </div>
          </div>
          {weather && weather.temp !== '' && (
            <div style={{ display: 'flex', gap: '0.6vw' }}>
              <div style={{ flex: 1, background: C.side, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.55vw 0.7vw' }}>
                <div style={{ fontSize: 'clamp(9px,0.72vw,13px)', color: C.faint, textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 700 }}>Now</div>
                <div style={{ fontSize: 'clamp(18px,1.6vw,28px)', fontWeight: 800, color: C.text }}>{weather.temp}°</div>
                <div style={{ fontSize: 'clamp(10px,0.82vw,15px)', color: C.muted }}>{[weather.humidity && `${weather.humidity}% hum`, weather.wind && `wind ${weather.wind} mph ${weather.windDir || ''}`].filter(Boolean).join(' · ')}</div>
              </div>
              {(weather.hi != null || weather.lo != null) && (
                <div style={{ flex: 1, background: C.side, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.55vw 0.7vw' }}>
                  <div style={{ fontSize: 'clamp(9px,0.72vw,13px)', color: C.faint, textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 700 }}>Today</div>
                  <div style={{ fontSize: 'clamp(18px,1.6vw,28px)', fontWeight: 800, color: C.text }}>{[weather.hi, weather.lo].filter((x) => x != null).map((x) => `${x}°`).join('/')}</div>
                  {weather.rain != null && <div style={{ fontSize: 'clamp(10px,0.82vw,15px)', color: C.muted }}>{weather.rain}% rain</div>}
                </div>
              )}
            </div>
          )}
          {mowAreas.length > 0 && (
            <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: '0.6vw' }}>
              <div style={{ fontSize: 'clamp(10px,0.8vw,14px)', letterSpacing: '0.1em', textTransform: 'uppercase', color: C.faint, fontWeight: 700, marginBottom: '0.4vw' }}>Mow patterns</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45vw' }}>
                {mowAreas.map((m) => (
                  <div key={m.surface} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <MowFlat step={m.step} size={60} />
                    <div><div style={{ fontSize: 'clamp(11px,0.95vw,16px)', color: C.muted }}>{cap(m.surface)}</div><div style={{ fontSize: 'clamp(14px,1.2vw,22px)', fontWeight: 800, color: C.text }}>{stepLabel(m.step)}</div></div>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: '0.6vw', display: 'flex', gap: '0.6vw' }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 'clamp(9px,0.72vw,13px)', color: C.faint, textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 700 }}>On this shift</div>
              <div style={{ fontSize: 'clamp(18px,1.6vw,28px)', fontWeight: 800, color: C.text }}>{filled}<span style={{ color: C.muted, fontWeight: 700 }}>/{totalSlots}</span></div>
            </div>
            {supervisor && (
              <div style={{ flex: 1.3, minWidth: 0 }}>
                <div style={{ fontSize: 'clamp(9px,0.72vw,13px)', color: C.faint, textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 700 }}>Supervisor</div>
                <div style={{ fontSize: 'clamp(14px,1.2vw,22px)', fontWeight: 800, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{supervisor}</div>
              </div>
            )}
          </div>
          <div style={{ flex: 1 }} />
          {sponsors.length > 0 && (
            <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: '0.6vw' }}>
              <div style={{ fontSize: 'clamp(9px,0.72vw,13px)', color: C.faint, textTransform: 'uppercase', letterSpacing: '0.1em', fontWeight: 700, marginBottom: '0.5vw' }}>Thanks to our sponsors</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.9vw', alignItems: 'center' }}>
                {sponsors.map((s, i) => <img key={i} src={s.src} alt={s.name || ''} style={{ height: 'clamp(28px,2.6vw,46px)', objectFit: 'contain' }} />)}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Alert / note band — full width across the bottom */}
      {aStyle && (
        <div style={{ flexShrink: 0, background: aStyle.background, color: aStyle.color, padding: '0.7vw 2vw', fontSize: 'clamp(15px,1.5vw,30px)', fontWeight: 800, display: 'flex', alignItems: 'center', gap: 14, animation: alert.level === 'urgent' ? 'tvpulse 1.4s ease-in-out infinite' : 'none' }}>
          <span>🔔</span>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{alert.text}</span>
        </div>
      )}
      <style>{`@keyframes pulse{0%{box-shadow:0 0 0 0 rgba(22,163,74,0.6)}70%{box-shadow:0 0 0 10px rgba(22,163,74,0)}100%{box-shadow:0 0 0 0 rgba(22,163,74,0)}}@keyframes tvpulse{0%,100%{opacity:1}50%{opacity:.8}}`}</style>
    </div>
  )
}
