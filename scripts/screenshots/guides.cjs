// Takes the pictures of guides.sh, from the main process of the real app, once per scene: SCENE, WORK, OUT.
const { app, BrowserWindow } = require('electron')
const fs = require('fs')
const { SCENE, WORK, OUT } = process.env
const D = `${WORK}/${SCENE}`, H = `${D}/home/Projects/`
app.commandLine.appendSwitch('use-mock-keychain')
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const win = () => BrowserWindow.getAllWindows().find((w) => w.getSize()[0] >= 700)
const js = (s) => win().webContents.executeJavaScript(s, true).catch((e) => 'ERR ' + e)
const log = (...a) => console.log('[g]', SCENE, ...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))))
const until = async (s, ms = 9000) => { for (const t = Date.now(); Date.now() - t < ms; await wait(100)) { const v = await js(s); if (v && !String(v).startsWith('ERR')) return v } log('NEVER', s.slice(0, 160)); return null }
const cdp = async (m, p) => { const d = win().webContents.debugger; if (!d.isAttached()) d.attach('1.3'); return d.sendCommand(m, p) }
const mouse = async (x, y, press, button = 'left') => { for (const type of press ? ['mouseMoved', 'mousePressed', 'mouseReleased'] : ['mouseMoved']) { await cdp('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : button, clickCount: type === 'mouseMoved' ? 0 : 1 }); await wait(50) } }
const middle = (find) => until(`(()=>{const e=${find};if(!e)return null;const r=e.getBoundingClientRect();return r.width?[r.left+r.width/2,r.top+r.height/2]:null})()`, 5000)
const click = async (find) => { const p = await middle(find); if (p) await mouse(...p, true) }
/** A button, or any other element, by what it says. */
const named = (text, of = 'button,[role=tab],[role=radio],[role=menuitem]') => `[...document.querySelectorAll(${JSON.stringify(of)})].find(e=>e.getClientRects().length&&(e.innerText.trim()===${JSON.stringify(text)}||e.getAttribute('aria-label')===${JSON.stringify(text)}))`
const file = (path, inside = '') => `document.querySelector(${JSON.stringify(`${inside} .det-row[data-path="${path}"]`)})`
const commit = (text) => `[...document.querySelectorAll('.gr-row')].find(r=>r.innerText.includes(${JSON.stringify(text)}))`
const type = (text) => cdp('Input.insertText', { text })
const menu = async (command, ms = 500) => { win().webContents.send('adar:event', { type: 'menu', command }); await wait(ms) }
const go = async (repo) => { await js(`__adar.store.getState().setActive('${H}${repo}')`); await until(`document.querySelectorAll('.gr-row').length>1||document.querySelector('.cf-view')`); await wait(700) }
const size = async (w, h) => { win().setContentSize(w, h); await wait(600) }
const rest = async () => { await js('document.activeElement?.blur()'); await mouse(700, 3) }
const shot = async (name, w, h) => {
  await wait(350)
  const png = (await win().webContents.capturePage()).toPNG(), real = [png.readUInt32BE(16), png.readUInt32BE(20)]
  fs.writeFileSync(`${D}/shots/${name}.png`, png)
  log('shot', name, real[0] === w * 2 && real[1] === h * 2 ? 'ok' : `${real} and not ${[w * 2, h * 2]}`, '| files:', await js(`[...document.querySelectorAll('.det-row')].map(e=>e.innerText.replace(/\\s+/g,' ').trim()).join(' | ')`))
}

const scenes = {
  async work() {
    await size(1200, 640); await go('checkout')
    await click(file('src/checkout.ts')); await until(`document.querySelector('.diff-gutter-sel')`); await wait(500)
    for (const line of ['return nights > 2', 'return nights >= 2']) await click(`[...document.querySelectorAll('.diff-gutter-sel')].find(g=>g.parentElement.innerText.includes(${JSON.stringify(line)}))`)
    await rest(); await shot('partial', 1200, 640)
    await click(`[...document.querySelectorAll('.diff-selbar button')].find(b=>b.innerText.trim()==='Stage')`); await wait(1200)
    if (await js(`!${named('Unstage')}`)) { await click(`document.querySelector('.diff-more-btn')`); await wait(400); if (process.env.DEBUG) log('menu', await js(`[...document.querySelectorAll('.ui-menu-item')].map(e=>e.innerText+'/'+e.getAttribute('role')).join(' | ')+' btns '+document.querySelectorAll('.diff-more-btn').length`)); await click(`[...document.querySelectorAll('.ui-menu-item')].find(e=>e.innerText.includes('Show what is staged'))`); await until(named('Unstage')); await wait(700) }
    await click(`document.querySelector('[data-commit-summary]')`); await type('Accept two-night bookings'); await wait(300); await mouse(700, 3); await shot('staged', 1200, 640)
    await size(1400, 880); await go('reservations'); await click(file('src/checkout.ts')); await until(`document.querySelector('.cm-line')`); await wait(900); await rest(); await shot('conflicts', 1400, 880)
    await size(1200, 600); await go('weekends'); await menu('review-work'); await until(`document.querySelector('.rv-files .det-row')`); await click(file('src/checkout.test.ts', '.rv-files')); await until(named('Leave a note on line 6')); await wait(500)
    await click(named('Leave a note on line 6')); await until(`document.querySelector('.rv-diff textarea')`); await wait(300); await type('Keep one-night weekday bookings valid, and add a Wednesday test.'); if (process.env.DEBUG) log('note', await js(`(()=>{const b=${named('Add note')}.getBoundingClientRect(),c=document.querySelector('.rv-compose').getBoundingClientRect(),p=[...document.querySelectorAll('.rv-diff')].map(e=>{while(e&&e.scrollWidth<=e.clientWidth)e=e.parentElement;return e})[0],v=p.getBoundingClientRect();return {add:[b.left,b.right],compose:[c.left,c.right],view:[v.left,v.right],scroller:p.className,wide:p.scrollWidth}})()`))
    await js(`${named('Add note')}.click()`); await until(`document.querySelector('.rv-thread-draft')`); await wait(400)
    await js('document.activeElement?.blur()'); await mouse(...(await middle(named('Leave a note on line 3')))); await shot('aiReview', 1200, 600)
  },
  async graph() {
    await size(1200, 740); await go('checkout-fix'); await click(`[...document.querySelectorAll('.sb-section-title')].find(e=>e.innerText.trim()==='Worktrees')`); await wait(900); await rest(); await shot('tree', 1200, 740)
    await size(1400, 740); await go('booking-web'); await menu('search-commits', 700); await click(named('Code')); await click(`document.querySelector('.gr-search-input')`); await type('minNights.*='); await until(`/1 of 2/.test(document.querySelector('.gr-search-wrap').innerText)`); await wait(900)
    await click(file('src/rules.ts')); await wait(1200); await js(`document.querySelector('.gr-search-input').focus()`); await mouse(700, 3); await wait(300); await shot('history', 1400, 740)
  },
  async undo() {
    await size(1400, 740); await go('booking-web'); await click(commit('Accept two-night bookings')); await wait(900)
    const [, y] = await middle(commit('Accept two-night bookings')); await mouse(494, y, true, 'right'); await wait(400)
    const [x2, y2] = await middle(`[...document.querySelectorAll('.ui-menu-item,[role=menuitem]')].find(e=>e.innerText.includes('Reset main'))`); await mouse(x2, y2); await wait(800); await shot('undo', 1400, 740)
  },
  async light() { await size(1400, 760); await go('shop'); await rest(); await shot('light', 1400, 760) },
  async pulls() {
    await size(1240, 740); await go('booking-web'); await until(`document.querySelector('.tb-toolbar, .tb-bar')?.innerText.includes('2')||document.body.innerText.includes('Reviews')`, 4000)
    await js(`__adar.store.getState().setCenter('${H}booking-web',{kind:'inbox'})`); await until(`[...document.querySelectorAll('.ib-r')].length>3`); await wait(500)
    await click(`[...document.querySelectorAll('.ib-r')].find(r=>r.innerText.includes('#42')).querySelector('.ui-btn')`); await until(`document.querySelector('.rv-files .det-row')`); await wait(1500)
    const opened = async (label) => { await click(named(label)); await wait(900); await click(file('src/workspaces/Dashboard.tsx', '.rv-files')); await until(`document.querySelector('.rv-diff')`); await wait(900); await rest() }
    await opened('All changes'); if (process.env.DEBUG) log('names', await js(`[...document.querySelectorAll('.rv-files .det-row')].map(e=>{const n=e.querySelector('.det-row-name'),d=e.querySelector('.det-row-dir');const g=document.createRange();g.selectNodeContents(n);return [n.textContent,'box',n.getBoundingClientRect().width,'text',g.getBoundingClientRect().width,'folder',d?.getBoundingClientRect().width]})`)); await shot('review', 1240, 740); await opened('Since your review'); await shot('since', 1240, 740)
  },
  async recover() {
    await size(1200, 700); await go('booking-web'); await menu('recover-lost-commits', 1800); await click(`[...document.querySelectorAll('.rl-group *')].find(e=>!e.children.length&&e.textContent==='Require two nights for weekend bookings')`); await wait(1200); await rest(); await shot('recover', 1200, 700)
  }
}
const TABS = { work: ['booking-web', 'checkout', 'reservations', 'weekends'], graph: ['booking-web', 'checkout-fix'], undo: ['booking-web', 'checkout', 'weekends'], light: ['shop'], pulls: ['booking-web'], recover: ['booking-web'] }[SCENE].map((t) => H + t)
fs.writeFileSync(`${D}/ud/settings.json`, JSON.stringify({
  autoFetchMinutes: 0, theme: SCENE === 'light' ? 'light' : 'dark', lastRunVersion: '99.0.0', starAsked: true, checkForUpdates: false, groupSuggestionsDismissed: [H.slice(0, -1)],
  openTabs: TABS, activeTab: TABS[0], terminalViews: Object.fromEntries(TABS.map((t) => [t, 'graph'])), ...(SCENE === 'pulls' && { githubAuth: 'gh', providerAvatars: false })
}))
app.whenReady().then(async () => {
  for (let i = 0; i < 80 && !win(); i++) await wait(100)
  await until(`!!window.__adar && !!document.querySelector('.tb-tab')`); await cdp('Emulation.setFocusEmulationEnabled', { enabled: true }); await win().webContents.insertCSS('#ui-tip{display:none!important}'); await wait(500)
  try { await scenes[SCENE]() } catch (e) { log('ERROR', String(e.stack)) }
  app.exit(0)
})
require(`${OUT}/main/index.js`)
