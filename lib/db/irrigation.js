// lib/db/irrigation.js — split out of the old single lib/db.js (behaviour unchanged).
import { deleteById, supabase } from './_client.js'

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

// Remove only the auto-imported (untouched) features — so a re-import refreshes
// them without wiping heads you placed or hand-edited (those become 'manual').
export async function clearImportedIrrigation() {
  const { error } = await supabase.from('irrigation_features').delete().eq('source', 'import')
  if (error) throw error
}
