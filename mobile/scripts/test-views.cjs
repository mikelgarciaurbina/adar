// Run the actual local bundles in Desktop's Chromium. No Metro server,
// test route in the app, connected device or developer profile is needed.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
// Under Xvfb the window is on a private display. Chromium can limit a hidden
// Linux window to one frame per second even with backgroundThrottling off.
const virtual = process.platform === 'linux' && process.env.GITHUB_ACTIONS === 'true'

if (!process.versions.electron) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'adar-views-'))
  try {
    const { ELECTRON_RUN_AS_NODE, ...env } = process.env
    const result = spawnSync(require('electron'), ['--user-data-dir=' + temp, __filename], {
      env, stdio: 'inherit', timeout: virtual ? 180_000 : 60_000
    })
    if (result.error) throw result.error
    process.exitCode = result.status ?? 1
  } finally {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
  }
} else {
  const { app, BrowserWindow } = require('electron')
  app.disableHardwareAcceleration()
  app.on('window-all-closed', () => {})
  app.whenReady().then(async () => {
    app.dock?.hide()
    const win = new BrowserWindow({
      show: virtual, width: 580, height: 500,
      webPreferences: {
        backgroundThrottling: false, sandbox: true, contextIsolation: true,
        nodeIntegration: false, partition: 'adar-test-views'
      }
    })
    const requests = []
    const web = win.webContents
    web.session.webRequest.onBeforeRequest((info, done) => {
      const external = !info.url.startsWith('data:')
      if (external) requests.push(new URL(info.url).protocol)
      done({ cancel: external })
    })
    web.setWindowOpenHandler(() => ({ action: 'deny' }))
    for (const [view, check] of [['terminal', terminal], ['editor', editor]]) {
      const html = require('../src/generated/' + view + '.js')
      assert.match(html, /connect-src 'none'/)
      await win.loadURL('data:text/html;charset=utf-8;base64,' + Buffer.from(html).toString('base64'))
      await web.executeJavaScript('(' + run.toString() + ')(' + check.toString() + ')')
      if (view === 'terminal') await terminalKeyboard(web)
      assert.deepEqual(requests, [])
      console.log('Local ' + view + ' OK')
    }
    win.destroy()
    app.exit(0)
  }).catch(error => {
    console.error(error.message)
    app.exit(1)
  })
}

// Exercise the real key and composition path. dispatchEvent alone yields
// untrusted events that must never reach the shell.
async function terminalKeyboard(web) {
  const command = (name, args) => web.debugger.sendCommand('Input.' + name, args)
  const key = async (code, key, windowsVirtualKeyCode, text) => {
    const data = { code, key, windowsVirtualKeyCode }
    await command('dispatchKeyEvent', { ...data, text, type: 'keyDown' })
    await command('dispatchKeyEvent', { ...data, type: 'keyUp' })
  }
  const insert = text => command('insertText', { text })
  const compose = text => command('imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
  const read = () => web.executeJavaScript('testStrokes.splice(0)')
  const control = value => web.executeJavaScript('testControl(' + value + ')')
  const shortcut = (ticket, key = '\r') => web.executeJavaScript('testBar(' + ticket + ',' + JSON.stringify(key) + ')')
  web.debugger.attach()
  try {
    await web.executeJavaScript(`
      window.testStrokes = []
      window.expectedSequence = 1
      window.ReactNativeWebView.postMessage = raw => {
        const { type, value } = JSON.parse(raw)
        if (['input','paste','shortcut','refused'].includes(type)) {
          const valid = value.ticket === 17 && value.seq === expectedSequence++
          testStrokes.push([type, valid ? value.text : 'wrong sequence or ticket'])
        }
      }
      window.testControl = control => {
        const send = type => window.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type, ticket: control ? 17 : 0 }) }))
        send('control')
        send('focus')
      }
      window.testBar = (ticket, data) => window.dispatchEvent(new MessageEvent('message', {
        data: JSON.stringify({ type:'shortcut', ticket, data })
      }))
      void 0
    `)
    await control(true)
    await web.executeJavaScript(`
      const field = document.querySelector('.xterm-helper-textarea')
      field.dispatchEvent(new KeyboardEvent('keydown', { bubbles:true, key:'x', keyCode:88 }))
      field.dispatchEvent(new InputEvent('input', { bubbles:true, inputType:'insertText', data:'x' }))
    `)
    assert.deepEqual(await read(), [])
    // WebKit puts the caret before a space the style collapses.
    assert.equal(await web.executeJavaScript("getComputedStyle(document.querySelector('.xterm-helper-textarea')).whiteSpace"), 'pre')
    const text = 'abcdef0123456789'.repeat(2)
    await Promise.all([...text].map(insert))
    assert.deepEqual(await read(), [...text].map(letter => ['input', letter]))
    await key('KeyB', 'b', 66, 'b')
    await key('Backspace', 'Backspace', 8)
    await key('Enter', 'Enter', 13, '\r')
    assert.deepEqual(await read(), [['input','b'],['input','\x7f'],['input','\r']])
    await compose('e')
    await compose('é')
    assert.deepEqual(await read(), [])
    await shortcut(17, '\x1b[A')
    assert.deepEqual(await read(), [['shortcut','composing']])
    // Send takes along the word the keyboard had not finished yet, once.
    await shortcut(17)
    assert.deepEqual(await read(), [['input','é'],['shortcut','\r']])
    assert.equal(await web.executeJavaScript("document.activeElement === document.querySelector('.xterm-helper-textarea')"), true)
    await insert('é')
    await insert('🙂')
    assert.deepEqual(await read(), [['input','é'],['input','🙂']])
    await compose('a')
    await compose('')
    assert.deepEqual(await read(), [])
    await insert('one\ntwo')
    assert.deepEqual(await read(), [['paste','one\ntwo']])
    await shortcut(18)
    assert.deepEqual(await read(), [])
    await shortcut(17)
    assert.deepEqual(await read(), [['shortcut','\r']])
    await web.executeJavaScript(`
      window.dispatchEvent(new MessageEvent('message', {
        data: JSON.stringify({ type:'init', ticket:17, size:13, screenReader:true })
      }))
    `)
    await key('KeyB','b',66,'b')
    await key('Enter','Enter',13,'\r')
    assert.deepEqual(await read(), [['input','b'],['input','\r']])
    await web.executeJavaScript("document.querySelector('.xterm-helper-textarea').blur()")
    await shortcut(17)
    assert.deepEqual(await read(), [['shortcut','\r']])
    await control(true)
    await compose('b')
    await control(false)
    assert.deepEqual(await read(), [['refused',undefined]])
    await key('Enter','Enter',13,'\r')
    await insert('c')
    assert.deepEqual(await read(), [])
  } finally { web.debugger.detach() }
}

// Runs inside each test document. Only the native message endpoint is simulated.
async function run(check) {
  const messages = []
  function ok(value, reason) { if (!value) throw new Error(reason) }
  window.ReactNativeWebView = { postMessage: message => messages.push(JSON.parse(message)) }
  const last = type => messages.findLast(m => m.type === type)?.value
  const send = (type, options = {}) => {
    window.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type, ...options }) }))
  }
  async function frames(n = 3) {
    for (let i = 0; i < n; i++) await new Promise(resolve => requestAnimationFrame(resolve))
    ok(!messages.some(m => m.type === 'error'), 'Error in the view')
  }
  async function until(type, done) {
    for (let i = 0; i < 180 && !done(last(type)); i++) await frames(1)
    ok(done(last(type)), 'Timeout waiting for ' + type)
  }
  ok(typeof process === 'undefined' && !window.require, 'Node must be isolated')
  await document.fonts.ready
  await check({ send, last, frames, until, ok, messages, root: document.getElementById('root') })
}

async function terminal({ send, last, frames, until, ok, messages, root }) {
  send('init', { size: 13, ticket: 17, screenReader: true })
  send('reset', { generation: 1 })
  send('resize', { cols: 120, rows: 35 })
  const data = 'line\r\n'.repeat(12) + ' '.repeat(88) + 'pago 42\r\nprompt> \x1b[6n'
  send('write', { data, end: data.length, generation: 1 })
  await until('drawn', d => d?.length === data.length)
  await frames()
  ok(last('input') == null, 'A PTY reply must not be sent as user input')
  // The signs of an agent come from Adar's own font, as wide as any other cell.
  const family = getComputedStyle(root.querySelector('.xterm-rows')).fontFamily
  ok(/Symbols/.test(family), 'The terminal does not use the font of the signs')
  const pen = document.createElement('canvas').getContext('2d')
  pen.font = '100px Geist,Symbols,monospace'
  for (const sign of '⏴⏵⏶⏷⏸⏹⏺⬅⬆⬇') {
    ok(document.fonts.check('13px Symbols', sign) && Math.abs(pen.measureText(sign).width - 60) < .1, 'Not in the font: ' + sign)
  }
  ok(root.querySelector('.live-region')?.getAttribute('aria-live') === 'off', 'Unbounded speech from xterm')
  for (const [width, height] of [[250, 90], [370, 0], [580, 415], [264, 120], [360, 347]]) {
    root.style.width = width + 'px'
    root.style.height = height + 'px'
    // Android can report the clamped scroll before a resize during IME dismissal.
    root.dispatchEvent(new Event('scroll'))
    await frames()
    if (height) ok(!last('away'), 'A keyboard resize left the prompt at height ' + height)
  }
  ok(root.scrollTop < 1, 'Viewport is stuck on blank rows after keyboard dismissal')
  // What an agent draws under its prompt is seen too, and with very little
  // room the line being written still comes first.
  const box = '\x1b[2J\x1b[30;1H> \x1b7\r\n' + '-'.repeat(20) + '\r\nhints\x1b8'
  send('write', { data: box, end: data.length + box.length, generation: 1 })
  await until('drawn', d => d?.length === box.length)
  const screen = root.querySelector('.xterm-screen')
  const line = () => screen.clientHeight / 35
  for (const height of [300, 60]) {
    root.style.height = height + 'px'
    await frames()
    const top = 8 + line() * 29 - root.scrollTop
    ok(top >= 0 && top + line() <= height + 1, 'The prompt is out of sight at height ' + height)
    if (height > 100) ok(top + line() * 3 <= height + 1, 'The end of the agent’s box is hidden')
    ok(!last('away'), 'Showing the box counts as having scrolled away')
  }
  root.style.height = '347px'
  await frames()
  send('control', { ticket: 0 })
  send('reset', { generation: 1 })
  send('write', { data, end: data.length, generation: 1 })
  await until('drawn', d => d?.length === data.length)
  await frames()
  // A tap asks to write. Dragging or holding to select does not.
  const touch = (type, x, y) => {
    const at = new Touch({ identifier: 1, target: root, clientX: x, clientY: y })
    const event = new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [at], changedTouches: [at] })
    root.dispatchEvent(event)
    return event.defaultPrevented
  }
  const taps = () => messages.filter(m => m.type === 'tap').length
  touch('touchstart', 20, 40)
  touch('touchmove', 20, 90)
  touch('touchend', 20, 90)
  ok(!taps(), 'Scrolling the output opened the keyboard')
  send('bottom')
  touch('touchstart', 20, 12)
  ok(touch('touchend', 20, 12), 'A tap gave the focus to a field that cannot be edited yet')
  ok(taps() === 1, 'A tap did not ask for the keyboard')
  send('control', { ticket: 17 })
  send('focus')
  ok(document.activeElement?.tagName === 'TEXTAREA', 'The terminal did not take the focus')
  send('blur')
  ok(document.activeElement?.tagName !== 'TEXTAREA', 'The keyboard could not be hidden')
  send('control', { ticket: 0 })
  send('find', { data: 'pago 42' })
  await until('found', Boolean)
  await frames()
  ok(root.scrollLeft > 150, 'A match far to the right of the Mac grid was not exposed')
  const point = last('position')?.point
  ok(point?.col > 0 && point?.offset === data.length, 'Lost the reading position')
  send('bottom')
  await frames()
  ok(root.scrollLeft === 0 && !last('away'), 'Return to the prompt')
  send('reset', { generation: 2 })
  send('write', { data, point, end: data.length, generation: 2 })
  await until('drawn', d => d?.generation === 2)
  await frames()
  ok(root.scrollLeft > 150 && !!last('away'), 'A reconnect did not restore the reading position')
  ok(!last('input'), 'A reconnect sent terminal input')
  send('init', { size: 15, family: 'system', alt: true, ticket: 0 })
  await frames()
  ok(root.scrollLeft > 140 && !!last('away'), 'Changing font lost the visible column')
  send('init', { size: 13, family: 'geist', alt: false, ticket: 0 })
  await frames()
  ok(!last('input'), 'Changing the terminal font sent input')

  // A program that draws the whole screen keeps what is above to itself, and
  // has to be asked for it. The view says so and never which keys to type.
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  const wheels = () => messages.filter(m => m.type === 'wheel').map(m => m.value)
  const rows = up => wheels().filter(w => w.up === up).reduce((n, w) => n + w.count, 0)
  const page = n => '\x1b[H' + Array.from({ length: 20 }, (_, i) => 'row ' + (n + i) + '\x1b[K').join('\r\n')
  const draw = async data => {
    messages.length = 0
    send('write', { data, end: 1, generation: 3 })
    await until('drawn', d => d?.length === data.length)
  }
  const swipe = async (from, to, { ms = 8, hold = 0 } = {}) => {
    touch('touchstart', 30, from)
    for (let i = 1; i <= 10; i++) { await wait(ms); touch('touchmove', 30, from + (to - from) * i / 10) }
    if (hold) await wait(hold)
    touch('touchend', 30, to)
  }
  root.style.height = '415px'
  send('reset', { generation: 3 })
  send('resize', { cols: 40, rows: 20 })
  await draw('\x1b[?1049h\x1b[?1000h\x1b[?1003h' + page(50))
  await swipe(60, 260, { hold: 90 })
  await wait(60)
  ok(!wheels().length, 'The wheel was told in words this program does not know')
  await draw('\x1b[?1006h')
  await swipe(60, 260, { ms: 20, hold: 90 })
  await wait(80)
  ok(!wheels().length && !last('away'), 'Someone who may only read was offered what is above')
  send('init', { size: 13, family: 'geist', alt: false, ticket: 0, wheel: true })
  await frames()
  await swipe(60, 260, { ms: 20, hold: 90 })
  await wait(80)
  const height = screen.clientHeight / 20
  ok(Math.abs(rows(true) - 200 / height) <= 1.5 && !rows(false), 'The text did not keep to the finger: ' + rows(true) + ' of ' + 200 / height)
  ok(wheels().length <= 6, 'So many turns of the wheel make Claude Code run: ' + wheels().length)
  ok(wheels().every(w => w.hears === 'wheel' && w.x > 0 && w.x <= 40 && w.y > 0 && w.y <= 20), 'The wheel turned outside the terminal')
  await draw(page(38))
  ok(!messages.some(m => m.type === 'away' && m.value === 'new') && !messages.some(m => m.type === 'tap'), 'Scrolling passed for new output or a tap')
  // Back at the end in one step, further than it went.
  send('bottom')
  ok(rows(false) > 200 / height && last('away') === false, 'There was no way back to the end')
  // One that has nothing above moves nothing, so there is nowhere to go back.
  messages.length = 0
  await swipe(60, 260, { ms: 20, hold: 90 })
  await until('away', away => away === true)
  await wait(800)
  ok(last('away') === false, 'It offers to go back from where nothing moved')
  ok(new Set(wheels().map(w => w.gesture)).size === 1, 'What goes on by itself cannot be told from another touch')
  // A flick goes on after the finger, slows down and stops at a touch, which
  // is no tap.
  messages.length = 0
  await swipe(100, 260)
  await wait(60)
  const lifted = rows(true)
  await wait(400)
  ok(rows(true) > lifted + 5, 'A flick stopped with the finger')
  touch('touchstart', 30, 100)
  touch('touchend', 30, 100)
  await wait(70)
  const caught = rows(true)
  await wait(200)
  ok(rows(true) === caught && !messages.some(m => m.type === 'tap'), 'A touch did not stop it, or opened the keyboard')
  root.dispatchEvent(new WheelEvent('wheel', { deltaY: 60, clientX: 30, clientY: 60, bubbles: true, cancelable: true }))
  await wait(70)
  ok(rows(false) > 0, 'A trackpad does not scroll the program')
  // less hears no mouse. Outside the whole screen the history is here.
  await draw('\x1b[?1000l\x1b[?1003l\x1b[?1006l')
  await swipe(60, 160, { hold: 90 })
  await wait(60)
  ok(wheels().length && wheels().every(w => w.hears === 'arrows'), 'A pager does not scroll')
  await draw('\x1b[?1049l' + 'line\r\n'.repeat(90))
  await swipe(60, 260, { hold: 90 })
  await wait(60)
  ok(!wheels().length && last('position')?.point?.behind > 0, 'The history of the terminal is not scrolled here')
}

async function editor({ send, last, frames, until, ok, root }) {
  const text = '// Line\r\n'.repeat(41) + 'const amount = 1\r\n'
  const replacement = '// Reviewed\r\n'
  send('init', { text, line: 42, revision: 1, editable: true, path: 'example.ts' })
  await until('state', state => state?.line === 42)
  send('insert', { text: replacement })
  // A refresh can arrive in the same frame as the keystroke.
  send('reload', { revision: 1, target: 'next', text })
  await until('defer', n => n === 1)
  await frames()
  const draft = last('state')
  ok(draft.text === text.replace('const', replacement + 'const'), 'Unsaved CRLF edit changed')
  send('sync', { freeze: true, request: 7 })
  await until('synced', v => v?.request === 7 && v.frozen)
  send('insert', { text: 'not accepted' })
  send('save')
  ok(last('state').serial === draft.serial, 'Edit while the buffer was frozen')
  send('ack', { revision: 1, serial: draft.serial })
  send('unlock')
  send('save')
  ok(last('state').text === undefined, 'Redundant transfer of acknowledged text')
  send('undo')
  send('sync')
  ok(last('state').text === text, 'Undo changed the original line endings')
  send('redo')
  send('sync')
  ok(last('state').text === draft.text, 'Redo lost a local change')
  send('reload', { revision: 1, target: 'next', text: draft.text })
  ok(last('reload')?.target === 'next', 'The matching revision never became reloadable')
  send('init', { text, revision: 2, editable: false, dark: true })
  send('insert', { text: 'not authorized' })
  send('sync')
  ok(last('state').serial === 0 && !root.querySelector('[contenteditable=true]'), 'Read-only buffer is editable')
  const lf='pago Pago pago nuevo\npago\n'
  send('init',{instance:11,text:lf,revision:1,editable:true,path:'a.txt'})
  send('insert',{instance:4,text:'from another file'})
  const post=(type,options={})=>send(type,{instance:11,...options})
  const options={search:'pago',replace:'cobro',caseSensitive:true,wholeWord:true}
  post('count',{...options,request:8})
  const found=last('counted')
  ok(found.n===3 && found.request===8 && !found.serial,'Search count or document identity is wrong')
  post('insert',{text:'x'})
  post('replaceAll',{...options,serial:found.serial,revision:1})
  post('sync')
  ok(last('state').text==='x'+lf,'An old search replaced a changed buffer')
  post('undo')
  post('sync')
  post('replaceAll',{...options,serial:last('state').serial,revision:1})
  post('sync')
  ok(last('state').text==='cobro Pago cobro nuevo\ncobro\n','Case-sensitive replace changed other text')
  post('find',{search:'cobro'})
  post('next')
  post('sync')
  const ranges=last('state')
  ok(ranges.ranges.ranges.length===2,'Multiple selections missing')
  post('tab')
  post('sync')
  const indented=last('state')
  ok(indented.text.trim()===ranges.text.trim(),'Tab replaced selected text')
  post('init',{revision:2,text:ranges.text,editable:true,undo:ranges.undo,ranges:ranges.ranges})
  post('sync')
  ok(last('state').ranges.ranges.length===2,'Multiple selections changed on remount')
  post('undo')
  post('sync')
  ok(last('state').text===lf,'Undo was lost on remount')
  const undone=last('state')
  post('init',{revision:3,text:lf,editable:true,undo:undone.undo,ranges:undone.ranges})
  post('redo')
  post('sync')
  ok(last('state').text===ranges.text,'Redo was lost on remount')
  post('init',{revision:4,text:'a\r\nb\r\n',editable:true,line:2})
  post('insert',{text:'line\nnext\n'})
  post('sync')
  ok(last('state').line===4 && last('state').text==='a\r\nline\r\nnext\r\nb\r\n','Pasted LF did not become CRLF')
  const mixed='foo\r\nbar\nbaz\rtest'
  post('init',{revision:5,text:mixed,editable:true})
  post('prefs',{editable:true})
  post('insert',{text:'bad'})
  post('sync')
  ok(last('state').serial===0 && !root.querySelector('[contenteditable=true]'),'Mixed endings were normalized implicitly')
  post('reload',{revision:5,text:mixed,target:'mixed'})
  ok(last('reload').target==='mixed','Mixed endings deferred a clean reload')
  post('init',{revision:6,text:'\r\n'.repeat(204)+'Long line',line:169,editable:true})
  await frames(5)
  post('sync')
  const anchor=last('state')
  ok(anchor.top>50 && anchor.scroll>100,'Missing viewport checkpoint')
  post('init',{revision:7,text:'\r\n'.repeat(204)+'Long line',top:anchor.top,gap:anchor.gap,editable:true})
  await frames(6)
  post('sync')
  ok(Math.abs(last('state').scroll-anchor.scroll)<28,'Did not return to the visible lines after remount')
  const long=Array.from({length:340},(_,i)=>'Texto de la línea '+i+'\n').join('')
  post('init',{revision:8,text:long,size:19,editable:true,line:118})
  await frames(5)
  post('sync')
  const before=last('state')
  post('init',{revision:9,text:long,size:19,editable:true,top:before.top,gap:before.gap,scroll:before.scroll,
    ranges:before.ranges,cursor:before.cursor})
  await frames(6)
  post('sync')
  const after=last('state')
  const large='Una línea de un documento largo\n'.repeat(2000)
  post('init',{revision:12,text:large,editable:true})
  await frames(5)
  const quiet=last('state'), started=performance.now()
  // One burst. A pair of animation frames can take longer than the editor's
  // debounce on a busy runner. A pause like that should actually send text.
  for (let i=0;i<4;i++) post('insert',{text:'x'})
  ok(last('state')===quiet,'A long text was sent again on each key')
  await until('state',v=>v.serial===4)
  ok(performance.now()-started >= 300,'A long text was sent before typing paused')
  ok(last('state').text==='xxxx'+large,'A long text lost what was typed')
  post('insert',{text:'y'})
  post('blur')
  ok(last('state').text==='xxxxy'+large,'Leaving the editor did not send its last changes')
  for (const [path,text,unit] of [['Makefile','all:\n','\t'],['main.go','package main\n','\t'],['a.py','x = 1\n','    '],
    ['a.py','if x:\n  y()\n','  '],['a.txt','a\n','  '],['a.ts','a {\n    b\n}\n','    ']]) {
    post('init',{revision:10,path,text,editable:true})
    post('tab')
    post('sync')
    ok(last('state').text===unit+text,'Tab does not indent '+path+' as the file is')
  }
  ok(Math.abs(after.scroll-before.scroll)<32,'Scrolled twice restoring an existing offset: '+before.scroll+' to '+after.scroll)
}
