// Renders the menu bar icons (macOS template images: black on transparent, macOS tints them) into
// resources/tray: the mark at rest, with the "new commits" dot, and the four frames of the fetch
// animation (it lights up from the head to the tips). 18 pt with @2x versions.
//   ./node_modules/.bin/electron scripts/render-tray-icons.cjs
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const out = path.resolve(__dirname, '../resources/tray')

const MARK = '<path d="M8.5 8C8.5 19 12 23 18 27L32 39L46 27C52 23 55.5 19 55.5 8"/><path d="M17 44L32 58L47 44"/><path d="M21 26L23.5 13"/><path d="M43 26L40.5 13"/>'
/** Fetch frames: how high the mark is lit, in its 64 units; the rest stays faint. */
const LIT_FROM = [46, 32, 18, 0]
const DIM = 0.3

function mark(frame) {
  const from = LIT_FROM[frame - 1]
  if (!from) return MARK
  return `<g opacity="${DIM}"><svg width="64" height="${from}" viewBox="0 0 64 ${from}">${MARK}</svg></g><svg y="${from}" width="64" height="${64 - from}" viewBox="0 ${from} 64 ${64 - from}">${MARK}</svg>`
}

function svg(size, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64" fill="none" stroke="#000" stroke-width="8.4" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`
}

const ICONS = {
  trayTemplate: mark(4),
  // The dot is cut out of the mark so it reads on its own at 18 pt.
  trayNewTemplate: `<defs><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64"><rect width="64" height="64" fill="#fff" stroke="none"/><circle cx="55.5" cy="55.5" r="11" fill="#000" stroke="none"/></mask></defs><g mask="url(#m)">${mark(4)}</g><circle cx="55.5" cy="55.5" r="7.5" fill="#000" stroke="none"/>`,
  trayFetch1Template: mark(1),
  trayFetch2Template: mark(2),
  trayFetch3Template: mark(3),
  trayFetch4Template: mark(4)
}

app.dock?.hide()
app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true })
  const win = new BrowserWindow({ width: 64, height: 64, show: false, frame: false, transparent: true, backgroundColor: '#00000000', webPreferences: { offscreen: true } })
  win.webContents.setFrameRate(30)
  for (const [name, body] of Object.entries(ICONS)) {
    for (const [suffix, size] of [['', 18], ['@2x', 36]]) {
      const html = `<!doctype html><html><body style="margin:0;background:transparent;overflow:hidden">${svg(size, body)}</body></html>`
      await win.loadURL('data:text/html;base64,' + Buffer.from(html).toString('base64'))
      await new Promise((r) => setTimeout(r, 300))
      const image = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size })
      const file = path.join(out, `${name}${suffix}.png`)
      fs.writeFileSync(file, image.resize({ width: size, height: size, quality: 'best' }).toPNG())
      console.log('wrote', path.relative(process.cwd(), file))
    }
  }
  app.quit()
})
