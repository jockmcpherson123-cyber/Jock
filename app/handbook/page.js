'use client'

// Public volunteer handbook — a page-flip "book" of the uploaded document.
// Volunteers open it from the link/QR in Setup. Reads the tournament id from the
// URL (?t=…) and the uploaded file via the public API (no login required). A PDF
// is rasterized in the browser (pdf.js) at device resolution and shown as a real
// book (page-flip): the cover alone, then facing-page spreads on a wide screen,
// single-page with swipe on a phone. A non-PDF (e.g. PowerPoint) falls back to an
// Open/download button.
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

  if (err) return <Shell><Note>{err}</Note></Shell>
  if (!info) return <Shell><div className="text-center mt-16" style={{ color: 'var(--muted)' }}>Loading…</div></Shell>
  if (!file) return <Shell><Note>The handbook hasn&apos;t been published yet. Check back soon.</Note></Shell>
  if (isPdf) return <BookReader file={file} title={info.name} />

  // Non-PDF (PowerPoint, etc.) — can't flip; offer to open/download.
  return (
    <Shell>
      <Note>
        <p className="text-sm font-semibold mb-2" style={{ color: 'var(--text)' }}>{file.name || 'Handbook'}</p>
        <a href={file.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 px-5 rounded-md text-sm font-semibold items-center no-underline" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>Open handbook</a>
      </Note>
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
function Note({ children }) {
  return <div className="rounded-lg p-6 text-center max-w-md mx-auto mt-10" style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text-2)' }}>{children}</div>
}

// The flip-book itself. Rasterizes the PDF once at device resolution, then (re)builds
// a page-flip book sized to fit the screen: one page on a phone, a facing-page
// spread on a wide screen. Rebuilds on resize/rotate, keeping the current page.
function BookReader({ file, title }) {
  const stageRef = useRef(null)
  const holderRef = useRef(null)
  const pfRef = useRef(null)
  const imgsRef = useRef([])
  const ratioRef = useRef(1.29)
  const PageFlipRef = useRef(null)
  const [status, setStatus] = useState('Preparing your book…')
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [page, setPage] = useState(0)
  const [count, setCount] = useState(0)
  const [isPortrait, setIsPortrait] = useState(true)
  const [showRotate, setShowRotate] = useState(true)

  const build = (startPage = 0) => {
    const stage = stageRef.current, holder = holderRef.current, PageFlip = PageFlipRef.current
    const imgs = imgsRef.current
    if (!stage || !holder || !PageFlip || !imgs.length) return
    const ratio = ratioRef.current
    const cw = stage.clientWidth - 16, ch = stage.clientHeight - 8
    if (cw <= 0 || ch <= 0) return
    const portrait = cw < 760
    setIsPortrait(portrait)
    let pageW, pageH
    if (portrait) { pageW = Math.min(cw, ch / ratio); pageH = pageW * ratio }
    else { pageH = Math.min(ch, (cw / 2) * ratio); pageW = pageH / ratio; if (pageW * 2 > cw) { pageW = cw / 2; pageH = pageW * ratio } }
    pageW = Math.floor(pageW); pageH = Math.floor(pageH)
    if (pfRef.current) { try { pfRef.current.destroy() } catch { /* ignore */ } holder.innerHTML = '' }
    const pf = new PageFlip(holder, {
      width: pageW, height: pageH, size: 'fixed', showCover: true, usePortrait: portrait,
      maxShadowOpacity: 0.5, drawShadow: true, flippingTime: 600, mobileScrollSupport: false,
      swipeDistance: 18, startPage: Math.max(0, Math.min(startPage, imgs.length - 1)),
    })
    pf.loadFromImages(imgs)
    pf.on('flip', (e) => setPage(e.data))
    pfRef.current = pf
    setPage(pf.getCurrentPageIndex())
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const [pdfjsLib, pfMod] = await Promise.all([import('pdfjs-dist'), import('page-flip')])
        pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs'
        const PageFlip = pfMod.PageFlip || pfMod.default?.PageFlip || (typeof window !== 'undefined' && window.St?.PageFlip)
        if (!PageFlip) throw new Error('reader-unavailable')
        PageFlipRef.current = PageFlip

        const pdf = await pdfjsLib.getDocument(file.url).promise
        if (cancelled) return

        // Size the render to how big a page actually gets on THIS screen, in
        // device pixels, so it's crisp whether it's one page on a phone or a
        // two-page spread on a laptop (and either way after a rotate). Use the
        // screen's own dimensions, not just width, so the cap isn't too low on a
        // wide display.
        const p1 = await pdf.getPage(1)
        const r0 = p1.getViewport({ scale: 1 })
        const ratio = r0.height / r0.width
        ratioRef.current = ratio
        const big = Math.max(window.innerWidth, window.innerHeight)
        const small = Math.min(window.innerWidth, window.innerHeight)
        const singleW = Math.min(small, big / ratio)           // one page (portrait)
        const spreadW = Math.min(big / 2, small / ratio)       // one page of a spread (wide)
        const maxPageCss = Math.max(singleW, spreadW)
        const dpr = Math.min(window.devicePixelRatio || 1, 3)
        const targetW = Math.round(Math.min(1700, Math.max(900, maxPageCss * dpr)))

        const imgs = []
        for (let i = 1; i <= pdf.numPages; i++) {
          const pg = i === 1 ? p1 : await pdf.getPage(i)
          const base = pg.getViewport({ scale: 1 })
          const vp = pg.getViewport({ scale: targetW / base.width })
          const canvas = document.createElement('canvas')
          canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height)
          await pg.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise
          imgs.push(canvas.toDataURL('image/jpeg', 0.9))
          if (cancelled) return
          setStatus(`Preparing your book… ${i} of ${pdf.numPages}`)
        }
        if (cancelled) return
        imgsRef.current = imgs
        setCount(imgs.length)
        setReady(true)
        requestAnimationFrame(() => build(0))
      } catch (e) {
        console.error(e)
        if (!cancelled) setFailed(true)
      }
    })()
    return () => { cancelled = true; try { pfRef.current?.destroy() } catch { /* ignore */ } pfRef.current = null }
  }, [file.url])

  // Rebuild to fit on resize / rotate, keeping the current page.
  useEffect(() => {
    let t
    const onResize = () => { clearTimeout(t); t = setTimeout(() => build(pfRef.current ? pfRef.current.getCurrentPageIndex() : 0), 220) }
    window.addEventListener('resize', onResize)
    window.addEventListener('orientationchange', onResize)
    return () => { clearTimeout(t); window.removeEventListener('resize', onResize); window.removeEventListener('orientationchange', onResize) }
  }, [])

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'ArrowRight') pfRef.current?.flipNext(); else if (e.key === 'ArrowLeft') pfRef.current?.flipPrev() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (failed) {
    return (
      <Shell>
        <Note>
          <p className="text-sm mb-3" style={{ color: 'var(--text-2)' }}>We couldn&apos;t open the book view on this device.</p>
          <a href={file.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 px-5 rounded-md text-sm font-semibold items-center no-underline" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>Open the PDF instead</a>
        </Note>
      </Shell>
    )
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#0E1B2E', display: 'flex', flexDirection: 'column', fontFamily: 'Inter, system-ui, sans-serif', WebkitTapHighlightColor: 'transparent' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', paddingTop: 'max(10px, env(safe-area-inset-top))' }}>
        <div style={{ minWidth: 0, flex: 1 }}>
          <p style={{ margin: 0, fontSize: 11, letterSpacing: '0.16em', textTransform: 'uppercase', color: '#8aa0b8' }}>Volunteer Handbook</p>
          <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title || 'Tournament'}</p>
        </div>
        {ready && count > 0 && (
          <span style={{ fontSize: 12, fontWeight: 700, color: '#0E1B2E', background: '#e8eef5', borderRadius: 999, padding: '4px 11px', whiteSpace: 'nowrap' }}>{page + 1} of {count}</span>
        )}
        <a href={file.url} target="_blank" rel="noopener noreferrer" aria-label="Open the PDF" style={{ fontSize: 12, fontWeight: 600, color: '#cdd9e6', textDecoration: 'none', border: '1px solid #2b3f57', borderRadius: 8, padding: '5px 10px' }}>PDF</a>
      </div>

      <div ref={stageRef} style={{ flex: 1, position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '4px 8px', minHeight: 0 }}>
        {!ready && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, color: '#9fb3c8', zIndex: 5, pointerEvents: 'none' }}>
            <div style={{ width: 30, height: 30, border: '3px solid #2b3f57', borderTopColor: '#7fb0e8', borderRadius: '50%', animation: 'hbspin 0.8s linear infinite' }} />
            <p style={{ margin: 0, fontSize: 13 }}>{status}</p>
          </div>
        )}
        <div ref={holderRef} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }} />
        {ready && isPortrait && showRotate && (
          <button onClick={() => setShowRotate(false)} aria-label="Dismiss" style={{ position: 'absolute', top: 6, left: '50%', transform: 'translateX(-50%)', display: 'flex', alignItems: 'center', gap: 7, background: 'rgba(232,238,245,0.95)', color: '#0E1B2E', border: 'none', borderRadius: 999, padding: '6px 13px', fontSize: 12, fontWeight: 600, boxShadow: '0 2px 10px rgba(0,0,0,0.3)', cursor: 'pointer' }}>
            <span style={{ fontSize: 15 }}>↻</span> Turn your phone sideways to see two pages <span style={{ opacity: 0.5, marginLeft: 2 }}>✕</span>
          </button>
        )}
      </div>

      {ready && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 24, padding: '8px 14px', paddingBottom: 'max(14px, env(safe-area-inset-bottom))' }}>
          <button onClick={() => pfRef.current?.flipPrev()} disabled={page <= 0} aria-label="Previous page" style={navBtn(page <= 0)}>‹</button>
          <span style={{ fontSize: 12, color: '#8aa0b8', minWidth: 90, textAlign: 'center' }}>Swipe to turn pages</span>
          <button onClick={() => pfRef.current?.flipNext()} disabled={page >= count - 1} aria-label="Next page" style={navBtn(page >= count - 1)}>›</button>
        </div>
      )}
      <style>{`@keyframes hbspin{to{transform:rotate(360deg)}}`}</style>
    </div>
  )
}

function navBtn(disabled) {
  return {
    width: 52, height: 52, borderRadius: '50%', border: '1px solid #2b3f57',
    background: disabled ? '#16263b' : '#1d3450', color: disabled ? '#45566b' : '#fff',
    fontSize: 26, lineHeight: '48px', cursor: disabled ? 'default' : 'pointer', padding: 0,
    WebkitTapHighlightColor: 'transparent', flex: '0 0 auto',
  }
}
