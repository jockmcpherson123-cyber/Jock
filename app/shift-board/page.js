// Live tournament shift board for a shop / clubhouse TV. A Server Component that
// checks someone is signed in (the TV signs in once), then hands off to the
// read-only live view so Realtime and RLS work with a real session. The course,
// day and AM/PM come from the query string (?t=…&course=…&day=…&half=…).
import { redirect } from 'next/navigation'
import { getUser } from '@/lib/getUser'
import ShiftBoardTV from '@/components/ShiftBoardTV'

export const metadata = { title: 'Shift Board' }
export const dynamic = 'force-dynamic'

export default async function ShiftBoardTVPage() {
  const user = await getUser()
  if (!user) redirect('/login')
  return <ShiftBoardTV />
}
