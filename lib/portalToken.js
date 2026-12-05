// ════════════════════════════════════════════════════════════════════════
//  Crew portal link token.
//
//  Each person's private link is /me/<token>, where <token> is 32 random bytes
//  base64url (43 chars). The database stores ONLY the SHA-256 hash of the token
//  (tournament_people.portal_token_hash); the plain token lives only in the link
//  that was sent. A database leak of the hash can't be used to open a portal.
//
//  Isomorphic: newPortalToken() runs in the browser (the manager generates the
//  link), sha256hex() runs in the browser (store the hash) and on the server
//  (the /me route hashes the token from the URL to look the person up).
// ════════════════════════════════════════════════════════════════════════

function webcrypto() {
  const c = globalThis.crypto
  if (!c || !c.subtle) throw new Error('WebCrypto not available')
  return c
}

export function newPortalToken() {
  const bytes = new Uint8Array(32)
  webcrypto().getRandomValues(bytes)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function sha256hex(str) {
  const data = new TextEncoder().encode(String(str || ''))
  const buf = await webcrypto().subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

// Pull the token out of a scanned value — either a bare token or a /me/<token>
// URL (what the badge QR now contains). Returns '' if it isn't a portal link.
export function tokenFromScan(raw) {
  const s = String(raw || '').trim()
  if (!s) return ''
  const m = s.match(/\/me\/([A-Za-z0-9_-]{20,})/)
  if (m) return m[1]
  // A bare token (43 base64url chars) pasted/scanned on its own.
  if (/^[A-Za-z0-9_-]{32,}$/.test(s)) return s
  return ''
}
