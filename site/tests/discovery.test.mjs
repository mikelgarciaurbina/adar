// Verify what crawlers receive, including the correspondence between visible answers and JSON-LD.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { EDITIONS, GUIDE_KEYS, LOCALES, PLATFORMS, ROUTES } from '../src/i18n/routes.ts';

const read = (file) => readFileSync(new URL('../dist/' + file, import.meta.url), 'utf8');
const site = new URL(process.env.SITE_URL || 'https://adargit.com/').href.replace(/\/?$/, '/');
const index = read('llms.txt');
const sitemap = read('sitemap.xml');
const html = (path) => read((path || 'index') + '.html');
const schema = (page) => JSON.parse(page.match(/<script[^>]+application\/ld\+json[^>]*>(.*?)<\/script>/s)[1]);
const plain = (s) => s.replace(/<[^>]+>/g, '').replaceAll('&amp;', '&').replaceAll('&#39;', "'").replaceAll('&quot;', '"');

test('search crawlers can reach all public pages and the text index', () => {
  const robots = read('robots.txt');
  assert.match(robots, /User-agent: \*\nAllow: \/\n/);
  assert.deepEqual(robots.match(/Disallow:.+/g), ['Disallow: ' + new URL('metrics', site).pathname]);
  assert.ok(robots.includes('Sitemap: ' + site + 'sitemap.xml'));
  assert.ok(index.startsWith('# Adar\n\n> '));
  assert.doesNotMatch(index, /undefined|<[^>]+>/);
  assert.doesNotMatch(sitemap, /\.md<|llms\.txt|\/metrics</);
  const links = Array.from(index.matchAll(/\]\((https?:\/\/[^)]+)\)/g), (m) => m[1]).filter(h => h.startsWith(site));
  assert.equal(links.length, Object.keys(ROUTES).length * LOCALES.length);
  assert.equal(new Set(links).size, links.length);
  for (const [page, routes] of Object.entries(ROUTES)) {
    for (const path of Object.values(routes)) {
      const expected = EDITIONS.includes(page) ? 'markdown/' + path + '.md' : path;
      assert.ok(links.includes(site + expected), expected);
      assert.doesNotMatch(html(path), /name="robots"[^>]*noindex/);
    }
  }
});

test('each guide has matching Markdown, structured answers and one Adar identity', () => {
  for (const lang of LOCALES) {
    const app = schema(html(ROUTES.home[lang]));
    assert.equal(app['@id'], site + '#adar');
    for (const key of GUIDE_KEYS) {
      const path = ROUTES[key][lang];
      const page = html(path);
      const article = schema(page);
      const file = 'markdown/' + path + '.md';
      const md = read(file);
      assert.equal(article.about['@id'], app['@id']);
      assert.equal(article.url, site + path);
      assert.ok(page.includes('type="text/markdown" href="' + site + file + '"'), file);
      assert.ok(md.startsWith('# [' + article.headline + '](' + site + path + ')'), file);
      assert.doesNotMatch(md, /undefined|<\/?(?:span|code|i|script|div)\b/);
      const answers = [...page.matchAll(/<dt>(.*?)<\/dt>\s*<dd>(.*?)<\/dd>/gs)];
      assert.equal(article.hasPart.length, answers.length);
      for (const [i, [, question, answer]] of answers.entries()) {
        const part = article.hasPart[i];
        assert.equal(part.name, plain(question));
        assert.equal(part.acceptedAnswer.text, plain(answer));
        assert.ok(md.includes('### ' + part.name + '\n'), path);
        assert.ok(md.replace(/[`*]/g, '').includes(part.acceptedAnswer.text.replace(/[`*]/g, '')), path);
      }
    }
  }
});

test('every platform guide points to the right localized installer selector', () => {
  const anchors = { en: 'download', es: 'descarga', eu: 'deskarga' };
  for (const os of PLATFORMS) {
    for (const lang of LOCALES) {
      const path = ROUTES[os][lang];
      const href = new URL(ROUTES.home[lang] + '?os=' + os + '#' + anchors[lang], site);
      const page = html(path);
      assert.equal(page.split('href="' + href.pathname + href.search + href.hash + '"').length - 1, 3, path);
      assert.ok(read('markdown/' + path + '.md').includes('(' + href.href + ')'));
      assert.ok(html(ROUTES.home[lang]).includes('id="' + anchors[lang] + '"'));
    }
  }
});

const comparisons = {
  githubDesktop: 'GitHub Desktop',
  sourcetree: 'Sourcetree',
  comparison: 'GitKraken Desktop',
};
const comparisonAnchors = { en: 'comparison', es: 'comparativa', eu: 'alderaketa' };
const main = (page) => page.match(/<main\b.*?<\/main>/s)[0];

test('the seven-client guide includes the full table before filtering, with matching localized links', () => {
  for (const lang of LOCALES) {
    const path = ROUTES.alternatives[lang];
    const page = main(html(path));
    const md = read('markdown/' + path + '.md');
    const rows = [...page.matchAll(/<tr data-systems="([^"]+)" data-free="(true|false)">\s*<th scope="row">\s*<strong>([^<]+)<\/strong>/g)];
    assert.deepEqual(rows.map(m => m[3]), ['Adar', 'Fork', 'GitHub Desktop', 'GitKraken Desktop', 'SmartGit', 'Sourcetree', 'Tower']);
    assert.deepEqual(rows.filter(m => m[1].includes('Linux')).map(m => m[3]), ['Adar', 'GitKraken Desktop', 'SmartGit']);
    assert.deepEqual(rows.filter(m => m[2] === 'true').map(m => m[3]), ['Adar', 'GitHub Desktop', 'Sourcetree']);
    for (const [, platforms, , client] of rows) {
      assert.ok(md.includes('## ' + client + '\n'));
      assert.ok(md.includes(platforms.split(' ').join(' · ')));
    }
    for (const [key, name] of Object.entries(comparisons)) {
      const pair = ROUTES[key][lang];
      const detail = main(html(pair));
      const text = read('markdown/' + pair + '.md');
      for (const [content, markdown, dest] of [[page, md, pair], [detail, text, path]]) {
        const link = new URL(dest, site);
        assert.ok(content.includes('href="' + link.pathname + '"'));
        assert.ok(markdown.includes('](' + link.href + ')'));
      }
      const picks = detail.match(/<div class="guide-picks.*?<\/div>\s*<\/div>/s)[0];
      const choices = [...picks.matchAll(/<h2>(.*?)<\/h2>\s*<p>(.*?)<\/p>/gs)];
      assert.equal(choices.length, 2);
      assert.ok(choices[0][1].includes('Adar') && choices[1][1].includes(name));
      for (const [, title, reason] of choices) assert.ok(text.includes(plain(title)) && text.includes(plain(reason)));
      assert.ok(detail.indexOf(picks) < detail.indexOf('<table'));
    }
  }
});

test('comparison criteria, citations and review date agree across HTML, Markdown and JSON-LD', () => {
  for (const lang of LOCALES) {
    for (const key of ['alternatives', ...Object.keys(comparisons)]) {
      const path = ROUTES[key][lang];
      const htmlPage = html(path);
      const page = main(htmlPage);
      const article = schema(htmlPage);
      const md = read('markdown/' + path + '.md');
      const anchor = comparisonAnchors[lang];
      assert.ok(page.includes('href="#' + anchor + '"') && page.includes('id="' + anchor + '"'));
      assert.ok(page.includes('<time datetime="' + article.dateModified + '">'));
      assert.equal(article.mentions.length, key === 'alternatives' ? 6 : 1);
      const sources = page.match(/<details class="guide-sources".*?<\/details>/s)[0];
      const links = [...sources.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
      assert.ok(links.length >= 5);
      assert.deepEqual(links, article.citation);
      for (const link of links) assert.ok(link.startsWith('https://') && md.includes('](' + link + ')'), link);
      const cells = [...page.matchAll(/<td>(.*?)<\/td>/gs)];
      assert.ok(cells.length >= 14);
      for (const [, cell] of cells) {
        const text = plain(cell.replace(/<span[^>]*>.*?<\/span>/s, '')).trim();
        assert.ok(text && md.includes(text), path + ' → ' + text);
      }
    }
  }
});
