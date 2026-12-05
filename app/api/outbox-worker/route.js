// Email worker — drained once a minute by a Vercel Cron (see vercel.json), or by
// a manual POST. It claims a batch of queued outbox rows (urgent first, one
// worker per row via claim_outbox), resolves each recipient, enforces TEST MODE
// here (not at the button), sends through Resend, and marks sent / failed with
// 1/5/15-minute retries. Nothing sends until RESEND_API_KEY is set in Vercel.
import { createClient } from '@supabase/supabase-js'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createClient(url, key, { auth: { persistSession: false } })
}

const RETRY_MIN = [1, 5, 15] // minutes, by attempt number

async function handle(request) {
  // If a CRON_SECRET is configured, require it (Vercel Cron sends it); otherwise
  // allow (so it also works before the secret is set).
  const secret = process.env.CRON_SECRET
  if (secret) {
    const auth = request.headers.get('authorization') || ''
    if (auth !== `Bearer ${secret}`) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const supabase = admin()
  if (!supabase) return Response.json({ error: 'Not configured' }, { status: 500 })
  const RESEND_KEY = process.env.RESEND_API_KEY
  const FROM = process.env.RESEND_FROM || 'Congressional Grounds <onboarding@resend.dev>'
  if (!RESEND_KEY) return Response.json({ skipped: 'RESEND_API_KEY not set' })

  const { data: rows, error } = await supabase.rpc('claim_outbox', { p_limit: 50 })
  if (error) return Response.json({ error: error.message }, { status: 500 })
  if (!rows || rows.length === 0) return Response.json({ sent: 0, failed: 0 })

  // Preload the tournaments (for test mode) and people (for addresses).
  const tids = [...new Set(rows.map((r) => r.tournament_id))]
  const pids = [...new Set(rows.map((r) => r.person_id).filter(Boolean))]
  const [{ data: tourns }, { data: people }] = await Promise.all([
    supabase.from('tournaments').select('id, name, data').in('id', tids),
    pids.length ? supabase.from('tournament_people').select('id, name, email, data').in('id', pids) : Promise.resolve({ data: [] }),
  ])
  const tById = Object.fromEntries((tourns || []).map((t) => [t.id, t]))
  const pById = Object.fromEntries((people || []).map((p) => [p.id, p]))

  let sent = 0, failed = 0
  for (const row of rows) {
    const t = tById[row.tournament_id] || {}
    const testMode = t.data?.testMode !== false // default ON
    const testEmail = (t.data?.testEmail || '').trim()
    const per = pById[row.person_id] || {}
    let to = (per.email || per.data?.email || '').trim()
    let html = row.body || ''

    if (testMode) {
      if (!testEmail) { await fail(supabase, row, 'Test mode on but no test email set in Setup'); failed++; continue }
      html = `<div style="background:#FDF3E1;color:#8A5A0B;padding:8px 10px;border-radius:6px;font-family:Arial,sans-serif;font-size:13px;margin-bottom:12px">[TEST – would go to ${escape(per.name || 'crew')}${to ? ` &lt;${escape(to)}&gt;` : ''}]</div>` + html
      to = testEmail
    }
    if (!to) { await fail(supabase, row, 'No email address on file'); failed++; continue }

    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${RESEND_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: FROM, to, subject: row.subject || 'Update', html }),
      })
      if (res.ok) {
        const j = await res.json().catch(() => ({}))
        await supabase.from('outbox').update({ status: 'sent', provider_id: j.id || null, error: null, updated_at: new Date().toISOString() }).eq('id', row.id)
        sent++
      } else {
        await retry(supabase, row, `Resend ${res.status}: ${(await res.text()).slice(0, 300)}`)
        failed++
      }
    } catch (e) {
      await retry(supabase, row, String(e).slice(0, 300))
      failed++
    }
  }
  return Response.json({ claimed: rows.length, sent, failed })
}

function escape(s) { return String(s || '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])) }

async function fail(supabase, row, msg) {
  await supabase.from('outbox').update({ status: 'failed', error: msg, updated_at: new Date().toISOString() }).eq('id', row.id)
}
async function retry(supabase, row, msg) {
  // row.attempts was already incremented by claim_outbox.
  if ((row.attempts || 1) >= 3) { await fail(supabase, row, msg); return }
  const mins = RETRY_MIN[(row.attempts || 1) - 1] || 15
  await supabase.from('outbox').update({ status: 'queued', error: msg, next_attempt_at: new Date(Date.now() + mins * 60000).toISOString(), updated_at: new Date().toISOString() }).eq('id', row.id)
}

export async function GET(request) { return handle(request) }
export async function POST(request) { return handle(request) }
