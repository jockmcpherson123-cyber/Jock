'use client'

// Public volunteer handbook — a phone-friendly view of the document the grounds
// team uploaded (a PDF or PowerPoint). Volunteers open it from the link/QR in
// Setup. Reads the tournament id from the URL (?t=…) and pulls the handbook file
// via the public API (no login required). Navy/teal style tokens.
import { useEffect, useState } from 'react'

export default function HandbookPage() {
  const [info, setInfo] = useState(null)
  const [err, setErr] = useState(null)

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('t')
    if (!t) { setErr('This handbook link is missing its tournament.'); return }
    fetch(`/api/tournament-public?t=${encodeURIComponent(t)}&handbook=1`)
      .then((r) => r.json())
      .then((d) => { if (d.error) setErr(d.error); else setInfo(d) })
      .catch(() => setErr('Could not load the handbook.'))
  }, [])

  const file = info?.handbook?.file || null
  const isPdf = file && (file.kind === 'pdf' || /\.pdf$/i.test(file.name || ''))
  const card = { background: 'var(--surface)', border: '1px solid var(--border)' }

  return (
    <div className="tp" style={{ minHeight: '100vh', background: 'var(--side)', color: 'var(--text)', fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div className="max-w-2xl mx-auto px-4 py-8">
        <div className="mb-5">
          <p className="text-[11px] tracking-[0.22em] uppercase font-semibold" style={{ color: 'var(--teal-text)' }}>Volunteer Handbook</p>
          <h1 className="text-2xl font-semibold mt-1" style={{ color: 'var(--text)' }}>{info?.name || 'Tournament'}</h1>
          {info?.location && <p className="text-sm mt-0.5" style={{ color: 'var(--muted)' }}>{info.location}</p>}
        </div>

        {err && <div className="rounded-lg p-6 text-center" style={{ ...card, color: 'var(--text-2)' }}>{err}</div>}

        {!err && info && !file && (
          <div className="rounded-lg p-6 text-center" style={{ ...card, color: 'var(--text-2)' }}>The handbook hasn&apos;t been published yet. Check back soon.</div>
        )}

        {!err && file && (
          <div className="space-y-4">
            <div className="rounded-lg p-4 flex items-center gap-3" style={card}>
              <div className="w-10 h-10 rounded-md shrink-0 flex items-center justify-center" style={{ background: 'var(--active)', color: 'var(--accent)', fontWeight: 700, fontSize: 12 }}>
                {isPdf ? 'PDF' : 'DOC'}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold truncate" style={{ color: 'var(--text)' }}>{file.name || 'Handbook'}</p>
                <p className="text-xs" style={{ color: 'var(--muted)' }}>Tap to open or download</p>
              </div>
              <a href={file.url} target="_blank" rel="noopener noreferrer" className="h-9 px-4 rounded-md text-sm font-semibold inline-flex items-center no-underline shrink-0" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>Open</a>
            </div>

            {isPdf && (
              <div className="rounded-lg overflow-hidden" style={card}>
                <iframe src={file.url} title="Volunteer handbook" className="w-full" style={{ height: '78vh', border: 0, background: 'var(--surface)' }} />
              </div>
            )}

            {!isPdf && (
              <div className="rounded-lg p-5 text-center text-sm" style={{ ...card, color: 'var(--text-2)' }}>
                This handbook is a {/(\.pptx?|key)$/i.test(file.name || '') ? 'presentation' : 'document'}. Tap <b>Open</b> above to view or download it.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
