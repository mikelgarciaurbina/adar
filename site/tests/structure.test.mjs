import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { GUIDE_KEYS, TUTORIAL_KEYS, LOCALES, MOVED, ROUTES } from '../src/i18n/routes.ts';

const site = new URL(process.env.SITE_URL || 'https://adargit.com/').href.replace(/\/?$/, '/');
const file = (path) => new URL('../dist/' + path, import.meta.url);
const html = (path) => readFileSync(file((path || 'index') + '.html'), 'utf8');
const main = (page) => page.match(/<main\b.*?<\/main>/s)[0];
const pages = Object.entries(ROUTES).flatMap(([key, routes]) => LOCALES.map((lang) => ({ key, lang, path: routes[lang], page: html(routes[lang]) })));
const styles = new URL('../src/styles/', import.meta.url);
const sheets = readdirSync(styles).map((name) => [name, readFileSync(new URL(name, styles), 'utf8')]);
const link = (path) => 'href="' + new URL(path, site).pathname + '"';

test('an address the site no longer has leads to the page that took its place', () => {
  const rules = new Map(readFileSync(file('_redirects'), 'utf8').trim().split('\n').map((line) => { const [from, to, code] = line.split(/\s+/); return [from, [to, code]]; }));
  assert.equal(rules.size, Object.keys(MOVED).length * 4);
  for (const [from, to] of Object.entries(MOVED)) {
    for (const end of ['', '/', '.html']) assert.deepEqual(rules.get('/' + from + end), ['/' + to, '301']);
    assert.deepEqual(rules.get('/markdown/' + from + '.md'), ['/markdown/' + to + '.md', '301']);
    assert.ok(existsSync(file(to + '.html')) && existsSync(file('markdown/' + to + '.md')));
    assert.ok(!existsSync(file(from + '.html')));
    for (const { path, page } of pages) assert.ok(!page.includes(link(from)), path);
  }
});

test('the bar has its seven links and GitHub, the footer twelve links and no other product', () => {
  for (const { key: here, lang, path, page } of pages) {
    const footer = page.match(/<footer\b.*?<\/footer>/s)[0];
    assert.equal(footer.match(/<a\b/g).length, 12, path);
    assert.doesNotMatch(footer, /GitKraken/, path);
    const nav = page.match(/<header class="nav".*?<\/header>/s)[0];
    assert.equal(nav.match(/<nav class="nav__links".*?<\/nav>/s)[0].match(/<a\b/g).length, 7, path);
    for (const key of ['agents', 'library', 'roadmap', 'design']) assert.ok(nav.includes(link(ROUTES[key][lang])), path + ' → ' + key);
    assert.match(nav, /<a class="btn btn--ghost"[^>]*>\s*GitHub\s*<\/a>/, path);
    assert.match(page, /connect-src 'self';/, path);
    assert.doesNotMatch(page, /data-gh=|api\.github\.com/, path);
  }
});

test('comparisons keep the notice about other companies’ trademarks', () => {
  for (const { key, path, page } of pages.filter((p) => ['comparison', 'alternatives', 'githubDesktop', 'sourcetree'].includes(p.key)))
    assert.match(main(page), /trademarks belong|marcas pertenecen|markak jabeenak/, key + ' ' + path);
});

test('no page asks to download twice before its end', () => {
  for (const { key, path, page } of pages.filter((p) => p.key !== 'home')) {
    const buttons = [...main(page).matchAll(/<a\b[^>]*class="[^"]*\bbtn--primary\b[^"]*"[^>]*>/g)];
    assert.ok(buttons.length <= 1, key + ' ' + path + ' has ' + buttons.length);
  }
});

test('the home page opens with the newest version, a two-voice title, and the agents', () => {
  for (const lang of LOCALES) {
    const hero = html(ROUTES.home[lang]).match(/<section class="hero".*?<\/section>/s)[0];
    assert.match(hero, /class="chip chip--accent hero__news/);
    assert.match(hero, /<h1 class="hero__title"[^>]*>[^<]+<span class="serif"[^>]*>[^<]+<\/span><\/h1>/);
    assert.ok(hero.includes(link(ROUTES.agents[lang])));
    assert.doesNotMatch(hero, /hero__prompt/);
  }
});

test('the serif is only for Basque and the title of the home page, and nothing is written in capitals', () => {
  for (const { path, page } of pages) {
    const rest = page.replace(/<h1 class="hero__title".*?<\/h1>/s, '');
    for (const [tag] of rest.matchAll(/<[a-z]+\b[^>]*class="[^"]*\bserif\b[^"]*"[^>]*>/g)) assert.match(tag, /lang="eu"/, path + ' ' + tag);
    assert.doesNotMatch(page, /class="[^"]*\beyebrow\b/, path);
  }
  for (const [name, css] of sheets) assert.doesNotMatch(css, /text-transform:\s*uppercase|\.eyebrow/, name);
});

test('the home page opens the window on the terminal, then shows the agents and the features', () => {
  for (const lang of LOCALES) {
    const page = main(html(ROUTES.home[lang]));
    assert.equal(page.match(/<article class="feat feat--/g).length, 11);
    assert.equal(page.match(/<div class="grp grp--/g).length, 3);
    assert.ok(page.match(/class="rings__label\b/g).length <= 7);
    for (const part of ['view', 'say', 'pic', 'note']) for (const view of ['graph', 'terminal', 'files'])
      assert.equal(page.split('data-' + part + '="' + view + '"').length, 2, lang + ' ' + part + ' ' + view);
    assert.match(page, /data-view="terminal" aria-pressed="true"/);
    const order = ['data-win', 'class="why"', 'class="section pocket"', 'data-name-section', 'grp--daily'].map((part) => page.indexOf(part));
    assert.deepEqual(order, [...order].sort((a, b) => a - b), lang);
    assert.ok(order[0] > 0, lang);
    assert.equal(page.match(/<ol class="why__list">.*?<\/ol>/s)[0].match(/<li\b/g).length, 3);
    assert.match(page, /class="why__note">[^<]*macOS (?:and|y|eta) Linux[^<]*Windows/);
  }
});

test('English and Spanish pages keep Basque for the name of Adar, and head their chapters in their own language', () => {
  const words = /\b(?:Gaua|Enborra|Hostoak|Adarrak|Eraztunak|Sustraiak|Egunsentia|Auzolana?|Euskara|Ez dizugu)\b/;
  for (const { key, lang, path, page } of pages.filter((p) => p.lang !== 'eu')) {
    const rest = page.replace(/<article class="dict".*?<\/article>/s, '');
    const basque = [...rest.matchAll(/<[a-z]+\b[^>]*\blang="eu"[^>]*>/g)].filter(([tag]) => !/hreflang/.test(tag));
    const brand = key === 'design' ? /^(?:Basoa|adar|aa)$/i : /^$/;
    for (const { index, 0: tag } of basque) assert.match(rest.slice(index + tag.length).split('<')[0], brand, path);
    if (key !== 'roadmap') assert.ok(!words.test(main(rest).replace(/<script.*?<\/script>/gs, '')), path);
    if (key === 'home') assert.match(page, { en: /<span class="rail__label">Agents<\/span>/, es: /<span class="rail__label">Agentes<\/span>/ }[lang]);
  }
});

test('every guide has a screenshot of its own', () => {
  const guides = [...GUIDE_KEYS, ...TUTORIAL_KEYS];
  const images = guides.map((key) => JSON.parse(html(ROUTES[key].en).match(/<script[^>]+application\/ld\+json[^>]*>(.*?)<\/script>/s)[1]).image);
  for (const [i, image] of images.entries()) assert.ok(image, guides[i]);
  assert.equal(new Set(images.map(String)).size, guides.length, images.join('\n'));
});

test('the roadmap starts with what comes next and folds every release but the last', () => {
  for (const lang of LOCALES) {
    const page = main(html(ROUTES.roadmap[lang]));
    const releases = page.match(/<details class="[^"]*release-fold[^>]*>/g) ?? [];
    for (const tag of releases) assert.doesNotMatch(tag, /\bopen\b/);
    const next = page.indexOf('id="' + { en: 'next', es: 'proximo', eu: 'hurrengoa' }[lang] + '"');
    assert.ok(next > 0 && releases.length > 0 && next < page.indexOf('release-fold'), lang);
  }
});

test('a guide says who wrote it and when at its end', () => {
  for (const key of ['worktrees', 'recovery', ...TUTORIAL_KEYS]) for (const lang of LOCALES) {
    const page = main(html(ROUTES[key][lang]));
    assert.ok(page.indexOf('class="guide-meta') > page.length / 2, key + ' ' + lang);
  }
});

test('the editor card of the home page leaves its tree out on a phone', () => {
  const css = readFileSync(new URL('../src/styles/home.css', import.meta.url), 'utf8');
  assert.match(css, /@media \(max-width: 560px\) \{\s*\.edx__tree \{ display: none; \}/);
});

test('the app for phones and tablets leads to both stores, from its page and from the home page', () => {
  const stores = ['https://apps.apple.com/app/id6854216494', 'https://play.google.com/store/apps/details?id=com.overlayon.adar'];
  const shape = LOCALES.map((lang) => {
    const page = main(html(ROUTES.mobile[lang]));
    const home = main(html(ROUTES.home[lang]));
    for (const store of stores) for (const [name, text] of [['mobile', page], ['home', home]]) assert.ok(text.includes('href="' + store + '"'), lang + ' ' + name);
    assert.ok(home.match(/<section class="section pocket".*?<\/section>/s)[0].includes(link(ROUTES.mobile[lang])));
    assert.ok(home.match(/data-dl="platform" hidden>.*?<\/p>/s)?.[0].includes(link(ROUTES.mobile[lang])) ?? true, lang);
    assert.ok(page.includes(link(ROUTES.privacy[lang])));
    assert.match(page, /class="mob-needs[^>]*>[^<]*\bMac\b[^<]*Tailscale/, lang);
    const schema = JSON.parse(html(ROUTES.mobile[lang]).match(/<script[^>]+application\/ld\+json[^>]*>(.*?)<\/script>/s)[1]);
    assert.deepEqual(schema.mainEntity.installUrl, stores);
    return ['h2', 'h3', 'li', 'p', 'a', 'dt', 'img'].map((tag) => page.split('<' + tag).length);
  });
  for (const counts of shape) assert.deepEqual(counts, shape[0]);
});

test('the stores’ badges are their own, one of each in a page and never moving', () => {
  for (const lang of LOCALES) for (const key of ['home', 'mobile']) {
    const page = main(html(ROUTES[key][lang]));
    const badges = [...page.matchAll(/assets\/stores\/([a-z-]+)-(\w\w)\.(?:svg|png)/g)];
    assert.deepEqual(badges.map(([, store, l]) => [store, l]), ['app-store', 'google-play'].map((store) => [store, lang === 'es' ? 'es' : 'en']), key + ' ' + lang);
    // Apple asks for a badge that does not move: what it is in may not come in with an animation.
    const open = [];
    for (const [tag, close, name, attrs] of page.slice(0, page.indexOf('<ul class="stores"')).matchAll(/<(\/?)(div|section|header|ul|li|p)\b([^>]*)>/g)) close ? open.pop() : open.push(attrs);
    assert.ok(!open.some((attrs) => /class="[^"]*\b(?:rise|reveal)\b/.test(attrs)), key + ' ' + lang);
  }
});

test('the comparisons and the Mac guide lead to Adar on the phone, and the Linux and Windows ones do not offer it', () => {
  const read = (path) => readFileSync(new URL('../dist/markdown/' + path + '.md', import.meta.url), 'utf8');
  for (const lang of LOCALES) {
    for (const key of ['comparison', 'githubDesktop', 'sourcetree', 'alternatives', 'terminals', 'mac']) {
      const page = main(html(ROUTES[key][lang]));
      assert.ok(page.includes(link(ROUTES.mobile[lang])), key + ' ' + lang);
      assert.ok(read(ROUTES[key][lang]).includes('](' + new URL(ROUTES.mobile[lang], site).href + ')'), key + ' ' + lang);
      // It only links to Adar on a Mac, and that is said where it is offered.
      assert.match(page, /\bMac(?:en)?\b/, key + ' ' + lang);
    }
    for (const key of ['linux', 'win']) assert.ok(!/iPhone|iPad/.test(main(html(ROUTES[key][lang]))), key + ' ' + lang);
  }
});
