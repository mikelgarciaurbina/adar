// Takes the website's pictures that have agents in them, from the main process of the real app.
//   see projects.sh, which runs it once per scene: SCENE, WORK, OUT
const { app, BrowserWindow } = require('electron')
const fs = require('fs')
const { SCENE, WORK, OUT } = process.env
const D = `${WORK}/${SCENE}`, H = `${D}/home/Projects/`
app.commandLine.appendSwitch('use-mock-keychain')
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const win = () => BrowserWindow.getAllWindows().find((w) => w.getSize()[0] >= 700)
const js = (s) => win().webContents.executeJavaScript(s, true).catch((e) => 'ERR ' + e)
const log = (...a) => console.log('[p]', SCENE, ...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))))
const until = async (s, ms = 9000) => { for (const t = Date.now(); Date.now() - t < ms; await wait(100)) { const v = await js(s); if (v && !String(v).startsWith('ERR')) return v } log('NEVER', s.slice(0, 120)); return null }
const cdp = async (m, p) => { const d = win().webContents.debugger; if (!d.isAttached()) d.attach('1.3'); return d.sendCommand(m, p) }
const key = async (key, code, vk, modifiers = 0) => { for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: vk, modifiers }) }
const mouse = async (x, y, press) => { for (const type of press ? ['mouseMoved', 'mousePressed', 'mouseReleased'] : ['mouseMoved']) { await cdp('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 }); await wait(50) } }
const middle = (find) => js(`(()=>{const e=${find};if(!e)return null;const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`)
const click = async (find) => { const p = await middle(find); if (!p) return log('NOT FOUND', find); await mouse(...p, true) }
const menu = async (command, ms = 500) => { win().webContents.send('adar:event', { type: 'menu', command }); await wait(ms) }
const size = async (w, h) => { win().setContentSize(w, h); await wait(700) }
const go = async (repo) => { await js(`__adar.store.getState().setActive('${H}${repo}')`); await wait(500) }
const AWAY = [700, 3]
const shot = async (name, w, h) => {
  await js(`document.querySelectorAll('.ui-tooltip,.ui-tip').forEach(e=>e.remove())`); await wait(350)
  const picture = await win().webContents.capturePage(), png = picture.toPNG()
  fs.writeFileSync(`${D}/shots/${name}.png`, png); log('shot', name, png.readUInt32BE(16) + 'x' + png.readUInt32BE(20), w ? `wanted ${w * 2}x${h * 2}` : '')
}
const list = (repo) => js(`__adar.api.terminalList().then(l=>l.filter(t=>t.owner==='${H}${repo}').map(t=>t.id))`)
/** The terminal of a project that was not there before, once its shell is at its prompt. */
const terminal = async (repo, before = []) => {
  for (let i = 0; i < 80; i++, await wait(100)) {
    const id = (await list(repo)).find((t) => !before.includes(t))
    if (id && await js(`(()=>{const t=__adar.term('${id}');if(!t)return false;const b=t.buffer.active;for(let y=0;y<b.length;y++)if(/ % ?$/.test(b.getLine(y)?.translateToString(true)??''))return true;return false})()`)) { await wait(200); return id }
  }
  log('NO TERMINAL', repo)
}
const say = async (id, line, ms = 300) => { await js(`__adar.api.terminalWrite('${id}', ${JSON.stringify(line + '\r')})`); await wait(ms) }
const state = (id, wanted) => until(`__adar.terminals.getState().infos['${id}']?.state==='${wanted}'`)
const agent = async (repo, which, wanted) => { await go(repo); const id = await terminal(repo); await say(id, which); await state(id, wanted); return id }
const split = async (repo, command) => { const before = await list(repo); await menu(command); return terminal(repo, before) }
const focus = (id) => js(`(()=>{const e=__adar.term('${id}').element;e.dispatchEvent(new MouseEvent('mousedown',{bubbles:true}));__adar.term('${id}').focus()})()`)
/** The divider between the first two panes, `by` pixels to the right. */
const widen = async (by) => {
  const [x, y] = await middle(`document.querySelector('.tm-divider[aria-orientation=vertical]')`)
  for (const [type, at] of [['mouseMoved', 0], ['mousePressed', 0], ['mouseMoved', by / 2], ['mouseMoved', by], ['mouseReleased', by]]) { await cdp('Input.dispatchMouseEvent', { type, x: x + at, y: y + 60, button: type === 'mouseMoved' && !at ? 'none' : 'left', buttons: at ? 1 : 0, clickCount: 1 }); await wait(60) }
}
const blur = async () => { await js('document.activeElement?.blur()'); await mouse(...AWAY) }

const scenes = {
  async window() {
    await size(1440, 880)
    await agent('checkout', 'codex', 'finished'); await agent('payments', 'claude', 'finished')
    await go('booking-web'); await terminal('booking-web'); await menu('view-graph', 1800); await blur(); await shot('screenshot', 1440, 880)
    await go('payments'); await menu('view-files', 700); await menu('view-both', 700); await js(`__adar.store.getState().setCenter('${H}payments',{kind:'files',path:'src/card/charge.ts'})`); await until(`document.querySelector('.cm-line')`); await wait(900); await js(`(()=>{const v=__adar.editorView('${H}payments/src/card/charge.ts');v.dispatch({selection:{anchor:v.state.doc.line(15).to}})})()`); await blur(); await shot('files', 1440, 880)
    const claude = await agent('storefront', 'claude', 'needs-you'); await wait(600)
    await menu('view-files', 700); await menu('view-both', 700); await js(`__adar.store.getState().setCenter('${H}storefront',{kind:'files',path:'src/lib/rates.ts'})`); await until(`document.querySelector('.cm-line')`); await wait(900); await blur(); await shot('editor', 1440, 880)
    await menu('view-both', 500); await menu('view-terminal', 700); await focus(claude)
    const dev = await split('storefront', 'terminal-split-right'); await say(dev, 'npm run dev', 500)
    const sh = await split('storefront', 'terminal-split-down'); await say(sh, 'git status -sb'); await say(sh, 'git log --oneline -3')
    const before = await list('storefront'); await menu('terminal-new'); const codex = await terminal('storefront', before); await say(codex, 'codex'); await state(codex, 'working'); await wait(600)
    await js(`document.querySelector('.tm-tabs [role=tab]').click()`); await wait(700); await focus(claude); await wait(300); await blur(); await shot('terminal', 1440, 880)
    await agent('calendar', 'claude', 'working')
    await go('booking-web'); await menu('view-both', 900); const rooms = (await list('booking-web'))[0]; await focus(rooms); await say(rooms, 'claude'); await state(rooms, 'working')
    await wait(2000); await go('storefront'); await size(1200, 620); await menu('show-agents', 1500); await blur(); await shot('board', 1200, 620); await menu('show-agents', 600)
    await size(1200, 600); await widen(26); await focus(claude); await blur(); await wait(500); await shot('agents', 1200, 600)
    await size(1440, 880); await go('booking-web'); await focus(rooms); const rates = await split('booking-web', 'terminal-split-right'); await say(rates, 'codex'); await state(rates, 'working'); await wait(2000); await blur(); await shot('both', 1440, 880)
  },
  async ask() {
    await size(1200, 600)
    await agent('payments', 'claude', 'finished'); await until(`document.querySelector('.ag-card')`); await wait(600); await shot('card')
    await click(`[...document.querySelectorAll('.ag-card .det-row')].find(e=>e.dataset.path.endsWith('charge.ts'))`); await until(`document.querySelector('.ag-diff-line')`); await wait(500)
    await click(`[...document.querySelectorAll('.ag-diff-line')].find(e=>e.textContent.includes('await pause('))`); await wait(500)
    await cdp('Input.insertText', { text: 'And if the bank says when to try again?' }); await wait(300); await mouse(...AWAY); await shot('ask', 1200, 600)
  },
  async commands() {
    await size(1200, 600); await go('storefront'); const id = await terminal('storefront')
    await say(id, 'npm test', 1000); await say(id, 'npm run lint', 1900); await say(id, 'git log --oneline -3', 700)
    await focus(id); await menu('terminal-prev-command', 300); await menu('terminal-prev-command', 500); await mouse(...AWAY); await shot('commands', 1200, 600)
  },
  async parallel() {
    await size(1440, 880); await agent('payments', 'claude', 'finished'); await agent('storefront', 'claude', 'needs-you'); await agent('holiday-rates', 'codex', 'working'); await agent('rooms-by-floor', 'claude', 'working'); await wait(1500)
    await menu('view-graph', 900); await menu('view-both', 900); await wait(900); await blur(); await shot('parallel', 1440, 880)
  }
}
const all = ['storefront', 'payments', 'booking-web', 'checkout', 'calendar', 'dotfiles']
const shop = { id: 'shop', name: 'shop', color: 'heather', icon: 'shopping-cart', collapsed: false, repos: ['storefront', 'payments'].map((r) => H + r) }
const hotels = (repos) => ({ id: 'hotels', name: 'hotels', color: 'sea', icon: 'globe', collapsed: false, repos: repos.map((r) => H + r) })
const seeds = {
  window: { tabs: all, groups: [shop, hotels(['booking-web', 'checkout', 'calendar'])] },
  ask: { tabs: all.slice(0, 3), groups: [shop, hotels(['booking-web'])] },
  commands: { tabs: all.slice(0, 3), groups: [shop, hotels(['booking-web'])] },
  parallel: { tabs: ['booking-web', 'rooms-by-floor', 'holiday-rates', 'storefront', 'payments'], groups: [{ ...hotels(['booking-web', 'rooms-by-floor', 'holiday-rates']), name: 'booking' }, shop] }
}
const { tabs, groups } = seeds[SCENE]
fs.writeFileSync(`${D}/ud/settings.json`, JSON.stringify({
  autoFetchMinutes: 0, theme: 'dark', lastRunVersion: '99.0.0', starAsked: true, checkForUpdates: false, groupSuggestionsDismissed: [H.slice(0, -1)],
  openTabs: tabs.map((t) => H + t), activeTab: H + tabs[0], tabGroups: groups, tabColors: { [H + 'dotfiles']: 'sun' }, tabIcons: { [H + 'dotfiles']: 'terminal' }, terminalDockHeight: 340,
  terminalAgentsOffered: ['claude', 'codex', 'gemini', 'grok'], terminalLaunchers: [{ id: 'claude', name: 'Claude Code', command: 'claude' }, { id: 'codex', name: 'Codex', command: 'codex' }]
}))
app.whenReady().then(async () => {
  for (let i = 0; i < 80 && !win(); i++) await wait(100)
  await until(`!!window.__adar && !!document.querySelector('.tb-tab')`); await js('document.hasFocus = () => false'); await wait(500)
  try { await scenes[SCENE]() } catch (e) { log('ERROR', String(e.stack)) }
  app.exit(0)
})
require(`${OUT}/main/index.js`)
