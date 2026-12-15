// Public, unauthenticated read-only endpoint for the crew's phone views — the
// live job board and the mowing routes — reached from QR codes. Uses the
// Supabase service role (server-side only) and requires the club parts key
// (courseInfo.partsKey) so the fixed URLs aren't readable by just anyone.
//
//   GET ?view=board&k=KEY&date=YYYY-MM-DD[&course=Blue] → { tasks, club, crew,
//                                                           boardMessage, location }
//   GET ?view=routes&k=KEY → { courses, courseInfo }  (mowing route config)
import { createClient } from '@supabase/supabase-js'
import { tzInstant } from '@/lib/dates'

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createClient(url, key)
}

async function settings(supabase) {
  const { data } = await supabase.from('app_settings').select('course_info, location').eq('id', 1).maybeSingle()
  return { courseInfo: data?.course_info || {}, location: data?.location || null }
}
function keyOk(courseInfo, k) {
  return !!k && !!courseInfo?.partsKey && courseInfo.partsKey === k
}

// Public crew views get an ALLOW-LIST of only the display/config keys they need
// — default-deny, so sensitive settings (partsKey, sensorKey, director PINs,
// spray budget, time off, report emails, AI program notes, rainfall logs, …)
// are never shipped to an unauthenticated viewer, even if new keys are added.
const CREW_SAFE_KEYS = [
  'clubName', 'deptName', 'courses', 'holes',
  'crew', 'crewMembers', 'boardMessage',
  'mowingSets', 'mowingOrder', 'mowDirs', 'mowingRoutes', 'mowingDirections',
  'jobPpe', 'jobCards', 'jobTypes',
]
function safeCourseInfo(ci) {
  const out = {}
  for (const k of CREW_SAFE_KEYS) if (ci && ci[k] !== undefined) out[k] = ci[k]
  return out
}

function rowToTask(r) {
  return {
    id: r.id, date: r.task_date, job: r.job, area: r.area || '', assignee: r.assignee || '',
    equipment: r.equipment || '', course: r.course || '', status: r.status || 'todo',
    minutes: r.minutes ?? null, sort: r.sort ?? 0, notes: r.notes || '', groupNote: r.group_note || '', slot: r.slot || '1',
  }
}
const noStore = { 'Cache-Control': 'no-store' }

// Page through a table (Supabase caps a select at 1000 rows).
async function allRows(supabase, table, cols, dateCol, since) {
  const out = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from(table).select(cols).gte(dateCol, since).range(from, from + 999)
    if (error || !data?.length) break
    out.push(...data)
    if (data.length < 1000) break
  }
  return out
}

export async function GET(request) {
  const supabase = admin()
  if (!supabase) return Response.json({ error: 'Not configured' }, { status: 500 })
  const sp = new URL(request.url).searchParams
  const { courseInfo, location } = await settings(supabase)
  if (!keyOk(courseInfo, sp.get('k'))) return Response.json({ error: 'Not authorized' }, { status: 401 })

  const view = sp.get('view')
  if (view === 'data') {
    // Config the crew's Field Data page needs: indicator greens + wetting
    // products (for moisture), and the area list (for clippings/speed/scouting).
    const { data } = await supabase.from('app_settings').select('areas').eq('id', 1).maybeSingle()
    // Which dates already have a reading, per green/area, for this year — so
    // the page can warn before a second entry for the same day (hand entries
    // and DEACON back-fills share this page).
    const since = `${new Date().getFullYear()}-01-01`
    const [clipRows, speedRows, firmRows] = await Promise.all([
      allRows(supabase, 'clippings', 'area, clip_date', 'clip_date', since),
      allRows(supabase, 'greens_speeds', 'area, reading_date', 'reading_date', since),
      allRows(supabase, 'greens_firmness', 'area, reading_date', 'reading_date', since),
    ])
    const entered = { moisture: {}, clipping: {}, greenspeed: {}, firmness: {} }
    const add = (bucket, key, date) => {
      if (!key || !date || date < since) return
      const list = (bucket[key] ||= [])
      if (!list.includes(date)) list.push(date)
    }
    for (const r of courseInfo.wetting?.readings || []) add(entered.moisture, r.greenId, r.date)
    for (const r of clipRows) add(entered.clipping, r.area, r.clip_date)
    for (const r of speedRows) add(entered.greenspeed, r.area, r.reading_date)
    for (const r of firmRows) add(entered.firmness, r.area, r.reading_date)
    return Response.json({
      club: courseInfo.clubName || '',
      wetting: courseInfo.wetting || {},
      areas: Object.keys(data?.areas || {}),
      courses: (courseInfo.courses || []).map((c) => c && c.name).filter(Boolean),
      entered,
      location,
    }, { headers: noStore })
  }
  if (view === 'routes') {
    // Also report who's mowing greens today so the phone view can auto-pick the
    // matching mower-count route layout. A greens-mowing job is any job whose
    // name mentions both "mow" and "green".
    let greensMowToday = []
    const date = sp.get('date')
    if (date) {
      const { data } = await supabase.from('crew_tasks').select('job, course, assignee').eq('task_date', date)
      const isGreensMow = (j) => { const s = String(j || '').toLowerCase(); return s.includes('mow') && s.includes('green') }
      greensMowToday = (data || []).filter((t) => isGreensMow(t.job)).map((t) => ({ course: t.course || '', assignee: t.assignee || '' }))
    }
    return Response.json({ courses: courseInfo.courses || [], courseInfo: safeCourseInfo(courseInfo), greensMowToday }, { headers: noStore })
  }

  if (view === 'rig') {
    // What's loaded in a sprayer: the registry + the mix snapshots set from the
    // spray records. No login — just the club key, like the other crew views.
    return Response.json({
      club: courseInfo.clubName || '',
      sprayers: courseInfo.sprayers || [],
      rigMix: courseInfo.rigMix || {},
      location,
    }, { headers: noStore })
  }

  // Default: the job board for one day.
  const date = sp.get('date')
  let q = supabase.from('crew_tasks').select('*')
  if (date) q = q.gte('task_date', date).lte('task_date', date)
  q = q.order('sort', { ascending: true })
  const { data, error } = await q
  if (error) return Response.json({ error: error.message }, { status: 500 })
  return Response.json({
    tasks: (data || []).map(rowToTask),
    club: courseInfo.clubName || '',
    crew: courseInfo.crew || {},
    boardMessage: courseInfo.boardMessage || '',
    courseInfo: safeCourseInfo(courseInfo),
    location,
  }, { headers: noStore })
}

// ── crew data submission (no login, club key required) ──────────────────────
// The crew's Field Data QR page posts here to record what they collect on
// morning rounds: moisture, clipping yields, greens speed, scouting.
const today = () => new Date().toISOString().slice(0, 10)
// Server clock is UTC; allow one day of slack so a phone's local "today" is
// accepted everywhere west of UTC (and east of it, early in the day).
const tomorrow = () => new Date(Date.now() + 86400000).toISOString().slice(0, 10)
function stats(values) {
  const v = (values || []).map(Number).filter((x) => Number.isFinite(x))
  if (!v.length) return { avg: null, cv: null }
  const avg = v.reduce((s, x) => s + x, 0) / v.length
  if (v.length < 2 || avg === 0) return { avg: Math.round(avg * 10) / 10, cv: 0 }
  const variance = v.reduce((s, x) => s + (x - avg) ** 2, 0) / v.length
  const cv = (Math.sqrt(variance) / avg) * 100
  return { avg: Math.round(avg * 10) / 10, cv: Math.round(cv * 10) / 10 }
}
const newId = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2))

export async function POST(request) {
  const supabase = admin()
  if (!supabase) return Response.json({ error: 'Not configured' }, { status: 500 })
  let body
  try { body = await request.json() } catch { return Response.json({ error: 'bad_request' }, { status: 400 }) }
  const { courseInfo } = await settings(supabase)
  if (!keyOk(courseInfo, body?.k)) return Response.json({ error: 'Not authorized' }, { status: 401 })

  const action = body.action
  // The page sends the reading's date (local, YYYY-MM-DD) — today by default,
  // or an earlier day when back-filling. Never a future day.
  const date = /^\d{4}-\d{2}-\d{2}$/.test(body.date || '') && body.date <= tomorrow() ? body.date : today()
  try {
    if (action === 'clipping') {
      const rows = (body.rows || []).filter((r) => r.area).map((r) => ({
        area: r.area, clip_date: date, volume: r.volume ?? null, unit: r.unit || 'mL', notes: r.notes || '',
      }))
      if (!rows.length) return Response.json({ error: 'no_rows' }, { status: 400 })
      const { error } = await supabase.from('clippings').insert(rows)
      if (error) throw error
      return Response.json({ ok: true, n: rows.length })
    }
    if (action === 'greenspeed') {
      const rows = (body.rows || []).filter((r) => r.area).map((r) => ({
        area: r.area, reading_date: date, speed: r.speed ?? null, notes: r.notes || '',
      }))
      if (!rows.length) return Response.json({ error: 'no_rows' }, { status: 400 })
      // Upsert so a second tap for the same green + day updates, not duplicates.
      const { error } = await supabase.from('greens_speeds').upsert(rows, { onConflict: 'area,reading_date' })
      if (error) throw error
      return Response.json({ ok: true, n: rows.length })
    }
    if (action === 'firmness') {
      const rows = (body.rows || []).filter((r) => r.area).map((r) => ({
        area: r.area, reading_date: date, firmness: r.firmness ?? null, unit: r.unit || 'Gravities', notes: r.notes || '',
      }))
      if (!rows.length) return Response.json({ error: 'no_rows' }, { status: 400 })
      const { error } = await supabase.from('greens_firmness').upsert(rows, { onConflict: 'area,reading_date,unit' })
      if (error) throw error
      return Response.json({ ok: true, n: rows.length })
    }
    if (action === 'scouting') {
      const row = {
        area: body.area || '', observed_date: date, kind: body.kind || 'Other',
        target: body.target || '', severity: body.severity || '', notes: body.notes || '', photo: body.photo || '',
      }
      const { error } = await supabase.from('scouting').insert(row)
      if (error) throw error
      return Response.json({ ok: true })
    }
    if (action === 'setstatus') {
      // The per-person Crew QR page ticks a job done (or back). Status only —
      // never any time/minutes. The club key already gates this.
      const id = body.taskId
      const status = ['todo', 'doing', 'done'].includes(body.status) ? body.status : 'done'
      if (!id) return Response.json({ error: 'no_task' }, { status: 400 })
      const { error } = await supabase.from('crew_tasks').update({ status }).eq('id', id)
      if (error) throw error
      return Response.json({ ok: true })
    }
    if (action === 'moisture') {
      const greenId = body.greenId
      // Prefer {pointId, value, lat, lng} pairs (so a value keeps its own point);
      // fall back to the old parallel values[]/points[] arrays.
      const pairs = Array.isArray(body.readings)
        ? body.readings.map((r) => ({ v: Number(r.value), lat: r.lat ?? null, lng: (r.lng ?? r.lon) ?? null, label: r.label || '', pointId: r.pointId })).filter((r) => Number.isFinite(r.v))
        : null
      const values = pairs ? pairs.map((r) => r.v) : (body.values || []).map(Number).filter(Number.isFinite)
      if (!greenId || !values.length) return Response.json({ error: 'no_values' }, { status: 400 })
      const { avg, cv } = stats(values)
      const { data } = await supabase.from('app_settings').select('course_info').eq('id', 1).maybeSingle()
      const ci = data?.course_info || {}
      const wetting = ci.wetting || {}
      const green = (wetting.greens || []).find((g) => g.id === greenId) || null
      // Each reading's own point (from the pairs) or the parallel points array.
      const points = pairs ? pairs.map((r) => ({ lat: r.lat, lng: r.lng, label: r.label })) : (Array.isArray(body.points) ? body.points : (green?.points || []))
      // The full spots list to persist back (so saved GPS stays current).
      const savedPoints = Array.isArray(body.points) ? body.points : null

      // Keep the green's saved GPS spots current either way.
      let greens = wetting.greens || []
      if (savedPoints) greens = greens.map((g) => (g.id === greenId ? { ...g, points: savedPoints } : g))

      // One moisture system: if this indicator green is linked to a course-map
      // green, write the unified moisture tables (so the reading shows on the
      // merged moisture screen and the heatmap). The area row gives us the right
      // club/course without a login. Otherwise fall back to the settings store.
      let wroteUnified = false
      if (green?.areaId) {
        try {
          const { data: area } = await supabase.from('areas').select('club_id, course_id').eq('id', green.areaId).maybeSingle()
          if (area?.club_id) {
            const takenAt = tzInstant(date, '12:00') // real Eastern midday instant, not a zoneless string read as UTC
            const { data: round } = await supabase.from('moisture_rounds').insert({
              club_id: area.club_id, area_id: green.areaId, started_at: takenAt, ended_at: takenAt,
              n_readings: values.length, avg_vwc: avg, min_vwc: Math.min(...values), max_vwc: Math.max(...values),
            }).select('id').single()
            if (round?.id) {
              const rows = values.map((v, i) => {
                const p = points[i] || {}
                return {
                  club_id: area.club_id, course_id: area.course_id || null, taken_at: takenAt,
                  lat: p.lat ?? null, lon: (p.lng ?? p.lon) ?? null, vwc_pct: v, source: 'manual',
                  spot: p.label || `Spot ${i + 1}`, area_id: green.areaId, round_id: round.id,
                }
              })
              const { error: rErr } = await supabase.from('moisture_readings').insert(rows)
              if (!rErr) wroteUnified = true
            }
          }
        } catch (e) { /* fall back to the settings store below */ }
      }

      if (wroteUnified) {
        // Persist only the updated spots — not a duplicate reading in the old store.
        if (savedPoints) {
          await supabase.from('app_settings').update({ course_info: { ...ci, wetting: { ...wetting, greens } } }).eq('id', 1)
        }
      } else {
        const reading = { id: newId(), greenId, date, values, avg, cv }
        const nextCi = { ...ci, wetting: { ...wetting, greens, readings: [...(wetting.readings || []), reading] } }
        const { error } = await supabase.from('app_settings').update({ course_info: nextCi }).eq('id', 1)
        if (error) throw error
      }
      return Response.json({ ok: true, avg, cv })
    }
    return Response.json({ error: 'unknown_action' }, { status: 400 })
  } catch (e) {
    return Response.json({ error: e?.message || 'save_failed' }, { status: 500 })
  }
}
