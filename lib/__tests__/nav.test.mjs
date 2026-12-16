// The menu, the URL list and the global-search jumps all read from lib/nav.js.
// These tests keep the two halves — the section trees and NAV_PATHS — in step,
// so a screen can't end up reachable by URL but not the menu (or the reverse).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SECTIONS_MANAGER, NAV_MANAGER_BOTTOM, FINANCE_SECTION, SECTIONS_BUDGET_ONLY,
  SECTIONS_CREW, NAV_PATHS, flattenNav, sectionKeyOf,
} from '../nav.js'

// Every entry across every rail, each with the rail it belongs to.
const managerItems = flattenNav([...SECTIONS_MANAGER, FINANCE_SECTION], NAV_MANAGER_BOTTOM)
const crewItems = flattenNav(SECTIONS_CREW)
const budgetItems = flattenNav(SECTIONS_BUDGET_ONLY)
const allItems = [...managerItems, ...crewItems]

test('every entry has an id, a label and a module', () => {
  for (const it of allItems) {
    assert.ok(it.id, `entry missing id: ${JSON.stringify(it)}`)
    assert.ok(it.label, `entry ${it.id} missing label`)
    assert.ok(it.m, `entry ${it.id} missing module (m)`)
  }
})

test('every entry id has a URL in NAV_PATHS', () => {
  for (const it of allItems) {
    assert.ok(NAV_PATHS[it.id], `nav entry "${it.id}" has no NAV_PATHS URL`)
  }
})

test('every NAV_PATHS id is a real nav entry (no orphan URLs)', () => {
  const ids = new Set(allItems.map((it) => it.id))
  // budget is the finance-only landing; it is reachable through SECTIONS_BUDGET_ONLY.
  for (const it of budgetItems) ids.add(it.id)
  for (const id of Object.keys(NAV_PATHS)) {
    assert.ok(ids.has(id), `NAV_PATHS has "${id}" but no nav entry uses it`)
  }
})

test('every URL is unique', () => {
  const paths = Object.values(NAV_PATHS)
  assert.equal(paths.length, new Set(paths).size, 'two nav entries share a URL')
})

test('ids are unique within the manager rail and within the crew rail', () => {
  for (const [rail, items] of [['manager', managerItems], ['crew', crewItems]]) {
    const ids = items.map((it) => it.id)
    assert.equal(ids.length, new Set(ids).size, `duplicate id in the ${rail} rail`)
  }
})

test('sectionKeyOf resolves a landing and a page to its section', () => {
  assert.equal(sectionKeyOf(SECTIONS_MANAGER, 'data-home'), 'data')
  assert.equal(sectionKeyOf(SECTIONS_MANAGER, 'firmness'), 'data')
  assert.equal(sectionKeyOf(SECTIONS_MANAGER, 'nope'), null)
})
