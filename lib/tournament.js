// ── Tournament Operations helpers ────────────────────────────────────────────
// Shared logic for the championship volunteer/crew module: badge codes, roster
// stats, check-in status, and the editable default lists (roles, committees,
// shifts). Pure functions so they work on the manager screen and the TV board.

// People roles. Crew are your own staff; volunteers are the outside help the
// PGA/tournament brings in; leads run a committee/station.
export const PERSON_ROLES = ['Volunteer', 'Crew', 'Team Lead', 'Staff']

// A grounds volunteer operation is organised into committees (a.k.a. stations /
// jobs). These are sensible defaults for a championship maintenance crew — all
// editable per tournament.
export const DEFAULT_COMMITTEES = [
  'Bunkers',
  'Hand Watering',
  'Divot Filling',
  'Mowing',
  'Rolling',
  'Course Setup',
  'Squeegee / Water Removal',
  'Moisture Meters',
  'Debris / Blowing',
  'Transportation',
  'Hospitality / Check-in',
]

// Default shifts with a start time (24h "HH:MM"). Championship maintenance runs
// a morning push before play and an evening push after. Editable per tournament.
export const DEFAULT_SHIFTS = [
  { id: 'am', label: 'AM (Morning Maintenance)', start: '04:30' },
  { id: 'pm', label: 'PM (Evening Maintenance)', start: '17:00' },
]

// T-shirt sizes for the roster (uniform ordering for the PGA).
export const SHIRT_SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL']

// ── Volunteer sign-up form ────────────────────────────────────────────────────
// The public sign-up form is a list of questions the club can fully customise.
// A question's `map` (when set) routes the answer into a real roster field so it
// powers check-in, the job board, etc.; custom questions (map '') are stored as
// Q&A on the person and shown to staff.
export const SIGNUP_FIELD_TYPES = [
  { id: 'text', label: 'Short text' },
  { id: 'textarea', label: 'Long text' },
  { id: 'email', label: 'Email' },
  { id: 'phone', label: 'Phone' },
  { id: 'select', label: 'Pick from a list' },
  { id: 'yesno', label: 'Yes / No' },
]
// Answers to these map straight onto the roster person.
export const SIGNUP_MAPS = ['name', 'email', 'phone', 'org', 'committee', 'shift', 'shirt', 'notes']

export const DEFAULT_SIGNUP_FIELDS = [
  { id: 'name', label: 'Full name', type: 'text', required: true, map: 'name', locked: true },
  { id: 'email', label: 'Email', type: 'email', required: false, map: 'email' },
  { id: 'phone', label: 'Phone', type: 'phone', required: false, map: 'phone' },
  { id: 'org', label: 'Club / organization', type: 'text', required: false, map: 'org' },
  { id: 'committee', label: 'What would you like to help with?', type: 'text', required: false, map: 'committee' },
  { id: 'shift', label: 'Preferred shift', type: 'text', required: false, map: 'shift' },
  { id: 'shirt', label: 'Shirt size', type: 'select', required: false, map: 'shirt', options: [...SHIRT_SIZES] },
  { id: 'availability', label: 'Days available', type: 'text', required: false, map: '' },
  { id: 'notes', label: 'Anything else?', type: 'textarea', required: false, map: '' },
]

export function signupFieldsOf(t) {
  const f = t?.data?.signupForm?.fields
  return Array.isArray(f) && f.length ? f : DEFAULT_SIGNUP_FIELDS
}

// Header image + intro text shown above the public sign-up form. Both editable
// in Setup → Sign-Up Form; these are the defaults until the admin changes them.
// A key that is present but empty means the admin removed it (so the fallback
// is used only when the key was never set).
export const DEFAULT_SIGNUP_IMAGE = '/volunteer-header.jpg'
export const DEFAULT_SIGNUP_INTRO = `The 2027 KPMG Women’s PGA Championship is coming to Congressional Country Club from June 24–27, 2027, bringing the world’s best women golfers to the historic Blue Course in Bethesda, Maryland. As Congressional prepares to host another major championship, we are looking for dedicated volunteers to join our agronomy team and help deliver exceptional playing conditions.

This is a great opportunity for turfgrass professionals, golf course maintenance staff, students, and aspiring superintendents to gain valuable experience working alongside an experienced agronomy team.

Volunteer commitment: June 20 – June 27, 2027
We are seeking volunteers who can commit to the full championship week, with morning and afternoon shifts. For volunteers traveling from outside the local area, lodging will be provided for the duration of the event.

As a volunteer you will help prepare and maintain the golf course for the world’s best players, experience major championship preparation first-hand, and build your skills and industry connections.

Questions?
Jock McPherson · (301) 906-3321 · jmcpherson@ccclub.org`

export function signupIntroOf(t) {
  const sf = t?.data?.signupForm
  if (sf && 'intro' in sf) return sf.intro || ''
  return DEFAULT_SIGNUP_INTRO
}
export function signupImageOf(t) {
  const sf = t?.data?.signupForm
  if (sf && 'image' in sf) return sf.image || ''
  return DEFAULT_SIGNUP_IMAGE
}

// ── Badge codes ──────────────────────────────────────────────────────────────
// Unambiguous alphabet — no O/0/I/1/L so a human can read it off a card too.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export function randomCode(prefix = 'CCC', len = 6) {
  let s = ''
  for (let i = 0; i < len; i++) s += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]
  return `${prefix}-${s}`
}
// Generate a code guaranteed not to collide with the ones already handed out.
export function uniqueCode(existingCodes = [], prefix = 'CCC') {
  const taken = new Set(existingCodes)
  for (let i = 0; i < 50; i++) {
    const c = randomCode(prefix)
    if (!taken.has(c)) return c
  }
  return randomCode(prefix, 8) // vanishingly unlikely fallback
}

// ── Check-in status ──────────────────────────────────────────────────────────
// Today's date on course time (America/New_York), as YYYY-MM-DD. The desk runs
// live during the event, so "today" is the operative event day — check-ins are
// kept per day so a 7-day event doesn't treat Monday's check-in as Tuesday's.
export function courseToday(now = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  } catch { return isoLocal(now) }
}

// Which half of the day it is in club (Eastern) time — 'AM' before noon, 'PM'
// from noon on. Check-ins are tracked per half, so the afternoon shift gets its
// own fresh arrival even if the person already checked in that morning.
export function courseHalf(now = new Date()) {
  let hr = now.getHours()
  try { hr = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false }).format(now)) } catch { /* local */ }
  return hr < 12 ? 'AM' : 'PM'
}

// A person's check-in cell for a given day + half: { in, out, method }, or null.
// New data is stored per half: checkins[date] = { AM: {...}, PM: {...} }. A legacy
// whole-day cell ({ in, out }) is read as covering the half asked for. Falls back
// to the flat fields for data written before per-day check-ins.
export function dayCheck(person, date = courseToday(), half = courseHalf()) {
  const d = person?.data || person || {}
  const cell = d.checkins && date ? d.checkins[date] : null
  if (cell) {
    if (cell.AM || cell.PM) return cell[half] || null   // per-half structure
    return cell                                          // legacy whole-day cell
  }
  if (!d.checkins && (d.checkedInAt || d.checkedOutAt)) return { in: d.checkedInAt || null, out: d.checkedOutAt || null }
  return null
}

// A person is 'in' once checked in (and not out) for the half, 'out' after
// checkout, else 'waiting'. `late` flags a waiting person past their shift start.
export function personStatus(person, now = new Date(), date = courseToday(), half = courseHalf(now)) {
  const cell = dayCheck(person, date, half)
  if (cell?.out) return { key: 'out', label: 'Left', late: false }
  if (cell?.in) return { key: 'in', label: 'Here', late: false }
  return { key: 'waiting', label: 'Not in', late: isLate(person, now, half) }
}

// Current wall-clock minutes-into-the-day in the club's timezone.
function nyMinutes(now = new Date()) {
  try {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(now)
    const h = Number(p.find((x) => x.type === 'hour')?.value)
    const m = Number(p.find((x) => x.type === 'minute')?.value)
    return ((h % 24) * 60) + m
  } catch { return (now.getHours() * 60) + now.getMinutes() }
}

// Is a not-yet-arrived person past their shift's start time today? Judged in New
// York time, and only during the person's OWN half — an AM person is never
// "late" in the afternoon.
export function isLate(person, now = new Date(), half = courseHalf(now), shifts = DEFAULT_SHIFTS) {
  const d = person?.data || person || {}
  const shift = shifts.find((s) => s.id === d.shift)
  if (!shift?.start) return false
  const shiftHalf = String(shift.id).toLowerCase() === 'pm' ? 'PM' : 'AM'
  if (shiftHalf !== half) return false
  const [h, m] = shift.start.split(':').map(Number)
  return nyMinutes(now) > ((h || 0) * 60) + (m || 0)
}

// Roll the roster up into the numbers the desk and TV board care about.
export function rosterStats(people = [], now = new Date(), date = courseToday(), half = courseHalf(now)) {
  let here = 0, waiting = 0, late = 0, out = 0
  for (const p of people) {
    const st = personStatus(p, now, date, half)
    if (st.key === 'in') here++
    else if (st.key === 'out') out++
    else { waiting++; if (st.late) late++ }
  }
  return { total: people.length, here, waiting, late, out }
}

// Everyone assigned to a committee, in name order — for the job board columns.
export function byCommittee(people = [], committees = DEFAULT_COMMITTEES) {
  const map = {}
  for (const c of committees) map[c] = []
  const unassigned = []
  for (const p of people) {
    const c = (p.data || {}).committee
    if (c && map[c]) map[c].push(p)
    else unassigned.push(p)
  }
  for (const c of Object.keys(map)) map[c].sort((a, b) => String(a.name).localeCompare(String(b.name)))
  unassigned.sort((a, b) => String(a.name).localeCompare(String(b.name)))
  return { map, unassigned }
}

// A short "H:MM AM" time for display from an ISO timestamp.
export function shortTime(iso) {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  } catch { return '' }
}

// The tournament's committees / shifts / roles, falling back to defaults when a
// tournament hasn't customised them yet.
export function committeesOf(t) {
  const c = t?.data?.committees
  return Array.isArray(c) && c.length ? c : DEFAULT_COMMITTEES
}
export function shiftsOf(t) {
  const s = t?.data?.shifts
  return Array.isArray(s) && s.length ? s : DEFAULT_SHIFTS
}
export function shiftLabel(t, id) {
  return shiftsOf(t).find((s) => s.id === id)?.label || ''
}

// Generate a QR code as a PNG data URL for a badge/handout. Dynamically imports
// the qrcode library (browser build) so it stays out of the main bundle.
export async function qrDataUrl(text, opts = {}) {
  const QRCode = (await import('qrcode')).default
  return QRCode.toDataURL(String(text), {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: opts.width || 240,
    color: { dark: opts.dark || '#173B2B', light: opts.light || '#FFFFFF' },
  })
}

// ── Multi-day events ─────────────────────────────────────────────────────────
// An event spans Start→End; each date is a "Day" with an editable label and its
// own shift times. The rows live in tournament_days / tournament_shifts /
// day_shifts (see lib/db). These helpers are the pure date/label bits.

export const MAX_EVENT_DAYS = 14

// Local YYYY-MM-DD for a Date (no timezone drift).
export function isoLocal(d = new Date()) {
  const x = new Date(d)
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
}

export function addDaysISO(iso, n) {
  const d = new Date(iso + 'T00:00:00')
  d.setDate(d.getDate() + n)
  return isoLocal(d)
}

// Inclusive list of dates from start to end (capped at MAX_EVENT_DAYS).
export function datesBetween(start, end, cap = MAX_EVENT_DAYS) {
  if (!start) return []
  const last = end && end >= start ? end : start
  const out = []
  let cur = start
  for (let i = 0; i < cap; i++) {
    out.push(cur)
    if (cur >= last) break
    cur = addDaysISO(cur, 1)
  }
  return out
}

// How many days a start/end span makes (uncapped — for the "max 14" check).
export function dayCount(start, end) { return datesBetween(start, end, 9999).length }

export function defaultDayLabel(i) { return `Day ${i + 1}` }

// Short date for a Day pill, e.g. "Thu 5". Long date, e.g. "Thursday 5 August".
export function dayShort(date) {
  try { return new Date(date + 'T00:00:00').toLocaleDateString([], { weekday: 'short', day: 'numeric' }) } catch { return date }
}
export function dayLong(date) {
  try { return new Date(date + 'T00:00:00').toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }) } catch { return date }
}

// The Day to show by default: today if it's in the event, else the next one, else the first.
export function defaultDayDate(days = [], today = new Date()) {
  if (!days.length) return ''
  const iso = isoLocal(today)
  return (days.find((d) => d.date === iso) || days.find((d) => d.date >= iso) || days[0]).date
}

// ── Hole order ───────────────────────────────────────────────────────────────
export const ALL_18 = Array.from({ length: 18 }, (_, i) => i + 1)
export const BACK_9_FIRST = [10, 11, 12, 13, 14, 15, 16, 17, 18, 1, 2, 3, 4, 5, 6, 7, 8, 9]

// Parse a typed hole order ("1,18,,3" or "1 18 3") into whole numbers, dropping
// blanks. Returns { holes, bad } where bad lists anything that isn't a hole 1–18.
export function parseHoles(str) {
  const toks = String(str || '').split(/[\s,]+/).map((t) => t.trim()).filter(Boolean)
  const holes = []
  const bad = []
  for (const t of toks) {
    const n = Number(t)
    if (Number.isInteger(n) && n >= 1 && n <= 18) holes.push(n)
    else bad.push(t)
  }
  return { holes, bad }
}
export function holesToStr(holes) { return (holes || []).join(', ') }

// Holes that appear more than once (allowed, but worth a warning — some jobs lap).
export function repeatedHoles(holes) {
  const seen = new Set(), rep = new Set()
  for (const h of holes || []) { if (seen.has(h)) rep.add(h); else seen.add(h) }
  return [...rep]
}

// The one-line "Check" for an assignment, first match wins (red → amber → grey).
// others: [{ personName, equipmentId }] — the rest of this day-shift, for the
// machine double-book check.
export function assignmentCheck({ bad = [], holes = [], equipmentId = null, others = [] }) {
  if (bad.length) return { level: 'bad', text: `Hole ${bad[0]} isn't 1–18` }
  if (equipmentId) {
    const clash = others.find((o) => o.equipmentId && o.equipmentId === equipmentId)
    if (clash) return { level: 'warn', text: `Also with ${clash.personName}` }
  }
  const rep = repeatedHoles(holes)
  if (rep.length) return { level: 'warn', text: `Hole ${rep[0]} twice` }
  return { level: 'ok', text: holes.length ? `${holes.length} hole${holes.length === 1 ? '' : 's'}` : '' }
}
