// lib/db/playbook.js — split out of the old single lib/db.js (behaviour unchanged).
import { deleteById, supabase } from './_client.js'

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
