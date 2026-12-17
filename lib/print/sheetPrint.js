// ════════════════════════════════════════════════════════════════════════
//  Spray-record print & PDF templates.
//
//  Pure HTML builders for the spray record, tank label, season report, MDA
//  record book, backup binder and intern training sheet, plus the shared
//  browser print / PDF-export helpers they feed. Extracted verbatim from
//  SprayApp.jsx — no behavior change; the design and output are identical.
// ════════════════════════════════════════════════════════════════════════

import {
  tankBreakdown, effectiveTanks, sheetLineAmts, sprayRateGalAc,
  productCosts, eiqLoad, aggregateNPK, rotationByArea, fmtDate,
} from '@/lib/calc'
import { sortByMixOrder } from '@/lib/defaults'
import { sheetApplied } from '@/lib/applied'
import { todayET, parseDay } from '@/lib/dates'

export function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
}
// Parse a re-entry interval string ("12 hours", "2 days") to hours, or null.
function reiHours(str) {
  const m = String(str || '').match(/(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|d|day|days)/i)
  if (!m) return null
  const n = parseFloat(m[1])
  return /^d/i.test(m[2]) ? n * 24 : n
}
export function sheetRecordHTML(sheet, area = {}, products = [], sheetTargets = [], courseInfo = {}, location = {}) {

  // Whole-area model: the total already covers the entire area (full tanks + the
  // derived partial), so it needs no extra add-on. Amt/tank shows one full tank.
  const bdR = tankBreakdown(area.sqft, area.waterRate, area.galTank, effectiveTanks(sheet, area))
  const hasPartial = bdR.remainderGal > 0.05 && area.galTank
  const perTankSqftR = bdR.sqftPerTank > 0 ? bdR.sqftPerTank : (area.sqft || 0)
  const rows = sortByMixOrder((sheet.products || []).filter((p) => p.product), (p) => products.find((pr) => pr.name === p.product), courseInfo.mixOrder).map((p) => {
    const prodInfo = products.find((pr) => pr.name === p.product) || {}
    const { amt, unit, total } = sheetLineAmts(parseFloat(p.rate), p.basis, bdR, perTankSqftR, p.forceGal)
    return { ...p, amt, total, unit, epaReg: prodInfo.epaReg, ai: prodInfo.activeIngredient, rei: prodInfo.rei, signalWord: prodInfo.signalWord }
  })
  // Restricted-entry summary: the longest REI on the sheet, and — if signed off
  // with a parseable interval — the time the area is clear to re-enter.
  const maxRei = rows.reduce((mx, p) => { const h = reiHours(p.rei); return h != null && h > mx ? h : mx }, 0)
  const longestReiLabel = (rows.find((p) => reiHours(p.rei) === maxRei) || {}).rei || ''
  const w = sheet.weather || {}

  // ── Restyled record — matches the app's card aesthetic (see training sheet).
  const FOR = '#16291F', MUT = '#8A8984', LN = '#E2E0DB', GLD = '#C9A84C'
  const g = (v) => (v == null || v === '' ? '—' : esc(v))
  const acres = area.sqft ? (area.sqft / 43560).toFixed(2) : null
  const niceDate = (() => { try { return new Date(sheet.date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) } catch { return sheet.date } })()
  const card = `background:#fff;border:1px solid ${LN};border-radius:12px`

  const specCell = (l, v) => `<td style="padding:6px 12px;vertical-align:middle;white-space:nowrap"><span style="font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:${MUT}">${esc(l)}</span> <span style="font-size:13px;font-weight:700;color:${FOR};margin-left:6px">${g(v)}</span></td>`
  const weatherStr = [w.temp ? `${esc(w.temp)}°F` : null, w.wind ? `${esc(w.wind)} mph ${esc(w.windDir || '')}`.trim() : null, w.humidity ? `${esc(w.humidity)}% RH` : null].filter(Boolean).join(' · ') || '—'
  const tanksStr = `${esc(bdR.fullTanks || sheet.tanks || 0)}${area.galTank ? ` × ${esc(area.galTank)} gal` : ''}${hasPartial ? ` + ${esc(bdR.remainderGal)} gal` : ''}`

  const productRows = rows.map((p, i) => {
    const meta = [p.target && String(p.target).trim() && `For: ${esc(p.target)}`, p.ai && `AI ${esc(p.ai)}`, p.epaReg && `EPA ${esc(p.epaReg)}`, p.rei && `REI ${esc(p.rei)}`, p.signalWord && esc(p.signalWord)].filter(Boolean).join(' · ')
    return `<tr>
      <td style="padding:8px 0;border-top:1px solid #EDEBE5">
        <div style="font-size:14px;font-weight:700;color:${FOR}">${i + 1}. ${esc(p.product)}</div>
        ${meta ? `<div style="font-size:10px;color:${MUT};margin-top:1px">${meta}</div>` : ''}
      </td>
      <td style="padding:8px 0;border-top:1px solid #EDEBE5;text-align:right;white-space:nowrap">
        <span style="display:inline-block;min-width:96px;text-align:right;font-size:12px">${esc(p.rate)} ${esc(p.basis || '')}</span>
        <span style="display:inline-block;min-width:80px;text-align:right;font-size:12px">${p.amt ?? '—'} ${esc(p.unit || '')}</span>
        <span style="display:inline-block;min-width:72px;text-align:right;font-size:14px;font-weight:700;color:${FOR}">${p.total ?? '—'} ${esc(p.unit || '')}</span>
      </td></tr>`
  }).join('')

  const approved = sheet.status === 'approved'
  const statusPill = approved
    ? `<span style="display:inline-block;font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#2E7D46;background:#E3F1E8;border:1px solid #B9DCC6;border-radius:999px;padding:5px 12px">✓ Approved</span>`
    : `<span style="display:inline-block;font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#92660D;background:#FBF1DA;border:1px solid #EAD6A3;border-radius:999px;padding:5px 12px">Pending approval</span>`

  let reiTxt = ''
  if (maxRei > 0) {
    let clear = ''
    if (sheet.completedAt) { const t = new Date(new Date(sheet.completedAt).getTime() + maxRei * 3600000); clear = ` Keep posted until ${esc(t.toLocaleString())}.` }
    reiTxt = `<b>Restricted entry — ${esc(longestReiLabel || `${maxRei} hours`)}.</b> Do not allow entry until the interval has passed.${clear} `
  }

  const sigArea = (v) => v ? `<img src="${v}" style="height:32px;max-width:100%;display:block;margin:6px 0 3px" />` : `<div style="border-bottom:1px solid #C7C5BE;height:26px;margin:6px 0 3px"></div>`
  const appliedDate = sheet.completedAt ? new Date(sheet.completedAt).toLocaleString() : '—'
  const approvedDate = sheet.directorDate ? new Date(sheet.directorDate).toLocaleString() : '—'
  const submitted = sheet.createdAt ? `Submitted by ${esc(sheet.operator || '—')} · ${esc(new Date(sheet.createdAt).toLocaleDateString())}` : ''
  const partialNote = hasPartial ? `<div style="font-size:10px;color:${MUT};margin:6px 0 0">Mix as ${esc(bdR.fullTanks)} full tank${bdR.fullTanks !== 1 ? 's' : ''} + a ${esc(bdR.remainderGal)} gal partial. Totals cover the whole area.</div>` : ''
  const instr = (sheet.instructions && String(sheet.instructions).trim()) ? `<div style="font-size:11px;color:#5B6160;margin-bottom:10px"><b style="color:${FOR}">Instructions:</b> ${esc(sheet.instructions)}</div>` : ''

  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#1A1A16;background:#F7F5EF;padding:18px">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:10px">
      <div>
        <div style="font-size:10px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:${GLD}">${esc(courseInfo.clubName || 'Golf Club')} · Spray Record</div>
        <div style="font-size:26px;font-weight:800;color:${FOR};line-height:1.05">${g(sheet.area)}</div>
        <div style="font-size:12px;color:${MUT};margin-top:2px">${esc(niceDate)}</div>
        ${location.address ? `<div style="font-size:11px;color:${MUT};margin-top:1px">${esc(courseInfo.clubName ? courseInfo.clubName + ' · ' : '')}${esc(location.address)}</div>` : ''}
      </div>
      <div style="text-align:right">${statusPill}</div>
    </div>

    <div style="${card};padding:2px;margin-bottom:10px"><table style="width:100%;border-collapse:collapse"><tbody>
      <tr>${specCell('Applicator', sheet.operator)}${specCell('Tanks', tanksStr)}${specCell('Nozzle', area.nozzle)}</tr>
      <tr>${specCell('PSI', area.psi)}${specCell('Spray Rate', sprayRateGalAc(area) != null ? `${sprayRateGalAc(area)} gal/ac` : null)}${specCell('Sq Ft', area.sqft ? Number(area.sqft).toLocaleString() : null)}</tr>
      <tr>${specCell('Acres', acres)}${specCell('Weather', weatherStr)}<td style="padding:6px 12px"><span style="font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:${MUT}">Target</span> <span style="font-size:13px;font-weight:700;color:${FOR};margin-left:6px">${esc(sheetTargets.join(' · ') || '—')}</span></td></tr>
    </tbody></table></div>

    <div style="${card};padding:6px 14px 8px;margin-bottom:10px">
      <table style="width:100%;border-collapse:collapse"><tbody>
        <tr><td style="font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:${MUT};padding:8px 0 4px">Product</td>
        <td style="text-align:right;font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:${MUT};padding:8px 0 4px">
          <span style="display:inline-block;min-width:96px;text-align:right">Rate</span><span style="display:inline-block;min-width:80px;text-align:right">Amt/Tank</span><span style="display:inline-block;min-width:72px;text-align:right">Total</span></td></tr>
        ${productRows}
      </tbody></table>
      ${partialNote}
    </div>

    ${instr}
    <div style="border:1px solid #E7C8A6;background:#FBF1E5;border-radius:10px;padding:9px 12px;margin-bottom:8px;font-size:11px;color:#7A4E1E">${reiTxt}Check ALL nozzles before leaving the maintenance area · calculate rates BEFORE filling the sprayer.</div>
    <div style="font-size:11px;color:#5B6160;margin-bottom:10px"><b style="color:${FOR}">PPE:</b> ${esc((sheet.ppe || []).join(' · ') || '—')}</div>

    <div style="display:flex;gap:10px">
      <div style="flex:1;${card};padding:11px 14px">
        <div style="font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:${MUT};margin-bottom:4px">Applicator</div>
        <div style="font-size:14px;font-weight:700;color:${FOR}">${g(sheet.completedBy || sheet.operator)}</div>
        ${sigArea(sheet.applicatorSignature)}
        <div style="font-size:10px;color:${MUT}">Signature</div>
        <div style="font-size:11px;color:#1A1A16;margin-top:8px">Pesticide Lic # ${g(sheet.applicatorPesticideLicense)} &nbsp;·&nbsp; Fert Lic # ${g(sheet.applicatorFertilizerLicense)}</div>
        <div style="font-size:11px;color:#1A1A16;margin-top:3px">Applied ${esc(appliedDate)}</div>
      </div>
      <div style="flex:1;${card};padding:11px 14px">
        <div style="font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:${MUT};margin-bottom:4px">Director approval</div>
        <div style="font-size:14px;font-weight:700;color:${FOR}">${g(sheet.directorSig)}</div>
        ${sigArea(sheet.directorSignature)}
        <div style="font-size:10px;color:${MUT}">Signature</div>
        <div style="font-size:11px;color:#1A1A16;margin-top:8px">Approved ${esc(approvedDate)}</div>
      </div>
    </div>

    <div style="border:1px solid ${LN};border-radius:8px;background:#fff;padding:7px 12px;margin-top:10px;font-size:9.5px;color:${MUT};text-align:center">
      Maryland pesticide application record — keep this record on file at least <b style="color:${FOR}">2 years</b> (COMAR 15.05.01) and make it available to the Maryland Department of Agriculture on request.
    </div>
    <p style="font-size:9px;color:${MUT};margin-top:6px;text-align:center">${submitted ? esc(submitted) + ' · ' : ''}${esc(courseInfo.clubName || '')} — Spray Record · printed ${esc(new Date().toLocaleDateString())} · Sheet ID ${esc(sheet.id)}</p>
  </div>`
}

// Tank / secondary-container label — what to stick on a filled sprayer or mix
// container. A filled tank is legally a secondary container and must identify
// its contents + hazards. Compact card: the mix, active ingredients, signal
// word, REI, site, who mixed it and when, plus a QR to the product label.
export function tankLabelHTML(sheet, area = {}, products = [], sheetTargets = [], courseInfo = {}, qrImg = '') {
  const FOR = '#16291F', MUT = '#6B6F6C', LN = '#D8D6D0', GLD = '#C9A84C'
  const esc2 = (v) => (v == null || v === '' ? '' : esc(v))
  const rank = { Danger: 3, Warning: 2, Caution: 1 }
  const rows = (sheet.products || []).filter((p) => p.product).map((p) => products.find((pr) => pr.name === p.product) || { name: p.product })
  let signal = ''
  rows.forEach((pr) => { if ((rank[pr.signalWord] || 0) > (rank[signal] || 0)) signal = pr.signalWord })
  const maxRei = rows.reduce((mx, pr) => { const h = reiHours(pr.rei); return h != null && h > mx ? h : mx }, 0)
  const reiStr = maxRei > 0 ? (rows.find((pr) => reiHours(pr.rei) === maxRei) || {}).rei || `${maxRei} hours` : ''
  const niceDate = (() => { try { return new Date((sheet.date || '') + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) } catch { return sheet.date || '' } })()
  const applied = sheet.completedAt ? new Date(sheet.completedAt).toLocaleString() : niceDate
  const signalColor = signal === 'Danger' ? '#B3261E' : signal === 'Warning' ? '#9A6B12' : '#2E7D46'

  const prodList = rows.map((pr) => `<div style="padding:5px 0;border-top:1px solid #ECEAE4">
    <div style="font-size:14px;font-weight:800;color:${FOR}">${esc2(pr.name)}</div>
    ${pr.activeIngredient ? `<div style="font-size:10px;color:${MUT}">AI: ${esc2(pr.activeIngredient)}${pr.epaReg ? ` · EPA ${esc2(pr.epaReg)}` : ''}</div>` : (pr.epaReg ? `<div style="font-size:10px;color:${MUT}">EPA ${esc2(pr.epaReg)}</div>` : '')}
  </div>`).join('')

  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#1A1A16;background:#fff;border:2px solid ${FOR};border-radius:14px;padding:16px 18px;max-width:420px;margin:0 auto">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">
      <div style="min-width:0">
        <div style="font-size:9px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:${GLD}">${esc2(courseInfo.clubName || 'Grounds')} · Tank Label</div>
        <div style="font-size:22px;font-weight:800;color:${FOR};line-height:1.05">${esc2(sheet.area) || 'Spray Mix'}</div>
        <div style="font-size:11px;color:${MUT};margin-top:1px">For: ${esc2((sheetTargets || []).join(' · ')) || '—'}</div>
      </div>
      ${qrImg ? `<img src="${qrImg}" style="width:78px;height:78px;flex-shrink:0" alt="label QR" />` : ''}
    </div>

    ${signal ? `<div style="display:inline-block;margin-top:10px;font-size:12px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:#fff;background:${signalColor};border-radius:6px;padding:4px 10px">Signal word: ${esc2(signal)}</div>` : ''}

    <div style="margin-top:8px">
      <div style="font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:${MUT};margin-bottom:2px">Contents</div>
      ${prodList || `<div style="font-size:12px;color:${MUT}">No products listed.</div>`}
    </div>

    <table style="width:100%;border-collapse:collapse;margin-top:10px;border-top:1px solid ${LN}">
      <tr>
        <td style="padding:6px 0;font-size:11px;color:${MUT};width:50%"><b style="color:${FOR}">Mixed</b><br>${esc2(applied)}</td>
        <td style="padding:6px 0;font-size:11px;color:${MUT}"><b style="color:${FOR}">By</b><br>${esc2(sheet.completedBy || sheet.operator) || '—'}</td>
      </tr>
      ${reiStr ? `<tr><td colspan="2" style="padding:4px 0;font-size:12px;color:#7A4E1E;border-top:1px solid #EFECE4"><b>Restricted entry — ${esc2(reiStr)}.</b> Do not enter until the interval has passed.</td></tr>` : ''}
    </table>

    <div style="margin-top:8px;font-size:9.5px;color:${MUT};border-top:1px solid ${LN};padding-top:6px">Keep out of reach of children. See the product label &amp; SDS before use — scan the code${qrImg ? '' : ' on the spray record'}. Do not eat, drink or smoke while handling.</div>
  </div>`
}

// MDA record completeness — the fields a Maryland inspector expects on a
// pesticide application record. Returns a list of what's missing so the
// applicator can fix it BEFORE the record goes in the book. Advisory only —
// it never blocks printing.
const PESTICIDE_TYPES = ['Fungicide', 'Herbicide', 'Insecticide', 'Growth Reg']

// The Maryland pesticide record (COMAR 15.05.01.12) has 12 required items.
// recordGaps checks all 12 against a sheet and returns a structured result so
// the sign screen can show "n of 12" and list exactly what's missing, in
// Maryland's own words. The applicator signature and the pesticide license
// number are checked too, but do NOT count toward the 12 (the law lists them
// separately). A fertilizer-only sheet skips items 7 and 12 (→ 10 of 10) and
// is labelled a "Fertilizer record". `courseInfo` carries the owner name,
// `location` the property address.
export function recordGaps(sheet = {}, area = {}, products = [], sheetTargets = [], courseInfo = {}, location = {}) {
  const has = (v) => v != null && String(v).trim() !== ''
  const rows = (sheet.products || []).filter((p) => p.product)
  const pesticideRows = rows.filter((p) => {
    const info = products.find((pr) => pr.name === p.product)
    return info && PESTICIDE_TYPES.includes(info.type)
  })
  const hasPesticide = pesticideRows.length > 0
  const isFertilizerOnly = !hasPesticide

  const addr = location.address || courseInfo.location?.address || courseInfo.address
  const owner = courseInfo.propertyOwner || courseInfo.clubName
  const hasRate = (r) => [r.rateM, r.rateA, r.rate, r.amount, r.oz].some((v) => has(v) && Number(v) > 0)
  const ratesOk = rows.length > 0 && rows.every(hasRate)
  const sizeOk = !!(area.sqft || area.acres)
  const epaOk = !hasPesticide || pesticideRows.every((p) => {
    const info = products.find((pr) => pr.name === p.product) || {}
    return has(info.epaReg) && has(info.activeIngredient)
  })

  // The 12 items, in Maryland's order. `only` marks pesticide-only items that a
  // fertilizer-only sheet skips.
  const defs = [
    { n: 1, label: 'Applicator name', ok: has(sheet.completedBy) || has(sheet.operator) },
    { n: 2, label: 'Date', ok: has(sheet.date) },
    { n: 3, label: 'Site and target pest', ok: has(sheet.area) && !!(sheetTargets && sheetTargets.length) },
    { n: 4, label: 'Size of area treated', ok: sizeOk },
    { n: 5, label: 'Property address', ok: has(addr) },
    { n: 6, label: 'Owner name', ok: has(owner) },
    { n: 7, label: 'Product common name and EPA reg. no.', ok: epaOk, only: 'pesticide' },
    { n: 8, label: 'Rate and concentration', ok: ratesOk },
    { n: 9, label: 'Total amount used', ok: sizeOk && ratesOk },
    { n: 10, label: 'Type of equipment', ok: has(sheet.sprayerId) },
    { n: 11, label: 'Time of day', ok: has(sheet.startedAt) && has(sheet.finishedAt) },
    { n: 12, label: 'Wind direction and speed', ok: has(sheet.weather?.wind) && has(sheet.weather?.windDir), only: 'pesticide' },
  ]
  const items = defs.filter((it) => !(it.only === 'pesticide' && isFertilizerOnly))
    .map((it, i) => ({ n: i + 1, label: it.label, ok: it.ok }))

  const total = items.length
  const present = items.filter((it) => it.ok).length
  const gaps = items.filter((it) => !it.ok).map((it) => it.label)

  // Not counted toward the 12, but still required before signing.
  const signatureOk = has(sheet.applicatorSignature)
  const licenseOk = !hasPesticide || has(sheet.applicatorPesticideLicense)

  return {
    items, total, present, gaps,
    hasPesticide, isFertilizerOnly,
    signatureOk, licenseOk,
    label: isFertilizerOnly ? 'Fertilizer record' : 'Pesticide record',
    ready: present === total && signatureOk && licenseOk,
  }
}

// Build a one-tap board report for a whole season: spend, environmental impact
// (EIQ), resistance rotation, nutrients, and the full application log — all from
// the sprays already on record. Returns an HTML body for the shared PDF pipeline.
export function seasonReportHTML(allSheets, products, areas, courseInfo = {}, year, fertSheets = []) {
  // Count only sheets actually sprayed (approved + logged done), not planned or
  // pending ones, so the season totals match what went down.
  const sheets = (allSheets || []).filter((s) => sheetApplied(s) && String(s.date || '').slice(0, 4) === String(year))
  const seasonFert = (fertSheets || []).filter((f) => String(f.appDate || '').slice(0, 4) === String(year))
  const cost = productCosts(sheets, products, areas)
  const eiq = eiqLoad(sheets, products, areas)
  // Nutrients include the season's granular fertiliser, not just sprays.
  const npk = aggregateNPK(sheets, products, areas, seasonFert)
  const rot = rotationByArea(sheets, products)
  const done = sheets

  const money = (n) => `$${(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  const num = (n) => (n || 0).toLocaleString('en-US')
  const monthLabel = (m) => { const [y, mm] = m.split('-'); return new Date(Number(y), Number(mm) - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) }
  const TH = 'border:1px solid #16291F;padding:6px 8px;text-align:left;font-size:10px;text-transform:uppercase;color:#fff'
  const R = 'border:1px solid #ccc;padding:5px 8px;font-size:11px'
  const RB = R + ';font-weight:700'
  const tbl = 'width:100%;border-collapse:collapse;margin-bottom:14px'
  const h2 = 'font-size:13px;font-weight:700;color:#16291F;margin:18px 0 6px;border-bottom:1px solid #C9A84C;padding-bottom:3px'

  const totalN = Math.round(npk.reduce((s, r) => s + r.n, 0) * 10) / 10
  const totalP = Math.round(npk.reduce((s, r) => s + r.p, 0) * 10) / 10
  const totalK = Math.round(npk.reduce((s, r) => s + r.k, 0) * 10) / 10

  const kpi = (label, value) => `<td style="border:1px solid #16291F;padding:8px;text-align:center;width:25%">
    <div style="font-size:9px;text-transform:uppercase;letter-spacing:.06em;color:#555">${label}</div>
    <div style="font-size:17px;font-weight:700;color:#16291F;margin-top:2px">${value}</div></td>`

  const costMonth = cost.byMonth.map((r) => `<tr><td style="${R}">${monthLabel(r.month)}</td><td style="${RB};text-align:right">${money(r.cost)}</td></tr>`).join('') || `<tr><td style="${R}" colspan="2">No priced sprays.</td></tr>`
  const costArea = cost.byArea.map((r) => `<tr><td style="${R}">${esc(r.area)}</td><td style="${RB};text-align:right">${money(r.cost)}</td></tr>`).join('') || `<tr><td style="${R}" colspan="2">No priced sprays.</td></tr>`
  const eiqRows = eiq.rows.slice(0, 12).map((r) => `<tr><td style="${R}">${esc(r.name)}</td><td style="${R}">${esc(r.type)}</td><td style="${R};text-align:right">${r.apps}</td><td style="${RB};text-align:right">${num(r.load)}</td></tr>`).join('') || `<tr><td style="${R}" colspan="4">No scored pesticide sprays. Add EIQ values in the Chemical Library.</td></tr>`

  // Resistance flags — any same-group repeat inside its window.
  const flags = []
  Object.entries(rot).forEach(([area, list]) => list.forEach((e) => { if (e.tooSoon) flags.push({ area, ...e }) }))
  const flagRows = flags.length
    ? flags.map((f) => `<tr><td style="${R}">${esc(f.area)}</td><td style="${R}">Group ${esc(f.group)}</td><td style="${R}">${esc(f.product)}</td><td style="${R}">${f.prev?.days}d after ${esc(f.prev?.product || '')}</td></tr>`).join('')
    : `<tr><td style="${R};color:#2E7D32" colspan="4">No resistance-window violations — modes of action were rotated well.</td></tr>`

  const npkArea = {}
  npk.forEach((r) => { const a = (npkArea[r.area] ||= { area: r.area, n: 0, p: 0, k: 0 }); a.n += r.n; a.p += r.p; a.k += r.k })
  const npkRows = Object.values(npkArea).map((a) => `<tr><td style="${R}">${esc(a.area)}</td><td style="${R};text-align:right">${Math.round(a.n * 10) / 10}</td><td style="${R};text-align:right">${Math.round(a.p * 10) / 10}</td><td style="${R};text-align:right">${Math.round(a.k * 10) / 10}</td></tr>`).join('') || `<tr><td style="${R}" colspan="4">No fertilizer recorded.</td></tr>`

  const log = [...done].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
    .map((s) => `<tr><td style="${R}">${esc(s.date || '')}</td><td style="${R}">${esc(s.area || '')}</td><td style="${R}">${esc((s.products || []).filter((p) => p.product).map((p) => p.product).join(', '))}</td><td style="${R}">${s.completed ? 'Sprayed' : 'Approved'}</td></tr>`).join('') || `<tr><td style="${R}" colspan="4">No applications recorded.</td></tr>`

  return `<div style="font-family:Arial,sans-serif;color:#111">
    <div style="text-align:center;border-bottom:2px solid #16291F;padding-bottom:10px;margin-bottom:6px">
      <div style="font-size:19px;font-weight:700">${esc(courseInfo.clubName || 'Golf Club')}</div>
      <div style="font-size:12px;color:#555">${esc(courseInfo.deptName || 'Grounds Operations')} — ${esc(year)} Season Report</div>
    </div>
    <table style="${tbl}"><tbody><tr>
      ${kpi('Applications', num(done.length))}
      ${kpi('Total Spend', money(cost.totalCost))}
      ${kpi('EIQ Load', num(eiq.total))}
      ${kpi('Fertilizer N (lbs)', num(totalN))}
    </tr></tbody></table>

    <div style="${h2}">Program Cost</div>
    <table style="${tbl}"><thead><tr style="background:#16291F"><th style="${TH}">Month</th><th style="${TH};text-align:right">Spend</th></tr></thead><tbody>${costMonth}</tbody></table>
    <table style="${tbl}"><thead><tr style="background:#16291F"><th style="${TH}">Area</th><th style="${TH};text-align:right">Spend</th></tr></thead><tbody>${costArea}</tbody></table>

    <div style="${h2}">Environmental Impact (EIQ)</div>
    <p style="font-size:10px;color:#555;margin:0 0 6px">Cornell EIQ Field Use Rating summed across pesticide sprays (EIQ × active % × amount applied). Relative score — lower is better. Season total: <b>${num(eiq.total)}</b>.</p>
    <table style="${tbl}"><thead><tr style="background:#3A6B4A"><th style="${TH}">Product</th><th style="${TH}">Type</th><th style="${TH};text-align:right">Apps</th><th style="${TH};text-align:right">EIQ load</th></tr></thead><tbody>${eiqRows}</tbody></table>

    <div style="${h2}">Resistance &amp; Rotation</div>
    <table style="${tbl}"><thead><tr style="background:#7C3AED"><th style="${TH}">Area</th><th style="${TH}">Group</th><th style="${TH}">Product</th><th style="${TH}">Repeat</th></tr></thead><tbody>${flagRows}</tbody></table>

    <div style="${h2}">Nutrients Applied (lbs)</div>
    <table style="${tbl}"><thead><tr style="background:#16291F"><th style="${TH}">Area</th><th style="${TH};text-align:right">N</th><th style="${TH};text-align:right">P</th><th style="${TH};text-align:right">K</th></tr></thead><tbody>${npkRows}<tr><td style="${RB}">Total</td><td style="${RB};text-align:right">${totalN}</td><td style="${RB};text-align:right">${totalP}</td><td style="${RB};text-align:right">${totalK}</td></tr></tbody></table>

    <div style="${h2}">Application Log</div>
    <table style="${tbl}"><thead><tr style="background:#16291F"><th style="${TH}">Date</th><th style="${TH}">Area</th><th style="${TH}">Products</th><th style="${TH}">Status</th></tr></thead><tbody>${log}</tbody></table>

    <p style="font-size:9px;color:#888;margin-top:16px;text-align:center">Generated ${esc(new Date().toLocaleString())} · ${esc(courseInfo.clubName || '')} ${esc(year)} Season Report</p>
  </div>`
}

// Build the per-line rows for the record book — shared by the HTML and the CSV
// so their columns can never drift. One row per product on each filed (or
// imported) sheet for the year. `first` marks the first product of a sheet, so
// the per-sheet columns (date, time, site, equipment, applicator…) print once.
function mdaRecordRows(allSheets, products, areas, applicatorLicenses = {}, year) {
  const sheets = (allSheets || [])
    .filter((s) => sheetApplied(s) && String(s.date || '').slice(0, 4) === String(year))
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))
  const timeET = (iso) => { if (!iso) return ''; try { return new Date(iso).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }) } catch { return '' } }
  const out = []
  sheets.forEach((s) => {
    const area = (areas || {})[s.area] || {}
    const eff = effectiveTanks(s, area)
    const whole = Number(area.sqft || 0) * eff
    const sizeStr = area.sqft ? `${whole.toLocaleString()} ft² (${(whole / 43560).toFixed(2)} ac)` : ''
    const bd = tankBreakdown(area.sqft, area.waterRate, area.galTank, eff)
    const perTankSqft = bd.sqftPerTank > 0 ? bd.sqftPerTank : (area.sqft || 0)
    const applicator = s.completedBy || s.operator || ''
    const lic = s.applicatorPesticideLicense || applicatorLicenses[applicator]?.pesticide || ''
    const start = timeET(s.startedAt), finish = timeET(s.finishedAt)
    const timeStr = (start || finish) ? `${start || '—'}–${finish || '—'}` : ''
    const w = s.weather || {}
    const windStr = w.wind ? `${w.wind} mph ${w.windDir || ''}`.trim() : ''
    const equip = s.sprayerName || s.equipmentType || ''
    const prods = (s.products || []).filter((p) => p.product)
    prods.forEach((p, i) => {
      const info = products.find((pr) => pr.name === p.product) || {}
      const { amt, unit, total } = sheetLineAmts(parseFloat(p.rate), p.basis, bd, perTankSqft, p.forceGal)
      const perTank = amt != null ? `${amt} ${unit || ''}${area.galTank ? ` / ${area.galTank} gal` : ''}`.trim() : ''
      out.push({
        first: i === 0,
        date: s.date ? fmtDate(s.date) : '',
        time: i === 0 ? timeStr : '',
        site: i === 0 ? (s.area || '') : '',
        size: i === 0 ? sizeStr : '',
        target: p.target || (s.targets || []).join(', ') || '',
        product: p.product,
        ai: info.activeIngredient || '',
        epa: info.epaReg || '',
        rate: `${p.rate ?? ''} ${p.basis || ''}`.trim(),
        perTank,
        total: total != null ? `${total} ${unit || ''}`.trim() : '',
        equip: i === 0 ? equip : '',
        wind: i === 0 ? windStr : '',
        applicator: i === 0 ? applicator : '',
        lic: i === 0 ? lic : '',
        sig: i === 0 ? (s.applicatorSignature || '') : '',
        approvedBy: i === 0 ? (s.directorSig || '') : '',
        amended: i === 0 ? !!s.amendedAt : false,
      })
    })
  })
  return out
}

// Maryland record-book export — the inspector-ready application log, landscape
// with a repeating header row and a 2-year footer on every page. One row per
// product applied, carrying every COMAR 15.05.01.12 field: date, time, site +
// size, target, product + active ingredient, EPA reg #, rate, per-tank and
// total, equipment, wind, the certified applicator + license + signature, and
// who approved it. A line that was reopened and signed again is marked
// "amended". Returns HTML for the shared print/PDF pipeline.
export function mdaRecordBookHTML(allSheets, products, areas, courseInfo = {}, location = {}, applicatorLicenses = {}, year) {
  const rows = mdaRecordRows(allSheets, products, areas, applicatorLicenses, year)
  const FOR = '#16291F', MUT = '#8A8984', GLD = '#C9A84C'
  const TH = 'border:1px solid #16291F;padding:4px 5px;text-align:left;font-size:8px;text-transform:uppercase;letter-spacing:.02em;color:#fff;background:#16291F'
  const TD = 'border:1px solid #CBD2CC;padding:3px 5px;font-size:8.5px;vertical-align:top'
  const g = (v) => (v == null || v === '' ? '—' : esc(v))
  const owner = courseInfo.propertyOwner || courseInfo.clubName || ''

  const body = rows.map((r) => {
    const top = r.first ? 'border-top:2px solid #16291F' : ''
    const prodCell = `<b>${esc(r.product)}</b>${r.ai ? `<br><span style="color:${MUT}">${esc(r.ai)}</span>` : ''}${r.amended ? `<br><span style="color:#B23A2E;font-weight:700;font-size:7.5px">AMENDED</span>` : ''}`
    const appCell = r.first ? `${g(r.applicator)}${r.lic ? `<br><span style="color:${MUT}">Lic ${esc(r.lic)}</span>` : ''}${r.sig ? `<br><img src="${r.sig}" style="height:16px;max-width:80px;display:block;margin-top:2px" />` : ''}` : ''
    return `<tr>
      <td style="${TD};${top};white-space:nowrap">${r.first ? g(r.date) : ''}</td>
      <td style="${TD};${top};white-space:nowrap">${r.first ? g(r.time) : ''}</td>
      <td style="${TD};${top}">${r.first ? g(r.site) : ''}</td>
      <td style="${TD};${top};white-space:nowrap">${r.first ? g(r.size) : ''}</td>
      <td style="${TD};${top}">${g(r.target)}</td>
      <td style="${TD};${top}">${prodCell}</td>
      <td style="${TD};${top};white-space:nowrap">${g(r.epa)}</td>
      <td style="${TD};${top};white-space:nowrap">${g(r.rate)}</td>
      <td style="${TD};${top};white-space:nowrap">${g(r.perTank)}</td>
      <td style="${TD};${top};white-space:nowrap">${g(r.total)}</td>
      <td style="${TD};${top}">${r.first ? g(r.equip) : ''}</td>
      <td style="${TD};${top};white-space:nowrap">${r.first ? g(r.wind) : ''}</td>
      <td style="${TD};${top}">${appCell}</td>
      <td style="${TD};${top}">${r.first ? g(r.approvedBy) : ''}</td>
    </tr>`
  }).join('') || `<tr><td style="${TD}" colspan="14">No applications recorded for ${esc(String(year))}.</td></tr>`

  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#1A1A16;padding:14px">
    <style>@page { size: landscape; margin: 14mm; } thead { display: table-header-group } tr { page-break-inside: avoid }</style>
    <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid ${GLD};padding-bottom:8px;margin-bottom:10px">
      <div>
        <div style="font-size:9px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:${GLD}">Maryland Pesticide Application Record</div>
        <div style="font-size:19px;font-weight:800;color:${FOR};line-height:1.1">${esc(courseInfo.clubName || 'Golf Club')} — ${esc(String(year))}</div>
        ${owner ? `<div style="font-size:10px;color:${MUT};margin-top:2px">Owner: ${esc(owner)}</div>` : ''}
        ${location.address ? `<div style="font-size:10px;color:${MUT}">${esc(location.address)}</div>` : ''}
      </div>
      <div style="text-align:right;font-size:9px;color:${MUT}">Printed ${esc(new Date().toLocaleDateString())}<br>${rows.length} line item${rows.length !== 1 ? 's' : ''}</div>
    </div>
    <table style="width:100%;border-collapse:collapse">
      <thead><tr>
        <th style="${TH}">Date</th><th style="${TH}">Time</th><th style="${TH}">Site</th><th style="${TH}">Size</th>
        <th style="${TH}">Target</th><th style="${TH}">Product / AI</th><th style="${TH}">EPA Reg. No.</th>
        <th style="${TH}">Rate</th><th style="${TH}">Per tank</th><th style="${TH}">Total</th>
        <th style="${TH}">Equipment</th><th style="${TH}">Wind</th><th style="${TH}">Applicator (Lic / sig)</th><th style="${TH}">Approved by</th>
      </tr></thead>
      <tbody>${body}</tbody>
    </table>
    <div style="position:fixed;bottom:4mm;left:0;right:0;text-align:center;font-size:8px;color:${MUT}">Records kept 2 years under COMAR 15.05.01.12. · ${esc(courseInfo.clubName || '')} ${esc(String(year))}</div>
    <p style="font-size:9px;color:${MUT};margin-top:12px">Record maintained under COMAR 15.05.01. Retain a minimum of 2 years and make available to the Maryland Department of Agriculture on request. PPE and re-entry details for each application are on that day's individual spray record.</p>
  </div>`
}

// Same columns as the record book, as rows for downloadCSV (which quotes each
// cell) — a spreadsheet copy for the office or the inspector.
export function mdaRecordBookCSV(allSheets, products, areas, courseInfo = {}, location = {}, applicatorLicenses = {}, year) {
  const rows = mdaRecordRows(allSheets, products, areas, applicatorLicenses, year)
  const out = [['Date', 'Time', 'Site', 'Size', 'Target', 'Product', 'Active ingredient', 'EPA Reg No', 'Rate', 'Per tank', 'Total', 'Equipment', 'Wind', 'Applicator', 'License', 'Approved by', 'Amended']]
  rows.forEach((r) => out.push([r.date, r.time, r.site, r.size, r.target, r.product, r.ai, r.epa, r.rate, r.perTank, r.total, r.equip, r.wind, r.applicator, r.lic, r.approvedBy, r.amended ? 'amended' : '']))
  return out
}

// Backup binder — the one-tap "give it to an inspector or EMS crew" PDF: club
// + emergency numbers, every applicator's license, every IN-STOCK product with
// its EPA reg #, signal word, REI and links to its label + SDS, the emergency
// SOPs, and the last 12 months of application records. Missing items are flagged
// so nothing silently goes out blank. Full label/SDS PDFs live at their links
// (an inspector scans or clicks); this binder is the index + compliance data.
export function backupBinderHTML(products = [], sheets = [], licenses = {}, playbook = [], courseInfo = {}, location = {}) {
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  const club = courseInfo.clubName || 'Club'
  const addr = [location.city, location.state].filter(Boolean).join(', ')
  const miss = '<span style="color:#B23A2E;font-weight:700">missing</span>'
  const link = (url, label) => (String(url || '').trim() ? `<a href="${esc(url)}" style="color:#2563EB">${label}</a>` : miss)

  const inStock = (products || []).filter((p) => (Number(p.stock) || 0) > 0).sort((a, b) => a.name.localeCompare(b.name))
  const PEST = ['Fungicide', 'Herbicide', 'Insecticide', 'Growth Reg']
  const today = todayET() // the club's today, not UTC's
  const back = parseDay(today); back.setDate(back.getDate() - 365)
  const cutoff = `${back.getFullYear()}-${String(back.getMonth() + 1).padStart(2, '0')}-${String(back.getDate()).padStart(2, '0')}`
  const recent = (sheets || []).filter((s) => sheetApplied(s) && s.date && s.date >= cutoff && s.date <= today).sort((a, b) => String(b.date).localeCompare(String(a.date)))
  const sops = [...(playbook || [])].sort((a, b) => (b.emergency ? 1 : 0) - (a.emergency ? 1 : 0) || (a.sort || 0) - (b.sort || 0))
  const people = Object.entries(licenses || {}).sort((a, b) => a[0].localeCompare(b[0]))

  const H2 = 'font-size:15px;font-weight:700;color:#16291F;margin:22px 0 8px;border-bottom:2px solid #C9A84C;padding-bottom:4px'
  const TH = 'border:1px solid #16291F;padding:5px 7px;text-align:left;font-size:9.5px;text-transform:uppercase;color:#fff;background:#16291F'
  const TD = 'border:1px solid #ccc;padding:4px 7px;font-size:10.5px;vertical-align:top'
  const tbl = 'width:100%;border-collapse:collapse;margin-bottom:6px'
  const pageBreak = 'page-break-before:always'

  const productRows = inStock.length ? inStock.map((p) => {
    const isPest = PEST.includes(p.type)
    return `<tr>
      <td style="${TD}"><b>${esc(p.name)}</b><div style="font-size:9px;color:#777">${esc(p.type || '')}</div></td>
      <td style="${TD}">${esc(p.activeIngredient || '—')}</td>
      <td style="${TD}">${isPest ? (esc(p.epaReg) || miss) : '—'}</td>
      <td style="${TD}">${isPest ? (esc(p.signalWord) || miss) : '—'}</td>
      <td style="${TD}">${isPest ? (esc(p.rei) || miss) : '—'}</td>
      <td style="${TD}">${link(p.labelUrl, 'Label')}</td>
      <td style="${TD}">${link(p.sdsUrl, 'SDS')}</td>
    </tr>`
  }).join('') : `<tr><td style="${TD}" colspan="7">No products in stock.</td></tr>`

  const peopleRows = people.length ? people.map(([name, lic]) => `<tr>
      <td style="${TD}"><b>${esc(name)}</b></td>
      <td style="${TD}">${esc(lic.pesticide) || miss}${lic.pesticideExp ? ` <span style="color:#777">(exp ${esc(lic.pesticideExp)})</span>` : ''}</td>
      <td style="${TD}">${esc(lic.fertilizer) || '—'}${lic.fertilizerExp ? ` <span style="color:#777">(exp ${esc(lic.fertilizerExp)})</span>` : ''}</td>
    </tr>`).join('') : `<tr><td style="${TD}" colspan="3">No applicators on file.</td></tr>`

  const sopBlocks = sops.length ? sops.map((s) => `<div style="margin-bottom:12px;${s.emergency ? 'border-left:3px solid #B23A2E;padding-left:10px' : ''}">
      <div style="font-size:12px;font-weight:700;color:#16291F">${s.emergency ? '🚑 ' : ''}${esc(s.title || 'Untitled')}${s.category ? ` <span style="font-size:9px;color:#777;font-weight:400">· ${esc(s.category)}</span>` : ''}</div>
      ${s.notes ? `<div style="font-size:10.5px;color:#333;white-space:pre-wrap;margin-top:3px">${esc(s.notes)}</div>` : ''}
    </div>`).join('') : '<div style="font-size:10.5px;color:#777">No SOPs entered. Add them in the Playbook.</div>'

  const recordRows = recent.length ? recent.map((s) => {
    const prods = (s.products || []).filter((p) => p.product).map((p) => esc(p.product)).join(', ')
    return `<tr>
      <td style="${TD};white-space:nowrap">${esc(s.date)}</td>
      <td style="${TD}">${esc(s.area || '')}</td>
      <td style="${TD}">${esc(s.completedBy || s.operator || '')}</td>
      <td style="${TD}">${prods || '—'}</td>
    </tr>`
  }).join('') : `<tr><td style="${TD}" colspan="4">No applications in the last 12 months.</td></tr>`

  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#1a1a16">
    <div style="text-align:center;margin-bottom:8px">
      <div style="font-family:Georgia,serif;font-size:24px;font-weight:700;color:#16291F">${esc(club)}</div>
      <div style="font-size:13px;color:#3A6B4A;font-weight:700">Emergency &amp; Inspection Backup Binder</div>
      <div style="font-size:11px;color:#777;margin-top:2px">${addr ? esc(addr) + ' · ' : ''}Generated ${esc(new Date().toLocaleDateString())}</div>
    </div>

    <div style="background:#FEF3DD;border:1px solid #FDE9C8;border-radius:8px;padding:10px 12px;margin-bottom:6px">
      <div style="font-size:11px;font-weight:700;color:#92660D;text-transform:uppercase;letter-spacing:.04em">Emergency numbers</div>
      <div style="font-size:12px;color:#1a1a16;margin-top:3px">Emergency: <b>911</b> &nbsp;·&nbsp; Poison Control: <b>1-800-222-1222</b>${courseInfo.emergencyPhone ? ` &nbsp;·&nbsp; Shop: <b>${esc(courseInfo.emergencyPhone)}</b>` : ''}</div>
    </div>

    <div style="${H2}">Applicator licenses</div>
    <table style="${tbl}"><tr><th style="${TH}">Name</th><th style="${TH}">Pesticide license</th><th style="${TH}">Fertilizer license</th></tr>${peopleRows}</table>

    <div style="${H2};${pageBreak}">Products in stock — labels, SDS &amp; safety</div>
    <table style="${tbl}"><tr><th style="${TH}">Product</th><th style="${TH}">Active ingredient</th><th style="${TH}">EPA Reg #</th><th style="${TH}">Signal</th><th style="${TH}">REI</th><th style="${TH}">Label</th><th style="${TH}">SDS</th></tr>${productRows}</table>
    <div style="font-size:9px;color:#888;margin-top:2px">${inStock.length} product${inStock.length !== 1 ? 's' : ''} in stock. Label &amp; SDS links open the full documents.</div>

    <div style="${H2};${pageBreak}">Emergency SOPs</div>
    ${sopBlocks}

    <div style="${H2};${pageBreak}">Application records — last 12 months</div>
    <table style="${tbl}"><tr><th style="${TH}">Date</th><th style="${TH}">Area</th><th style="${TH}">Applicator</th><th style="${TH}">Products</th></tr>${recordRows}</table>
    <div style="font-size:9px;color:#888;margin-top:2px">${recent.length} application${recent.length !== 1 ? 's' : ''} on record (applied sprays only).</div>
  </div>`
}

// Intern training worksheet — the SAME sheet the crew uses, but the rate is
// blanked so trainees work it BACKWARDS from the amount per tank, with room to
// research what each product is and what it does. `opts.answers` fills in the
// rate + product info for the trainer's answer key.
export function sheetTrainingHTML(sheet, area = {}, products = [], courseInfo = {}, opts = {}) {
  const answers = !!opts.answers
  const FOR = '#16291F', MUT = '#8A8984', LINE = '#E2E0DB', GLD = '#C9A84C'
  const g = (v) => (v == null || v === '' ? '—' : esc(v))
  const acres = area.sqft ? (area.sqft / 43560).toFixed(2) : null
  const manualTanksT = sheet.tanksManual && Number(sheet.tanks) > 0 ? Number(sheet.tanks) : null
  const bdT = tankBreakdown(area.sqft, area.waterRate, area.galTank, manualTanksT)
  const perTankSqftT = manualTanksT && bdT.sqftPerTank > 0
    ? bdT.sqftPerTank
    : (bdT.sqftPerTank > 0 ? Math.min(area.sqft || bdT.sqftPerTank, bdT.sqftPerTank) : (area.sqft || 0))

  const rows = sortByMixOrder((sheet.products || []).filter((p) => p.product), (p) => products.find((pr) => pr.name === p.product), courseInfo.mixOrder).map((p) => {
    const prodInfo = products.find((pr) => pr.name === p.product) || {}
    const { amt, unit, total } = sheetLineAmts(parseFloat(p.rate), p.basis, bdT, perTankSqftT, p.forceGal)
    return { ...p, amt, total, unit, prodInfo }
  })

  // Spec grid — the setup figures a trainee needs to work the rate back.
  const specs = [
    ['Date', sheet.date], ['Applicator', sheet.operator], ['Tanks', sheet.tanks],
    ['Nozzle', area.nozzle], ['PSI', area.psi], ['Gal / Tank', area.galTank],
    ['Spray Rate', sprayRateGalAc(area) != null ? `${sprayRateGalAc(area)} gal/ac` : null], ['Sq Ft', area.sqft ? Number(area.sqft).toLocaleString() : null], ['Acres', acres],
  ]
  const specCells = specs.map(([l, v]) => `<td style="padding:3px 9px;vertical-align:middle;width:33%;white-space:nowrap">
    <span style="font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:${MUT}">${esc(l)}</span>
    <span style="font-size:12px;font-weight:700;color:${FOR};margin-left:6px">${g(v)}</span></td>`)
  let specRows = ''
  for (let i = 0; i < specCells.length; i += 3) specRows += `<tr>${specCells.slice(i, i + 3).join('')}</tr>`

  const wline = 'border-bottom:1px solid #C7C5BE;height:13px'
  const blank = (w) => `<span style="display:inline-block;border-bottom:1px solid #C7C5BE;min-width:${w}px">&nbsp;</span>`
  // Two-column product cards — fills the page width and roughly halves the height
  // so it prints wide on a single page instead of a tall skinny column.
  const cellHtml = (p, i) => {
    const a = p.prodInfo.analysis || {}
    const isFert = (Number(a.n) || 0) + (Number(a.p) || 0) + (Number(a.k) || 0) > 0
    const npkStr = isFert ? `${a.n || 0}-${a.p || 0}-${a.k || 0}` : ''
    const rate = answers ? `<b style="color:${FOR}">${esc(p.rate)} ${esc(p.basis || '')}</b>` : `<span style="color:${MUT}">______ per ______</span>`
    const group = answers ? `<b style="color:${FOR}">${esc(p.prodInfo.moaGroup || '—')}</b>` : blank(55)
    const forVal = answers ? `<b style="color:${FOR}">${esc(p.target || (p.prodInfo.targets || []).join(', ') || '—')}</b>` : blank(120)
    const write = answers
      ? `<div style="margin-top:5px;font-size:10px;color:#333"><b>Type:</b> ${esc(p.prodInfo.type || '—')} · <b>AI:</b> ${esc(p.prodInfo.activeIngredient || '—')}</div>`
      : `<div style="margin-top:4px;font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:.03em;color:${MUT}">Product &amp; how it works</div>
         <div style="${wline};margin-top:6px"></div><div style="${wline};margin-top:9px"></div>
         <div style="margin-top:5px;font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:.03em;color:${MUT}">Rate math</div>
         <div style="border:1px solid ${LINE};border-radius:5px;height:24px;margin-top:2px"></div>`
    return `<div style="border:1px solid ${LINE};border-radius:8px;padding:6px 8px">
      <table style="width:100%;border-collapse:collapse"><tbody><tr>
        <td style="font-size:13px;font-weight:700;color:${FOR}">${i + 1}. ${esc(p.product)}</td>
        <td style="text-align:right;font-size:11px;font-weight:700;color:${FOR};white-space:nowrap">${p.amt ?? '—'} / ${p.total ?? '—'} ${esc(p.unit || '')}</td>
      </tr></tbody></table>
      <div style="font-size:8px;color:${MUT};text-transform:uppercase;letter-spacing:.04em;text-align:right;margin-top:-1px">amt/tank · total</div>
      <div style="font-size:11px;margin-top:4px;color:${FOR}">Rate: ${rate}</div>
      <div style="font-size:11px;margin-top:3px;color:${FOR}">Group: ${group} &nbsp;·&nbsp; For: ${forVal}</div>
      ${isFert ? `<div style="font-size:11px;margin-top:3px;color:${FOR}">${esc(npkStr)} → lbs N/1,000: ${blank(48)}</div>` : ''}
      ${write}
    </div>`
  }
  const cells = rows.map((p, i) => `<td style="width:50%;vertical-align:top;padding:3px">${cellHtml(p, i)}</td>`)
  let grid = ''
  for (let i = 0; i < cells.length; i += 2) grid += `<tr>${cells[i]}${cells[i + 1] || '<td style="width:50%"></td>'}</tr>`
  const productsTable = `<table style="width:100%;border-collapse:collapse">${grid}</table>`

  const card = `background:#fff;border:1px solid ${LINE};border-radius:12px;margin-bottom:9px`
  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#1A1A16;background:#F7F5EF;padding:16px">
    <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:4px">
      <div>
        <div style="font-size:10px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:${GLD}">${esc(courseInfo.clubName || 'Golf Club')} · Training</div>
        <div style="font-size:24px;font-weight:800;color:${FOR};line-height:1.1">${g(sheet.area)}</div>
      </div>
      <div style="text-align:right;font-size:11px;color:${MUT}">Trainee ____________________<br>Date __________</div>
    </div>
    <div style="font-size:11px;color:${MUT};margin-bottom:8px">Intern worksheet${answers ? ' · ANSWER KEY' : ''}</div>

    <div style="${card};padding:2px 2px;margin-bottom:7px"><table style="width:100%;border-collapse:collapse"><tbody>${specRows}</tbody></table></div>

    <div style="border:1px solid ${GLD};background:#FBF6E7;border-radius:9px;padding:7px 11px;margin-bottom:8px;font-size:11px;color:#5B4A16">
      <b>Your task:</b> for each product, write down <b>what it is and how it works</b>, then work the <b>rate</b> backwards from the amount per tank (show your math).
    </div>

    <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:${MUT};margin:2px 0 4px">Products</div>
    ${productsTable}
    <p style="font-size:9px;color:${MUT};margin-top:6px;text-align:center">${answers ? 'Answer key' : 'Training worksheet'} · ${esc(courseInfo.clubName || '')} — printed ${esc(new Date().toLocaleDateString())}</p>
  </div>`
}

// Print one record via an isolated hidden iframe (only this sheet prints).
function printRecordHTML(bodyHtml) {
  const iframe = document.createElement('iframe')
  Object.assign(iframe.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' })
  document.body.appendChild(iframe)
  const doc = iframe.contentWindow.document
  doc.open()
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><style>@page{margin:0.5in;size:portrait}body{margin:0;font-family:Arial,sans-serif;color:#111}</style></head><body>${bodyHtml}</body></html>`)
  doc.close()
  let fired = false
  const go = () => { if (fired) return; fired = true; try { iframe.contentWindow.focus(); iframe.contentWindow.print() } finally { setTimeout(() => iframe.remove(), 1000) } }
  const imgs = doc.images
  if (imgs && imgs.length) {
    let n = 0
    const done = () => { if (++n >= imgs.length) go() }
    Array.from(imgs).forEach((im) => { if (im.complete) done(); else { im.onload = done; im.onerror = done } })
    setTimeout(go, 1500)
  } else {
    setTimeout(go, 200)
  }
}

// Print a spray record on exactly ONE page. Browsers flow HTML across as many
// pages as it takes, so instead we render the whole sheet to a single image and
// print that image scaled to fit the page (width AND height) — guaranteeing one
// page on iPad Safari where CSS print-scaling is unreliable.
export async function printRecordSinglePage(bodyHtml) {
  const holder = document.createElement('div')
  Object.assign(holder.style, { position: 'absolute', left: '-10000px', top: '0', width: '760px', background: '#ffffff' })
  holder.innerHTML = bodyHtml
  document.body.appendChild(holder)
  await waitForImages(holder)
  let dataUrl
  try {
    const html2canvas = (await import('html2canvas')).default
    const canvas = await html2canvas(holder, { scale: 2, useCORS: true, backgroundColor: '#ffffff', windowWidth: 820 })
    dataUrl = canvas.toDataURL('image/jpeg', 0.95)
  } catch (e) {
    console.error('Single-page print render failed, falling back to normal print', e)
  } finally {
    holder.remove()
  }
  if (!dataUrl) { printRecordHTML(bodyHtml); return }

  // Print from the MAIN document, not an iframe: iOS Safari ignores an iframe's
  // print() and paginates the whole page. A scoped @media-print rule hides the
  // app and shows only the single fitted image (max-height keeps it to one page).
  const style = document.createElement('style')
  style.textContent = `#spa-print-image{display:none}
    @media print{
      html,body{margin:0 !important;padding:0 !important;height:auto !important}
      /* Hide (not just make invisible) everything but the print image, so the
         app's own height can't spill onto extra blank pages. */
      body.spa-print-image > *:not(#spa-print-image){display:none !important}
      body.spa-print-image #spa-print-image{display:block !important;position:static;width:100%}
      body.spa-print-image #spa-print-image img{display:block;margin:0 auto;max-width:100%;max-height:9.6in}
      @page{margin:0.4in;size:portrait}
    }`
  document.head.appendChild(style)
  let box = document.getElementById('spa-print-image')
  if (!box) { box = document.createElement('div'); box.id = 'spa-print-image'; document.body.appendChild(box) }
  box.innerHTML = `<img src="${dataUrl}" alt="record" />`
  const cleanup = () => { window.removeEventListener('afterprint', cleanup); document.body.classList.remove('spa-print-image'); box.remove(); style.remove() }
  // iOS Safari's window.print() returns before the sheet renders — tear down on
  // afterprint, not a timer, or the image is gone before it prints.
  const run = () => { document.body.classList.add('spa-print-image'); window.addEventListener('afterprint', cleanup); setTimeout(cleanup, 60000); window.print() }
  const img = box.querySelector('img')
  if (img.complete) setTimeout(run, 60)
  else { img.onload = () => setTimeout(run, 30); img.onerror = run }
}

// Wait for any <img> in an element to finish loading (signatures are data URLs
// but still need a tick), capped so it never hangs.
function waitForImages(el, cap = 2000) {
  const imgs = Array.from(el.querySelectorAll('img'))
  const pending = imgs.filter((im) => !im.complete)
  if (pending.length === 0) return Promise.resolve()
  return Promise.race([
    Promise.all(pending.map((im) => new Promise((res) => { im.onload = res; im.onerror = res }))),
    new Promise((res) => setTimeout(res, cap)),
  ])
}

// Export one record to PDF from a detached, off-screen element. Builds the PDF as
// a real file: on iPad/iPhone it goes to the native Share sheet (→ "Save to
// Files"), because iOS Safari ignores the classic download that .save() uses.
// Returns 'shared' | 'downloaded' | 'printed' so the caller can guide the user.
export async function pdfRecordHTML(bodyHtml, filename, opts = {}) {
  const singlePage = !!opts.singlePage
  const holder = document.createElement('div')
  Object.assign(holder.style, { position: 'absolute', left: '-10000px', top: '0', width: '760px', background: '#ffffff' })
  holder.innerHTML = bodyHtml
  document.body.appendChild(holder)
  await waitForImages(holder)
  try {
    let blob
    if (singlePage) {
      // Force everything onto ONE A4 page — capture the whole sheet as one image
      // and scale it down to fit if it's tall (spray sheets should never spill).
      const html2canvas = (await import('html2canvas')).default
      const { jsPDF } = await import('jspdf')
      const canvas = await html2canvas(holder, { scale: 2, useCORS: true, backgroundColor: '#ffffff', windowWidth: 820 })
      const pdf = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'portrait' })
      const pw = pdf.internal.pageSize.getWidth(), ph = pdf.internal.pageSize.getHeight()
      const m = 16
      let w = pw - m * 2
      let h = canvas.height * (w / canvas.width)
      const availH = ph - m * 2
      if (h > availH) { h = availH; w = canvas.width * (h / canvas.height) }
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', (pw - w) / 2, m, w, h)
      blob = pdf.output('blob')
    } else {
      const html2pdf = (await import('html2pdf.js')).default
      const worker = html2pdf().set({
        margin: 8,
        image: { type: 'jpeg', quality: 0.95 },
        html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff', windowWidth: 820 },
        jsPDF: { unit: 'pt', format: 'a4', orientation: 'portrait' },
      }).from(holder)
      const pdf = await worker.toPdf().get('pdf')
      blob = pdf.output('blob')
    }
    const file = new File([blob], filename, { type: 'application/pdf' })

    // iPad/iPhone: hand the file to the OS share sheet so it can be saved to Files.
    if (typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: filename }); return 'shared' }
      catch (e) { if (e && e.name === 'AbortError') return 'shared' } // user closed the sheet
    }
    // Desktop and everything else: normal download.
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = filename
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 4000)
    return 'downloaded'
  } catch (e) {
    console.error('PDF export failed, falling back to print', e)
    // Last resort: the native print dialog (→ Save as PDF / Save to Files).
    printRecordHTML(bodyHtml)
    return 'printed'
  } finally {
    holder.remove()
  }
}
