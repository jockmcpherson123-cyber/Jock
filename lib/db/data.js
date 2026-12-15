// lib/db/data.js — split out of the old single lib/db.js (behaviour unchanged).
import { deleteById, fetchAllOrdered, numOrNull, supabase } from './_client.js'

function rowToClipping(r) {
  return { id: r.id, area: r.area, date: r.clip_date, volume: r.volume, unit: r.unit || 'L', notes: r.notes || '', createdAt: r.created_at }
}

export async function fetchClippings() {
  const { data, error } = await supabase.from('clippings').select('*').order('clip_date', { ascending: false })
  if (error) throw error
  return (data || []).map(rowToClipping)
}

// Log several greens at once (same date/unit, per-green volume).
export async function addClippings(list) {
  const rows = list.map((c) => ({ area: c.area, clip_date: c.date, volume: c.volume ?? null, unit: c.unit || 'L', notes: c.notes || '' }))
  const { error } = await supabase.from('clippings').insert(rows)
  if (error) throw error
}

export async function deleteClipping(id) {
  await deleteById('clippings', id)
}

function rowToPractice(r) {
  return { id: r.id, area: r.area, practice: r.practice, date: r.practice_date, value: r.value, unit: r.unit || '', notes: r.notes || '', createdAt: r.created_at }
}

export async function fetchCulturalPractices() {
  const { data, error } = await supabase.from('cultural_practices').select('*').order('practice_date', { ascending: false })
  if (error) throw error
  return (data || []).map(rowToPractice)
}

// Log a practice across several areas at once (same practice/date/value).
export async function addCulturalPractices(list) {
  const rows = list.map((c) => ({
    area: c.area, practice: c.practice, practice_date: c.date,
    value: c.value ?? null, unit: c.unit || '', notes: c.notes || '',
  }))
  const { error } = await supabase.from('cultural_practices').insert(rows)
  if (error) throw error
}

export async function deleteCulturalPractice(id) {
  await deleteById('cultural_practices', id)
}

function rowToSpeed(r) {
  return { id: r.id, area: r.area, date: r.reading_date, speed: r.speed, notes: r.notes || '', createdAt: r.created_at }
}

export async function fetchGreensSpeeds() {
  return (await fetchAllOrdered('greens_speeds', 'reading_date')).map(rowToSpeed)
}

// Log several greens at once (same date, per-green speed in feet).
export async function addGreensSpeeds(list) {
  const rows = list.map((c) => ({ area: c.area, reading_date: c.date, speed: c.speed ?? null, notes: c.notes || '' }))
  const { error } = await supabase.from('greens_speeds').insert(rows)
  if (error) throw error
}

// Edit one reading (e.g. fix a mistyped Stimp). Only maps the columns given.
export async function updateGreensSpeed(id, patch) {
  const row = {}
  if (patch.speed !== undefined) row.speed = patch.speed ?? null
  if (patch.date !== undefined) row.reading_date = patch.date
  if (patch.notes !== undefined) row.notes = patch.notes || ''
  const { data, error } = await supabase.from('greens_speeds').update(row).eq('id', id).select().single()
  if (error) throw error
  return rowToSpeed(data)
}

export async function deleteGreensSpeed(id) {
  await deleteById('greens_speeds', id)
}

function rowToFirmness(r) {
  return { id: r.id, area: r.area, date: r.reading_date, firmness: r.firmness, unit: r.unit || 'Gravities', notes: r.notes || '', createdAt: r.created_at }
}

export async function fetchGreensFirmness() {
  return (await fetchAllOrdered('greens_firmness', 'reading_date')).map(rowToFirmness)
}

export async function addGreensFirmness(list) {
  const rows = list.map((c) => ({ area: c.area, reading_date: c.date, firmness: c.firmness ?? null, unit: c.unit || 'Gravities', notes: c.notes || '' }))
  const { error } = await supabase.from('greens_firmness').insert(rows)
  if (error) throw error
}

export async function updateGreensFirmness(id, patch) {
  const row = {}
  if (patch.firmness !== undefined) row.firmness = patch.firmness ?? null
  if (patch.date !== undefined) row.reading_date = patch.date
  if (patch.notes !== undefined) row.notes = patch.notes || ''
  const { data, error } = await supabase.from('greens_firmness').update(row).eq('id', id).select().single()
  if (error) throw error
  return rowToFirmness(data)
}

export async function deleteGreensFirmness(id) {
  await deleteById('greens_firmness', id)
}

function rowToScout(r) {
  return { id: r.id, area: r.area || '', date: r.observed_date, kind: r.kind || 'Other', target: r.target || '', severity: r.severity || '', notes: r.notes || '', photo: r.photo || '', createdAt: r.created_at }
}

export async function fetchScouting() {
  const { data, error } = await supabase.from('scouting').select('*').order('observed_date', { ascending: false })
  if (error) throw error
  return (data || []).map(rowToScout)
}

export async function addScouting(s) {
  const row = { area: s.area || '', observed_date: s.date, kind: s.kind || 'Other', target: s.target || '', severity: s.severity || '', notes: s.notes || '', photo: s.photo || '' }
  const { data, error } = await supabase.from('scouting').insert(row).select().single()
  if (error) throw error
  return rowToScout(data)
}

export async function updateScouting(id, patch) {
  const row = { updated_at: new Date().toISOString() }
  if (patch.area !== undefined) row.area = patch.area
  if (patch.date !== undefined) row.observed_date = patch.date
  if (patch.kind !== undefined) row.kind = patch.kind
  if (patch.target !== undefined) row.target = patch.target
  if (patch.severity !== undefined) row.severity = patch.severity
  if (patch.notes !== undefined) row.notes = patch.notes
  if (patch.photo !== undefined) row.photo = patch.photo
  let res = await supabase.from('scouting').update(row).eq('id', id).select().single()
  if (res.error && /updated_at/.test(res.error.message || '')) { // column may not exist
    delete row.updated_at
    res = await supabase.from('scouting').update(row).eq('id', id).select().single()
  }
  if (res.error) throw res.error
  return rowToScout(res.data)
}

export async function deleteScouting(id) {
  await deleteById('scouting', id)
}

function rowToSoilTest(r) {
  const extras = r.extras || {}
  return {
    id: r.id, area: r.area, date: r.test_date,
    ph: r.ph, bufferPh: r.buffer_ph, om: r.om_pct, cec: r.cec,
    p: r.p_ppm, k: r.k_ppm, ca: r.ca_ppm, mg: r.mg_ppm, s: r.s_ppm,
    annualN: r.annual_n, lab: r.lab || '', notes: r.notes || '',
    // The course this test was filed under (chosen at save time). Empty for
    // practice/other and for legacy tests saved before course-stamping.
    course: extras.course || '',
    // Grass + soil context is captured on the test itself, so a per-green test
    // (not tied to a settings area) still gets a variety/soil-aware plan.
    grasses: extras.grasses || [], soilType: extras.soilType || '',
    // Sodium + micronutrients ride in extras (record-keeping, not MLSN inputs).
    na: extras.na ?? null,
    micros: { fe: extras.fe ?? null, mn: extras.mn ?? null, cu: extras.cu ?? null, zn: extras.zn ?? null, b: extras.b ?? null },
    baseSat: extras.baseSat || {},
    extras, createdAt: r.created_at,
  }
}

export async function fetchSoilTests() {
  const { data, error } = await supabase.from('soil_tests').select('*').order('test_date', { ascending: false })
  if (error) throw error
  return (data || []).map(rowToSoilTest)
}

function soilTestFields(t) {
  return {
    area: t.area, test_date: t.date,
    ph: numOrNull(t.ph), buffer_ph: numOrNull(t.bufferPh), om_pct: numOrNull(t.om), cec: numOrNull(t.cec),
    p_ppm: numOrNull(t.p), k_ppm: numOrNull(t.k), ca_ppm: numOrNull(t.ca), mg_ppm: numOrNull(t.mg), s_ppm: numOrNull(t.s),
    annual_n: numOrNull(t.annualN), lab: t.lab || '', notes: t.notes || '',
    extras: { ...(t.extras || {}), grasses: t.grasses || [], soilType: t.soilType || '', course: t.course || '' },
  }
}

export async function addSoilTest(t) {
  const { data, error } = await supabase.from('soil_tests').insert(soilTestFields(t)).select().single()
  if (error) throw error
  return rowToSoilTest(data)
}

export async function updateSoilTest(t) {
  const { data, error } = await supabase.from('soil_tests').update(soilTestFields(t)).eq('id', t.id).select().single()
  if (error) throw error
  return rowToSoilTest(data)
}

export async function deleteSoilTest(id) {
  await deleteById('soil_tests', id)
}
