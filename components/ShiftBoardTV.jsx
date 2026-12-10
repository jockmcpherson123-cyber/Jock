'use client'

// Read-only live TV display for one tournament shift board (a course + day + AM/PM).
// Opened from the Shift Board tab's "TV" button: /shift-board?t=…&course=…&day=…&half=…
// Stays fresh over Supabase Realtime (plus a slow poll). Fixed navy palette so it
// reads from across the shop — no theme provider needed.
import { useEffect, useState, useMemo } from 'react'
import * as db from '@/lib/db'

const C = { accent: '#1E3A5F', onAccent: '#ffffff', bg: '#ffffff', side: '#F7F9FB', text: '#1A1F36', muted: '#687385', border: '#E3E8EE' }
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export default function ShiftBoardTV() {
  const [p, setP] = useState(null)
  const [rows, setRows] = useState([])
  const [tourn, setTourn] = useState(null)
  const [clock, setClock] = useState('')

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search)
    setP({ t: sp.get('t'), course: sp.get('course') || 'Front 9', day: Number(sp.get('day')) || 1, half: sp.get('half') || 'AM' })
  }, [])

  useEffect(() => {
    if (!p?.t) return
    let off = () => {}
    const load = async () => { try { setRows(await db.fetchShiftAssignments(p.t)) } catch (e) { console.error(e) } }
    load()
    try { off = db.subscribeShiftAssignments(p.t, load) } catch { /* ignore */ }
    const id = setInterval(load, 60000)
    return () => { try { off() } catch { /* ignore */ } clearInterval(id) }
  }, [p?.t])

  useEffect(() => { if (!p?.t) return; db.fetchTournaments().then((list) => setTourn((list || []).find((x) => x.id === p.t) || null)).catch(() => {}) }, [p?.t])
  useEffect(() => { const tick = () => setClock(new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })); tick(); const id = setInterval(tick, 15000); return () => clearInterval(id) }, [])

  const groups = useMemo(() => {
    if (!p) return []
    const mine = rows.filter((r) => r.course === p.course && r.day === p.day && r.half === p.half).sort((a, b) => a.sort - b.sort)
    const m = new Map()
    for (const r of mine) { if (!m.has(r.assignment)) m.set(r.assignment, { assignment: r.assignment, tools: r.tools, slots: [] }); const g = m.get(r.assignment); if (!g.tools && r.tools) g.tools = r.tools; g.slots.push(r) }
    return [...m.values()]
  }, [rows, p])
  const supervisor = useMemo(() => (p ? rows.find((r) => r.course === p.course && r.day === p.day && r.half === p.half && r.supervisor)?.supervisor : '') || '', [rows, p])

  if (!p) return <div style={{ minHeight: '100vh', background: C.bg }} />
  if (!p.t) return <div style={{ minHeight: '100vh', background: C.bg, color: C.muted, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'Inter, system-ui, sans-serif' }}>This TV link is missing its tournament.</div>

  const dateStr = (() => { const s = tourn?.start_date; if (!s) return `Day ${p.day}`; const dt = new Date(s + 'T00:00:00'); dt.setDate(dt.getDate() + (p.day - 1)); return `${DOW[dt.getDay()]} ${dt.getMonth() + 1}/${dt.getDate()}` })()

  return (
    <div style={{ minHeight: '100vh', background: C.side, fontFamily: 'Inter, system-ui, sans-serif', color: C.text }}>
      <div style={{ background: C.accent, color: C.onAccent, padding: '14px 26px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div style={{ fontSize: 12, letterSpacing: '.22em', textTransform: 'uppercase', opacity: 0.7 }}>{tourn?.name || 'Tournament'}</div>
          <div style={{ fontSize: 'clamp(22px,2.6vw,38px)', fontWeight: 800, lineHeight: 1.1 }}>{p.course} · {p.half}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 'clamp(16px,1.8vw,24px)', fontWeight: 700 }}>{dateStr}</div>
          <div style={{ fontSize: 13, opacity: 0.85 }}>{supervisor ? `Supervisor: ${supervisor}` : ''} · {clock}</div>
        </div>
      </div>
      <div style={{ padding: 18 }}>
        {groups.length === 0
          ? <div style={{ textAlign: 'center', color: C.muted, padding: 60, fontSize: 18 }}>No jobs posted for this shift yet.</div>
          : (
            <div style={{ columnWidth: 300, columnGap: 14 }}>
              {groups.map((g, gi) => (
                <div key={g.assignment + gi} style={{ breakInside: 'avoid', border: `1px solid ${C.border}`, borderLeft: `4px solid ${C.accent}`, borderRadius: 10, background: C.bg, marginBottom: 12, overflow: 'hidden', display: 'inline-block', width: '100%' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, padding: '8px 12px', background: C.side, borderBottom: `1px solid ${C.border}` }}>
                    <span style={{ fontWeight: 800, fontSize: 16 }}>{g.assignment}</span>
                    {g.tools && <span style={{ fontSize: 11, color: C.muted, textAlign: 'right', maxWidth: 150 }}>{g.tools}</span>}
                  </div>
                  {g.slots.map((s) => (
                    <div key={s.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '6px 12px', borderTop: `1px solid ${C.side}` }}>
                      <span style={{ fontSize: 15, fontWeight: s.personName ? 700 : 400, color: s.personName ? C.text : C.muted, fontStyle: s.personName ? 'normal' : 'italic' }}>{s.personName || 'open'}</span>
                      {s.area && <span style={{ fontSize: 12, color: C.muted, whiteSpace: 'nowrap' }}>{s.area}</span>}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
      </div>
    </div>
  )
}
