// Común a todas las páginas: tema, miniaturas y pantallas que se ajustan al ancho.
(function () {
  var root = document.documentElement, KEY = 'adar-diseno-tema'
  var get = function () { try { return localStorage.getItem(KEY) } catch (e) { return null } }
  var set = function (t) { try { localStorage.setItem(KEY, t) } catch (e) {} }
  var A = window.Adar, n = 0
  // Dos dibujos en la misma página no pueden compartir los id de sus máscaras.
  var uniq = function (h) { n++; return h.replace(/(id="|url\(#)(fd|mk|oldv|newv)/g, '$1' + 'u' + n + '$2') }
  function paint(t) {
    root.dataset.theme = t
    document.querySelectorAll('[data-themed] .am, [data-themed] .multi').forEach(function (x) { x.dataset.theme = t })
    document.querySelectorAll('.fr[data-k][data-on]').forEach(draw)
    document.querySelectorAll('[data-tema]').forEach(function (b) { b.textContent = t === 'light' ? 'Ver de noche' : 'Ver de día' })
    if (window.onTema) window.onTema(t)
  }
  function draw(el) {
    var st = window.SHOTS ? window.SHOTS[el.dataset.k] : A.SCR[+el.dataset.k], s = Object.assign({}, st.s)
    if (!(st.s.theme && !el.dataset.free)) s.theme = root.dataset.theme || 'dark'
    el.dataset.on = 1; el.innerHTML = '<div class="in" inert>' + uniq(A.render(s, st.dev)) + '</div>'
    el.querySelectorAll('.pick, .cl.at, .code .cur').forEach(function (p, i) { if (!i) { var sc = p.closest('.scroll'); if (sc && p.offsetTop > sc.clientHeight - 60) sc.scrollTop = p.offsetTop - sc.clientHeight / 2 } })
  }
  function lazy() {
    var f = document.querySelectorAll('.fr[data-k]'); if (!f.length) return
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting && !e.target.dataset.on) draw(e.target) }) }, { rootMargin: '600px' })
    f.forEach(function (x) { io.observe(x) })
  }
  function fit() {
    document.querySelectorAll('.one .fit').forEach(function (f) { var d = f.firstElementChild, w = +f.dataset.w, h = +f.dataset.h, z = Math.min(1, f.parentElement.clientWidth / w); d.style.transform = z < 1 ? 'scale(' + z + ')' : ''; f.style.width = w * z + 'px'; f.style.height = h * z + 'px' })
  }
  window.Tema = { get: function () { return root.dataset.theme }, paint: paint, uniq: uniq }
  document.addEventListener('click', function (e) { var b = e.target.closest('[data-tema]'); if (b) { var t = root.dataset.theme === 'light' ? 'dark' : 'light'; set(t); paint(t) } })
  var fixed = root.dataset.fixed, t = fixed || get() || 'dark'; paint(t); fit(); lazy(); addEventListener('resize', fit)
  document.querySelectorAll('.one .pick, .one .cl.at').forEach(function (p, i) { if (!i) { var sc = p.closest('.scroll'); if (sc && p.offsetTop > sc.clientHeight - 60) sc.scrollTop = p.offsetTop - sc.clientHeight / 2 } })
  // Filtro de la galería
  var q = document.querySelector('[data-q]')
  if (q) { var dev = '', run = function () { var v = q.value.trim().toLowerCase(), any = 0
      document.querySelectorAll('[data-sec]').forEach(function (s) { var k = 0; s.querySelectorAll('.shot').forEach(function (x) { var on = (!dev || x.dataset.d === dev) && (!v || x.dataset.t.indexOf(v) >= 0); x.hidden = !on; if (on) k++ }); s.hidden = !k; any += k })
      document.querySelectorAll('[data-grp]').forEach(function (g) { g.hidden = !g.querySelector('[data-sec]:not([hidden])') }); document.querySelector('.none').hidden = !!any }
    q.addEventListener('input', run)
    document.querySelectorAll('[data-dev]').forEach(function (b) { b.addEventListener('click', function () { dev = b.dataset.dev; document.querySelectorAll('[data-dev]').forEach(function (x) { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b) }); run() }) }) }
})()
