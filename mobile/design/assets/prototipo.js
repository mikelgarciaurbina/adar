// Prototipo: un estado, una función que lo dibuja y las mismas acciones en todos los dispositivos.
(function () {
  var A = window.Adar, $ = function (q) { return document.querySelector(q) }, stage = $('.stagep'), panel = $('aside'), sayEl = $('.say'), sel = $('#dev')
  var FAM = [['iphone', 'land', 'small'], ['android'], ['duoout', 'duobook', 'duolap', 'duoin'], ['foldout', 'foldin'], ['ipadl', 'ipadp', 'ipadm'], ['atab', 'atabm']]
  var SHORT = { iphone: 'Vertical', land: 'Horizontal', small: 'Texto grande', duoout: 'Cerrado', duobook: 'Como un libro', duolap: 'Como un portátil', duoin: 'Abierto', foldout: 'Cerrado', foldin: 'Abierto', ipadl: 'Horizontal', ipadp: 'Vertical', atab: 'Pantalla completa', atabm: 'Multitarea', ipadm: 'Multitarea' }
  var S, dev = 'iphone', jr = -1, step = 0, log = [], focus = '', later = 0, pos = {}
  var fresh = function (x) { return Object.assign({}, A.BASE, { hist: [] }, x, { stage: Object.assign({}, A.BASE.stage, (x || {}).stage), theme: document.documentElement.dataset.theme }) }
  function real() { var w = innerWidth, h = innerHeight - 49, land = w > h && h < 520, form = land || w < 600 ? 'compact' : w < 1000 ? 'medium' : 'expanded', os = /Android/.test(navigator.userAgent) ? 'android' : 'ios'
    return { id: 'real', real: 1, n: 'Esta ventana', os: os, form: form, kind: form === 'compact' ? 'phone' : 'tablet', nav: land ? 'side' : form === 'compact' ? 'tabs' : 'top', land: land ? 1 : 0, w: w, h: h, top: 0, bottom: 0, r: 0 } }
  var D = function () { return dev === 'real' ? real() : Object.assign({ id: dev }, A.DEV[dev]) }
  var norm = function (d) { return { foldin: ['duoin', 'duobook'], foldout: ['duoout'], atab: ['ipadl'], atabm: ['ipadm'] }[d] || [d] }
  function scrolls(save) { stage.querySelectorAll('[data-pane]').forEach(function (p) { p.querySelectorAll('.scroll, .term').forEach(function (x, i) { var k = [S.pr, S.ses, p.dataset.pane, S.gsel && p.dataset.pane === 'commit' ? S.gsel : '', i].join('|'); if (save) pos[k] = [x.scrollTop, x.scrollLeft]; else if (pos[k]) { x.scrollTop = pos[k][0]; x.scrollLeft = pos[k][1] } }) }) }
  function draw(opt) {
    opt = opt || {}
    var act = document.activeElement, inp = act && stage.contains(act) ? { k: act.dataset.in, d: act.dataset.do, a: act.selectionStart, b: act.selectionEnd } : null
    if (stage.firstChild && !opt.nosave) scrolls(1)
    var d = D(), f = A.frameOf(d), hadSheet = !!stage.querySelector('.sheet')
    stage.innerHTML = '<div class="fit"><div class="dev" style="width:' + f.w + 'px;height:' + f.h + 'px;border-radius:' + d.r + 'px">' + Tema.uniq(A.render(S, d)) + '</div></div>'
    place(); scrolls(0)
    var pk = stage.querySelector('[data-pane="diff"] .pick, [data-pane="cdiff"] .cl.at'); if (pk && opt.reveal) pk.scrollIntoView({ block: 'center' })
    if (inp && (inp.k || inp.d)) { var el = stage.querySelector(inp.k ? '[data-in="' + inp.k + '"]' : '[data-do="' + CSS.escape(inp.d) + '"]'); if (el) { el.focus({ preventScroll: true }); if (inp.k) try { el.setSelectionRange(inp.a, inp.b) } catch (e) {} } }
    var sh = stage.querySelector('.sheet'); if (sh && !hadSheet) { var x = sh.querySelector('[aria-label="Cerrar"]') || sh.querySelector('button'); if (x) x.focus({ preventScroll: true }) }
    if (opt.type) { var t = stage.querySelector('[data-in]'); if (t && !sh) { t.focus({ preventScroll: true }); t.setSelectionRange(t.value.length, t.value.length) } }
    document.body.classList.toggle('real', dev === 'real'); sayEl.textContent = log[0] || ''
    poses()
  }
  function place() { var fit = stage.firstChild, d = fit.firstChild, f = A.frameOf(D()), W = stage.clientWidth, H = stage.clientHeight, p = dev === 'real' ? 0 : 22, z = dev === 'real' ? 1 : Math.min(1, (W - p * 2) / f.w, (H - p * 2) / f.h); d.style.transform = 'scale(' + z + ')'; fit.style.cssText = 'width:' + f.w * z + 'px;height:' + f.h * z + 'px;left:' + Math.max(0, (W - f.w * z) / 2) + 'px;top:' + Math.max(0, (H - f.h * z) / 2) + 'px;border-radius:' + (D().r * z) + 'px' }
  function poses() { var fam = FAM.find(function (x) { return x.includes(dev) }) || []; $('.poses').innerHTML = fam.length < 2 ? '' : fam.map(function (x) { return '<button type="button" class="b sm ' + (x === dev ? 'on' : '') + '" aria-pressed="' + (x === dev) + '" data-ev="dev:' + x + '">' + SHORT[x] + '</button>' }).join(''); sel.value = dev }
  function advance() { if (jr < 0) return; var J = A.JR[jr], s0 = step; while (step < J.st.length && J.st[step][1](S, { id: norm(dev)[0] }, visited)) step++; if (s0 !== step) side() }
  var visited = []
  function setDev(x) { var a = D(), k = norm(dev)[0]; var fam = FAM.find(function (y) { return y.includes(dev) }) || []; if (jr === 8 && fam.includes('foldin')) x = { duoin: 'foldin', duobook: 'foldin', duoout: 'foldout' }[x] || x; if (jr === 9 && fam.includes('atab')) x = { ipadl: 'atab', ipadm: 'atabm' }[x] || x
    scrolls(1); dev = x; visited.push.apply(visited, norm(x)); S = A.reshape(S, a, D(), focus); draw({ nosave: 1, reveal: 1 }); advance() }
  function run(v) {
    clearTimeout(later); var from = S.v
    S = A.mark(A.act(S, D(), v), v); if (S.say) log.unshift(S.say)
    if (v.indexOf('theme:') === 0) { Tema.paint(S.theme); try { localStorage.setItem('adar-diseno-tema', S.theme) } catch (e) {} }
    draw({ type: /^msg:/.test(v), reveal: from !== S.v && /^c?diff$/.test(S.v) }); advance()
    if (S.later) { var n = S.later; later = setTimeout(function () { run(n[1]) }, n[0]) }
  }
  function side() {
    if (jr < 0) { panel.innerHTML = '<h2>Recorridos</h2><p>Diez tareas para probar el diseño. También puedes usar la app sin guion.</p><div class="jl">' + A.JR.map(function (j, i) { return '<button type="button" data-j="' + i + '"><span>' + (i + 1) + '</span>' + j.t + '</button>' }).join('') + '</div><h2 style="margin-top:26px">Provocar algo</h2><p>Lo que pasa en el Mac, en la red o en GitHub mientras usas el móvil.</p><div class="evs">' + A.EVN.map(function (e) { return '<button type="button" class="b sm" data-ev="ev:' + e[0] + '">' + e[1] + '</button>' }).join('') + '</div><button type="button" class="b" data-j="-1">Empezar de cero</button>'; return }
    var J = A.JR[jr], end = step >= J.st.length
    panel.innerHTML = '<button type="button" class="b sm" data-j="list">Todos los recorridos</button><h2 style="margin-top:18px">' + (jr + 1) + '. ' + J.t + '</h2><p>' + J.q + '</p><ol class="st">' + J.st.map(function (t, i) { return '<li class="' + (i < step ? 'ok' : i === step ? 'now' : '') + '"' + (i === step ? ' aria-current="step"' : '') + '><span class="n">' + (i < step ? '✓' : i + 1) + '</span><span>' + t[0] + (i === step && t[2] ? '<br><button type="button" class="b sm" data-ev="' + (t[2][1].indexOf('dev:') === 0 ? t[2][1] : 'ev:' + t[2][1]) + '">' + t[2][0] + '</button>' : '') + '</span></li>' }).join('') + '</ol>' + (end ? '<p role="status"><b style="font-weight:600;color:var(--text-0)">Recorrido completo.</b></p>' : '') + '<p>Otra salida: ' + J.alt[0].charAt(0).toLowerCase() + J.alt[0].slice(1) + '.' + (J.alt[1] ? '<br><button type="button" class="b sm" style="margin-top:8px" data-ev="' + (J.alt[1].indexOf('dev:') === 0 ? J.alt[1] : 'ev:' + J.alt[1]) + '">Probarla</button>' : '') + '</p><div class="evs"><button type="button" class="b ' + '" data-j="' + jr + '">Repetir</button>' + (jr < 9 ? '<button type="button" class="b ' + (end ? 'pri' : '') + '" data-j="' + (jr + 1) + '">Siguiente recorrido</button>' : '') + '</div>'
  }
  function start(i, keep) { clearTimeout(later); jr = i; step = 0; log = []; pos = {}; focus = ''; S = fresh(i < 0 ? {} : A.JR[i].s); if (i >= 0 && !keep) dev = A.JR[i].dev; else if (i < 0 && !keep && dev !== 'real') dev = dev || 'iphone'; visited = norm(dev).slice(); side(); draw({ nosave: 1 }); if (i >= 0) try { history.replaceState(null, '', '#r=' + (i + 1)) } catch (e) {} }
  // Entrada
  var target = function () { return S.v === 'editor' && S.kb ? 'l42' : S.ctl && S.kb ? 'typed' : S.v === 'terminal' && S.kb ? 'dr_' + S.ses : '' }
  function type(ch) { var k = target(); if (!k) return false; var v = S[k] || ''
    if (ch === 'enter') { if (k === 'typed') { run('enter'); return true } if (k === 'l42') return true; v += '\n' } else v = ch === 'back' ? v.slice(0, -1) : v + ch
    S = Object.assign({}, S); S[k] = v; if (k === 'l42') S.dirty = v !== (S.s42 || 'order.id') ? 1 : 0; S.mod = ''; draw({ type: k.indexOf('dr_') === 0 }); advance(); return true }
  stage.addEventListener('pointerdown', function (e) { var p = e.target.closest('[data-pane]'); if (p) focus = p.dataset.pane; if (e.target.closest('.kb i')) e.preventDefault() })
  stage.addEventListener('click', function (e) {
    var b = e.target.closest('[data-do]'); if (b && !b.disabled) { e.preventDefault(); run(b.dataset.do); return }
    var i = e.target.closest('.kb .kr i'); if (i) { var t = i.textContent.trim(), c = i.classList; type(c.contains('sp') ? ' ' : c.contains('w') ? (t === '123' ? '' : i.innerHTML.indexOf('M18 6 6 18') >= 0 ? 'back' : i.parentElement.lastElementChild === i && i.parentElement.querySelector('.sp') ? 'enter' : '') : t); return }
    var a = e.target.closest('.acr button'); if (a && S.v === 'editor') { log.unshift('Esta tecla está dibujada, pero no responde en el prototipo'); sayEl.textContent = log[0] }
  })
  stage.addEventListener('focusin', function (e) { var k = e.target.dataset && e.target.dataset.in; if (k && k.indexOf('dr_') === 0 && !S.kb && D().form === 'compact') { S = Object.assign({}, S, { kb: 1 }); draw({ type: 1 }) } })
  stage.addEventListener('input', function (e) { var k = e.target.dataset.in; if (!k) return; S = Object.assign({}, S); S[k] = e.target.value; S.need = 0; draw(); advance() })
  addEventListener('keydown', function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey || !stage.contains(document.activeElement) && document.activeElement !== document.body) return
    if (e.key === 'Escape') { if (S.sheet) { e.preventDefault(); run('close') } return }
    if (/INPUT|TEXTAREA/.test((document.activeElement || {}).tagName || '')) return
    if ((e.key === 'Enter' || e.key === ' ') && document.activeElement !== document.body && !target()) return
    if (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Enter') if (target() && target().indexOf('dr_') < 0 && type(e.key === 'Backspace' ? 'back' : e.key === 'Enter' ? 'enter' : e.key)) e.preventDefault()
  })
  document.addEventListener('click', function (e) { var j = e.target.closest('[data-j]'), v = e.target.closest('[data-ev]')
    if (j) { if (j.dataset.j === 'list') { jr = -1; side(); return } start(+j.dataset.j); var h = panel.querySelector('h2'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }) } return }
    if (v) { if (v.dataset.ev.indexOf('dev:') === 0) setDev(v.dataset.ev.slice(4)); else run(v.dataset.ev) } })
  sel.addEventListener('change', function () { setDev(sel.value) })
  addEventListener('resize', function () { if (dev === 'real') { S = A.reshape(S, last, D(), focus); draw(); last = D() } else place() }); var last = real()
  window.onTema = function (t) { if (S) { S = Object.assign({}, S, { theme: t }); draw() } }
  function open() { var h = decodeURIComponent(location.hash.slice(1)), m = {}; h.split('&').forEach(function (x) { var i = x.indexOf('='); m[i < 0 ? x : x.slice(0, i)] = i < 0 ? '1' : x.slice(i + 1) })
    if (m.p) { var p = A.SCR.find(function (x) { return x.dir + '/' + x.file === m.p }); if (p && p.dev !== 'mac') { jr = -1; dev = p.dev; visited = norm(dev).slice(); S = fresh(p.s); if (p.s.theme) Tema.paint(p.s.theme), S.theme = p.s.theme; side(); draw({ nosave: 1, reveal: 1 }); return } }
    if (m.r && A.JR[m.r - 1]) { if (m.d && A.DEV[m.d]) { dev = m.d; start(m.r - 1, 1) } else start(m.r - 1); return }
    if (innerWidth < 600) dev = 'real'
    start(-1, 1) }
  window.Proto = { run: function (v) { run(v) }, dev: setDev, get s() { return S }, get step() { return step }, set: function (k, v) { S = Object.assign({}, S); S[k] = v; draw(); advance() }, start: start, get d() { return dev } }
  addEventListener('hashchange', open); open()
})()
