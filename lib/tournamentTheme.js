'use client'

// ════════════════════════════════════════════════════════════════════════
//  Tournament Portal — Light/Dark theme switch.
//
//  The colours themselves live once in app/globals.css (the "Navy and teal"
//  tokens: var(--accent), var(--surface), …). This hook only remembers the
//  desktop admin's Light/Dark choice and reflects it on <html data-tp-theme>,
//  which overrides the device setting. The phone portal sets nothing and so
//  follows the device. Components read colours via var(--…), never hexes.
// ════════════════════════════════════════════════════════════════════════

import { useCallback, useEffect, useState } from 'react'

const STORAGE_KEY = 'tp-theme'

function applyAttr(mode) {
  try {
    const el = document.documentElement
    if (mode === 'dark' || mode === 'light') el.setAttribute('data-tp-theme', mode)
    else el.removeAttribute('data-tp-theme')
  } catch { /* SSR / no document */ }
}

// Admin Light/Dark switch. `mode` is 'light' | 'dark' | 'system' (system =
// follow the device, no attribute). Defaults to the saved choice, else system.
export function useTpTheme() {
  const [mode, setMode] = useState('system')
  useEffect(() => {
    let saved = 'system'
    try {
      const s = window.localStorage.getItem(STORAGE_KEY)
      if (s === 'dark' || s === 'light') saved = s
    } catch { /* ignore */ }
    setMode(saved)
    applyAttr(saved)
  }, [])
  const choose = useCallback((next) => {
    setMode(next)
    applyAttr(next)
    try {
      if (next === 'system') window.localStorage.removeItem(STORAGE_KEY)
      else window.localStorage.setItem(STORAGE_KEY, next)
    } catch { /* ignore */ }
  }, [])
  // Toggle between explicit light and dark (what the top-bar switch does).
  const toggle = useCallback(() => choose(mode === 'dark' ? 'light' : 'dark'), [mode, choose])
  return { mode, setMode: choose, toggle }
}
