import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOCALES, TUTORIAL_KEYS } from '../src/i18n/routes.ts';
import { onRequest } from '../functions/metrics.js';
import { referrerSource } from '../src/lib/metrics.js';

const site = 'https://adargit.com';
function send(metric, headers = {}, method = 'POST', host = site) {
  const request = new Request(host + '/metrics', {
    method, headers: { Origin: site, 'X-Adar-Metric': metric, ...headers },
  });
  const points = [];
  const env = { SITE_METRICS: { writeDataPoint(point) { points.push(point); } } };
  const response = onRequest({ request, env });
  assert.equal(response.headers.has('Set-Cookie'), false);
  return [response.status, points];
}

test('referrers reduce to a fixed source, even with sensitive paths or misleading hosts', () => {
  assert.equal(referrerSource(null, site), 'direct');
  assert.equal(referrerSource(new URL(site + '/es'), site), 'internal');
  assert.equal(referrerSource(new URL('https://www.google.es/search?q=private'), site), 'google');
  assert.equal(referrerSource(new URL('https://www.libhunt.com/r/test'), site), 'libhunt');
  assert.equal(referrerSource(new URL('https://github.com.invalid/secret'), site), 'other');
});

test('AI referrals record only the service name, never a conversation path or query', () => {
  for (const [host, source] of [
    ['chatgpt.com', 'chatgpt'], ['claude.ai', 'claude'], ['www.perplexity.ai', 'perplexity'],
    ['gemini.google.com', 'gemini'], ['copilot.microsoft.com', 'copilot'],
  ]) {
    const referrer = new URL('https://' + host + '/chat/private?question=private');
    assert.equal(referrerSource(referrer, site), source);
    const [status, [point]] = send('view,linux,eu,' + source + ',-', { Referer: referrer.href });
    assert.equal(status, 204);
    assert.deepEqual(point.blobs, ['view', 'linux', 'eu', source, '-', '-']);
    assert.equal(referrerSource(new URL('https://' + host + '.example.org'), site), 'other');
  }
});

test('one normalized point for each view, call to action and installer click', () => {
  for (const [file, system] of Object.entries({ dmg: 'macos', zip: 'macos', exe: 'windows', deb: 'linux', appimage: 'linux' })) {
    const data = ['download', 'githubDesktop', 'es', 'libhunt', file];
    assert.deepEqual(send(data.join(','), { Referer: site + '/?secret', Cookie: 'private=ignored' }),
      [204, [{ indexes: ['githubDesktop'], blobs: [...data, system] }]]);
  }
  assert.equal(send('view,sourcetree,eu,internal,-')[1].length, 1);
  assert.equal(send('cta,freeGit,en,direct,-')[1].length, 1);
  assert.deepEqual(send('download,alternatives,eu,chatgpt,appimage')[1][0].blobs,
    ['download', 'alternatives', 'eu', 'chatgpt', 'appimage', 'linux']);
});

test('rejects unknown values, other origins and mismatched metrics', () => {
  for (const input of ['view,home,en,example.com,-', 'view,home,en,direct,exe', 'download,freeGit,es,bing,-',
    'view,constructor,eu,bing,-', 'other,home,eu,google,-', 'view,home,fr,bing,-', 'view,home,en,direct,-,extra']) {
    assert.deepEqual(send(input), [400, []]);
  }
  const input = 'view,home,en,google,-';
  assert.deepEqual(send(input, { Origin: 'https://example.org' }), [403, []]);
  assert.deepEqual(send(input, { 'Sec-Fetch-Site': 'cross-site' }), [403, []]);
  assert.deepEqual(send(input, {}, 'GET'), [405, []]);
  assert.deepEqual(send(input, {}, 'POST', 'https://preview.pages.dev'), [403, []]);
  for (const signal of ['DNT', 'Sec-GPC']) assert.deepEqual(send(input, { [signal]: '1' }), [204, []]);
});

test('the guide index and tutorial routes accept the existing privacy-preserving metrics', () => {
  for (const page of ['library', ...TUTORIAL_KEYS]) {
    for (const lang of LOCALES) {
      const [status, [point]] = send('download,' + page + ',' + lang + ',chatgpt,dmg');
      assert.equal(status, 204);
      assert.deepEqual(point.blobs, ['download', page, lang, 'chatgpt', 'dmg', 'macos']);
    }
  }
});

test('guide events only accept applicable routes and never carry free text or installer IDs', () => {
  for (const [event, page] of [['scroll75','worktrees'], ['command_copy','agents'], ['demo','history'], ['exercise','undo']]) {
    const data = [event, page, 'es', 'direct', '-'];
    const metric = data.join(',');
    assert.deepEqual(send(metric), [204, [{ indexes: [page], blobs: [...data, '-'] }]]);
    assert.deepEqual(send(metric, { 'Sec-GPC': '1' }), [204, []]);
    assert.deepEqual(send(metric, { 'DNT': '1' }), [204, []]);
    for (const value of ['dmg', 'private', 'query,private']) {
      assert.deepEqual(send(metric.slice(0, -1) + value), [400, []]);
    }
    assert.deepEqual(send(metric.replace(page, 'home')), [400, []]);
  }
  assert.deepEqual(send('view,terminal,en,google,-'), [400, []]);
  assert.deepEqual(send('exercise,inbox,en,google,-'), [400, []]);
  assert.deepEqual(send('demo,recovery,en,google,-'), [400, []]);
});
