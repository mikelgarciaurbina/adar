export type Division = { axis: 'none' } | { axis: 'horizontal'|'vertical'; x: number; y: number; width: number; height: number }
export interface Halves {
  axis: 'horizontal'|'vertical'
  before: number
  gap: number
  after: number
}
// The M02 viewfinder is 248 pt plus a 14 pt gap and 3 pt outline on each
// side. AdarWindow already confines pairing to one side of a hinge.
export function scannerFrame(w: number, h: number, scale: number, fold?: Halves) {
  const width = fold?.axis === 'vertical' ? Math.max(fold.before, fold.after) : w
  const height = fold?.axis === 'horizontal' ? fold.before : h
  const sideBySide = height < 480 && width >= 480
  const available = height - 160 - (sideBySide ? 0 : 62 + 80 * scale)
  const size = Math.min(282, Math.max(0, width - 48), Math.max(152, available))
  return { size, sideBySide }
}

interface Insets { left: number; top: number; right: number; bottom: number }

// On Android the keyboard metric is the IME inset minus the bottom
// system bar. Its screenY, in contrast, is relative to the display and
// may include any distance from the top of a floating app window.
export function keyboardPadding(windowHeight: number, containerHeight: number, bottom: number, ime: number) {
  if (!(ime > 0) || !(containerHeight > 0)) return 0
  const outside = Math.max(0, windowHeight - containerHeight)
  return Math.min(containerHeight, Math.max(0, ime + bottom - outside))
}

// Coordinates are in the native window's points/dp. The OS may report a line
// of zero width, a fully occluding hinge or a region with margins included.
export function halves(width: number, height: number, insets: Insets, region?: Division): Halves | undefined {
  if (!region || region.axis === 'none') return
  const book = region.axis === 'vertical'
  const length = book ? width - insets.left - insets.right : height - insets.top - insets.bottom
  const thickness = book ? region.width : region.height
  const center = (book ? region.x - insets.left : region.y - insets.top) + thickness / 2
  if (!Number.isFinite(center) || thickness < 0 || !Number.isFinite(length)) return
  const half = Math.max(20, thickness / 2)
  const before = Math.max(0, Math.min(length, center - half))
  const after = Math.max(0, Math.min(length, length - center - half))
  if (before + after >= length || (before < 1 && after < 1)) return
  return { axis: region.axis, before, after, gap: length - before - after }
}

// Text on a bar, a tab or a badge stops growing here, or its neighbours
// would leave the screen. Titles and content follow the device to the end.
export const barScale = 1.35
export const capped = (scale: number, most = barScale) => Math.min(scale, most)

// Text this large leaves no room beside a name: what follows it goes below.
export const large = 1.5

// The least of its row that a title keeps, so what no longer fits beside it
// drops to the next line. It is a share and a minimum on purpose: as a basis,
// Yoga can go on with an earlier and much smaller measure of the title.
export function titleShare(scale: number, normal = 45) {
  return `${scale >= large ? 62 : normal}%` as const
}

// The most a sheet can take of a window which already excludes the keyboard.
// A strip of the page below stays in sight unless there is little room.
export function sheetHeight(available: number, top: number) {
  const free = Math.max(0, available - top)
  return free < 480 ? free : Math.min(available * .92, free - 8)
}

// The window's own height, from what its content measures. The keyboard only
// takes from it for a while: a page under a sheet keeps its full size.
export interface Frame { window: string; height: number; full: number }
export function measured(before: Frame, window: string, height: number): Frame {
  const full = before.window === window ? Math.max(before.full, height) : height
  return before.window === window && before.height === height && before.full === full ? before : { window, height, full }
}

export function panelCount(w: number, h: number, scale: number, fold?: Halves) {
  if (fold?.axis === 'vertical') return Math.min(fold.before,fold.after) >= 238 * scale ? 2 : 1
  if (fold?.axis === 'horizontal' || h / scale < 480 || w / scale < 600) return 1
  return w / scale < 1000 ? 2 : 3
}

// Keep new activity off the first actionable row on a phone. In a workspace
// the bottom edge belongs to the text input, the terminal or its shortcuts.
// With a vertical hinge, keep the full notice on the larger page.
export function noticeFrame(w: number, h: number, scale: number, list: boolean, fold?: Halves) {
  const book = fold?.axis === 'vertical' ? fold : undefined
  const height = fold?.axis === 'horizontal' ? fold.before : h
  const side = book ? Math.max(book.before, book.after) : w
  const width = Math.min(520, Math.max(0, side - 24))
  const offset = book && book.after >= book.before ? w - side : 0
  const left = offset + (side - width) / 2
  const bottom = list && !fold && height >= 400 && panelCount(w,h,scale) === 1
  return {
    frame: { left, width, ...(bottom ? { bottom: 12 } : { top: Math.min(68, height * .17) }) },
    compact: width / scale < 250
  }
}

// The strip the system reserves on a side, the free part of its height and the
// axis its clock and controls share, which is not the middle of the strip.
export type Rail = { x: number; y: number; width: number; height: number; center?: number }

// As wide as the nearest side allows, so the tabs share that axis.
export function railMargins({ x, width, center = x + width / 2 }: Rail) {
  const axis = center - x
  const half = Math.min(axis, width - axis, 41) - 3
  return { paddingLeft: axis - half, paddingRight: width - axis - half }
}

export function paneWidths(width: number, scale: number, count: number, a: number, b: number, fold?: Halves) {
  if (fold?.axis === 'vertical' && count === 2) return [fold.before, fold.after]
  const area = Math.max(0,width - (count - 1))
  const min = Math.min(256 * scale, area / count)
  const max = area - min * (count - 1)
  const clamp = (n: number, upper: number) => Math.min(Math.max(min,n),Math.max(min,upper))
  const first = count === 1 ? area : clamp(a * area, max)
  const last = count === 3 ? clamp(b * area, area - min - first) : 0
  return [first,area - first - last,last].slice(0,count)
}

// A transparent native modal covers the entire window, including the strip
// reserved for system controls on a closed Duo and landscape cutouts.
// Bottom sheets draw their own bottom inset inside the panel.
export function sheetPadding(insets: Insets, compact: boolean, fold?: Halves) {
  const gutter = fold ? 12 : 0
  return {
    paddingLeft: insets.left + gutter,
    paddingRight: insets.right + gutter,
    paddingTop: insets.top,
    paddingBottom: compact && !fold ? 0 : insets.bottom
  }
}

// A modal occupies the right page of a book or the lower half of a tabletop.
// When the keyboard fills the lower half, keep the prompt visible above it.
export function sheetMargins(fold?: Halves, keyboard = false) {
  if (!fold) return {}
  if (fold.axis === 'vertical') return fold.after < 232 && fold.before > fold.after ?
    { marginRight: fold.after+fold.gap } : { marginLeft: fold.before+fold.gap }
  if (keyboard) return { maxHeight: fold.before, marginTop: 0 }
  return fold.after < 180 && fold.before > fold.after ?
    { marginBottom: fold.after+fold.gap } : { marginTop: fold.before+fold.gap }
}

// Preserve the selected surface, then its nearest neighbours, on resize.
// "expanded" is rebuilt from current data. Never retain a previous repo's UI.
export function keepPane<P extends { id:string }>(normal:P[], count:number, id:string|undefined, expanded:()=>P[]):P[] {
  if (!id || normal.some(p=>p.id===id)) return normal
  const candidates = expanded()
  const at = candidates.findIndex(p=>p.id===id)
  if (at<0) return normal
  const start = Math.max(0,at-count+1)
  return candidates.slice(start,start+count)
}

// Proportions of the leading and trailing surfaces. A handle moved while
// reading a file must not squeeze the graph or both terminals afterwards.
export type Proportions = [number, number]
export const panelSizes = {
  list: [.34,.36], graph: [.55,.36], graphRefs: [.215,.29],
  graphDiff: [.29,.47], diff: [.39,.36], review: [.23,.47],
  files: [.30,.36], editor: [.22,.27], agents: [.29,.27],
  agentTurn: [.43,.36], split: [.5,.36], terminals: [.36,.28]
} satisfies Record<string,Proportions>
export type PanelLayout = keyof typeof panelSizes

export function panelLayout(section:string|undefined,detail:string|undefined,count:number,turn:boolean):PanelLayout {
  if (detail==='agent') return count===3 ? 'agents' : turn ? 'agentTurn':'list'
  if (detail==='session' || section==='terminal') return count===3 ? 'terminals':'split'
  if (detail==='diff') return count<3 ? 'diff':section==='graph' ? 'graphDiff':'review'
  if (section==='graph') return count===3 ? 'graphRefs':'graph'
  if (section==='files') return count===3 ? 'editor':'files'
  return 'list'
}

// The other divider stays where it is. Never persist an out-of-range drag
// that could otherwise silently change the layout when the window grows.
export function movedDivider(widths:number[],scale:number,index:number,size:number):Proportions {
  const count=widths.length
  const area=widths.reduce((sum,n)=>sum+n,0)
  if (count<2 || !(area>0)) return [...panelSizes.list]
  const min=Math.min(256*scale,area/count)
  const bounded=(n:number,other:number)=>Math.max(min,Math.min(area-other-min,n))
  const last=count===3 ? widths[2] : 0
  const first=index===0 ? bounded(size,last) : widths[0]
  const right=index===1 ? bounded(area-first-size,first) : last
  return [first/area,right/area]
}
