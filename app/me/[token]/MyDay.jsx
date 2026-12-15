'use client'

// The crew "My Day" portal. One bundle from portal_bundle(token) drives every
// tab — switching tabs makes no new request. Times are course time (Eastern).
import { useState, useEffect, useRef } from 'react'

// ── Course-time (Eastern) helpers ────────────────────────────────────────────
function nowEastern() {
  try {
    const p = {}
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(new Date()).forEach((x) => { p[x.type] = x.value })
    const hour = p.hour === '24' ? '00' : p.hour
    return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(hour) * 60 + Number(p.minute) }
  } catch {
    const d = new Date()
    return { date: d.toISOString().slice(0, 10), minutes: d.getHours() * 60 + d.getMinutes() }
  }
}
const toMin = (hhmm) => { if (!hhmm) return null; const [h, m] = hhmm.split(':').map(Number); return h * 60 + m }
const addDay = (iso, n) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }
function greeting(mins) { return mins < 12 * 60 ? 'Good morning' : mins < 17 * 60 ? 'Good afternoon' : 'Good evening' }
function longDate(iso) { try { return new Date(iso + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long' }) } catch { return iso } }
function fmtTime(hhmm) {
  if (!hhmm) return ''
  const [h, m] = hhmm.split(':').map(Number)
  const am = h < 12 ? 'am' : 'pm'
  const hr = h % 12 === 0 ? 12 : h % 12
  return `${hr}:${String(m).padStart(2, '0')}${am}`
}
function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).slice(0, 3)
  return parts.map((w) => w[0]).join('').toUpperCase() || '?'
}
const lastInitial = (name) => { const p = String(name || '').trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[p.length - 1][0]}.` : p[0] }

// Small inline icons (stroke = currentColor).
const Icon = ({ d, size = 22 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
const ICONS = {
  today: 'M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z',
  shifts: 'M4 5h16v16H4zM4 10h16M8 3v4M16 3v4',
  map: 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15',
  weather: 'M8 19h9a4 4 0 0 0 .6-7.96A6 6 0 0 0 6.1 12.3 3.5 3.5 0 0 0 8 19z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  crew: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  tractor: 'M4 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0zM16 18a2 2 0 1 0 4 0 2 2 0 0 0-4 0zM4 17V9h6l2 4h4M10 9V5h3l3 8',
  phone: 'M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z',
}
const clockET = (iso) => { if (!iso) return ''; try { return new Date(iso).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }) } catch { return '' } }

export default function MyDay({ bundle, token }) {
  const [tab, setTab] = useState('today')
  const [seenLocal, setSeenLocal] = useState({})
  const p = bundle.person || {}
  const t = bundle.tournament || {}
  const days = bundle.days || []
  const assignments = (bundle.assignments || []).filter((a) => a.active !== false)
  const team = bundle.team || {}
  const updates = bundle.updates || []
  const now = nowEastern()

  const isSeen = (u) => !!(u.seenAt || seenLocal[u.id])
  const unreadCount = updates.filter((u) => !isSeen(u)).length
  const markSeen = (u) => {
    if (isSeen(u)) return
    setSeenLocal((s) => ({ ...s, [u.id]: new Date().toISOString() }))
    try { fetch('/api/portal-seen', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, updateId: u.id }) }).catch(() => {}) } catch { /* offline — the tap is kept locally */ }
  }

  // On now / next up.
  const onNow = assignments.find((a) => a.date === now.date && toMin(a.start) != null && toMin(a.start) <= now.minutes && (toMin(a.end) == null || now.minutes < toMin(a.end)))
  const nextUp = !onNow
    ? [...assignments].filter((a) => a.date > now.date || (a.date === now.date && toMin(a.start) != null && toMin(a.start) > now.minutes))
      .sort((x, y) => x.date.localeCompare(y.date) || ((toMin(x.start) || 0) - (toMin(y.start) || 0)))[0] || null
    : null
  const current = onNow || nextUp

  const isLead = !!p.isLead
  const nav = [['today', 'Today'], ['shifts', 'Shifts'], ...(isLead ? [['crew', 'Crew']] : []), ['map', 'Map'], ['weather', 'Weather'], ['more', 'More']]

  return (
    <main className="tp" style={{ minHeight: '100vh', background: 'var(--side)', fontFamily: 'Inter, system-ui, sans-serif', color: 'var(--text)' }}>
      <div style={{ maxWidth: 440, margin: '0 auto', minHeight: '100vh', display: 'flex', flexDirection: 'column', position: 'relative' }}>
        {/* Header */}
        <header style={{ height: 56, padding: '0 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--surface)', borderBottom: '1px solid var(--border)', position: 'sticky', top: 0, zIndex: 5 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
            {t.logo
              ? <img src={t.logo} alt="" style={{ width: 26, height: 26, borderRadius: 6, objectFit: 'contain' }} />
              : <span aria-hidden style={{ width: 26, height: 26, borderRadius: 6, background: 'var(--accent)', color: 'var(--on-accent)', fontSize: 9, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{initials(t.clubName || 'CCC')}</span>}
            <span style={{ fontWeight: 600, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.name}</span>
          </div>
          <button onClick={() => setTab('today')} aria-label={`Updates, ${unreadCount} unread`} style={{ position: 'relative', width: 40, height: 40, borderRadius: 8, border: 'none', background: 'transparent', color: 'var(--text-2)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Icon d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" size={20} />
            {unreadCount > 0 && <span style={{ position: 'absolute', top: 6, right: 6, width: 8, height: 8, borderRadius: 4, background: 'var(--bad-fg)', border: '2px solid var(--surface)' }} />}
          </button>
        </header>

        <div style={{ flex: 1, padding: '16px 16px 88px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {tab === 'today' && <Today p={p} t={t} now={now} onNow={onNow} current={current} team={team} updates={updates} isSeen={isSeen} markSeen={markSeen} token={token} />}
          {tab === 'shifts' && <Shifts p={p} days={days} assignments={assignments} now={now} />}
          {tab === 'crew' && <CrewTab token={token} now={now} />}
          {tab === 'map' && <MapTab token={token} hasMap={t.hasMap} />}
          {tab === 'weather' && <Weather />}
          {tab === 'more' && <More assignments={assignments} t={t} now={now} />}
        </div>

        {/* Bottom tabs */}
        <nav aria-label="Portal" style={{ position: 'fixed', left: '50%', transform: 'translateX(-50%)', bottom: 0, width: '100%', maxWidth: 440, height: 68, background: 'var(--surface)', borderTop: '1px solid var(--border)', display: 'grid', gridTemplateColumns: `repeat(${nav.length},1fr)`, alignItems: 'center', paddingBottom: 4, boxSizing: 'border-box' }}>
          {nav.map(([k, label]) => {
            const on = tab === k
            return (
              <button key={k} onClick={() => setTab(k)} aria-current={on ? 'page' : undefined} style={{ height: 56, border: 'none', background: 'transparent', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 3, color: on ? 'var(--accent)' : 'var(--muted)', fontSize: 11, fontWeight: on ? 600 : 500, cursor: 'pointer' }}>
                <Icon d={ICONS[k]} /> {label}
              </button>
            )
          })}
        </nav>
      </div>
    </main>
  )
}

// Geo check-in: on open, confirm whether they're already in; if not and a fence
// is set, read their location and check them in automatically (with a heads-up).
// Manual is always the backup when GPS is denied or weak.
function CheckInCard({ token }) {
  const [st, setSt] = useState('loading') // loading | working | in | far | prompt | nofence | error
  const [at, setAt] = useState(null)
  const [dist, setDist] = useState(null)
  const [half, setHalf] = useState(null) // 'AM' | 'PM' — which shift this check-in is for
  const stRef = useRef(st)
  useEffect(() => { stRef.current = st }, [st])
  const post = (body) => fetch('/api/portal-checkin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, ...body }) }).then((r) => r.json())
  const apply = (r) => {
    if (r?.half) setHalf(r.half)
    if (r?.checkedIn) { setSt('in'); setAt(r.at); return }
    if (r?.far) { setSt('far'); setDist(r.distanceYd); return }
    if (r?.noFence) { setSt('nofence'); return }
    setSt('prompt')
  }
  const tryGeo = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) { setSt('prompt'); return }
    setSt('working')
    navigator.geolocation.getCurrentPosition(
      (pos) => post({ lat: pos.coords.latitude, lng: pos.coords.longitude }).then(apply).catch(() => setSt('prompt')),
      () => setSt('prompt'),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    )
  }
  // Probe the current half. Re-runs on mount, when the tab is re-opened, and on a
  // slow timer — so when the day crosses into the afternoon it re-asks the crew to
  // check in for the afternoon shift even if they never closed the page.
  const probe = () => {
    if (stRef.current === 'working') return
    post({}).then((r) => { if (r?.half) setHalf(r.half); if (r?.checkedIn) { setSt('in'); setAt(r.at) } else if (r?.hasFence) tryGeo(); else setSt('prompt') }).catch(() => setSt('prompt'))
  }
  useEffect(() => {
    probe()
    const onVis = () => { if (document.visibilityState === 'visible') probe() }
    document.addEventListener('visibilitychange', onVis)
    const id = setInterval(probe, 120000) // catch the midday roll-over
    return () => { document.removeEventListener('visibilitychange', onVis); clearInterval(id) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // wasFar: this manual check-in followed a "too far" reading, so the desk
  // should review it (the phone said they weren't on site).
  const manual = (wasFar = false) => { setSt('working'); post({ manual: true, wasFar }).then(apply).catch(() => setSt('prompt')) }
  const fmt = (iso) => { try { return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) } catch { return '' } }
  const shiftWord = half === 'PM' ? 'afternoon' : half === 'AM' ? 'morning' : ''

  const base = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: '14px 16px' }
  if (st === 'in') return (
    <div style={{ ...base, borderColor: 'var(--good-fg, #1FA463)', display: 'flex', alignItems: 'center', gap: 12 }}>
      <span style={{ width: 38, height: 38, borderRadius: 999, background: '#E7F6EE', color: 'var(--good-fg, #1FA463)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, fontWeight: 800, flexShrink: 0 }}>✓</span>
      <div><div style={{ fontSize: 16, fontWeight: 700 }}>Checked in{shiftWord ? ` — ${shiftWord}` : ''}</div><div style={{ fontSize: 13, color: 'var(--muted)' }}>{at ? `${fmt(at)} · you're on site` : "you're on site"}</div></div>
    </div>
  )
  if (st === 'loading' || st === 'working') return <div style={{ ...base, color: 'var(--muted)', fontSize: 14 }}>Checking you in…</div>
  if (st === 'far') return (
    <div style={{ ...base }}>
      <div style={{ fontSize: 15, fontWeight: 700 }}>Almost there{shiftWord === 'afternoon' ? ' — afternoon shift' : ''}</div>
      <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 2 }}>You're about {dist} yds away — it'll check you in once you reach the course.</div>
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <button onClick={tryGeo} style={{ flex: 1, padding: '9px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', fontWeight: 700, fontSize: 13 }}>Try again</button>
        <button onClick={() => manual(true)} style={{ flex: 1, padding: '9px', borderRadius: 8, border: 'none', background: 'var(--accent)', color: 'var(--on-accent)', fontWeight: 700, fontSize: 13 }}>Check in manually</button>
      </div>
    </div>
  )
  // prompt / nofence / error → manual check-in
  return (
    <div style={{ ...base }}>
      <div style={{ fontSize: 15, fontWeight: 700 }}>{shiftWord === 'afternoon' ? 'Afternoon check-in' : 'Check in'}</div>
      <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 2 }}>Tap when you're on site so we know you've arrived{shiftWord === 'afternoon' ? ' for the afternoon' : ''}.</div>
      <button onClick={() => manual()} style={{ width: '100%', marginTop: 10, padding: '10px', borderRadius: 8, border: 'none', background: 'var(--accent)', color: 'var(--on-accent)', fontWeight: 700, fontSize: 14 }}>I'm here — check me in</button>
    </div>
  )
}

function Today({ p, t, now, onNow, current, team, updates, isSeen, markSeen, token }) {
  const sponsors = (t.sponsors || []).filter((s) => s && s.src)
  const show = (updates || []).filter((u) => !u.seenAt || isSeen(u)) // unread, plus any just tapped this session
  return (
    <>
      <div>
        <div style={{ fontSize: 13, color: 'var(--muted)' }}>{longDate(now.date)}</div>
        <div style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-0.3px', marginTop: 2 }}>{greeting(now.minutes)}, {p.firstName || p.name}</div>
      </div>

      <CheckInCard token={token} />

      {sponsors.length > 0 && (
        <div style={{ display: 'flex', gap: 10, overflowX: 'auto', padding: '2px 0' }}>
          {sponsors.map((s, i) => <img key={i} src={s.src} alt={s.name || ''} style={{ height: 34, objectFit: 'contain', flexShrink: 0 }} />)}
        </div>
      )}

      {show.map((u) => <UpdateCard key={u.id} u={u} seen={isSeen(u)} onGotIt={() => markSeen(u)} />)}

      {!current ? (
        <Card><div style={{ fontSize: 16, fontWeight: 600 }}>You’re all done. Thank you!</div><p style={{ color: 'var(--muted)', fontSize: 14, marginTop: 6 }}>No more shifts on your schedule.</p></Card>
      ) : (
        <ShiftCard a={current} onNow={!!onNow} now={now} team={team[current.dayShiftId] || []} />
      )}
    </>
  )
}

function ShiftCard({ a, onNow, now, team }) {
  let when
  if (onNow) when = `Until ${fmtTime(a.end)}`
  else if (a.date === now.date) when = `Today · until ${fmtTime(a.end)}`
  else if (a.date === addDay(now.date, 1)) when = `Tomorrow · until ${fmtTime(a.end)}`
  else when = `${a.dayLabel || longDate(a.date)} · until ${fmtTime(a.end)}`
  const holes = a.holes || []
  const lead = a.teamLead
  return (
    <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
      <div style={{ padding: '14px 14px 12px', borderBottom: '1px solid var(--border-soft)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, color: 'var(--teal-text)' }}>
          <span aria-hidden style={{ width: 7, height: 7, borderRadius: 4, background: 'var(--teal)' }} />{onNow ? 'On now' : 'Next up'}
        </div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 4 }}>
          <span style={{ fontSize: 34, fontWeight: 600, letterSpacing: '-1px' }}>{fmtTime(a.start)}</span>
          <span style={{ color: 'var(--muted)' }}>{when}</span>
        </div>
      </div>
      <div style={{ padding: '2px 14px' }}>
        <Row label="Job">{a.job?.name}{a.position != null && <span style={{ color: 'var(--muted)', fontWeight: 400 }}> · {a.shiftName}</span>}</Row>
        {a.job?.meetAt && <Row label="Meet at">{a.job.meetAt}</Row>}
        {holes.length > 0 && (
          <Row label="Holes">
            <span style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {holes.map((h, i) => <span key={i} style={{ minWidth: 24, height: 24, padding: '0 4px', boxSizing: 'border-box', borderRadius: 5, background: 'var(--active)', color: 'var(--accent)', fontSize: 12, fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{h}</span>)}
            </span>
          </Row>
        )}
        {a.equipment && <Row label="Equipment"><span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text)' }}><span style={{ color: 'var(--muted)' }}><Icon d={ICONS.tractor} size={16} /></span>{a.equipment}</span></Row>}
        {lead && (
          <div style={{ display: 'grid', gridTemplateColumns: '92px 1fr auto', gap: 8, alignItems: 'center', padding: '8px 0' }}>
            <span style={{ color: 'var(--muted)', fontSize: 13 }}>Team lead</span>
            <span>{lead.name}</span>
            {lead.phone
              ? <a href={`tel:${lead.phone}`} style={{ height: 34, padding: '0 12px', borderRadius: 8, border: '1px solid var(--border)', color: 'var(--accent)', fontWeight: 600, fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none' }}><Icon d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z" size={14} />Call</a>
              : <span />}
          </div>
        )}
      </div>
      {team.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', borderTop: '1px solid var(--border-soft)' }}>
          <span style={{ fontWeight: 600, fontSize: 13 }}>Your team · {team.length}</span>
          <span style={{ display: 'flex' }}>
            {team.slice(0, 6).map((m, i) => (
              m.photo
                ? <img key={i} src={m.photo} alt={m.first} title={lastInitial(m.name)} style={{ width: 28, height: 28, borderRadius: 14, marginLeft: -6, border: '2px solid var(--surface)', objectFit: 'cover' }} />
                : <span key={i} title={lastInitial(m.name)} style={{ width: 28, height: 28, borderRadius: 14, marginLeft: -6, border: '2px solid var(--surface)', background: 'var(--track)', color: 'var(--text-2)', fontSize: 10, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{initials(m.name)}</span>
            ))}
            {team.length > 6 && <span style={{ width: 28, height: 28, borderRadius: 14, marginLeft: -6, border: '2px solid var(--surface)', background: 'var(--track)', color: 'var(--text-2)', fontSize: 10, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>+{team.length - 6}</span>}
          </span>
        </div>
      )}
    </div>
  )
}

function Shifts({ p, days, assignments, now }) {
  const byDate = {}
  assignments.forEach((a) => { if (!byDate[a.date]) byDate[a.date] = a })
  if (!days.length) return <Empty line="No days set for the event yet." />
  return (
    <>
      <div style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-0.3px' }}>Your shifts</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {days.map((d) => {
          const a = byDate[d.date]
          const isToday = d.date === now.date
          return (
            <div key={d.date} style={{ display: 'flex', gap: 12, alignItems: 'center', background: isToday ? 'var(--active)' : 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: 12 }}>
              <div style={{ textAlign: 'center', width: 42, flexShrink: 0 }}>
                <div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase' }}>{new Date(d.date + 'T00:00:00').toLocaleDateString('en-US', { month: 'short' })}</div>
                <div style={{ fontSize: 20, fontWeight: 600 }}>{new Date(d.date + 'T00:00:00').getDate()}</div>
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontWeight: 600, fontSize: 14 }}>{d.label}{isToday && <span style={{ color: 'var(--accent)', fontWeight: 600 }}> · Today</span>}</div>
                {a
                  ? <div style={{ fontSize: 13, color: 'var(--text-2)' }}>{a.job?.name} · {fmtTime(a.start)}–{fmtTime(a.end)}</div>
                  : <div style={{ fontSize: 13, color: 'var(--muted)' }}>No shift</div>}
              </div>
              {!a && <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 4, background: 'var(--track)', color: 'var(--muted)' }}>Off</span>}
            </div>
          )
        })}
      </div>
    </>
  )
}

function MapTab({ token, hasMap }) {
  const [maps, setMaps] = useState(null)
  useEffect(() => {
    if (!hasMap) { setMaps([]); return }
    let off = false
    fetch('/api/portal-maps', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) })
      .then((r) => r.json()).then((d) => { if (!off) setMaps(Array.isArray(d.maps) ? d.maps : []) }).catch(() => { if (!off) setMaps([]) })
    return () => { off = true }
  }, [token, hasMap])
  return (
    <>
      <div style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-0.3px' }}>Map</div>
      {maps === null ? <Empty line="Loading…" />
        : maps.length === 0 ? <Empty line="No maps posted yet." />
          : maps.map((m, i) => (
            <div key={i} style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
              {m.label && <div style={{ padding: '8px 12px', fontSize: 13, fontWeight: 600, borderBottom: '1px solid var(--border-soft)' }}>{m.label}</div>}
              <img src={m.src} alt={m.label || 'Map'} onClick={() => { try { window.open(m.src, '_blank') } catch { /* ignore */ } }} style={{ width: '100%', display: 'block', cursor: 'zoom-in' }} />
            </div>
          ))}
      {maps && maps.length > 0 && <p style={{ color: 'var(--muted)', fontSize: 12 }}>Tap a map to open it full screen and pinch to zoom.</p>}
    </>
  )
}

function wmo(code) {
  if (code === 0) return 'Clear'
  if (code <= 3) return 'Partly cloudy'
  if (code <= 48) return 'Fog'
  if (code <= 67) return 'Rain'
  if (code <= 77) return 'Snow'
  if (code <= 82) return 'Showers'
  if (code <= 86) return 'Snow'
  return 'Storms'
}
const hourLabel = (iso) => { const h = Number(iso.slice(11, 13)); const am = h < 12 ? 'a' : 'p'; const hr = h % 12 === 0 ? 12 : h % 12; return `${hr}${am}` }
const dowLabel = (iso) => { try { return new Date(iso + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short' }) } catch { return iso } }

function Weather() {
  const [w, setW] = useState(undefined)
  useEffect(() => {
    let off = false
    fetch('/api/tournament-weather').then((r) => r.json()).then((d) => { if (!off) setW(d) }).catch(() => { if (!off) setW({ error: 1 }) })
    return () => { off = true }
  }, [])
  if (w === undefined) return <><div style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-0.3px' }}>Weather</div><Empty line="Loading…" /></>
  if (!w || w.error || !w.now) return <><div style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-0.3px' }}>Weather</div><Empty line="Weather not available right now." /></>
  return (
    <>
      <div style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-0.3px' }}>Weather</div>
      <Card>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
          <span style={{ fontSize: 40, fontWeight: 600, letterSpacing: '-1px' }}>{w.now.temp}°</span>
          <span style={{ color: 'var(--muted)' }}>{wmo(w.now.code)} · {w.now.wind} mph wind</span>
        </div>
      </Card>
      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)' }}>Next 12 hours</div>
      <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
        {w.hours.map((h, i) => (
          <div key={i} style={{ flex: '0 0 auto', width: 62, textAlign: 'center', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: '8px 4px' }}>
            <div style={{ fontSize: 11, color: 'var(--muted)' }}>{hourLabel(h.time)}</div>
            <div style={{ fontSize: 16, fontWeight: 600, margin: '2px 0' }}>{h.temp}°</div>
            <div style={{ fontSize: 11, color: 'var(--teal-text)' }}>{h.pop}%</div>
            <div style={{ fontSize: 10, color: 'var(--muted)' }}>{h.wind} mph</div>
          </div>
        ))}
      </div>
      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)' }}>7 days</div>
      <Card>
        {w.days.map((d, i) => (
          <div key={i} style={{ display: 'grid', gridTemplateColumns: '48px 1fr auto auto', gap: 10, alignItems: 'center', padding: '7px 0', borderBottom: i < w.days.length - 1 ? '1px solid var(--border-soft)' : 'none' }}>
            <span style={{ fontWeight: 600, fontSize: 13 }}>{i === 0 ? 'Today' : dowLabel(d.date)}</span>
            <span style={{ color: 'var(--muted)', fontSize: 13 }}>{wmo(d.code)}</span>
            <span style={{ color: 'var(--teal-text)', fontSize: 12 }}>{d.pop}%</span>
            <span style={{ fontSize: 13 }}><b>{d.max}°</b> <span style={{ color: 'var(--muted)' }}>{d.min}°</span></span>
          </div>
        ))}
      </Card>
    </>
  )
}

function More({ assignments, t, now }) {
  const seen = new Set()
  const jobs = []
  assignments.forEach((a) => { const n = a.job?.name; if (n && !seen.has(n)) { seen.add(n); jobs.push(a.job) } })
  const meals = [...(t.meals || [])].filter((m) => m && (m.meal || m.time || m.place))
  meals.sort((a, b) => (a.date === now.date ? -1 : b.date === now.date ? 1 : String(a.date).localeCompare(String(b.date))))
  const contacts = (t.contacts || []).filter((c) => c && (c.name || c.label || c.phone))
  return (
    <>
      <div style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-0.3px' }}>More</div>

      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)', marginTop: 4 }}>Your jobs</div>
      {jobs.length === 0
        ? <Empty line="You haven’t been given a job yet. We’ll let you know when you are." />
        : jobs.map((j, i) => (
          <Card key={i}><div style={{ fontWeight: 600, fontSize: 15 }}>{j.name}</div>{j.description ? <p style={{ color: 'var(--text-2)', fontSize: 14, marginTop: 6, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{j.description}</p> : <p style={{ color: 'var(--muted)', fontSize: 13, marginTop: 6 }}>No description yet.</p>}</Card>
        ))}

      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)', marginTop: 8 }}>Meals</div>
      {meals.length === 0 ? <Empty line="No meals posted yet." /> : (
        <Card>
          {meals.map((m, i) => (
            <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '7px 0', borderBottom: i < meals.length - 1 ? '1px solid var(--border-soft)' : 'none' }}>
              <div><div style={{ fontWeight: 600, fontSize: 14 }}>{m.meal || 'Meal'}{m.date === now.date && <span style={{ color: 'var(--teal-text)', fontWeight: 600 }}> · Today</span>}</div><div style={{ color: 'var(--muted)', fontSize: 12 }}>{[dowLabel(m.date), m.place].filter(Boolean).join(' · ')}</div></div>
              <div style={{ color: 'var(--text-2)', fontSize: 13, whiteSpace: 'nowrap' }}>{m.time}</div>
            </div>
          ))}
        </Card>
      )}

      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)', marginTop: 8 }}>Info</div>
      <Card>
        <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>Key contacts</div>
        {contacts.length === 0 ? <p style={{ color: 'var(--muted)', fontSize: 13 }}>No contacts posted yet.</p> : contacts.map((c, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '6px 0', borderBottom: i < contacts.length - 1 ? '1px solid var(--border-soft)' : 'none' }}>
            <div style={{ minWidth: 0 }}><div style={{ fontSize: 14 }}>{c.name || c.label}</div>{c.label && c.name && <div style={{ color: 'var(--muted)', fontSize: 12 }}>{c.label}</div>}</div>
            {c.phone && <a href={`tel:${c.phone}`} style={{ height: 32, padding: '0 12px', borderRadius: 8, border: '1px solid var(--border)', color: 'var(--accent)', fontWeight: 600, fontSize: 13, display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>Call</a>}
          </div>
        ))}
        {t.id && <a href={`/handbook?t=${t.id}`} style={{ display: 'inline-block', marginTop: 10, color: 'var(--accent)', fontWeight: 600, fontSize: 14, textDecoration: 'none' }}>Open the handbook →</a>}
      </Card>
    </>
  )
}

// The team lead's crew: everyone assigned under them, grouped by day + shift +
// job, with each person's check-in for that day and a tap-to-call. Loaded only
// when the Crew tab is opened (leads only) so it stays off everyone else's load.
function CrewTab({ token, now }) {
  const [data, setData] = useState(undefined)
  useEffect(() => {
    let off = false
    fetch('/api/portal-crew', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) })
      .then((r) => r.json()).then((d) => { if (!off) setData(d) }).catch(() => { if (!off) setData({ isLead: false, teams: [] }) })
    return () => { off = true }
  }, [token])
  const title = <div style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-0.3px' }}>Your crew</div>
  if (data === undefined) return <>{title}<Empty line="Loading…" /></>
  const teams = data.teams || []
  if (!teams.length) return <>{title}<Empty line="No one is assigned under you yet. Once the admin assigns people to a job you lead, they’ll show here." /></>
  // Today's groups first, then by date and start time.
  const sorted = [...teams].sort((a, b) => {
    const at = a.date === now.date ? 0 : 1, bt = b.date === now.date ? 0 : 1
    return at - bt || String(a.date).localeCompare(String(b.date)) || String(a.start).localeCompare(String(b.start))
  })
  return (
    <>
      {title}
      {sorted.map((g) => <CrewGroup key={g.dayShiftId + '|' + g.jobName} g={g} today={g.date === now.date} />)}
    </>
  )
}

function CrewGroup({ g, today }) {
  const members = g.members || []
  const inCount = members.filter((m) => m.inAt && !m.outAt).length
  const allIn = members.length > 0 && inCount === members.length
  return (
    <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
      <div style={{ padding: '12px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 15 }}>{g.jobName}</div>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>{[today ? 'Today' : g.dayLabel, g.shiftName, fmtTime(g.start)].filter(Boolean).join(' · ')}</div>
        </div>
        <span style={{ fontSize: 12, fontWeight: 600, padding: '3px 8px', borderRadius: 999, background: allIn ? 'var(--ok-bg)' : 'var(--active)', color: allIn ? 'var(--ok-fg)' : 'var(--teal-text)', whiteSpace: 'nowrap' }}>{inCount}/{members.length} in</span>
      </div>
      {members.map((m) => <CrewMember key={m.id} m={m} />)}
    </div>
  )
}

function CrewMember({ m }) {
  const isIn = m.inAt && !m.outAt
  const left = !!m.outAt
  const holes = m.holes || []
  const meta = [m.role, m.equipment, holes.length ? `Holes ${holes.join(', ')}` : null].filter(Boolean).join(' · ')
  const chip = left
    ? { bg: 'var(--warn-bg)', fg: 'var(--warn-fg)', text: `Left ${clockET(m.outAt)}` }
    : isIn
      ? { bg: 'var(--ok-bg)', fg: 'var(--ok-fg)', text: `In ${clockET(m.inAt)}` }
      : { bg: 'var(--track)', fg: 'var(--muted)', text: 'Not in' }
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderTop: '1px solid var(--border-soft)' }}>
      {m.photo
        ? <img src={m.photo} alt="" style={{ width: 34, height: 34, borderRadius: 17, objectFit: 'cover', flexShrink: 0 }} />
        : <span aria-hidden style={{ width: 34, height: 34, borderRadius: 17, flexShrink: 0, background: 'var(--track)', color: 'var(--text-2)', fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{initials(m.name)}</span>}
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontWeight: 600, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{m.name}</div>
        {meta && <div style={{ fontSize: 12, color: 'var(--muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{meta}</div>}
      </div>
      <span style={{ fontSize: 11, fontWeight: 600, padding: '3px 8px', borderRadius: 999, background: chip.bg, color: chip.fg, whiteSpace: 'nowrap' }}>{chip.text}</span>
      {m.phone && <a href={`tel:${m.phone}`} aria-label={`Call ${m.name}`} style={{ width: 36, height: 36, borderRadius: 8, border: '1px solid var(--border)', color: 'var(--accent)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, textDecoration: 'none' }}><Icon d={ICONS.phone} size={16} /></a>}
    </div>
  )
}

function UpdateCard({ u, seen, onGotIt }) {
  const when = (() => { try { return new Date(u.postedAt).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) } catch { return '' } })()
  const seenTime = seen ? (u.seenAt ? new Date(u.seenAt).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }) : 'just now') : ''
  return (
    <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--muted)' }}>
        {u.urgent && <span style={{ fontWeight: 600, padding: '1px 6px', borderRadius: 4, background: 'var(--bad-bg)', color: 'var(--bad-fg)' }}>Urgent</span>}
        <span>Update · {when}</span>
      </div>
      <div style={{ fontWeight: 600, fontSize: 15 }}>{u.title}</div>
      {u.body && <div style={{ color: 'var(--text-2)', fontSize: 14, lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>{u.body}</div>}
      {seen
        ? <div style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 6, color: 'var(--ok-fg)', fontWeight: 500, fontSize: 13 }}><Icon d="M20 6 9 17l-5-5" size={15} />Seen {seenTime === 'just now' ? 'just now' : `at ${seenTime}`}</div>
        : <button onClick={onGotIt} style={{ marginTop: 4, height: 44, borderRadius: 8, border: 'none', background: 'var(--accent)', color: 'var(--on-accent)', fontWeight: 600, fontSize: 15, cursor: 'pointer' }}>Got it</button>}
    </div>
  )
}

function Row({ label, children }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '92px 1fr', gap: 8, alignItems: 'center', padding: '9px 0', borderBottom: '1px solid var(--border-soft)' }}>
      <span style={{ color: 'var(--muted)', fontSize: 13 }}>{label}</span>
      <span style={{ fontWeight: 600 }}>{children}</span>
    </div>
  )
}
function Card({ children }) { return <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: 14 }}>{children}</div> }
function Soon({ title, line }) { return <><div style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-0.3px' }}>{title}</div><Card><p style={{ color: 'var(--muted)', fontSize: 14 }}>{line}</p></Card></> }
function Empty({ line }) { return <Card><p style={{ color: 'var(--muted)', fontSize: 14, textAlign: 'center', padding: '8px 0' }}>{line}</p></Card> }
