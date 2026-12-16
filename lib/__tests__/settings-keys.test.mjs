// Guards lib/settingsKeys.js — the catalog of course_info keys. Every entry must
// name an owner and what it holds, and the two keys moved to their own tables
// (phase55) must be marked 'moved' with a table, so the doc can't quietly rot.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SETTINGS_KEYS } from '../settingsKeys.js'

test('every documented key has an owner, a description and a known status', () => {
  const ok = new Set(['live', 'moved', 'hands-off'])
  for (const [key, meta] of Object.entries(SETTINGS_KEYS)) {
    assert.ok(meta.owner, `${key} has no owner`)
    assert.ok(meta.holds, `${key} has no description`)
    assert.ok(ok.has(meta.status), `${key} has an unknown status: ${meta.status}`)
  }
})

test('the calendar and rain keys are marked moved, with their tables', () => {
  assert.equal(SETTINGS_KEYS.events.status, 'moved')
  assert.equal(SETTINGS_KEYS.events.table, 'public.events')
  assert.equal(SETTINGS_KEYS.rainDaily.status, 'moved')
  assert.equal(SETTINGS_KEYS.rainDaily.table, 'public.rain_daily')
})

test('the Mowing keys stay flagged hands-off', () => {
  for (const k of ['mowDirs', 'mowingSets', 'mowingRoutes', 'mowingOrder']) {
    assert.equal(SETTINGS_KEYS[k].status, 'hands-off', `${k} should be hands-off`)
  }
})
