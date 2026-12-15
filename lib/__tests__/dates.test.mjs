// Eastern-time date helpers (§12).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dayInTZ, parseDay, tzInstant } from '../dates.js'

// #14 — a 02:30 UTC instant is still the previous day in New York.
test('dayInTZ: 2026-12-12T02:30Z is 2026-12-11 in New York', () => {
  assert.equal(dayInTZ('2026-12-12T02:30:00Z'), '2026-12-11')
})

test('dayInTZ: midday UTC is the same day in New York', () => {
  assert.equal(dayInTZ('2026-07-15T16:00:00Z'), '2026-07-15')
})

test('parseDay: local midnight, not UTC', () => {
  const d = parseDay('2026-03-02')
  assert.equal(d.getFullYear(), 2026)
  assert.equal(d.getMonth(), 2) // March (0-based)
  assert.equal(d.getDate(), 2)
})

test('parseDay: malformed string is an Invalid Date', () => {
  assert.ok(Number.isNaN(parseDay('nope').getTime()))
})

test('tzInstant: noon Eastern on a summer day is 16:00 UTC', () => {
  // 2026-07-15 is EDT (UTC-4), so noon ET = 16:00 UTC.
  assert.equal(tzInstant('2026-07-15', '12:00').slice(11, 16), '16:00')
})
