'use client'

// ════════════════════════════════════════════════════════════════════════
//  Chemical Library + Inventory.
//
//  The chemical/product library (product editor, AI label reader, liquid-fert
//  calculator, active-ingredient converter, documents library) and the whole
//  inventory screen (stock movement log, deliveries). Moved verbatim from
//  SprayApp.jsx — no markup, styling or behavior change.
// ════════════════════════════════════════════════════════════════════════

import { useState, useEffect, useRef, useMemo } from 'react'
import {
  AlertTriangle, Check, ChevronDown, ClipboardList, CloudUpload, Droplet, Gauge,
  Info, Loader2, Package, Plus, Search, Sparkles, Trash2, Truck, X,
} from 'lucide-react'
import { MICRONUTRIENTS, convertUnits, downloadCSV, fmtDate } from '@/lib/calc'
import { localDateISO } from '@/lib/dates'
import {
  FORMULATIONS, FORMULATION_LABEL, PRODUCT_TYPES, UNITS, effectiveFormulation, guessFormulation,
} from '@/lib/defaults'
import { parseAnalysis } from '@/lib/fert'
import { suppressionKind } from '@/lib/pgr'
import { modelForProduct } from '@/lib/pgrmodel'
import { duplicateCandidates } from '@/lib/products'
import {
  BASIS_OPTIONS, heldForProduct, normalizeUrl, ozToStockUnit, resolveArea, sheetDeductions, withSheetSetup,
} from '@/lib/sheetHelpers'
import { AMBER, FERN, FOREST, GOLD, INK_2, INK_3, RED } from '@/lib/theme'
import { typeColorOf } from '@/lib/typeColors'
import { SearchSelect } from '@/components/pickers'
import { FieldLabel, Select, SectionHeader } from '@/components/ui'

function LiquidFertCalculator({ draft, setDraft }) {
  const density = parseFloat(draft.density) || 0
  const nPct = parseFloat(draft.nPctCalc) || 0
  const pPct = parseFloat(draft.pPctCalc) || 0
  const kPct = parseFloat(draft.kPctCalc) || 0

  const nResult = Math.round(density * (nPct / 100) * 1000) / 1000
  const pResult = Math.round(density * (pPct / 100) * 1000) / 1000
  const kResult = Math.round(density * (kPct / 100) * 1000) / 1000

  useEffect(() => {
    if (density > 0) {
      setDraft((prev) => ({ ...prev, nPerGal: nResult, pPerGal: pResult, kPerGal: kResult }))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.density, draft.nPctCalc, draft.pPctCalc, draft.kPctCalc])

  return (
    <div className="space-y-3">
      <div>
        <FieldLabel>Density (lbs per gallon)</FieldLabel>
        <input type="number" inputMode="decimal" step="any" value={draft.density ?? ''} onChange={(e) => setDraft({ ...draft, density: e.target.value })} className="w-full border border-amber-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="e.g. 10.5 — check the label or SDS" />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <div>
          <FieldLabel>N % by weight</FieldLabel>
          <input type="number" inputMode="decimal" step="any" value={draft.nPctCalc ?? ''} onChange={(e) => setDraft({ ...draft, nPctCalc: e.target.value })} className="w-full border border-amber-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="e.g. 8" />
        </div>
        <div>
          <FieldLabel>P % by weight</FieldLabel>
          <input type="number" inputMode="decimal" step="any" value={draft.pPctCalc ?? ''} onChange={(e) => setDraft({ ...draft, pPctCalc: e.target.value })} className="w-full border border-amber-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="e.g. 2" />
        </div>
        <div>
          <FieldLabel>K % by weight</FieldLabel>
          <input type="number" inputMode="decimal" step="any" value={draft.kPctCalc ?? ''} onChange={(e) => setDraft({ ...draft, kPctCalc: e.target.value })} className="w-full border border-amber-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="e.g. 2" />
        </div>
      </div>

      {density > 0 && (nPct > 0 || pPct > 0 || kPct > 0) && (
        <div className="rounded-xl p-3 grid grid-cols-3 gap-2" style={{ backgroundColor: '#FEF3DD' }}>
          <div className="text-center">
            <p className="font-body text-[9px] font-bold uppercase text-amber-700">N lbs/gal</p>
            <p className="font-display text-lg font-bold text-amber-800">{nResult}</p>
          </div>
          <div className="text-center">
            <p className="font-body text-[9px] font-bold uppercase text-amber-700">P lbs/gal</p>
            <p className="font-display text-lg font-bold text-amber-800">{pResult}</p>
          </div>
          <div className="text-center">
            <p className="font-body text-[9px] font-bold uppercase text-amber-700">K lbs/gal</p>
            <p className="font-display text-lg font-bold text-amber-800">{kResult}</p>
          </div>
        </div>
      )}

      <p className="font-body text-[10px] text-amber-500">
        Formula: lbs/gal = density × (% ÷ 100). Both numbers are usually on the product label or Safety Data Sheet (SDS).
      </p>
    </div>
  )
}

// ── AI LABEL READER ───────────────────────────────────────────────────────
// Reads a pesticide/fertilizer label — from uploaded photos or just the product
// name — and fills in the grass-safety fields (plus signal word, active
// ingredient, REI). The user always reviews before it touches the form.
function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const s = String(reader.result || '')
      const comma = s.indexOf(',')
      resolve({ media_type: file.type || 'image/jpeg', data: comma >= 0 ? s.slice(comma + 1) : s })
    }
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

function AiLabelReader({ draft, setDraft, grassTypes = [] }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const [imgCount, setImgCount] = useState(0)
  const [images, setImages] = useState([])

  const onPick = async (e) => {
    const files = Array.from(e.target.files || []).slice(0, 4)
    setError('')
    try {
      const encoded = await Promise.all(files.map(fileToBase64))
      setImages(encoded)
      setImgCount(encoded.length)
    } catch {
      setError('Could not read those photos. Try again.')
    }
  }

  const analyze = async () => {
    setError('')
    setResult(null)
    if (!draft.name?.trim() && images.length === 0) {
      setError('Type the product name or add a label photo first.')
      return
    }
    setBusy(true)
    try {
      const res = await fetch('/api/analyze-label', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: draft.name || '', grassTypes, images }),
      })
      const json = await res.json()
      if (!res.ok) {
        setError(json.error || 'The AI could not read this. Enter details by hand.')
      } else if (!json.result?.found) {
        setError('The AI could not confidently identify this product. Add a clearer photo, or fill it in by hand.')
        setResult(json.result || null)
      } else {
        setResult(json.result)
      }
    } catch {
      setError('Could not reach the AI service. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  const [applying, setApplying] = useState(false)
  const apply = async () => {
    if (!result) return
    const r = result
    setApplying(true)
    setDraft((d) => {
      // Every safety field the AI provides is applied — OVERRIDING what's there —
      // and tagged "verify vs. label" so a human confirms it. Grasses-to-avoid
      // are replaced with the AI's list.
      const av = { ...(d.aiVerify || {}) }
      if (r.epaReg) av.epaReg = true
      if (r.moaGroup) av.moaGroup = true
      if (r.rei) av.rei = true
      const next = {
        ...d,
        avoidGrasses: Array.isArray(r.avoidGrasses) ? r.avoidGrasses : (d.avoidGrasses || []),
        activeIngredient: r.activeIngredient || d.activeIngredient || '',
        epaReg: r.epaReg || d.epaReg || '',
        moaGroup: r.moaGroup || d.moaGroup || '',
        signalWord: r.signalWord || d.signalWord || '',
        rei: r.rei || d.rei || '',
        phi: r.phi || d.phi || '',
        safetyNote: r.safetyNote || d.safetyNote || '',
      }
      // Rate ranges: override with the label's values, tagged for verification.
      ;['labelMinM', 'labelMaxM', 'labelMinA', 'labelMaxA'].forEach((f) => {
        const v = parseFloat(r[f])
        if (!isNaN(v)) { next[f] = v; av[f] = true }
      })
      next.aiVerify = av
      return next
    })
    // Find the official label + SDS links by web search, and fill any that are blank.
    try {
      const res = await fetch('/api/find-docs', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: r.productName || draft.name || '', manufacturer: draft.manufacturer || '' }),
      })
      const j = await res.json().catch(() => ({}))
      const docs = j.result || {}
      if (docs.labelUrl || docs.sdsUrl) {
        setDraft((d) => ({ ...d, labelUrl: d.labelUrl || docs.labelUrl || '', sdsUrl: d.sdsUrl || docs.sdsUrl || '' }))
      }
    } catch { /* no docs found is fine */ }
    setApplying(false)
    setResult(null)
    setImages([])
    setImgCount(0)
  }

  // Compare what the AI read on the label to what's already entered — the
  // "triple check". Only fields present on BOTH sides count; a difference is
  // flagged so a wrong entry (e.g. min 1 vs label 0.5) can't hide.
  const norm = (v) => String(v == null ? '' : v).trim().toLowerCase().replace(/\s+/g, ' ')
  const numEq = (a, b) => { const x = parseFloat(a), y = parseFloat(b); return !isNaN(x) && !isNaN(y) && Math.abs(x - y) < 1e-9 }
  const CHECK_FIELDS = [
    { f: 'activeIngredient', label: 'Active ingredient', kind: 'text' },
    { f: 'epaReg', label: 'EPA Reg. No.', kind: 'text' },
    { f: 'moaGroup', label: 'Group', kind: 'text' },
    { f: 'rei', label: 'REI', kind: 'text' },
    { f: 'labelMinM', label: 'Rate min /M', kind: 'num' },
    { f: 'labelMaxM', label: 'Rate max /M', kind: 'num' },
    { f: 'labelMinA', label: 'Rate min /A', kind: 'num' },
    { f: 'labelMaxA', label: 'Rate max /A', kind: 'num' },
  ]
  const labelChecks = result && result.found ? CHECK_FIELDS.map(({ f, label, kind }) => {
    const labelVal = result[f]
    const mine = draft[f]
    const hasLabel = labelVal != null && String(labelVal).trim() !== '' && !(kind === 'num' && isNaN(parseFloat(labelVal)))
    const hasMine = mine != null && String(mine).trim() !== ''
    if (!hasLabel) return { f, label, status: 'nolabel' }
    if (!hasMine) return { f, label, status: 'blank', labelVal }
    const same = kind === 'num' ? numEq(mine, labelVal) : norm(mine).includes(norm(labelVal)) || norm(labelVal).includes(norm(mine))
    return { f, label, status: same ? 'match' : 'differ', labelVal, mine }
  }) : []
  const differs = labelChecks.filter((c) => c.status === 'differ')
  const blanks = labelChecks.filter((c) => c.status === 'blank')
  const matches = labelChecks.filter((c) => c.status === 'match')
  const useLabelValue = (f, val) => setDraft((d) => {
    const av = { ...(d.aiVerify || {}) }
    delete av[f] // adopting the label value = verified
    const isNum = ['labelMinM', 'labelMaxM', 'labelMinA', 'labelMaxA'].includes(f)
    return { ...d, [f]: isNum ? parseFloat(val) : val, aiVerify: av }
  })

  return (
    <div className="rounded-xl p-3 border" style={{ backgroundColor: '#F5F3FF', borderColor: '#DDD6FE' }}>
      <div className="flex items-center gap-1.5 mb-1">
        <Sparkles size={14} style={{ color: '#7C3AED' }} />
        <p className="font-body text-[11px] font-bold uppercase tracking-wide" style={{ color: '#7C3AED' }}>Read the label with AI</p>
      </div>
      <p className="font-body text-[10px] text-slate-500 mb-2">
        Snap a photo of the product label (or just use the name above). The AI fills in grass-safety, signal word, re-entry, EPA reg #, resistance group and rate range, finds the official <b>label &amp; SDS links</b>, and <b>checks what you’ve already entered</b>, flagging anything that doesn’t match. <b>Always double-check against the physical label before you spray.</b>
      </p>
      <div className="flex flex-wrap gap-2">
        <label className="font-body text-xs font-semibold px-3 py-1.5 rounded-full border cursor-pointer flex items-center gap-1.5" style={{ backgroundColor: 'white', color: '#7C3AED', borderColor: '#DDD6FE' }}>
          <CloudUpload size={13} /> {imgCount > 0 ? `${imgCount} photo${imgCount > 1 ? 's' : ''} ready` : 'Add label photo'}
          <input type="file" accept="image/*" multiple onChange={onPick} className="hidden" />
        </label>
        <button type="button" onClick={analyze} disabled={busy} className="font-body text-xs font-bold px-3.5 py-1.5 rounded-full text-white flex items-center gap-1.5 disabled:opacity-60" style={{ backgroundColor: '#7C3AED' }}>
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
          {busy ? 'Reading…' : (imgCount > 0 ? 'Read the photo' : 'Look up by name')}
        </button>
      </div>

      {error && <p className="font-body text-[11px] mt-2 font-semibold" style={{ color: '#DC2626' }}>{error}</p>}

      {result && result.found && (
        <div className="mt-3 bg-white rounded-xl p-3 border" style={{ borderColor: '#DDD6FE' }}>
          <p className="font-body text-[11px] font-bold text-slate-700 mb-2">Here's what the AI read — review, then apply:</p>
          <div className="space-y-1.5 font-body text-[11px] text-slate-600">
            {result.activeIngredient ? <div><b>Active ingredient:</b> {result.activeIngredient}</div> : null}
            {result.epaReg ? <div><b>EPA Reg. No.:</b> {result.epaReg} <span className="text-slate-400">(required on state records — verify vs. label)</span></div> : null}
            {result.moaGroup ? <div><b>Group:</b> {result.moaGroup}</div> : null}
            {result.signalWord ? <div><b>Signal word:</b> {result.signalWord}</div> : null}
            {result.rei ? <div><b>Re-entry (REI):</b> {result.rei}</div> : null}
            <div>
              <b>Avoid on:</b>{' '}
              {Array.isArray(result.avoidGrasses) && result.avoidGrasses.length
                ? result.avoidGrasses.join(', ')
                : <span className="text-slate-400">no grass risk flagged</span>}
            </div>
            {result.safetyNote ? <div className="text-amber-700"><b>Note:</b> {result.safetyNote}</div> : null}
            <div className="text-[10px] text-slate-400">AI confidence: {result.confidence || 'unknown'}</div>
          </div>

          {/* Triple-check: label vs. what's already entered */}
          {(differs.length > 0 || blanks.length > 0 || matches.length > 0) && (
            <div className="mt-3 pt-3" style={{ borderTop: '1px solid #EEE' }}>
              <p className="font-body text-[11px] font-bold text-slate-700 mb-1.5">Label check — AI vs. what you entered</p>
              {differs.length > 0 ? (
                <div className="space-y-1.5">
                  {differs.map((c) => (
                    <div key={c.f} className="rounded-lg px-2.5 py-2" style={{ backgroundColor: '#FDECEA', border: '1px solid #F5C6CB' }}>
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <AlertTriangle size={12} style={{ color: '#C0392B' }} />
                        <span className="font-body text-[11px] font-bold" style={{ color: '#98271B' }}>{c.label} doesn’t match</span>
                      </div>
                      <p className="font-body text-[11px] text-slate-600">You have <b>{String(c.mine)}</b> · label says <b>{String(c.labelVal)}</b></p>
                      <button type="button" onClick={() => useLabelValue(c.f, c.labelVal)} className="mt-1 font-body text-[10.5px] font-bold px-2.5 py-1 rounded-full" style={{ backgroundColor: '#C0392B', color: 'white' }}>Use label value ({String(c.labelVal)})</button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="font-body text-[11px] font-semibold mb-1" style={{ color: '#2E7D46' }}>✓ Everything you entered matches the label.</p>
              )}
              {blanks.length > 0 && (
                <p className="font-body text-[10.5px] text-slate-500 mt-1.5">Label also has, and you’ve left blank: {blanks.map((c) => c.label).join(', ')}. Use “Apply to form” to fill them.</p>
              )}
              {matches.length > 0 && differs.length > 0 && (
                <p className="font-body text-[10.5px] mt-1.5" style={{ color: '#2E7D46' }}>✓ Matches: {matches.map((c) => c.label).join(', ')}</p>
              )}
            </div>
          )}

          <div className="flex gap-2 mt-3">
            <button type="button" onClick={() => setResult(null)} disabled={applying} className="flex-1 py-2 rounded-lg text-[11px] font-semibold font-body text-slate-500 border border-slate-200 disabled:opacity-50">Discard</button>
            <button type="button" onClick={apply} disabled={applying} className="flex-1 py-2 rounded-lg text-[11px] font-bold font-body text-white flex items-center justify-center gap-1.5 disabled:opacity-60" style={{ backgroundColor: '#7C3AED' }}>
              {applying ? <><Loader2 size={12} className="animate-spin" /> Applying &amp; finding docs…</> : 'Apply to form'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ── LABELS & SDS ──────────────────────────────────────────────────────────
// Make sure a pasted link has a scheme so it opens as an external site rather
// than a path inside our app.

export function DocumentsLibrary({ products, manage, onSaveProduct }) {
  const [q, setQ] = useState('')
  const [missingOnly, setMissingOnly] = useState(false)
  // Local copy of the links so managers can type without a save round-trip per keystroke.
  const [edits, setEdits] = useState({})

  const valOf = (p, field) => (edits[p.name]?.[field] ?? p[field] ?? '')
  const setField = (name, field, v) => setEdits((e) => ({ ...e, [name]: { ...e[name], [field]: v } }))
  const commit = (p, field) => {
    const next = normalizeUrl(valOf(p, field))
    if (next === (p[field] || '')) return
    onSaveProduct?.({ ...p, [field]: next })
  }

  const withDocs = products.filter((p) => p.labelUrl || p.sdsUrl).length
  const filtered = products
    .filter((p) => p.name.toLowerCase().includes(q.toLowerCase()))
    .filter((p) => (missingOnly ? !(p.labelUrl && p.sdsUrl) : true))
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base', numeric: true }))

  return (
    <div className="pt-6 pb-10">
      <SectionHeader title="Labels & SDS" subtitle="Every product's label and Safety Data Sheet, one tap away" noMargin />

      <div className="bg-white rounded-2xl border border-black/5 p-4 mt-4 mb-4 shadow-sm flex items-center gap-3">
        <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: '#EFF6FF' }}>
          <ClipboardList size={18} style={{ color: '#2563EB' }} />
        </div>
        <div className="min-w-0">
          <p className="font-body text-sm font-bold text-slate-800">{withDocs} of {products.length} products have documents</p>
          <p className="font-body text-[11px] text-slate-400">{manage ? 'Paste a label or SDS link on any product below — it saves as you go.' : 'Tap a document to open it. Ask a manager to add any that are missing.'}</p>
        </div>
      </div>

      <div className="flex gap-2 mb-4">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products…" className="flex-1 border border-slate-200 rounded-full px-4 py-2 text-sm font-body bg-white" />
        <button onClick={() => setMissingOnly(!missingOnly)} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full whitespace-nowrap transition" style={missingOnly ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>
          Missing only
        </button>
      </div>

      <div className="space-y-2">
        {filtered.map((p) => (
          <div key={p.name} className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
            <div className="flex items-center gap-2 mb-2">
              <p className="font-body font-semibold text-sm text-slate-900 truncate">{p.name}</p>
              <span className="font-body text-[9px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wide shrink-0" style={(() => { const c = typeColorOf(p.type); return c ? { backgroundColor: c.bg, color: c.text } : { backgroundColor: '#F0F6F2', color: FERN } })()}>{p.type}</span>
            </div>
            {manage ? (
              <div className="grid sm:grid-cols-2 gap-3">
                {[['labelUrl', 'Label link'], ['sdsUrl', 'SDS link']].map(([field, label]) => (
                  <div key={field}>
                    <div className="flex items-center justify-between mb-1">
                      <FieldLabel noMargin>{label}</FieldLabel>
                      {p[field] && <a href={normalizeUrl(p[field])} target="_blank" rel="noopener noreferrer" className="font-body text-[11px] font-bold" style={{ color: '#2563EB' }}>Open ↗</a>}
                    </div>
                    <input value={valOf(p, field)} onChange={(e) => setField(p.name, field, e.target.value)} onBlur={() => commit(p, field)} placeholder="https://…" inputMode="url" className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-body bg-white" />
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex gap-2">
                {[['labelUrl', 'Label'], ['sdsUrl', 'SDS']].map(([field, label]) => (
                  p[field] ? (
                    <a key={field} href={normalizeUrl(p[field])} target="_blank" rel="noopener noreferrer" className="flex-1 text-center font-body text-xs font-bold px-3 py-2.5 rounded-xl text-white" style={{ backgroundColor: '#2563EB' }}>Open {label} ↗</a>
                  ) : (
                    <span key={field} className="flex-1 text-center font-body text-xs font-semibold px-3 py-2.5 rounded-xl text-slate-400 bg-slate-50">No {label} yet</span>
                  )
                ))}
              </div>
            )}
          </div>
        ))}
        {filtered.length === 0 && (
          <div className="bg-white rounded-2xl border border-black/5 p-8 text-center text-slate-400 font-body text-sm">No products match.</div>
        )}
      </div>
    </div>
  )
}

// ── CHEMICAL LIBRARY ──────────────────────────────────────────────────────
// Chemical hub — the products library, their Labels & SDS, and inventory all in
// one place, switched by a side menu (vertical rail on wide screens, a scrolling
// tab row on iPad/phone) so they're not three separate top-nav items.
const CHEM_SECTIONS = [
  { key: 'library', label: 'Chemical Library', icon: Droplet },
  { key: 'documents', label: 'Labels & SDS', icon: Info },
  { key: 'inventory', label: 'Inventory', icon: Package },
]
export function ChemicalHub({ products, grassTypes, deliveries, manage, onSaveProduct, onDeleteProduct, onMergeProducts, onImport, onAddDelivery, areas = {}, sheets = [], stockDeliveries = [], stockAdjustments = [], invCounts = [], onReceive, onDeleteStockDelivery, onAdjust }) {
  const [section, setSection] = useState('library')
  return (
    <div className="md:flex md:gap-6">
      <div className="md:hidden flex gap-2 pt-6 overflow-x-auto pb-1">
        {CHEM_SECTIONS.map((s) => (
          <button key={s.key} onClick={() => setSection(s.key)} className="font-body text-xs font-bold px-3.5 py-2 rounded-full whitespace-nowrap transition" style={section === s.key ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>{s.label}</button>
        ))}
      </div>
      <aside className="hidden md:block w-52 shrink-0 pt-6">
        <div className="bg-white rounded-2xl border border-black/5 p-2 shadow-sm sticky top-4">
          <nav className="space-y-1">
            {CHEM_SECTIONS.map((s) => {
              const on = s.key === section
              const Icon = s.icon
              return (
                <button key={s.key} onClick={() => setSection(s.key)} className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-body text-sm font-semibold transition text-left" style={on ? { backgroundColor: FOREST, color: 'white' } : { color: '#4B5563' }}>
                  <Icon size={16} style={{ color: on ? GOLD : '#94A3B8' }} /> {s.label}
                </button>
              )
            })}
          </nav>
        </div>
      </aside>
      <div className="flex-1 min-w-0">
        {section === 'library' && <ChemicalLibrary products={products} grassTypes={grassTypes} onSaveProduct={onSaveProduct} onDeleteProduct={onDeleteProduct} onMergeProducts={onMergeProducts} onImport={onImport} areas={areas} />}
        {section === 'documents' && <DocumentsLibrary products={products} manage={manage} onSaveProduct={manage ? onSaveProduct : undefined} />}
        {section === 'inventory' && <Inventory products={products} deliveries={deliveries} onAddDelivery={onAddDelivery} manage={manage} sheets={sheets} stockDeliveries={stockDeliveries} stockAdjustments={stockAdjustments} invCounts={invCounts} onReceive={onReceive} onDeleteStockDelivery={onDeleteStockDelivery} onAdjust={onAdjust} areas={areas} />}
      </div>
    </div>
  )
}

// ── ACTIVE-INGREDIENT EQUIVALENT CONVERTER ────────────────────────────────
// Same active, different formulation/%? Match the ACTIVE INGREDIENT per area.
// Dry products are dosed by WEIGHT (a.i. = weight × %); liquids by VOLUME
// (a.i. = volume × lb a.i./gal). We convert both sides to pounds of active,
// then back out the substitute's rate — and show every step of the math.
const CONV_WEIGHT = { oz: 1 / 16, lb: 1, g: 1 / 453.59237, kg: 2.2046226 }        // → lb
const CONV_VOLUME = { 'fl oz': 1 / 128, gal: 1, qt: 0.25, pt: 0.125, L: 0.26417205, mL: 0.00026417205 } // → gal
const convMeasure = (u) => (u in CONV_VOLUME ? 'vol' : 'weight')
const convUnits = ['oz', 'lb', 'fl oz', 'gal', 'qt', 'pt', 'g', 'kg', 'L', 'mL']
const round3 = (n) => (!isFinite(n) ? null : Math.round(n * 1000) / 1000)
const normAi = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '')
// Liquid formulations are dosed by VOLUME (fl oz, lb a.i./gal); everything else
// by WEIGHT. Lets the converter open liquids on the right path instead of % oz.
const LIQUID_FORMS = new Set(['flowable', 'soluble', 'ec', 'fertilizer', 'adjuvant', 'conditioner'])
const isLiquidProd = (p) => !!p && (p.fertForm === 'liquid' || Number(p.aiLbGal) > 0 || LIQUID_FORMS.has(effectiveFormulation(p)) || (p.unit in CONV_VOLUME))

function ActiveConverter({ products = [], onClose }) {
  const list = [...products].sort((a, b) => String(a.name).localeCompare(String(b.name)))
  const [fromName, setFromName] = useState('')
  const [toName, setToName] = useState('')
  const [amount, setAmount] = useState('')
  const [fromUnit, setFromUnit] = useState('oz')
  const [toUnit, setToUnit] = useState('fl oz')
  const [fromPct, setFromPct] = useState('')
  const [fromLbGal, setFromLbGal] = useState('')
  const [toPct, setToPct] = useState('')
  const [toLbGal, setToLbGal] = useState('')

  const fromProd = list.find((p) => p.name === fromName)
  const toProd = list.find((p) => p.name === toName)
  const pick = (which, name) => {
    const p = list.find((x) => x.name === name)
    const liquid = isLiquidProd(p)
    // Liquids default to fl oz + lb a.i./gal (prefilled from the library); dry
    // products keep their weight unit + % active.
    const unit = liquid ? 'fl oz' : (p?.unit && convMeasure(p.unit) === 'weight' ? p.unit : 'oz')
    if (which === 'from') {
      setFromName(name); setFromUnit(unit)
      setFromPct(liquid ? '' : (p?.activePct ?? '')); setFromLbGal(liquid ? (p?.aiLbGal ?? '') : '')
    } else {
      setToName(name); setToUnit(unit)
      setToPct(liquid ? '' : (p?.activePct ?? '')); setToLbGal(liquid ? (p?.aiLbGal ?? '') : '')
    }
  }

  const fromMeas = convMeasure(fromUnit)
  const toMeas = convMeasure(toUnit)
  const amt = parseFloat(amount)
  const fPct = parseFloat(fromPct), fGal = parseFloat(fromLbGal)
  const tPct = parseFloat(toPct), tGal = parseFloat(toLbGal)

  // Need the right strength for each side's measure.
  const fromReady = !isNaN(amt) && (fromMeas === 'weight' ? !isNaN(fPct) && fPct > 0 : !isNaN(fGal) && fGal > 0)
  const toReady = toMeas === 'weight' ? !isNaN(tPct) && tPct > 0 : !isNaN(tGal) && tGal > 0

  let aiLb = null, toAmt = null
  const steps = []
  if (fromReady) {
    if (fromMeas === 'weight') {
      const lb = amt * CONV_WEIGHT[fromUnit]
      aiLb = lb * (fPct / 100)
      steps.push(`Active in your rate: ${amt} ${fromUnit}${fromUnit !== 'lb' ? ` = ${round3(lb)} lb` : ''} × ${fPct}% = ${round3(aiLb)} lb active`)
    } else {
      const gal = amt * CONV_VOLUME[fromUnit]
      aiLb = gal * fGal
      steps.push(`Active in your rate: ${amt} ${fromUnit}${fromUnit !== 'gal' ? ` = ${round3(gal)} gal` : ''} × ${fGal} lb a.i./gal = ${round3(aiLb)} lb active`)
    }
  }
  if (aiLb != null && toReady) {
    if (toMeas === 'weight') {
      const lb = aiLb / (tPct / 100)
      toAmt = lb / CONV_WEIGHT[toUnit]
      steps.push(`Same active in the substitute: ${round3(aiLb)} lb ÷ ${tPct}% = ${round3(lb)} lb product${toUnit !== 'lb' ? ` = ${round3(toAmt)} ${toUnit}` : ''}`)
    } else {
      const gal = aiLb / tGal
      toAmt = gal / CONV_VOLUME[toUnit]
      steps.push(`Same active in the substitute: ${round3(aiLb)} lb ÷ ${tGal} lb a.i./gal = ${round3(gal)} gal${toUnit !== 'gal' ? ` = ${round3(toAmt)} ${toUnit}` : ''}`)
    }
  }

  const diffActive = fromProd?.activeIngredient && toProd?.activeIngredient && normAi(fromProd.activeIngredient) !== normAi(toProd.activeIngredient)

  const strengthField = (meas, pct, setPct, lbGal, setLbGal) => meas === 'weight' ? (
    <div><FieldLabel>% active (by weight)</FieldLabel><input type="number" inputMode="decimal" step="any" value={pct} onChange={(e) => setPct(e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-body bg-white" placeholder="e.g. 40" /></div>
  ) : (
    <div><FieldLabel>lb active / gallon</FieldLabel><input type="number" inputMode="decimal" step="any" value={lbGal} onChange={(e) => setLbGal(e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-body bg-white" placeholder="from label, e.g. 2" /></div>
  )

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-3 sm:p-4" style={{ backgroundColor: 'rgba(26,26,22,0.5)' }} onClick={onClose}>
      <div className="bg-white rounded-2xl w-full sm:max-w-lg shadow-2xl max-h-[92vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid #EEF0EC' }}>
          <p className="font-display text-base font-bold flex items-center gap-1.5" style={{ color: FOREST }}><Gauge size={16} style={{ color: FERN }} /> Active-Ingredient Converter</p>
          <button onClick={onClose} className="text-slate-400"><X size={18} /></button>
        </div>
        <div className="p-4 overflow-y-auto space-y-3">
          <p className="font-body text-[12px] text-slate-500">Ran out of one product and switching to another with the <b>same active ingredient</b>? Match the active, not the ounces. Pick both and enter the rate you normally run.</p>

          {/* FROM */}
          <div className="rounded-xl p-3" style={{ backgroundColor: '#F1F7F2' }}>
            <p className="font-body text-[11px] font-bold uppercase tracking-wide mb-2" style={{ color: FERN }}>What you normally use</p>
            <FieldLabel>Product</FieldLabel>
            <select value={fromName} onChange={(e) => pick('from', e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-body bg-white mb-2">
              <option value="">Select…</option>
              {list.map((p) => <option key={p.name} value={p.name}>{p.name}{p.activeIngredient ? ` — ${p.activeIngredient}` : ''}</option>)}
            </select>
            <div className="grid grid-cols-2 gap-2 mb-2">
              <div><FieldLabel>Rate</FieldLabel><input type="number" inputMode="decimal" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-body bg-white" placeholder="e.g. 10" /></div>
              <div><FieldLabel>Unit</FieldLabel><select value={fromUnit} onChange={(e) => setFromUnit(e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-body bg-white">{convUnits.map((u) => <option key={u} value={u}>{u}</option>)}</select></div>
            </div>
            {strengthField(fromMeas, fromPct, setFromPct, fromLbGal, setFromLbGal)}
          </div>

          {/* TO */}
          <div className="rounded-xl p-3" style={{ backgroundColor: '#EFF6FF' }}>
            <p className="font-body text-[11px] font-bold uppercase tracking-wide mb-2" style={{ color: '#2563EB' }}>What you're switching to</p>
            <FieldLabel>Product</FieldLabel>
            <select value={toName} onChange={(e) => pick('to', e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-body bg-white mb-2">
              <option value="">Select…</option>
              {list.map((p) => <option key={p.name} value={p.name}>{p.name}{p.activeIngredient ? ` — ${p.activeIngredient}` : ''}</option>)}
            </select>
            <div className="grid grid-cols-2 gap-2 mb-2">
              <div><FieldLabel>Give me the rate in</FieldLabel><select value={toUnit} onChange={(e) => setToUnit(e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-body bg-white">{convUnits.map((u) => <option key={u} value={u}>{u}</option>)}</select></div>
              <div>{strengthField(toMeas, toPct, setToPct, toLbGal, setToLbGal)}</div>
            </div>
          </div>

          {diffActive && (
            <div className="rounded-lg px-3 py-2 font-body text-[11.5px] flex items-start gap-1.5" style={{ backgroundColor: '#FDECEA', color: '#98271B', border: '1px solid #F5C6CB' }}>
              <AlertTriangle size={13} className="shrink-0 mt-0.5" /><span>These two have <b>different active ingredients</b> ({fromProd.activeIngredient} vs {toProd.activeIngredient}). Matching the active only makes sense for the <b>same</b> active — double-check you picked the right substitute.</span>
            </div>
          )}

          {/* RESULT + MATH */}
          {toAmt != null ? (
            <div className="rounded-xl p-4 text-white" style={{ backgroundColor: FOREST }}>
              <p className="font-body text-[11px] uppercase tracking-wide opacity-70">Use this much {toProd?.name || 'substitute'}</p>
              <p className="font-display text-3xl font-bold mt-0.5">{round3(toAmt)} {toUnit}</p>
              <p className="font-body text-[11px] opacity-70 mt-0.5">per the same area you were applying ({round3(aiLb)} lb active either way)</p>
              <div className="mt-3 pt-3 space-y-1.5" style={{ borderTop: '1px solid rgba(255,255,255,0.15)' }}>
                <p className="font-body text-[10px] font-bold uppercase tracking-wide opacity-70">The math</p>
                {steps.map((s, i) => <p key={i} className="font-body text-[12px] leading-snug opacity-95">{i + 1}. {s}</p>)}
              </div>
            </div>
          ) : (
            <p className="font-body text-[12px] text-slate-400 text-center py-2">
              {(!fromReady) ? 'Pick your product, rate, and its strength.' : (!toReady) ? 'Enter the substitute’s strength (% for dry, lb a.i./gal for liquid).' : 'Fill in both sides to see the equivalent rate.'}
            </p>
          )}

          <p className="font-body text-[10.5px] text-slate-400">Dry products are measured by <b>weight</b> and use <b>% active</b>; liquids are measured by <b>volume</b> and use <b>lb active per gallon</b> (printed on the label, e.g. Dimension 2EW = 2). Annual limits are per active ingredient — a switch still counts toward the same cap. Verify against the label before you spray.</p>
        </div>
      </div>
    </div>
  )
}

// Common commodity-fertilizer guaranteed analyses, for the one-tap "Seed
// common analyses" loader. N-P-K are the bag grade (N-P2O5-K2O), micros are %
// by weight from the standard label. Only well-known, non-proprietary granular/
// soluble products are here — proprietary blends (Emerald Isle, Hydra, Sea 3…)
// must be entered by hand from their own labels. Each entry fills only blank
// fields, never overwriting a value already set.
const NUTRIENT_SEED = [
  { m: ['46-0-0 urea prill', 'uflexx 46-0-0', '46-0-0 urea', '46-0-0'], n: 46 },
  { m: ['21-0-0 as - spray grade', '21-0-0 as', '21-0-0 ammonium sulfate', '21-0-0'], n: 21, s: 24 }, // ammonium sulfate
  { m: ['greens grade 0-0-48', '0-0-48', '0-0-47'], k: 48, s: 17 }, // SOP (sulfate of potash)
  { m: ['epsom salt', 'magnesium sulfate'], mg: 9.8, s: 13 },
  { m: ['peletized gypsum mini', 'pelletized gypsum', 'gypsum'], ca: 22, s: 17 },
  { m: ['mkp 0-52-34', '0-52-34', 'mkp', 'monopotassium phosphate'], p: 52, k: 34 },
  { m: ['contec dg 7-14-14'], n: 7, p: 14, k: 14 },
  { m: ['protein plus 14-2-6'], n: 14, p: 2, k: 6 },
  { m: ['myco-replenish 3-3-3', 'replenish 3-3-3 gg', 'replenish 3-3-3'], n: 3, p: 3, k: 3 },
  { m: ['replenish 8-2-2 sg', 'replenish 8-2-2'], n: 8, p: 2, k: 2 },
  { m: ['renovate plus 1-0-1'], n: 1, p: 0, k: 1 },
  { m: ['kick soil conditioner 0-1-2', 'kick soil conditioner'], p: 1, k: 2 },
  { m: ['hydra-kace 0-0-29'], k: 29 },
  { m: ['sweet heat 0-0-2'], k: 2 },
  { m: ['k-cal plus 0-0-24'], k: 24 },
]
const SEED_MICRO_KEYS = ['ca', 'mg', 's', 'b', 'cu', 'fe', 'mn', 'mo', 'si', 'zn']

function ChemicalLibrary({ products, grassTypes = [], onSaveProduct, onDeleteProduct, onMergeProducts, onImport, areas = {} }) {
  const areaNames = Object.keys(areas || {})
  const dupePairs = useMemo(() => duplicateCandidates(products), [products])
  const [mergeBusy, setMergeBusy] = useState('')
  const runMerge = async (keep, drop) => {
    if (!onMergeProducts || mergeBusy) return
    if (!window.confirm(`Merge “${drop}” into “${keep}”?\n\nAll spray sheets, fert sheets and planned applications that use “${drop}” will be repointed to “${keep}”, then “${drop}” is removed. This can’t be undone.`)) return
    setMergeBusy(drop)
    try { await onMergeProducts(keep, drop) } catch (e) { console.error(e); window.alert(`Could not merge: ${e.message || e}`) } finally { setMergeBusy('') }
  }
  const [editing, setEditing] = useState(null)
  const [draft, setDraft] = useState(null)
  const [filter, setFilter] = useState('All')
  const [search, setSearch] = useState('')
  const [importPreview, setImportPreview] = useState(null) // { products, columns, count, error, fileName }
  const [importing, setImporting] = useState(false)
  const [aiBusy, setAiBusy] = useState(false)
  const [seedBusy, setSeedBusy] = useState(false)
  const [seedResult, setSeedResult] = useState(null)
  const [toolsMenu, setToolsMenu] = useState(false)

  // One-tap seed of common commodity-fertilizer analyses. Fills only blank
  // fields (never overwrites), matching products by name. Reports what it set
  // and which fertilizers still need their analysis entered by hand.
  const seedAnalyses = async () => {
    if (seedBusy) return
    const norm = (s) => String(s || '').trim().toLowerCase()
    const seeded = [], skippedExisting = []
    setSeedBusy(true)
    try {
      for (const p of products) {
        const nm = norm(p.name)
        const seed = NUTRIENT_SEED.find((s) => s.m.some((a) => nm === a || nm.startsWith(a) || nm.includes(a)))
        if (!seed) continue
        const patch = {}
        // N-P-K grade — only when currently blank/zero.
        ;['n', 'p', 'k'].forEach((key) => { if (seed[key] != null && !(Number(p[key]) > 0)) patch[key] = seed[key] })
        // Micros into guar — only keys currently blank.
        const guar = { ...(p.guar || {}) }
        let guarChanged = false
        SEED_MICRO_KEYS.forEach((key) => { if (seed[key] != null && !(Number(guar[key]) > 0)) { guar[key] = seed[key]; guarChanged = true } })
        if (guarChanged) patch.guar = guar
        if (Object.keys(patch).length === 0) { skippedExisting.push(p.name); continue }
        try { await onSaveProduct({ ...p, ...patch }); seeded.push(p.name) } catch (e) { console.error(e) }
      }
      // Fertilizers still lacking any analysis — flag for manual entry.
      const needs = products.filter((p) => {
        const isFert = p.type === 'Fertilizer' || /\d+-\d+-\d+/.test(p.name || '')
        if (!isFert) return false
        const hasNPK = Number(p.n) > 0 || Number(p.p) > 0 || Number(p.k) > 0 || Number(p.nPerGal) > 0 || Number(p.pPerGal) > 0 || Number(p.kPerGal) > 0
        const hasMicro = p.guar && SEED_MICRO_KEYS.some((k) => Number(p.guar[k]) > 0)
        return !hasNPK && !hasMicro && !seeded.includes(p.name)
      }).map((p) => p.name)
      setSeedResult({ seeded, skippedExisting, needs })
    } catch (e) { console.error(e) }
    setSeedBusy(false)
  }
  const [aiReview, setAiReview] = useState(null) // { items:[{product,fills,confidence,include}], error }
  const [aiApplying, setAiApplying] = useState(false)
  const [oneAiBusy, setOneAiBusy] = useState(false)
  const [oneAiMsg, setOneAiMsg] = useState(null) // { text, tone: 'ok'|'warn'|'err' }
  const [convOpen, setConvOpen] = useState(false)
  const fileRef = useRef(null)
  const editRef = useRef(null)

  // ── AI library fill ──────────────────────────────────────────────────────
  // Ask the AI for each product's label facts, then keep only values for fields
  // the user has left BLANK (never overwrite hand-entered data). EPA reg # and
  // rate ranges are tagged "verify" because those are the ones to eyeball.
  const AI_BLANK = (v) => v == null || v === ''
  const AI_NUM = (s) => { const n = parseFloat(s); return isNaN(n) ? null : n }
  const AI_LABELS = { activeIngredient: 'Active ingredient', activePct: 'Active %', manufacturer: 'Manufacturer', company: 'Company', formulation: 'Formulation', signalWord: 'Signal word', rei: 'REI', moaGroup: 'Group', epaReg: 'EPA Reg #', labelMinM: 'Min oz/M', labelMaxM: 'Max oz/M', labelMinA: 'Min oz/A', labelMaxA: 'Max oz/A', sprayInterval: 'Interval (days)' }
  // The safety-critical fields: when the AI fills one of these, we tag it
  // "verify vs. label" until a human confirms it against the physical jug.
  const AI_VERIFY_FIELDS = ['epaReg', 'labelMinM', 'labelMaxM', 'labelMinA', 'labelMaxA', 'rei', 'moaGroup', 'sprayInterval']

  const runAiEnrich = async () => {
    setAiBusy(true); setAiReview(null)
    try {
      const r = await fetch('/api/enrich-products', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ products: products.map((p) => ({ name: p.name, type: p.type, labelUrl: p.labelUrl || '', sdsUrl: p.sdsUrl || '', epaReg: p.epaReg || '' })) }) })
      const d = await r.json().catch(() => null)
      if (!r.ok) { setAiReview({ error: d?.error || `Server error ${r.status}` }); setAiBusy(false); return }
      const byName = {}
      ;(d.results || []).forEach((res) => { byName[String(res.name || '').toLowerCase()] = res })
      const items = []
      products.forEach((p) => {
        const res = byName[String(p.name).toLowerCase()]
        if (!res || !res.found) return
        const fills = {}
        const strFields = ['activeIngredient', 'manufacturer', 'formulation', 'signalWord', 'rei', 'moaGroup']
        strFields.forEach((f) => { if (!AI_BLANK(res[f]) && AI_BLANK(p[f])) fills[f] = { value: res[f] } })
        if (!AI_BLANK(res.manufacturer) && AI_BLANK(p.company)) fills.company = { value: res.manufacturer }
        if (!AI_BLANK(res.epaReg) && AI_BLANK(p.epaReg)) fills.epaReg = { value: res.epaReg, verify: true }
        if (AI_NUM(res.activePct) != null && AI_BLANK(p.activePct)) fills.activePct = { value: AI_NUM(res.activePct) }
        ;['labelMinM', 'labelMaxM', 'labelMinA', 'labelMaxA', 'sprayInterval'].forEach((f) => { if (AI_NUM(res[f]) != null && AI_BLANK(p[f])) fills[f] = { value: AI_NUM(res[f]), verify: f.startsWith('label') } })
        if (Object.keys(fills).length) items.push({ product: p, fills, confidence: res.confidence || 'medium', include: true })
      })
      setAiReview({ items })
    } catch (e) { setAiReview({ error: String(e?.message || e) }) }
    setAiBusy(false)
  }
  // Autofill just the product being edited — fills only the blank fields in the
  // current form, leaving everything you've typed untouched.
  const autofillOne = async () => {
    if (!draft?.name?.trim()) { setOneAiMsg({ text: 'Enter a product name first.', tone: 'warn' }); return }
    setOneAiBusy(true); setOneAiMsg(null)
    try {
      const r = await fetch('/api/enrich-products', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ products: [{ name: draft.name, type: draft.type, labelUrl: draft.labelUrl || '', sdsUrl: draft.sdsUrl || '', epaReg: draft.epaReg || '' }] }) })
      const d = await r.json().catch(() => null)
      if (!r.ok) { setOneAiMsg({ text: d?.error || `Server error ${r.status}`, tone: 'err' }); setOneAiBusy(false); return }
      const res = (d.results || [])[0]
      // Did the pasted label link actually open? A Salesforce/portal link or a
      // folder path isn't a readable PDF, so the AI falls back to the name — say so.
      const labelTried = !!(draft.labelUrl || '').trim()
      const labelFailed = labelTried && (d.labelFetch === 'failed' || d.labelFetch === 'none')
      const linkNote = labelFailed ? ' Couldn’t open that label link — it looks like a portal/landing page, not a direct PDF, so this was filled from the product name. Paste the direct PDF link (it opens the document itself) to read the exact label.' : ''
      if (!res || !res.found) { setOneAiMsg({ text: `The AI wasn’t confident about this product — fill it by hand.${linkNote}`, tone: 'warn' }); setOneAiBusy(false); return }
      const fills = {}
      ;['activeIngredient', 'manufacturer', 'formulation', 'signalWord', 'rei', 'moaGroup', 'epaReg'].forEach((f) => { if (!AI_BLANK(res[f]) && AI_BLANK(draft[f])) fills[f] = res[f] })
      // The maker also seeds the Company/brand field (for Early-Order grouping & rebates).
      if (!AI_BLANK(res.manufacturer) && AI_BLANK(draft.company)) fills.company = res.manufacturer
      if (AI_NUM(res.activePct) != null && AI_BLANK(draft.activePct)) fills.activePct = AI_NUM(res.activePct)
      ;['labelMinM', 'labelMaxM', 'labelMinA', 'labelMaxA', 'sprayInterval'].forEach((f) => { if (AI_NUM(res[f]) != null && AI_BLANK(draft[f])) fills[f] = AI_NUM(res[f]) })
      const n = Object.keys(fills).length
      // Tag every safety-critical field the AI just filled as "verify vs. label".
      const verifySet = {}
      Object.keys(fills).forEach((f) => { if (AI_VERIFY_FIELDS.includes(f)) verifySet[f] = true })
      if (n > 0) setDraft((d0) => ({ ...d0, ...fills, aiVerify: { ...(d0.aiVerify || {}), ...verifySet } }))

      // Also look up the official label + SDS links by web search, and fill any blank.
      let gotDocs = false
      try {
        const dr = await fetch('/api/find-docs', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: draft.name || '', manufacturer: res.manufacturer || draft.manufacturer || '' }),
        })
        const dj = await dr.json().catch(() => ({}))
        const docs = dj.result || {}
        if ((docs.labelUrl && AI_BLANK(draft.labelUrl)) || (docs.sdsUrl && AI_BLANK(draft.sdsUrl))) {
          gotDocs = true
          setDraft((d0) => ({ ...d0, labelUrl: d0.labelUrl || docs.labelUrl || '', sdsUrl: d0.sdsUrl || docs.sdsUrl || '' }))
        }
      } catch { /* no docs is fine */ }

      // Did the rate range come back empty? Common for generics — nudge to a photo.
      const gotRates = ['labelMinM', 'labelMaxM', 'labelMinA', 'labelMaxA'].some((f) => f in fills)
      const rateStillBlank = !gotRates && AI_BLANK(draft.labelMinM) && AI_BLANK(draft.labelMinA)
      if (n === 0 && !gotDocs) {
        const tail = labelFailed ? linkNote : (rateStillBlank ? ' — for a generic, snap the label photo above and the AI reads the rate table and links straight off it.' : ' — the blanks here are already filled.')
        setOneAiMsg({ text: `Nothing to add by name${tail}`, tone: (labelFailed || rateStillBlank) ? 'warn' : 'ok' })
      } else {
        const flagged = Object.keys(verifySet).length
        const bits = []
        if (n > 0) bits.push(`filled ${n} field${n !== 1 ? 's' : ''}`)
        if (gotDocs) bits.push('found label/SDS links')
        setOneAiMsg({ text: `Done — ${bits.join(' and ')}.${flagged ? ' Rate/label fields are tagged “verify vs. label.”' : ''}${rateStillBlank ? ' No rate range by name — snap the label photo to read it off the table.' : ''}${linkNote}`, tone: labelFailed ? 'warn' : 'ok' })
      }
    } catch (e) { setOneAiMsg({ text: String(e?.message || e), tone: 'err' }) }
    setOneAiBusy(false)
  }

  // Set a field's value and, if it was AI-tagged, clear that tag — a human just
  // touched it, so it counts as verified.
  const dropVerify = (av, field) => { if (!av || !av[field]) return av; const n = { ...av }; delete n[field]; return n }
  const setField = (field, value) => setDraft((d) => ({ ...d, [field]: value, aiVerify: dropVerify(d.aiVerify, field) }))
  // Label rate range auto-converts: enter it in /M or /A and the other fills in
  // (1 acre = 43.56 "M"). Enter in whichever unit is easier to read.
  const setLabelRate = (field, value) => setDraft((d) => {
    const next = { ...d, [field]: value, aiVerify: dropVerify(d.aiVerify, field) }
    const twin = { labelMinM: 'labelMinA', labelMinA: 'labelMinM', labelMaxM: 'labelMaxA', labelMaxA: 'labelMaxM' }[field]
    if (twin) {
      const n = value === '' ? null : Number(value)
      next[twin] = (n == null || !isFinite(n)) ? '' : (field.endsWith('M') ? Math.round(n * 43.56 * 10) / 10 : Math.round((n / 43.56) * 1000) / 1000)
      next.aiVerify = dropVerify(next.aiVerify, twin)
    }
    return next
  })
  const markChecked = (field) => setDraft((d) => ({ ...d, aiVerify: dropVerify(d.aiVerify, field) }))
  // The little amber "AI — verify vs. label" pill shown beside a tagged field.
  const verifyTag = (field) => (draft?.aiVerify?.[field] ? (
    <span className="inline-flex items-center gap-1 ml-2 font-body text-[10px] font-bold px-2 py-0.5 rounded-full align-middle" style={{ backgroundColor: '#FBF1DA', color: '#92660D', border: '1px solid #EAD6A3' }}>
      <Sparkles size={9} /> AI — verify vs. label
      <button type="button" onClick={() => markChecked(field)} className="ml-0.5 underline">checked</button>
    </span>
  ) : null)

  // Active ingredients — a product can carry more than one (premixes like
  // azoxystrobin + difenoconazole), each with its own %. Stored as draft.actives;
  // falls back to the legacy single activeIngredient/activePct for old products.
  const draftActives = !draft ? [] : (Array.isArray(draft.actives) && draft.actives.length
    ? draft.actives
    : [{ name: draft.activeIngredient || '', pct: draft.activePct ?? '' }])
  const setActive = (i, key, val) => setDraft((d) => {
    const base = Array.isArray(d.actives) && d.actives.length ? d.actives : [{ name: d.activeIngredient || '', pct: d.activePct ?? '' }]
    return { ...d, actives: base.map((a, idx) => (idx === i ? { ...a, [key]: val } : a)) }
  })
  const addActive = () => setDraft((d) => {
    const base = Array.isArray(d.actives) && d.actives.length ? d.actives : [{ name: d.activeIngredient || '', pct: d.activePct ?? '' }]
    return { ...d, actives: [...base, { name: '', pct: '' }] }
  })
  const removeActive = (i) => setDraft((d) => {
    const base = Array.isArray(d.actives) && d.actives.length ? d.actives : [{ name: d.activeIngredient || '', pct: d.activePct ?? '' }]
    return { ...d, actives: base.filter((_, idx) => idx !== i) }
  })

  const applyAiReview = async () => {
    if (!aiReview?.items) return
    setAiApplying(true)
    try {
      for (const it of aiReview.items) {
        if (!it.include) continue
        const patch = {}
        const verifySet = { ...(it.product.aiVerify || {}) }
        Object.entries(it.fills).forEach(([f, { value, verify }]) => { patch[f] = value; if (verify || AI_VERIFY_FIELDS.includes(f)) verifySet[f] = true })
        if (Object.keys(verifySet).length) patch.aiVerify = verifySet
        await onSaveProduct({ ...it.product, ...patch })
      }
    } catch (e) { console.error(e) }
    setAiApplying(false); setAiReview(null)
  }

  // When the editor opens, scroll it into view — it renders above the list, so
  // editing a product far down would otherwise leave the form off-screen.
  useEffect(() => {
    if (editing && editRef.current) editRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [editing])

  const pickFile = () => fileRef.current?.click()
  const onFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = '' // allow re-picking the same file
    if (!file) return
    try {
      const { parseChemicalLibrary, parseChemicalWorkbook, buildProductUpsertPlan } = await import('@/lib/importXlsx')
      const buf = await file.arrayBuffer()
      // Prefer the named-sheet upsert workbook (Chemical Library + Updates -
      // Existing). Fall back to the plain single-sheet importer for other files.
      const wbRes = parseChemicalWorkbook(buf, areaNames)
      if (!wbRes.error && wbRes.rows.length) {
        const plan = buildProductUpsertPlan(wbRes.rows, products)
        setImportPreview({ mode: 'plan', plan, areaWarnings: wbRes.areaWarnings, sheets: wbRes.sheets, fileName: file.name })
      } else {
        const res = parseChemicalLibrary(buf)
        setImportPreview({ mode: 'simple', ...res, fileName: file.name })
      }
    } catch (err) {
      setImportPreview({ mode: 'simple', products: [], columns: [], count: 0, error: 'Could not read that file. Make sure it is a .xlsx or .xls spreadsheet.', fileName: file.name })
    }
  }
  const areaRateCols = areaNames.map((a) => `Rate ${a} /M`)
  const downloadTemplate = async () => {
    const XLSX = await import('xlsx')
    const headers = [
      'Name', 'Type', 'Mixing Order', 'Active Ingredient', 'Active %', 'Manufacturer',
      'Chemical Group', 'Rotate After (days)', 'Spray Interval (days)', 'EIQ', 'Signal Word', 'REI (hrs)',
      'Rate', 'Basis', 'Unit', 'Label Min /M', 'Label Max /M', 'Label Min /A', 'Label Max /A',
      'Stock', 'Low Stock', 'Fert Form', 'N', 'P', 'K', 'N lbs/gal', 'P lbs/gal', 'K lbs/gal',
      'Case Size', 'Oz/Case', 'Cost/Case', 'Label link', 'SDS link', 'Avoid Grasses',
      'EPA Reg #', 'Container Size', ...areaRateCols,
    ]
    const example = [
      'Daconil Action', 'Fungicide', 'Flowable (SC)', 'Chlorothalonil + Acibenzolar-S-methyl', '20.3 + 0.79', 'Syngenta',
      'M05 + P01', 14, 14, 33.4, 'Warning', 12,
      1.8, 'oz / M', 'oz', 1.8, 3.6, '', '',
      0, 0, '', '', '', '', '', '', '',
      '2.5 Gal', 320, 240, 'https://example.com/label.pdf', 'https://example.com/sds.pdf', 'Bentgrass, Poa Annua',
      '50534-209', '2.5 gal', ...areaNames.map(() => ''),
    ]
    // A second example — shows the Mixing Order, fertilizer and per-area rate
    // columns in use (a couple of areas filled, the rest left for the default).
    const example2 = [
      'Primo MAXX', 'Growth Reg', 'Emulsifiable (EC)', 'Trinexapac-ethyl', 11.3, 'Syngenta',
      'PGR', '', 21, '', 'Caution', 12,
      0.25, 'oz / M', 'oz', 0.125, 0.75, '', '',
      0, 0, '', '', '', '', '', '', '',
      '1 Gal', 128, 420, '', '', '',
      '100-937', '1 gal', ...areaNames.map((a) => (/blue greens/i.test(a) ? 0.3 : /gold greens/i.test(a) ? 0.138 : '')),
    ]
    const ws = XLSX.utils.aoa_to_sheet([headers, example, example2])
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Chemical Library')
    XLSX.writeFile(wb, 'chemical-library-template.xlsx')
  }
  // Export the whole library to Excel — same columns as the template, so it
  // round-trips back through Import. Good for backups and sending an order list.
  const exportLibrary = async () => {
    const XLSX = await import('xlsx')
    const headers = [
      'Name', 'Type', 'Mixing Order', 'Active Ingredient', 'Active %', 'Manufacturer',
      'Chemical Group', 'Rotate After (days)', 'Spray Interval (days)', 'EIQ', 'Signal Word', 'REI (hrs)',
      'Rate', 'Basis', 'Unit', 'Label Min /M', 'Label Max /M', 'Label Min /A', 'Label Max /A',
      'Stock', 'Low Stock', 'Fert Form', 'N', 'P', 'K', 'N lbs/gal', 'P lbs/gal', 'K lbs/gal',
      'Case Size', 'Oz/Case', 'Cost/Case', 'Label link', 'SDS link', 'Avoid Grasses',
      'EPA Reg #', 'Container Size', ...areaRateCols,
    ]
    const blank = (v) => (v == null ? '' : v)
    // Multi-active products round-trip as "A + B" / "% + %".
    const aiOf = (p) => (Array.isArray(p.actives) && p.actives.length ? p.actives.map((a) => a.name).filter(Boolean).join(' + ') : (p.activeIngredient || ''))
    const pctOf = (p) => (Array.isArray(p.actives) && p.actives.length ? p.actives.map((a) => (a.pct === '' || a.pct == null ? '' : a.pct)).join(' + ') : blank(p.activePct))
    const containerOf = (p) => (p.jugSize ? `${p.jugSize} ${p.jugUnit || 'gal'}` : '')
    const rows = [...products]
      .sort((a, b) => String(a.type || '').localeCompare(String(b.type || '')) || String(a.name || '').localeCompare(String(b.name || '')))
      .map((p) => [
        p.name || '', p.type || '', FORMULATION_LABEL[effectiveFormulation(p)] || '', aiOf(p), pctOf(p), p.manufacturer || '',
        p.moaGroup || '', blank(p.rotationDays), blank(p.sprayInterval), blank(p.eiq), p.signalWord || '', blank(p.rei),
        blank(p.rate), p.basis || '', p.unit || '', blank(p.labelMinM), blank(p.labelMaxM), blank(p.labelMinA), blank(p.labelMaxA),
        blank(p.stock), blank(p.lowStockThreshold), p.fertForm || '', blank(p.n), blank(p.p), blank(p.k), blank(p.nPerGal), blank(p.pPerGal), blank(p.kPerGal),
        p.caseSize || '', blank(p.ozPerCase), blank(p.costPerCase), p.labelUrl || '', p.sdsUrl || '',
        Array.isArray(p.avoidGrasses) ? p.avoidGrasses.join(', ') : (p.avoidGrasses || ''),
        p.epaReg || '', containerOf(p), ...areaNames.map((a) => blank(p.areaRates?.[a])),
      ])
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows])
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Chemical Library')
    XLSX.writeFile(wb, `chemical-library-${localDateISO()}.xlsx`)
  }
  const confirmImport = async () => {
    const plan = importPreview?.plan
    const toApply = plan
      ? [...plan.creates, ...plan.updates.map((u) => u.merged)]
      : (importPreview?.products || [])
    if (!toApply.length) { setImportPreview(null); return }
    setImporting(true)
    try {
      await onImport(toApply)
      setImportPreview(null)
    } catch (err) {
      setImportPreview((prev) => ({ ...prev, error: 'Could not save the import. Try again.' }))
    }
    setImporting(false)
  }

  const startEdit = (p) => {
    setOneAiMsg(null)
    setEditing(p.name)
    setDraft({ ...p })
  }
  const startNew = () => {
    setOneAiMsg(null)
    setEditing('new')
    setDraft({ name: '', type: 'Fungicide', rate: '', basis: 'oz / M', unit: 'oz', labelMaxM: '', labelMaxA: '', labelMinM: '', labelMinA: '', labelYearlyMax: '', stock: '', lowStockThreshold: '', fertForm: 'granular', n: '', p: '', k: '', nPerGal: '', pPerGal: '', kPerGal: '', avoidGrasses: [], labelUrl: '', sdsUrl: '', activeIngredient: '', activePct: '', eiq: '', company: '', caseSize: '', ozPerCase: '', costPerCase: '', moaGroup: '', rotationDays: '', sprayInterval: '' })
  }
  const cancelEdit = () => { setOneAiMsg(null); setEditing(null); setDraft(null) }

  const saveDraft = () => {
    if (!draft.name.trim()) return
    // Blank/empty/non-numeric → null, never NaN. A bare `=== ''` check let a
    // product with no Default Rate (stored null) become parseFloat(null) = NaN
    // on the next save, which then rendered as "NaN oz / M".
    const numOrNull = (v) => { if (v == null || String(v).trim() === '') return null; const n = parseFloat(v); return Number.isFinite(n) ? n : null }
    const cleaned = {
      ...draft,
      rate: numOrNull(draft.rate),
      labelMaxM: numOrNull(draft.labelMaxM),
      labelMaxA: numOrNull(draft.labelMaxA),
      labelMinM: numOrNull(draft.labelMinM),
      labelMinA: numOrNull(draft.labelMinA),
      stock: draft.stock === '' || draft.stock == null ? 0 : parseFloat(draft.stock),
      lowStockThreshold: draft.lowStockThreshold === '' || draft.lowStockThreshold == null ? 0 : parseFloat(draft.lowStockThreshold),
      n: draft.n === '' || draft.n == null ? 0 : parseFloat(draft.n),
      p: draft.p === '' || draft.p == null ? 0 : parseFloat(draft.p),
      k: draft.k === '' || draft.k == null ? 0 : parseFloat(draft.k),
      fertForm: draft.fertForm || 'granular',
      nPerGal: draft.nPerGal === '' || draft.nPerGal == null ? 0 : parseFloat(draft.nPerGal),
      pPerGal: draft.pPerGal === '' || draft.pPerGal == null ? 0 : parseFloat(draft.pPerGal),
      kPerGal: draft.kPerGal === '' || draft.kPerGal == null ? 0 : parseFloat(draft.kPerGal),
      aiLbGal: draft.aiLbGal === '' || draft.aiLbGal == null ? null : parseFloat(draft.aiLbGal),
      eiq: draft.eiq === '' || draft.eiq == null ? null : parseFloat(draft.eiq),
      ozPerCase: draft.ozPerCase === '' || draft.ozPerCase == null ? null : parseFloat(draft.ozPerCase),
      costPerCase: draft.costPerCase === '' || draft.costPerCase == null ? null : parseFloat(draft.costPerCase),
      moaGroup: (draft.moaGroup || '').trim(),
      rotationDays: draft.rotationDays === '' || draft.rotationDays == null ? null : parseInt(draft.rotationDays, 10),
      sprayInterval: draft.sprayInterval === '' || draft.sprayInterval == null ? null : parseInt(draft.sprayInterval, 10),
      labelYearlyMax: draft.labelYearlyMax === '' || draft.labelYearlyMax == null ? null : parseFloat(draft.labelYearlyMax),
      // Active ingredients: clean the list, and derive the combined name +
      // total % so display / EIQ / converter keep working off one product.
      ...(() => {
        const raw = Array.isArray(draft.actives)
          ? draft.actives
          : (draft.activeIngredient || draft.activePct != null ? [{ name: draft.activeIngredient || '', pct: draft.activePct ?? '' }] : [])
        const cleanedActives = raw
          .map((a) => ({ name: String(a.name || '').trim(), pct: (a.pct === '' || a.pct == null) ? null : parseFloat(a.pct) }))
          .filter((a) => a.name || a.pct != null)
        const names = cleanedActives.map((a) => a.name).filter(Boolean).join(' + ')
        const pctSum = cleanedActives.some((a) => a.pct != null)
          ? Math.round(cleanedActives.reduce((s, a) => s + (a.pct || 0), 0) * 1000) / 1000
          : null
        return { actives: cleanedActives, activeIngredient: names, activePct: pctSum }
      })(),
      // Keep the "verify vs. label" tags only for fields that still hold a value.
      aiVerify: (() => {
        const av = draft.aiVerify || {}
        const keep = Object.keys(av).filter((f) => av[f] && !AI_BLANK(draft[f]))
        return keep.length ? Object.fromEntries(keep.map((f) => [f, true])) : null
      })(),
    }
    onSaveProduct(cleaned)
    cancelEdit()
  }

  const q = search.trim().toLowerCase()
  const filtered = products.filter((p) => {
    if (filter !== 'All' && p.type !== filter) return false
    if (!q) return true
    return (
      String(p.name || '').toLowerCase().includes(q) ||
      String(p.activeIngredient || '').toLowerCase().includes(q) ||
      String(p.moaGroup || '').toLowerCase().includes(q)
    )
  }).sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base', numeric: true }))

  return (
    <div className="pt-6 pb-10">
      <div className="flex items-start justify-between mb-1 gap-2 flex-wrap">
        <SectionHeader title="Chemical Library" subtitle="Manage products, rates, and label maximums" noMargin />
        <div className="flex items-center gap-2 justify-end">
          {/* Everything but the primary action tucked into one tidy menu. */}
          <div className="relative">
            <button onClick={() => setToolsMenu((o) => !o)} className="font-body text-xs font-bold px-3.5 py-2 rounded-full flex items-center gap-1.5 border shrink-0" style={{ color: FOREST, borderColor: '#E2E8F0', backgroundColor: 'white' }}>
              Tools <ChevronDown size={13} />
            </button>
            {toolsMenu && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setToolsMenu(false)} />
                <div className="absolute right-0 mt-1 z-50 w-60 rounded-xl shadow-xl py-1 bg-white" style={{ border: '1px solid #E2E8F0' }}>
                  {[
                    { label: seedBusy ? 'Filling…' : 'Auto-fill nutrient analyses', fn: seedAnalyses, show: products.length > 0, note: 'N-P-K, Ca, Mg, S… for common ferts' },
                    { label: 'Rate Converter', fn: () => setConvOpen(true), show: true },
                    { label: 'Import Excel', fn: pickFile, show: true },
                    { label: 'Export Excel', fn: exportLibrary, show: products.length > 0 },
                  ].filter((i) => i.show).map((i) => (
                    <button key={i.label} onClick={() => { setToolsMenu(false); i.fn() }} className="w-full text-left px-4 py-2 hover:bg-slate-50">
                      <span className="block font-body text-sm" style={{ color: FOREST }}>{i.label}</span>
                      {i.note && <span className="block font-body text-[10px] text-slate-400">{i.note}</span>}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
          <button onClick={startNew} className="font-body text-xs font-bold px-3.5 py-2 rounded-full text-white flex items-center gap-1.5 shrink-0" style={{ backgroundColor: FOREST }}>
            <Plus size={14} /> Add Product
          </button>
        </div>
      </div>

      {convOpen && <ActiveConverter products={products} onClose={() => setConvOpen(false)} />}

      {seedResult && (
        <div className="fixed inset-0 z-[60] flex items-start justify-center p-3 overflow-y-auto" style={{ backgroundColor: 'rgba(26,26,22,0.45)' }} onClick={() => setSeedResult(null)}>
          <div className="bg-white rounded-2xl border-2 p-4 shadow-2xl my-10 w-full max-w-lg" style={{ borderColor: GOLD }} onClick={(e) => e.stopPropagation()}>
            <p className="font-display text-base font-semibold text-slate-900 mb-2">Nutrient analyses filled in</p>
            <div className="space-y-2 font-body text-[13px] text-slate-600">
              <p><b style={{ color: FOREST }}>{seedResult.seeded.length}</b> product{seedResult.seeded.length !== 1 ? 's' : ''} filled in.{seedResult.seeded.length > 0 ? <span className="text-slate-400"> {seedResult.seeded.slice(0, 12).join(', ')}{seedResult.seeded.length > 12 ? '…' : ''}</span> : ''}</p>
              {seedResult.needs.length > 0 && (
                <div className="mt-1 rounded-xl p-2.5" style={{ backgroundColor: '#FFFBEB', border: '1px solid #FDE68A' }}>
                  <p className="font-bold text-[12px]" style={{ color: '#92660D' }}>Still need their analysis entered by hand ({seedResult.needs.length}):</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">{seedResult.needs.join(' · ')}</p>
                  <p className="text-[10px] text-slate-400 mt-1">Mostly proprietary blends (Emerald Isle, Hydra, Sea 3…). Open each and type its guaranteed analysis — N-P-K and the Secondary &amp; micronutrients panel.</p>
                </div>
              )}
              <p className="font-body text-[10px] text-slate-400">Only blank fields were filled — nothing you'd already entered was changed. N-P-K are the bag grade; micros are standard label values (double-check against your own labels).</p>
            </div>
            <button onClick={() => setSeedResult(null)} className="mt-3 w-full py-2.5 rounded-xl text-sm font-bold font-body text-white" style={{ backgroundColor: FOREST }}>Done</button>
          </div>
        </div>
      )}

      {aiReview && (
        <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-3 sm:p-4" style={{ backgroundColor: 'rgba(26,26,22,0.5)' }} onClick={() => !aiApplying && setAiReview(null)}>
          <div className="bg-white rounded-2xl w-full sm:max-w-2xl shadow-2xl max-h-[92vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid #EEF0EC' }}>
              <p className="font-display text-base font-bold flex items-center gap-1.5" style={{ color: FOREST }}><Sparkles size={16} style={{ color: '#6D4AC2' }} /> AI found details to fill</p>
              <button onClick={() => !aiApplying && setAiReview(null)} className="text-slate-400"><X size={18} /></button>
            </div>
            <div className="p-4 overflow-y-auto">
              {aiReview.error ? (
                <div className="rounded-xl px-4 py-3 font-body text-sm" style={{ backgroundColor: '#FEF2F2', color: '#B91C1C', border: '1px solid #FECACA' }}>
                  Couldn’t run the AI fill. <b>Reason:</b> {aiReview.error}
                  {/not set up|ANTHROPIC/i.test(aiReview.error) && <div className="mt-1 text-[12px]">This needs the AI key (ANTHROPIC_API_KEY) in Vercel — same steps as the other key. Say the word and I’ll walk you through it.</div>}
                </div>
              ) : aiReview.items.length === 0 ? (
                <p className="font-body text-sm text-slate-500">Nothing to add — your products already have these details filled in, or the AI wasn’t confident enough to suggest anything.</p>
              ) : (
                <>
                  <div className="rounded-lg px-3 py-2 mb-3 font-body text-[12px] flex items-start gap-1.5" style={{ backgroundColor: '#FBF2E4', border: '1px solid #F0DFC0', color: '#8A5A12' }}>
                    <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                    <span>Only <b>blank fields</b> get filled — nothing you typed is touched. Values tagged <b style={{ color: '#B45309' }}>VERIFY</b> (EPA Reg # and rates) should be checked against the physical label before you rely on them.</span>
                  </div>
                  <div className="space-y-2.5">
                    {aiReview.items.map((it, idx) => (
                      <div key={it.product.name} className="rounded-xl border p-3" style={{ borderColor: it.include ? '#D6C9F2' : '#E2E8F0', backgroundColor: it.include ? '#FBFAFE' : 'white' }}>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input type="checkbox" checked={it.include} onChange={(e) => setAiReview((r) => ({ ...r, items: r.items.map((x, i) => i === idx ? { ...x, include: e.target.checked } : x) }))} className="w-4 h-4 rounded" style={{ accentColor: '#6D4AC2' }} />
                          <span className="font-body text-sm font-bold text-slate-800">{it.product.name}</span>
                          <span className="font-body text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full" style={{ backgroundColor: it.confidence === 'high' ? '#E8F3EC' : it.confidence === 'low' ? '#FEF2F2' : '#FEF3DD', color: it.confidence === 'high' ? FERN : it.confidence === 'low' ? '#B91C1C' : '#92660D' }}>{it.confidence}</span>
                        </label>
                        <div className="flex flex-wrap gap-1.5 mt-2 pl-6">
                          {Object.entries(it.fills).map(([f, { value, verify }]) => (
                            <span key={f} className="font-body text-[11px] px-2 py-1 rounded-lg" style={{ backgroundColor: '#F1F5F3', color: '#334155' }}>
                              <span className="text-slate-400">{AI_LABELS[f] || f}:</span> <b>{String(value)}</b>
                              {verify && <b className="ml-1 text-[9px] uppercase" style={{ color: '#B45309' }}>verify</b>}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
            {!aiReview.error && aiReview.items.length > 0 && (
              <div className="px-4 py-3 flex items-center justify-between gap-2" style={{ borderTop: '1px solid #EEF0EC' }}>
                <span className="font-body text-[12px] text-slate-500">{aiReview.items.filter((i) => i.include).length} of {aiReview.items.length} products selected</span>
                <div className="flex gap-2">
                  <button onClick={() => setAiReview(null)} disabled={aiApplying} className="font-body text-xs font-bold px-3.5 py-2 rounded-full text-slate-500 border border-slate-200">Cancel</button>
                  <button onClick={applyAiReview} disabled={aiApplying || !aiReview.items.some((i) => i.include)} className="font-body text-xs font-bold px-3.5 py-2 rounded-full text-white flex items-center gap-1.5 disabled:opacity-40" style={{ backgroundColor: FOREST }}>{aiApplying ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Fill selected</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      <input ref={fileRef} type="file" accept=".xlsx,.xls" onChange={onFile} className="hidden" />
      <p className="font-body text-[11px] text-slate-400 mt-1.5">
        First time importing? <button onClick={downloadTemplate} className="font-bold underline" style={{ color: FERN }}>Download a blank template</button> with the right columns, fill it in, then import it. The <span className="font-semibold">Mixing Order</span> column sets the tank fill order — enter a formulation like Dry, Flowable, EC, or Adjuvant (or leave it blank and we'll guess).
      </p>

      {onMergeProducts && dupePairs.length > 0 && (
        <div className="bg-white rounded-2xl border p-4 mt-4 mb-2 shadow-sm" style={{ borderColor: '#F0C98B' }}>
          <div className="flex items-center gap-1.5 mb-1">
            <AlertTriangle size={15} style={{ color: AMBER }} />
            <p className="font-display text-base font-semibold text-slate-900">Possible duplicate products ({dupePairs.length})</p>
          </div>
          <p className="font-body text-[12px] text-slate-500 mb-3">These look like the same product spelled two ways. Merging moves all history (spray sheets, fert sheets, planned applications) onto the kept name, folds the records together, then removes the duplicate.</p>
          <div className="space-y-1.5">
            {dupePairs.map(({ keep, drop }) => (
              <div key={`${keep}|${drop}`} className="flex items-center gap-2 flex-wrap rounded-xl px-3 py-2" style={{ background: '#FBF6EC' }}>
                <span className="font-body text-[13px] min-w-0">
                  Keep <b style={{ color: FOREST }}>{keep}</b> · remove <span className="line-through text-slate-500">{drop}</span>
                </span>
                <button onClick={() => runMerge(keep, drop)} disabled={!!mergeBusy} className="font-body text-[11px] font-bold px-3 py-1.5 rounded-full text-white flex items-center gap-1 disabled:opacity-40 ml-auto" style={{ backgroundColor: FOREST }}>
                  {mergeBusy === drop ? <Loader2 size={12} className="animate-spin" /> : null} Merge
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {importPreview && (() => {
        const plan = importPreview.plan
        const nCreate = plan ? plan.creates.length : (importPreview.count || 0)
        const nUpdate = plan ? plan.updates.length : 0
        const nErr = plan ? plan.errors.length : 0
        const applyN = nCreate + nUpdate
        return (
        <div className="bg-white rounded-2xl border-2 p-4 mt-4 mb-2 shadow-sm" style={{ borderColor: GOLD }}>
          <p className="font-display text-base font-semibold text-slate-900 mb-1">Import from “{importPreview.fileName}”</p>
          {importPreview.error ? (
            <p className="font-body text-sm text-red-600 mt-1">{importPreview.error}</p>
          ) : plan ? (
            <>
              <div className="flex flex-wrap gap-1.5 my-2">
                <span className="font-body text-[12px] font-bold px-2.5 py-1 rounded-full" style={{ background: '#E6EFE8', color: FERN }}>{nCreate} to create</span>
                <span className="font-body text-[12px] font-bold px-2.5 py-1 rounded-full" style={{ background: '#EEF3F8', color: '#2563EB' }}>{nUpdate} to update</span>
                {nErr > 0 && <span className="font-body text-[12px] font-bold px-2.5 py-1 rounded-full" style={{ background: '#F6E7E4', color: RED }}>{nErr} error{nErr !== 1 ? 's' : ''}</span>}
              </div>
              {importPreview.sheets?.length > 0 && <p className="font-body text-[11px] text-slate-400">Read sheets: {importPreview.sheets.join(', ')}. Blank cells are left as-is — nothing is cleared or deleted.</p>}
              {importPreview.areaWarnings?.length > 0 && (
                <p className="font-body text-[11px] mt-1.5" style={{ color: AMBER }}>Rate columns with no matching area (skipped): {importPreview.areaWarnings.join(', ')}</p>
              )}
              {nUpdate > 0 && (
                <div className="mt-2 max-h-48 overflow-y-auto rounded-xl border" style={{ borderColor: '#EEF0EC' }}>
                  {plan.updates.slice(0, 200).map((u) => (
                    <div key={u.name} className="px-3 py-1.5 border-b last:border-b-0" style={{ borderColor: '#F1F3EF' }}>
                      <span className="font-body text-[12px] font-bold" style={{ color: FOREST }}>{u.name}</span>
                      <span className="font-body text-[11px]" style={{ color: INK_3 }}> — {u.changes.join(', ')}</span>
                    </div>
                  ))}
                </div>
              )}
              {nErr > 0 && (
                <p className="font-body text-[11px] mt-1.5" style={{ color: RED }}>{plan.errors.slice(0, 20).map((e) => `${e.name}: ${e.error}`).join(' · ')}</p>
              )}
            </>
          ) : (
            <>
              <p className="font-body text-sm text-slate-600">Found <b>{importPreview.count}</b> product{importPreview.count !== 1 ? 's' : ''}. Columns recognized:</p>
              <div className="flex flex-wrap gap-1.5 my-2">
                {(importPreview.columns || []).map((c) => (
                  <span key={c} className="font-body text-[11px] font-semibold px-2 py-0.5 rounded-full" style={{ backgroundColor: '#F0F6F2', color: FERN }}>{c}</span>
                ))}
              </div>
              <p className="font-body text-[11px] text-slate-400">Matched to existing products by name — those get updated, new names get added. Any column you left out keeps its current value. Nothing is deleted.</p>
            </>
          )}
          <div className="flex gap-2 pt-3">
            <button onClick={() => setImportPreview(null)} className="flex-1 py-2.5 rounded-xl text-sm font-semibold font-body text-slate-500 border border-slate-200">Cancel</button>
            {!importPreview.error && applyN > 0 && (
              <button onClick={confirmImport} disabled={importing} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white disabled:opacity-60 flex items-center justify-center gap-2" style={{ backgroundColor: FOREST }}>
                {importing ? <Loader2 size={15} className="animate-spin" /> : null}
                {importing ? 'Importing…' : (plan ? `Apply ${nCreate} new · ${nUpdate} update${nUpdate !== 1 ? 's' : ''}` : `Import ${nCreate} product${nCreate !== 1 ? 's' : ''}`)}
              </button>
            )}
          </div>
        </div>
        )
      })()}

      <div className="relative mt-4 mb-3">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search products by name, active ingredient, or FRAC group…"
          className="w-full border border-slate-200 rounded-full pl-9 pr-9 py-2.5 text-sm font-body bg-white"
        />
        {search && (
          <button onClick={() => setSearch('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600" aria-label="Clear search">
            <X size={15} />
          </button>
        )}
      </div>

      <div className="flex gap-2 mb-4 overflow-x-auto no-scrollbar [&>*]:shrink-0 pb-1">
        {['All', ...PRODUCT_TYPES].map((t) => {
          const sw = t === 'All' ? null : typeColorOf(t)
          return (
          <button key={t} onClick={() => setFilter(t)} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full whitespace-nowrap transition flex items-center gap-1.5" style={filter === t ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>
            {sw && <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: sw.bg }} />}{t}
          </button>
          )
        })}
      </div>

      {editing && draft && (
        <div ref={editRef} className="bg-white rounded-2xl border-2 p-4 mb-4 shadow-sm scroll-mt-4" style={{ borderColor: GOLD }}>
          <div className="flex items-center justify-between gap-2 mb-3 flex-wrap sticky top-0 z-10 bg-white/95 backdrop-blur -mx-4 px-4 py-2 border-b border-slate-100">
            <p className="font-display text-base font-semibold text-slate-900">{editing === 'new' ? 'Add Product' : `Edit ${editing}`}</p>
            <div className="flex items-center gap-2 flex-wrap">
              <button onClick={cancelEdit} className="font-body text-xs font-semibold px-3.5 py-2 rounded-full text-slate-500 border border-slate-200 shrink-0">Cancel</button>
              <button onClick={saveDraft} className="font-body text-xs font-bold px-4 py-2 rounded-full text-white shrink-0" style={{ backgroundColor: FOREST }}>Save</button>
            </div>
          </div>
          {oneAiMsg && (
            <div className="rounded-lg px-3 py-2 mb-3 font-body text-[12px] flex items-start gap-1.5" style={oneAiMsg.tone === 'err' ? { backgroundColor: '#FEF2F2', color: '#B91C1C', border: '1px solid #FECACA' } : oneAiMsg.tone === 'warn' ? { backgroundColor: '#FBF2E4', color: '#8A5A12', border: '1px solid #F0DFC0' } : { backgroundColor: '#F0F6F2', color: FERN, border: '1px solid #CFE3D6' }}>
              <span>{oneAiMsg.text}{/not set up|ANTHROPIC/i.test(oneAiMsg.text) ? ' — say the word and I’ll walk you through adding the AI key.' : ''}</span>
            </div>
          )}
          <div className="lg:columns-2 2xl:columns-3 lg:gap-x-4 [&>div]:mb-2 [&>div]:break-inside-avoid [&_input]:!py-1.5 [&_.spa-field-label]:!mb-0.5">
            <div>
              <FieldLabel>Product Name</FieldLabel>
              <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} disabled={editing !== 'new'} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body disabled:bg-slate-50 disabled:text-slate-400" />
            </div>
            {/* AI label reader is switched off (costs pennies per scan). To turn
                it back on, uncomment the line below — no other setup needed once
                ANTHROPIC_API_KEY is in Vercel.
            <AiLabelReader draft={draft} setDraft={setDraft} grassTypes={grassTypes} /> */}
            <div className="grid grid-cols-2 gap-3">
              <div><FieldLabel>Type</FieldLabel><Select value={draft.type} onChange={(v) => setDraft({ ...draft, type: v })} options={PRODUCT_TYPES} /></div>
              <div><FieldLabel>Default Unit</FieldLabel><Select value={draft.unit} onChange={(v) => setDraft({ ...draft, unit: v })} options={UNITS} /></div>
            </div>
            <div>
              <FieldLabel>Tank-mix formulation</FieldLabel>
              <SearchSelect value={draft.formulation || guessFormulation(draft)} options={FORMULATIONS.map((f) => ({ value: f.id, label: f.label }))} onPick={(v) => setDraft({ ...draft, formulation: v })} sort={false} />
              <p className="font-body text-[10px] text-slate-400 mt-1">Sets the tank fill order on spray sheets (dry first, adjuvants last).{!draft.formulation ? ' Auto-guessed — pick one to lock it in.' : ''}</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <FieldLabel>Default Rate</FieldLabel>
                <input type="number" inputMode="decimal" step="any" value={draft.rate ?? ''} onChange={(e) => setDraft({ ...draft, rate: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" placeholder="e.g. 1.8" />
              </div>
              <div><FieldLabel>Default Basis</FieldLabel><Select value={draft.basis} onChange={(v) => setDraft({ ...draft, basis: v })} options={BASIS_OPTIONS} /></div>
            </div>
            {areaNames.length > 0 && (
              <div className="rounded-xl p-3" style={{ backgroundColor: '#F5FAF6' }}>
                <p className="font-body text-[11px] font-bold uppercase tracking-wide mb-1.5" style={{ color: FERN }}>Rates by area (oz / M) <span className="font-normal normal-case text-slate-400">· blank = default; pre-fills sheets &amp; Early-Order</span></p>
                <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                  {areaNames.map((a) => (
                    <div key={a}>
                      <FieldLabel>{a}</FieldLabel>
                      <input type="number" inputMode="decimal" step="any" value={draft.areaRates?.[a] ?? ''}
                        onChange={(e) => setDraft((d) => { const v = e.target.value; const next = { ...(d.areaRates || {}) }; if (v === '') delete next[a]; else next[a] = Number(v); return { ...d, areaRates: next } })}
                        className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-body bg-white" placeholder={draft.rate ? `default ${draft.rate}` : 'default'} />
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="rounded-xl p-2.5" style={{ backgroundColor: '#FEF2F2' }}>
              <p className="font-body text-[11px] font-bold text-red-500 uppercase tracking-wide mb-1.5">Label Rate Range <span className="font-normal normal-case text-red-300">· outside = red warning on sheets</span></p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-2 gap-y-1">
                <div><FieldLabel>Min / M {verifyTag('labelMinM')}</FieldLabel><input type="number" inputMode="decimal" step="any" value={draft.labelMinM ?? ''} onChange={(e) => setLabelRate('labelMinM', e.target.value)} className="w-full rounded-xl px-3 py-2.5 text-sm font-body bg-white" style={{ border: `1px solid ${draft.aiVerify?.labelMinM ? '#EAD6A3' : '#FECACA'}` }} placeholder="Optional" /></div>
                <div><FieldLabel>Max / M {verifyTag('labelMaxM')}</FieldLabel><input type="number" inputMode="decimal" step="any" value={draft.labelMaxM ?? ''} onChange={(e) => setLabelRate('labelMaxM', e.target.value)} className="w-full rounded-xl px-3 py-2.5 text-sm font-body bg-white" style={{ border: `1px solid ${draft.aiVerify?.labelMaxM ? '#EAD6A3' : '#FECACA'}` }} placeholder="Optional" /></div>
                <div><FieldLabel>Min / A {verifyTag('labelMinA')}</FieldLabel><input type="number" inputMode="decimal" step="any" value={draft.labelMinA ?? ''} onChange={(e) => setLabelRate('labelMinA', e.target.value)} className="w-full rounded-xl px-3 py-2.5 text-sm font-body bg-white" style={{ border: `1px solid ${draft.aiVerify?.labelMinA ? '#EAD6A3' : '#FECACA'}` }} placeholder="Optional" /></div>
                <div><FieldLabel>Max / A {verifyTag('labelMaxA')}</FieldLabel><input type="number" inputMode="decimal" step="any" value={draft.labelMaxA ?? ''} onChange={(e) => setLabelRate('labelMaxA', e.target.value)} className="w-full rounded-xl px-3 py-2.5 text-sm font-body bg-white" style={{ border: `1px solid ${draft.aiVerify?.labelMaxA ? '#EAD6A3' : '#FECACA'}` }} placeholder="Optional" /></div>
              </div>
            </div>
            {/* Container / jug size — drives the "measure out" note on spray sheets. */}
            <div className="rounded-xl p-2.5" style={{ backgroundColor: '#F1F5F3' }}>
              <FieldLabel noMargin>Container / jug size <span className="font-normal normal-case text-slate-400">· for the measure-out note (optional)</span></FieldLabel>
              <div className="grid grid-cols-2 gap-2 mt-1">
                <input type="number" inputMode="decimal" step="any" value={draft.jugSize ?? ''} onChange={(e) => setDraft({ ...draft, jugSize: e.target.value })} placeholder="e.g. 2.5" className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" />
                <SearchSelect value={draft.jugUnit || 'gal'} options={['gal', 'oz', 'qt', 'L']} onPick={(v) => setDraft({ ...draft, jugUnit: v })} sort={false} />
              </div>
            </div>
            {draft.type === 'Fertilizer' && (
              <div className="rounded-xl p-3" style={{ backgroundColor: '#FFFBF0' }}>
                <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <p className="font-body text-[11px] font-bold uppercase tracking-wide" style={{ color: '#92660D' }}>N-P-K Analysis</p>
                    {parseAnalysis(draft.name) && (
                      <button type="button" onClick={() => { const a = parseAnalysis(draft.name); if (a) setDraft((d) => ({ ...d, n: a.n, p: a.p, k: a.k })) }} className="font-body text-[10px] font-bold underline" style={{ color: '#92660D' }} title={`Fill ${parseAnalysis(draft.name).n}-${parseAnalysis(draft.name).p}-${parseAnalysis(draft.name).k} from the name`}>Fill from name</button>
                    )}
                  </div>
                  <div className="flex rounded-full overflow-hidden border border-amber-200">
                    <button onClick={() => setDraft({ ...draft, fertForm: 'granular' })} className="font-body text-[10px] font-bold px-2.5 py-1 transition" style={draft.fertForm !== 'liquid' ? { backgroundColor: '#92660D', color: 'white' } : { backgroundColor: 'white', color: '#92660D' }}>
                      Granular
                    </button>
                    <button onClick={() => setDraft({ ...draft, fertForm: 'liquid' })} className="font-body text-[10px] font-bold px-2.5 py-1 transition" style={draft.fertForm === 'liquid' ? { backgroundColor: '#92660D', color: 'white' } : { backgroundColor: 'white', color: '#92660D' }}>
                      Liquid
                    </button>
                  </div>
                </div>

                {draft.fertForm === 'liquid' ? (
                  <>
                    {/* Density is required for every liquid fert: it turns the gallons
                        applied into pounds of nutrient. Always reachable, in both the
                        calculator and direct-entry modes. */}
                    <div className="mb-2">
                      <FieldLabel>Density (lb/gal) — required for liquids</FieldLabel>
                      <input type="number" inputMode="decimal" step="any" value={draft.density ?? ''} onChange={(e) => setDraft({ ...draft, density: e.target.value })} className="w-full border border-amber-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="e.g. 11 — from the label / SDS" />
                      <p className="font-body text-[10px] text-amber-600 mt-1">With the density set, N lb = (gallons applied) × density × N%. Without it, the app can't count this liquid's nutrients.</p>
                    </div>
                    <div className="flex items-center justify-between mb-2">
                      <p className="font-body text-[10px] font-semibold text-amber-700">
                        {draft.useCalculator ? 'Calculate from density + %' : 'Enter lbs/gal directly'}
                      </p>
                      <button onClick={() => setDraft({ ...draft, useCalculator: !draft.useCalculator })} className="font-body text-[10px] font-bold underline" style={{ color: '#92660D' }}>
                        {draft.useCalculator ? 'Switch to direct entry' : 'Calculate it for me'}
                      </button>
                    </div>

                    {draft.useCalculator ? (
                      <LiquidFertCalculator draft={draft} setDraft={setDraft} />
                    ) : (
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <FieldLabel>N lbs/gal</FieldLabel>
                          <input type="number" inputMode="decimal" step="any" value={draft.nPerGal ?? ''} onChange={(e) => setDraft({ ...draft, nPerGal: e.target.value })} className="w-full border border-amber-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="e.g. 3" />
                        </div>
                        <div>
                          <FieldLabel>P lbs/gal</FieldLabel>
                          <input type="number" inputMode="decimal" step="any" value={draft.pPerGal ?? ''} onChange={(e) => setDraft({ ...draft, pPerGal: e.target.value })} className="w-full border border-amber-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="e.g. 0" />
                        </div>
                        <div>
                          <FieldLabel>K lbs/gal</FieldLabel>
                          <input type="number" inputMode="decimal" step="any" value={draft.kPerGal ?? ''} onChange={(e) => setDraft({ ...draft, kPerGal: e.target.value })} className="w-full border border-amber-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="e.g. 0" />
                        </div>
                      </div>
                    )}

                    <p className="font-body text-[10px] text-amber-600 mt-2">
                      {draft.useCalculator
                        ? 'Type the density and guaranteed analysis % from the label — the lbs/gal figures are calculated automatically.'
                        : 'Use the lbs-of-nutrient-per-gallon figure printed on the label.'}
                      {' '}Rate must be entered in gal/M or gal/A.
                    </p>
                  </>
                ) : (
                  <>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <FieldLabel>N %</FieldLabel>
                        <input type="number" inputMode="decimal" step="any" value={draft.n ?? ''} onChange={(e) => setDraft({ ...draft, n: e.target.value })} className="w-full border border-amber-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="e.g. 21" />
                      </div>
                      <div>
                        <FieldLabel>P %</FieldLabel>
                        <input type="number" inputMode="decimal" step="any" value={draft.p ?? ''} onChange={(e) => setDraft({ ...draft, p: e.target.value })} className="w-full border border-amber-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="e.g. 0" />
                      </div>
                      <div>
                        <FieldLabel>K %</FieldLabel>
                        <input type="number" inputMode="decimal" step="any" value={draft.k ?? ''} onChange={(e) => setDraft({ ...draft, k: e.target.value })} className="w-full border border-amber-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="e.g. 0" />
                      </div>
                    </div>
                    <p className="font-body text-[10px] text-amber-600 mt-2">From the bag label, e.g. 21-0-0 Urea = N 21, P 0, K 0. Rate must be entered in lbs/M or lbs/A.</p>
                  </>
                )}

                {/* Secondary & micronutrients — feed the full Nutrient report
                    (Ca, Mg, S and the micros). Granular = % by weight; liquid =
                    lb per gallon. Stored in guar / guarGal on the product. */}
                {(() => {
                  const liq = draft.fertForm === 'liquid'
                  const bag = liq ? (draft.guarGal || {}) : (draft.guar || {})
                  const setMic = (key, v) => setDraft((d) => ({ ...d, [liq ? 'guarGal' : 'guar']: { ...(liq ? d.guarGal : d.guar), [key]: v } }))
                  return (
                    <details className="mt-3 rounded-xl border border-amber-200 p-2.5 bg-white/60">
                      <summary className="font-body text-[11px] font-bold uppercase tracking-wide cursor-pointer" style={{ color: '#92660D' }}>Secondary &amp; micronutrients <span className="font-normal normal-case text-amber-600">— Ca, Mg, S, Fe… ({liq ? 'lb/gal' : '% by weight'})</span></summary>
                      <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 mt-2.5">
                        {MICRONUTRIENTS.map(({ key, label }) => (
                          <div key={key}>
                            <FieldLabel>{label} {liq ? 'lb/gal' : '%'}</FieldLabel>
                            <input type="number" inputMode="decimal" step="any" value={bag[key] ?? ''} onChange={(e) => setMic(key, e.target.value)} className="w-full border border-amber-200 rounded-lg px-2 py-2 text-sm font-body bg-white" placeholder="0" />
                          </div>
                        ))}
                      </div>
                      <p className="font-body text-[10px] text-amber-600 mt-2">From the guaranteed analysis on the label. Leave blank for 0.</p>
                    </details>
                  )
                })()}
              </div>
            )}

            <div className="rounded-xl p-3" style={{ backgroundColor: '#F0F6F2' }}>
              <p className="font-body text-[11px] font-bold uppercase tracking-wide mb-2" style={{ color: FERN }}>Inventory</p>
              <p className="font-body text-[10px] text-slate-500 mb-2">
                Stock is tracked in <b style={{ color: FERN }}>{draft.unit || 'oz'}</b> — set above in Default Unit. Change it there if this is wrong.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <FieldLabel>Current Stock ({draft.unit || 'oz'})</FieldLabel>
                  <div className="relative">
                    <input type="number" inputMode="decimal" step="any" value={draft.stock ?? ''} onChange={(e) => setDraft({ ...draft, stock: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 pr-12 text-sm font-body bg-white" placeholder="0" />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 font-body text-xs font-semibold text-slate-400">{draft.unit || 'oz'}</span>
                  </div>
                </div>
                <div>
                  <FieldLabel>Low Stock Alert Below</FieldLabel>
                  <div className="relative">
                    <input type="number" inputMode="decimal" step="any" value={draft.lowStockThreshold ?? ''} onChange={(e) => setDraft({ ...draft, lowStockThreshold: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 pr-12 text-sm font-body bg-white" placeholder="0 = no alert" />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 font-body text-xs font-semibold text-slate-400">{draft.unit || 'oz'}</span>
                  </div>
                </div>
              </div>
            </div>
            <div className="rounded-xl p-3" style={{ backgroundColor: '#F0FDF4' }}>
              <p className="font-body text-[11px] font-bold uppercase tracking-wide mb-1" style={{ color: '#15803D' }}>Ordering — for Early Order totals</p>
              <p className="font-body text-[10px] text-slate-500 mb-2">How this product is packaged and priced, so the Annual Program can estimate cases and cost to order.</p>
              <div className="mb-2">
                <FieldLabel>Company / brand <span className="normal-case font-normal text-slate-400">· groups the Early Order &amp; drives rebates</span></FieldLabel>
                <input value={draft.company ?? ''} onChange={(e) => setDraft({ ...draft, company: e.target.value })} list="chem-company-list" className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="e.g. Syngenta, BASF, Envu, FMC, Corteva" />
                <datalist id="chem-company-list">
                  {['Syngenta', 'BASF', 'Envu', 'FMC', 'Corteva', 'Nufarm', 'PBI-Gordon', 'SePRO', 'Prime Source', 'Quali-Pro', 'Harrell\'s', 'SiteOne', 'Andersons', 'Grigg', 'Numerator'].map((c) => <option key={c} value={c} />)}
                </datalist>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <FieldLabel>Case size</FieldLabel>
                  <input value={draft.caseSize ?? ''} onChange={(e) => setDraft({ ...draft, caseSize: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="4 x 1 Gal" />
                </div>
                <div>
                  <FieldLabel>Oz / case</FieldLabel>
                  <input type="number" inputMode="decimal" step="any" value={draft.ozPerCase ?? ''} onChange={(e) => setDraft({ ...draft, ozPerCase: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="512" />
                </div>
                <div>
                  <FieldLabel>Cost / case</FieldLabel>
                  <input type="number" inputMode="decimal" step="any" value={draft.costPerCase ?? ''} onChange={(e) => setDraft({ ...draft, costPerCase: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="$" />
                </div>
              </div>
            </div>
            <div className="rounded-xl p-3" style={{ backgroundColor: '#F8FAFC' }}>
              <p className="font-body text-[11px] font-bold uppercase tracking-wide mb-2" style={{ color: '#475569' }}>Label Facts</p>
              <div className="space-y-3">
                <div>
                  <FieldLabel>Active Ingredient{draftActives.length > 1 ? 's' : ''}</FieldLabel>
                  <div className="space-y-2">
                    {draftActives.map((a, i) => (
                      <div key={i} className="grid grid-cols-3 gap-2 items-center">
                        <input value={a.name ?? ''} onChange={(e) => setActive(i, 'name', e.target.value)} className="col-span-2 w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder={i === 0 ? 'e.g. Azoxystrobin' : 'e.g. Difenoconazole'} />
                        <div className="flex items-center gap-1">
                          <input type="number" inputMode="decimal" step="any" value={a.pct ?? ''} onChange={(e) => setActive(i, 'pct', e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="% e.g. 20.3" />
                          {draftActives.length > 1 && (
                            <button type="button" onClick={() => removeActive(i)} className="text-red-400 p-1 shrink-0" aria-label="Remove active"><X size={15} /></button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  <button type="button" onClick={addActive} className="mt-1.5 font-body text-[11px] font-bold flex items-center gap-1" style={{ color: FERN }}><Plus size={12} /> Add another active</button>
                </div>
                <div>
                  <FieldLabel>lb active / gallon (liquids)</FieldLabel>
                  <input type="number" inputMode="decimal" step="any" value={draft.aiLbGal ?? ''} onChange={(e) => setDraft({ ...draft, aiLbGal: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="from the label, e.g. 2" />
                  <p className="font-body text-[10px] text-slate-500 mt-1">For liquid products, the pounds of active ingredient per gallon (on the label/SDS). The Active-Ingredient Converter prefills this so liquids match by volume, not weight.</p>
                </div>
                <div>
                  <FieldLabel>EIQ value (environmental impact)</FieldLabel>
                  <input type="number" inputMode="decimal" step="any" value={draft.eiq ?? ''} onChange={(e) => setDraft({ ...draft, eiq: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="Cornell EIQ for the active ingredient" />
                  <p className="font-body text-[10px] text-slate-500 mt-1">Look up the active ingredient's EIQ at <span className="font-semibold">eiq.cornell-ipm.org</span>. With this + Active %, the Reports → Impact view scores your program's environmental load. Lower is better.</p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <FieldLabel>Signal Word</FieldLabel>
                    <Select value={draft.signalWord || ''} onChange={(v) => setDraft({ ...draft, signalWord: v })} options={['', 'Caution', 'Warning', 'Danger']} />
                  </div>
                  <div>
                    <FieldLabel>Re-entry (REI) {verifyTag('rei')}</FieldLabel>
                    <input value={draft.rei ?? ''} onChange={(e) => setField('rei', e.target.value)} className="w-full rounded-xl px-3 py-2.5 text-sm font-body bg-white" style={{ border: `1px solid ${draft.aiVerify?.rei ? '#EAD6A3' : '#E2E8F0'}` }} placeholder="e.g. 12 hours" />
                  </div>
                </div>
                <div className="mt-3">
                  <FieldLabel>EPA Registration # {verifyTag('epaReg')}</FieldLabel>
                  <input value={draft.epaReg ?? ''} onChange={(e) => setField('epaReg', e.target.value)} className="w-full rounded-xl px-3 py-2.5 text-sm font-body bg-white" style={{ border: `1px solid ${draft.aiVerify?.epaReg ? '#EAD6A3' : '#E2E8F0'}` }} placeholder="e.g. 100-1234 (from the label — shows on the spray record)" />
                </div>
              </div>
            </div>
            <div className="rounded-xl p-3" style={{ backgroundColor: '#F5F3FF' }}>
              <p className="font-body text-[11px] font-bold uppercase tracking-wide mb-1" style={{ color: '#7C3AED' }}>Resistance / Rotation</p>
              <p className="font-body text-[10px] text-slate-500 mb-2">The chemical group (FRAC for fungicides, HRAC herbicides, IRAC insecticides). The app warns if you spray the same group on an area again too soon.</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <FieldLabel>Chemical Group {verifyTag('moaGroup')}</FieldLabel>
                  <input value={draft.moaGroup ?? ''} onChange={(e) => setField('moaGroup', e.target.value)} className="w-full rounded-xl px-3 py-2.5 text-sm font-body bg-white" style={{ border: `1px solid ${draft.aiVerify?.moaGroup ? '#EAD6A3' : '#E2E8F0'}` }} placeholder="e.g. 11, P07, Group 4" />
                </div>
                <div>
                  <FieldLabel>Rotate After (days)</FieldLabel>
                  <input type="number" inputMode="decimal" step="1" value={draft.rotationDays ?? ''} onChange={(e) => setDraft({ ...draft, rotationDays: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="21" />
                </div>
              </div>
              {(() => {
                // Live: the moment a product reads as a PGR or DMI (its type, its
                // active ingredient, or FRAC 3), tell the user it'll feed the
                // Growth-Reg model — so they know new products are recognized.
                const k = suppressionKind(draft)
                if (!k) return null
                const m = modelForProduct(draft, k)
                return (
                  <div className="mt-2 rounded-lg px-2.5 py-2" style={{ backgroundColor: k === 'dmi' ? '#F1ECFA' : '#E8F3EC' }}>
                    <p className="font-body text-[11px] font-bold" style={{ color: k === 'dmi' ? '#6D4AC2' : FERN }}>
                      ✓ {k === 'dmi' ? 'Recognized as a DMI (FRAC 3) — also regulates growth' : 'Recognized as a growth regulator (PGR)'}
                    </p>
                    <p className="font-body text-[10px] text-slate-500 mt-0.5">
                      Feeds the Growth-Reg model automatically{m ? ` — ${m.label.split(' (')[0]} curve (~${m.gdd.green} GDD on greens; tune it in Turf → Growing Degree Days)` : ''}.
                    </p>
                  </div>
                )
              })()}
            </div>
            {['Fungicide', 'Herbicide', 'Insecticide', 'Growth Reg'].includes(draft.type) && (
              <div className="rounded-xl p-3" style={{ backgroundColor: '#F6F5F1' }}>
                <p className="font-body text-[11px] font-bold uppercase tracking-wide mb-1" style={{ color: INK_2 }}>Label yearly maximum</p>
                <p className="font-body text-[10px] text-slate-500 mb-2">The label's maximum total you may apply per year, in the product's unit (optional). Resources flags when this season's total nears it.</p>
                <input type="number" inputMode="decimal" step="any" value={draft.labelYearlyMax ?? ''} onChange={(e) => setField('labelYearlyMax', e.target.value)} className="w-48 rounded-xl px-3 py-2.5 text-sm font-body bg-white" style={{ border: '1px solid #E2E8F0' }} placeholder={`e.g. 3200 ${draft.unit || 'oz'}/yr`} />
              </div>
            )}
            {draft.type === 'Fungicide' && (
              <div className="rounded-xl p-3" style={{ backgroundColor: '#EAF3EE' }}>
                <p className="font-body text-[11px] font-bold uppercase tracking-wide mb-1" style={{ color: FERN }}>Disease Protection</p>
                <p className="font-body text-[10px] text-slate-500 mb-2">How many days this fungicide holds off disease. The Dashboard shows a shrinking bar per area and flags you before protection runs out. Leave blank to use the rotation days or a 14-day default.</p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <FieldLabel>Spray Interval (days) {verifyTag('sprayInterval')}</FieldLabel>
                    <input type="number" inputMode="decimal" step="1" value={draft.sprayInterval ?? ''} onChange={(e) => setField('sprayInterval', e.target.value)} className="w-full rounded-xl px-3 py-2.5 text-sm font-body bg-white" style={{ border: `1px solid ${draft.aiVerify?.sprayInterval ? '#EAD6A3' : '#E2E8F0'}` }} placeholder="14" />
                  </div>
                </div>
              </div>
            )}
            <div className="rounded-xl p-3" style={{ backgroundColor: '#FEF2F2' }}>
              <p className="font-body text-[11px] font-bold text-red-500 uppercase tracking-wide mb-1">Grass Safety — Avoid On</p>
              <p className="font-body text-[10px] text-slate-500 mb-2">Select grasses this product can damage (from the label). A spray sheet warns if the area has one of these.</p>
              <div className="flex flex-wrap gap-2">
                {grassTypes.map((g) => {
                  const on = (draft.avoidGrasses || []).includes(g)
                  return (
                    <button key={g} type="button" onClick={() => setDraft({ ...draft, avoidGrasses: on ? (draft.avoidGrasses || []).filter((x) => x !== g) : [...(draft.avoidGrasses || []), g] })} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full transition border" style={on ? { backgroundColor: '#DC2626', color: 'white', borderColor: '#DC2626' } : { backgroundColor: 'white', color: '#64748B', borderColor: '#E2E8F0' }}>
                      {g}
                    </button>
                  )
                })}
                {grassTypes.length === 0 && <p className="font-body text-xs text-slate-400">Add grass types in Settings → Lists first.</p>}
              </div>
            </div>

            <div className="rounded-xl p-3" style={{ backgroundColor: '#EFF6FF' }}>
              <p className="font-body text-[11px] font-bold uppercase tracking-wide mb-1" style={{ color: '#2563EB' }}>Documents — Label & SDS</p>
              <p className="font-body text-[10px] text-slate-500 mb-2">Paste the web link to this product's label and Safety Data Sheet. The crew can open them from the spray sheet and the Labels &amp; SDS screen.</p>
              <div className="space-y-2">
                <div>
                  <FieldLabel>Label link</FieldLabel>
                  <div className="flex items-stretch gap-2">
                    <input value={draft.labelUrl ?? ''} onChange={(e) => setDraft({ ...draft, labelUrl: e.target.value })} className="flex-1 min-w-0 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="https://…" inputMode="url" />
                    <button onClick={autofillOne} disabled={oneAiBusy || !(draft.labelUrl || '').trim()} title="Read this label and auto-fill the product" className="shrink-0 font-body text-xs font-bold px-4 rounded-xl flex items-center gap-1.5 text-white transition-opacity disabled:opacity-40 whitespace-nowrap" style={{ backgroundColor: FERN }}>
                      {oneAiBusy && <Loader2 size={14} className="animate-spin" />} {oneAiBusy ? 'Reading…' : 'Fill from label'}
                    </button>
                  </div>
                  <p className="font-body text-[11px] mt-1" style={{ color: INK_3 }}>Paste the label PDF link, then tap <b>Fill from label</b> — the AI reads it and fills this product exactly, instead of guessing from the name.</p>
                </div>
                <div>
                  <FieldLabel>SDS link</FieldLabel>
                  <input value={draft.sdsUrl ?? ''} onChange={(e) => setDraft({ ...draft, sdsUrl: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="https://…" inputMode="url" />
                </div>
                <div>
                  <FieldLabel>PULA bulletin link</FieldLabel>
                  <input value={draft.pulaUrl ?? ''} onChange={(e) => setDraft({ ...draft, pulaUrl: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body bg-white" placeholder="https://www.epa.gov/endangered-species/bulletins-live-two…" inputMode="url" />
                  <p className="font-body text-[10px] text-slate-400 mt-1">EPA Endangered-Species (Bulletins Live! Two) bulletin for this product. When set, the spray sheet reminds the crew to check it before applying.</p>
                </div>
              </div>
            </div>

          </div>
          <div className="flex gap-2 pt-3 mt-1 border-t border-slate-100">
            <button onClick={cancelEdit} className="flex-1 py-2.5 rounded-xl text-sm font-semibold font-body text-slate-500 border border-slate-200">Cancel</button>
            <button onClick={saveDraft} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white" style={{ backgroundColor: FOREST }}>Save Product</button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-2 items-start">
        {filtered.map((p) => (
          <div key={p.name} className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="font-body font-semibold text-sm text-slate-900 truncate">{p.name}</p>
                <span className="font-body text-[9px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wide shrink-0" style={(() => { const c = typeColorOf(p.type); return c ? { backgroundColor: c.bg, color: c.text } : { backgroundColor: '#F0F6F2', color: FERN } })()}>{p.type}</span>
                {p.aiVerify && Object.keys(p.aiVerify).length > 0 && (
                  <span className="font-body text-[9px] font-bold px-2 py-0.5 rounded-full shrink-0 inline-flex items-center gap-1" style={{ backgroundColor: '#FBF1DA', color: '#92660D' }} title="AI-filled fields not yet verified against the label">
                    <Sparkles size={9} /> Verify {Object.keys(p.aiVerify).length}
                  </span>
                )}
              </div>
              {p.activeIngredient && (
                <p className="font-body text-[11px] text-slate-500 mt-0.5 truncate" title={p.activeIngredient}>
                  {p.activeIngredient}{p.moaGroup ? <span className="text-slate-400"> · {p.moaGroup}</span> : ''}
                </p>
              )}
              <div className="flex items-center gap-3 mt-1 font-body text-[11px] text-slate-400 flex-wrap">
                <span>{Number.isFinite(Number(p.rate)) && p.rate !== '' && p.rate != null ? p.rate : '—'} {p.basis}</span>
                {(p.labelMaxM || p.labelMaxA || p.labelMinM || p.labelMinA) && (
                  <span className="text-red-400 font-medium">
                    Range: {(p.labelMinM != null && p.labelMaxM != null) ? `${p.labelMinM}–${p.labelMaxM} oz/M` : p.labelMinM != null ? `≥ ${p.labelMinM} oz/M` : p.labelMaxM != null ? `≤ ${p.labelMaxM} oz/M` : ''}
                    {(p.labelMinM || p.labelMaxM) && (p.labelMinA || p.labelMaxA) ? ' · ' : ''}
                    {(p.labelMinA || p.labelMaxA) ? `${p.labelMinA ?? '—'}–${p.labelMaxA ?? '—'} oz/A` : ''}
                  </span>
                )}
                <span className="font-semibold" style={{ color: p.lowStockThreshold > 0 && (p.stock || 0) <= p.lowStockThreshold ? '#DC2626' : '#94A3B8' }}>
                  Stock: {p.stock ?? 0} {p.unit}
                  {p.lowStockThreshold > 0 && (p.stock || 0) <= p.lowStockThreshold && ' ⚠ Low'}
                </span>
              </div>
            </div>
            <div className="flex gap-1 shrink-0">
              <button onClick={() => startEdit(p)} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full" style={{ backgroundColor: '#F0F6F2', color: FERN }}>Edit</button>
              <button onClick={() => onDeleteProduct(p.name)} className="text-red-400 p-1.5"><Trash2 size={15} /></button>
            </div>
          </div>
        ))}
        {filtered.length === 0 && (
          <div className="bg-white rounded-2xl border border-black/5 p-10 text-center text-slate-400 font-body text-sm">
            {q ? `No products match “${search.trim()}”.` : 'No products in this category yet.'}
          </div>
        )}
      </div>
    </div>
  )
}

// ── INVENTORY ─────────────────────────────────────────────────────────────
// Reconstruct a product's stock movement trail from every source that moves
// on-hand: physical counts (ground truth that resets the running balance),
// deliveries (rich + legacy), sprays pulled at sign-off, and manual
// adjustments. Also returns whether it was ever counted and how much is
// "committed" (on an approved sheet that hasn't been sprayed yet).
function round2(n) { return Math.round((Number(n) || 0) * 100) / 100 }
function buildProductMovements(product, { sheets = [], stockDeliveries = [], deliveries = [], stockAdjustments = [], invCounts = [], areas = {} }) {
  const unit = product.unit || 'oz'
  const name = product.name
  const ev = []
  invCounts.filter((c) => c.product === name).forEach((c) => {
    const to = round2(c.countedStock)
    ev.push({ key: 'c' + c.id, ts: c.countedAt, date: c.countedAt ? String(c.countedAt).slice(0, 10) : null, type: 'count', countTo: to, delta: null, label: `Counted ${to} ${unit}`, note: c.countedBy ? `by ${c.countedBy}` : '' })
  })
  stockDeliveries.forEach((d) => {
    (d.lines || []).filter((l) => l.product === name).forEach((l) => {
      const oz = Number(l.oz) || 0
      if (!oz) return
      const delta = round2(ozToStockUnit(oz, product))
      ev.push({ key: 'd' + d.id + l.id, ts: d.date, date: d.date, type: 'delivery', delta, label: `Delivery +${delta} ${unit}`, note: [d.vendor, l.kind === 'extra' ? `Extra${l.reason ? ': ' + l.reason : ''}` : 'Planned'].filter(Boolean).join(' · ') })
    })
  })
  deliveries.filter((d) => d.product === name).forEach((d) => {
    const delta = round2(convertUnits(Number(d.qty) || 0, d.unit || unit, unit))
    if (!delta) return
    ev.push({ key: 'ld' + d.id, ts: d.date, date: d.date, type: 'delivery', delta, label: `Delivery +${delta} ${unit}`, note: d.supplier || '' })
  })
  sheets.filter((s) => s.stockDeducted).forEach((s) => {
    const area = withSheetSetup(resolveArea(areas, s.area) || {}, s)
    const d = sheetDeductions(s, area).find((x) => x.name === name)
    if (!d) return
    const used = round2((d.unit === 'oz' || d.unit === 'fl oz') ? ozToStockUnit(d.total, { unit }) : convertUnits(d.total, d.unit, unit))
    if (!used) return
    const when = s.completedAt || s.date || ''
    ev.push({ key: 's' + s.id, ts: when, date: String(when).slice(0, 10), type: 'spray', delta: -used, label: `Sprayed ${used} ${unit}`, note: s.area || '' })
  })
  stockAdjustments.filter((a) => a.product === name).forEach((a) => {
    const delta = round2(a.qty)
    ev.push({ key: 'a' + a.id, ts: a.date || a.createdAt, date: a.date, type: 'adjust', delta, label: `Adjusted ${delta > 0 ? '+' : ''}${delta} ${unit}`, note: a.reason || '' })
  })
  ev.sort((x, y) => new Date(x.ts || 0) - new Date(y.ts || 0))
  let run = null
  for (const e of ev) {
    if (e.type === 'count') { run = e.countTo; e.running = run }
    else if (run != null) { run = round2(run + (e.delta || 0)); e.running = run }
    else e.running = null
  }
  const everCounted = ev.some((e) => e.type === 'count')
  // Held = committed to approved, not-yet-filed sprays — the one shared helper.
  const committed = heldForProduct(name, unit, sheets, areas)
  return { events: ev.reverse(), everCounted, committed }
}

const MOVE_TONE = {
  count: { bg: '#EEF2FF', fg: '#4338CA', label: 'Count' },
  delivery: { bg: '#E8F3EC', fg: '#2F7D4F', label: 'Delivery' },
  spray: { bg: '#FEF3DD', fg: '#92660D', label: 'Spray' },
  adjust: { bg: '#F1F5F9', fg: '#475569', label: 'Adjust' },
}

// The expandable per-product drilldown: current on hand, committed, a full
// movement log, and (managers only) a quick adjustment.
function StockMovementLog({ product, movements, manage, onAdjust }) {
  const [adjQty, setAdjQty] = useState('')
  const [adjReason, setAdjReason] = useState('')
  const [adjDate, setAdjDate] = useState(localDateISO())
  const [busy, setBusy] = useState(false)
  const unit = product.unit || 'oz'
  const { events, committed } = movements

  const submitAdj = async () => {
    const q = parseFloat(adjQty)
    if (!q || busy) return
    setBusy(true)
    await onAdjust({ product: product.name, qty: q, unit, reason: adjReason, date: adjDate })
    setBusy(false)
    setAdjQty(''); setAdjReason(''); setAdjDate(localDateISO())
  }

  return (
    <div className="border-t border-black/5 px-4 py-3 bg-slate-50/60">
      {committed > 0 && (
        <p className="font-body text-[11px] text-slate-500 mb-2">
          <span className="font-bold" style={{ color: '#92660D' }}>{round2(committed)} {unit} held</span> — on an approved spray, not yet sprayed. Available is {round2((Number(product.stock) || 0) - committed)} {unit}.
        </p>
      )}
      {events.length === 0 ? (
        <p className="font-body text-[11px] text-slate-400">No movements recorded yet.</p>
      ) : (
        <div className="space-y-1 mb-1">
          {events.map((e) => {
            const tone = MOVE_TONE[e.type] || MOVE_TONE.adjust
            return (
              <div key={e.key} className="flex items-center gap-2 py-1">
                <span className="font-body text-[9px] font-bold px-1.5 py-0.5 rounded-full uppercase tracking-wide shrink-0" style={{ backgroundColor: tone.bg, color: tone.fg }}>{tone.label}</span>
                <div className="min-w-0 flex-1">
                  <p className="font-body text-[11px] text-slate-700 truncate">{e.label}{e.note ? <span className="text-slate-400"> · {e.note}</span> : null}</p>
                </div>
                <span className="font-body text-[10px] text-slate-400 tabular-nums shrink-0">{e.date ? fmtDate(e.date) : '—'}</span>
                <span className="font-body text-[11px] font-bold tabular-nums shrink-0 w-20 text-right" style={{ color: e.running == null ? '#94A3B8' : '#1E293B' }}>{e.running == null ? '—' : `${e.running} ${unit}`}</span>
              </div>
            )
          })}
          <p className="font-body text-[9px] text-slate-400 pt-1">Running on-hand resets at each physical count and is blank before the first count.</p>
        </div>
      )}
      {manage && (
        <div className="mt-2 pt-2 border-t border-black/5">
          <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-1.5">Adjust stock</p>
          <div className="flex flex-wrap items-end gap-2">
            <div style={{ width: 92 }}>
              <input type="number" inputMode="decimal" step="any" value={adjQty} onChange={(e) => setAdjQty(e.target.value)} className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-sm font-body" placeholder={`± ${unit}`} />
            </div>
            <div style={{ width: 140 }}>
              <input type="date" value={adjDate} onChange={(e) => setAdjDate(e.target.value)} className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-sm font-body" />
            </div>
            <input value={adjReason} onChange={(e) => setAdjReason(e.target.value)} className="flex-1 min-w-[120px] border border-slate-200 rounded-lg px-2 py-1.5 text-sm font-body" placeholder="Reason (spill, write-off, miscount…)" />
            <button onClick={submitAdj} disabled={!parseFloat(adjQty) || busy} className="py-1.5 px-3 rounded-lg text-sm font-bold font-body text-white disabled:opacity-40" style={{ backgroundColor: FOREST }}>Save</button>
          </div>
          <p className="font-body text-[9px] text-slate-400 mt-1">Use a negative number to remove stock. Positive adds it back.</p>
        </div>
      )}
    </div>
  )
}

const freshLine = () => ({ id: crypto.randomUUID(), product: '', cases: '', ozPerCase: '', costPerCase: '', kind: 'planned', reason: '', linkedSheetId: null })

export function Inventory({ products, deliveries, onAddDelivery, manage = false, sheets = [], stockDeliveries = [], stockAdjustments = [], invCounts = [], onReceive, onDeleteStockDelivery, onAdjust, areas = {} }) {
  const [showForm, setShowForm] = useState(false)
  const [header, setHeader] = useState({ date: localDateISO(), vendor: '', invoice: '', note: '' })
  const [lines, setLines] = useState([freshLine()])
  const [filter, setFilter] = useState('All')
  const [expanded, setExpanded] = useState(null)
  const [histProduct, setHistProduct] = useState('all')

  const lowStock = products.filter((p) => p.lowStockThreshold > 0 && (p.stock || 0) <= p.lowStockThreshold)
  const filtered = (filter === 'All' ? products : products.filter((p) => p.type === filter))
    .slice()
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base', numeric: true }))

  // Recent sheets for the optional "bought for" link on a line.
  const sheetOpts = useMemo(() => sheets.slice()
    .sort((a, b) => new Date(b.createdAt || b.date || 0) - new Date(a.createdAt || a.date || 0))
    .slice(0, 80)
    .map((s) => ({ value: s.id, label: `${s.area || 'Sheet'} · ${s.date ? fmtDate(s.date) : ''}` })), [sheets])

  const lineOz = (l) => (Number(l.cases) || 0) * (Number(l.ozPerCase) || 0)
  const lineCost = (l) => (Number(l.cases) || 0) * (Number(l.costPerCase) || 0)
  const totalOz = lines.reduce((s, l) => s + (l.product ? lineOz(l) : 0), 0)
  const totalCost = lines.reduce((s, l) => s + (l.product ? lineCost(l) : 0), 0)
  const canSave = lines.some((l) => l.product && lineOz(l) > 0) && lines.every((l) => !(l.kind === 'extra' && l.product && lineOz(l) > 0 && !String(l.reason || '').trim()))

  const pickLineProduct = (idx, name) => {
    const p = products.find((pr) => pr.name === name)
    setLines((ls) => ls.map((l, i) => i === idx ? { ...l, product: name, ozPerCase: p?.ozPerCase ? String(p.ozPerCase) : l.ozPerCase, costPerCase: (p?.costPerCase != null && p?.costPerCase !== '') ? String(p.costPerCase) : l.costPerCase } : l))
  }
  const setLine = (idx, patch) => setLines((ls) => ls.map((l, i) => (i === idx ? { ...l, ...patch } : l)))
  const addLine = () => setLines((ls) => [...ls, freshLine()])
  const removeLine = (idx) => setLines((ls) => (ls.length > 1 ? ls.filter((_, i) => i !== idx) : ls))

  const resetForm = () => { setHeader({ date: localDateISO(), vendor: '', invoice: '', note: '' }); setLines([freshLine()]); setShowForm(false) }

  const submitReceive = async () => {
    if (!canSave || !onReceive) return
    const payload = {
      ...header,
      lines: lines.filter((l) => l.product && lineOz(l) > 0).map((l) => ({
        id: l.id, product: l.product,
        cases: Number(l.cases) || 0, ozPerCase: Number(l.ozPerCase) || 0, oz: round2(lineOz(l)),
        costPerCase: l.costPerCase === '' ? null : Number(l.costPerCase),
        kind: l.kind === 'extra' ? 'extra' : 'planned', reason: l.kind === 'extra' ? (l.reason || '') : '',
        linkedSheetId: l.linkedSheetId || null,
      })),
    }
    const ok = await onReceive(payload)
    if (ok) resetForm()
  }

  // Delivery history: rich receiving records + legacy single-line deliveries,
  // newest first, filterable by product.
  const history = useMemo(() => {
    const rich = (stockDeliveries || []).map((d) => ({
      id: d.id, ts: d.date || d.createdAt, date: d.date, vendor: d.vendor, invoice: d.invoice,
      note: d.note, lines: d.lines, legacy: false,
    }))
    const legacy = (deliveries || []).map((d) => ({
      id: 'legacy-' + d.id, ts: d.date, date: d.date, vendor: d.supplier, invoice: '',
      note: '', legacy: true,
      lines: [{ id: d.id, product: d.product, oz: null, qtyLabel: `${d.qty} ${d.unit}`, kind: 'planned', reason: '' }],
    }))
    return [...rich, ...legacy].sort((a, b) => new Date(b.ts || 0) - new Date(a.ts || 0))
  }, [stockDeliveries, deliveries])

  const histProducts = useMemo(() => {
    const set = new Set()
    history.forEach((h) => h.lines.forEach((l) => l.product && set.add(l.product)))
    return [...set].sort()
  }, [history])
  const histShown = histProduct === 'all' ? history : history.filter((h) => h.lines.some((l) => l.product === histProduct))

  const exportHistory = () => {
    const out = [['Date', 'Vendor', 'Invoice', 'Product', 'Cases', 'Oz', 'Cost/case', 'Line cost', 'Planned/Extra', 'Reason']]
    histShown.forEach((h) => h.lines.filter((l) => histProduct === 'all' || l.product === histProduct).forEach((l) => {
      out.push([h.date || '', h.vendor || '', h.invoice || '', l.product || '', l.cases ?? '', l.oz ?? (l.qtyLabel || ''),
        l.costPerCase ?? '', (l.cases != null && l.costPerCase != null) ? round2(l.cases * l.costPerCase) : '',
        l.kind === 'extra' ? 'Extra' : 'Planned', l.reason || ''])
    }))
    downloadCSV(out, `Deliveries_${localDateISO()}.csv`)
  }

  return (
    <div className="pt-6 pb-10">
      <div className="flex items-center justify-between mb-1">
        <SectionHeader title="Inventory" subtitle="Stock on hand, deliveries, and usage" noMargin />
        {manage && onReceive && (
          <button onClick={() => setShowForm(!showForm)} className="font-body text-xs font-bold px-3.5 py-2 rounded-full text-white flex items-center gap-1.5 shrink-0" style={{ backgroundColor: FOREST }}>
            <Truck size={14} /> Receive delivery
          </button>
        )}
      </div>

      {lowStock.length > 0 && (
        <div className="bg-red-50 rounded-2xl border border-red-100 p-4 mt-4 flex items-start gap-3">
          <AlertTriangle className="text-red-500 shrink-0 mt-0.5" size={16} />
          <div>
            <p className="font-body text-sm font-semibold text-red-700">{lowStock.length} product{lowStock.length !== 1 ? 's' : ''} running low</p>
            <p className="font-body text-xs text-red-500 mt-0.5">{lowStock.map((p) => p.name).join(', ')}</p>
          </div>
        </div>
      )}

      {showForm && manage && onReceive && (
        <div className="bg-white rounded-2xl border-2 p-4 mt-4 shadow-sm" style={{ borderColor: GOLD }}>
          <p className="font-display text-base font-semibold text-slate-900 mb-3">Receive a delivery</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
            <div>
              <FieldLabel>Date</FieldLabel>
              <input type="date" value={header.date} onChange={(e) => setHeader({ ...header, date: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" />
            </div>
            <div>
              <FieldLabel>Vendor</FieldLabel>
              <input value={header.vendor} onChange={(e) => setHeader({ ...header, vendor: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" placeholder="e.g. SiteOne" />
            </div>
            <div>
              <FieldLabel>Invoice #</FieldLabel>
              <input value={header.invoice} onChange={(e) => setHeader({ ...header, invoice: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" placeholder="optional" />
            </div>
          </div>

          <div className="space-y-2.5">
            {lines.map((l, idx) => {
              const prod = products.find((pr) => pr.name === l.product)
              const oz = lineOz(l)
              const stockAdd = prod && oz ? round2(ozToStockUnit(oz, prod)) : null
              return (
                <div key={l.id} className="rounded-xl border border-slate-200 p-3">
                  <div className="flex items-start gap-2">
                    <div className="flex-1 min-w-0">
                      <SearchSelect value={l.product} options={products.map((p) => p.name)} onPick={(n) => pickLineProduct(idx, n)} placeholder="Search products…" />
                    </div>
                    {lines.length > 1 && (
                      <button onClick={() => removeLine(idx)} className="shrink-0 text-slate-300 hover:text-red-500 mt-1.5" aria-label="Remove line"><X size={16} /></button>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2 mt-2">
                    <div>
                      <FieldLabel>Cases</FieldLabel>
                      <input type="number" inputMode="decimal" step="any" value={l.cases} onChange={(e) => setLine(idx, { cases: e.target.value })} className="w-full border border-slate-200 rounded-lg px-2 py-2 text-sm font-body" placeholder="e.g. 4" />
                    </div>
                    <div>
                      <FieldLabel>Oz / case</FieldLabel>
                      <input type="number" inputMode="decimal" step="any" value={l.ozPerCase} onChange={(e) => setLine(idx, { ozPerCase: e.target.value })} className="w-full border border-slate-200 rounded-lg px-2 py-2 text-sm font-body" placeholder="512" />
                    </div>
                    <div>
                      <FieldLabel>Cost / case</FieldLabel>
                      <input type="number" inputMode="decimal" step="any" value={l.costPerCase} onChange={(e) => setLine(idx, { costPerCase: e.target.value })} className="w-full border border-slate-200 rounded-lg px-2 py-2 text-sm font-body" placeholder="$" />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-2">
                    <div className="flex rounded-lg overflow-hidden border border-slate-200">
                      {['planned', 'extra'].map((k) => (
                        <button key={k} onClick={() => setLine(idx, { kind: k })} className="font-body text-[11px] font-bold px-2.5 py-1.5 transition" style={l.kind === k ? { backgroundColor: k === 'extra' ? '#92660D' : FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B' }}>
                          {k === 'extra' ? 'Extra' : 'Planned'}
                        </button>
                      ))}
                    </div>
                    {oz > 0 && (
                      <span className="font-body text-[11px] font-bold tabular-nums" style={{ color: FERN }}>
                        = {round2(oz)} oz{stockAdd != null && prod.unit !== 'oz' ? ` (${stockAdd} ${prod.unit})` : ''}{lineCost(l) > 0 ? ` · $${round2(lineCost(l)).toLocaleString('en-US')}` : ''}
                      </span>
                    )}
                    <div className="flex-1 min-w-[140px]">
                      <SearchSelect value={l.linkedSheetId || ''} options={[{ value: '', label: 'Not linked to a sheet' }, ...sheetOpts]} onPick={(v) => setLine(idx, { linkedSheetId: v || null })} sort={false} placeholder="Link to a sheet (optional)…" />
                    </div>
                  </div>
                  {l.kind === 'extra' && (
                    <input value={l.reason} onChange={(e) => setLine(idx, { reason: e.target.value })} className="w-full border border-slate-200 rounded-lg px-2 py-2 text-sm font-body mt-2" style={!String(l.reason || '').trim() && l.product && oz > 0 ? { borderColor: '#F0A742', backgroundColor: '#FFFBF2' } : {}} placeholder="Why extra? (over-ordered, re-treat, replaced spoiled stock…) — required" />
                  )}
                </div>
              )
            })}
          </div>

          <button onClick={addLine} className="font-body text-xs font-bold mt-2.5 inline-flex items-center gap-1.5" style={{ color: FOREST }}><Plus size={14} /> Add another product</button>

          <div className="mt-3">
            <FieldLabel>Note (optional)</FieldLabel>
            <input value={header.note} onChange={(e) => setHeader({ ...header, note: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-body" placeholder="e.g. backordered item to follow" />
          </div>

          {(totalOz > 0 || totalCost > 0) && (
            <div className="flex items-center justify-between mt-3 rounded-xl px-3 py-2" style={{ backgroundColor: '#F5FAF6' }}>
              <span className="font-body text-[11px] font-bold text-slate-500">Receiving {round2(totalOz).toLocaleString('en-US')} oz across {lines.filter((l) => l.product && lineOz(l) > 0).length} line{lines.filter((l) => l.product && lineOz(l) > 0).length !== 1 ? 's' : ''}</span>
              {totalCost > 0 && <span className="font-body text-sm font-bold" style={{ color: FOREST }}>${round2(totalCost).toLocaleString('en-US', { maximumFractionDigits: 0 })}</span>}
            </div>
          )}
          <p className="font-body text-[9px] text-slate-400 mt-1.5">Delivery cost is for your ordering picture only — it is never added to Finance or the Budget.</p>

          <div className="flex gap-2 pt-3">
            <button onClick={resetForm} className="flex-1 py-2.5 rounded-xl text-sm font-semibold font-body text-slate-500 border border-slate-200">Cancel</button>
            <button onClick={submitReceive} disabled={!canSave} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white disabled:opacity-40" style={{ backgroundColor: FOREST }}>Add to stock</button>
          </div>
        </div>
      )}

      <div className="flex gap-2 mt-5 mb-3 overflow-x-auto pb-1">
        {['All', ...PRODUCT_TYPES].map((t) => (
          <button key={t} onClick={() => setFilter(t)} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full whitespace-nowrap transition" style={filter === t ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>
            {t}
          </button>
        ))}
      </div>

      <p className="font-body text-xs font-bold text-slate-400 uppercase tracking-wide mb-2">Stock on Hand</p>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-2 mb-6 items-start">
        {filtered.map((p) => {
          const onHand = Number(p.stock) || 0
          const movements = buildProductMovements(p, { sheets, stockDeliveries, deliveries, stockAdjustments, invCounts, areas })
          const held = movements.committed
          const available = round2(onHand - held)
          const neverCounted = !movements.everCounted
          const needCount = onHand < 0 || neverCounted
          // Low is judged on what's actually AVAILABLE (on hand minus held).
          const low = onHand < 0 || (p.lowStockThreshold > 0 && available <= p.lowStockThreshold)
          const gal = /oz/i.test(p.unit || '') && onHand >= 128 ? ` (${(onHand / 128).toFixed(1)} gal)` : ''
          const isOpen = expanded === p.name
          return (
            <div key={p.name} className="bg-white rounded-2xl border shadow-sm overflow-hidden self-start" style={{ borderColor: low ? '#FCA5A5' : 'rgba(0,0,0,0.05)' }}>
              <button onClick={() => setExpanded(isOpen ? null : p.name)} className="w-full flex items-center justify-between p-4 text-left">
                <div className="flex items-center gap-2 min-w-0">
                  <ChevronDown size={15} style={{ transform: isOpen ? 'none' : 'rotate(-90deg)', transition: 'transform .15s', opacity: 0.5 }} className="shrink-0" />
                  <div className="min-w-0">
                    <p className="font-body font-semibold text-sm text-slate-900 truncate">{p.name}</p>
                    <p className="font-body text-[11px] text-slate-400">{p.type}{held > 0 ? <span style={{ color: '#92660D' }}> · {round2(held)} {p.unit} held</span> : ''}</p>
                  </div>
                </div>
                <div className="text-right shrink-0 pl-2">
                  {onHand < 0 ? (
                    <>
                      <p className="font-display text-base font-bold" style={{ color: '#DC2626' }}>Count needed</p>
                      <p className="font-body text-[10px] text-slate-400">tally {Math.round(onHand).toLocaleString()} {p.unit} — recount</p>
                    </>
                  ) : neverCounted ? (
                    <>
                      <p className="font-display text-base font-bold" style={{ color: '#DC2626' }}>Count needed</p>
                      <p className="font-body text-[10px] text-slate-400">never counted{onHand ? ` · tally ${round2(onHand)} ${p.unit}` : ''}</p>
                    </>
                  ) : (
                    <>
                      <p className="font-display text-xl font-bold" style={{ color: FOREST }}>{round2(onHand)}<span className="text-xs font-body font-medium text-slate-400"> {p.unit}{gal}</span></p>
                      <p className="font-body text-[10px] text-slate-400">on hand</p>
                      {held > 0 && (
                        <p className="font-body text-[10.5px] mt-0.5">
                          <span style={{ color: '#92660D' }}>{round2(held)} held</span>
                          {' · '}
                          <span className="font-bold" style={{ color: low ? '#DC2626' : FOREST }}>{round2(available)} avail</span>
                        </p>
                      )}
                      {low && <p className="font-body text-[10px] font-bold text-red-500">LOW STOCK</p>}
                    </>
                  )}
                </div>
              </button>
              {isOpen && <StockMovementLog product={p} movements={movements} manage={manage} onAdjust={onAdjust} />}
            </div>
          )
        })}
      </div>

      <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
        <p className="font-body text-xs font-bold text-slate-400 uppercase tracking-wide">Delivery history</p>
        <div className="flex items-center gap-2">
          {histProducts.length > 0 && (
            <div style={{ width: 170 }}>
              <SearchSelect value={histProduct} options={[{ value: 'all', label: 'All products' }, ...histProducts]} onPick={setHistProduct} sort={false} placeholder="Product…" />
            </div>
          )}
          {histShown.length > 0 && (
            <button onClick={exportHistory} className="font-body text-xs font-bold px-3 py-1.5 rounded-full text-white flex items-center gap-1.5 shrink-0" style={{ backgroundColor: FOREST }}><Package size={13} /> Export</button>
          )}
        </div>
      </div>
      {histShown.length === 0 ? (
        <div className="bg-white rounded-2xl border border-black/5 p-8 text-center text-slate-400 font-body text-sm">No deliveries logged yet.</div>
      ) : (
        <div className="space-y-2">
          {histShown.slice(0, 40).map((h) => {
            const shownLines = h.lines.filter((l) => histProduct === 'all' || l.product === histProduct)
            const cost = shownLines.reduce((s, l) => s + (l.cases != null && l.costPerCase != null ? l.cases * l.costPerCase : 0), 0)
            return (
              <div key={h.id} className="bg-white rounded-2xl border border-black/5 p-3.5 shadow-sm">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="min-w-0">
                    <p className="font-body text-sm font-bold text-slate-800">{h.vendor || (h.legacy ? 'Delivery' : 'Received')}</p>
                    <p className="font-body text-[11px] text-slate-400">{h.date ? fmtDate(h.date) : '—'}{h.invoice ? ` · Inv ${h.invoice}` : ''}{h.note ? ` · ${h.note}` : ''}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {cost > 0 && <span className="font-body text-sm font-bold" style={{ color: FOREST }}>${round2(cost).toLocaleString('en-US', { maximumFractionDigits: 0 })}</span>}
                    {manage && !h.legacy && onDeleteStockDelivery && (
                      <button onClick={() => { if (window.confirm('Remove this delivery and reverse the stock it added?')) onDeleteStockDelivery(stockDeliveries.find((d) => d.id === h.id)) }} className="text-slate-300 hover:text-red-500" aria-label="Remove delivery"><Trash2 size={15} /></button>
                    )}
                  </div>
                </div>
                <div className="space-y-1">
                  {shownLines.map((l) => (
                    <div key={l.id} className="flex items-center justify-between gap-2">
                      <span className="font-body text-[12px] text-slate-700 truncate">
                        {l.product}
                        {l.kind === 'extra' && <span className="font-body text-[9px] font-bold px-1.5 py-0.5 rounded-full uppercase ml-1.5" style={{ backgroundColor: '#FEF3DD', color: '#92660D' }}>Extra</span>}
                        {l.kind === 'extra' && l.reason ? <span className="text-slate-400"> · {l.reason}</span> : null}
                      </span>
                      <span className="font-body text-[12px] font-bold tabular-nums shrink-0" style={{ color: FERN }}>
                        +{l.oz != null ? `${round2(l.oz)} oz` : (l.qtyLabel || '')}{l.cases != null && l.cases !== '' ? ` · ${l.cases} cs` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
