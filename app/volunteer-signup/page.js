'use client'

// Public volunteer sign-up form. No login required — it posts to the
// /api/tournament-public endpoint, which adds the volunteer to the roster.
// Reads the tournament id from the URL query (?t=…) on the client so the page
// never needs a Suspense boundary at build time. Navy/teal style tokens; the
// header image and intro text are set by the admin in Setup → Sign-Up Form.
import { useEffect, useState } from 'react'

const inputCls = 'w-full rounded-md px-3 py-2.5 text-base border border-[color:var(--border)] bg-[var(--surface)] text-[var(--text)]'

export default function VolunteerSignup() {
  const [tid, setTid] = useState(null)
  const [info, setInfo] = useState(null)
  const [loadErr, setLoadErr] = useState(null)
  const [values, setValues] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState(false)
  const [doneName, setDoneName] = useState('')
  const [err, setErr] = useState(null)

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('t')
    setTid(t)
    if (!t) { setLoadErr('This sign-up link is missing its tournament.'); return }
    fetch(`/api/tournament-public?t=${encodeURIComponent(t)}`)
      .then((r) => r.json())
      .then((d) => { if (d.error) setLoadErr(d.error); else setInfo(d) })
      .catch(() => setLoadErr('Could not load this tournament.'))
  }, [])

  const fields = info?.form || []
  const setVal = (id, v) => setValues((prev) => ({ ...prev, [id]: v }))

  const submit = async () => {
    for (const f of fields) {
      if ((f.required || f.map === 'name') && !String(values[f.id] || '').trim()) { setErr(`Please fill in “${f.label}”.`); return }
    }
    setSubmitting(true); setErr(null)
    try {
      const res = await fetch('/api/tournament-public', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tournamentId: tid, values }),
      })
      const d = await res.json()
      if (!res.ok) { setErr(d.error || 'Could not submit. Try again.') }
      else {
        const nameField = fields.find((f) => f.map === 'name')
        setDoneName(String(values[nameField?.id] || '').trim().split(' ')[0] || 'there')
        setDone(true)
      }
    } catch { setErr('Could not submit. Check your connection and try again.') }
    setSubmitting(false)
  }

  const renderField = (f) => {
    const v = values[f.id] || ''
    const req = f.required || f.map === 'name'
    const label = <label className="text-[11px] font-semibold uppercase tracking-wide block mb-1" style={{ color: 'var(--muted)' }}>{f.label}{req && <span style={{ color: 'var(--bad-fg)' }}> *</span>}</label>
    if (f.type === 'textarea') return <div key={f.id}>{label}<textarea value={v} onChange={(e) => setVal(f.id, e.target.value)} rows={3} className={inputCls} style={{ resize: 'vertical' }} /></div>
    if (f.type === 'select') return <div key={f.id}>{label}<select value={v} onChange={(e) => setVal(f.id, e.target.value)} className={inputCls}><option value="">Choose…</option>{(f.options || []).map((o) => <option key={o} value={o}>{o}</option>)}</select></div>
    if (f.type === 'yesno') return (
      <div key={f.id}>{label}
        <div className="flex gap-2">
          {['Yes', 'No'].map((o) => (
            <button key={o} type="button" onClick={() => setVal(f.id, o)} className="flex-1 py-2.5 rounded-md font-semibold border" style={v === o ? { background: 'var(--accent)', color: 'var(--on-accent)', borderColor: 'var(--accent)' } : { background: 'var(--surface)', color: 'var(--text-2)', borderColor: 'var(--border)' }}>{o}</button>
          ))}
        </div>
      </div>
    )
    const inputType = f.type === 'email' ? 'email' : f.type === 'phone' ? 'tel' : 'text'
    return <div key={f.id}>{label}<input type={inputType} value={v} onChange={(e) => setVal(f.id, e.target.value)} className={inputCls} /></div>
  }

  const card = { background: 'var(--surface)', border: '1px solid var(--border)' }

  return (
    <div className="tp" style={{ minHeight: '100vh', background: 'var(--side)', color: 'var(--text)', fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div className="max-w-xl mx-auto px-4 py-8">
        {/* Hero image */}
        {info?.image && (
          <div className="rounded-lg overflow-hidden mb-5" style={card}>
            <img src={info.image} alt="" className="w-full block" style={{ aspectRatio: '1200 / 500', objectFit: 'cover' }} />
          </div>
        )}

        <div className="mb-5">
          <p className="text-[11px] tracking-[0.22em] uppercase font-semibold" style={{ color: 'var(--teal-text)' }}>Volunteer Sign-Up</p>
          <h1 className="text-2xl font-semibold mt-1" style={{ color: 'var(--text)' }}>{info?.name || 'Tournament'}</h1>
          {info?.location && <p className="text-sm mt-0.5" style={{ color: 'var(--muted)' }}>{info.location}</p>}
        </div>

        {/* Intro */}
        {info?.intro && (
          <div className="rounded-lg p-5 mb-5 text-[14px] leading-relaxed" style={{ ...card, color: 'var(--text-2)', whiteSpace: 'pre-line' }}>{info.intro}</div>
        )}

        {loadErr && <div className="rounded-lg p-6 text-center" style={{ ...card, color: 'var(--text-2)' }}>{loadErr}</div>}

        {!loadErr && info && !info.signupOpen && (
          <div className="rounded-lg p-6 text-center" style={{ ...card, color: 'var(--text-2)' }}>Sign-ups for this tournament are currently closed. Please check back later or contact the grounds team.</div>
        )}

        {!loadErr && info && info.signupOpen && !done && (
          <div className="rounded-lg p-5 space-y-3" style={card}>
            <p className="text-sm mb-1" style={{ color: 'var(--muted)' }}>Fill this out and the grounds team will follow up with your assignment and details.</p>
            {fields.map(renderField)}
            {err && <p className="text-sm" style={{ color: 'var(--bad-fg)' }}>{err}</p>}
            <button onClick={submit} disabled={submitting} className="w-full h-11 rounded-md font-semibold disabled:opacity-50" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>{submitting ? 'Submitting…' : 'Submit sign-up'}</button>
          </div>
        )}

        {done && (
          <div className="rounded-lg p-8 text-center" style={card}>
            <div className="w-14 h-14 rounded-full mx-auto flex items-center justify-center mb-3" style={{ background: 'var(--ok-bg)' }}>
              <span style={{ color: 'var(--ok-fg)', fontSize: 30 }}>✓</span>
            </div>
            <p className="text-lg font-semibold" style={{ color: 'var(--text)' }}>Thanks, {doneName}!</p>
            <p className="text-sm mt-1" style={{ color: 'var(--muted)' }}>You&apos;re signed up. The grounds team will be in touch with your assignment and check-in details.</p>
          </div>
        )}
      </div>
    </div>
  )
}
