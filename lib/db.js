// Data-access layer for Spray Ops.
//
// This is the replacement for the prototype's `window.storage`. Every function
// here reads or writes the real Supabase database from the browser, using the
// logged-in user's session — so the database's row-level security decides what
// each person is actually allowed to do.
//
// The database stores each entity with a few real columns plus a `data` jsonb
// blob. These functions translate between that shape and the plain objects the
// UI components already expect, so the ported screens barely change.
import { createClient } from '@/lib/supabase/client'
import {
  DEFAULT_AREAS,
  DEFAULT_OPERATORS,
  DEFAULT_DIRECTORS,
  DEFAULT_TARGETS,
  DEFAULT_SHEET_TYPES,
  DEFAULT_COURSE_INFO,
  DEFAULT_GRASS_TYPES,
  DEFAULT_SOIL_TYPES,
} from '@/lib/defaults'
import { repointSheetProducts, mergeProductData } from '@/lib/products'
import { DEFAULT_SHIFTS, datesBetween, defaultDayLabel, uniqueCode } from '@/lib/tournament'

// Lazy client — created on first use, not at import. This keeps pages that only
// *reference* this module (e.g. the public /tv board during static prerender)
// from constructing a Supabase client before env vars exist, while every
// `supabase.from(...)` call keeps working unchanged at runtime.
let _client = null
const supabase = new Proxy({}, {
  get(_t, prop) {
    if (!_client) _client = createClient()
    const v = _client[prop]
    return typeof v === 'function' ? v.bind(_client) : v
  },
})

// Delete one row by id and CONFIRM it actually went. Row-level security makes an
// unauthorized delete a silent no-op (0 rows, no error) — which looked like it
// "worked" and then the record came back on reload. `.select()` returns the
// deleted rows, so 0 rows means nothing was deleted (gone already, or no
// permission) and we surface it instead of pretending it succeeded.
// Read a whole table ordered by a column, paging past Supabase's 1,000-row cap
// so a long history (firmness / speeds) isn't silently truncated.
async function fetchAllOrdered(table, orderCol, { ascending = false } = {}) {
  const out = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from(table).select('*').order(orderCol, { ascending }).range(from, from + 999)
    if (error) throw error
    if (!data?.length) break
    out.push(...data)
    if (data.length < 1000) break
  }
  return out
}

async function deleteById(table, id, label = 'record') {
  const { data, error } = await supabase.from(table).delete().eq('id', id).select()
  if (error) throw error
  if (!data || data.length === 0) {
    throw new Error(`Could not delete this ${label} — it may already be gone, or you may not have permission.`)
  }
  return data
}

// ── Products (Chemical Library) ─────────────────────────────────────────────
// Per-area rates were keyed by old course-prefixed area names ("Blue Rough",
// "Gold Rough") before those merged into one shared "Rough" area. Collapse any
// such keys onto "Rough" so the Rough default rate isn't lost. Prefers an
// existing "Rough" key, else the first course-prefixed value.
function normalizeProductAreaRates(product) {
  const ar = product?.areaRates
  if (!ar || typeof ar !== 'object') return product
  const out = {}
  let roughFromPrefix
  for (const [k, v] of Object.entries(ar)) {
    const key = String(k).trim()
    if (/^(blue|gold)\s+rough$/i.test(key)) { if (roughFromPrefix == null) roughFromPrefix = v; continue }
    out[key] = v
  }
  if (out.Rough == null && roughFromPrefix != null) out.Rough = roughFromPrefix
  return { ...product, areaRates: out }
}

export async function fetchProducts() {
  const { data, error } = await supabase.from('products').select('name, type, data')
  if (error) throw error
  // The full product object lives in `data`; name/type columns are authoritative.
  return (data || []).map((r) => normalizeProductAreaRates({ ...r.data, name: r.name, type: r.type }))
}

export async function upsertProduct(product) {
  const { error } = await supabase
    .from('products')
    .upsert(
      { name: product.name, type: product.type, data: product, updated_at: new Date().toISOString() },
      { onConflict: 'name' }
    )
  if (error) throw error
}

export async function deleteProduct(name) {
  const { data, error } = await supabase.from('products').delete().eq('name', name).select()
  if (error) throw error
  if (!data || data.length === 0) throw new Error('Could not delete this product — it may already be gone, or you may not have permission.')
}

// Merge a near-duplicate product (`dropName`) into the kept one (`keepName`):
// repoint every spray sheet, fert sheet and planned application from the old
// spelling to the kept one FIRST (so no history is orphaned), enrich the kept
// record with any data only the duplicate had, then delete the duplicate. This
// is the in-app equivalent of the phase30 SQL merge. Returns a summary of what
// moved. Each table is repointed before the product row is removed.
export async function mergeProducts(keepName, dropName) {
  if (!keepName || !dropName || keepName === dropName) return { sheets: 0, fertSheets: 0, applications: 0 }

  const all = await fetchProducts()
  const keep = all.find((p) => p.name === keepName)
  const drop = all.find((p) => p.name === dropName)
  if (!drop) throw new Error(`"${dropName}" is not in the library`)

  // 1) Spray sheets (products live in a jsonb array).
  let sheetCount = 0
  const sheets = await fetchSheets()
  for (const sh of sheets) {
    const next = repointSheetProducts(sh, dropName, keepName)
    if (next) { await updateSheet(next); sheetCount++ }
  }

  // 2) Fert sheets (one product per sheet).
  let fertCount = 0
  const ferts = await fetchFertSheets()
  for (const f of ferts) {
    if (f.product === dropName) { await updateFertSheet(f.id, { ...f, product: keepName }); fertCount++ }
  }

  // 3) Planned applications across every program.
  let appCount = 0
  const programs = await fetchPrograms()
  for (const prog of programs) {
    const apps = await fetchApplications(prog.id)
    for (const a of apps) {
      if (a.product === dropName) { await upsertApplication({ ...a, product: keepName }); appCount++ }
    }
  }

  // 4) Enrich the kept record from the duplicate (keep wins), then drop the
  //    duplicate. If the kept name doesn't exist yet, rename the duplicate.
  if (keep) await upsertProduct(mergeProductData(keep, drop))
  else await upsertProduct({ ...drop, name: keepName })
  await deleteProduct(dropName)

  return { sheets: sheetCount, fertSheets: fertCount, applications: appCount, keep: keepName, drop: dropName }
}

// One-time (idempotent) cleanup of the product library, run on manager load:
//   • trim product names that have stray spaces ("Acclaim Extra ") and repoint
//     every sheet / fert sheet / planned application to the trimmed name,
//   • clean each product's areaRates — trim keys, map Blue/Gold Rough → Rough,
//     and drop keys for areas that aren't in app_settings.areas.
// Writes back only what actually changed, so after the first pass it does
// nothing. Pass the real area keys so legitimate keys are never dropped.
export async function healProductData(validAreaKeys = []) {
  const valid = new Set((validAreaKeys || []).map((k) => String(k).trim()).filter(Boolean))
  let renamed = 0, cleaned = 0
  try {
    const { data: rows } = await supabase.from('products').select('name, data')
    // 1) Trim names (repoint references via the merge/rename path).
    for (const r of (rows || [])) {
      const trimmed = String(r.name || '').trim()
      if (trimmed && trimmed !== r.name) { try { await mergeProducts(trimmed, r.name); renamed++ } catch (e) { console.error('name heal failed', e) } }
    }
    // 2) Clean areaRates. Re-read if any names changed.
    const { data: fresh } = renamed ? await supabase.from('products').select('name, data') : { data: rows }
    for (const r of (fresh || [])) {
      const d = r.data || {}
      const ar = d.areaRates
      if (!ar || typeof ar !== 'object') continue
      const out = {}; let roughPrefix
      for (const [k, v] of Object.entries(ar)) {
        const key = String(k).trim()
        if (/^(blue|gold)\s+rough$/i.test(key)) { if (roughPrefix == null) roughPrefix = v; continue }
        out[key] = v
      }
      if (out.Rough == null && roughPrefix != null) out.Rough = roughPrefix
      if (valid.size) { for (const key of Object.keys(out)) { if (!valid.has(key)) delete out[key] } }
      if (JSON.stringify(ar) !== JSON.stringify(out)) {
        try { await supabase.from('products').update({ data: { ...d, areaRates: out }, updated_at: new Date().toISOString() }).eq('name', r.name); cleaned++ } catch (e) { console.error('areaRates heal failed', e) }
      }
    }
  } catch (e) { console.error('healProductData failed', e) }
  return { renamed, cleaned }
}

// ── Inventory counts / audit ────────────────────────────────────────────────
export async function fetchInventoryCounts(limit = 200) {
  const { data, error } = await supabase.from('inventory_counts').select('*').order('counted_at', { ascending: false }).limit(limit)
  if (error) throw error
  return (data || []).map((r) => ({
    id: r.id, countedAt: r.counted_at, countedBy: r.counted_by || '', product: r.product,
    prevStock: r.prev_stock, countedStock: r.counted_stock, variance: r.variance, unit: r.unit || '',
  }))
}

export async function addInventoryCounts(list) {
  const rows = (list || []).map((c) => ({
    counted_by: c.countedBy || '', product: c.product,
    prev_stock: c.prevStock ?? null, counted_stock: c.countedStock ?? null,
    variance: c.variance ?? null, unit: c.unit || '',
  }))
  if (!rows.length) return 0
  const { error } = await supabase.from('inventory_counts').insert(rows)
  if (error) throw error
  return rows.length
}

// ── Spray sheets ────────────────────────────────────────────────────────────
// Map a database row to the sheet object the UI uses.
function rowToSheet(r) {
  const d = r.data || {}
  return {
    id: r.id,
    sheetType: r.sheet_type,
    date: r.spray_date,
    area: r.area,
    operator: r.operator || '',
    status: r.status,
    directorSig: r.director_sig || '',
    directorDate: r.director_date || '',
    tanks: d.tanks ?? 1,
    tanksManual: d.tanksManual || false,
    waterIn: !!d.waterIn, // water this spray in (from a water-in planned spray)
    weather: d.weather || { temp: '', wind: '', humidity: '', windDir: '' },
    products: d.products || [],
    targets: d.targets || [],
    // Field-workflow flags (live in jsonb — no schema change needed).
    completed: d.completed || false,
    completedAt: d.completedAt || null,
    completedBy: d.completedBy || '',
    instructions: d.instructions || '',
    ppe: d.ppe || [],
    // Optional extra partial-fill spray (gallons). Separate from the main sheet.
    partialGallons: d.partialGallons ?? null,
    // How many partial-fill gallons have already been pulled from inventory, so
    // editing the partial only deducts the difference (never double-counts).
    partialStockDeducted: d.partialStockDeducted ?? 0,
    // Whether this sheet's main-tank stock has been pulled from inventory. Set
    // when the sheet is marked sprayed; cleared on reopen; reversed on delete.
    stockDeducted: d.stockDeducted || false,
    // Sign-off: the applicator's drawn signature (data URL) and a snapshot of
    // their license numbers at the time they signed.
    applicatorSignature: d.applicatorSignature || '',
    applicatorPesticideLicense: d.applicatorPesticideLicense || '',
    applicatorFertilizerLicense: d.applicatorFertilizerLicense || '',
    // Director's drawn sign-off signature (data URL).
    directorSignature: d.directorSignature || '',
    // Per-sheet setup overrides (course + the mix inputs). Null/'' = use the
    // area's saved default.
    course: d.course || '',
    sqft: d.sqft ?? null,
    galTank: d.galTank ?? null,
    waterRate: d.waterRate ?? null,
    nozzle: d.nozzle ?? null,
    psi: d.psi ?? null,
    ...(d._sourceAppIds ? { _sourceAppIds: d._sourceAppIds } : {}),
    // Live field check-off state (synced across iPads): which products are in
    // each tank, keyed by tank number. Migrates the old single-list format.
    tankChecks:
      d.tankChecks ||
      (Array.isArray(d.checkedProducts) && d.checkedProducts.length
        ? { [String(d.currentTank || 1)]: d.checkedProducts }
        : {}),
    createdAt: r.created_at,
  }
}

// Map a UI sheet object to a database row for saving.
function sheetToRow(s) {
  return {
    id: s.id,
    sheet_type: s.sheetType,
    spray_date: s.date || null,
    area: s.area,
    operator: s.operator || null,
    status: s.status,
    director_sig: s.directorSig || null,
    director_date: s.directorDate || null,
    data: {
      tanks: s.tanks,
      tanksManual: s.tanksManual || false,
      waterIn: s.waterIn || false,
      weather: s.weather,
      products: s.products,
      targets: s.targets,
      completed: s.completed || false,
      completedAt: s.completedAt || null,
      completedBy: s.completedBy || '',
      instructions: s.instructions || '',
      ppe: s.ppe || [],
      partialGallons: s.partialGallons ?? null,
      partialStockDeducted: s.partialStockDeducted ?? 0,
      stockDeducted: s.stockDeducted || false,
      tankChecks: s.tankChecks || {},
      applicatorSignature: s.applicatorSignature || '',
      applicatorPesticideLicense: s.applicatorPesticideLicense || '',
      applicatorFertilizerLicense: s.applicatorFertilizerLicense || '',
      directorSignature: s.directorSignature || '',
      // Per-sheet setup overrides (previously dropped on save, so a typed course,
      // sq ft, water rate, nozzle or PSI was lost). Stored in jsonb.
      course: s.course || '',
      sqft: s.sqft === '' || s.sqft == null ? null : Number(s.sqft),
      galTank: s.galTank === '' || s.galTank == null ? null : Number(s.galTank),
      waterRate: s.waterRate === '' || s.waterRate == null ? null : Number(s.waterRate),
      nozzle: s.nozzle || null,
      psi: s.psi === '' || s.psi == null ? null : Number(s.psi),
      ...(s._sourceAppIds ? { _sourceAppIds: s._sourceAppIds } : {}),
    },
    updated_at: new Date().toISOString(),
  }
}

export async function fetchSheets() {
  const { data, error } = await supabase
    .from('spray_sheets')
    .select('*')
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data || []).map(rowToSheet)
}

export async function saveSheet(sheet) {
  const { data, error } = await supabase
    .from('spray_sheets')
    .upsert(sheetToRow(sheet), { onConflict: 'id' })
    .select()
    .single()
  if (error) throw error
  return rowToSheet(data)
}

// Update an EXISTING sheet (no insert). This is what the field/live actions use
// so the crew — who can update an approved sheet but not create one — can log
// weather, tick products, change tanks, etc. without an insert-permission error.
export async function updateSheet(sheet) {
  const row = sheetToRow(sheet)
  delete row.id // don't try to change the primary key on update
  const { data, error } = await supabase
    .from('spray_sheets')
    .update(row)
    .eq('id', sheet.id)
    .select()
    .single()
  if (error) throw error
  return rowToSheet(data)
}

// ── Clipping yields ──────────────────────────────────────────────────────────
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

// ── Cultural practices (mow / roll / topdress / aerify …) ────────────────────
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

// ── Greens speed (Stimpmeter) ────────────────────────────────────────────────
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

// ── Greens firmness (Gravities / Clegg) — mirrors greens_speeds ──────────────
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

// ── Scouting log (photo observations) ────────────────────────────────────────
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

// ── Irrigation parts inventory ────────────────────────────────────────────────
function rowToPart(r) {
  return {
    id: r.id, partNumber: r.part_number || '', name: r.name || '', category: r.category || '',
    brand: r.brand || '', size: r.size || '', photo: r.photo || '',
    stock: Number(r.stock) || 0, lowStock: Number(r.low_stock) || 0, unit: r.unit || 'each',
    location: r.location || '', supplier: r.supplier || '', price: Number(r.price) || 0,
    notes: r.notes || '', createdAt: r.created_at,
  }
}
function partToRow(p) {
  const row = {}
  if (p.partNumber !== undefined) row.part_number = p.partNumber || ''
  if (p.name !== undefined) row.name = p.name || ''
  if (p.category !== undefined) row.category = p.category || ''
  if (p.brand !== undefined) row.brand = p.brand || ''
  if (p.size !== undefined) row.size = p.size || ''
  if (p.photo !== undefined) row.photo = p.photo || ''
  if (p.stock !== undefined) row.stock = Number(p.stock) || 0
  if (p.lowStock !== undefined) row.low_stock = Number(p.lowStock) || 0
  if (p.unit !== undefined) row.unit = p.unit || 'each'
  if (p.location !== undefined) row.location = p.location || ''
  if (p.supplier !== undefined) row.supplier = p.supplier || ''
  if (p.price !== undefined) row.price = Number(p.price) || 0
  if (p.notes !== undefined) row.notes = p.notes || ''
  return row
}
export async function fetchParts() {
  const { data, error } = await supabase.from('irrigation_parts').select('*').order('name', { ascending: true })
  if (error) throw error
  return (data || []).map(rowToPart)
}
export async function addPart(p) {
  const { data, error } = await supabase.from('irrigation_parts').insert(partToRow(p)).select().single()
  if (error) throw error
  return rowToPart(data)
}
export async function updatePart(id, patch) {
  const row = partToRow(patch)
  row.updated_at = new Date().toISOString()
  let res = await supabase.from('irrigation_parts').update(row).eq('id', id).select().single()
  if (res.error && /updated_at/.test(res.error.message || '')) { // column may not exist
    delete row.updated_at
    res = await supabase.from('irrigation_parts').update(row).eq('id', id).select().single()
  }
  if (res.error) throw res.error
  return rowToPart(res.data)
}
export async function deletePart(id) {
  await deleteById('irrigation_parts', id)
}

// ── Irrigation features (editable heads/valves on the Course Map) ─────────────
function rowToFeature(r) {
  return {
    id: r.id, kind: r.kind || 'head', lat: r.lat, lng: r.lng, label: r.label || '',
    zone: r.zone || '', size: r.size || '', status: r.status || 'ok', notes: r.notes || '',
    photo: r.photo || '', source: r.source || 'manual', symbol: r.symbol || '',
    arc: r.arc ?? null, arcStart: r.arc_start ?? null, radius: r.radius ?? null,
    createdAt: r.created_at,
  }
}
export async function fetchIrrigation() {
  // Supabase caps a single select at 1,000 rows — there can be thousands of
  // heads, so page through with .range() until we've got them all.
  const all = []
  const PAGE = 1000
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('irrigation_features').select('*')
      .order('created_at', { ascending: true })
      .range(from, from + PAGE - 1)
    if (error) throw error
    all.push(...(data || []))
    if (!data || data.length < PAGE) break
  }
  return all.map(rowToFeature)
}
export async function addIrrigationFeature(f) {
  const row = {
    kind: f.kind || 'head', lat: f.lat, lng: f.lng, label: f.label || '', zone: f.zone || '',
    size: f.size || '', status: f.status || 'ok', notes: f.notes || '', photo: f.photo || '', source: f.source || 'manual',
  }
  if (f.symbol) row.symbol = f.symbol
  let res = await supabase.from('irrigation_features').insert(row).select().single()
  if (res.error && /symbol/.test(res.error.message || '')) { // phase23 not run yet
    delete row.symbol
    res = await supabase.from('irrigation_features').insert(row).select().single()
  }
  if (res.error) throw res.error
  return rowToFeature(res.data)
}
// Bulk-add many features (e.g. importing the as-built) in batches.
export async function addIrrigationFeatures(list) {
  const rows = (list || []).map((f) => ({
    kind: f.kind || 'head', lat: f.lat, lng: f.lng, label: f.label || '', zone: f.zone || '',
    size: f.size || '', status: f.status || 'ok', notes: f.notes || '', photo: '', source: f.source || 'import',
    symbol: f.symbol || '',
  }))
  // Drop the symbol column up-front if phase23 hasn't been run (detected on the
  // first chunk), so imports still work on an un-migrated database.
  let stripSymbol = false
  let inserted = 0
  for (let i = 0; i < rows.length; i += 500) {
    let chunk = rows.slice(i, i + 500)
    if (stripSymbol) chunk = chunk.map(({ symbol, ...r }) => r)
    let { error } = await supabase.from('irrigation_features').insert(chunk)
    if (error && /symbol/.test(error.message || '')) {
      stripSymbol = true
      chunk = chunk.map(({ symbol, ...r }) => r)
      ;({ error } = await supabase.from('irrigation_features').insert(chunk))
    }
    if (error) throw error
    inserted += chunk.length
  }
  return inserted
}
export async function updateIrrigationFeature(id, patch) {
  const row = { updated_at: new Date().toISOString() }
  ;['kind', 'lat', 'lng', 'label', 'zone', 'size', 'status', 'notes', 'photo', 'source', 'symbol'].forEach((k) => { if (patch[k] !== undefined) row[k] = patch[k] })
  // arc / radius ship in phase22, symbol in phase23 — strip and retry if those
  // columns aren't there yet.
  if (patch.arc !== undefined) row.arc = patch.arc
  if (patch.arcStart !== undefined) row.arc_start = patch.arcStart
  if (patch.radius !== undefined) row.radius = patch.radius
  let res = await supabase.from('irrigation_features').update(row).eq('id', id).select().single()
  if (res.error && /arc|radius|symbol/.test(res.error.message || '')) {
    delete row.arc; delete row.arc_start; delete row.radius; delete row.symbol
    res = await supabase.from('irrigation_features').update(row).eq('id', id).select().single()
  }
  if (res.error) throw res.error
  return rowToFeature(res.data)
}
export async function deleteIrrigationFeature(id) {
  await deleteById('irrigation_features', id)
}

// ── Course shapes (drawn surfaces + pipe lines on the Course Map) ─────────────
function rowToShape(r) {
  return { id: r.id, shape: r.shape || 'area', kind: r.kind || '', color: r.color || '', points: r.points || [], label: r.label || '', notes: r.notes || '', source: r.source || 'draw', createdAt: r.created_at }
}
export async function fetchShapes() {
  const all = []; const PAGE = 1000
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from('course_shapes').select('*').order('created_at', { ascending: true }).range(from, from + PAGE - 1)
    if (error) throw error
    all.push(...(data || []))
    if (!data || data.length < PAGE) break
  }
  return all.map(rowToShape)
}
export async function addShape(s) {
  const row = { shape: s.shape || 'area', kind: s.kind || '', color: s.color || '', points: s.points || [], label: s.label || '', notes: s.notes || '', source: s.source || 'draw' }
  const { data, error } = await supabase.from('course_shapes').insert(row).select().single()
  if (error) throw error
  return rowToShape(data)
}
export async function updateShape(id, patch) {
  const row = { updated_at: new Date().toISOString() }
  ;['shape', 'kind', 'color', 'points', 'label', 'notes'].forEach((k) => { if (patch[k] !== undefined) row[k] = patch[k] })
  const { data, error } = await supabase.from('course_shapes').update(row).eq('id', id).select().single()
  if (error) throw error
  return rowToShape(data)
}
export async function deleteShape(id) {
  await deleteById('course_shapes', id)
}

// ── Fertilizer sheets ────────────────────────────────────────────────────────
function rowToFert(r) {
  return {
    id: r.id, area: r.area || '', product: r.product || '', analysis: r.analysis || {},
    rate: r.rate ?? 0, bag: r.bag ?? 50, adjustPct: r.adjust_pct ?? 0, pricePerBag: r.price_per_bag ?? 0,
    applicator: r.applicator || '', appDate: r.app_date || '', status: r.status || 'planned',
    sections: r.sections || [], notes: r.notes || '', createdAt: r.created_at,
  }
}
function fertToRow(f) {
  return {
    area: f.area || '', product: f.product || '', analysis: f.analysis || {},
    rate: Number(f.rate) || 0, bag: Number(f.bag) || 50, adjust_pct: Number(f.adjustPct) || 0,
    price_per_bag: Number(f.pricePerBag) || 0, applicator: f.applicator || '',
    app_date: f.appDate || null, status: f.status || 'planned', sections: f.sections || [], notes: f.notes || '',
  }
}
export async function fetchFertSheets() {
  const { data, error } = await supabase.from('fert_sheets').select('*').order('created_at', { ascending: false })
  if (error) throw error
  return (data || []).map(rowToFert)
}
export async function addFertSheet(f) {
  const { data, error } = await supabase.from('fert_sheets').insert(fertToRow(f)).select().single()
  if (error) throw error
  return rowToFert(data)
}
export async function updateFertSheet(id, patch) {
  const row = { ...fertToRow(patch), updated_at: new Date().toISOString() }
  const { data, error } = await supabase.from('fert_sheets').update(row).eq('id', id).select().single()
  if (error) throw error
  return rowToFert(data)
}
export async function deleteFertSheet(id) {
  await deleteById('fert_sheets', id)
}
// Remove only the auto-imported (untouched) features — so a re-import refreshes
// them without wiping heads you placed or hand-edited (those become 'manual').
export async function clearImportedIrrigation() {
  const { error } = await supabase.from('irrigation_features').delete().eq('source', 'import')
  if (error) throw error
}

// ── Crew whiteboard (daily jobs) ─────────────────────────────────────────────
function rowToTask(r) {
  return {
    id: r.id, date: r.task_date, job: r.job, area: r.area || '', assignee: r.assignee || '',
    equipment: r.equipment || '', course: r.course || '', status: r.status || 'todo',
    minutes: r.minutes ?? null, sort: r.sort ?? 0, notes: r.notes || '', groupNote: r.group_note || '', slot: r.slot || '1', createdAt: r.created_at,
  }
}
function taskToRow(t) {
  return {
    task_date: t.date, job: t.job, area: t.area || '', assignee: t.assignee || '',
    equipment: t.equipment || '', course: t.course || '', status: t.status || 'todo',
    minutes: t.minutes === '' || t.minutes == null ? null : Number(t.minutes),
    sort: t.sort ?? 0, notes: t.notes || '', group_note: t.groupNote || '', slot: t.slot || '1',
  }
}
// Optional columns that ship in later migrations — `slot` (phase16, 1st/2nd/3rd
// jobs) and `group_note` (phase17, whole-crew note). Until a migration is run,
// its column is missing, so a write that names it errors; we strip just that
// column and retry, so everything keeps working (that field simply doesn't
// persist until the SQL is run).
const OPTIONAL_COLS = ['slot', 'group_note']
const badCol = (e) => (e ? OPTIONAL_COLS.find((c) => new RegExp(`\\b${c}\\b`, 'i').test(e.message || '')) : null)
const stripCol = (row, c) => (Array.isArray(row) ? row.map((r) => stripCol(r, c)) : (() => { const { [c]: _, ...rest } = row; return rest })())
// Run a Supabase write, retrying with the offending optional column stripped
// (up to the number of optional columns) whenever the column doesn't exist yet.
async function resilientWrite(run, row) {
  let res = await run(row)
  let guard = OPTIONAL_COLS.length
  while (res.error && badCol(res.error) && guard-- > 0) {
    row = stripCol(row, badCol(res.error))
    res = await run(row)
  }
  return res
}

// Fetch tasks, optionally within a [from, to] date window (YYYY-MM-DD). No window
// returns everything — fine for the board; the trend views pass a range.
export async function fetchCrewTasks(from, to) {
  let q = supabase.from('crew_tasks').select('*')
  if (from) q = q.gte('task_date', from)
  if (to) q = q.lte('task_date', to)
  const { data, error } = await q.order('task_date', { ascending: false }).order('sort', { ascending: true })
  if (error) throw error
  return (data || []).map(rowToTask)
}

export async function addCrewTask(t) {
  const { data, error } = await resilientWrite((row) => supabase.from('crew_tasks').insert(row).select().single(), taskToRow(t))
  if (error) throw error
  return rowToTask(data)
}

export async function addCrewTasks(list) {
  const { error } = await resilientWrite((rows) => supabase.from('crew_tasks').insert(rows), list.map(taskToRow))
  if (error) throw error
}

export async function updateCrewTask(t) {
  const { data, error } = await resilientWrite((row) => supabase.from('crew_tasks').update(row).eq('id', t.id).select().single(), taskToRow(t))
  if (error) throw error
  return rowToTask(data)
}

export async function deleteCrewTask(id) {
  await deleteById('crew_tasks', id)
}

// ── Soil tests ───────────────────────────────────────────────────────────────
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

const numOrNull = (v) => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v))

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

// ── Playbook (SOPs, emergency procedures, contacts, supplies) ────────────────
function rowToPlaybook(r) {
  return {
    id: r.id, kind: r.kind || 'sop', title: r.title || '', category: r.category || '',
    notes: r.notes || '', data: r.data || {}, attachments: Array.isArray(r.attachments) ? r.attachments : [],
    emergency: !!r.emergency, sort: r.sort ?? 0, createdAt: r.created_at,
  }
}
function playbookToRow(x) {
  return {
    kind: x.kind || 'sop', title: x.title || '', category: x.category || '', notes: x.notes || '',
    data: x.data || {}, attachments: Array.isArray(x.attachments) ? x.attachments : [],
    emergency: !!x.emergency, sort: x.sort ?? 0, updated_at: new Date().toISOString(),
  }
}

export async function fetchPlaybookItems() {
  const { data, error } = await supabase.from('playbook_items').select('*')
    .order('sort', { ascending: true }).order('created_at', { ascending: true })
  if (error) throw error
  return (data || []).map(rowToPlaybook)
}

export async function addPlaybookItem(x) {
  const { data, error } = await supabase.from('playbook_items').insert(playbookToRow(x)).select().single()
  if (error) throw error
  return rowToPlaybook(data)
}

export async function updatePlaybookItem(x) {
  const { data, error } = await supabase.from('playbook_items').update(playbookToRow(x)).eq('id', x.id).select().single()
  if (error) throw error
  return rowToPlaybook(data)
}

export async function deletePlaybookItem(id) {
  await deleteById('playbook_items', id)
}

// Upload one attachment (manual PDF, photo, or other file) to the public
// "playbook" bucket. Returns the attachment record to store on the item.
export async function uploadPlaybookFile(file) {
  const ext = (file.name.split('.').pop() || 'dat').toLowerCase().replace(/[^a-z0-9]/g, '')
  const path = `${crypto.randomUUID()}.${ext || 'dat'}`
  const { error } = await supabase.storage.from('playbook').upload(path, file, {
    upsert: false, contentType: file.type || undefined,
  })
  if (error) throw error
  const { data } = supabase.storage.from('playbook').getPublicUrl(path)
  const kind = (file.type || '').startsWith('image/') ? 'image' : (ext === 'pdf' ? 'pdf' : 'file')
  return { name: file.name, url: data.publicUrl, path, kind }
}

// Best-effort remove of a stored file (when an attachment is deleted).
export async function deletePlaybookFile(path) {
  if (!path) return
  try { await supabase.storage.from('playbook').remove([path]) } catch { /* ignore */ }
}

// Bulk-insert historical spray records (backfill). Each gets a fresh id and is
// stored as an approved + completed sheet so it feeds every report.
export async function bulkInsertSheets(sheets) {
  const rows = sheets.map((s) => sheetToRow({ ...s, id: crypto.randomUUID(), createdAt: new Date().toISOString() }))
  const CHUNK = 200
  for (let i = 0; i < rows.length; i += CHUNK) {
    const { error } = await supabase.from('spray_sheets').insert(rows.slice(i, i + CHUNK))
    if (error) throw error
  }
  return rows.length
}

// Permanently delete a spray sheet.
export async function deleteSheet(id) {
  await deleteById('spray_sheets', id)
}

// Subscribe to live updates for one sheet (multi-iPad collaboration). Calls
// onChange with the fresh sheet whenever anyone updates it. Returns an
// unsubscribe function.
export function subscribeSheet(id, onChange) {
  const channel = supabase
    .channel(`sheet-${id}`)
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'spray_sheets', filter: `id=eq.${id}` },
      (payload) => {
        try {
          onChange(rowToSheet(payload.new))
        } catch (e) {
          console.error('realtime handler failed', e)
        }
      }
    )
    .subscribe()
  return () => {
    supabase.removeChannel(channel)
  }
}

// Subscribe to any change on the crew board (insert/update/delete). Calls
// onChange (no args) whenever a row changes, so the live TV board can refetch
// the day. Returns an unsubscribe function. Needs crew_tasks in the
// supabase_realtime publication (phase13.sql handles that).
export function subscribeCrewTasks(onChange) {
  const channel = supabase
    .channel('crew-tasks-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'crew_tasks' }, () => {
      try { onChange() } catch (e) { console.error('crew realtime handler failed', e) }
    })
    .subscribe()
  return () => { supabase.removeChannel(channel) }
}

// ── Translation cache ────────────────────────────────────────────────────────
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

// ── Deliveries ──────────────────────────────────────────────────────────────
export async function fetchDeliveries() {
  const { data, error } = await supabase
    .from('deliveries')
    .select('*')
    .order('delivered', { ascending: false })
  if (error) throw error
  return (data || []).map((r) => ({
    id: r.id,
    product: r.product,
    qty: r.qty,
    unit: r.unit,
    supplier: r.supplier || '',
    date: r.delivered,
  }))
}

export async function addDelivery(delivery) {
  const { error } = await supabase.from('deliveries').insert({
    product: delivery.product,
    qty: Number(delivery.qty),
    unit: delivery.unit,
    supplier: delivery.supplier || null,
    delivered: delivery.date || null,
  })
  if (error) throw error
}

// ── Stock deliveries (rich receiving records) ───────────────────────────────
// A real receiving record: one row per delivery (date, vendor, invoice #) with
// its product lines in JSONB. Separate from Finance — cost here never feeds
// Budget. See supabase/phase43.sql.
function rowToStockDelivery(r) {
  const d = r.data || {}
  return {
    id: r.id,
    date: r.received_on || null,
    vendor: r.vendor || '',
    invoice: r.invoice || '',
    note: d.note || '',
    lines: (d.lines || []).map((l) => ({
      id: l.id || crypto.randomUUID(),
      product: l.product || '',
      cases: l.cases ?? null,
      ozPerCase: l.ozPerCase ?? null,
      oz: l.oz ?? null,
      costPerCase: l.costPerCase ?? null,
      kind: l.kind === 'extra' ? 'extra' : 'planned',
      reason: l.reason || '',
      linkedSheetId: l.linkedSheetId || null,
    })),
    createdAt: r.created_at,
  }
}

export async function fetchStockDeliveries() {
  const { data, error } = await supabase
    .from('stock_deliveries')
    .select('*')
    .order('received_on', { ascending: false })
  if (error) throw error
  return (data || []).map(rowToStockDelivery)
}

export async function addStockDelivery(delivery) {
  const { data, error } = await supabase.from('stock_deliveries').insert({
    received_on: delivery.date || null,
    vendor: delivery.vendor || null,
    invoice: delivery.invoice || null,
    data: {
      note: delivery.note || '',
      lines: (delivery.lines || []).map((l) => ({
        id: l.id || crypto.randomUUID(),
        product: l.product || '',
        cases: l.cases ?? null,
        ozPerCase: l.ozPerCase ?? null,
        oz: l.oz ?? null,
        costPerCase: l.costPerCase ?? null,
        kind: l.kind === 'extra' ? 'extra' : 'planned',
        reason: l.reason || '',
        linkedSheetId: l.linkedSheetId || null,
      })),
    },
  }).select('*').single()
  if (error) throw error
  return rowToStockDelivery(data)
}

export async function deleteStockDelivery(id) {
  await deleteById('stock_deliveries', id)
}

// ── Stock adjustments (manual corrections from the movement log) ─────────────
export async function fetchStockAdjustments() {
  const { data, error } = await supabase
    .from('stock_adjustments')
    .select('*')
    .order('adjusted_on', { ascending: false })
  if (error) throw error
  return (data || []).map((r) => ({
    id: r.id,
    product: r.product,
    date: r.adjusted_on || null,
    qty: r.qty,
    unit: r.unit || '',
    reason: r.reason || '',
    createdAt: r.created_at,
  }))
}

export async function addStockAdjustment(adj) {
  const { data, error } = await supabase.from('stock_adjustments').insert({
    product: adj.product,
    adjusted_on: adj.date || null,
    qty: Number(adj.qty),
    unit: adj.unit || null,
    reason: adj.reason || null,
  }).select('*').single()
  if (error) throw error
  return { id: data.id, product: data.product, date: data.adjusted_on, qty: data.qty, unit: data.unit || '', reason: data.reason || '', createdAt: data.created_at }
}

// ── Settings ────────────────────────────────────────────────────────────────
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

// ── Spray approval (server-checked, phase52) ────────────────────────────────

// Approve a spray sheet through the server function: it verifies the director's
// hashed PIN, logs wrong tries, locks out after 5 in 15 min, and is the only
// path allowed to set a sheet to 'approved'. Returns the approved sheet, or
// throws with the server's message (shown in the PIN error spot).
export async function approveSheet(sheetId, director, pin, signature) {
  const { data, error } = await supabase.rpc('approve_spray_sheet', {
    p_sheet_id: sheetId, p_director: director, p_pin: pin, p_signature: signature || '',
  })
  if (error) throw error
  if (data?.error) throw new Error(data.error)
  return rowToSheet(data.sheet)
}

// Merge-save only the given data keys on a sheet (data = data || patch) on the
// server, so two iPads logging the same approved spray don't clobber each
// other's tank ticks / weather / signature. Returns the fresh merged sheet.
// The §4c guard trigger still limits which keys crew may change.
export async function patchSheet(sheetId, patch) {
  const { data, error } = await supabase.rpc('patch_spray_sheet', {
    p_id: sheetId, p_patch: patch || {},
  })
  if (error) throw error
  if (data?.error) throw new Error(data.error)
  return rowToSheet(data.sheet)
}

// Save ONLY the plan fields the editor owns (merge into data), so a manager's
// edit never wipes the crew's live keys (tank ticks, weather, signature,
// sign-off). Column changes (area/date/type) go through updateSheetColumns.
export async function patchSheetPlan(sheet) {
  const d = sheetToRow(sheet).data // reuse the same value conversions
  const patch = {
    tanks: d.tanks, tanksManual: d.tanksManual, waterIn: d.waterIn,
    products: d.products, targets: d.targets, instructions: d.instructions, ppe: d.ppe,
    partialGallons: d.partialGallons,
    course: d.course, sqft: d.sqft, galTank: d.galTank, waterRate: d.waterRate,
    nozzle: d.nozzle, psi: d.psi,
    ...(d._sourceAppIds ? { _sourceAppIds: d._sourceAppIds } : {}),
  }
  return patchSheet(sheet.id, patch)
}

// Update ONLY the given top-level columns on a sheet (never the data jsonb), so
// editing area/date/type can't clobber crew-logged data living in jsonb.
export async function updateSheetColumns(id, { area, date, sheetType }) {
  const row = { updated_at: new Date().toISOString() }
  if (area !== undefined) row.area = area
  if (date !== undefined) row.spray_date = date || null
  if (sheetType !== undefined) row.sheet_type = sheetType
  const { data, error } = await supabase
    .from('spray_sheets')
    .update(row)
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
  return rowToSheet(data)
}

// Which directors have an approval PIN set — { "Name": true/false }. Never the PIN.
export async function directorPinStatus() {
  const { data, error } = await supabase.rpc('director_pin_status')
  if (error) throw error
  const map = {}
  ;(data || []).forEach((r) => { map[r.director_name] = !!r.has_pin })
  return map
}

// Set/replace a director's own PIN (director-only, enforced server-side).
export async function setDirectorPin(director, pin) {
  const { error } = await supabase.rpc('set_director_pin', { p_director: director, p_pin: pin })
  if (error) throw error
}

// Atomically add `delta` to a product's stock (data.stock) on the server — no
// read-modify-write race. A negative delta deducts; a positive one returns it.
// Returns the new stock, or null if no product matched.
export async function adjustProductStock(name, delta) {
  const { data, error } = await supabase.rpc('adjust_product_stock', { p_name: name, p_delta: delta })
  if (error) throw error
  return data
}

// ── Annual Program: season programs ─────────────────────────────────────────
export async function fetchPrograms() {
  const { data, error } = await supabase
    .from('season_programs')
    .select('*')
    .order('year', { ascending: false })
    .order('created_at', { ascending: false })
  if (error) throw error
  return data || []
}

export async function createProgram({ year, name, status = 'active' }) {
  const { data, error } = await supabase
    .from('season_programs')
    .insert({ year, name, status })
    .select()
    .single()
  if (error) throw error
  return data
}

export async function updateProgram(id, { year, name }) {
  const patch = {}
  if (year !== undefined) patch.year = year
  if (name !== undefined) patch.name = name
  const { data, error } = await supabase
    .from('season_programs')
    .update(patch)
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
  return data
}

export async function deleteProgram(id) {
  // Cascades to its applications.
  await deleteById('season_programs', id)
}

// ── Annual Program: applications ────────────────────────────────────────────
function rowToApplication(r) {
  return {
    id: r.id,
    programId: r.program_id,
    area: r.area,
    product: r.product,
    rateOzM: r.rate_oz_m,
    rateOzA: r.rate_oz_a,
    basis: r.basis || 'oz / M',
    type: r.type,
    target: r.target || '',
    plannedDate: r.planned_date,
    templateDate: r.template_date,
    linkedSheetId: r.linked_sheet_id,
    // Living Calendar: how this application fires (fixed date / GDD / interval /
    // soil temp). Rides in the JSONB `data` column — no migration needed.
    trigger: r.data?.trigger || null,
    // Tank multiplier (default 1; 0 = planned but skipped), in the JSONB `data`.
    tanks: r.data?.tanks ?? null,
    tanksManual: r.data?.tanksManual ?? false,
    // Per-row "area one tank covers" override (sq ft), for partial-area sprays.
    sqftPerTankOverride: r.data?.sqftPerTankOverride ?? null,
    // Free-text note for this application ("2nd app of Dimension", "water in
    // 5 min"), in the JSONB `data`.
    notes: r.data?.notes || '',
    // Spare sprays: kind 'spare' (a planned-but-undated contingency) vs the
    // default 'planned'. A spare carries its own title and, once used, a flag.
    kind: r.data?.kind || 'planned',
    spareTitle: r.data?.spareTitle || '',
    spareUsed: !!r.data?.spareUsed,
    spareGroup: r.data?.spareGroup || null, // groups a multi-product spare's rows
    // Water-in: this spray day is watered in (a blue/red date in the plan
    // spreadsheet). Set on every product of the day's tank. In the JSONB `data`.
    waterIn: !!r.data?.waterIn,
    // Model-generated reasoning (chemistry, reason, rate, FRAC, generic, source),
    // present on applications built by "Build from Models".
    model: r.data?.fromModel
      ? { chemistry: r.data.chemistry || '', reason: r.data.reason || '', rate: r.data.rate || '', frac: r.data.frac || '', generic: !!r.data.generic, source: r.data.source || '' }
      : null,
  }
}

export async function fetchApplications(programId) {
  const { data, error } = await supabase
    .from('program_applications')
    .select('*')
    .eq('program_id', programId)
    .order('planned_date', { ascending: true })
  if (error) throw error
  return (data || []).map(rowToApplication)
}

// Insert many applications at once (used by the Excel importer). Chunked to
// stay well within request limits.
export async function bulkInsertApplications(programId, apps) {
  const rows = apps.map((a) => ({
    program_id: programId,
    area: a.area,
    product: a.product,
    rate_oz_m: a.rateOzM ?? null,
    rate_oz_a: a.rateOzA ?? null,
    basis: a.basis || 'oz / M',
    type: a.type || null,
    target: a.target || null,
    planned_date: a.plannedDate || null,
    template_date: a.templateDate || null,
    linked_sheet_id: a.linkedSheetId || null,
    data: { ...(a.data || {}), ...(a.trigger ? { trigger: a.trigger } : {}), ...(a.tanks != null && a.tanks !== '' ? { tanks: Number(a.tanks) } : {}), ...(a.tanksManual ? { tanksManual: true } : {}), ...(a.sqftPerTankOverride != null && a.sqftPerTankOverride !== '' ? { sqftPerTankOverride: Number(a.sqftPerTankOverride) } : {}), ...(a.notes ? { notes: a.notes } : {}) },
  }))
  const CHUNK = 500
  for (let i = 0; i < rows.length; i += CHUNK) {
    const { error } = await supabase.from('program_applications').insert(rows.slice(i, i + CHUNK))
    if (error) throw error
  }
}

// Create, update or delete a single planned application.
export async function upsertApplication(app) {
  const row = {
    program_id: app.programId,
    area: app.area || null,
    product: app.product || null,
    rate_oz_m: app.rateOzM ?? null,
    rate_oz_a: app.rateOzA ?? null,
    basis: app.basis || 'oz / M',
    type: app.type || null,
    target: app.target || null,
    planned_date: app.plannedDate || null,
    template_date: app.templateDate || null,
    data: {
      ...(app.data || {}),
      trigger: app.trigger ?? app.data?.trigger ?? null,
      tanks: app.tanks != null && app.tanks !== '' ? Number(app.tanks) : (app.data?.tanks ?? null),
      tanksManual: app.tanksManual ?? app.data?.tanksManual ?? false,
      sqftPerTankOverride: app.sqftPerTankOverride != null && app.sqftPerTankOverride !== '' ? Number(app.sqftPerTankOverride) : (app.data?.sqftPerTankOverride ?? null),
      notes: app.notes ?? app.data?.notes ?? '',
      kind: app.kind ?? app.data?.kind ?? 'planned',
      spareTitle: app.spareTitle ?? app.data?.spareTitle ?? '',
      spareUsed: app.spareUsed ?? app.data?.spareUsed ?? false,
      spareGroup: app.spareGroup ?? app.data?.spareGroup ?? null,
      waterIn: app.waterIn ?? app.data?.waterIn ?? false,
    },
  }
  if (app.id) row.id = app.id
  const { data, error } = await supabase
    .from('program_applications')
    .upsert(row, { onConflict: 'id' })
    .select()
    .single()
  if (error) throw error
  return rowToApplication(data)
}

export async function deleteApplication(id) {
  await deleteById('program_applications', id)
}

// Mark planned applications as executed by linking them to the spray sheet they
// produced, so they drop off the "still to do" list.
export async function markApplicationsLinked(ids, sheetId) {
  if (!ids || ids.length === 0) return
  const { error } = await supabase
    .from('program_applications')
    .update({ linked_sheet_id: sheetId })
    .in('id', ids)
  if (error) throw error
}

// Roll a whole program forward: create a new program and copy every application
// into it with each planned date shifted by `shiftDays`. The old planned date
// becomes the new template date, so the sequence/intervals are preserved.
export async function copyProgram(sourceProgramId, { year, name, fromYear = null, matchWeekday = false }) {
  const prog = await createProgram({ year, name })
  const source = await fetchApplications(sourceProgramId)
  // Shift dates into the new year by the whole-year difference, keeping the same
  // month/day. Optionally nudge each date to the original's weekday (spray days
  // are usually set weekdays), choosing the nearest within ±3 days.
  const srcYear = Number(fromYear) || (() => {
    const yrs = source.map((a) => String(a.plannedDate || a.templateDate || '').slice(0, 4)).map(Number).filter(Boolean)
    return yrs.length ? Math.min(...yrs) : Number(year)
  })()
  const yearDiff = Number(year) - srcYear
  const shift = (iso) => {
    if (!iso) return null
    const d = new Date(iso + 'T00:00:00')
    d.setFullYear(d.getFullYear() + yearDiff)
    if (matchWeekday) {
      const want = new Date(iso + 'T00:00:00').getDay()
      for (let off = 0; off <= 3; off++) {
        for (const s of (off === 0 ? [0] : [-off, off])) {
          const c = new Date(d); c.setDate(d.getDate() + s)
          if (c.getDay() === want) return c.toISOString().slice(0, 10)
        }
      }
    }
    return d.toISOString().slice(0, 10)
  }
  const copies = source.map((a) => ({
    ...a,
    id: undefined,
    programId: prog.id,
    plannedDate: shift(a.plannedDate),
    templateDate: a.plannedDate || a.templateDate,
  }))
  await bulkInsertApplications(prog.id, copies)
  return prog
}

// Upsert many products at once (used by the Excel importer). Preserves stock on
// products that already exist by merging onto the current row's data.
export async function bulkUpsertProducts(products) {
  // Fetch existing so an import doesn't wipe stock/thresholds already set.
  const existing = await fetchProducts()
  const byName = new Map(existing.map((p) => [p.name, p]))
  const rows = products.map((p) => {
    const prev = byName.get(p.name)
    // Keep existing stock/threshold/rate if the import doesn't provide them.
    const merged = prev
      ? { ...p, stock: prev.stock ?? 0, lowStockThreshold: prev.lowStockThreshold ?? 0, rate: p.rate ?? prev.rate ?? null }
      : p
    return { name: merged.name, type: merged.type, data: merged, updated_at: new Date().toISOString() }
  })
  const CHUNK = 500
  for (let i = 0; i < rows.length; i += CHUNK) {
    const { error } = await supabase.from('products').upsert(rows.slice(i, i + CHUNK), { onConflict: 'name' })
    if (error) throw error
  }
}

// Import products from a user's spreadsheet into the Chemical Library. Each
// partial holds ONLY the fields the sheet actually provided; those overwrite,
// and every field left out of the sheet is preserved from the existing product.
// New products get sensible defaults. Returns { added, updated }.
export async function importProducts(partials) {
  const existing = await fetchProducts()
  const byName = new Map(existing.map((p) => [p.name, p]))
  let added = 0
  let updated = 0
  const rows = partials.map((partial) => {
    const prev = byName.get(partial.name)
    if (prev) updated++
    else added++
    const merged = { ...(prev || {}), ...partial }
    if (!merged.type) merged.type = 'Fungicide'
    merged.stock = merged.stock ?? 0
    merged.lowStockThreshold = merged.lowStockThreshold ?? 0
    return { name: merged.name, type: merged.type, data: merged, updated_at: new Date().toISOString() }
  })
  const CHUNK = 500
  for (let i = 0; i < rows.length; i += CHUNK) {
    const { error } = await supabase.from('products').upsert(rows.slice(i, i + CHUNK), { onConflict: 'name' })
    if (error) throw error
  }
  return { added, updated }
}

// ── Tournament Operations ─────────────────────────────────────────────────────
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

// ── Tournament shift board — imported from the workbook, one row per job slot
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

// ── Multi-day schedule: days, shift templates, per-day shifts ────────────────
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

// ── Jobs ─────────────────────────────────────────────────────────────────────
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

// ── Equipment ────────────────────────────────────────────────────────────────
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

// ── Assignments (person × day-shift × job) ───────────────────────────────────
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

// ── Updates + "seen" ─────────────────────────────────────────────────────────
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

// ── Email outbox (drained by /api/outbox-worker) ─────────────────────────────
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
