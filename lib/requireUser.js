// Server-route login gate. Call it at the top of a route handler, before reading
// the body, to require a signed-in user (and, optionally, one of a set of roles).
//
//   const { user, error } = await requireUser({ roles: ['superintendent'] })
//   if (error) return error            // a 401 / 403 Response, ready to return
//   // …use user…
//
// It leans on getUser(), which reads the Supabase session cookie, so it only
// works where the caller is a signed-in browser session — not the key/token
// routes (crew, part, portal-*, readings), which authorize themselves.
import { getUser } from '@/lib/getUser'

export async function requireUser({ roles } = {}) {
  const user = await getUser()
  if (!user) return { error: Response.json({ error: 'Sign in required' }, { status: 401 }) }
  if (Array.isArray(roles) && roles.length && !roles.includes(user.role)) {
    return { error: Response.json({ error: 'Not allowed for your role' }, { status: 403 }) }
  }
  return { user }
}
