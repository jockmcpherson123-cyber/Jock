// Course weather for the crew portal. Fetched server-side from Open-Meteo (free,
// no key) and cached for 15 minutes via the fetch data cache, so 150 phones hit
// this route — not Open-Meteo. Returns now + the next 12 hours + a 7-day strip,
// or { error } so the portal can show its fallback line instead of a blank tab.
//
// force-dynamic is important: it stops Next from executing this route (which
// calls Open-Meteo) during the build. A live external fetch at build time hangs
// Vercel's build network and fails the deploy. The 15-minute caching still
// happens at runtime through the fetch's `next: { revalidate }` below.
export const dynamic = 'force-dynamic'

const LAT = 38.99
const LON = -77.18

export async function GET() {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LON}`
    + '&current=temperature_2m,weather_code,wind_speed_10m,precipitation'
    + '&hourly=temperature_2m,precipitation_probability,wind_speed_10m,weather_code'
    + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max'
    + '&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=America%2FNew_York&forecast_days=7'
  try {
    const res = await fetch(url, { next: { revalidate: 900 } })
    if (!res.ok) return Response.json({ error: 'weather' }, { status: 200 })
    const d = await res.json()

    const now = {
      temp: Math.round(d.current?.temperature_2m ?? 0),
      code: d.current?.weather_code ?? 0,
      wind: Math.round(d.current?.wind_speed_10m ?? 0),
    }
    // Next 12 hours from the current hour.
    const times = d.hourly?.time || []
    const nowIso = (d.current?.time || '').slice(0, 13) // yyyy-mm-ddThh
    let start = times.findIndex((tx) => tx.slice(0, 13) >= nowIso)
    if (start < 0) start = 0
    const hours = []
    for (let i = start; i < start + 12 && i < times.length; i++) {
      hours.push({
        time: times[i],
        temp: Math.round(d.hourly.temperature_2m[i]),
        pop: d.hourly.precipitation_probability?.[i] ?? 0,
        wind: Math.round(d.hourly.wind_speed_10m?.[i] ?? 0),
        code: d.hourly.weather_code?.[i] ?? 0,
      })
    }
    const days = (d.daily?.time || []).map((dt, i) => ({
      date: dt,
      code: d.daily.weather_code[i],
      max: Math.round(d.daily.temperature_2m_max[i]),
      min: Math.round(d.daily.temperature_2m_min[i]),
      pop: d.daily.precipitation_probability_max?.[i] ?? 0,
    }))
    return Response.json({ now, hours, days })
  } catch {
    return Response.json({ error: 'weather' }, { status: 200 })
  }
}
