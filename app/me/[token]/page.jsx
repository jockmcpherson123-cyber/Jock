// The crew portal — a person's private page at /me/<token>.
//
// Server-rendered: it hashes the link token and calls portal_bundle with the
// service key (never the browser key), so the tables are never exposed and only
// this person's own data comes back. A bad or reset token gets the expired
// page. The full tabbed "My Day" (Today / Shifts / Map / Weather / More) lands
// in Step 4; this proves the link resolves end-to-end.
import { createClient } from '@supabase/supabase-js'
import { sha256hex } from '@/lib/portalToken'
import MyDay from './MyDay'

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

  return <MyDay bundle={bundle} token={token} />
}

const shell = { minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, fontFamily: 'Inter, system-ui, sans-serif', background: 'var(--side)' }
