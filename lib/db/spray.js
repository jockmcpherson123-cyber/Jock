// lib/db/spray.js — split out of the old single lib/db.js (behaviour unchanged).
import { mergeProductData, repointSheetProducts } from '@/lib/products'
import { deleteById, supabase } from './_client.js'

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
    // §2/§3 Maryland record + sign-off fields (jsonb).
    startedAt: d.startedAt || null,
    finishedAt: d.finishedAt || null,
    sprayerId: d.sprayerId || '',
    sprayerName: d.sprayerName || '',
    equipmentType: d.equipmentType || '',
    changesFromPlan: d.changesFromPlan || null,
    // §3b Filed-record stamps — jsonb mirror plus the columns for fast filtering.
    filedAt: d.filedAt || r.filed_at || null,
    filedBy: d.filedBy || r.filed_by || '',
    stockDeductions: d.stockDeductions || [],
    // §1b Cancellation.
    cancelledBy: d.cancelledBy || '',
    cancelledAt: d.cancelledAt || null,
    cancelReason: d.cancelReason || '',
    // §4b Reopened-and-signed-again marker (prints "amended" on the record).
    amendedAt: d.amendedAt || null,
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
      // §2/§3 record + sign-off fields — preserved on a full save (the sign-off
      // itself goes through file_spray_record; these keep a manager edit from
      // dropping them).
      startedAt: s.startedAt || null,
      finishedAt: s.finishedAt || null,
      sprayerId: s.sprayerId || '',
      sprayerName: s.sprayerName || '',
      equipmentType: s.equipmentType || '',
      ...(s.changesFromPlan ? { changesFromPlan: s.changesFromPlan } : {}),
      ...(s.filedAt ? { filedAt: s.filedAt } : {}),
      ...(s.filedBy ? { filedBy: s.filedBy } : {}),
      ...(s.stockDeductions && s.stockDeductions.length ? { stockDeductions: s.stockDeductions } : {}),
      ...(s.cancelledBy ? { cancelledBy: s.cancelledBy, cancelledAt: s.cancelledAt || null, cancelReason: s.cancelReason || '' } : {}),
      ...(s.amendedAt ? { amendedAt: s.amendedAt } : {}),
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

// §1b Cancel an approved-but-never-sprayed sheet (releases its hold and unlinks
// its Annual Program rows). Manager-only, reason ≥ 3 chars (enforced server-
// side). Returns the cancelled sheet, or throws with the server's message.
export async function cancelSheet(sheetId, reason) {
  const { data, error } = await supabase.rpc('cancel_spray_sheet', { p_sheet_id: sheetId, p_reason: reason || '' })
  if (error) throw error
  if (data?.error) throw new Error(data.error)
  return rowToSheet(data.sheet)
}

// §3b The applicator signs off: files the Maryland record and moves stock off
// for good, in one server transaction. `patch` holds only the sign-off keys;
// `deductions` is [{product, amount, unit}] from sheetDeductions. Returns the
// filed sheet, or throws with the first missing-item message.
export async function fileSprayRecord(sheetId, patch, deductions) {
  const { data, error } = await supabase.rpc('file_spray_record', {
    p_sheet_id: sheetId, p_patch: patch || {}, p_deductions: deductions || [],
  })
  if (error) throw error
  if (data?.error) throw new Error(data.error)
  return rowToSheet(data.sheet)
}

// §4b Reopen a filed record for a correction: keeps the whole old row in
// history, returns its stock to hand, clears the sign-off and leaves the sheet
// approved. Director / superintendent / assistant only, reason ≥ 5 chars
// (enforced server-side). Returns the reopened sheet.
export async function reopenSheet(sheetId, reason) {
  const { data, error } = await supabase.rpc('reopen_spray_sheet', { p_sheet_id: sheetId, p_reason: reason || '' })
  if (error) throw error
  if (data?.error) throw new Error(data.error)
  return rowToSheet(data.sheet)
}

// The after-filing change history for a sheet (managers only, via RLS).
export async function fetchSprayHistory(sheetId) {
  const { data, error } = await supabase
    .from('spray_sheet_history')
    .select('*')
    .eq('sheet_id', sheetId)
    .order('changed_at', { ascending: false })
  if (error) throw error
  return (data || []).map((r) => ({
    id: r.id, sheetId: r.sheet_id, changedAt: r.changed_at,
    changedBy: r.changed_by, changedByName: r.changed_by_name, reason: r.reason, before: r.before,
  }))
}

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
