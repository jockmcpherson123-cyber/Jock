// Spray-amount math: a sheet on the area's normal tank count must show, print
// and deduct the WHOLE job (N tanks), not one tank. These lock the §6 fix.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { calcAmount, effectiveTanks, tankBreakdown } from '../calc.js'
import { sheetDeductions } from '../sheetHelpers.js'

// Live area settings (see the spec): sqft is the area ONE tank covers.
const BLUE_FW = { sqft: 300000, waterRate: 1, galTank: 300, tanks: 6 }
const ROUGH = { sqft: 300000, waterRate: 1, galTank: 300, tanks: 17 }

test('calcAmount: 2.1 oz/M over one tank = 630 oz', () => {
  assert.equal(calcAmount(2.1, 'oz / M', 300000).value, 630)
})

test('effectiveTanks: hand-set wins, else area.tanks, else 1', () => {
  assert.equal(effectiveTanks({}, ROUGH), 17)
  assert.equal(effectiveTanks({ tanks: 6 }, BLUE_FW), 6)
  assert.equal(effectiveTanks({ tanks: 7.5, tanksManual: true }, ROUGH), 7.5)
  assert.equal(effectiveTanks({}, {}), 1)
})

test('tankBreakdown: 7.5 tanks → 7 full + 150 gal partial, 2250 gal', () => {
  const bd = tankBreakdown(300000, 1, 300, 7.5)
  assert.equal(bd.fullTanks, 7)
  assert.equal(bd.remainderGal, 150)
  assert.equal(bd.tanksToMix, 8)
  assert.equal(bd.totalMix, 2250)
})

test('sheetDeductions: Blue Fairways 6 tanks (not manual) deducts 6× not 1×', () => {
  const sheet = { tanks: 6, tanksManual: false, products: [{ product: 'Daconil', rate: '2.1', basis: 'oz / M' }] }
  const d = sheetDeductions(sheet, BLUE_FW).find((x) => x.name === 'Daconil')
  assert.equal(d.total, 3780) // 630 × 6, not 630
})

test('sheetDeductions: Rough 7.5 tanks, Daconil 2.2 oz/M → 4,950 oz', () => {
  const sheet = { tanks: 7.5, tanksManual: true, products: [{ product: 'Daconil', rate: '2.2', basis: 'oz / M' }] }
  const d = sheetDeductions(sheet, ROUGH).find((x) => x.name === 'Daconil')
  assert.equal(d.total, 4950) // 660 × 7 + 330 partial
})
