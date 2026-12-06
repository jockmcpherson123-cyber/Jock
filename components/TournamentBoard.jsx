'use client'

// Read-only tournament board for a shop / clubhouse TV. A deliberately dark,
// navy/teal full-screen display: live check-in numbers and the job board (who's
// assigned where and who has arrived), updating in real time as people are
// checked in at the desk. Check-in is read per day, so this shows today.
import { useState, useEffect, useCallback } from 'react'
import * as db from '@/lib/db'
import { personStatus, rosterStats, byCommittee, committeesOf, shiftLabel } from '@/lib/tournament'

// The board's own dark palette, built from the app's navy/teal identity. It is
// fixed (not device-themed) so the TV always shows the dark board.
const C = {
  bg: '#0C1C30',          // deep navy ground
  panel: 'rgba(255,255,255,0.05)',
  panelEdge: 'rgba(255,255,255,0.09)',
  text: '#F3F7FB',
  dim: 'rgba(243,247,251,0.55)',
  faint: 'rgba(243,247,251,0.32)',
  teal: '#2DD4BF',
  tealDim: '#5EEAD4',
  ok: '#5FD69A',          // checked in
  warn: '#E7B160',        // not in yet
  bad: '#F2817A',         // late
  track: 'rgba(255,255,255,0.12)',
}

export default function TournamentBoard() {
  const [tournament, setTournament] = useState(null)
  const [people, setPeople] = useState([])
  const [loading, setLoading] = useState(true)
  const [now, setNow] = useState(new Date())

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30000)
    return () => clearInterval(id)
  }, [])

  const loadTournament = useCallback(async () => {
    try {
      const list = await db.fetchTournaments()
      const active = list.find((t) => t.isActive) || list[0] || null
      setTournament(active)
      return active
    } catch (e) { console.error(e); return null }
    finally { setLoading(false) }
  }, [])

  const loadPeople = useCallback(async (tid) => {
    if (!tid) return
    try { setPeople(await db.fetchPeople(tid)) } catch (e) { console.error(e) }
  }, [])

  useEffect(() => { loadTournament().then((t) => t && loadPeople(t.id)) }, [loadTournament, loadPeople])

  useEffect(() => {
    if (!tournament?.id) return
    const off = db.subscribeTournamentPeople(tournament.id, () => loadPeople(tournament.id))
    return off
  }, [tournament?.id, loadPeople])

  if (loading) return <Screen><p style={{ color: C.dim, fontSize: 22 }}>Loading…</p></Screen>
  if (!tournament) return <Screen><p style={{ color: C.dim, fontSize: 22 }}>No active tournament. Set one active in the app.</p></Screen>

  const stats = rosterStats(people)
  const committees = committeesOf(tournament)
  const { map } = byCommittee(people, committees)
  const active = committees.filter((c) => (map[c] || []).length > 0)
  const pct = stats.total ? Math.round((stats.here / stats.total) * 100) : 0
  const clock = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  const dateLine = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })

  return (
    <Screen>
      {/* Header */}
      <header style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 24, marginBottom: 28 }}>
        <div style={{ minWidth: 0 }}>
          <p style={{ color: C.teal, fontSize: 15, letterSpacing: '0.32em', textTransform: 'uppercase', fontWeight: 700, margin: 0 }}>Grounds Operations</p>
          <h1 style={{ color: C.text, fontSize: 52, fontWeight: 700, letterSpacing: '-1px', margin: '6px 0 0', lineHeight: 1.05 }}>{tournament.name}</h1>
          <p style={{ color: C.dim, fontSize: 18, margin: '8px 0 0' }}>{dateLine}</p>
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0 }}>
          <div style={{ color: C.text, fontSize: 60, fontWeight: 700, fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>{clock}</div>
          <div style={{ color: C.faint, fontSize: 15, letterSpacing: '0.15em', textTransform: 'uppercase', fontWeight: 600, marginTop: 6 }}>Course time</div>
        </div>
      </header>

      {/* Big stat tiles */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 18, marginBottom: 14 }}>
        <BigStat n={stats.here} label="Checked in" color={C.ok} />
        <BigStat n={stats.waiting} label="Not in yet" color={C.warn} />
        <BigStat n={stats.late} label="Late" color={stats.late ? C.bad : C.dim} />
        <BigStat n={stats.total} label="Total roster" color={C.text} />
      </div>

      {/* Arrival progress */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 28 }}>
        <div style={{ flex: 1, height: 12, borderRadius: 999, background: C.track, overflow: 'hidden' }}>
          <div style={{ width: `${pct}%`, height: '100%', background: C.ok, borderRadius: 999, transition: 'width .4s ease' }} />
        </div>
        <div style={{ color: C.dim, fontSize: 17, fontWeight: 600, whiteSpace: 'nowrap' }}>{pct}% in</div>
      </div>

      {/* Job board */}
      {active.length === 0 ? (
        <div style={{ color: C.dim, fontSize: 20 }}>No one is assigned to a committee yet.</div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 18, alignItems: 'start' }}>
          {active.map((c) => {
            const list = map[c] || []
            const inCount = list.filter((p) => personStatus(p).key === 'in').length
            const full = inCount === list.length
            return (
              <div key={c} style={{ borderRadius: 18, padding: 20, background: C.panel, border: `1px solid ${C.panelEdge}` }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingBottom: 12, marginBottom: 12, borderBottom: `2px solid ${C.teal}` }}>
                  <span style={{ color: C.text, fontSize: 22, fontWeight: 700 }}>{c}</span>
                  <span style={{ fontSize: 20, fontWeight: 700, color: full ? C.ok : C.warn, fontVariantNumeric: 'tabular-nums' }}>{inCount}/{list.length}</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {list.map((p) => {
                    const st = personStatus(p)
                    const dot = st.key === 'in' ? C.ok : st.late ? C.bad : C.faint
                    return (
                      <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span style={{ width: 11, height: 11, borderRadius: 999, flexShrink: 0, background: dot }} />
                        <span style={{ fontSize: 18, color: st.key === 'in' ? C.text : C.dim, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name}</span>
                        <span style={{ fontSize: 14, marginLeft: 'auto', flexShrink: 0, color: C.faint }}>{shiftLabel(tournament, p.shift)}</span>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </Screen>
  )
}

function Screen({ children }) {
  return <div style={{ minHeight: '100vh', background: C.bg, padding: 36, fontFamily: 'Inter, system-ui, sans-serif', colorScheme: 'dark' }}>{children}</div>
}

function BigStat({ n, label, color }) {
  return (
    <div style={{ borderRadius: 18, padding: '22px 20px', textAlign: 'center', background: C.panel, border: `1px solid ${C.panelEdge}` }}>
      <div style={{ fontSize: 68, fontWeight: 700, lineHeight: 1, color, fontVariantNumeric: 'tabular-nums' }}>{n}</div>
      <div style={{ fontSize: 15, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.1em', marginTop: 8, color: C.dim }}>{label}</div>
    </div>
  )
}
