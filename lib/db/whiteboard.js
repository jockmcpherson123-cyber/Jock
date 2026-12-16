// lib/db/whiteboard.js — split out of the old single lib/db.js (behaviour unchanged).
import { deleteById, resilientWrite, supabase } from './_client.js'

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
