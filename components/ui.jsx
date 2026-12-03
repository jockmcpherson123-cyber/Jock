// ════════════════════════════════════════════════════════════════════════
//  Shared UI primitives.
//
//  The small form / layout building blocks reused across the app's feature
//  screens. Kept in a neutral module so feature components (Reports, Settings,
//  the sheet editor, …) can import them without importing SprayApp itself.
//  Moved verbatim from SprayApp.jsx — markup and styles are unchanged.
// ════════════════════════════════════════════════════════════════════════

import { FOREST, INK_2 } from '@/lib/theme'
import { SearchSelect } from '@/components/pickers'

const GOLD_SOFT = '#B9982F' // toned-down gold for decorative hairlines

export function Card({ children }) {
  return <div className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">{children}</div>
}

export function FieldLabel({ children, noMargin }) {
  return <label className={`spa-field-label font-body text-[11px] font-bold text-slate-400 uppercase tracking-wide block ${noMargin ? '' : 'mb-1.5'}`}>{children}</label>
}

// Every dropdown in the app is a type-to-search picker (see components/pickers).
export function Select({ value, onChange, options, placeholder }) {
  return <SearchSelect value={value} options={options} onPick={onChange} placeholder={placeholder || 'Search…'} />
}

export function InfoChip({ label, value }) {
  return (
    <div>
      <p className="font-body text-[9px] uppercase text-slate-400">{label}</p>
      <p className="font-body text-xs font-bold text-slate-700">{value}</p>
    </div>
  )
}

export function SectionHeader({ title, subtitle, noMargin }) {
  return (
    <div className={noMargin ? '' : 'mb-3'}>
      <h2 className="font-display text-lg font-semibold" style={{ color: FOREST }}>{title}</h2>
      {/* short gold rule under each heading — the club-stationery signature */}
      <div className="mt-1 h-px" style={{ width: 26, backgroundColor: GOLD_SOFT }} />
      {subtitle && <p className="font-body text-xs mt-1.5" style={{ color: INK_2 }}>{subtitle}</p>}
    </div>
  )
}
