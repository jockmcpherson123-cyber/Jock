'use client'

// ════════════════════════════════════════════════════════════════════════
//  Reports.
//
//  The Reports screen and every report it renders (nutrient, nitrogen,
//  reorder, rotation, cost, impact, product usage, spray history, days-since,
//  spares, deliveries). Moved verbatim from SprayApp.jsx — no behavior change.
// ════════════════════════════════════════════════════════════════════════

import { useState, useMemo } from 'react'
import { AlertTriangle, Check, Info, Package, Plus, ShieldCheck, Target } from 'lucide-react'
import {
  aggregateNPK, costCPMA, daysSinceByArea, downloadCSV, eiqLoad, fmtDate,
  npkDiagnostics, nutrientReport, productCosts, productUsage, programForecastByMonth,
  rotationByArea, sprayHistory, NUTRIENTS as NUT_COLS,
} from '@/lib/calc'
import { localDateISO, parseDay } from '@/lib/dates'
import * as db from '@/lib/db'
import { computeFert } from '@/lib/fert'
import { suggestedAnnualN } from '@/lib/soil'
import { sheetApplied } from '@/lib/applied'
import { FERN, FOREST, GOLD } from '@/lib/theme'
import { SearchSelect } from '@/components/pickers'
import { Card, SectionHeader } from '@/components/ui'
import { backupBinderHTML, mdaRecordBookHTML, mdaRecordBookCSV, pdfRecordHTML, seasonReportHTML } from '@/lib/print/sheetPrint'

function round2(n) { return Math.round((Number(n) || 0) * 100) / 100 }

export function Reports({ sheets, products, areas, courseInfo = {}, fertSheets = [], programApps = [], onSaveSettings, applicatorLicenses = {}, location = {}, stockDeliveries = [], deliveries = [], onAddSpareNextYear }) {
  const [view, setView] = useState('byArea')
  const [report, setReport] = useState('npk') // 'npk' | 'rotation'

  // Season filter: years that actually have sprays or granular fert, newest first
  // (default to this year if it has any, else the most recent year with data).
  // Granular fert sheets carry their application date in `appDate`, spray sheets
  // in `date` — use the right field for each or a whole season of fert reads as 0.
  const fertYear = (f) => String(f.appDate || f.date || '').slice(0, 4)
  const years = [...new Set([
    ...(sheets || []).map((s) => String(s.date || '').slice(0, 4)),
    ...(fertSheets || []).map(fertYear),
  ].filter((y) => y.length === 4))].sort().reverse()
  const thisYear = String(new Date().getFullYear())
  const [reportYear, setReportYear] = useState(years.includes(thisYear) ? thisYear : (years[0] || thisYear))

  // Every on-screen report is scoped to the selected season, so numbers never
  // leak across years. The PDF builders filter by reportYear on their own.
  const inYear = (d) => String(d || '').slice(0, 4) === reportYear
  const seasonSheets = (sheets || []).filter((s) => inYear(s.date))
  const seasonFert = (fertSheets || []).filter((f) => inYear(f.appDate || f.date))
  const npkData = aggregateNPK(seasonSheets, products, areas, seasonFert)
  const [pdfBusy, setPdfBusy] = useState(false)
  const makeSeasonReport = async () => {
    setPdfBusy(true); setExportErr('')
    try {
      const safeClub = (courseInfo.clubName || 'Club').replace(/[^a-z0-9]+/gi, '-')
      await pdfRecordHTML(seasonReportHTML(sheets, products, areas, courseInfo, reportYear, fertSheets), `Season-Report_${safeClub}_${reportYear}.pdf`)
    } catch (e) { console.error(e); setExportErr('Could not build the Season PDF. Try again, and if it keeps failing, screenshot this and send it over.') }
    setPdfBusy(false)
  }
  const [mdaBusy, setMdaBusy] = useState(false)
  const [exportErr, setExportErr] = useState('')
  const makeMdaRecord = async () => {
    setMdaBusy(true); setExportErr('')
    try {
      const safeClub = (courseInfo.clubName || 'Club').replace(/[^a-z0-9]+/gi, '-')
      await pdfRecordHTML(mdaRecordBookHTML(sheets, products, areas, courseInfo, location, applicatorLicenses, reportYear), `MDA-Record_${safeClub}_${reportYear}.pdf`)
    } catch (e) {
      // Don't swallow it — a failed record book must tell the user, not silently
      // produce nothing.
      console.error(e)
      setExportErr('Could not build the MDA Record Book. Try again, and if it keeps failing, screenshot this and send it over.')
    }
    setMdaBusy(false)
  }
  const makeMdaCsv = () => {
    setExportErr('')
    try {
      const safeClub = (courseInfo.clubName || 'Club').replace(/[^a-z0-9]+/gi, '-')
      downloadCSV(mdaRecordBookCSV(sheets, products, areas, courseInfo, location, applicatorLicenses, reportYear), `MDA-Record_${safeClub}_${reportYear}.csv`)
    } catch (e) {
      console.error(e)
      setExportErr('Could not build the MDA Record CSV. Try again, and if it keeps failing, screenshot this and send it over.')
    }
  }
  const [binderBusy, setBinderBusy] = useState(false)
  const makeBinder = async () => {
    setBinderBusy(true)
    try {
      let playbook = []
      try { playbook = await db.fetchPlaybookItems() } catch { /* binder still useful without SOPs */ }
      const safeClub = (courseInfo.clubName || 'Club').replace(/[^a-z0-9]+/gi, '-')
      await pdfRecordHTML(backupBinderHTML(products, sheets, applicatorLicenses, playbook, courseInfo, location), `Backup-Binder_${safeClub}_${localDateISO()}.pdf`)
    } catch (e) { console.error(e) }
    setBinderBusy(false)
  }

  const totalN = Math.round(npkData.reduce((s, r) => s + r.n, 0) * 100) / 100
  const totalP = Math.round(npkData.reduce((s, r) => s + r.p, 0) * 100) / 100
  const totalK = Math.round(npkData.reduce((s, r) => s + r.k, 0) * 100) / 100

  const diag = npkDiagnostics(seasonSheets, products, areas)
  const diagItems = [
    diag.missingAnalysis.length && { title: 'Missing N-P-K analysis', fix: 'Open Chemical Library → edit each product → fill in the N %, P %, K % from the bag (e.g. 21-0-0 = N 21). Until then it counts as zero.', items: diag.missingAnalysis },
    (diag.missingDensity || []).length && { title: 'Add density (lb/gal) for these liquids', fix: 'These liquid fertilizers have their N-P-K %, but a liquid needs its density (lb per gallon, on the label/SDS) to turn gallons into pounds. Open Chemical Library → edit each one → set Density. Then its nitrogen counts.', items: diag.missingDensity },
    diag.notCountedSheets.length && { title: 'Sheets not counted yet', fix: 'Reports only count sprays that have actually gone out — the sheet must be submitted, the applicator signed, and every product checked into the tank. Finish those steps for their fertilizer to show.', items: diag.notCountedSheets },
    diag.missingSqft.length && { title: 'Areas missing square footage', fix: 'Set the area size in Settings → Areas. Without it, the app can\'t work out pounds applied.', items: diag.missingSqft },
    diag.basisIssue.length && { title: 'Check the rate basis', fix: 'These fertilizers use a rate basis that doesn\'t match their form — granular needs lbs/M or lbs/A; liquid needs gal/M or gal/A. Fix the basis on the sheet or in the library.', items: diag.basisIssue },
  ].filter(Boolean)

  const byArea = {}
  npkData.forEach((r) => {
    if (!byArea[r.area]) byArea[r.area] = { area: r.area, n: 0, p: 0, k: 0, granN: 0, granP: 0, granK: 0, sqft: r.sqft, months: [] }
    byArea[r.area].n += r.n; byArea[r.area].p += r.p; byArea[r.area].k += r.k
    byArea[r.area].granN += (r.granN || 0); byArea[r.area].granP += (r.granP || 0); byArea[r.area].granK += (r.granK || 0)
    byArea[r.area].months.push(r)
  })
  const areaRows = Object.values(byArea).map((a) => {
    const perM = a.sqft > 0 ? a.sqft / 1000 : 0
    return {
      ...a, n: Math.round(a.n * 100) / 100, p: Math.round(a.p * 100) / 100, k: Math.round(a.k * 100) / 100,
      granN: Math.round(a.granN * 100) / 100, granP: Math.round(a.granP * 100) / 100, granK: Math.round(a.granK * 100) / 100,
      nPerM: perM > 0 ? Math.round((a.n / perM) * 1000) / 1000 : null,
      pPerM: perM > 0 ? Math.round((a.p / perM) * 1000) / 1000 : null,
      kPerM: perM > 0 ? Math.round((a.k / perM) * 1000) / 1000 : null,
    }
  })

  const byMonth = {}
  npkData.forEach((r) => {
    if (!byMonth[r.month]) byMonth[r.month] = { month: r.month, n: 0, p: 0, k: 0, areas: [] }
    byMonth[r.month].n += r.n; byMonth[r.month].p += r.p; byMonth[r.month].k += r.k
    byMonth[r.month].areas.push(r)
  })
  const monthRows = Object.values(byMonth)
    .map((m) => ({ ...m, n: Math.round(m.n * 100) / 100, p: Math.round(m.p * 100) / 100, k: Math.round(m.k * 100) / 100 }))
    .sort((a, b) => b.month.localeCompare(a.month))

  const exportCSV = () => {
    const rows = [['Area', 'Month', 'N (lbs)', 'P (lbs)', 'K (lbs)', 'N per 1000 sqft', 'P per 1000 sqft', 'K per 1000 sqft', 'Approved Sheets']]
    npkData.forEach((r) => rows.push([r.area, r.month, r.n, r.p, r.k, r.nPerM ?? '', r.pPerM ?? '', r.kPerM ?? '', r.sheetCount]))
    downloadCSV(rows, `NPK_Totals_${localDateISO()}.csv`)
  }

  return (
    <div className="pt-6 pb-10">
      <div className="flex items-center justify-between mb-1 flex-wrap gap-2">
        <SectionHeader title="Season Reports" subtitle="Nutrients and chemical rotation, pulled from your sprays" noMargin />
        {report === 'npk' && (
          <button onClick={exportCSV} className="font-body text-xs font-bold px-3.5 py-2 rounded-full text-white flex items-center gap-1.5 shrink-0" style={{ backgroundColor: FOREST }}>
            <Package size={14} /> Export Spreadsheet
          </button>
        )}
      </div>

      <div className="flex gap-2 mt-4 mb-1 overflow-x-auto pb-1">
        {[['npk', 'Nutrients'], ['nutrientfull', 'Nutrient Report'], ['nitrogen', 'Nitrogen vs Target'], ['reorder', 'Reorder'], ['cost', 'Cost'], ['impact', 'Impact (EIQ)'], ['rotation', 'Rotation'], ['usage', 'Product Usage'], ['history', 'Spray History'], ['spares', 'Spares'], ['deliveries', 'Deliveries'], ['since', 'Days Since']].map(([k, l]) => (
          <button key={k} onClick={() => setReport(k)} className="font-body text-xs font-bold px-3.5 py-2 rounded-full whitespace-nowrap transition" style={report === k ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>
            {l}
          </button>
        ))}
      </div>

      {report !== 'since' && (
        <div className="flex items-center gap-2 mt-2 mb-1 flex-wrap">
          <span className="font-body text-[11px] font-bold text-slate-400 uppercase tracking-wide">Season</span>
          {years.length > 0 ? (
            <div style={{ width: 110 }}>
              <SearchSelect value={reportYear} options={years} onPick={setReportYear} sort={false} placeholder="Year…" />
            </div>
          ) : (
            <span className="font-body text-xs text-slate-500">{reportYear}</span>
          )}
          <span className="font-body text-[11px] text-slate-400">— every report below shows only sprays marked as sprayed in {reportYear}.</span>
        </div>
      )}

      <div className="rounded-2xl border p-3.5 mt-4 mb-1 flex items-center justify-between gap-3 flex-wrap" style={{ backgroundColor: '#F5FAF6', borderColor: '#D8E6DC' }}>
        <div className="min-w-0">
          <p className="font-body text-sm font-bold text-slate-800">Season Report</p>
          <p className="font-body text-[11px] text-slate-500">One PDF for the board — spend, environmental impact, rotation, nutrients &amp; the full spray log.</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {years.length > 0 && (
            <div className="shrink-0" style={{ width: 110 }}>
              <SearchSelect value={reportYear} options={years} onPick={setReportYear} sort={false} placeholder="Year…" />
            </div>
          )}
          <button onClick={makeSeasonReport} disabled={pdfBusy} className="font-body text-xs font-bold px-3.5 py-2 rounded-full text-white flex items-center gap-1.5 disabled:opacity-50" style={{ backgroundColor: FOREST }}>
            <Package size={14} /> {pdfBusy ? 'Building…' : 'Season PDF'}
          </button>
          <button onClick={makeMdaRecord} disabled={mdaBusy} className="font-body text-xs font-bold px-3.5 py-2 rounded-full flex items-center gap-1.5 disabled:opacity-50 border" style={{ color: FOREST, borderColor: FOREST, backgroundColor: 'white' }}>
            <ShieldCheck size={14} /> {mdaBusy ? 'Building…' : 'MDA Record Book'}
          </button>
          <button onClick={makeMdaCsv} className="font-body text-xs font-bold px-3.5 py-2 rounded-full flex items-center gap-1.5 border" style={{ color: FOREST, borderColor: FOREST, backgroundColor: 'white' }}>
            <ShieldCheck size={14} /> MDA CSV
          </button>
        </div>
        {exportErr && <p className="font-body text-[12px] text-red-600 mt-2 w-full">{exportErr}</p>}
      </div>

      <div className="rounded-2xl border p-3.5 mb-1 flex items-center justify-between gap-3 flex-wrap" style={{ backgroundColor: '#F5FAF6', borderColor: '#D8E6DC' }}>
        <div className="min-w-0">
          <p className="font-body text-sm font-bold text-slate-800">Backup Binder</p>
          <p className="font-body text-[11px] text-slate-500">The binder an inspector or EMS crew asks for — emergency contacts &amp; SOPs, applicator licenses, every in-stock product with its EPA #, signal word, REI, label &amp; SDS links, and the last 12 months of records.</p>
        </div>
        <button onClick={makeBinder} disabled={binderBusy} className="font-body text-xs font-bold px-3.5 py-2 rounded-full flex items-center gap-1.5 disabled:opacity-50 shrink-0 text-white" style={{ backgroundColor: FOREST }}>
          <ShieldCheck size={14} /> {binderBusy ? 'Building…' : 'Backup Binder PDF'}
        </button>
      </div>

      {report === 'nutrientfull' && <NutrientFullReport sheets={seasonSheets} products={products} areas={areas} fertSheets={seasonFert} year={reportYear} courseInfo={courseInfo} />}
      {report === 'nitrogen' && <NitrogenReport sheets={seasonSheets} products={products} areas={areas} fertSheets={seasonFert} />}
      {report === 'reorder' && <ReorderReport sheets={seasonSheets} products={products} areas={areas} />}
      {report === 'cost' && <CostReport sheets={seasonSheets} products={products} areas={areas} courseInfo={courseInfo} programApps={programApps} onSaveSettings={onSaveSettings} reportYear={reportYear} />}
      {report === 'impact' && <ImpactReport sheets={seasonSheets} products={products} areas={areas} />}
      {report === 'rotation' && <RotationReport sheets={seasonSheets} products={products} />}
      {report === 'usage' && <ProductUsageReport sheets={seasonSheets} products={products} areas={areas} />}
      {report === 'history' && <SprayHistoryReport sheets={seasonSheets.filter(sheetApplied)} />}
      {report === 'spares' && <SparesReport programApps={programApps} />}
      {report === 'deliveries' && <DeliveriesReport stockDeliveries={stockDeliveries} deliveries={deliveries} sheets={seasonSheets} products={products} areas={areas} year={reportYear} onAddSpareNextYear={onAddSpareNextYear} />}
      {report === 'since' && <DaysSinceReport sheets={sheets} />}

      {report === 'npk' && (<>
      <div className="grid grid-cols-3 gap-3 mt-5 mb-5">
        <NPKStat label="Total N" value={totalN} color="#2563EB" />
        <NPKStat label="Total P" value={totalP} color="#D97706" />
        <NPKStat label="Total K" value={totalK} color="#7C3AED" />
      </div>

      {diagItems.length > 0 && (
        <div className="bg-amber-50 rounded-2xl border border-amber-200 p-4 mb-4">
          <div className="flex items-start gap-2 mb-2">
            <AlertTriangle className="text-amber-500 shrink-0 mt-0.5" size={16} />
            <p className="font-body text-sm font-bold text-amber-800">Some fertilizer isn't counting — here's why</p>
          </div>
          <div className="space-y-3">
            {diagItems.map((d) => (
              <div key={d.title}>
                <p className="font-body text-[13px] font-bold text-amber-800">{d.title}</p>
                <p className="font-body text-[11px] text-amber-700 mb-1">{d.fix}</p>
                <div className="flex flex-wrap gap-1.5">
                  {d.items.map((it) => (
                    <span key={it} className="font-body text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white text-amber-700 border border-amber-200">{it}</span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex gap-2 mb-4">
        {[['byArea', 'By Area'], ['byMonth', 'By Month']].map(([k, l]) => (
          <button key={k} onClick={() => setView(k)} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full transition" style={view === k ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>
            {l}
          </button>
        ))}
      </div>

      {npkData.length === 0 ? (
        <div className="bg-white rounded-2xl border border-black/5 p-10 text-center text-slate-400 font-body text-sm">
          No fertilizer applications marked as sprayed in {reportYear}. Mark a spray sheet with a fertilizer product as sprayed, or complete a granular fert sheet, to see totals here.
        </div>
      ) : view === 'byArea' ? (
        <div className="space-y-2">
          {areaRows.map((a) => (
            <div key={a.area} className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <p className="font-body font-semibold text-sm text-slate-900">{a.area}</p>
                {a.sqft > 0 && <p className="font-body text-[10px] text-slate-400">{a.sqft.toLocaleString()} sq ft</p>}
              </div>
              <p className="font-body text-[10px] font-bold text-slate-400 uppercase tracking-wide mb-1">Total Applied (lbs)</p>
              <div className="grid grid-cols-3 gap-2 mb-2">
                <NPKMini label="N" value={a.n} color="#2563EB" />
                <NPKMini label="P" value={a.p} color="#D97706" />
                <NPKMini label="K" value={a.k} color="#7C3AED" />
              </div>
              {(a.granN > 0 || a.granP > 0 || a.granK > 0) && (
                <p className="font-body text-[10px] text-slate-400 mb-2">of which granular (fert sheets): N {a.granN} · P {a.granP} · K {a.granK} lb · spray: N {Math.round((a.n - a.granN) * 100) / 100}</p>
              )}
              {a.nPerM !== null && (
                <>
                  <p className="font-body text-[10px] font-bold text-slate-400 uppercase tracking-wide mb-1">Per 1,000 sq ft</p>
                  <div className="grid grid-cols-3 gap-2">
                    <NPKMini label="N" value={a.nPerM} color="#2563EB" />
                    <NPKMini label="P" value={a.pPerM} color="#D97706" />
                    <NPKMini label="K" value={a.kPerM} color="#7C3AED" />
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-2">
          {monthRows.map((m) => (
            <div key={m.month} className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
              <p className="font-body font-semibold text-sm text-slate-900 mb-2">
                {parseDay(m.month + '-01').toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
              </p>
              <p className="font-body text-[10px] font-bold text-slate-400 uppercase tracking-wide mb-1">Total Applied (lbs)</p>
              <div className="grid grid-cols-3 gap-2">
                <NPKMini label="N" value={m.n} color="#2563EB" />
                <NPKMini label="P" value={m.p} color="#D97706" />
                <NPKMini label="K" value={m.k} color="#7C3AED" />
              </div>
            </div>
          ))}
        </div>
      )}
      </>)}
    </div>
  )
}

// ── NITROGEN vs TARGET ──────────────────────────────────────────────────────
// Per area, the nitrogen applied so far this season (lbs N / 1,000 sq ft) against
// a season target derived from that area's grasses (suggestedAnnualN). A spoon-
// feeding gauge: how much of the year's nitrogen budget you've put down, and how
// much is left.
// Full nutrient record in the Playbooks layout: area → month → product, with
// month totals, a per-area year total and a grand REPORT TOTAL, across all 13
// nutrients (lbs / 1,000 sq ft). Built from applied sprays + completed granular
// fert sheets. Exports a CSV that mirrors the Playbooks file.
function NutrientFullReport({ sheets, products, areas, fertSheets = [], year, courseInfo = {} }) {
  const data = useMemo(() => nutrientReport(sheets, products, areas, fertSheets, year), [sheets, products, areas, fertSheets, year])
  const fmtN = (x) => { const n = Math.round((Number(x) || 0) * 10000) / 10000; return n === 0 ? '0' : String(n) }
  const monthLabel = (ym) => { try { return new Date(ym + '-01T00:00:00').toLocaleDateString('en-US', { month: 'short' }).toUpperCase() } catch { return ym } }
  const mdy = (d) => { try { const x = new Date(d + 'T00:00:00'); return `${x.getMonth() + 1}/${x.getDate()}/${x.getFullYear()}` } catch { return d || '' } }
  const anyData = data.areas.length > 0

  const exportCSV = () => {
    const rows = []
    rows.push(['Course Name', courseInfo.clubName || ''])
    rows.push(['Report Type', 'Nutrient'])
    if (location.address) rows.push(['Address', location.address])
    rows.push(['Date Range', `01/01/${year} - 12/31/${year}`])
    rows.push([])
    rows.push(['AREA', 'DATE', 'PRODUCT', ...NUT_COLS.map((n) => n.label)])
    data.areas.forEach(({ area, months, yearTotal }) => {
      months.forEach((m) => {
        m.rows.forEach((r) => rows.push([area, mdy(r.date), r.product, ...NUT_COLS.map((n) => fmtN(r.nut[n.key]))]))
        rows.push([area.toUpperCase(), `${monthLabel(m.month)} TOTAL`, '', ...NUT_COLS.map((n) => fmtN(m.total[n.key]))])
        rows.push([])
      })
      rows.push([area.toUpperCase(), `YEAR ${year} TOTAL`, '', ...NUT_COLS.map((n) => fmtN(yearTotal[n.key]))])
    })
    rows.push(['REPORT TOTAL', '', '', ...NUT_COLS.map((n) => fmtN(data.reportTotal[n.key]))])
    downloadCSV(rows, `Nutrient_report_${year}.csv`)
  }

  const nTd = 'px-1.5 py-1 text-[11px] tabular-nums text-center border border-slate-100 whitespace-nowrap'
  return (
    <div className="mt-4">
      <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
        <p className="font-body text-[12px] text-slate-500">Pounds of each nutrient per 1,000 ft², from sprays marked as sprayed and completed granular fert sheets in {year}.</p>
        <button onClick={exportCSV} className="font-body text-xs font-bold px-3.5 py-2 rounded-full text-white flex items-center gap-1.5 shrink-0" style={{ backgroundColor: FOREST }}><Package size={14} /> Export Spreadsheet</button>
      </div>
      {!anyData ? (
        <div className="bg-white rounded-2xl border border-black/5 p-10 text-center text-slate-400 font-body text-sm">
          No applied nutrients in {year} yet. Mark fertilizer sprays as sprayed (or complete a granular fert sheet), and add each product's guaranteed analysis in the Chemical Library, to see totals here.
        </div>
      ) : (
        <div className="space-y-5">
          {data.areas.map(({ area, months, yearTotal }) => (
            <div key={area} className="bg-white rounded-2xl border border-black/5 shadow-sm overflow-x-auto">
              <p className="font-display text-base font-extrabold px-3 pt-3 pb-1" style={{ color: FOREST }}>{area}</p>
              <table className="w-full border-collapse" style={{ minWidth: 820 }}>
                <thead>
                  <tr style={{ background: '#F4F7F4' }}>
                    <th className={nTd + ' text-left'} style={{ minWidth: 150 }}>Product</th>
                    <th className={nTd}>Date</th>
                    {NUT_COLS.map((n) => <th key={n.key} className={nTd}>{n.label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {months.map((m) => [
                    ...m.rows.map((r, i) => (
                      <tr key={m.month + i}>
                        <td className={nTd + ' text-left'} style={{ color: '#1e293b' }}>{r.product}</td>
                        <td className={nTd} style={{ color: '#64748B' }}>{mdy(r.date)}</td>
                        {NUT_COLS.map((n) => <td key={n.key} className={nTd} style={{ color: r.nut[n.key] ? '#1e293b' : '#cbd5e1' }}>{fmtN(r.nut[n.key])}</td>)}
                      </tr>
                    )),
                    <tr key={m.month + ':t'} style={{ background: '#EEF3EE' }}>
                      <td className={nTd + ' text-left font-bold'} style={{ color: FOREST }} colSpan={2}>{monthLabel(m.month)} TOTAL</td>
                      {NUT_COLS.map((n) => <td key={n.key} className={nTd + ' font-bold'} style={{ color: m.total[n.key] ? FOREST : '#cbd5e1' }}>{fmtN(m.total[n.key])}</td>)}
                    </tr>,
                  ])}
                  <tr style={{ background: '#E3EFE6' }}>
                    <td className={nTd + ' text-left font-extrabold'} style={{ color: FOREST }} colSpan={2}>YEAR {year} TOTAL</td>
                    {NUT_COLS.map((n) => <td key={n.key} className={nTd + ' font-extrabold'} style={{ color: yearTotal[n.key] ? FOREST : '#cbd5e1' }}>{fmtN(yearTotal[n.key])}</td>)}
                  </tr>
                </tbody>
              </table>
            </div>
          ))}
          <div className="bg-white rounded-2xl border-2 shadow-sm overflow-x-auto" style={{ borderColor: GOLD }}>
            <table className="w-full border-collapse" style={{ minWidth: 820 }}>
              <tbody>
                <tr style={{ background: '#FBF7EA' }}>
                  <td className={nTd + ' text-left font-extrabold'} style={{ color: '#92660D', minWidth: 150 }} colSpan={2}>REPORT TOTAL</td>
                  {NUT_COLS.map((n) => <td key={n.key} className={nTd + ' font-extrabold'} style={{ color: '#92660D' }}>{fmtN(data.reportTotal[n.key])}</td>)}
                </tr>
                <tr style={{ background: '#F4F7F4' }}>
                  <td className={nTd + ' text-left'} style={{ color: '#94A3B8' }} colSpan={2}>&nbsp;</td>
                  {NUT_COLS.map((n) => <td key={n.key} className={nTd} style={{ color: '#94A3B8' }}>{n.label}</td>)}
                </tr>
              </tbody>
            </table>
          </div>
          <p className="font-body text-[10px] text-slate-400">Micros read 0 until a product's secondary / micronutrient analysis is filled in (Chemical Library → the product → Secondary &amp; micronutrients).</p>
        </div>
      )}
    </div>
  )
}

function NitrogenReport({ sheets, products, areas, fertSheets = [] }) {
  // Spray N only here — granular fert is added separately below as fertM, so we
  // must NOT also fold fertSheets into aggregateNPK or the granular N is counted
  // twice (the Round 4 regression that made this read 0.81 instead of 0.41).
  const npkData = aggregateNPK(sheets, products, areas)
  // Spray-derived N per 1,000 sq ft, per area.
  const sprayByArea = {}
  npkData.forEach((r) => {
    if (!sprayByArea[r.area]) sprayByArea[r.area] = { n: 0, sqft: r.sqft }
    sprayByArea[r.area].n += r.n
  })
  const sprayM = {}
  Object.entries(sprayByArea).forEach(([area, a]) => { sprayM[area] = a.sqft > 0 ? a.n / (a.sqft / 1000) : null })
  // Granular fert N per 1,000 sq ft, per area (applied uniformly, so its lb N/M
  // is rate × N% — add it straight onto the spray total). Counts completed sheets.
  const fertM = {}
  ;(fertSheets || []).filter((f) => f.status === 'complete').forEach((f) => { const c = computeFert(f); fertM[f.area] = (fertM[f.area] || 0) + c.nPerM })
  const allAreas = [...new Set([...Object.keys(sprayM), ...Object.keys(fertM)])]

  const rows = allAreas.map((area) => {
    const sp = sprayM[area]; const fe = fertM[area] || 0
    const perM = (sp != null || fe) ? Math.round(((sp || 0) + fe) * 100) / 100 : null
    const grasses = (areas[area]?.grasses) || []
    const target = suggestedAnnualN(grasses).n || null
    const pct = perM != null && target ? Math.round((perM / target) * 100) : null
    return { area, appliedM: perM, fertM: Math.round(fe * 100) / 100, target, pct, remaining: perM != null && target ? Math.round((target - perM) * 100) / 100 : null }
  }).sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1))

  const exportCSV = () => {
    const out = [['Area', 'N applied (lb/M)', 'of which granular fert (lb/M)', 'Season target (lb/M)', '% of target', 'Remaining (lb/M)']]
    rows.forEach((r) => out.push([r.area, r.appliedM ?? '', r.fertM ?? '', r.target ?? '', r.pct ?? '', r.remaining ?? '']))
    downloadCSV(out, `Nitrogen_vs_Target_${localDateISO()}.csv`)
  }

  const barColor = (pct) => (pct == null ? '#CBD5E1' : pct > 110 ? '#DC2626' : pct >= 85 ? '#16A34A' : pct >= 50 ? '#CA8A04' : '#3A6B4A')

  return (
    <div className="mt-3">
      <div className="flex justify-end mb-2">
        <button onClick={exportCSV} className="font-body text-[11px] font-bold px-3 py-2 rounded-full border" style={{ color: FOREST, borderColor: '#E2E8F0' }}>Export CSV</button>
      </div>
      {rows.length === 0 ? (
        <Card><p className="font-body text-sm text-slate-400 text-center py-6">No fertilizer sprays counted yet.</p></Card>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-2 items-start">
          {rows.map((r) => (
            <div key={r.area} className="bg-white rounded-2xl border border-black/5 p-3 shadow-sm">
              <div className="flex items-center justify-between mb-1.5">
                <p className="font-body text-sm font-bold text-slate-900">{r.area}</p>
                <p className="font-body text-xs text-slate-500">
                  {r.appliedM != null ? <><b style={{ color: FOREST }}>{r.appliedM}</b> of {r.target ? `${r.target}` : '—'} lb N/M{r.pct != null ? ` · ${r.pct}%` : ''}{r.fertM > 0 ? <span className="text-slate-400"> (incl. {r.fertM} granular)</span> : ''}</> : 'No area size / grass set'}
                </p>
              </div>
              <div className="h-2.5 rounded-full overflow-hidden" style={{ backgroundColor: '#EEF2F0' }}>
                <div className="h-full rounded-full" style={{ width: `${Math.min(100, r.pct || 0)}%`, backgroundColor: barColor(r.pct) }} />
              </div>
              {r.remaining != null && (
                <p className="font-body text-[11px] mt-1" style={{ color: r.remaining < 0 ? '#DC2626' : '#64748B' }}>
                  {r.remaining < 0 ? `${Math.abs(r.remaining)} lb N/M over target` : `${r.remaining} lb N/M left this season`}
                </p>
              )}
            </div>
          ))}
          <p className="font-body text-[11px] text-slate-400 mt-1">Targets come from each area's grasses (Settings → Areas). Set area size and grasses to get a target.</p>
        </div>
      )}
    </div>
  )
}

// ── REORDER LIST ────────────────────────────────────────────────────────────
// Products at or below their low-stock level, with how much you've used this
// season and a suggested order quantity (par = twice the low-stock level).
function ReorderReport({ sheets, products, areas }) {
  const [showAll, setShowAll] = useState(false)
  const usage = productUsage(sheets, products, areas)
  const usedByName = {}
  usage.forEach((u) => { usedByName[u.name] = u })

  const rows = products
    .map((p) => {
      const stock = Number(p.stock) || 0
      const low = Number(p.lowStockThreshold) || 0
      const par = low > 0 ? low * 2 : 0
      const suggest = par > 0 ? Math.max(0, Math.round((par - stock) * 10) / 10) : 0
      const cases = (p.ozPerCase > 0 && suggest > 0) ? Math.ceil(suggest / p.ozPerCase) : null
      const u = usedByName[p.name]
      return { name: p.name, type: p.type, unit: p.unit || u?.unit || 'oz', stock, low, suggest, cases, used: u ? u.total : 0, usedUnit: u?.unit || p.unit || '', needs: low > 0 && stock <= low }
    })
    .filter((r) => r.low > 0)
    .sort((a, b) => (b.needs - a.needs) || (a.stock - a.low) - (b.stock - b.low) || a.name.localeCompare(b.name))

  const needing = rows.filter((r) => r.needs)
  const shown = showAll ? rows : needing

  const exportCSV = () => {
    const out = [['Product', 'Type', 'On hand', 'Low-stock level', 'Suggested order', 'Cases (if known)', 'Used this season', 'Unit']]
    shown.forEach((r) => out.push([r.name, r.type, r.stock, r.low, r.suggest, r.cases ?? '', r.used, r.unit]))
    downloadCSV(out, `Reorder_List_${localDateISO()}.csv`)
  }

  return (
    <div className="mt-3">
      <div className="flex items-center justify-between mb-2 gap-2">
        <p className="font-body text-xs text-slate-500">{needing.length} product{needing.length !== 1 ? 's' : ''} at or below low-stock.</p>
        <div className="flex gap-2 shrink-0">
          <button onClick={() => setShowAll((v) => !v)} className="font-body text-[11px] font-bold px-3 py-2 rounded-full border" style={{ color: '#64748B', borderColor: '#E2E8F0' }}>{showAll ? 'Only low' : 'Show all tracked'}</button>
          <button onClick={exportCSV} disabled={shown.length === 0} className="font-body text-[11px] font-bold px-3 py-2 rounded-full border disabled:opacity-40" style={{ color: FOREST, borderColor: '#E2E8F0' }}>Export CSV</button>
        </div>
      </div>
      {shown.length === 0 ? (
        <Card><p className="font-body text-sm text-slate-400 text-center py-6">{rows.length === 0 ? 'Set a low-stock level on products (Chemical Library) to build a reorder list.' : 'Nothing low right now — you\'re stocked up.'}</p></Card>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-2 items-start">
          {shown.map((r) => (
            <div key={r.name} className="bg-white rounded-2xl border border-black/5 p-3 shadow-sm flex items-center gap-3" style={r.needs ? { borderColor: '#FCA5A5' } : undefined}>
              <div className="min-w-0 flex-1">
                <p className="font-body text-sm font-bold text-slate-900 truncate">{r.name} {r.needs && <span className="font-body text-[10px] font-bold px-1.5 py-0.5 rounded-full ml-1" style={{ backgroundColor: '#FEE2E2', color: '#B91C1C' }}>LOW</span>}</p>
                <p className="font-body text-[11px] text-slate-400">On hand {r.stock < 0 ? 'count needed' : r.stock} · low at {r.low} · used {Math.round(r.used * 10) / 10} {r.usedUnit} this season</p>
              </div>
              <div className="text-right shrink-0">
                <p className="font-body text-sm font-bold" style={{ color: r.suggest > 0 ? FOREST : '#94A3B8' }}>{r.suggest > 0 ? `+${r.suggest} ${r.unit}` : '—'}</p>
                {r.cases != null && <p className="font-body text-[10px] text-slate-400">≈ {r.cases} case{r.cases !== 1 ? 's' : ''}</p>}
              </div>
            </div>
          ))}
          <p className="font-body text-[11px] text-slate-400 mt-1">Suggested order tops each item back up to twice its low-stock level. Cases show when a product has "Oz/Case" set.</p>
        </div>
      )}
    </div>
  )
}

// ── ROTATION REPORT ─────────────────────────────────────────────────────────
// Per area, the chemical groups sprayed over time — repeats within the rotation
// window are flagged so you can keep modes of action rotating.
function RotationReport({ sheets, products }) {
  const byArea = rotationByArea(sheets, products)
  const areas = Object.keys(byArea).sort()
  const taggedCount = products.filter((p) => (p.moaGroup || '').trim()).length

  return (
    <div className="mt-4">
      {taggedCount === 0 && (
        <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-100 p-3 mb-3">
          <AlertTriangle size={15} className="text-amber-500 shrink-0 mt-0.5" />
          <p className="font-body text-[11px] text-amber-700">No products have a chemical group set yet. Add each product's group (FRAC/HRAC/IRAC) in the Chemical Library → Resistance / Rotation, and this fills in from your sprays.</p>
        </div>
      )}
      {areas.length === 0 ? (
        <div className="bg-white rounded-2xl border border-black/5 p-10 text-center text-slate-400 font-body text-sm">
          No sprays with a chemical group yet. Approve or complete a sheet whose products have a group set.
        </div>
      ) : (
        <div className="space-y-3">
          {areas.map((area) => (
            <div key={area} className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
              <p className="font-body font-semibold text-sm text-slate-900 mb-2">{area}</p>
              <div className="space-y-1.5">
                {byArea[area].map((e, i) => (
                  <div key={i} className="flex items-center gap-2.5">
                    <span className="font-body text-[11px] text-slate-400 w-14 shrink-0">{e.date ? fmtDate(e.date) : '—'}</span>
                    <span className="font-body text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0" style={e.tooSoon ? { backgroundColor: '#FEE2E2', color: '#B91C1C' } : { backgroundColor: '#F0F6F2', color: FERN }}>
                      Group {e.group}
                    </span>
                    <span className="font-body text-[12px] text-slate-700 truncate flex-1">{e.product}</span>
                    {e.tooSoon && (
                      <span className="font-body text-[10px] font-semibold text-red-600 shrink-0">⚠ {e.prev.days}d after Group {e.group}</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="font-body text-[10px] text-slate-400 mt-3">Red = the same chemical group hit this area again within its rotation window (default 21 days, or the product's “Rotate After” setting). Rotate modes of action to slow resistance.</p>
    </div>
  )
}

// ── PRODUCT USAGE REPORT ────────────────────────────────────────────────────
// How much of each product actually went out (from approved/completed sheets).
// ── COST / BUDGET REPORT ────────────────────────────────────────────────────
// What the program has actually cost, from applied amounts × case pricing.
function CostReport({ sheets, products, areas, courseInfo = {}, programApps = [], onSaveSettings, reportYear }) {
  const [view, setView] = useState('product') // 'product' | 'area' | 'month'
  const data = productCosts(sheets, products, areas)
  const cpma = costCPMA(sheets, products, areas)
  const forecast = programForecastByMonth(programApps, products, areas)
  // Planned (program) vs actual, by month — union of both series.
  const monthCompare = (() => {
    const m = {}
    data.byMonth.forEach((r) => { (m[r.month] ||= { month: r.month, actual: 0, planned: 0 }).actual = r.cost })
    forecast.byMonth.forEach((r) => { (m[r.month] ||= { month: r.month, actual: 0, planned: 0 }).planned = r.cost })
    return Object.values(m).sort((a, b) => a.month.localeCompare(b.month))
  })()
  const cmpMax = Math.max(1, ...monthCompare.flatMap((r) => [r.actual, r.planned]))
  const hasForecast = forecast.byMonth.length > 0
  const money = (n) => `$${(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  const money0 = (n) => `$${Math.round(n || 0).toLocaleString('en-US')}`
  const monthLabel = (m) => { const [y, mm] = m.split('-'); return new Date(Number(y), Number(mm) - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) }

  // ── Budget layer ───────────────────────────────────────────────────────────
  // One annual chemical budget (persisted in course settings) benchmarked
  // against THIS calendar year's spend, with a pace read and a year-end
  // projection so you know early if you're tracking over.
  const budget = Number(courseInfo.sprayBudget) || 0
  const nowY = new Date().getFullYear()
  const spentThisYear = data.byMonth
    .filter((r) => r.month.startsWith(String(nowY)))
    .reduce((s, r) => s + r.cost, 0)
  const totalApps = data.rows.reduce((s, r) => s + r.apps, 0)
  const costPerApp = totalApps > 0 ? data.totalCost / totalApps : null
  // Fraction of the year elapsed (day-of-year ÷ 365), for the pace comparison.
  const startY = new Date(nowY, 0, 1)
  const yearFrac = Math.min(1, Math.max(0.02, (Date.now() - startY.getTime()) / (365 * 86400000)))
  const projected = spentThisYear > 0 ? spentThisYear / yearFrac : 0
  const pctUsed = budget > 0 ? spentThisYear / budget : null
  // Pace: spend fraction vs year fraction. >1.1 over pace, <0.9 under, else on.
  const paceRatio = budget > 0 ? pctUsed / yearFrac : null
  const paceLabel = paceRatio == null ? '' : paceRatio > 1.1 ? 'Over pace' : paceRatio < 0.9 ? 'Under budget' : 'On pace'
  const paceColor = paceRatio == null ? FERN : paceRatio > 1.1 ? '#DC2626' : paceRatio < 0.9 ? FERN : '#92660D'
  const overBudget = budget > 0 && spentThisYear > budget
  // The budget tracker benchmarks THIS year's spend/pace, so it's meaningless
  // when a past season is selected — hide it then. (This is the reports budget
  // read-out, not the Finance section.)
  const isThisYear = String(reportYear) === String(nowY)

  const [editBudget, setEditBudget] = useState(false)
  const [budgetDraft, setBudgetDraft] = useState('')
  const [savingBudget, setSavingBudget] = useState(false)
  const openBudget = () => { setBudgetDraft(budget ? String(budget) : ''); setEditBudget(true) }
  async function commitBudget() {
    if (!onSaveSettings) { setEditBudget(false); return }
    setSavingBudget(true)
    const val = budgetDraft === '' ? null : Math.max(0, Math.round(Number(budgetDraft) || 0))
    try { await onSaveSettings({ courseInfo: { ...courseInfo, sprayBudget: val } }) } catch { /* parent toasts */ }
    setSavingBudget(false)
    setEditBudget(false)
  }

  const lists = {
    product: data.rows.map((r) => ({ key: r.name, label: r.name, sub: `${r.apps} application${r.apps !== 1 ? 's' : ''}${r.type ? ` · ${r.type}` : ''}`, cost: r.cost })),
    area: data.byArea.map((r) => {
      const sqft = Number(areas[r.area]?.sqft) || (Number(areas[r.area]?.acres) ? Number(areas[r.area].acres) * 43560 : 0)
      const sub = sqft ? `${money(r.cost / (sqft / 1000))}/M · ${money0(r.cost / (sqft / 43560))}/ac` : 'no size set'
      return { key: r.area, label: r.area, sub, cost: r.cost }
    }),
    month: data.byMonth.map((r) => ({ key: r.month, label: monthLabel(r.month), sub: '', cost: r.cost })),
  }
  const rows = lists[view]
  const max = Math.max(1, ...rows.map((r) => r.cost))

  const exportCSV = () => {
    const out = [['Product', 'Type', 'Applications', 'Cost ($)']]
    data.rows.forEach((r) => out.push([r.name, r.type, r.apps, r.cost]))
    out.push([])
    out.push(['Area', 'Cost ($)', 'Sq ft', 'Cost / 1,000 sq ft ($)', 'Cost / acre ($)'])
    data.byArea.forEach((r) => {
      const sqft = Number(areas[r.area]?.sqft) || (Number(areas[r.area]?.acres) ? Number(areas[r.area].acres) * 43560 : 0)
      out.push([r.area, r.cost, Math.round(sqft) || '', sqft ? Math.round((r.cost / (sqft / 1000)) * 100) / 100 : '', sqft ? Math.round((r.cost / (sqft / 43560)) * 100) / 100 : ''])
    })
    out.push([])
    out.push(['Month', 'Cost ($)'])
    data.byMonth.forEach((r) => out.push([r.month, r.cost]))
    out.push([])
    out.push(['Total', data.totalCost])
    downloadCSV(out, `Spray_Costs_${localDateISO()}.csv`)
  }

  const hasData = data.rows.length > 0
  return (
    <div className="mt-4">
      <div className="rounded-2xl p-4 text-white shadow-sm mb-4 flex items-end justify-between" style={{ backgroundColor: FOREST }}>
        <div>
          <p className="font-body text-[11px] font-bold uppercase tracking-wide opacity-70">Total Spent (sprayed)</p>
          <p className="font-display text-3xl font-bold mt-0.5">{money(data.totalCost)}</p>
        </div>
        {hasData && (
          <button onClick={exportCSV} className="font-body text-xs font-bold px-3.5 py-2 rounded-full flex items-center gap-1.5 shrink-0" style={{ backgroundColor: GOLD, color: FOREST }}>
            <Package size={14} /> Export
          </button>
        )}
      </div>

      {/* Annual budget tracker — only for the current year */}
      {isThisYear && (
      <div className="bg-white rounded-2xl border border-black/5 shadow-sm p-4 mb-4">
        <div className="flex items-center justify-between gap-3 mb-2">
          <div className="min-w-0">
            <p className="font-body text-[11px] font-bold uppercase tracking-wide text-slate-400">{nowY} Chemical Budget</p>
            {budget > 0 ? (
              <p className="font-display text-2xl font-bold text-slate-900 mt-0.5">
                {money0(spentThisYear)} <span className="font-body text-sm font-medium text-slate-400">of {money0(budget)}</span>
              </p>
            ) : (
              <p className="font-body text-sm text-slate-500 mt-1">Set a budget to track spend against it.</p>
            )}
          </div>
          {onSaveSettings && (
            <button onClick={openBudget} className="font-body text-xs font-bold px-3 py-1.5 rounded-full shrink-0 border" style={{ color: FOREST, borderColor: '#D8E6DC', backgroundColor: '#F5FAF6' }}>
              {budget > 0 ? 'Edit' : 'Set budget'}
            </button>
          )}
        </div>

        {budget > 0 && (
          <>
            <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden mb-2">
              <div className="h-full rounded-full transition-all" style={{ width: `${Math.min(100, Math.round((pctUsed || 0) * 100))}%`, backgroundColor: overBudget ? '#DC2626' : paceColor }} />
            </div>
            <div className="flex items-center justify-between flex-wrap gap-x-4 gap-y-1">
              <span className="font-body text-[12px] font-bold" style={{ color: paceColor }}>
                {Math.round((pctUsed || 0) * 100)}% used · {paceLabel}
              </span>
              <span className="font-body text-[12px] text-slate-500">
                {overBudget ? <>Over by <b className="text-red-600">{money0(spentThisYear - budget)}</b></> : <>{money0(budget - spentThisYear)} left</>}
              </span>
            </div>
            <div className="flex items-center gap-4 mt-2.5 pt-2.5 border-t border-black/5">
              <div>
                <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400">Projected year-end</p>
                <p className="font-display text-base font-bold mt-0.5" style={{ color: projected > budget ? '#DC2626' : FOREST }}>{money0(projected)}</p>
              </div>
              {costPerApp != null && (
                <div className="pl-4 border-l border-black/5">
                  <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400">Avg cost / application</p>
                  <p className="font-display text-base font-bold text-slate-900 mt-0.5">{money(costPerApp)}</p>
                </div>
              )}
            </div>
            <p className="font-body text-[10px] text-slate-400 mt-2">Pace compares spend so far against how much of the year has passed ({Math.round(yearFrac * 100)}% in). Projection = this year's spend ÷ that fraction. Counts approved &amp; completed sprays only.</p>
          </>
        )}
        {budget === 0 && costPerApp != null && (
          <div className="mt-1 pt-2.5 border-t border-black/5">
            <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400">Avg cost / application</p>
            <p className="font-display text-base font-bold text-slate-900 mt-0.5">{money(costPerApp)}</p>
          </div>
        )}
      </div>
      )}

      {/* Cost per 1,000 sq ft / acre — month- and year-to-date (Playbooks "CPMA") */}
      {(cpma.ytd.total > 0 || cpma.mtd.total > 0) && (
        <div className="bg-white rounded-2xl border border-black/5 shadow-sm p-4 mb-4">
          <p className="font-body text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-2">Cost per area · normalized</p>
          <div className="grid grid-cols-2 gap-3">
            {[['This month', cpma.mtd], ['This year', cpma.ytd]].map(([label, w]) => (
              <div key={label} className="rounded-xl p-3" style={{ backgroundColor: '#F5FAF6' }}>
                <p className="font-body text-[10px] font-bold uppercase tracking-wide text-slate-400">{label}</p>
                <p className="font-display text-xl font-bold text-slate-900 mt-0.5">{money0(w.total)}</p>
                <p className="font-body text-[11px] text-slate-500 mt-0.5">
                  {w.per1000 != null ? <>{money(w.per1000)}<span className="text-slate-400">/M</span></> : '—'}
                  {w.perAcre != null && <> · {money0(w.perAcre)}<span className="text-slate-400">/ac</span></>}
                </p>
              </div>
            ))}
          </div>
          <p className="font-body text-[10px] text-slate-400 mt-2">Per 1,000 sq ft (/M) and per acre (/ac), using each sprayed area's size from Settings. Counts sprays that have gone out. Switch to the Area view below for a per-area breakdown.</p>
        </div>
      )}

      {editBudget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(26,26,22,0.45)' }} onClick={() => setEditBudget(false)}>
          <div className="bg-white rounded-2xl border-2 p-4 shadow-2xl w-full max-w-xs" style={{ borderColor: FOREST }} onClick={(e) => e.stopPropagation()}>
            <p className="font-display text-base font-semibold text-slate-900 mb-1">{nowY} chemical budget</p>
            <p className="font-body text-xs text-slate-400 mb-3">Your target spend on spray products for the year. Leave blank to turn the tracker off.</p>
            <div className="flex items-center gap-2">
              <span className="font-body text-lg font-semibold text-slate-500">$</span>
              <input type="number" step="1" min="0" inputMode="numeric" autoFocus value={budgetDraft} onChange={(e) => setBudgetDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') commitBudget() }} className="flex-1 border border-slate-200 rounded-xl px-3 py-2.5 text-base font-body" placeholder="e.g. 120000" />
            </div>
            <div className="flex gap-2 mt-4">
              <button onClick={() => setEditBudget(false)} className="flex-1 py-2.5 rounded-xl text-sm font-semibold font-body text-slate-500 border border-slate-200">Cancel</button>
              <button onClick={commitBudget} disabled={savingBudget} className="flex-1 py-2.5 rounded-xl text-sm font-bold font-body text-white disabled:opacity-50" style={{ backgroundColor: FOREST }}>{savingBudget ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
        </div>
      )}

      {data.missing.length > 0 && (
        <div className="bg-amber-50 rounded-2xl border border-amber-200 p-4 mb-4">
          <div className="flex items-start gap-2 mb-1.5">
            <AlertTriangle className="text-amber-500 shrink-0 mt-0.5" size={16} />
            <p className="font-body text-sm font-bold text-amber-800">Some products aren't priced yet</p>
          </div>
          <p className="font-body text-[11px] text-amber-700 mb-2">Add a case price and case size (oz per case) in Chemical Library so these count toward the total.</p>
          <div className="flex flex-wrap gap-1.5">
            {data.missing.map((m) => <span key={m} className="font-body text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white text-amber-700 border border-amber-200">{m}</span>)}
          </div>
        </div>
      )}

      {!hasData ? (
        <div className="bg-white rounded-2xl border border-black/5 p-10 text-center text-slate-400 font-body text-sm">
          No priced sprays yet. Add case pricing in Chemical Library and approve a sheet to see costs here.
        </div>
      ) : (
        <>
          <div className="flex gap-2 mb-3">
            {[['product', 'By Product'], ['area', 'By Area'], ['month', 'By Month']].map(([k, l]) => (
              <button key={k} onClick={() => setView(k)} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full transition" style={view === k ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>
                {l}
              </button>
            ))}
          </div>
          {view === 'month' && hasForecast ? (
            <>
              <div className="flex items-center gap-4 mb-2 px-1">
                <span className="flex items-center gap-1.5 font-body text-[11px] font-semibold text-slate-500"><span className="inline-block w-3 h-2 rounded-sm" style={{ backgroundColor: FERN }} /> Actual</span>
                <span className="flex items-center gap-1.5 font-body text-[11px] font-semibold text-slate-500"><span className="inline-block w-3 h-2 rounded-sm" style={{ backgroundColor: GOLD }} /> Planned (program)</span>
              </div>
              <div className="space-y-2">
                {monthCompare.map((r) => {
                  const over = r.actual > r.planned && r.planned > 0
                  return (
                    <div key={r.month} className="bg-white rounded-2xl border border-black/5 p-3.5 shadow-sm">
                      <div className="flex items-center justify-between gap-3 mb-1.5">
                        <p className="font-body text-sm font-semibold text-slate-800 truncate">{monthLabel(r.month)}</p>
                        <p className="font-body text-[12px] shrink-0">
                          <span className="font-display font-bold text-slate-900">{money(r.actual)}</span>
                          <span className="text-slate-400"> / {money(r.planned)}</span>
                          {over && <span className="font-bold text-red-600"> · over</span>}
                        </p>
                      </div>
                      <div className="space-y-1">
                        <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${Math.max(2, Math.round((r.actual / cmpMax) * 100))}%`, backgroundColor: FERN }} /></div>
                        <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${Math.max(2, Math.round((r.planned / cmpMax) * 100))}%`, backgroundColor: GOLD }} /></div>
                      </div>
                    </div>
                  )
                })}
              </div>
              {forecast.missing.length > 0 && (
                <p className="font-body text-[10px] text-slate-400 mt-2">Planned line skips unpriced products: {forecast.missing.join(', ')}. The forecast prices one application pass per planned spray.</p>
              )}
            </>
          ) : (
            <div className="space-y-2">
              {rows.map((r) => (
                <div key={r.key} className="bg-white rounded-2xl border border-black/5 p-3.5 shadow-sm">
                  <div className="flex items-center justify-between gap-3 mb-1.5">
                    <div className="min-w-0">
                      <p className="font-body text-sm font-semibold text-slate-800 truncate">{r.label}</p>
                      {r.sub && <p className="font-body text-[11px] text-slate-400">{r.sub}</p>}
                    </div>
                    <p className="font-display text-base font-bold text-slate-900 shrink-0">{money(r.cost)}</p>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${Math.max(3, Math.round((r.cost / max) * 100))}%`, backgroundColor: FERN }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

// ── IMPACT (EIQ) REPORT ──────────────────────────────────────────────────────
// A relative environmental-load score for the pesticide program (Cornell EIQ
// Field Use Rating), rolled up by product / area / month. Lower is better.
function ImpactReport({ sheets, products, areas }) {
  const [view, setView] = useState('product') // 'product' | 'area' | 'month'
  const data = eiqLoad(sheets, products, areas)
  const num = (n) => (n || 0).toLocaleString('en-US')
  const monthLabel = (m) => { const [y, mm] = m.split('-'); return new Date(Number(y), Number(mm) - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) }

  const lists = {
    product: data.rows.map((r) => ({ key: r.name, label: r.name, sub: `${r.apps} application${r.apps !== 1 ? 's' : ''}${r.type ? ` · ${r.type}` : ''}`, load: r.load })),
    area: data.byArea.map((r) => ({ key: r.area, label: r.area, sub: '', load: r.load })),
    month: data.byMonth.map((r) => ({ key: r.month, label: monthLabel(r.month), sub: '', load: r.load })),
  }
  const rows = lists[view]
  const max = Math.max(1, ...rows.map((r) => r.load))

  const exportCSV = () => {
    const out = [['Product', 'Type', 'Applications', 'EIQ load']]
    data.rows.forEach((r) => out.push([r.name, r.type, r.apps, r.load]))
    out.push([]); out.push(['Area', 'EIQ load'])
    data.byArea.forEach((r) => out.push([r.area, r.load]))
    out.push([]); out.push(['Month', 'EIQ load'])
    data.byMonth.forEach((r) => out.push([r.month, r.load]))
    out.push([]); out.push(['Total', data.total])
    downloadCSV(out, `EIQ_Impact_${localDateISO()}.csv`)
  }

  const hasData = data.rows.length > 0
  return (
    <div className="mt-4">
      <div className="rounded-2xl p-4 text-white shadow-sm mb-4 flex items-end justify-between" style={{ backgroundColor: FERN }}>
        <div>
          <p className="font-body text-[11px] font-bold uppercase tracking-wide opacity-80">Season environmental load (EIQ)</p>
          <p className="font-display text-3xl font-bold mt-0.5">{num(data.total)}</p>
          <p className="font-body text-[10px] opacity-80 mt-0.5">Relative score — lower is better. Compare month to month and year to year.</p>
        </div>
        {hasData && (
          <button onClick={exportCSV} className="font-body text-xs font-bold px-3.5 py-2 rounded-full flex items-center gap-1.5 shrink-0" style={{ backgroundColor: GOLD, color: FOREST }}>
            <Package size={14} /> Export
          </button>
        )}
      </div>

      <div className="flex items-start gap-2 rounded-xl bg-slate-50 border border-slate-100 p-3 mb-3">
        <Info size={15} className="text-slate-400 shrink-0 mt-0.5" />
        <p className="font-body text-[11px] text-slate-500">EIQ = Cornell's Environmental Impact Quotient — a public measure of a pesticide's risk to applicators, consumers, and wildlife. The score here is <b>EIQ × active % × amount applied</b>, summed across your sprays. It's for comparison over time, not an absolute safety limit. Fertilizers and wetting agents aren't scored.</p>
      </div>

      {data.missing.length > 0 && (
        <div className="bg-amber-50 rounded-2xl border border-amber-200 p-4 mb-4">
          <div className="flex items-start gap-2 mb-1.5">
            <AlertTriangle className="text-amber-500 shrink-0 mt-0.5" size={16} />
            <p className="font-body text-sm font-bold text-amber-800">Some products aren't scored yet</p>
          </div>
          <p className="font-body text-[11px] text-amber-700 mb-2">Add an EIQ value and Active % in Chemical Library (look the active ingredient up at eiq.cornell-ipm.org) so these count.</p>
          <div className="flex flex-wrap gap-1.5">
            {data.missing.map((m) => <span key={m} className="font-body text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white text-amber-700 border border-amber-200">{m}</span>)}
          </div>
        </div>
      )}

      {!hasData ? (
        <div className="bg-white rounded-2xl border border-black/5 p-10 text-center text-slate-400 font-body text-sm">
          No scored sprays yet. Add EIQ values in Chemical Library and approve a pesticide spray to see impact here.
        </div>
      ) : (
        <>
          <div className="flex gap-2 mb-3">
            {[['product', 'By Product'], ['area', 'By Area'], ['month', 'By Month']].map(([k, l]) => (
              <button key={k} onClick={() => setView(k)} className="font-body text-xs font-semibold px-3 py-1.5 rounded-full transition" style={view === k ? { backgroundColor: FOREST, color: 'white' } : { backgroundColor: 'white', color: '#64748B', border: '1px solid rgba(0,0,0,0.08)' }}>
                {l}
              </button>
            ))}
          </div>
          <div className="space-y-2">
            {rows.map((r) => (
              <div key={r.key} className="bg-white rounded-2xl border border-black/5 p-3.5 shadow-sm">
                <div className="flex items-center justify-between gap-3 mb-1.5">
                  <div className="min-w-0">
                    <p className="font-body text-sm font-semibold text-slate-800 truncate">{r.label}</p>
                    {r.sub && <p className="font-body text-[11px] text-slate-400">{r.sub}</p>}
                  </div>
                  <p className="font-display text-base font-bold text-slate-900 shrink-0">{num(r.load)}</p>
                </div>
                <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${Math.max(3, Math.round((r.load / max) * 100))}%`, backgroundColor: GOLD }} />
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function ProductUsageReport({ sheets, products, areas }) {
  const rows = productUsage(sheets, products, areas)
  const exportCSV = () => {
    const out = [['Product', 'Type', 'Applications', 'Total applied', 'Unit']]
    rows.forEach((r) => out.push([r.name, r.type, r.apps, r.total, r.unit]))
    downloadCSV(out, `Product_Usage_${localDateISO()}.csv`)
  }
  return (
    <div className="mt-4">
      {rows.length === 0 ? (
        <div className="bg-white rounded-2xl border border-black/5 p-10 text-center text-slate-400 font-body text-sm">No sprays recorded yet. Approve or complete a sheet to see usage.</div>
      ) : (
        <>
          <div className="flex justify-end mb-2">
            <button onClick={exportCSV} className="font-body text-xs font-bold px-3.5 py-2 rounded-full text-white flex items-center gap-1.5" style={{ backgroundColor: FOREST }}><Package size={14} /> Export</button>
          </div>
          <div className="space-y-2">
            {rows.map((r) => {
              const areasUsed = Object.entries(r.byArea).sort((a, b) => b[1] - a[1])
              return (
                <div key={r.name} className="bg-white rounded-2xl border border-black/5 p-3 shadow-sm">
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-body text-sm font-semibold text-slate-800 truncate">{r.name}</p>
                      <p className="font-body text-[11px] text-slate-400">{r.apps} application{r.apps !== 1 ? 's' : ''}{r.type ? ` · ${r.type}` : ''}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-display text-lg font-bold text-slate-900 leading-none">{r.total.toLocaleString()}</p>
                      <p className="font-body text-[9px] uppercase tracking-wide text-slate-400 mt-0.5">{r.unit} applied</p>
                    </div>
                  </div>
                  {areasUsed.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {areasUsed.map(([area, amt]) => (
                        <span key={area} className="font-body text-[10px] px-2 py-0.5 rounded-full" style={{ backgroundColor: '#F0F6F2', color: FERN }}>{area}: {Math.round(amt * 10) / 10} {r.unit}</span>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

// ── SPRAY HISTORY REPORT ────────────────────────────────────────────────────
function SprayHistoryReport({ sheets }) {
  const [area, setArea] = useState('all')
  const all = sprayHistory(sheets)
  const areaNames = [...new Set(all.map((h) => h.area))].sort()
  const rows = area === 'all' ? all : all.filter((h) => h.area === area)
  const exportCSV = () => {
    const out = [['Date', 'Area', 'Applicator', 'Status', 'Tanks', 'Products']]
    rows.forEach((h) => out.push([h.date || '', h.area, h.operator, h.status, h.tanks, h.products.join('; ')]))
    downloadCSV(out, `Spray_History_${localDateISO()}.csv`)
  }
  return (
    <div className="mt-4">
      <div className="flex gap-2 mb-3 overflow-x-auto pb-1 items-center">
        <div className="shrink-0" style={{ width: 170 }}>
          <SearchSelect value={area} options={[{ value: 'all', label: 'All areas' }, ...areaNames]} onPick={setArea} sort={false} placeholder="Area…" />
        </div>
        <button onClick={exportCSV} className="font-body text-xs font-bold px-3.5 py-1.5 rounded-full text-white flex items-center gap-1.5 shrink-0" style={{ backgroundColor: FOREST }}><Package size={13} /> Export</button>
      </div>
      {rows.length === 0 ? (
        <div className="bg-white rounded-2xl border border-black/5 p-10 text-center text-slate-400 font-body text-sm">No sprays to show.</div>
      ) : (
        <div className="space-y-2">
          {rows.map((h) => (
            <div key={h.id} className="bg-white rounded-2xl border border-black/5 p-3 shadow-sm">
              <div className="flex items-center gap-2 mb-1">
                <span className="font-body text-xs font-bold text-slate-900">{h.area}</span>
                <span className="font-body text-[9px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wide" style={h.status === 'Sprayed' ? { backgroundColor: '#E8F3EC', color: FERN } : h.status === 'approved' ? { backgroundColor: '#E8F3EC', color: FERN } : { backgroundColor: '#FEF3DD', color: '#92660D' }}>{h.status}</span>
                <span className="font-body text-[11px] text-slate-400 ml-auto">{h.date ? fmtDate(h.date) : '—'}</span>
              </div>
              <p className="font-body text-[11px] text-slate-500 truncate">{h.products.join(', ') || 'No products'}</p>
              {h.operator && <p className="font-body text-[10px] text-slate-400 mt-0.5">By {h.operator}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── DAYS SINCE LAST SPRAY ───────────────────────────────────────────────────
function DaysSinceReport({ sheets }) {
  const rows = daysSinceByArea(sheets)
  return (
    <div className="mt-4">
      {rows.length === 0 ? (
        <div className="bg-white rounded-2xl border border-black/5 p-10 text-center text-slate-400 font-body text-sm">No sprays recorded yet.</div>
      ) : (
        <div className="space-y-2">
          {rows.map((r) => (
            <div key={r.area} className="bg-white rounded-2xl border border-black/5 p-3 shadow-sm flex items-center justify-between">
              <div>
                <p className="font-body text-sm font-semibold text-slate-800">{r.area}</p>
                <p className="font-body text-[11px] text-slate-400">Last sprayed {r.date ? fmtDate(r.date) : '—'}</p>
              </div>
              <div className="text-right">
                <p className="font-display text-lg font-bold leading-none" style={{ color: r.days > 30 ? '#B91C1C' : '#1E293B' }}>{r.days}</p>
                <p className="font-body text-[9px] uppercase tracking-wide text-slate-400 mt-0.5">days ago</p>
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="font-body text-[10px] text-slate-400 mt-3">Days since each area's most recent approved or completed spray. Red past 30 days.</p>
    </div>
  )
}

// ── SPARES ──────────────────────────────────────────────────────────────────
// Spare sprays are contingency applications planned against an area but left
// undated. When one is "used" it becomes a dated planned spray (kind flips to
// 'planned') but keeps spareUsed + spareGroup so its lineage is traceable here.
// This report shows, per area, every spare: those still on the shelf (unused)
// and those that were pulled (used, with the date and products).
function spareRate(a) {
  const perA = (a.basis || '').endsWith('/ A')
  const n = perA ? a.rateOzA : a.rateOzM
  if (n == null || n === '') return ''
  return `${Number(n).toFixed(2)} ${a.basis || 'oz / M'}`
}

function SparesReport({ programApps = [] }) {
  const [area, setArea] = useState('all')
  const spares = (programApps || []).filter((a) => a.kind === 'spare' || a.spareUsed)
  const areaNames = [...new Set(spares.map((a) => a.area || '—'))].sort()
  const scoped = area === 'all' ? spares : spares.filter((a) => (a.area || '—') === area)

  // Group rows that belong to the same spare (shared spareGroup; singletons key
  // on their own id).
  const groupsByArea = {}
  scoped.forEach((a) => {
    const ar = a.area || '—'
    const gk = a.spareGroup || a.id
    groupsByArea[ar] = groupsByArea[ar] || {}
    const g = (groupsByArea[ar][gk] = groupsByArea[ar][gk] || {
      key: gk, area: ar, title: a.spareTitle || 'Spare', used: false, usedDate: null, products: [],
    })
    if (a.spareUsed) { g.used = true; g.usedDate = a.plannedDate || g.usedDate }
    if (a.product) g.products.push({ name: a.product, rate: spareRate(a) })
  })

  const areaBlocks = Object.keys(groupsByArea).sort().map((ar) => {
    const groups = Object.values(groupsByArea[ar]).sort((a, b) => Number(a.used) - Number(b.used) || a.title.localeCompare(b.title))
    return { area: ar, groups, unused: groups.filter((g) => !g.used).length, used: groups.filter((g) => g.used).length }
  })

  return (
    <div className="mt-4">
      <div className="flex gap-2 mb-3 overflow-x-auto pb-1 items-center">
        <div className="shrink-0" style={{ width: 170 }}>
          <SearchSelect value={area} options={[{ value: 'all', label: 'All areas' }, ...areaNames]} onPick={setArea} sort={false} placeholder="Area…" />
        </div>
      </div>
      {areaBlocks.length === 0 ? (
        <div className="bg-white rounded-2xl border border-black/5 p-10 text-center text-slate-400 font-body text-sm">
          No spare sprays yet. Add spares from the Annual Program to keep contingency products on the shelf.
        </div>
      ) : (
        <div className="space-y-3">
          {areaBlocks.map((b) => (
            <div key={b.area} className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <p className="font-body font-semibold text-sm text-slate-900">{b.area}</p>
                <p className="font-body text-[10px] text-slate-400">{b.unused} on shelf · {b.used} used</p>
              </div>
              <div className="space-y-2">
                {b.groups.map((g) => (
                  <div key={g.key} className="rounded-xl border p-2.5" style={{ borderColor: g.used ? '#D8E6DC' : 'rgba(0,0,0,0.06)', backgroundColor: g.used ? '#F5FAF6' : '#FAFAFA' }}>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-body text-xs font-bold text-slate-900">{g.title}</span>
                      <span className="font-body text-[9px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wide" style={g.used ? { backgroundColor: '#E8F3EC', color: FERN } : { backgroundColor: '#FEF3DD', color: '#92660D' }}>
                        {g.used ? `Used ${g.usedDate ? fmtDate(g.usedDate) : ''}`.trim() : 'On shelf'}
                      </span>
                    </div>
                    {g.products.length > 0 ? (
                      <div className="space-y-0.5">
                        {g.products.map((p, i) => (
                          <div key={i} className="flex items-center justify-between gap-2">
                            <span className="font-body text-[11px] text-slate-600 truncate">{p.name}</span>
                            {p.rate && <span className="font-body text-[10px] text-slate-400 tabular-nums shrink-0">{p.rate}</span>}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="font-body text-[11px] text-slate-400">No products</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="font-body text-[10px] text-slate-400 mt-3">Spares are contingency sprays kept on the shelf per area. A spare that's been used shows the date it was pulled.</p>
    </div>
  )
}

// ── DELIVERIES ────────────────────────────────────────────────────────────
// A season view of stock bought vs sprayed, from the receiving records and the
// sprays marked applied. Deliveries are split Planned vs Extra (with Extra
// grouped by reason) so over-ordering is visible. Separate from Finance — the
// cost shown here is for ordering only and never feeds Budget.
function appliedToOz(total, unit) {
  const n = Number(total) || 0
  if (!n) return 0
  switch (unit) {
    case 'gal': return n * 128
    case 'qt': return n * 32
    case 'pt': return n * 16
    case 'L': return n * 33.814
    case 'ml': return n / 29.5735
    case 'lbs': return n * 16
    case 'kg': return n * 35.274
    case 'g': return n / 28.3495
    default: return n // oz / fl oz / unknown
  }
}

function DeliveriesReport({ stockDeliveries = [], deliveries = [], sheets = [], products = [], areas = {}, year, onAddSpareNextYear }) {
  const inYear = (d) => !year || String(d || '').slice(0, 4) === String(year)
  const [spared, setSpared] = useState({})
  const addSpare = async (name) => {
    if (!onAddSpareNextYear || spared[name] === 'busy') return
    setSpared((s) => ({ ...s, [name]: 'busy' }))
    const ok = await onAddSpareNextYear(name, year)
    setSpared((s) => ({ ...s, [name]: ok ? 'done' : undefined }))
  }

  const data = useMemo(() => {
    const byProduct = {} // name -> { planned, extra, used, cost }
    const ensure = (name) => (byProduct[name] = byProduct[name] || { name, planned: 0, extra: 0, used: 0, cost: 0 })
    const extraByReason = {}

    ;(stockDeliveries || []).filter((d) => inYear(d.date)).forEach((d) => {
      (d.lines || []).forEach((l) => {
        if (!l.product) return
        const oz = Number(l.oz) || 0
        const row = ensure(l.product)
        if (l.kind === 'extra') {
          row.extra += oz
          const r = String(l.reason || '').trim() || 'No reason given'
          extraByReason[r] = (extraByReason[r] || 0) + oz
        } else {
          row.planned += oz
        }
        if (l.cases != null && l.costPerCase != null) row.cost += (Number(l.cases) || 0) * (Number(l.costPerCase) || 0)
      })
    })
    // Legacy single-line deliveries count as planned receipts.
    ;(deliveries || []).filter((d) => inYear(d.date)).forEach((d) => {
      if (!d.product) return
      ensure(d.product).planned += appliedToOz(d.qty, d.unit)
    })
    // Used this season, from sprays marked applied.
    productUsage(sheets, products, areas).forEach((u) => {
      ensure(u.name).used += appliedToOz(u.total, u.unit)
    })

    const rows = Object.values(byProduct).map((r) => {
      const received = round2(r.planned + r.extra)
      return { ...r, planned: round2(r.planned), extra: round2(r.extra), used: round2(r.used), received, left: round2(received - r.used), cost: round2(r.cost) }
    }).sort((a, b) => b.received - a.received || a.name.localeCompare(b.name))

    const reasons = Object.entries(extraByReason).map(([reason, oz]) => ({ reason, oz: round2(oz) })).sort((a, b) => b.oz - a.oz)
    const totals = rows.reduce((t, r) => ({ received: t.received + r.received, extra: t.extra + r.extra, used: t.used + r.used, cost: t.cost + r.cost }), { received: 0, extra: 0, used: 0, cost: 0 })
    return { rows, reasons, totals }
  }, [stockDeliveries, deliveries, sheets, products, areas, year])

  const exportCSV = () => {
    const out = [['Product', 'Planned (oz)', 'Extra (oz)', 'Received (oz)', 'Used (oz)', 'Left (oz)', 'Cost']]
    data.rows.forEach((r) => out.push([r.name, r.planned, r.extra, r.received, r.used, r.left, r.cost ? r.cost.toFixed(2) : '']))
    downloadCSV(out, `Deliveries_${year || ''}_${localDateISO()}.csv`)
  }

  return (
    <div className="mt-4">
      <div className="grid grid-cols-3 gap-3 mb-4">
        <div className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
          <p className="font-display text-2xl font-bold" style={{ color: FOREST }}>{Math.round(data.totals.received).toLocaleString()}</p>
          <p className="font-body text-[11px] text-slate-400 mt-0.5">oz received</p>
        </div>
        <div className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
          <p className="font-display text-2xl font-bold" style={{ color: '#92660D' }}>{Math.round(data.totals.extra).toLocaleString()}</p>
          <p className="font-body text-[11px] text-slate-400 mt-0.5">oz extra</p>
        </div>
        <div className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
          <p className="font-display text-2xl font-bold text-slate-900">{data.totals.cost > 0 ? `$${Math.round(data.totals.cost).toLocaleString()}` : '—'}</p>
          <p className="font-body text-[11px] text-slate-400 mt-0.5">spend (not in Budget)</p>
        </div>
      </div>

      {data.rows.length === 0 ? (
        <div className="bg-white rounded-2xl border border-black/5 p-10 text-center text-slate-400 font-body text-sm">
          No deliveries received in {year}. Receive a delivery from the Inventory screen to see it here.
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between mb-2">
            <p className="font-body text-xs font-bold text-slate-400 uppercase tracking-wide">By product</p>
            <button onClick={exportCSV} className="font-body text-xs font-bold px-3 py-1.5 rounded-full text-white flex items-center gap-1.5" style={{ backgroundColor: FOREST }}><Package size={13} /> Export</button>
          </div>
          <div className="bg-white rounded-2xl border border-black/5 overflow-hidden shadow-sm mb-5">
            <div className="grid grid-cols-5 gap-1 px-3 py-2 bg-slate-50 border-b border-black/5">
              {['Product', 'Planned', 'Extra', 'Used', 'Left'].map((h, i) => (
                <span key={h} className={`font-body text-[10px] font-bold uppercase tracking-wide text-slate-400 ${i === 0 ? '' : 'text-right'}`}>{h}</span>
              ))}
            </div>
            {data.rows.map((r) => {
              const canSpare = onAddSpareNextYear && (r.left > 0 || r.extra > 0)
              return (
                <div key={r.name} className="px-3 py-2.5 border-b border-black/5 last:border-0">
                  <div className="grid grid-cols-5 gap-1 items-center">
                    <span className="font-body text-[12px] font-semibold text-slate-800 truncate">{r.name}</span>
                    <span className="font-body text-[12px] text-slate-600 text-right tabular-nums">{r.planned.toLocaleString()}</span>
                    <span className="font-body text-[12px] text-right tabular-nums" style={{ color: r.extra > 0 ? '#92660D' : '#CBD5E1' }}>{r.extra ? r.extra.toLocaleString() : '—'}</span>
                    <span className="font-body text-[12px] text-slate-600 text-right tabular-nums">{r.used.toLocaleString()}</span>
                    <span className="font-body text-[12px] font-bold text-right tabular-nums" style={{ color: r.left < 0 ? '#DC2626' : FERN }}>{r.left.toLocaleString()}</span>
                  </div>
                  {canSpare && (
                    <div className="flex justify-end mt-1">
                      {spared[r.name] === 'done' ? (
                        <span className="font-body text-[10px] font-bold" style={{ color: FERN }}>✓ Added to {Number(year) + 1} spares</span>
                      ) : (
                        <button onClick={() => addSpare(r.name)} disabled={spared[r.name] === 'busy'} className="font-body text-[10px] font-bold inline-flex items-center gap-1 disabled:opacity-50" style={{ color: FOREST }}>
                          <Plus size={11} /> Add to {Number(year) + 1} as a spare
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          {data.reasons.length > 0 && (
            <>
              <p className="font-body text-xs font-bold text-slate-400 uppercase tracking-wide mb-2">Extra by reason</p>
              <div className="bg-white rounded-2xl border border-black/5 overflow-hidden shadow-sm mb-2">
                {data.reasons.map((r) => (
                  <div key={r.reason} className="flex items-center justify-between px-4 py-2.5 border-b border-black/5 last:border-0">
                    <span className="font-body text-[12px] text-slate-700">{r.reason}</span>
                    <span className="font-body text-[12px] font-bold tabular-nums" style={{ color: '#92660D' }}>{r.oz.toLocaleString()} oz</span>
                  </div>
                ))}
              </div>
            </>
          )}
          <p className="font-body text-[10px] text-slate-400 mt-2">Planned = received on a planned order line; Extra = added outside the plan (with a reason). Left = received − used this season. Amounts in each product's ounce (fl oz for liquids, weight oz for dry).</p>
        </>
      )}
    </div>
  )
}

function NPKStat({ label, value, color }) {
  return (
    <div className="bg-white rounded-2xl border border-black/5 p-4 shadow-sm">
      <p className="font-display text-2xl font-bold" style={{ color }}>{value}</p>
      <p className="font-body text-[11px] text-slate-400 mt-0.5">{label} (lbs)</p>
    </div>
  )
}

function NPKMini({ label, value, color }) {
  return (
    <div className="rounded-xl px-2 py-2 text-center" style={{ backgroundColor: `${color}12` }}>
      <p className="font-body text-[10px] font-bold uppercase" style={{ color }}>{label}</p>
      <p className="font-display text-base font-bold" style={{ color }}>{value}</p>
    </div>
  )
}
