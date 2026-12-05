// The crew portal — a person's private page at /me/<token>.
//
// Server-rendered: it hashes the link token and calls portal_bundle with the
// service key (never the browser key), so the tables are never exposed and only
// this person's own data comes back. A bad or reset token gets the expired
// page. The full tabbed "My Day" (Today / Shifts / Map / Weather / More) lands
// in Step 4; this proves the link resolves end-to-end.
import { createClient } from '@supabase/supabase-js'
import { sha256hex } from '@/lib/portalToken'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'My Day', robots: { index: false, follow: false } }

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createClient(url, key, { auth: { persistSession: false } })
}

// Greeting by course time (Eastern), whatever the phone is set to.
function greeting() {
  let hr = new Date().getHours()
  try { hr = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false }).format(new Date())) } catch { /* fall back to local */ }
  return hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening'
}

function fmtRange(a, b) {
  const f = (d) => { try { return new Date(d + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) } catch { return d } }
  if (a && b && a !== b) return `${f(a)} – ${f(b)}`
  return a ? f(a) : ''
}

export default async function PortalPage({ params }) {
  const { token } = await params
  const supabase = admin()
  let bundle = null
  if (supabase && token) {
    try {
      const hash = await sha256hex(token)
      const { data } = await supabase.rpc('portal_bundle', { p_token_hash: hash })
      bundle = data || null
    } catch { bundle = null }
  }

  if (!bundle) {
    await new Promise((r) => setTimeout(r, 300)) // slow a bad token down a touch
    return (
      <main className="tp" style={shell}>
        <div style={{ maxWidth: 360, textAlign: 'center' }}>
          <div style={{ fontSize: 17, fontWeight: 600, color: 'var(--text)' }}>This link has expired</div>
          <p style={{ marginTop: 8, color: 'var(--muted)', fontSize: 14, lineHeight: 1.5 }}>
            Ask your team lead for a new link, or scan your badge.
          </p>
          {!supabase && <p style={{ marginTop: 16, color: 'var(--muted)', fontSize: 12 }}>Portal isn’t set up yet.</p>}
        </div>
      </main>
    )
  }

  const p = bundle.person || {}
  const t = bundle.tournament || {}
  const dates = fmtRange(t.startDate, t.endDate)

  return (
    <main className="tp" style={{ ...shell, alignItems: 'stretch', justifyContent: 'flex-start', padding: 0 }}>
      <div style={{ width: '100%', maxWidth: 440, margin: '0 auto', display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
        {/* Header */}
        <header style={{ height: 56, padding: '0 16px', display: 'flex', alignItems: 'center', gap: 9, background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
          <span aria-hidden style={{ width: 26, height: 26, borderRadius: 6, background: 'var(--accent)', color: 'var(--on-accent)', fontSize: 9, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {initials(t.clubName || 'CCC')}
          </span>
          <span style={{ fontWeight: 600, fontSize: 14, color: 'var(--text)' }}>{t.name || 'Tournament'}</span>
        </header>

        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <div style={{ fontSize: 13, color: 'var(--muted)' }}>{dates ? `${dates}${t.location ? ' · ' + t.location : ''}` : (t.location || '')}</div>
            <div style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-0.3px', color: 'var(--text)', marginTop: 2 }}>{greeting()}, {p.firstName || p.name}</div>
          </div>

          <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: 16 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--teal-text)' }}>You’re in</div>
            <p style={{ marginTop: 6, color: 'var(--text-2)', fontSize: 14, lineHeight: 1.5 }}>
              Your link works. Your shifts, jobs, holes and team will show up here as the week gets set up.
            </p>
            <p style={{ marginTop: 10, color: 'var(--muted)', fontSize: 12 }}>Save this page to your home screen so it’s one tap at 4am.</p>
          </div>
        </div>
      </div>
    </main>
  )
}

const shell = { minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, fontFamily: 'Inter, system-ui, sans-serif', background: 'var(--side)' }

function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).slice(0, 3)
  const s = parts.map((w) => w[0]).join('').toUpperCase()
  return s || 'CCC'
}
