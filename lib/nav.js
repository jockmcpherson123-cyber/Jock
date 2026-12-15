// Single source of truth for the app's navigation.
//
// The menu, the per-page URL list and the global-search jumps all read from
// here, so they can't drift apart — which is how screens used to end up
// reachable by URL but not the menu. Each entry carries an `id`, a `label`,
// the module (`m`) and route (`r`) it renders, and (for pages that follow the
// course filter) the `follow`/`noAll` flags. `NAV_PATHS` maps each id to its
// URL. `lib/__tests__/nav.test.mjs` checks the two stay in step.
import { Droplet } from 'lucide-react'

// Manager rail: each section has a clickable landing plus its drop-down pages.
// Every page maps to a module (m) and the route (r) within it.
export const SECTIONS_MANAGER = [
  { key: 'home', title: 'Home',
    landing: { id: 'home', label: 'Home', m: 'land', r: 'home' },
    items: [
      { id: 'jobboard', label: 'Job Board', m: 'board', r: 'workboard' },
      { id: 'weekly', label: 'Weekly Report', m: 'turf', r: 'report', follow: true, noAll: true },
      { id: 'weather', label: 'Weather', m: 'spray', r: 'weather' },
      { id: 'season', label: 'Season Reports', m: 'spray', r: 'reports' },
    ] },
  { key: 'spray', title: 'Spray Program',
    landing: { id: 'spray-home', label: 'Spray Program', m: 'land', r: 'spray' },
    items: [
      { id: 'program', label: 'Annual Program', m: 'spray', r: 'program', follow: true, noAll: true },
      { id: 'sheets', label: 'Spray Sheets', m: 'spray', r: 'list', follow: true, noAll: true },
      { id: 'fert', label: 'Fert Sheets', m: 'spray', r: 'fert', follow: true },
      { id: 'invcount', label: 'Inventory', m: 'spray', r: 'invcount' },
      { id: 'chemicals', label: 'Chemical Library', m: 'spray', r: 'chemicals' },
    ] },
  { key: 'data', title: 'Data',
    landing: { id: 'data-home', label: 'Data', m: 'land', r: 'data', follow: true, noAll: true },
    items: [
      { id: 'wetting', label: 'Moisture & Wetting Agents', m: 'greensmap', r: 'moisture', follow: true, noAll: true },
      { id: 'speed', label: 'Green Speeds', m: 'turf', r: 'speed', follow: true, noAll: true },
      { id: 'clippings', label: 'Clipping Yields', m: 'turf', r: 'clippings', follow: true, noAll: true },
      { id: 'firmness', label: 'Firmness', m: 'turf', r: 'firmness', follow: true, noAll: true },
      { id: 'scouting', label: 'Scouting', m: 'turf', r: 'scouting', follow: true, noAll: true },
      { id: 'practices', label: 'Practices', m: 'turf', r: 'practices', follow: true, noAll: true },
      { id: 'gdd', label: 'GDD & Growth', m: 'turf', r: 'gdd', follow: true, noAll: true },
      { id: 'soil', label: 'Soil Tests', m: 'turf', r: 'soil', follow: true, noAll: true },
    ] },
  { key: 'irrigation', title: 'Irrigation',
    landing: { id: 'irr-home', label: 'Irrigation', m: 'land', r: 'irrigation', follow: true, noAll: true },
    items: [
      { id: 'greenstoday', label: 'Greens Today', m: 'greensmap', r: 'today', follow: true, noAll: true },
      { id: 'irrmap', label: 'Irrigation Map', m: 'map', r: 'map' },
      { id: 'parts', label: 'Parts', m: 'map', r: 'parts' },
    ] },
  { key: 'resources', title: 'Resources',
    landing: { id: 'res-home', label: 'Resources', m: 'land', r: 'resources' },
    items: [
      { id: 'reference', label: 'Reference', m: 'turf', r: 'knowledge' },
      { id: 'training', label: 'Training', m: 'spray', r: 'training' },
      { id: 'playbook', label: 'Playbook', m: 'playbook', r: null },
      { id: 'coursemap', label: 'Course Map', m: 'greensmap', r: 'map' },
      { id: 'chemguide', label: 'Chemistry Guide', m: 'spray', r: 'chemguide' },
      { id: 'timing', label: 'Soil-Temp Timing', m: 'turf', r: 'timing' },
    ] },
  { key: 'mechanical', title: 'Mechanical',
    landing: { id: 'mech-home', label: 'Mechanical', m: 'land', r: 'mechanical', follow: true, noAll: true },
    items: [
      { id: 'hoc', label: 'Height of Cut', m: 'turf', r: 'hoc', follow: true },
    ] },
  { key: 'tournament', title: 'Tournament',
    landing: { id: 'tournament', label: 'Tournament', m: 'tournament', r: null },
    items: [] },
]
export const NAV_MANAGER_BOTTOM = [{ id: 'settings', label: 'Settings', m: 'spray', r: 'settings' }]

// Finance section — appended for managers who hold the budget permission, and the
// whole rail for a finance-only (CFO/Accounting) user. Budget is unchanged.
export const FINANCE_SECTION = { key: 'finance', title: 'Finance', landing: { id: 'budget', label: 'Budget', m: 'budget', r: null }, items: [] }
export const SECTIONS_BUDGET_ONLY = [FINANCE_SECTION]

// Operators keep their short rail. No landings — these are plain groups, always
// expanded.
export const SECTIONS_CREW = [
  { key: 'tospray', items: [{ id: 'tospray', label: 'To Spray', m: 'spray', r: 'tospray', icon: Droplet }] },
  { key: 'spraying', title: 'Spraying', items: [
    { id: 'records', label: 'Records', m: 'spray', r: 'records' },
    { id: 'fert', label: 'Fert Sheets', m: 'spray', r: 'fert' },
    { id: 'inventory', label: 'Inventory', m: 'spray', r: 'inventory' },
    { id: 'documents', label: 'Labels & SDS', m: 'spray', r: 'documents' },
    { id: 'chemguide', label: 'Chemistry Guide', m: 'spray', r: 'chemguide' },
    { id: 'weather', label: 'Weather', m: 'spray', r: 'weather' },
  ] },
  { key: 'course', title: 'Course', items: [
    { id: 'jobboard', label: 'Job Board', m: 'board', r: 'workboard' },
    { id: 'playbook', label: 'Playbook', m: 'playbook', r: null },
  ] },
]

// Each page's own URL, so pages can be bookmarked and a refresh lands on the
// same page. The manager Data section is rooted at /data; the crew's Field Data
// QR shares /data but carries a club key (?k=), which the /data route branches
// on (keyed = crew page, keyless = this manager section).
export const NAV_PATHS = {
  home: '/', jobboard: '/home/job-board', weekly: '/home/weekly-report', weather: '/home/weather', season: '/home/season-reports',
  'spray-home': '/spray', program: '/spray/annual-program', sheets: '/spray/sheets', fert: '/spray/fert-sheets', invcount: '/spray/inventory', chemicals: '/spray/chemical-library',
  'data-home': '/data', wetting: '/data/moisture', speed: '/data/green-speeds', clippings: '/data/clipping-yields', firmness: '/data/firmness', scouting: '/data/scouting', practices: '/data/practices', gdd: '/data/gdd', soil: '/data/soil-tests',
  'irr-home': '/irrigation', greenstoday: '/irrigation/greens-today', irrmap: '/irrigation/map', parts: '/irrigation/parts',
  'res-home': '/resources', reference: '/resources/reference', training: '/resources/training', playbook: '/resources/playbook', coursemap: '/resources/course-map', chemguide: '/resources/chemistry-guide', timing: '/resources/soil-temp-timing',
  'mech-home': '/mechanical', hoc: '/mechanical/height-of-cut',
  tournament: '/tournament', budget: '/finance', settings: '/settings',
  // Crew rail — so a refresh keeps an operator on the page they were on. These
  // live under the /spray/* catch-all space (not the dedicated /inventory or
  // /data routes), and an operator's shared pages (fert, weather, chemguide,
  // job board, playbook) already have paths above.
  tospray: '/spray/to-spray', records: '/spray/records', inventory: '/spray/stock', documents: '/spray/labels-sds',
}

// Flatten the sections (landing + its pages, plus the pinned-bottom items) into
// one lookup list used for the initial screen and global-search jumps.
export function flattenNav(sections, bottom = []) {
  const out = []
  for (const s of sections) {
    if (s.landing) out.push(s.landing)
    for (const it of (s.items || [])) out.push(it)
  }
  for (const it of bottom) out.push(it)
  return out
}

// Which section key owns a given nav-item id (its landing or any of its pages).
export function sectionKeyOf(sections, id) {
  for (const s of sections) {
    if (s.landing?.id === id) return s.key
    if ((s.items || []).some((it) => it.id === id)) return s.key
  }
  return null
}
