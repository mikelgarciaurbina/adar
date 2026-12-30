// Draws one picture of a set: compose.html?set=<name>&n=<index>. The sets are in sets.js.
import { SETS } from './sets.js'
const q = new URLSearchParams(location.search)
const set = SETS[q.get('set')], n = +(q.get('n') ?? 0)
const W = innerWidth, H = innerHeight
const COLORS = {
  night: { fern: '#C5F56A', moss: '#46E2B4', sea: '#6CB4FF', heather: '#B595FF', ember: '#FF8C5F', sun: '#FFD36E' },
  fern: { fern: '#0A0D0C', moss: '#0B6B50', sea: '#1D5FA8', heather: '#5B3BB0', ember: '#A8401A', sun: '#7A5A00' },
  day: { fern: '#5C9A12', moss: '#0F9E79', sea: '#2B7FD6', heather: '#7A52D6', ember: '#D9602F', sun: '#C28A00' }
}
const el = (tag, cls, style = {}, html) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const [k, v] of Object.entries(style)) e.style[k] = typeof v === 'number' && !['opacity', 'zIndex', 'fontWeight', 'lineHeight'].includes(k) ? v + 'px' : v; if (html !== undefined) e.innerHTML = html; return e }
const img = (src, style) => { const i = el('img', '', style); i.src = src; return i }

// Where a lane is at x, so that a commit always sits on its line.
function yAt(at, x) {
  const i = Math.max(1, at.findIndex(p => p[0] >= x)), [a, b] = at[i - 1], [c, d] = at[i], m = (a + c) / 2
  if (b === d) return b
  let lo = 0, hi = 1, t = .5
  for (let k = 0; k < 30; k++) { t = (lo + hi) / 2; const u = 1 - t; (u ** 3 * a + 3 * u * u * t * m + 3 * u * t * t * m + t ** 3 * c < x) ? lo = t : hi = t }
  const u = 1 - t
  return u ** 3 * b + 3 * u * u * t * b + 3 * u * t * t * d + t ** 3 * d
}

// The lanes run through the whole set: x counts pictures, y is a share of the height.
function lanes(theme) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('class', 'lanes'); svg.setAttribute('width', W); svg.setAttribute('height', H); svg.setAttribute('viewBox', `${n * W} 0 ${W} ${H}`)
  const c = COLORS[theme], w = set.lane ?? 9
  let body = theme === 'night' ? `<defs><filter id="g" x="-20%" y="-20%" width="140%" height="140%" filterUnits="userSpaceOnUse" x="${n * W - 200}" y="0" width="${W + 400}" height="${H}"><feGaussianBlur stdDeviation="${w * 2.6}"/></filter></defs>`.replace('x="-20%" y="-20%" width="140%" height="140%" ', '') : ''
  const lines = [], nodes = []
  // The main branch goes last, over the ones that join it.
  for (const l of [...set.lanes].sort((a, b) => (a.color === 'fern') - (b.color === 'fern'))) {
    let d = ''
    l.at.forEach(([x, y], i) => {
      const X = x * W, Y = y * H
      if (!i) { d = `M${X} ${Y}`; return }
      const [px, py] = l.at[i - 1], PX = px * W, PY = py * H, m = (PX + X) / 2
      d += Y === PY ? `L${X} ${Y}` : `C${m} ${PY} ${m} ${Y} ${X} ${Y}`
    })
    lines.push(`<path d="${d}" fill="none" stroke="${c[l.color]}" stroke-width="${w}" stroke-linecap="round"/>`)
    for (const [x, , solid] of l.nodes ?? []) nodes.push(`<circle cx="${x * W}" cy="${yAt(l.at, x) * H}" r="${w * 1.9}" fill="${solid ? c[l.color] : { night: '#0A0D0C', fern: '#C5F56A', day: '#F4F1EA' }[theme]}" stroke="${c[l.color]}" stroke-width="${w * .82}"/>`)
  }
  if (theme === 'night') body += `<g filter="url(#g)" opacity=".55">${lines.join('')}</g>`
  svg.innerHTML = body + lines.join('') + nodes.join('')
  return svg
}

function phone({ shot, w, x, y, rot = 0, ratio = 2622 / 1206, kind = 'iphone' }) {
  const F = { iphone: [.026, .152], ipad: [.024, .038], duo: [.026, .085] }[kind]
  const b = w * F[0], e = Math.max(3, w * (kind === 'ipad' ? .003 : .0065)), r = w * F[1], sw = w - 2 * b - 2 * e, sh = sw * ratio, h = sh + 2 * b + 2 * e
  const p = el('div', 'phone', { left: x ?? (W - w) / 2, top: y, width: w, height: h, borderRadius: r, transform: rot ? `rotate(${rot}deg)` : '' })
  if (kind === 'iphone') for (const [side, top, len] of [['l', .16, .035], ['l', .225, .065], ['l', .305, .065], ['r', .25, .105]])
    p.append(el('div', 'key', { [side === 'l' ? 'left' : 'right']: -w * .005, top: h * top, width: w * .012, height: h * len, borderRadius: w * .004 }))
  p.append(el('div', 'edge'), el('div', 'body', { inset: e + 'px', borderRadius: r - e }))
  const s = el('div', 'screen', { left: b + e, top: b + e, width: sw, height: sh, borderRadius: r - e - b })
  s.append(img(`captures/${shot}.png`))
  if (kind === 'iphone') s.append(el('div', 'island', { top: sw * .035, width: sw * .311, height: sw * .092, borderRadius: sw }))
  if (kind === 'duo') s.append(el('div', 'island', { transform: 'none', left: sw * .858, top: sw * .063, width: sw * .08, height: sw * .08, borderRadius: sw }))
  p.append(s)
  return p
}
// A piece of a capture, enlarged over it. crop: [x, y, w, h] in the capture's own pixels.
function pop({ shot, crop, w, x, y, size, radius = 40, rot = 0, plain }) {
  const k = w / crop[2]
  const c = el('div', 'card' + (plain ? '' : ' pop'), { left: x ?? (W - w) / 2, top: y, width: w, height: crop[3] * k, borderRadius: radius, transform: rot ? `rotate(${rot}deg)` : '' })
  c.append(img(`captures/${shot}.png`, { width: size * k, left: -crop[0] * k, top: -crop[1] * k }))
  return c
}

// The app's own screen with rounded corners and no device around it.
function sheet({ shot, w, x, y, h, size, ratio, from = 0, radius = 56 }) {
  const k = w / size
  const c = el('div', 'card pop', { left: x ?? (W - w) / 2, top: y, width: w, height: h ?? size * ratio * k, borderRadius: radius, borderWidth: 2 })
  c.append(img(`captures/${shot}.png`, { width: w, left: 0, top: -from * k }))
  return c
}

const it = set.pictures[n], theme = it.theme ?? 'night'
const panel = el('div', 'panel ' + theme, it.bg ? { background: it.bg } : {})
for (const g of it.glows ?? []) panel.append(el('div', 'glow', { background: `radial-gradient(${g})` }))
for (const a of it.art ?? []) panel.append(img(`art/${a.src}.jpg`, { width: a.w, left: a.x ?? (W - a.w) / 2, top: a.y, opacity: a.opacity ?? 1, WebkitMaskImage: a.mask ?? 'linear-gradient(90deg, transparent, #000 9%, #000 91%, transparent), linear-gradient(transparent, #000 7%, #000 93%, transparent)', WebkitMaskComposite: 'source-in' }))
panel.querySelectorAll(':scope > img').forEach(i => { i.className = 'art' })
if (set.lanes && !it.quiet) panel.append(lanes(theme))
if (it.title) panel.append(el('h1', '', { fontSize: it.size ?? set.size, left: set.pad, right: set.pad, top: it.top ?? set.top, textAlign: it.align ?? set.align, ...it.titleStyle }, it.title))
if (it.sub) panel.append(el('p', 'sub', { fontSize: set.sub, left: set.pad, right: set.pad, top: it.subTop ?? set.subTop, textAlign: it.align ?? set.align, ...it.subStyle }, it.sub))
for (const p of it.phones ?? []) panel.append(phone(p))
for (const p of it.sheets ?? []) panel.append(sheet(p))
for (const p of it.pops ?? []) panel.append(pop(p))
for (const h of it.html ?? []) panel.append(el('div', '', { position: 'absolute', ...h.style }, h.html))
document.body.append(panel)
await document.fonts.ready
await Promise.all(['600 80px Geist', '450 40px Geist', 'italic 80px "Instrument Serif"', '500 40px "Geist Mono"'].map(f => document.fonts.load(f)))
await Promise.all([...document.images].map(i => i.decode()))
requestAnimationFrame(() => requestAnimationFrame(() => { window.ready = true }))
