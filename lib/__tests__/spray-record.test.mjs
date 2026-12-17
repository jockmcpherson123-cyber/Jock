import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sheetApplied } from '@/lib/applied'
import { recordGaps } from '@/lib/print/sheetPrint'

// ── §6  sheetApplied: a filed record always counts ──────────────────────────
test('sheetApplied: a filed sheet counts even without completed flag', () => {
  assert.equal(sheetApplied({ filedAt: '2027-03-08T14:00:00Z' }), true)
})

test('sheetApplied: not signed-off does not count', () => {
  assert.equal(sheetApplied({ completed: false }), false)
  assert.equal(sheetApplied(null), false)
})

test('sheetApplied: a fully signed field sheet counts', () => {
  const sheet = {
    completed: true, completedAt: '2027-03-08T14:00:00Z',
    applicatorSignature: 'data:image/png;base64,xxx',
    products: [{ id: 'p1', product: 'Proxy' }],
    tanks: 1, tankChecks: { 1: ['p1'] },
  }
  assert.equal(sheetApplied(sheet), true)
})

// ── §5  recordGaps: the 12 Maryland items ───────────────────────────────────
const fullPesticideSheet = () => ({
  completedBy: 'Ryan Geils', date: '2027-03-08', area: 'Gold Greens',
  sprayerId: 'r1', startedAt: '2027-03-08T13:00:00Z', finishedAt: '2027-03-08T15:00:00Z',
  weather: { wind: '5', windDir: 'NW' },
  applicatorSignature: 'data:image/png;base64,xxx',
  applicatorPesticideLicense: 'MD-12345',
  products: [{ product: 'Proxy', rateM: 4.99 }],
})
const area = { sqft: 83333 }
const products = [{ name: 'Proxy', type: 'Growth Reg', epaReg: '59639-120', activeIngredient: 'Ethephon' }]
const targets = ['Poa seedheads']
const courseInfo = { propertyOwner: 'Congressional Country Club', clubName: 'Congressional Country Club' }
const location = { address: '8500 River Road, Bethesda, MD 20817' }

test('recordGaps: a complete pesticide sheet reads 12 of 12 and is ready', () => {
  const rg = recordGaps(fullPesticideSheet(), area, products, targets, courseInfo, location)
  assert.equal(rg.total, 12)
  assert.equal(rg.present, 12)
  assert.deepEqual(rg.gaps, [])
  assert.equal(rg.hasPesticide, true)
  assert.equal(rg.signatureOk, true)
  assert.equal(rg.licenseOk, true)
  assert.equal(rg.ready, true)
})

test('recordGaps: missing wind direction drops it to 11 of 12, not ready', () => {
  const sheet = fullPesticideSheet()
  sheet.weather = { wind: '5' } // no windDir
  const rg = recordGaps(sheet, area, products, targets, courseInfo, location)
  assert.equal(rg.present, 11)
  assert.equal(rg.total, 12)
  assert.ok(rg.gaps.includes('Wind direction and speed'))
  assert.equal(rg.ready, false)
})

test('recordGaps: missing pesticide license is not counted but blocks ready', () => {
  const sheet = fullPesticideSheet()
  delete sheet.applicatorPesticideLicense
  const rg = recordGaps(sheet, area, products, targets, courseInfo, location)
  assert.equal(rg.present, 12) // license is not one of the 12
  assert.equal(rg.licenseOk, false)
  assert.equal(rg.ready, false)
})

test('recordGaps: a fertilizer-only sheet skips items 7 and 12 (10 of 10)', () => {
  const sheet = fullPesticideSheet()
  const fert = [{ name: 'Proxy', type: 'Fertilizer' }]
  const rg = recordGaps(sheet, area, fert, targets, courseInfo, location)
  assert.equal(rg.isFertilizerOnly, true)
  assert.equal(rg.total, 10)
  assert.equal(rg.label, 'Fertilizer record')
  assert.equal(rg.licenseOk, true) // no pesticide → no license needed
})

test('recordGaps: missing address and owner show as gaps', () => {
  const rg = recordGaps(fullPesticideSheet(), area, products, targets, {}, {})
  assert.ok(rg.gaps.includes('Property address'))
  assert.ok(rg.gaps.includes('Owner name'))
})
