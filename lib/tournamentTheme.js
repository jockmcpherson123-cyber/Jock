'use client'

// ════════════════════════════════════════════════════════════════════════
//  Tournament Portal — Navy & teal design tokens.
//
//  One source for the Tournament Portal's look (admin desktop + crew phone +
//  team-lead phone). Taken from the "Tournament Portal Mockup" design canvas:
//  the "Navy and teal" scheme, with the status colours and surfaces from the
//  new-style boards. Light and dark are a matched pair.
//
//  Usage in React (inline styles): const t = useTpTheme(); t.tokens.accent …
//  Usage as CSS variables: <div style={tpVars(mode)}> then var(--tp-accent).
// ════════════════════════════════════════════════════════════════════════

import { useCallback, useEffect, useState } from 'react'

// ── Light ──────────────────────────────────────────────────────────────────
export const TP_LIGHT = {
  mode: 'light',
  // Surfaces
  page: '#F6F8FA',        // app background
  surface: '#FFFFFF',     // cards
  surface2: '#F6F8FA',    // subtle panels / sidebar (--surface-2)
  sidebar: '#F6F8FA',
  border: '#E3E8EE',
  line: '#D5DBE3',        // hairlines / dividers
  active: '#E9EDF3',      // selected sidebar row
  track: '#EDF0F4',       // progress-bar track
  // Text
  text: '#1A1F36',
  text2: '#3C4257',
  muted: '#687385',
  // Brand
  accent: '#1E3A5F',      // navy — buttons, active nav, links
  accentHover: '#152B47',
  onAccent: '#FFFFFF',
  teal: '#14A39A',        // teal dot / accent 2
  tealText: '#0F766E',    // teal text (passes contrast on white)
  // Chart series (AM = blue, PM = teal)
  chart1: '#2B5FA8',
  chart2: '#14A39A',
  // Hole chips
  chipBg: '#EEF2F7',
  chipText: '#1E3A5F',
  // Status — Done / Check / Fix (green / amber / red)
  okBg: '#E7F6EE', okFg: '#1C6E44',
  warnBg: '#FDF3E1', warnFg: '#8A5A0B',
  badBg: '#FDECEC', badFg: '#A3231F',
  // Misc
  urgentBg: '#FDECEC', urgentFg: '#A3231F',
  bellDot: '#C2410C',
}

// ── Dark ───────────────────────────────────────────────────────────────────
export const TP_DARK = {
  mode: 'dark',
  page: '#0B0C0D',
  surface: '#151617',
  surface2: '#0E0F10',
  sidebar: '#0E0F10',
  border: '#2A2B2F',
  line: '#34363B',
  active: '#26272B',
  track: '#26272B',
  text: '#EDEDEF',
  text2: '#C7CAD1',
  muted: '#8E939C',
  accent: '#5B8BD0',      // navy lifts to a readable blue on dark
  accentHover: '#79A3DD',
  onAccent: '#0B1626',
  teal: '#14A39A',
  tealText: '#4FD1C5',
  chart1: '#2B5FA8',
  chart2: '#14A39A',
  chipBg: '#1C2A3A',
  chipText: '#AFC6E6',
  okBg: '#132A1E', okFg: '#6BD198',
  warnBg: '#2C2213', warnFg: '#E7B160',
  badBg: '#301819', badFg: '#F2817A',
  urgentBg: '#301819', urgentFg: '#F2817A',
  bellDot: '#F97316',
}

export const tpTokens = (mode) => (mode === 'dark' ? TP_DARK : TP_LIGHT)

// Expose the tokens as CSS custom properties (--tp-accent, --tp-surface, …) so
// markup can use var(--tp-…) and the whole subtree re-themes from one place.
export function tpVars(mode) {
  const t = tpTokens(mode)
  const out = {}
  Object.keys(t).forEach((k) => { if (k !== 'mode') out[`--tp-${k}`] = t[k] })
  return out
}

const STORAGE_KEY = 'tp-theme'

// SSR-safe theme hook with a remembered Light/Dark choice. Defaults to light on
// the server and first paint, then syncs the saved choice after mount so the
// markup never mismatches during hydration.
export function useTpTheme() {
  const [mode, setMode] = useState('light')
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY)
      if (saved === 'dark' || saved === 'light') setMode(saved)
    } catch { /* private mode / blocked storage — stay light */ }
  }, [])
  const apply = useCallback((next) => {
    setMode(next)
    try { window.localStorage.setItem(STORAGE_KEY, next) } catch { /* ignore */ }
  }, [])
  const toggle = useCallback(() => apply(mode === 'dark' ? 'light' : 'dark'), [mode, apply])
  return { mode, tokens: tpTokens(mode), setMode: apply, toggle, vars: tpVars(mode) }
}
