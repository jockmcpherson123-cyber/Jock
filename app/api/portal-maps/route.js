// Map images for the crew portal, loaded only when the Map tab is opened (they
// can be large, so they stay out of the main bundle). The browser posts its link
// token; we hash it, find the person's tournament, and return its map images.
import { createClient } from '@supabase/supabase-js'
import { sha256hex } from '@/lib/portalToken'

export const dynamic = 'force-dynamic'

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createClient(url, key, { auth: { persistSession: false } })
}

export async function POST(request) {
  const supabase = admin()
  if (!supabase) return Response.json({ maps: [] })
  let body
  try { body = await request.json() } catch { return Response.json({ maps: [] }) }
  const token = String(body.token || '')
  if (!token) return Response.json({ maps: [] })
  try {
    const hash = await sha256hex(token)
    const { data: per } = await supabase.from('tournament_people').select('tournament_id').eq('portal_token_hash', hash).maybeSingle()
    if (!per) return Response.json({ maps: [] })
    const { data: tn } = await supabase.from('tournaments').select('data').eq('id', per.tournament_id).maybeSingle()
    const maps = Array.isArray(tn?.data?.maps) ? tn.data.maps : []
    return Response.json({ maps })
  } catch {
    return Response.json({ maps: [] })
  }
}
