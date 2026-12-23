import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { LOCALES, ROUTES, TUTORIAL_KEYS, PRODUCT_KEYS } from '../src/i18n/routes.ts';

const site = new URL(process.env.SITE_URL || 'https://adargit.com/').href.replace(/\/?$/, '/');
const file = path => new URL('../dist/' + path, import.meta.url);
const read = path => readFileSync(file(path), 'utf8');
const schemas = html => Array.from(html.matchAll(/<script[^>]+application\/ld\+json[^>]*>(.*?)<\/script>/gs), m => JSON.parse(m[1]));
const text = s => s.replace(/<[^>]*>/g, '').replaceAll('&amp;', '&').replaceAll('&lt;', '<')
  .replaceAll('&gt;', '>').replaceAll('&#39;', "'").replaceAll('&quot;', '"').trim();
const topics = [...TUTORIAL_KEYS, 'agents', 'worktrees', 'recovery'];

test('the localized guide index links each question to the actual answer, including in-page sections', () => {
  for (const lang of LOCALES) {
    const path = ROUTES.library[lang];
    const html = read(path + '.html');
    const md = read('markdown/' + path + '.md');
    const [library] = schemas(html);
    assert.equal(library['@type'], 'CollectionPage');
    assert.equal(library.url, site + path);
    const items = library.mainEntity.itemListElement;
    assert.equal(items.length, topics.length);
    assert.equal(html.match(/<h1\b/g)?.length, 1);
    assert.equal(new Set(items.map(item => item.name)).size, topics.length);
    assert.equal(new Set(items.map(item => item.url.split('#')[0])).size, topics.length);
    for (const key of topics) {
      const route = ROUTES[key][lang];
      const entry = items.find(item => item.url.split('#')[0] === site + route);
      assert.ok(entry, route);
      const target = read(route + '.html');
      const hash = new URL(entry.url).hash;
      const link = new URL(entry.url).pathname + hash;
      assert.ok(html.includes('href="' + link + '"'), link);
      assert.ok(md.includes('[' + entry.name + '](' + entry.url + ')'), link);
      assert.ok(text(target).includes(entry.name), entry.name);
      if (TUTORIAL_KEYS.includes(key)) assert.equal(hash, '');
      else assert.ok(hash && target.includes('id="' + hash.slice(1) + '"'), route);
    }
  }
});

test('each practical guide has matching examples and references in HTML and Markdown', () => {
  const summaries = new Set();
  for (const lang of LOCALES) {
    for (const key of topics) {
      const path = ROUTES[key][lang];
      const page = read(path + '.html');
      const md = read('markdown/' + path + '.md');
      const [article, crumbs] = schemas(page);
      assert.ok(page.includes('type="text/markdown" href="' + site + 'markdown/' + path + '.md"'));
      assert.ok(md.startsWith('# [' + article.headline + '](' + site + path + ')'), path);
      assert.doesNotMatch(md, /undefined|<\/?(?:span|code|i|script|div)\b/);
      assert.equal(article.inLanguage, lang);
      assert.equal(article.mainEntityOfPage, site + path);
      assert.equal(article['@type'], 'TechArticle');
      assert.ok(article.citation.length >= 2);
      for (const url of article.citation) {
        assert.ok(page.includes('href="' + url + '"') && md.includes('](' + url + ')'), path + ' → ' + url);
      }
      const panels = [...page.matchAll(/<summary><span>(.*?)<\/span><\/summary>\s*<p>(.*?)<\/p>/gs)];
      assert.equal(panels.length, 3, path);
      for (const [, heading, details] of panels) {
        assert.ok(md.includes(text(heading)), path);
        assert.ok(md.replaceAll('`', '').includes(text(details)), path + ' → ' + text(details));
      }
      assert.ok(page.includes('class="guide-meta"'), path);
      assert.equal(article.author.name, 'Adar');
      assert.ok(page.includes('datetime="' + article.dateModified + '"'));
      const blocks = [...page.matchAll(/<div class="guide-command" data-effect="(\w+)"><div><code[^>]*>(.*?)<\/code><button[^>]* data-copy="([^"]*)"[^>]*>.*?<\/button><\/div><p><strong>(.*?)<\/strong>\s*(.*?)<\/p>/gs)];
      assert.ok(blocks.length >= 2, path);
      assert.equal(blocks.length, page.match(/ data-copy="/g)?.length, path);
      for (const [, effect, command, copy, badge, detail] of blocks) {
        assert.equal(text(command), text(copy), path);
        assert.ok(effect && text(badge) && text(detail));
        assert.ok(md.includes('\n' + text(command) + '\n'), path + ' → ' + text(command));
        assert.ok(md.includes(text(detail)), path + ' → ' + text(detail));
      }
      const faqs = [...page.matchAll(/<dt><a href="#([^"]+)">(.*?)<\/a><\/dt>\s*<dd>(.*?)<\/dd>/gs)];
      assert.equal(faqs.length, article.hasPart.length, path);
      assert.ok(faqs.length >= (key === 'agents' ? 2 : 5), path);
      for (const [i, [, id, q, a]] of faqs.entries()) {
        assert.equal(article.hasPart[i].url, article.url + '#' + id);
        assert.equal(article.hasPart[i].name, text(q));
        assert.equal(article.hasPart[i].acceptedAnswer.text, text(a));
        assert.ok(md.replace(/[`*]/g, '').includes(text(a).replaceAll('*','')), path);
      }
      if (!TUTORIAL_KEYS.includes(key)) continue;
      assert.equal(article.isPartOf.url, site + ROUTES.library[lang]);
      assert.equal(crumbs.itemListElement.at(-1).item, article.url);
      assert.equal(article.headline, text(page.match(/<h1>(.*?)<\/h1>/s)[1]));
      assert.equal(article.abstract, text(page.match(/<\/h1>\s*<p>(.*?)<\/p>/s)[1]));
      assert.ok(!summaries.has(article.description) && page.includes('name="description" content="' + article.description + '"'));
      summaries.add(article.description);
      assert.ok(existsSync(file(article.image.slice(site.length))), article.image);
      assert.equal((page.match(/<h1\b/g) || []).length, 1);
      const main = page.match(/<article\b.*?<\/article>/s)[0];
      const steps = [...main.matchAll(/<li><h3>(.*?)<\/h3><p>(.*?)<\/p><\/li>/gs)];
      assert.equal(steps.length, 4, path);
      for (const [, heading, body] of steps) {
        assert.ok(md.includes('**' + text(heading) + '**'));
        assert.ok(md.replaceAll('`', '').includes(text(body)), path + ' → ' + text(body));
      }
      const practice = main.match(/<fieldset class="learn-practice".*?<\/fieldset>/s)?.[0] ?? '';
      const checks = [...practice.matchAll(/<input type="checkbox".*?<span[^>]*>(.*?)<\/span>/gs)];
      assert.equal(checks.length, key === 'cleanup' ? 4 : key === 'aiReview' ? 5 : 0, path);
      for (const [, item] of checks) assert.ok(md.includes(text(item)), path);
    }
  }
});

test('every internal guide and product page link or fragment resolves within its own language', () => {
  for (const lang of LOCALES) {
    const routes = new Map(Object.values(ROUTES).map(r => [new URL(r[lang], site).pathname, r[lang]]));
    for (const key of ['library', ...topics, ...PRODUCT_KEYS]) {
      const path = ROUTES[key][lang];
      const page = read(path + '.html');
      const body = page.match(/<main\b.*?<\/main>/s)[0];
      const ids = [...body.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
      assert.equal(new Set(ids).size, ids.length, path);
      for (const [, href] of body.matchAll(/<a\b[^>]*?href="([^"]+)"/g)) {
        const dest = new URL(href, site + path);
        if (dest.origin !== new URL(site).origin || dest.pathname.endsWith('.png')) continue;
        if (dest.href === site + 'adar-lab.bundle') {
          assert.ok(existsSync(file('adar-lab.bundle')));
          assert.ok(read('markdown/' + path + '.md').includes(dest.href));
          continue;
        }
        if (PRODUCT_KEYS.includes(key) && dest.href === site + 'markdown/' + path + '.md') {
          assert.ok(existsSync(file('markdown/' + path + '.md')));
          continue;
        }
        const target = routes.get(dest.pathname);
        assert.notEqual(target, undefined, path + ' → ' + href);
        if (dest.hash) assert.ok(read((target || 'index') + '.html').includes('id="' + dest.hash.slice(1) + '"'), path + ' → ' + href);
      }
    }
  }
});
