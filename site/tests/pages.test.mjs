// Run after a production build. Check the actual static pages, including every localized link.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { LOCALES, ROUTES, GUIDE_KEYS } from '../src/i18n/routes.ts';
import { installers } from '../src/lib/metrics.js';

const output = (file) => readFileSync(new URL('../dist/' + file, import.meta.url), 'utf8');
const site = new URL(process.env.SITE_URL || 'https://adargit.com/').href.replace(/\/?$/, '/');
const sitemap = output('sitemap.xml');

test('only the metrics endpoint invokes Pages Functions', () => {
  assert.deepEqual(JSON.parse(output('_routes.json')), { version: 1, include: ['/metrics'], exclude: [] });
});

test('the privacy policy the app stores ask for says the same in every language, and the security page leads to it', () => {
  const shape = LOCALES.map((lang) => {
    const html = output(ROUTES.privacy[lang] + '.html');
    const main = html.match(/<main\b.*?<\/main>/s)[0];
    assert.match(main, /<time datetime="\d{4}-\d\d-\d\d">/);
    assert.ok(main.includes('https://developers.google.com/ml-kit/android-data-disclosure'));
    assert.ok(output(ROUTES.security[lang] + '.html').includes('href="' + new URL(ROUTES.privacy[lang], site).pathname + '"'));
    return ['h2', 'li', 'p', 'a'].map((tag) => main.split('<' + tag).length);
  });
  for (const counts of shape) assert.deepEqual(counts, shape[0]);
});

test('all pages are discoverable and link to translations and guides in their own language', () => {
  const locs = Array.from(sitemap.matchAll(/<loc>(.*?)<\/loc>/g), (match) => match[1]);
  assert.equal(locs.length, Object.keys(ROUTES).length * LOCALES.length);
  const titles = new Set();
  for (const [key, routes] of Object.entries(ROUTES)) {
    for (const lang of LOCALES) {
      const path = routes[lang];
      const html = output((path || 'index') + '.html');
      assert.ok(locs.includes(site + path), path);
      assert.ok(html.includes('rel="canonical" href="' + site + path + '"'), path);
      assert.ok(html.includes('data-page="' + key + '"'), path);
      const title = html.match(/<title>(.+?)<\/title>/)?.[1];
      assert.ok(title && !titles.has(title), title);
      titles.add(title);
      for (const locale of [...LOCALES, 'x-default']) {
        const dest = site + routes[locale === 'x-default' ? 'en' : locale];
        assert.ok(html.includes('hreflang="' + locale + '" href="' + dest + '"'), dest);
      }
      const library = new URL(ROUTES.library[lang], site).pathname;
      assert.ok(html.includes('href="' + library + '"'), path + ' → ' + library);
      if (key === 'library') for (const guide of GUIDE_KEYS) {
        const guidePath = new URL(ROUTES[guide][lang], site).pathname;
        assert.ok(html.includes('href="' + guidePath + '"'), path + ' → ' + guidePath);
      }
      if (GUIDE_KEYS.includes(key)) {
        const article = JSON.parse(html.match(/<script[^>]+application\/ld\+json[^>]*>(.*?)<\/script>/s)[1]);
        assert.equal(article.mainEntityOfPage, site + path);
        assert.equal(article.inLanguage, lang);
        assert.equal(html.match(/<h1\b/g)?.length, 1);
        assert.equal(html.match(/<dt>/g)?.length >= 3, true);
      }
      if (key === 'home') {
        const buttons = Array.from(html.matchAll(/data-installer="([^"]+)"/g), (m) => m[1]);
        for (const file of buttons) assert.ok(installers.has(file));
        assert.ok(buttons.length || html.includes('/releases/latest'), 'No download link');
      }
    }
  }
});
