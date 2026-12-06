// The crew a team lead is responsible for, loaded when the Crew tab is opened.
// The browser posts its link token; we hash it and call lead_bundle, which
// returns the lead's crews grouped by day-shift + job, each member with role,
// phone, holes, equipment and today's check-in. Service-role only, like the
// main portal bundle.
import { createClient } from '@supabase/supabase-js'
import { sha256hex } from '@/lib/portalToken'

export const dynamic = 'force-dynamic'

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createClient(url, key, { auth: { persistSession: false } })
}

const EMPTY = { isLead: false, teams: [] }

export async function POST(request) {
  const supabase = admin()
  if (!supabase) return Response.json(EMPTY)
  let body
  try { body = await request.json() } catch { return Response.json(EMPTY) }
  const token = String(body.token || '')
  if (!token) return Response.json(EMPTY)
  try {
    const hash = await sha256hex(token)
    const { data, error } = await supabase.rpc('lead_bundle', { p_token_hash: hash })
    if (error || !data) return Response.json(EMPTY)
    return Response.json(data)
  } catch {
    return Response.json(EMPTY)
  }
}
