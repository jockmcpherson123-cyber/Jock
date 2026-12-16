// lib/db/tournament.js — split out of the old single lib/db.js (behaviour unchanged).
import { DEFAULT_SHIFTS, datesBetween, defaultDayLabel, uniqueCode } from '@/lib/tournament'
import { deleteById, supabase } from './_client.js'
import { currentClubId } from './settings.js'

// Tournaments, the people working them, and public sign-ups. Same real-columns
// + jsonb-blob shape as the rest of the app.
function rowToTournament(r) {
  return {
    id: r.id,
    name: r.name,
    startDate: r.start_date || '',
    endDate: r.end_date || '',
    location: r.location || '',
    isActive: !!r.is_active,
    signupOpen: !!r.signup_open,
    data: r.data || {},
  }
}

function rowToPerson(r) {
  const d = r.data || {}
  return {
    id: r.id,
    tournamentId: r.tournament_id,
    name: r.name,
    code: r.code,
    role: d.role || 'Volunteer',
    committee: d.committee || '',
    shift: d.shift || '',
    phone: d.phone || '',
    email: d.email || '',
    org: d.org || '',
    shirt: d.shirt || '',
    emergencyName: d.emergencyName || '',
    emergencyPhone: d.emergencyPhone || '',
    notes: d.notes || '',
    title: d.title || '',
    years: d.years ?? '',
    photo: d.photo || '',
    checkedInAt: d.checkedInAt || null,
    checkedOutAt: d.checkedOutAt || null,
    // Portal link status (real columns, phase45).
    hasPortalToken: !!r.portal_token_hash,
    portalSentAt: r.portal_sent_at || null,
    portalOpenedAt: r.portal_first_opened_at || null,
    data: d,
  }
}

// Store a person's portal link: the SHA-256 hash of the token (the plain token
// stays in the link), and the sent time. `reset` clears the opened stamp so the
// old link reads as expired. Returns the refreshed person.
export async function setPortalToken(personId, hash, { reset = false } = {}) {
  const now = new Date().toISOString()
  // The link stops working 2 days after the event ends.
  let expires = null
  try {
    const { data: p } = await supabase.from('tournament_people').select('tournament_id').eq('id', personId).single()
    if (p?.tournament_id) {
      const { data: t } = await supabase.from('tournaments').select('end_date, start_date').eq('id', p.tournament_id).single()
      const end = t?.end_date || t?.start_date
      if (end) { const d = new Date(`${end}T00:00:00`); d.setDate(d.getDate() + 2); d.setHours(23, 59, 59); expires = d.toISOString() }
    }
  } catch { /* no expiry if the event dates can't be read */ }
  const patch = { portal_token_hash: hash, portal_sent_at: now, portal_expires_at: expires, updated_at: now }
  if (reset) patch.portal_first_opened_at = null
  const { data, error } = await supabase.from('tournament_people').update(patch).eq('id', personId).select().single()
  if (error) throw error
  return rowToPerson(data)
}

// Fold a person object back into a jsonb blob (everything but the real columns).
function personToData(p) {
  return {
    // Start from whatever's already stored, so fields set by other flows — the
    // per-shift `checkins` map, review flags, answers, source — survive an edit
    // that doesn't touch them. Then overlay this person's edited fields.
    ...(p.data || {}),
    role: p.role || 'Volunteer',
    committee: p.committee || '',
    shift: p.shift || '',
    phone: p.phone || '',
    email: p.email || '',
    org: p.org || '',
    shirt: p.shirt || '',
    emergencyName: p.emergencyName || '',
    emergencyPhone: p.emergencyPhone || '',
    notes: p.notes || '',
    title: p.title || '',
    years: p.years === '' || p.years == null ? '' : Number(p.years),
    photo: p.photo || '',
    ...(p.checkedInAt !== undefined ? { checkedInAt: p.checkedInAt || null } : {}),
    ...(p.checkedOutAt !== undefined ? { checkedOutAt: p.checkedOutAt || null } : {}),
  }
}

export async function fetchTournaments() {
  const { data, error } = await supabase.from('tournaments').select('*').order('start_date', { ascending: false })
  if (error) throw error
  return (data || []).map(rowToTournament)
}

export async function createTournament(t) {
  const row = {
    club_id: await currentClubId(),
    name: t.name,
    start_date: t.startDate || null,
    end_date: t.endDate || null,
    location: t.location || '',
    is_active: !!t.isActive,
    signup_open: !!t.signupOpen,
    data: t.data || {},
  }
  const { data, error } = await supabase.from('tournaments').insert(row).select().single()
  if (error) throw error
  return rowToTournament(data)
}

export async function updateTournament(t) {
  const row = {
    name: t.name,
    start_date: t.startDate || null,
    end_date: t.endDate || null,
    location: t.location || '',
    is_active: !!t.isActive,
    signup_open: !!t.signupOpen,
    data: t.data || {},
    updated_at: new Date().toISOString(),
  }
  const { data, error } = await supabase.from('tournaments').update(row).eq('id', t.id).select().single()
  if (error) throw error
  return rowToTournament(data)
}

// Make one tournament the active one (clears the flag on all the others).
export async function setActiveTournament(id) {
  let e1 = (await supabase.from('tournaments').update({ is_active: false }).neq('id', id)).error
  if (e1) throw e1
  const { error } = await supabase.from('tournaments').update({ is_active: true }).eq('id', id)
  if (error) throw error
}

export async function deleteTournament(id) {
  await deleteById('tournaments', id)
}

export async function fetchPeople(tournamentId) {
  if (!tournamentId) return []
  const { data, error } = await supabase.from('tournament_people').select('*').eq('tournament_id', tournamentId).order('name')
  if (error) throw error
  return (data || []).map(rowToPerson)
}

export async function addPerson(tournamentId, p) {
  const clubId = await currentClubId()
  let code = p.code
  // Badge codes are unique per tournament (DB index). On a collision, mint a
  // fresh code and retry rather than failing the sign-up.
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = { tournament_id: tournamentId, club_id: clubId, name: p.name, code, data: personToData({ ...p, code }) }
    const { data, error } = await supabase.from('tournament_people').insert(row).select().single()
    if (!error) return rowToPerson(data)
    if (error.code !== '23505') throw error
    code = uniqueCode([code])
  }
  throw new Error('Could not assign a unique badge code — please try again.')
}

// Bulk insert (roster import / approving sign-ups). Codes must be set already.
export async function addPeople(tournamentId, list) {
  const clubId = await currentClubId()
  const rows = list.map((p) => ({ tournament_id: tournamentId, club_id: clubId, name: p.name, code: p.code, data: personToData(p) }))
  if (rows.length === 0) return 0
  const { error } = await supabase.from('tournament_people').insert(rows)
  if (error) throw error
  return rows.length
}

export async function updatePerson(p) {
  const row = { name: p.name, code: p.code, data: personToData(p), updated_at: new Date().toISOString() }
  const { data, error } = await supabase.from('tournament_people').update(row).eq('id', p.id).select().single()
  if (error) throw error
  return rowToPerson(data)
}

// Check a person in / out by their id — a lightweight jsonb patch so the desk is
// snappy. Reads the row, flips the timestamp, writes it back. Check-ins are kept
// per day (data.checkins[date] = { in, out }) so a 7-day event tracks each day
// separately; the flat checkedInAt/checkedOutAt fields mirror the given day for
// the TV board and older views. Checking in never overwrites an earlier check-in
// time for that day — the first scan wins — so a double-scan can't reset it.
export async function setCheckIn(id, checkedIn, date = null, half = 'AM', { method = 'desk', needsReview = false } = {}) {
  // Write only the check-in cell server-side (jsonb_set), so a concurrent edit
  // of this person isn't clobbered. First scan wins; needsReview flags a manual
  // check-in made from a far-away phone for the desk to look at.
  const { data, error } = await supabase.rpc('tp_set_checkin', {
    p_id: id, p_checked_in: !!checkedIn, p_date: date || '', p_half: half || 'AM',
    p_method: method, p_needs_review: !!needsReview,
  })
  if (error) throw error
  return rowToPerson(data)
}

// Is this person already checked in (and not out) for the given day + half? Reads
// the per-half cell (or a legacy whole-day cell), else the flat fields.
function alreadyInFor(person, date, half = 'AM') {
  if (date) {
    const day = person.data?.checkins?.[date]
    if (!day) return null
    const c = (day.AM || day.PM) ? day[half] : day
    return c?.in && !c?.out ? c.in : null
  }
  return person.checkedInAt && !person.checkedOutAt ? person.checkedInAt : null
}

// Check someone in by scanning their badge code. Returns { person, at } on a
// fresh check-in, { person, already, at } if they were already in for the day,
// or { error } so the scanner can show a clear message.
export async function checkInByCode(tournamentId, code, date = null, half = 'AM') {
  const clean = String(code || '').trim().toUpperCase()
  if (!clean) return { error: 'Empty code' }
  const { data, error } = await supabase.from('tournament_people')
    .select('*').eq('tournament_id', tournamentId).eq('code', clean).maybeSingle()
  if (error) throw error
  if (!data) return { error: `No one on the roster with code ${clean}` }
  const person = rowToPerson(data)
  const at = alreadyInFor(person, date, half)
  if (at) return { person, already: true, at }
  const updated = await setCheckIn(person.id, true, date, half)
  return { person: updated, at: alreadyInFor(updated, date, half) }
}

// Check someone in by the token hash from their badge QR (/me/<token>). Finds
// the person by portal_token_hash (RLS keeps it to this club) and checks them
// in. Plain-code badges still use checkInByCode.
export async function checkInByToken(tournamentId, hash, date = null, half = 'AM') {
  if (!hash) return { error: 'Empty badge' }
  const { data, error } = await supabase.from('tournament_people')
    .select('*').eq('tournament_id', tournamentId).eq('portal_token_hash', hash).maybeSingle()
  if (error) throw error
  if (!data) return { error: 'Badge not recognised' }
  const person = rowToPerson(data)
  const at = alreadyInFor(person, date, half)
  if (at) return { person, already: true, at }
  const updated = await setCheckIn(person.id, true, date, half)
  return { person: updated, at: alreadyInFor(updated, date, half) }
}

export async function deletePerson(id) {
  await deleteById('tournament_people', id)
}

// Live updates for the check-in desk and the TV board.
export function subscribeTournamentPeople(tournamentId, onChange) {
  const channel = supabase
    .channel(`tournament-people-${tournamentId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'tournament_people', filter: `tournament_id=eq.${tournamentId}` }, () => {
      try { onChange() } catch (e) { console.error('tournament realtime handler failed', e) }
    })
    .subscribe()
  return () => { supabase.removeChannel(channel) }
}

//    (day + AM/PM + course). Kept entirely separate from the daily Workboard's
//    crew_tasks so tournament shifts never show on the normal board. ────────────
function rowToShift(r) {
  return { id: r.id, tournamentId: r.tournament_id, day: r.day, half: r.half, course: r.course,
    assignment: r.assignment || '', area: r.area || '', tools: r.tools || '', supervisor: r.supervisor || '',
    personId: r.person_id || null, personName: r.person_name || '', sourceTab: r.source_tab || '', sort: r.sort ?? 0 }
}

export async function fetchShiftAssignments(tournamentId) {
  if (!tournamentId) return []
  const { data, error } = await supabase.from('tournament_shift_assignments').select('*')
    .eq('tournament_id', tournamentId).order('day').order('half').order('course').order('sort')
  if (error) throw error
  return (data || []).map(rowToShift)
}

export async function addShiftAssignment(tournamentId, a) {
  const row = { club_id: await currentClubId(), tournament_id: tournamentId, day: a.day, half: a.half, course: a.course,
    assignment: a.assignment || '', area: a.area || '', tools: a.tools || '', supervisor: a.supervisor || '',
    person_id: a.personId || null, person_name: a.personName || '', sort: a.sort ?? 0 }
  const { data, error } = await supabase.from('tournament_shift_assignments').insert(row).select().single()
  if (error) throw error
  return rowToShift(data)
}

export async function updateShiftAssignment(id, patch) {
  const row = {}
  const map = { assignment: 'assignment', area: 'area', tools: 'tools', supervisor: 'supervisor', personId: 'person_id', personName: 'person_name', sort: 'sort', day: 'day', half: 'half', course: 'course' }
  for (const k in map) if (k in patch) row[map[k]] = patch[k]
  row.updated_at = new Date().toISOString()
  const { data, error } = await supabase.from('tournament_shift_assignments').update(row).eq('id', id).select().single()
  if (error) throw error
  return rowToShift(data)
}

export async function deleteShiftAssignment(id) {
  await deleteById('tournament_shift_assignments', id)
}

// Set the supervisor for a whole course + shift at once.
export async function setShiftSupervisor(tournamentId, day, half, course, supervisor) {
  const { error } = await supabase.from('tournament_shift_assignments')
    .update({ supervisor, updated_at: new Date().toISOString() })
    .eq('tournament_id', tournamentId).eq('day', day).eq('half', half).eq('course', course)
  if (error) throw error
}

// Copy a whole day/shift (every course) onto another day/shift — replaces the target.
export async function copyShift(tournamentId, from, to) {
  const { data: src, error } = await supabase.from('tournament_shift_assignments').select('*')
    .eq('tournament_id', tournamentId).eq('day', from.day).eq('half', from.half)
  if (error) throw error
  if (!(src || []).length) return 0
  const clubId = await currentClubId()
  await supabase.from('tournament_shift_assignments').delete()
    .eq('tournament_id', tournamentId).eq('day', to.day).eq('half', to.half)
  const rows = src.map((r) => ({ club_id: clubId, tournament_id: tournamentId, day: to.day, half: to.half, course: r.course,
    assignment: r.assignment, area: r.area, tools: r.tools, supervisor: r.supervisor, person_id: r.person_id, person_name: r.person_name, source_tab: r.source_tab, sort: r.sort }))
  const { error: e2 } = await supabase.from('tournament_shift_assignments').insert(rows)
  if (e2) throw e2
  return rows.length
}

// One-time import from the workbook (public/tournament-shift-seed.json). Replaces
// every shift row for the tournament, so it's safe to run again.
export async function seedShiftAssignments(tournamentId, rows) {
  const clubId = await currentClubId()
  await supabase.from('tournament_shift_assignments').delete().eq('tournament_id', tournamentId)
  const payload = rows.map((r) => ({ club_id: clubId, tournament_id: tournamentId, day: r.day, half: r.half, course: r.course,
    assignment: r.assignment || '', area: r.area || '', tools: r.tools || '', supervisor: r.supervisor || '', person_name: '', source_tab: r.sourceTab || '', sort: r.sort ?? 0 }))
  for (let i = 0; i < payload.length; i += 300) {
    const { error } = await supabase.from('tournament_shift_assignments').insert(payload.slice(i, i + 300))
    if (error) throw error
  }
  return payload.length
}

export function subscribeShiftAssignments(tournamentId, onChange) {
  const channel = supabase.channel(`tsa-${tournamentId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'tournament_shift_assignments', filter: `tournament_id=eq.${tournamentId}` }, () => { try { onChange() } catch (e) { console.error(e) } })
    .subscribe()
  return () => { supabase.removeChannel(channel) }
}

const hhmm = (t) => (t ? String(t).slice(0, 5) : '')

const timeOrNull = (t) => (t && String(t).trim() ? String(t).trim() : null)

function rowToDay(r) { return { id: r.id, date: r.date, label: r.label || '', sort: r.sort ?? 0 } }

function rowToShiftTmpl(r) { return { id: r.id, name: r.name || '', start: hhmm(r.start_time), end: hhmm(r.end_time), sort: r.sort ?? 0 } }

function rowToDayShift(r) { return { id: r.id, dayId: r.day_id, shiftId: r.shift_id, start: hhmm(r.start_time), end: hhmm(r.end_time), active: r.active !== false } }

export async function fetchSchedule(tournamentId) {
  if (!tournamentId) return { days: [], shifts: [], dayShifts: [] }
  const [days, shifts, dayShifts] = await Promise.all([
    supabase.from('tournament_days').select('*').eq('tournament_id', tournamentId).order('sort'),
    supabase.from('tournament_shifts').select('*').eq('tournament_id', tournamentId).order('sort'),
    supabase.from('day_shifts').select('*').eq('tournament_id', tournamentId),
  ])
  if (days.error) throw days.error
  if (shifts.error) throw shifts.error
  if (dayShifts.error) throw dayShifts.error
  return {
    days: (days.data || []).map(rowToDay),
    shifts: (shifts.data || []).map(rowToShiftTmpl),
    dayShifts: (dayShifts.data || []).map(rowToDayShift),
  }
}

// Make the Days match the event's dates. Seeds the default AM/PM shift templates
// the first time, inserts any new dates, removes dates no longer in range (the
// caller confirms that), renumbers labels/sort in date order (blank labels get
// "Day N"), and ensures one day_shifts row per (day × shift). Returns the fresh
// schedule.
export async function syncScheduleDates(tournamentId, startDate, endDate) {
  const clubId = await currentClubId()
  const cur = await fetchSchedule(tournamentId)

  let shifts = cur.shifts
  if (!shifts.length) {
    const seed = DEFAULT_SHIFTS.map((s, i) => ({ club_id: clubId, tournament_id: tournamentId, name: s.label, start_time: s.start || null, end_time: s.end || null, sort: i }))
    const { data, error } = await supabase.from('tournament_shifts').insert(seed).select()
    if (error) throw error
    shifts = (data || []).map(rowToShiftTmpl)
  }

  const dates = datesBetween(startDate, endDate)
  const byDate = {}
  cur.days.forEach((d) => { byDate[d.date] = d })

  const missing = dates.filter((dt) => !byDate[dt])
  if (missing.length) {
    const rows = missing.map((dt) => ({ club_id: clubId, tournament_id: tournamentId, date: dt, label: '', sort: 0 }))
    const { data, error } = await supabase.from('tournament_days').insert(rows).select()
    if (error) throw error
    ;(data || []).forEach((r) => { byDate[r.date] = rowToDay(r) })
  }

  const extra = cur.days.filter((d) => !dates.includes(d.date))
  if (extra.length) {
    const { error } = await supabase.from('tournament_days').delete().in('id', extra.map((d) => d.id))
    if (error) throw error
    extra.forEach((d) => { delete byDate[d.date] })
  }

  // Renumber + default-label in date order.
  await Promise.all(dates.map((dt, i) => {
    const d = byDate[dt]
    if (!d) return null
    const label = d.label && d.label.trim() ? d.label : defaultDayLabel(i)
    if (d.sort === i && label === d.label) return null
    return supabase.from('tournament_days').update({ sort: i, label }).eq('id', d.id)
  }).filter(Boolean))

  // One day_shifts row per (day × shift).
  const have = new Set(cur.dayShifts.map((ds) => ds.dayId + ':' + ds.shiftId))
  const dsRows = []
  for (const dt of dates) {
    const d = byDate[dt]; if (!d) continue
    for (const sh of shifts) {
      if (!have.has(d.id + ':' + sh.id)) dsRows.push({ club_id: clubId, tournament_id: tournamentId, day_id: d.id, shift_id: sh.id, active: true })
    }
  }
  if (dsRows.length) {
    const { error } = await supabase.from('day_shifts').insert(dsRows)
    if (error) throw error
  }
  return fetchSchedule(tournamentId)
}

export async function updateDayLabel(dayId, label) {
  const { error } = await supabase.from('tournament_days').update({ label: label || '' }).eq('id', dayId)
  if (error) throw error
}

// Add a shift template and give every existing day a row for it.
export async function addShiftTemplate(tournamentId, { name, start, end, sort }) {
  const clubId = await currentClubId()
  const { data, error } = await supabase.from('tournament_shifts')
    .insert({ club_id: clubId, tournament_id: tournamentId, name: name || '', start_time: timeOrNull(start), end_time: timeOrNull(end), sort: sort ?? 0 })
    .select().single()
  if (error) throw error
  const { data: days } = await supabase.from('tournament_days').select('id').eq('tournament_id', tournamentId)
  if ((days || []).length) {
    const rows = days.map((d) => ({ club_id: clubId, tournament_id: tournamentId, day_id: d.id, shift_id: data.id, active: true }))
    await supabase.from('day_shifts').insert(rows)
  }
  return rowToShiftTmpl(data)
}

export async function updateShiftTemplate(id, { name, start, end }) {
  const patch = {}
  if (name !== undefined) patch.name = name || ''
  if (start !== undefined) patch.start_time = timeOrNull(start)
  if (end !== undefined) patch.end_time = timeOrNull(end)
  const { error } = await supabase.from('tournament_shifts').update(patch).eq('id', id)
  if (error) throw error
}

export async function deleteShiftTemplate(id) {
  // day_shifts rows cascade on delete.
  await deleteById('tournament_shifts', id)
}

// Turn a shift on/off for one day, or override its time just for that day.
export async function setDayShift(dayId, shiftId, patch) {
  const fields = {}
  if (patch.active !== undefined) fields.active = !!patch.active
  if (patch.start !== undefined) fields.start_time = timeOrNull(patch.start)
  if (patch.end !== undefined) fields.end_time = timeOrNull(patch.end)
  const { error } = await supabase.from('day_shifts').update(fields).eq('day_id', dayId).eq('shift_id', shiftId)
  if (error) throw error
}

function rowToJob(r) { return { id: r.id, name: r.name || '', description: r.description || '', meetAt: r.meet_at || '', teamLeadId: r.team_lead_id || null, sort: r.sort ?? 0 } }

export async function fetchJobs(tournamentId) {
  if (!tournamentId) return []
  const { data, error } = await supabase.from('jobs').select('*').eq('tournament_id', tournamentId).order('sort')
  if (error) throw error
  return (data || []).map(rowToJob)
}

export async function addJob(tournamentId, { name, description = '', meetAt = '', teamLeadId = null, sort = 0 }) {
  const club_id = await currentClubId()
  const { data, error } = await supabase.from('jobs').insert({ club_id, tournament_id: tournamentId, name, description, meet_at: meetAt, team_lead_id: teamLeadId, sort }).select().single()
  if (error) throw error
  return rowToJob(data)
}

export async function updateJob(id, patch) {
  const row = {}
  if (patch.name !== undefined) row.name = patch.name
  if (patch.description !== undefined) row.description = patch.description
  if (patch.meetAt !== undefined) row.meet_at = patch.meetAt
  if (patch.teamLeadId !== undefined) row.team_lead_id = patch.teamLeadId || null
  if (patch.sort !== undefined) row.sort = patch.sort
  const { error } = await supabase.from('jobs').update(row).eq('id', id)
  if (error) throw error
}

export async function deleteJob(id) {
  await deleteById('jobs', id)
}

export async function fetchEquipment(tournamentId) {
  if (!tournamentId) return []
  const { data, error } = await supabase.from('equipment').select('*').eq('tournament_id', tournamentId).order('name')
  if (error) throw error
  return (data || []).map((r) => ({ id: r.id, name: r.name }))
}

// Add equipment; returns the row, or the existing one on a duplicate name.
export async function addEquipment(tournamentId, name) {
  const clean = String(name || '').trim()
  if (!clean) return null
  const club_id = await currentClubId()
  const { data, error } = await supabase.from('equipment').insert({ club_id, tournament_id: tournamentId, name: clean }).select().single()
  if (error) {
    if (error.code === '23505') {
      const { data: ex } = await supabase.from('equipment').select('*').eq('tournament_id', tournamentId).ilike('name', clean).maybeSingle()
      return ex ? { id: ex.id, name: ex.name } : null
    }
    throw error
  }
  return { id: data.id, name: data.name }
}

export async function deleteEquipment(id) {
  await deleteById('equipment', id)
}

function rowToAssignment(r) { return { id: r.id, personId: r.person_id, dayShiftId: r.day_shift_id, jobId: r.job_id, equipmentId: r.equipment_id || null, holes: r.holes || [], position: r.position ?? 0 } }

export async function fetchAssignments(tournamentId) {
  if (!tournamentId) return []
  const { data, error } = await supabase.from('assignments').select('*').eq('tournament_id', tournamentId)
  if (error) throw error
  return (data || []).map(rowToAssignment)
}

export async function assignPerson(tournamentId, dayShiftId, jobId, personId, position = 0) {
  const club_id = await currentClubId()
  const { data, error } = await supabase.from('assignments')
    .insert({ club_id, tournament_id: tournamentId, day_shift_id: dayShiftId, job_id: jobId, person_id: personId, position })
    .select().single()
  if (error) throw error
  return rowToAssignment(data)
}

export async function updateAssignment(id, patch) {
  const row = {}
  if (patch.equipmentId !== undefined) row.equipment_id = patch.equipmentId || null
  if (patch.holes !== undefined) row.holes = (patch.holes && patch.holes.length) ? patch.holes : null
  if (patch.position !== undefined) row.position = patch.position
  if (patch.jobId !== undefined) row.job_id = patch.jobId
  const { error } = await supabase.from('assignments').update(row).eq('id', id)
  if (error) throw error
}

export async function unassign(id) {
  await deleteById('assignments', id)
}

// Assign several people to one job in a single insert (multi-select on the board).
export async function assignMany(tournamentId, dayShiftId, jobId, personIds, startPos = 0) {
  const ids = (personIds || []).filter(Boolean)
  if (!ids.length) return []
  const club_id = await currentClubId()
  const rows = ids.map((pid, i) => ({ club_id, tournament_id: tournamentId, day_shift_id: dayShiftId, job_id: jobId, person_id: pid, position: startPos + i }))
  const { data, error } = await supabase.from('assignments').insert(rows).select()
  if (error) throw error
  return (data || []).map(rowToAssignment)
}

// Copy one day/shift's assignments onto another. Only people who have NO
// assignment yet in the target shift are copied, so it fills an empty day
// without clobbering changes already made there. Keeps each person's job,
// hole order and equipment.
export async function copyDayShiftAssignments(tournamentId, fromDayShiftId, toDayShiftId) {
  if (!fromDayShiftId || !toDayShiftId || fromDayShiftId === toDayShiftId) return []
  const club_id = await currentClubId()
  const { data: src, error } = await supabase.from('assignments').select('*').eq('day_shift_id', fromDayShiftId)
  if (error) throw error
  const { data: existing, error: ee } = await supabase.from('assignments').select('person_id').eq('day_shift_id', toDayShiftId)
  if (ee) throw ee
  const taken = new Set((existing || []).map((r) => r.person_id))
  const rows = (src || []).filter((r) => !taken.has(r.person_id)).map((r) => ({
    club_id, tournament_id: tournamentId, day_shift_id: toDayShiftId, job_id: r.job_id,
    person_id: r.person_id, position: r.position ?? 0, holes: r.holes || null, equipment_id: r.equipment_id || null,
  }))
  if (!rows.length) return []
  const { data, error: e2 } = await supabase.from('assignments').insert(rows).select()
  if (e2) throw e2
  return (data || []).map(rowToAssignment)
}

// Post an update and make a recipient row per person (so "Seen X of Y" is a
// count). `personIds` is the already-resolved audience. Returns { id, recipients }.
export async function postUpdate(tournamentId, { title, body = '', urgent = false, audience }, personIds = []) {
  const club_id = await currentClubId()
  let postedBy = null
  try { const { data: u } = await supabase.auth.getUser(); postedBy = u?.user?.id || null } catch { /* ignore */ }
  const { data: up, error } = await supabase.from('updates')
    .insert({ club_id, tournament_id: tournamentId, title, body, urgent: !!urgent, audience: audience || { type: 'everyone' }, posted_by: postedBy })
    .select().single()
  if (error) throw error
  const ids = [...new Set(personIds)].filter(Boolean)
  if (ids.length) {
    const rows = ids.map((pid) => ({ update_id: up.id, person_id: pid, club_id, tournament_id: tournamentId }))
    const { error: e2 } = await supabase.from('update_recipients').insert(rows)
    if (e2) throw e2
    // Urgent updates also email; normal updates stay in-app (the portal bell).
    if (urgent) {
      await queueOutbox(ids.map((pid) => ({
        club_id, tournament_id: tournamentId, person_id: pid, channel: 'email', kind: 'urgent_update',
        subject: `Urgent: ${title}`, body: updateEmailHtml(title, body), status: 'queued',
        idempotency_key: `update:${up.id}:${pid}:email`,
      })))
    }
  }
  return { id: up.id, recipients: ids.length }
}

// Admin list of updates with seen counts.
export async function fetchUpdates(tournamentId) {
  if (!tournamentId) return []
  const { data: ups, error } = await supabase.from('updates').select('*').eq('tournament_id', tournamentId).order('posted_at', { ascending: false })
  if (error) throw error
  const { data: recs } = await supabase.from('update_recipients').select('update_id, seen_at').eq('tournament_id', tournamentId)
  const by = {}
  ;(recs || []).forEach((r) => { const o = (by[r.update_id] = by[r.update_id] || { total: 0, seen: 0 }); o.total++; if (r.seen_at) o.seen++ })
  return (ups || []).map((u) => ({ id: u.id, title: u.title, body: u.body, urgent: u.urgent, audience: u.audience, postedAt: u.posted_at, total: by[u.id]?.total || 0, seen: by[u.id]?.seen || 0 }))
}

// Who a given update hasn't reached yet (name + phone, for calling).
export async function fetchUnseenRecipients(updateId) {
  const { data, error } = await supabase.from('update_recipients')
    .select('person_id, tournament_people(name, phone, data)').eq('update_id', updateId).is('seen_at', null)
  if (error) throw error
  return (data || []).map((r) => ({ personId: r.person_id, name: r.tournament_people?.name || '', phone: r.tournament_people?.phone || r.tournament_people?.data?.phone || '' }))
}

export async function deleteUpdate(id) {
  await deleteById('updates', id)
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

function updateEmailHtml(title, body) {
  return `<div style="font-family:Arial,sans-serif;color:#1A1F36">
    <h2 style="font-size:18px;margin:0 0 8px">${esc(title)}</h2>
    ${body ? `<p style="font-size:15px;line-height:1.5;white-space:pre-wrap">${esc(body)}</p>` : ''}
    <p style="font-size:13px;color:#687385;margin-top:16px">Open your page for the latest.</p>
  </div>`
}

function welcomeEmailHtml(tournamentName, link) {
  return `<div style="font-family:Arial,sans-serif;color:#1A1F36">
    <h2 style="font-size:18px;margin:0 0 8px">You're on the crew — ${esc(tournamentName || 'the tournament')}</h2>
    <p style="font-size:15px;line-height:1.5">Open your personal page — your shifts, jobs, holes, team and updates are all there:</p>
    <p style="font-size:15px"><a href="${esc(link)}" style="color:#1E3A5F;font-weight:bold">${esc(link)}</a></p>
    <p style="font-size:13px;color:#687385;margin-top:14px">Tip: add it to your home screen so it's one tap at 4am.</p>
  </div>`
}

// Insert outbox rows, ignoring any whose idempotency_key already exists.
async function queueOutbox(rows) {
  if (!rows.length) return 0
  const { error } = await supabase.from('outbox').upsert(rows, { onConflict: 'idempotency_key', ignoreDuplicates: true })
  if (error) throw error
  drainOutbox()
  return rows.length
}

// Nudge the email worker to send now instead of waiting for the next cron tick.
// Fire-and-forget to the server-side drain route, which holds the CRON_SECRET
// and forwards to the worker — the browser never calls the worker directly, so
// the secret stays server-side.
export function drainOutbox() {
  try { fetch('/api/outbox-drain', { method: 'POST' }).catch(() => {}) } catch { /* SSR / offline */ }
}

// Welcome email with the portal link (queued when a link is sent).
export async function queueWelcomeEmail(tournamentId, personId, link, token, tournamentName) {
  const club_id = await currentClubId()
  await queueOutbox([{
    club_id, tournament_id: tournamentId, person_id: personId, channel: 'email', kind: 'welcome',
    subject: `Your ${tournamentName || 'tournament'} crew link`, body: welcomeEmailHtml(tournamentName, link), status: 'queued',
    idempotency_key: `welcome:${personId}:${String(token || '').slice(0, 12)}`,
  }])
}

// Email the people who haven't seen an update yet (the Re-send button).
export async function resendUpdate(updateId) {
  const { data: u } = await supabase.from('updates').select('title, body, tournament_id, club_id').eq('id', updateId).maybeSingle()
  if (!u) return 0
  const unseen = await fetchUnseenRecipients(updateId)
  const rows = unseen.map((r) => ({
    club_id: u.club_id, tournament_id: u.tournament_id, person_id: r.personId, channel: 'email', kind: 'resend',
    subject: `Reminder: ${u.title}`, body: updateEmailHtml(u.title, u.body), status: 'queued',
    idempotency_key: `resend:${updateId}:${r.personId}`,
  }))
  return queueOutbox(rows)
}

// People with at least one assignment on a given day (for the shorten warning).
export async function assignedCountByDate(tournamentId) {
  const { data, error } = await supabase
    .from('assignments')
    .select('person_id, day_shifts!inner(day_id, tournament_days!inner(date))')
    .eq('tournament_id', tournamentId)
  if (error) return {}
  const byDate = {}
  ;(data || []).forEach((a) => {
    const date = a.day_shifts?.tournament_days?.date
    if (!date) return
    ;(byDate[date] = byDate[date] || new Set()).add(a.person_id)
  })
  const out = {}
  Object.entries(byDate).forEach(([d, set]) => { out[d] = set.size })
  return out
}
