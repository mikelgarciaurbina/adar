// Renders the store pictures with a headless Chrome, at exact pixels.
//   node render.mjs <out folder> <name=page?query@WxH[@scale]> …
// A page says it is drawn by setting window.ready = true.
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.json': 'application/json' }
const server = createServer((q, r) => {
  const path = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname))
  let body
  try { body = readFileSync(join(root, path)) } catch { return r.writeHead(404).end() }
  r.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(body)
})
await new Promise(ok => server.listen(0, '127.0.0.1', ok))
const base = `http://127.0.0.1:${server.address().port}/`
const [, , out, ...jobs] = process.argv
mkdirSync(out, { recursive: true })
const profile = mkdtempSync(join(tmpdir(), 'adar-store-'))
const chrome = spawn(process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--use-angle=metal',
  '--remote-debugging-port=0', '--no-first-run', '--hide-scrollbars', '--force-color-profile=srgb', '--user-data-dir=' + profile, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
const address = await new Promise((ok, no) => {
  let text = ''
  chrome.stderr.on('data', d => { text += d; const m = /ws:\/\/\S+/.exec(text); if (m) ok(m[0]) })
  chrome.on('exit', () => no(new Error('Chrome ended: ' + text)))
})
const socket = new WebSocket(address)
await new Promise(ok => { socket.onopen = ok })
let last = 0
const waiting = new Map()
socket.onmessage = e => {
  const m = JSON.parse(e.data)
  if (m.method === 'Runtime.consoleAPICalled') console.log('page:', ...m.params.args.map(a => a.value ?? a.description))
  if (m.method === 'Runtime.exceptionThrown') console.log('page error:', m.params.exceptionDetails.exception?.description)
  const w = waiting.get(m.id)
  if (w) { waiting.delete(m.id); m.error ? w[1](new Error(m.error.message)) : w[0](m.result) }
}
const send = (method, params = {}, sessionId) => new Promise((ok, no) => { waiting.set(++last, [ok, no]); socket.send(JSON.stringify({ id: last, method, params, sessionId })) })

async function render(job) {
  const [, name, page, w, h, scale = '1'] = /^([^=]+)=(.+)@(\d+)x(\d+)(?:@([\d.]+))?$/.exec(job)
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
  const { sessionId: s } = await send('Target.attachToTarget', { targetId, flatten: true })
  await send('Runtime.enable', {}, s)
  await send('Emulation.setDeviceMetricsOverride', { width: Math.round(w / scale), height: Math.round(h / scale), deviceScaleFactor: +scale, mobile: false }, s)
  await send('Page.navigate', { url: base + page }, s)
  const ready = async () => (await send('Runtime.evaluate', { expression: 'window.ready === true', returnByValue: true }, s)).result.value
  for (let i = 0; !await ready(); i++) { if (i > 300) throw new Error(name + ' was never drawn'); await new Promise(ok => setTimeout(ok, 100)) }
  const { data } = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: w / scale, height: h / scale, scale: 1 } }, s)
  writeFileSync(join(out, name + '.png'), Buffer.from(data, 'base64'))
  await send('Target.closeTarget', { targetId })
}
try {
  // Three at a time: each one is a large picture.
  const left = [...jobs]
  await Promise.all([1, 2, 3].map(async () => { for (let j; (j = left.shift());) await render(j) }))
  console.log(jobs.length + ' drawn in ' + out)
} catch (e) { console.error(e.message); process.exitCode = 1 }
finally { chrome.kill(); server.close(); socket.close(); await new Promise(ok => setTimeout(ok, 500)); rmSync(profile, { recursive: true, force: true, maxRetries: 5 }) }
