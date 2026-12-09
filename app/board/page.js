// The live crew board for the shop TV. A Server Component that checks someone is
// signed in (the TV signs in once), fetches today's board on the server so the
// first HTML already holds the jobs (fast first paint), then hands off to the
// read-only live board which keeps it fresh over Realtime.
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import CrewBoard from '@/components/CrewBoard'

export const metadata = { title: 'Crew Board' }
export const dynamic = 'force-dynamic'

export default async function BoardPage({ searchParams }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  // Optional ?date=YYYY-MM-DD pins the board to a chosen day (e.g. "TV board"
  // pressed after going back a day on the Job Board). No/invalid date = today.
  const sp = await searchParams
  const rawDate = typeof sp?.date === 'string' ? sp.date : ''
  const pinnedDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : ''

  // Server-fetch the board + settings so it's in the first HTML.
  // Best-effort: if anything fails, the client component loads it the usual way.
  let initial = null
  try {
    const d = pinnedDate || new Date().toISOString().slice(0, 10)
    const [tasksRes, settingsRes] = await Promise.all([
      supabase.from('crew_tasks').select('*').eq('task_date', d).order('sort', { ascending: true }),
      supabase.from('app_settings').select('course_info, location').eq('id', 1).maybeSingle(),
    ])
    const tasks = (tasksRes.data || []).map((r) => ({
      id: r.id, date: r.task_date, job: r.job, area: r.area || '', assignee: r.assignee || '',
      equipment: r.equipment || '', course: r.course || '', status: r.status || 'todo',
      sort: r.sort ?? 0, notes: r.notes || '', groupNote: r.group_note || '', slot: r.slot || '1',
    }))
    const ci = settingsRes.data?.course_info || {}
    initial = {
      date: d, tasks,
      clubName: ci.clubName || '', crew: ci.crew || {}, boardMessage: ci.boardMessage || '',
      location: settingsRes.data?.location || null, courseInfo: ci,
    }
  } catch { initial = null }

  return <CrewBoard initial={initial} pinnedDate={pinnedDate || null} />
}
