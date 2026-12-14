// ════════════════════════════════════════════════════════════════════════
//  Crew-board translation — server route.
//
//  Takes a batch of short job/equipment phrases, each with a target language
//  code, and asks Claude to translate them for the grounds crew. The client
//  caches every result in the `translations` table, so each phrase is only ever
//  translated once per language — the AI cost is one-time, not per view.
//
//  The Anthropic key is a secret and stays on the server (same as the label
//  reader). Set ANTHROPIC_API_KEY in the environment.
// ════════════════════════════════════════════════════════════════════════

import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@supabase/supabase-js'
import { requireUser } from '@/lib/requireUser'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// The crew board (/me, /tv) is a signed-out page that carries the club key, so
// this route authorizes on EITHER a valid club key OR a signed-in session.
async function keyAuthorized(k) {
  if (!k) return false
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return false
  try {
    const admin = createClient(url, key)
    const { data } = await admin.from('app_settings').select('course_info').eq('id', 1).maybeSingle()
    const partsKey = data?.course_info?.partsKey
    return !!partsKey && partsKey === k
  } catch { return false }
}

const LANG_NAMES = { es: 'Spanish', pt: 'Portuguese', ht: 'Haitian Creole', vi: 'Vietnamese', zh: 'Chinese (Simplified)', fr: 'French', ko: 'Korean', en: 'English' }

export async function POST(request) {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) {
    return Response.json({ error: 'AI is not set up yet. Add ANTHROPIC_API_KEY in your environment, then redeploy.' }, { status: 503 })
  }

  let body
  try { body = await request.json() } catch { return Response.json({ error: 'Bad request.' }, { status: 400 }) }

  // Authorize: a valid club key (the signed-out crew board) or a signed-in user.
  if (!(await keyAuthorized(body?.k))) {
    const { error } = await requireUser({})
    if (error) return error
  }

  // items: [{ text, lang }] — cap the batch and skip anything without a known,
  // non-English target language.
  const items = (Array.isArray(body.items) ? body.items : [])
    .filter((i) => i && typeof i.text === 'string' && i.text.trim() && i.lang && i.lang !== 'en' && LANG_NAMES[i.lang])
    .slice(0, 100)
    .map((i) => ({ text: i.text.trim().slice(0, 200), lang: i.lang }))

  if (items.length === 0) return Response.json({ translations: [] })

  const client = new Anthropic({ apiKey })
  let response
  try {
    response = await client.messages.create({
      model: 'claude-opus-5',
      max_tokens: 2048,
      system:
        'You translate short golf-course grounds-crew job and equipment phrases for the daily work board. ' +
        'Translate each item\'s "text" into the language named by its "lang" code. Use natural, concise wording a ' +
        'maintenance crew member would use in the field. Keep brand names, equipment model names/numbers, and hole ' +
        'numbers unchanged. ' +
        'Reply with ONLY a JSON array (no prose, no code fences) of objects like ' +
        '{"text":"<original>","lang":"<code>","translation":"<translated>"} — one per input item, echoing text and lang exactly.',
      messages: [{
        role: 'user',
        content: `Language codes: ${Object.entries(LANG_NAMES).map(([c, n]) => `${c}=${n}`).join(', ')}.\n\nTranslate these items and return the JSON array:\n${JSON.stringify(items)}`,
      }],
    })
  } catch (err) {
    const msg = err?.status === 401 ? 'The AI key was rejected.' : 'The AI service could not be reached.'
    return Response.json({ error: msg, translations: [] }, { status: 502 })
  }

  const textBlock = (response.content || []).find((b) => b.type === 'text')
  const raw = textBlock?.text || ''
  // Be forgiving: strip any ```json fences and pull out the JSON array.
  let parsed = null
  try {
    const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim()
    const start = cleaned.indexOf('[')
    const end = cleaned.lastIndexOf(']')
    parsed = JSON.parse(start >= 0 && end >= 0 ? cleaned.slice(start, end + 1) : cleaned)
  } catch { parsed = null }
  const list = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.translations) ? parsed.translations : [])
  const out = list.filter((r) => r && r.text && r.lang && r.translation && LANG_NAMES[r.lang])
  return Response.json({ translations: out })
}
