// Local calendar date as YYYY-MM-DD, in the device's own timezone — NOT UTC.
//
// `new Date().toISOString()` is UTC, so in US timezones "today" rolls over
// several hours early: an evening in Chicago (UTC−5/−6) is already "tomorrow"
// in UTC. That nudged GDD / rainfall / disease "as of today" off for a few
// evening hours and made an evening-logged spray default to tomorrow's date.
// Everything that means "today" (or "now" as a date) should use this.
export function localDateISO(d = new Date()) {
  const off = d.getTimezoneOffset() * 60000
  return new Date(d.getTime() - off).toISOString().slice(0, 10)
}

// Today's calendar date (YYYY-MM-DD) in the club's own timezone, regardless of
// where the code runs. On the server (Vercel runs UTC) localDateISO() is a day
// off in the evening; use this for any server-side or club-relative "today".
export function todayET(timeZone = 'America/New_York') {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

// Parse a 'YYYY-MM-DD' day string to a Date at LOCAL midnight (not the UTC
// midnight that `new Date('YYYY-MM-DD')` gives, which lands on the previous day
// in US timezones). Returns an Invalid Date for a malformed string.
export function parseDay(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s ?? '').trim())
  if (!m) return new Date(NaN)
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
}

// A REAL instant (UTC ISO string) for a wall-clock date+time in a timezone.
// A bare 'YYYY-MM-DDTHH:mm:00' string saved to a timestamptz column is read as
// UTC, so a 2 pm Eastern reading lands at 2 pm UTC and shows as a 10 am
// "morning" round. Build the instant through the zone instead. Defaults to noon
// (a safe "midday") in the club's own timezone.
export function tzInstant(dateStr, time = '12:00', timeZone = 'America/New_York') {
  const t = /^\d{1,2}:\d{2}/.test(String(time || '')) ? String(time).slice(0, 5) : '12:00'
  const naiveUTC = new Date(`${dateStr}T${t}:00Z`)
  if (isNaN(naiveUTC.getTime())) return new Date().toISOString()
  // Offset between the zone's wall clock and UTC at this instant.
  const zoneWall = new Date(naiveUTC.toLocaleString('en-US', { timeZone }))
  const utcWall = new Date(naiveUTC.toLocaleString('en-US', { timeZone: 'UTC' }))
  return new Date(naiveUTC.getTime() + (utcWall.getTime() - zoneWall.getTime())).toISOString()
}

// The calendar date (YYYY-MM-DD) of a timestamp in a named timezone — defaults
// to the club's America/New_York. Slicing an ISO string gives the UTC date, so
// a 9 pm Eastern round (next day in UTC) would be filed a day late; this reads
// the date in the club's own time. Returns null for an unparseable timestamp.
export function dayInTZ(ts, timeZone = 'America/New_York') {
  const d = ts instanceof Date ? ts : new Date(ts)
  if (isNaN(d.getTime())) return null
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}

// The hour (0–23) of a timestamp in a named timezone — defaults to the club's
// America/New_York wall-clock. Used so a moisture round is classed Afternoon
// when it STARTS at noon or later in the club's own time, regardless of the
// device or server timezone. Returns null for an unparseable timestamp.
export function hourInTZ(ts, timeZone = 'America/New_York') {
  const d = ts instanceof Date ? ts : new Date(ts)
  if (isNaN(d.getTime())) return null
  const h = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone }).format(d))
  return h % 24 // some platforms format midnight as "24"
}
