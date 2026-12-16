// What lives in app_settings.course_info, and who owns each key.
//
// course_info is the single jsonb blob on app_settings (id = 1) that most of the
// app's configuration hangs off. This catalog documents every key still in it —
// the screen that writes it and what it holds — so the next person can tell at a
// glance what is safe to touch. `lib/__tests__/settings-keys.test.mjs` checks the
// live keys stay documented here.
//
// Two settings systems coexist (left as-is for now, per §19.5):
//   • app_settings.course_info — this catalog; the live configuration the app reads.
//   • clubs / courses / club_settings tables — an earlier multi-club settings
//     scheme, not the source of truth for the single-club config the app uses.
//
// `status`:
//   'live'   — read and written from course_info.
//   'moved'  — now in its own table (phase55); the course_info copy is kept as a
//              backup until this is verified, then a later cleanup removes it.
//   'hands-off' — Mowing config; do not touch (MowPattern / turfArt / routes).

export const SETTINGS_KEYS = {
  // ── Course Info (Settings › Course Info) ──
  clubName:        { owner: 'Settings › Course Info', holds: 'Club name', status: 'live' },
  deptName:        { owner: 'Settings › Course Info', holds: 'Department name', status: 'live' },
  courses:         { owner: 'Settings › Course Info', holds: 'Courses: [{ name, holes, practiceGreens }]', status: 'live' },
  holes:           { owner: 'Settings › Course Info', holds: 'Total hole count (derived from courses)', status: 'live' },
  siteGrasses:     { owner: 'Settings › Course Info', holds: 'Grasses actually on site', status: 'live' },
  onboarded:       { owner: 'Settings › Course Info', holds: 'First-run onboarding complete flag', status: 'live' },

  // ── Sprayers / keys (Settings › Sprayers) ──
  partsKey:        { owner: 'Settings › Sprayers', holds: 'Club key shared by the crew QR codes, rig & parts pages, and the sensor feed fallback', status: 'live' },

  // ── Lists & display (Settings › Lists / Sprayer Areas) ──
  areaColors:      { owner: 'Settings › Sprayer Areas', holds: 'Per-area display colours', status: 'live' },
  typeColors:      { owner: 'Settings › Lists', holds: 'Spray-type colours', status: 'live' },

  // ── Agronomy config ──
  command:         { owner: 'Command Center', holds: 'Command Center targets (VWC target, etc.)', status: 'live' },
  growth:          { owner: 'Data › GDD & Growth', holds: 'Growth / PGR settings', status: 'live' },
  om:              { owner: 'Data › Soil › Organic Matter', holds: 'Organic-matter readings', status: 'live' },
  omTarget:        { owner: 'Data › Soil › Organic Matter', holds: 'Organic-matter target', status: 'live' },
  hocList:         { owner: 'Mechanical › Height of Cut', holds: 'Maintained heights of cut per surface', status: 'live' },
  chemGuide:       { owner: 'Resources › Chemistry Guide', holds: 'Club chemistry-guide notes', status: 'live' },
  guides:          { owner: 'Resources', holds: 'Guide / reference links', status: 'live' },
  wetting:         { owner: 'Data › Moisture & Wetting Agents', holds: 'Wetting-agent products & settings', status: 'live' },

  // ── Weekly Report (Home / Spray Program › Weekly Report) ──
  reportSchedule:  { owner: 'Weekly Report', holds: 'Auto-send schedule', status: 'live' },
  reportNotes:     { owner: 'Weekly Report', holds: 'Standing report notes', status: 'live' },
  reportRecipient: { owner: 'Weekly Report', holds: 'Default email recipient', status: 'live' },
  reportSender:    { owner: 'Weekly Report', holds: 'Default sender name (falls back to the first Director)', status: 'live' },
  reportManual:    { owner: 'Weekly Report', holds: 'Manual-override flag', status: 'live' },
  reportSprays:    { owner: 'Weekly Report', holds: 'Include-sprays flag', status: 'live' },

  // ── Whiteboard / Job Board ──
  crew:            { owner: 'Whiteboard', holds: 'Crew roster map: { name: { course, lang } }', status: 'live' },
  crewMembers:     { owner: 'Whiteboard', holds: 'Extra crew names added on the board', status: 'live' },
  boardMessage:    { owner: 'Whiteboard / Job Board', holds: 'Board banner message', status: 'live' },
  training:        { owner: 'Whiteboard › Training', holds: 'Per-person training records', status: 'live' },

  // ── Course Map ──
  mapCalibration:  { owner: 'Resources › Course Map', holds: 'Aerial image calibration', status: 'live' },
  removedPipes:    { owner: 'Resources › Course Map', holds: 'Hidden irrigation pipe ids', status: 'live' },

  // ── Weather / rain ──
  rainOverrides:   { owner: 'Weather / Home', holds: 'Manual rain-gauge overrides (win over modelled rain)', status: 'live' },

  // ── Moved to their own tables (phase55) — course_info copy kept as backup ──
  events:          { owner: 'Home calendar', holds: 'Calendar events', status: 'moved', table: 'public.events' },
  rainDaily:       { owner: 'Home / Weather', holds: 'Frozen daily-rain running total', status: 'moved', table: 'public.rain_daily' },

  // ── Mowing — hands-off (MowPattern / lib/turfArt / routes) ──
  mowDirs:         { owner: 'Whiteboard › Mowing', holds: 'Mowing directions', status: 'hands-off' },
  mowingSets:      { owner: 'Whiteboard › Mowing', holds: 'Mowing sets', status: 'hands-off' },
  mowingRoutes:    { owner: 'Whiteboard › Mowing', holds: 'Mowing routes', status: 'hands-off' },
  mowingOrder:     { owner: 'Whiteboard › Mowing', holds: 'Mowing order', status: 'hands-off' },
}
