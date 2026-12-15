// Proxy (formerly "middleware" in older Next.js versions).
//
// This runs on the server before every matching page request. It does two
// things:
//   1. Refreshes the Supabase login session so it never silently expires.
//   2. Redirects anyone who is NOT logged in to the /login page.
//
// This is the layer that makes the whole app private — the core requirement
// from the brief (the old prototype had no logins at all).
import { createServerClient } from '@supabase/ssr'
import { NextResponse } from 'next/server'

export async function proxy(request) {
  // Start with a response that passes the request through unchanged.
  let response = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          // Write refreshed session cookies onto both the incoming request
          // (so this request sees them) and the outgoing response (so the
          // browser stores them).
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          response = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // IMPORTANT: getUser() must be called here to refresh the session token.
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const { pathname } = request.nextUrl

  // The Data section moved from /agronomy to /data. Keep old bookmarks working.
  if (pathname === '/agronomy' || pathname.startsWith('/agronomy/')) {
    const url = request.nextUrl.clone()
    url.pathname = pathname.replace(/^\/agronomy/, '/data')
    return NextResponse.redirect(url)
  }

  // Paths that a logged-out visitor is allowed to reach.
  // The crew's Field Data QR page (and the endpoint it saves through) needs no
  // login — the club key in the link (?k=) is checked by /api/crew itself. Only
  // a /data link that carries a key is public; a keyless /data is the manager
  // Data section and still sits behind the login.
  const isFieldData =
    (pathname === '/data' && request.nextUrl.searchParams.has('k')) ||
    pathname === '/api/crew' ||
    // These crew/kiosk pages and endpoints check the club key themselves, so
    // they must not be bounced to /login.
    pathname === '/tv' || pathname === '/routes' || pathname === '/part' ||
    pathname === '/rig' || pathname === '/inventory' ||
    pathname === '/api/part' || pathname === '/api/readings'
  // The tournament crew portal is reached by link, not login: each crew member
  // opens /me/<token>, and that page plus the routes it calls are protected by
  // the token / club key, not a session. The public sign-up and handbook (both
  // served through /api/tournament-public with the service key) and the email
  // outbox worker (fired by the Vercel cron, which has no session) sit here too.
  const isCrewPortal =
    pathname === '/me' || pathname.startsWith('/me/') || // exact, so it can't match e.g. /members
    pathname === '/handbook' ||
    pathname === '/volunteer-signup' ||
    pathname.startsWith('/api/portal-') ||
    pathname === '/api/tournament-public' ||
    pathname === '/api/tournament-weather' ||
    pathname === '/api/outbox-worker' ||
    // The daily license-expiry cron has no session; it checks CRON_SECRET itself.
    pathname === '/api/license-check'
  // PWA / static helper files the browser requests without a session.
  const isPwaFile =
    pathname === '/sw.js' || pathname === '/offline.html' || pathname === '/manifest.webmanifest'
  const isPublicPath =
    pathname.startsWith('/login') || pathname.startsWith('/auth') || isFieldData || isCrewPortal || isPwaFile

  if (!user && !isPublicPath) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    return NextResponse.redirect(url)
  }

  // First-time logins (and anyone whose password was just reset) get a
  // temporary password and MUST choose their own before using the app. Until
  // they do, send every request to the Set-password page. /auth stays open so
  // the session can refresh.
  const mustChange = !!user?.user_metadata?.must_change_password
  if (user && mustChange && !pathname.startsWith('/set-password') && !pathname.startsWith('/auth')) {
    const url = request.nextUrl.clone()
    url.pathname = '/set-password'
    url.search = ''
    return NextResponse.redirect(url)
  }

  // If a logged-in user lands on the login page, send them home.
  if (user && pathname.startsWith('/login')) {
    const url = request.nextUrl.clone()
    url.pathname = '/'
    return NextResponse.redirect(url)
  }

  // Always return the `response` object so refreshed cookies reach the browser.
  return response
}

export const config = {
  // Run on everything EXCEPT Next.js internals and static image files, so the
  // proxy never blocks CSS, JS, or images from loading.
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
}
