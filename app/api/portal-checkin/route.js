// Crew self check-in from the My Day portal. The browser posts its link token
// (and, for a geo check-in, its current lat/lng). We hash the token, find the
// person with the service key, and verify the location is inside the
// tournament's geo-fence server-side — so a check-in can't be faked from home.
// Manual check-in (a backup when GPS is denied/weak) is allowed and flagged.
import { createClient } from '@supabase/supabase-js'
import { sha256hex } from '@/lib/portalToken'

export const dynamic = 'force-dynamic'

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createClient(url, key, { auth: { persistSession: false } })
}

// Distance in yards between two lat/lng points (haversine).
function distanceYd(lat1, lon1, lat2, lon2) {
  const R = 6371000, toR = (x) => (x * Math.PI) / 180
  const dLat = toR(lat2 - lat1), dLon = toR(lon2 - lon1)
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toR(lat1)) * Math.cos(toR(lat2)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(a)) * 1.09361
}
// Today's date in club (Eastern) time, as YYYY-MM-DD.
function todayET() {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()) }
  catch { return new Date().toISOString().slice(0, 10) }
}

export async function POST(request) {
  const supabase = admin()
  if (!supabase) return Response.json({ ok: false, error: 'unavailable' })
  let body
  try { body = await request.json() } catch { return Response.json({ ok: false, error: 'bad request' }) }
  const token = String(body.token || '')
  if (!token) return Response.json({ ok: false, error: 'no token' })

  try {
    const hash = await sha256hex(token)
    const { data: person, error } = await supabase.from('tournament_people')
      .select('id, tournament_id, data').eq('portal_token_hash', hash).maybeSingle()
    if (error || !person) return Response.json({ ok: false, error: 'not recognised' })

    const { data: t } = await supabase.from('tournaments').select('data').eq('id', person.tournament_id).maybeSingle()
    const fence = t?.data?.geofence || null
    const hasFence = !!(fence && fence.lat != null && fence.lng != null)
    const date = todayET()
    const d = person.data || {}
    const already = d.checkins?.[date]?.in || null

    // Status-only probe (no location, no manual): tell the portal what to do.
    if (body.lat == null && !body.manual) {
      return Response.json({ ok: true, checkedIn: !!already, at: already, hasFence })
    }
    if (already) return Response.json({ ok: true, checkedIn: true, already: true, at: already, hasFence })

    let method = 'manual'
    if (!body.manual) {
      if (!hasFence) return Response.json({ ok: false, noFence: true })
      const lat = Number(body.lat), lng = Number(body.lng)
      if (!isFinite(lat) || !isFinite(lng)) return Response.json({ ok: false, error: 'no location' })
      const dist = distanceYd(lat, lng, Number(fence.lat), Number(fence.lng))
      const radius = Number(fence.radiusYd) || 300
      if (dist > radius) return Response.json({ ok: false, far: true, distanceYd: Math.round(dist), radiusYd: radius, hasFence })
      method = 'geo'
    }

    // Stamp the check-in (first check-in of the day wins).
    const now = new Date().toISOString()
    const checkins = { ...(d.checkins || {}) }
    const cell = { ...(checkins[date] || {}) }
    cell.in = cell.in || now; cell.out = null; cell.method = method
    checkins[date] = cell
    const nextData = { ...d, checkins, checkedInAt: cell.in, checkedOutAt: null, checkinMethod: method }
    const { error: e2 } = await supabase.from('tournament_people').update({ data: nextData, updated_at: now }).eq('id', person.id)
    if (e2) return Response.json({ ok: false, error: 'save failed' })
    return Response.json({ ok: true, checkedIn: true, at: cell.in, method, hasFence })
  } catch {
    return Response.json({ ok: false, error: 'error' })
  }
}
