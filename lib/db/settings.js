// lib/db/settings.js — split out of the old single lib/db.js (behaviour unchanged).
import { DEFAULT_AREAS, DEFAULT_COURSE_INFO, DEFAULT_DIRECTORS, DEFAULT_GRASS_TYPES, DEFAULT_OPERATORS, DEFAULT_SHEET_TYPES, DEFAULT_SOIL_TYPES, DEFAULT_TARGETS } from '@/lib/defaults'
import { supabase } from './_client.js'
import { directorPinStatus } from './spray.js'

const txKey = (lang, source) => `${lang}\u0000${source}`

// Fetch cached translations for the given language codes. Returns a map keyed by
// `${lang}\u0000${source}` → translation.
export async function fetchTranslations(langs = []) {
  const want = (langs || []).filter(Boolean)
  if (want.length === 0) return {}
  const { data, error } = await supabase.from('translations').select('source, lang, translation').in('lang', want)
  if (error) throw error
  const map = {}
  ;(data || []).forEach((r) => { map[txKey(r.lang, r.source)] = r.translation })
  return map
}

// Upsert freshly-translated phrases so they're never re-translated.
export async function saveTranslations(rows = []) {
  const clean = (rows || []).filter((r) => r && r.source && r.lang && r.translation)
  if (clean.length === 0) return
  const { error } = await supabase.from('translations').upsert(clean, { onConflict: 'source,lang' })
  if (error) throw error
}

// Area names were sometimes saved with stray leading/trailing spaces
// ("Natives ", "Gold Intermediate "), which showed up in Property Setup and
// broke exact-key lookups. Trim every key on the way in and out. If trimming
// collides two keys, keep the first and fold the other's fields in so nothing
// is lost. Non-destructive: existing sprays that still reference the spaced name
// resolve by the trim-tolerant area lookups.
function normalizeAreas(areas) {
  if (!areas || typeof areas !== 'object') return areas
  const out = {}
  for (const [k, v] of Object.entries(areas)) {
    const key = String(k).trim()
    if (!key) continue
    const a = out[key] ? { ...out[key], ...v } : { ...v }
    // One water-rate unit everywhere: gallons per 1,000 sq ft, derived from the
    // real setup — gallons per tank ÷ the area one tank covers. Some areas had a
    // per-acre figure stored in the per-M field (e.g. a green reading 1.67 that
    // was really gal/M, while others held ~43–78), so deriving from the physical
    // setup makes every area consistent. Per-acre is always waterRate × 43.56
    // downstream (43,560 sq ft = 1 acre). Only derive when we can do it with
    // confidence; areas missing gal/tank or area-per-tank keep their stored rate.
    const galTank = Number(a.galTank) || 0
    const perTankSqft = Number(a.sqft) || 0
    if (galTank > 0 && perTankSqft > 0) {
      a.waterRate = Math.round((galTank / (perTankSqft / 1000)) * 100) / 100
      // Keep the legacy sprayRate field consistent with the derived water rate
      // (some areas held a stray value like 1.67 while others held 43–78).
      a.sprayRate = a.waterRate
    }
    out[key] = a
  }
  return out
}

export async function fetchSettings() {
  const { data, error } = await supabase.from('app_settings').select('*').eq('id', 1).maybeSingle()
  if (error) throw error
  const DEFAULT_LOCATION = { address: '', lat: null, lng: null, timezone: 'America/New_York' }
  if (!data) {
    // No settings row yet — fall back to the built-in Congressional defaults.
    return {
      areas: DEFAULT_AREAS,
      operators: DEFAULT_OPERATORS,
      directors: DEFAULT_DIRECTORS,
      targets: DEFAULT_TARGETS,
      sheetTypes: DEFAULT_SHEET_TYPES,
      courseInfo: DEFAULT_COURSE_INFO,
      location: DEFAULT_LOCATION,
      grassTypes: DEFAULT_GRASS_TYPES,
      soilTypes: DEFAULT_SOIL_TYPES,
      applicatorLicenses: {},
    }
  }
  // One-time self-heal: if normalizing the stored areas actually changed
  // something (trimmed a key, derived a consistent water rate), persist the clean
  // version back so the stored data migrates, not just the in-memory copy. Fire-
  // and-forget; RLS lets only managers write, and a failure is harmless (the
  // in-memory data is still normalized for this session).
  const areasNorm = normalizeAreas(data.areas)
  if (areasNorm && JSON.stringify(areasNorm) !== JSON.stringify(data.areas)) {
    supabase.from('app_settings').update({ areas: areasNorm, updated_at: new Date().toISOString() }).eq('id', 1).then(
      () => {}, () => {}
    )
  }
  // The calendar (events) and rain history (rainDaily) live in their own tables
  // now (phase55). Read them from there and splice into courseInfo so every
  // screen keeps reading courseInfo.events / courseInfo.rainDaily unchanged. A
  // successful table read is authoritative (even when empty — an emptied
  // calendar must stay empty); only a missing table / error keeps the old
  // course_info copy. Rain merges (table wins per day) since it only ever grows.
  const courseInfo = { ...(data.course_info || DEFAULT_COURSE_INFO) }
  const [evs, rain] = await Promise.all([fetchEvents().catch(() => null), fetchRainDaily().catch(() => null)])
  if (evs !== null) courseInfo.events = evs
  if (rain !== null) courseInfo.rainDaily = { ...(courseInfo.rainDaily || {}), ...rain }
  return {
    areas: areasNorm || DEFAULT_AREAS,
    operators: data.operators || DEFAULT_OPERATORS,
    directors: data.directors || DEFAULT_DIRECTORS,
    targets: data.targets || DEFAULT_TARGETS,
    sheetTypes: data.sheet_types || DEFAULT_SHEET_TYPES,
    courseInfo,
    // `location` may be absent until the Phase 3 migration has been run.
    location: data.location && Object.keys(data.location).length ? data.location : DEFAULT_LOCATION,
    // `grass_types` may be absent until the Phase 6 migration has been run.
    grassTypes: data.grass_types && data.grass_types.length ? data.grass_types : DEFAULT_GRASS_TYPES,
    // `soil_types` may be absent until the Phase 9 migration has been run.
    soilTypes: data.soil_types && data.soil_types.length ? data.soil_types : DEFAULT_SOIL_TYPES,
    // `applicator_licenses` may be absent until the Phase 7 migration has been run.
    applicatorLicenses: data.applicator_licenses || {},
    // Approval PINs are no longer sent to the browser — they live hashed in
    // director_pin_hashes and are checked server-side (phase52). The UI reads
    // only "has a PIN?" via directorPinStatus().
  }
}

// Persist one or more settings sections. `patch` uses the same camelCase keys
// the UI uses; we translate the two that differ to their column names.
export async function saveSettings(patch) {
  const row = { id: 1, updated_at: new Date().toISOString() }
  if (patch.areas !== undefined) row.areas = normalizeAreas(patch.areas)
  if (patch.operators !== undefined) row.operators = patch.operators
  if (patch.directors !== undefined) row.directors = patch.directors
  if (patch.targets !== undefined) row.targets = patch.targets
  if (patch.sheetTypes !== undefined) row.sheet_types = patch.sheetTypes
  if (patch.courseInfo !== undefined) row.course_info = patch.courseInfo
  if (patch.location !== undefined) row.location = patch.location
  if (patch.grassTypes !== undefined) row.grass_types = patch.grassTypes
  if (patch.soilTypes !== undefined) row.soil_types = patch.soilTypes
  if (patch.applicatorLicenses !== undefined) row.applicator_licenses = patch.applicatorLicenses
  const { error } = await supabase.from('app_settings').upsert(row, { onConflict: 'id' })
  if (error) throw error
}

// Merge-save single keys of course_info on the server (course_info = course_info
// || patch), so two screens saving different keys don't clobber each other's
// whole blob. Managers only (enforced server-side). Returns the merged course_info.
export async function patchCourseInfo(patch) {
  const { data, error } = await supabase.rpc('patch_course_info', { p_patch: patch || {} })
  if (error) throw error
  if (data?.error) throw new Error(data.error)
  return data.course_info
}

// ── Calendar events + rain history (phase55) ────────────────────────────────
// `events` (the calendar) and `rainDaily` (the frozen daily-rain running total)
// used to live inside the course_info blob — together ~40 KB reloaded and
// re-sent on every settings read. They now have their own tables. These helpers
// are DUAL-SAFE: if the tables aren't there yet they fall back to course_info,
// so the code and the phase55 migration can land in either order without loss.
export async function fetchEvents() {
  const { data, error } = await supabase.from('events').select('data').order('event_date', { ascending: true })
  if (error) throw error
  return (data || []).map((r) => r.data)
}
export async function setEvents(list) {
  try {
    const { error } = await supabase.rpc('set_events', { p_list: list || [] })
    if (error) throw error
  } catch {
    // Table/RPC not in place yet (or a transient failure) — keep the calendar in
    // course_info so an edit is never lost before the migration lands.
    await patchCourseInfo({ events: list || [] })
  }
}
export async function fetchRainDaily() {
  const { data, error } = await supabase.from('rain_daily').select('day, inches')
  if (error) throw error
  const out = {}
  for (const r of (data || [])) out[r.day] = Number(r.inches) || 0
  return out
}
export async function saveRainDaily(map) {
  const rows = Object.entries(map || {}).map(([day, inches]) => ({ day, inches: Number(inches) || 0 }))
  if (!rows.length) return
  try {
    const { error } = await supabase.from('rain_daily').upsert(rows, { onConflict: 'day' })
    if (error) throw error
  } catch {
    await patchCourseInfo({ rainDaily: map || {} })
  }
}

// The one club on this install (tournament rows are club-scoped by RLS). Cached
// for the session; the DB also defaults club_id to the club, so this is belt
// and braces.
let _clubIdCache = null

export async function currentClubId() {
  if (_clubIdCache) return _clubIdCache
  try {
    const { data } = await supabase.from('club_settings').select('club_id').maybeSingle()
    _clubIdCache = data?.club_id || null
  } catch { _clubIdCache = null }
  return _clubIdCache
}
