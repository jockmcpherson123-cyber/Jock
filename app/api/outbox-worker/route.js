// Email worker — nudged right after an update is posted (fire-and-forget), and
// drained once a day by a Vercel Cron (see vercel.json) as a backstop. It claims
// a batch of queued outbox rows (urgent first, one worker per row via
// claim_outbox), resolves each recipient, enforces TEST MODE here (not at the
// button), sends through the shared mailer (Gmail when GMAIL_USER +
// GMAIL_APP_PASSWORD are set, else Resend), and marks sent / failed with
// 1/5/15-minute retries.
import { createClient } from '@supabase/supabase-js'
import { sendEmail, emailConfigured } from '@/lib/email'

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
  if (!emailConfigured()) return Response.json({ skipped: 'email not configured (set GMAIL_USER + GMAIL_APP_PASSWORD in Vercel)' })

  // Recover rows a crashed worker left mid-send: anything stuck in 'sending' for
  // over 5 minutes goes back to 'queued' so it isn't lost.
  try {
    await supabase.from('outbox').update({ status: 'queued', updated_at: new Date().toISOString() })
      .eq('status', 'sending').lt('updated_at', new Date(Date.now() - 5 * 60000).toISOString())
  } catch { /* best effort */ }

  // Keep the batch modest: Gmail sends are sequential (~1s each) and the function
  // has a time budget. Leftovers are picked up by the next nudge or the daily cron.
  const { data: rows, error } = await supabase.rpc('claim_outbox', { p_limit: 20 })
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
      const r = await sendEmail({ to, subject: row.subject || 'Update', html, fromName: t.name || 'Congressional Grounds' })
      if (r.ok) {
        // Blank the body once sent — no need to keep the message content around.
        await supabase.from('outbox').update({ status: 'sent', body: null, provider_id: r.id || null, error: null, updated_at: new Date().toISOString() }).eq('id', row.id)
        sent++
      } else {
        await retry(supabase, row, String(r.error || 'send failed').slice(0, 300))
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
