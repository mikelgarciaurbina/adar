// Renders the menu bar icons (macOS template images: black on transparent, macOS tints them) into
// resources/tray: the antlers at rest, with the "new commits" dot, and the four frames of the fetch
// animation (it lights up from the trunk to the tips). 18 pt with @2x versions.
//   ./node_modules/.bin/electron scripts/render-tray-icons.cjs
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const out = path.resolve(__dirname, '../resources/tray')

const TRUNK = '<path d="M32 59V50"/>'
const BEAMS = '<path d="M32 50C32 44 26 42.5 22 40.5C14 36.5 10 31 9.5 11"/><path d="M32 50C32 44 38 42.5 42 40.5C50 36.5 54 31 54.5 11"/>'
const TINES = '<path d="M24.5 41.8C21.5 38 21.4 33 21.6 26"/><path d="M39.5 41.8C42.5 38 42.6 33 42.4 26"/>'
const TINE_TIPS = '<circle cx="21.6" cy="24.5" r="5.6" fill="#000" stroke="none"/><circle cx="42.4" cy="24.5" r="5.6" fill="#000" stroke="none"/>'
const TIPS = '<circle cx="9.5" cy="9.5" r="6" fill="#000" stroke="none"/><circle cx="54.5" cy="9.5" r="6" fill="#000" stroke="none"/>'
/** Fetch frames: the parts lit so far are solid, the rest faint. */
const STAGES = [TRUNK, BEAMS, TINES + TINE_TIPS, TIPS]
const DIM = 0.3

function mark(lit) {
  return STAGES.map((part, i) => `<g opacity="${i < lit ? 1 : DIM}">${part}</g>`).join('')
}

function svg(size, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64" fill="none" stroke="#000" stroke-width="7" stroke-linecap="round">${body}</svg>`
}

const ICONS = {
  trayTemplate: mark(4),
  // The dot is cut out of the mark so it reads on its own at 18 pt.
  trayNewTemplate: `<defs><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64"><rect width="64" height="64" fill="#fff" stroke="none"/><circle cx="54" cy="51" r="11.5" fill="#000" stroke="none"/></mask></defs><g mask="url(#m)">${mark(4)}</g><circle cx="54" cy="51" r="7.5" fill="#000" stroke="none"/>`,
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
