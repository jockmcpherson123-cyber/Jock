// Session-protected nudge the browser calls after queueing mail. The browser
// must NOT hit /api/outbox-worker directly (that endpoint is the cron entry and
// is gated by CRON_SECRET, which must never reach the client). This route runs
// server-side, holds the secret, and forwards to the worker. The proxy keeps it
// behind the login, so only a signed-in manager can trigger a drain.
export const dynamic = 'force-dynamic'

export async function POST(request) {
  const secret = process.env.CRON_SECRET
  const origin = new URL(request.url).origin
  try {
    const res = await fetch(`${origin}/api/outbox-worker`, {
      method: 'POST',
      headers: secret ? { authorization: `Bearer ${secret}` } : {},
    })
    // Pass the worker's own result through, but never leak detail on failure.
    if (!res.ok) return Response.json({ ok: false }, { status: 202 })
    return Response.json({ ok: true })
  } catch {
    // The daily cron will still drain the queue even if this nudge fails.
    return Response.json({ ok: false }, { status: 202 })
  }
}
