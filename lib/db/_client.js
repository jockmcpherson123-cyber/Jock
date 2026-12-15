// lib/db/_client.js — split out of the old single lib/db.js (behaviour unchanged).
import { createClient } from '@/lib/supabase/client'

// Lazy client — created on first use, not at import. This keeps pages that only
// *reference* this module (e.g. the public /tv board during static prerender)
// from constructing a Supabase client before env vars exist, while every
// `supabase.from(...)` call keeps working unchanged at runtime.
let _client = null

export const supabase = new Proxy({}, {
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
export async function fetchAllOrdered(table, orderCol, { ascending = false } = {}) {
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

export async function deleteById(table, id, label = 'record') {
  const { data, error } = await supabase.from(table).delete().eq('id', id).select()
  if (error) throw error
  if (!data || data.length === 0) {
    throw new Error(`Could not delete this ${label} — it may already be gone, or you may not have permission.`)
  }
  return data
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
export async function resilientWrite(run, row) {
  let res = await run(row)
  let guard = OPTIONAL_COLS.length
  while (res.error && badCol(res.error) && guard-- > 0) {
    row = stripCol(row, badCol(res.error))
    res = await run(row)
  }
  return res
}

export const numOrNull = (v) => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v))
