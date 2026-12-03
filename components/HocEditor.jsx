'use client'

// Height-of-cut editor — one maintained list of surfaces + heights, stored in
// club settings (courseInfo.hocList). Shared by the Turf Performance section
// and the Weekly Report so editing in either place keeps both in sync.
import { useState, useEffect, useMemo } from 'react'

import { FOREST, FERN } from '@/lib/theme'
const MOWED_SURFACE = /green|collar|tee|approach|fairway|surround|rough/i
const mowRe = /mow|height|hoc|cut/i
const surfRank = (n) => { const i = ['green', 'collar', 'tee', 'approach', 'fairway', 'surround', 'rough'].findIndex((x) => String(n).toLowerCase().includes(x)); return i < 0 ? 99 : i }

// Standardize a height entry: trim, collapse spaces, and add a ″ mark when a
// bare number was typed with no unit. The number itself is never rewritten
// (0.400 stays 0.400), so no real value is changed.
function normHeight(h) {
  let s = String(h ?? '').trim().replace(/\s+/g, ' ')
  if (!s) return ''
  const hasUnit = /["'″]|\b(in|inch|inches|mm|cm)\b/i.test(s)
  if (!hasUnit && /\d/.test(s)) s += '″'
  return s
}

// Clean a surface/height list: trim names, standardize heights, drop fully
// blank rows, merge exact duplicate surface names (case-insensitive) when their
// heights agree or one is blank, and sort by surface order. Two rows for the
// same surface with DIFFERENT heights are both kept and flagged — nothing is
// silently dropped. Returns the tidied list plus a summary of the changes.
function tidyList(rows) {
  const out = []
  const byKey = new Map()
  const conflicts = new Set()
  let dropped = 0, merged = 0, reformatted = 0
  rows.forEach((r, i) => {
    const surface = String(r.surface ?? '').trim().replace(/\s+/g, ' ')
    const rawHeight = String(r.height ?? '').trim()
    const height = normHeight(rawHeight)
    if (height !== rawHeight) reformatted++
    if (!surface && !height) { dropped++; return }
    const key = surface.toLowerCase()
    if (key && byKey.has(key)) {
      const existing = out[byKey.get(key)]
      if (!existing.height && height) { existing.height = height; merged++ }
      else if (existing.height && height && existing.height !== height) { conflicts.add(surface); out.push({ id: r.id || `h${Date.now()}_${i}`, surface, height }) }
      else { merged++ } // same height, or incoming blank — fold into the existing row
    } else {
      const row = { id: r.id || `h${Date.now()}_${i}`, surface, height }
      out.push(row)
      if (key) byKey.set(key, out.length - 1)
    }
  })
  out.sort((a, b) => surfRank(a.surface) - surfRank(b.surface) || a.surface.localeCompare(b.surface))
  const changed = merged > 0 || dropped > 0 || reformatted > 0 || JSON.stringify(out.map((r) => [r.surface, r.height])) !== JSON.stringify(rows.map((r) => [String(r.surface ?? '').trim().replace(/\s+/g, ' '), String(r.height ?? '').trim()]))
  return { list: out, merged, dropped, reformatted, conflicts: [...conflicts], changed }
}

export default function HocEditor({ courseInfo = {}, areas = {}, practices = [], onSaveCourse, title = 'Height of cut — by surface', className = '' }) {
  const [rows, setRows] = useState(Array.isArray(courseInfo.hocList) ? courseInfo.hocList : [])
  // Re-sync if the stored list changes elsewhere (e.g. edited on the other screen).
  const extKey = JSON.stringify(courseInfo.hocList || [])
  useEffect(() => { setRows(Array.isArray(courseInfo.hocList) ? courseInfo.hocList : []) }, [extKey])

  const persist = (next) => { if (onSaveCourse) onSaveCourse({ hocList: next }) }
  const setRow = (id, patch) => setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  const addRow = (surface = '', height = '') => { const next = [...rows, { id: `h${Date.now()}`, surface, height }]; setRows(next); persist(next) }
  const removeRow = (id) => { const next = rows.filter((r) => r.id !== id); setRows(next); persist(next) }
  const persistNow = () => persist(rows)

  const allMowed = useMemo(() => Object.keys(areas || {}).filter((a) => MOWED_SURFACE.test(a)).sort((a, b) => surfRank(a) - surfRank(b) || a.localeCompare(b)), [areas])
  const hocByArea = useMemo(() => {
    const m = {}
    practices.forEach((p) => { if (mowRe.test(p.practice || '') && p.value != null && p.value !== '' && !m[p.area]) m[p.area] = `${p.value}${/["']|in|mm/i.test(String(p.unit)) ? p.unit : (p.unit ? ' ' + p.unit : '"')}` })
    return m
  }, [practices])
  const seed = () => { const next = allMowed.map((a, i) => ({ id: `h${Date.now()}_${i}`, surface: a, height: hocByArea[a] || '' })); setRows(next); persist(next) }

  // One-tap tidy: merge duplicates, standardize heights, drop blank rows. Shows
  // exactly what will change and only applies after you confirm.
  const tidy = useMemo(() => tidyList(rows), [rows])
  const runTidy = () => {
    const t = tidyList(rows)
    const parts = []
    if (t.merged) parts.push(`• Merge ${t.merged} duplicate surface${t.merged === 1 ? '' : 's'}`)
    if (t.dropped) parts.push(`• Remove ${t.dropped} empty row${t.dropped === 1 ? '' : 's'}`)
    if (t.reformatted) parts.push(`• Standardize ${t.reformatted} height${t.reformatted === 1 ? '' : 's'} (add the ″ mark)`)
    parts.push('• Sort surfaces (greens → rough)')
    let msg = `Tidy the height-of-cut list?\n\n${parts.join('\n')}\n\n${rows.length} row${rows.length === 1 ? '' : 's'} → ${t.list.length} row${t.list.length === 1 ? '' : 's'}.`
    if (t.conflicts.length) msg += `\n\n⚠ ${t.conflicts.join(', ')} ${t.conflicts.length === 1 ? 'has' : 'have'} two different heights — both were kept so nothing is lost. Please pick the right one afterwards.`
    if (typeof window !== 'undefined' && !window.confirm(msg)) return
    setRows(t.list); persist(t.list)
  }

  return (
    <div className={`rounded-2xl border border-slate-200 p-3 ${className}`}>
      <div className="flex items-center justify-between mb-1.5">
        <label className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400">{title}</label>
        <div className="flex gap-2">
          {rows.length === 0 && allMowed.length > 0 && <button onClick={seed} className="font-body text-[11px] font-bold" style={{ color: FERN }}>Add my surfaces</button>}
          {rows.length > 1 && tidy.changed && <button onClick={runTidy} className="font-body text-[11px] font-bold" style={{ color: FERN }}>Tidy up</button>}
          <button onClick={() => addRow()} className="font-body text-[12px] font-bold px-3 py-1.5 rounded-full text-white" style={{ backgroundColor: FOREST }}>+ Add surface</button>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="font-body text-[11px] text-slate-400">Add each mowed surface and its height of cut — e.g. Blue Greens · 0.105″.</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {rows.map((r) => (
            <div key={r.id} className="flex items-center gap-1.5">
              <input value={r.surface} onChange={(e) => setRow(r.id, { surface: e.target.value })} onBlur={persistNow} placeholder="Surface" className="flex-1 min-w-0 border border-slate-200 rounded-lg px-2.5 py-1.5 text-sm font-body" />
              <input value={r.height} onChange={(e) => setRow(r.id, { height: e.target.value })} onBlur={persistNow} placeholder="0.105″" className="w-20 border border-slate-200 rounded-lg px-2.5 py-1.5 text-sm font-body text-right" />
              <button onClick={() => removeRow(r.id)} className="text-slate-300 hover:text-red-500 shrink-0 px-1 font-bold" aria-label="Remove surface">×</button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
