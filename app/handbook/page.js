'use client'

// Public volunteer handbook — a page-flip "book" of the uploaded document.
// Volunteers open it from the link/QR in Setup. Reads the tournament id from the
// URL (?t=…) and the uploaded file via the public API (no login required). A PDF
// is rasterized in the browser (pdf.js) and shown as a real book (page-flip): the
// cover alone, then facing-page spreads, single-page with swipe on a phone. A
// non-PDF (e.g. PowerPoint) falls back to an Open/download button.
import { useEffect, useRef, useState } from 'react'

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

  if (err) {
    return <Shell><div className="rounded-lg p-6 text-center max-w-md mx-auto mt-10" style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text-2)' }}>{err}</div></Shell>
  }
  if (!info) {
    return <Shell><div className="text-center mt-16" style={{ color: 'var(--muted)' }}>Loading…</div></Shell>
  }
  if (!file) {
    return <Shell><div className="rounded-lg p-6 text-center max-w-md mx-auto mt-10" style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text-2)' }}>The handbook hasn&apos;t been published yet. Check back soon.</div></Shell>
  }
  if (isPdf) return <BookReader file={file} title={info.name} />

  // Non-PDF (PowerPoint, etc.) — can't flip; offer to open/download.
  return (
    <Shell>
      <div className="rounded-lg p-6 text-center max-w-md mx-auto mt-10 space-y-3" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
        <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>{file.name || 'Handbook'}</p>
        <p className="text-sm" style={{ color: 'var(--text-2)' }}>Tap below to open the handbook.</p>
        <a href={file.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 px-5 rounded-md text-sm font-semibold items-center no-underline" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>Open handbook</a>
      </div>
    </Shell>
  )
}

function Shell({ children }) {
  return (
    <div className="tp" style={{ minHeight: '100vh', background: 'var(--side)', color: 'var(--text)', fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div className="max-w-2xl mx-auto px-4 py-8">{children}</div>
    </div>
  )
}

// The flip-book itself. Rasterizes the PDF once, then hands the page images to
// page-flip (StPageFlip) in a dark "reading room" with a page counter and
// prev/next controls. Tapping the right/left half of the book also turns pages.
function BookReader({ file, title }) {
  const holderRef = useRef(null)
  const pfRef = useRef(null)
  const [status, setStatus] = useState('Preparing your book…')
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [page, setPage] = useState(0)
  const [count, setCount] = useState(0)

  useEffect(() => {
    let cancelled = false
    let pf = null
    ;(async () => {
      try {
        const [pdfjsLib, pfMod] = await Promise.all([import('pdfjs-dist'), import('page-flip')])
        pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs'
        const PageFlip = pfMod.PageFlip || pfMod.default?.PageFlip || (typeof window !== 'undefined' && window.St?.PageFlip)
        if (!PageFlip) throw new Error('reader-unavailable')

        const portrait = typeof window !== 'undefined' && window.matchMedia('(max-width: 820px)').matches
        const pdf = await pdfjsLib.getDocument(file.url).promise
        if (cancelled) return
        const imgs = []
        for (let i = 1; i <= pdf.numPages; i++) {
          const pg = await pdf.getPage(i)
          const base = pg.getViewport({ scale: 1 })
          const scale = (portrait ? 760 : 920) / base.width
          const vp = pg.getViewport({ scale })
          const canvas = document.createElement('canvas')
          canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height)
          await pg.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise
          imgs.push(canvas.toDataURL('image/jpeg', 0.82))
          if (cancelled) return
          setStatus(`Preparing your book… ${i} of ${pdf.numPages}`)
        }
        if (cancelled || !holderRef.current) return

        const baseW = portrait ? 360 : 440
        const baseH = Math.round(baseW * (imgs[0] ? 1 : 1) * 1100 / 850)
        pf = new PageFlip(holderRef.current, {
          width: baseW, height: baseH,
          size: 'stretch', minWidth: 280, maxWidth: 1100, minHeight: 360, maxHeight: 1500,
          showCover: true, usePortrait: portrait, mobileScrollSupport: false,
          maxShadowOpacity: 0.5, drawShadow: true, flippingTime: 650, swipeDistance: 20,
        })
        pf.loadFromImages(imgs)
        pfRef.current = pf
        setCount(imgs.length)
        setPage(0)
        pf.on('flip', (e) => setPage(e.data))
        setReady(true)
      } catch (e) {
        console.error(e)
        if (!cancelled) setFailed(true)
      }
    })()
    return () => { cancelled = true; try { pf?.destroy() } catch { /* ignore */ } pfRef.current = null }
  }, [file.url])

  const prev = () => pfRef.current?.flipPrev()
  const next = () => pfRef.current?.flipNext()

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'ArrowRight') next(); else if (e.key === 'ArrowLeft') prev() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (failed) {
    return (
      <Shell>
        <div className="rounded-lg p-6 text-center max-w-md mx-auto mt-10 space-y-3" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
          <p className="text-sm" style={{ color: 'var(--text-2)' }}>We couldn&apos;t open the book view on this device.</p>
          <a href={file.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 px-5 rounded-md text-sm font-semibold items-center no-underline" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>Open the PDF instead</a>
        </div>
      </Shell>
    )
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#0E1B2E', display: 'flex', flexDirection: 'column', fontFamily: 'Inter, system-ui, sans-serif' }}>
      {/* Top bar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', color: '#cdd9e6' }}>
        <div style={{ minWidth: 0, flex: 1 }}>
          <p style={{ margin: 0, fontSize: 11, letterSpacing: '0.16em', textTransform: 'uppercase', color: '#8aa0b8' }}>Volunteer Handbook</p>
          <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title || 'Tournament'}</p>
        </div>
        {ready && count > 0 && (
          <span style={{ fontSize: 12, fontWeight: 700, color: '#0E1B2E', background: '#e8eef5', borderRadius: 999, padding: '4px 11px', whiteSpace: 'nowrap' }}>{page + 1} of {count}</span>
        )}
        <a href={file.url} target="_blank" rel="noopener noreferrer" title="Open the PDF" aria-label="Open the PDF" style={{ fontSize: 12, fontWeight: 600, color: '#cdd9e6', textDecoration: 'none', border: '1px solid #2b3f57', borderRadius: 8, padding: '5px 10px' }}>PDF</a>
      </div>

      {/* Book stage */}
      <div style={{ flex: 1, position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '4px 8px 8px', minHeight: 0 }}>
        {!ready && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, color: '#9fb3c8', zIndex: 5, pointerEvents: 'none' }}>
            <div style={{ width: 30, height: 30, border: '3px solid #2b3f57', borderTopColor: '#7fb0e8', borderRadius: '50%', animation: 'hbspin 0.8s linear infinite' }} />
            <p style={{ margin: 0, fontSize: 13 }}>{status}</p>
          </div>
        )}
        <div ref={holderRef} style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }} />
      </div>

      {/* Controls */}
      {ready && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 24, padding: '8px 14px 16px' }}>
          <button onClick={prev} disabled={page <= 0} aria-label="Previous page" style={navBtn(page <= 0)}>‹</button>
          <span style={{ fontSize: 12, color: '#8aa0b8', minWidth: 64, textAlign: 'center' }}>Tap a page to turn</span>
          <button onClick={next} disabled={page >= count - 1} aria-label="Next page" style={navBtn(page >= count - 1)}>›</button>
        </div>
      )}
      <style>{`@keyframes hbspin{to{transform:rotate(360deg)}} .stf__parent{margin:0 auto}`}</style>
    </div>
  )
}

function navBtn(disabled) {
  return {
    width: 48, height: 48, borderRadius: '50%', border: '1px solid #2b3f57',
    background: disabled ? '#16263b' : '#1d3450', color: disabled ? '#45566b' : '#fff',
    fontSize: 24, lineHeight: '44px', cursor: disabled ? 'default' : 'pointer', padding: 0,
  }
}
