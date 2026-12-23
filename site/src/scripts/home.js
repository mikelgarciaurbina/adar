import { createScene } from './branches.js';
import { reducedMotion, motion, t } from './site.js';
import { PLATFORMS } from '../i18n/routes';
import { VIEWS, scrollFor, viewAt } from './window-steps.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const $ = (s, el = document) => el.querySelector(s);

const canvas = $('#scene');
const hero = $('.hero');
const nameSection = $('[data-name-section]');
const senses = [...document.querySelectorAll('[data-sense]')];
const steps = [...document.querySelectorAll('.name__steps span')];
const fig = $('[data-fig]');
const FIGS = t('figs', ['fig. 1 — a deer’s antlers', 'fig. 2 — a tree branch', 'fig. 3 — git log --graph']);
// Scroll progress through the name section → morph value (0 antlers, 1 tree, 2 graph), with holds.
const KEYS = [[0, 0], [0.14, 0], [0.38, 1], [0.56, 1], [0.8, 2], [1, 2]];

const winSection = $('[data-win]');
const viewParts = [...document.querySelectorAll('[data-view], [data-say], [data-pic], [data-note]')];
const wide = matchMedia('(min-width: 861px) and (min-height: 761px) and (prefers-reduced-motion: no-preference)');
let view = '';

function setView(next) {
  if (next === view) return;
  view = next;
  for (const el of viewParts) {
    const { view: button, say, pic, note } = el.dataset;
    const on = (button ?? say ?? pic ?? note) === next;
    if (button) el.setAttribute('aria-pressed', String(on));
    else {
      el.classList.toggle('is-on', on);
      el.setAttribute('aria-hidden', String(!on));
    }
  }
}

for (const button of document.querySelectorAll('[data-view]')) {
  button.addEventListener('click', () => {
    const next = button.dataset.view;
    if (!wide.matches) { setView(next); return; }
    scrollTo({ top: scrollFor(next, { top: winSection.offsetTop, height: winSection.offsetHeight }, innerHeight), behavior: 'smooth' });
  });
}
setView(VIEWS[0]);

// ── Scene ───────────────────────────────────────────────────
const scene = createScene(canvas, { reducedMotion });
let zoneVisible = true;
let inName = false;
if (!scene) {
  document.documentElement.classList.add('no-webgl');
} else {
  $('[data-points]').textContent = scene.count.toLocaleString(document.documentElement.lang);
  layout(true);
  motion.subscribe((p) => scene.setPaused(p));
  requestAnimationFrame(() => canvas.classList.add('is-ready'));
  // After the fade-in, the scene's opacity follows the scroll position directly.
  setTimeout(() => canvas.classList.add('is-live'), 1300);
  const near = new Set();
  const seen = new IntersectionObserver((entries) => {
    for (const e of entries) near[e.isIntersecting ? 'add' : 'delete'](e.target);
    zoneVisible = near.size > 0;
    if (zoneVisible && !document.hidden) scene.start(); else scene.stop();
  });
  seen.observe(hero);
  seen.observe(nameSection);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) scene.stop(); else if (zoneVisible) scene.start();
  });
  addEventListener('resize', () => layout(false));
}

// On phones the structure sits above the text: in the hero it frames the title, in the name section it
// has to fit above the dictionary entry.
function layout(instant) {
  const w = innerWidth, h = innerHeight, aspect = w / h;
  if (w < 860) {
    const s = clamp(aspect * (inName ? 1.0 : 1.2), 0.4, 0.75);
    scene.setLayout({ x: 0, y: inName ? 0.46 : 0.36, scale: s }, instant);
  } else scene.setLayout({ x: w > 1400 ? 0.36 : 0.4, y: -0.05, scale: clamp((0.58 * 4.36 * aspect) / 3.2, 0.66, 0.84) }, instant);
}

function morphAt(p) {
  for (let i = 0; i < KEYS.length - 1; i++) {
    const [a, va] = KEYS[i], [b, vb] = KEYS[i + 1];
    if (p <= b) return va + (vb - va) * ((p - a) / (b - a || 1));
  }
  return 2;
}

let sense = 0;
function setSense(i) {
  if (i === sense) return;
  sense = i;
  senses.forEach((el, k) => el.classList.toggle('is-active', k === i));
  steps.forEach((el, k) => el.classList.toggle('is-active', k === i));
  if (fig) fig.textContent = FIGS[i];
}

// ── The night sky: dark at the top, the blue hour in the middle, dawn at the download ────────────
const sky = $('.sky');
const dawnAt = $('[data-dawn]');

// ── Chapter rail ────────────────────────────────────────────
const rail = $('[data-rail]');
const railLinks = rail ? [...rail.querySelectorAll('[data-chapter]')] : [];
const chapters = railLinks.map((a) => document.getElementById(a.dataset.chapter)).filter(Boolean);
if (rail && chapters.length) {
  // The chapter crossing the middle of the viewport is the current one.
  const crossing = new Set();
  const spy = new IntersectionObserver((entries) => {
    for (const e of entries) crossing[e.isIntersecting ? 'add' : 'delete'](e.target);
    const i = chapters.findLastIndex((c) => crossing.has(c));
    if (i < 0) return;
    railLinks.forEach((a, k) => {
      a.classList.toggle('is-done', k < i);
      if (k === i) a.setAttribute('aria-current', 'step'); else a.removeAttribute('aria-current');
    });
    rail.classList.toggle('is-on', i > 0);
  }, { rootMargin: '-48% 0px -48% 0px' });
  chapters.forEach((c) => spy.observe(c));
  // Off at the footer, where the story is over.
  new IntersectionObserver(([e]) => { if (e.isIntersecting) rail.classList.remove('is-on'); }).observe($('.footer'));
}

let queued = false;
function update() {
  queued = false;
  const r = nameSection.getBoundingClientRect();
  const p = clamp(-r.top / Math.max(1, r.height - innerHeight), 0, 1);
  const m = morphAt(p);
  scene?.setMorph(m);
  if (wide.matches) setView(viewAt(winSection.getBoundingClientRect(), innerHeight));
  const nowInName = r.top < innerHeight;
  if (scene && nowInName !== inName) { inName = nowInName; layout(true); }
  setSense(m < 0.5 ? 0 : m < 1.5 ? 1 : 2);

  // The 3D scene belongs to the hero and the name; between them it is out of sight.
  if (scene) {
    const leaving = (bottom) => clamp((bottom - innerHeight * 0.35) / (innerHeight * 0.45), 0, 1);
    const inHero = leaving(hero.getBoundingClientRect().bottom);
    const named = Math.min(clamp((innerHeight * 0.75 - r.top) / (innerHeight * 0.5), 0, 1), leaving(r.bottom));
    const shown = Math.max(inHero, named);
    canvas.style.opacity = canvas.classList.contains('is-live') || shown < 1 ? shown.toFixed(3) : '';
  }
  if (sky && dawnAt) {
    const top = dawnAt.getBoundingClientRect().top + scrollY;
    const t = clamp(scrollY / Math.max(1, top - innerHeight * 0.3), 0, 1);
    sky.style.setProperty('--stars', (1 - smooth(0.45, 0.85, t)).toFixed(3));
    sky.style.setProperty('--deep', (smooth(0.2, 0.55, t) * (1 - smooth(0.7, 1, t))).toFixed(3));
    sky.style.setProperty('--dawn', smooth(0.62, 1, t).toFixed(3));
    sky.style.setProperty('--sun', smooth(0.8, 1, t).toFixed(3));
  }
}
addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(update); } }, { passive: true });
motion.subscribe(update);

// ── Terminal demo ───────────────────────────────────────────
const term = $('[data-term-body]');
const SCRIPT = [
  { cmd: 'cd ~/code/shop/api' },
  { cmd: 'adar' },
  { out: '<span class="ok">✓</span> Opened <b>api</b> in a new tab' },
  { cmd: 'cd .. && ls' },
  { out: '<span class="dim">api    app    landing</span>' },
  { cmd: 'adar .' },
  { out: '<span class="ok">✓</span> 3 repositories → tab group <span class="grp">“shop”</span>' },
  { out: '<span class="dim">  api · app · landing</span>' },
];
if (term) {
  const render = (lines) => { term.innerHTML = lines.join('\n'); };
  const prompt = (text) => `<span class="p">❯</span> ${text}`;
  const play = async () => {
    const complete = SCRIPT.map((step) => step.out || prompt(step.cmd.replace(/&/g, '&amp;')));
    const lines = [];
    const wait = (ms) => new Promise((r) => setTimeout(r, motion.paused ? 0 : ms));
    for (const step of SCRIPT) {
      if (motion.paused) { render(complete); return; }
      if (step.out) { lines.push(step.out); render(lines); await wait(260); continue; }
      lines.push(prompt(''));
      for (let i = 1; i <= step.cmd.length; i++) {
        if (motion.paused) { render(complete); return; }
        lines[lines.length - 1] = prompt(step.cmd.slice(0, i).replace(/&/g, '&amp;'));
        render(lines);
        await wait(38 + Math.random() * 50);
      }
      await wait(380);
    }
    lines.push(prompt(''));
    render(lines);
  };
  const io = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) return;
    io.disconnect();
    play();
  }, { threshold: 0.4 });
  io.observe(term.closest('[data-term]'));
}

// ── Download ────────────────────────────────────────────────
// The links are rendered at build time. Here the visitor's system is picked when the release has a build for it;
// otherwise (phones and tablets too) the note for other systems shows.
const ua = navigator.userAgent;
const current = new URL(location.href);
const requested = current.searchParams.get('os');
const os = PLATFORMS.includes(requested) ? requested
  : /Android|CrOS/.test(ua) ? ''
  : /Macintosh|Mac OS X/.test(ua) ? (navigator.maxTouchPoints < 2 ? 'mac' : '') // iPads and iPhones say "Mac OS X" too
  : /Windows/.test(ua) ? 'win'
  : /Linux|X11/.test(ua) ? 'linux'
  : '';
const pick = os && $(`[data-dl="os"][value="${os}"]`);
if (pick) pick.checked = true;
if (PLATFORMS.includes(requested)) {
  current.searchParams.delete('os');
  history.replaceState(history.state, '', current);
}
const platformNote = $('[data-dl="platform"]');
if (platformNote) platformNote.hidden = !!os && !!$(`[data-os="${os}"]`);
