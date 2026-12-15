// lib/db.js was split into lib/db/*.js, re-exported from lib/db/index.js so that
// `import * as db from '@/lib/db'` keeps working unchanged. This test guards that
// contract: the whole chain imports, and a function from every domain module is
// still reachable off the db namespace. If a module fails to load or a re-export
// is dropped, this fails instead of the crew hitting a missing db.<fn> at runtime.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as db from '../db/index.js'

// One (or more) representative export from each split module.
const expected = {
  settings: ['fetchSettings', 'saveSettings', 'patchCourseInfo', 'currentClubId', 'fetchTranslations'],
  spray: ['fetchSheets', 'saveSheet', 'updateSheet', 'approveSheet', 'fetchProducts', 'fetchFertSheets', 'fetchApplications', 'importProducts', 'subscribeSheet'],
  data: ['fetchClippings', 'fetchGreensSpeeds', 'fetchGreensFirmness', 'addGreensFirmness', 'fetchScouting', 'fetchSoilTests'],
  irrigation: ['fetchParts', 'fetchIrrigation', 'fetchShapes', 'clearImportedIrrigation'],
  whiteboard: ['fetchCrewTasks', 'addCrewTask', 'subscribeCrewTasks'],
  playbook: ['fetchPlaybookItems', 'uploadPlaybookFile'],
  tournament: ['fetchTournaments', 'fetchPeople', 'setCheckIn', 'fetchSchedule', 'assignPerson', 'drainOutbox'],
}

for (const [mod, fns] of Object.entries(expected)) {
  test(`db exposes ${mod} functions`, () => {
    for (const fn of fns) {
      assert.equal(typeof db[fn], 'function', `db.${fn} missing (from ${mod})`)
    }
  })
}

test('the db namespace still exposes its full public surface', () => {
  const n = Object.keys(db).filter((k) => typeof db[k] === 'function').length
  assert.ok(n >= 140, `expected ~148 db functions, got ${n}`)
})
