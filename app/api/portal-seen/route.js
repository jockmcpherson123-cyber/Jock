// "Got it" on a crew-portal update. The browser never touches the tables: it
// posts its link token + the update id here, and we call mark_seen with the
// service key (first tap wins). No auth — the token is the key.
import { supabaseAdmin as admin } from '@/lib/server/supabaseAdmin'
import { sha256hex } from '@/lib/portalToken'

export const dynamic = 'force-dynamic'

export async function POST(request) {
  const supabase = admin()
  if (!supabase) return Response.json({ error: 'Not configured' }, { status: 500 })
  let body
  try { body = await request.json() } catch { return Response.json({ error: 'Bad request' }, { status: 400 }) }
  const token = String(body.token || '')
  const updateId = String(body.updateId || '')
  if (!token || !updateId) return Response.json({ error: 'Missing token or update' }, { status: 400 })
  try {
    const hash = await sha256hex(token)
    const { data, error } = await supabase.rpc('mark_seen', { p_token_hash: hash, p_update_id: updateId })
    if (error) return Response.json({ error: 'Could not update.' }, { status: 500 })
    return Response.json({ ok: !!data })
  } catch (e) {
    return Response.json({ error: 'Failed' }, { status: 500 })
  }
}
