// Check the public files a visitor or crawler actually receives.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { LOCALES, PRODUCT_KEYS, ROUTES } from '../src/i18n/routes.ts';

const site = new URL(process.env.SITE_URL || 'https://adargit.com/').href.replace(/\/?$/, '/');
const file = path => new URL('../dist/' + path, import.meta.url);
const read = path => readFileSync(file(path), 'utf8');
const schema = html => JSON.parse(html.match(/<script[^>]+application\/ld\+json[^>]*>(.*?)<\/script>/s)[1]);
const text = s => s.replace(/<[^>]*>/g, '').replaceAll('&amp;', '&').replaceAll('&#39;', "'")
  .replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').trim();

test('the homepage, product pages and repository describe the same application', () => {
  for (const lang of LOCALES) {
    const home = read((ROUTES.home[lang] || 'index') + '.html');
    const app = schema(home);
    assert.equal(app.description, text(home.match(/<p\b[^>]*data-summary[^>]*>(.*?)<\/p>/s)[1]));
    if (lang === 'en') assert.ok(read('llms.txt').includes('> ' + app.description));
    if (lang !== 'eu') {
      const readme = new URL(lang === 'en' ? '../../README.md' : '../../README.es.md', import.meta.url);
      assert.ok(readFileSync(readme, 'utf8').includes(app.description), lang);
    }
    for (const key of PRODUCT_KEYS) {
      const path = ROUTES[key][lang];
      const page = read(path + '.html');
      const data = schema(page);
      assert.equal(data['@type'], key === 'about' ? 'AboutPage' : 'WebPage');
      assert.equal(data.inLanguage, lang);
      assert.equal(data.url, site + path);
      for (const prop of ['@id', 'license', 'sameAs', 'operatingSystem', 'isAccessibleForFree', 'url']) {
        assert.deepEqual(data.about[prop], app[prop], path + ' → ' + prop);
      }
      const href = 'href="' + new URL(path, site).pathname + '"';
      assert.ok(home.match(/<footer\b.*?<\/footer>/s)[0].includes(href), path);
      const nav = page.match(/<nav class="product-nav".*?<\/nav>/s)[0];
      assert.ok(nav.includes(href + ' aria-current="page"'));
      for (const other of PRODUCT_KEYS) assert.ok(nav.includes('href="' + new URL(ROUTES[other][lang], site).pathname + '"'));
      if (key === 'about') {
        assert.equal(data.about.description, app.description);
        assert.deepEqual(data.about.author, app.author);
        assert.ok(page.includes('href="' + app.author.url + '"'));
        assert.equal(new Set(page.match(/\/commit\/[a-f0-9]{40}/g)).size, 5);
      } else if (key === 'pricing') {
        assert.deepEqual(app.offers, { '@type': 'Offer', price: '0', priceCurrency: 'EUR', url: site + path });
        assert.deepEqual(data.about.offers, app.offers);
      } else if (key === 'security') {
        assert.ok(page.includes(app.sameAs[0] + '/security/advisories/new'));
      } else {
        const links = [...page.matchAll(/<a href="([^"]+\.png)"><picture/g)];
        assert.equal(links.length, 4);
        for (const [, link] of links) assert.ok(existsSync(file(new URL(link, site).href.slice(site.length))), link);
        assert.deepEqual(data.about.featureList, [...page.matchAll(/<article\b[^>]*>\s*<h3>(.*?)<\/h3>/gs)].map(m => text(m[1])));
      }
    }
  }
});

test('each product page has matching HTML, Markdown, citations and structured answers', () => {
  for (const lang of LOCALES) {
    for (const key of PRODUCT_KEYS) {
      const path = ROUTES[key][lang];
      const page = read(path + '.html');
      const data = schema(page);
      const edition = 'markdown/' + path + '.md';
      const md = read(edition);
      assert.equal(page.match(/<h1\b/g)?.length, 1);
      assert.equal(data.name, text(page.match(/<h1>(.*?)<\/h1>/s)[1]));
      assert.ok(page.includes('type="text/markdown" href="' + site + edition + '"'));
      const intro = text(page.match(/<\/h1>\s*<p>(.*?)<\/p>/s)[1]);
      assert.ok(md.startsWith('# [' + data.name + '](' + data.url + ')\n\n' + intro), path);
      assert.ok(page.includes('datetime="' + data.dateModified + '"'));
      assert.doesNotMatch(md, /undefined|<\/?(?:span|code|i|script|div)\b/);
      for (const url of data.citation) {
        const href = url.startsWith(site) ? new URL(url).pathname : url;
        assert.ok(page.includes('href="' + href + '"') && md.includes('](' + url + ')'), path + ' → ' + url);
      }
      const rows = [...page.matchAll(/<tr><th scope="row">(.*?)<\/th>\s*<td>(.*?)<\/td>\s*<td>(.*?)<\/td>/gs)];
      assert.ok(rows.length >= 4, path);
      for (const row of rows) {
        const cells = row.slice(1).map(s => text(s.replace(/<span aria-hidden="true">.*?<\/span>/s, '')));
        const commit = row[2].match(/href="([^"]+\/commit\/[a-f0-9]+)"/);
        if (commit) cells[1] = '[' + cells[1] + '](' + commit[1] + ')';
        assert.ok(md.includes('| ' + cells.join(' | ') + ' |'), path + ' → ' + cells[0]);
      }
      const answers = [...page.matchAll(/<dt><a href="#([^"]+)">(.*?)<\/a><\/dt>\s*<dd>(.*?)<\/dd>/gs)];
      assert.equal(answers.length, 4, path);
      assert.equal(data.hasPart.length, answers.length);
      for (const [i, [, id, q, a]] of answers.entries()) {
        const question = data.hasPart[i];
        assert.equal(question.name, text(q));
        assert.equal(question.acceptedAnswer.text, text(a));
        assert.equal(question.url, data.url + '#' + id);
        assert.ok(page.includes('id="' + id + '"'));
        assert.ok(md.includes('### ' + text(q) + '\n\n' + text(a)) && md.includes('](' + question.url + ')'), path);
      }
    }
  }
});
