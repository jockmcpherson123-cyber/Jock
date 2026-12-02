// ── Product-type colours (one source) ───────────────────────────────────────
// A product shows the same colour in the app as it does in the 2027 Pesticide
// Plan spreadsheet, which colours every product by its TYPE. The colour comes
// only from the product's Type in the Chemical Library — nothing is stored per
// spray — and every screen reads it from here, so no colour is typed twice.
//
// bg = the fill (the spreadsheet's legend colour); text = readable foreground.
// A type not listed here (Biological, or none/unknown) gets NO colour — the
// app's normal look — until Jock picks one.
export const TYPE_COLORS = {
  Fertilizer:       { bg: '#85FF85', text: '#1a1a1a' }, // light green
  Fungicide:        { bg: '#FFB66D', text: '#1a1a1a' }, // orange
  Herbicide:        { bg: '#FFFF00', text: '#1a1a1a' }, // yellow
  Insecticide:      { bg: '#C0C0C0', text: '#1a1a1a' }, // grey
  'Wetting Agent':  { bg: '#00FFFF', text: '#1a1a1a' }, // cyan
  'Growth Reg':     { bg: '#FE5454', text: '#ffffff' }, // red
  Pigment:          { bg: '#F622AA', text: '#ffffff' }, // pink
  Phosphite:        { bg: '#9B38B5', text: '#ffffff' }, // purple
}

// Canonical type key from a free-form type name, ignoring case and a trailing
// "s" (so "Fungicides" = "Fungicide", "Growth Regulators" = "Growth Reg").
const TYPE_ALIASES = {
  fungicide: 'Fungicide',
  herbicide: 'Herbicide',
  insecticide: 'Insecticide',
  fertilizer: 'Fertilizer',
  'wetting agent': 'Wetting Agent',
  'growth reg': 'Growth Reg',
  'growth regulator': 'Growth Reg',
  pigment: 'Pigment',
  phosphite: 'Phosphite',
  biological: 'Biological',
}

export function canonicalType(type) {
  if (!type) return null
  let k = String(type).trim().toLowerCase()
  if (k.endsWith('s')) k = k.slice(0, -1)
  return TYPE_ALIASES[k] || null
}

// The {bg, text} for a product type, or null when the type has no colour
// (Biological, none, or anything not in the legend).
export function typeColorOf(type) {
  const k = canonicalType(type)
  return k ? (TYPE_COLORS[k] || null) : null
}
