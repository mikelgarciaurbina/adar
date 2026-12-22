import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const css = readFileSync(new URL('../../src/renderer/src/styles/theme.css', import.meta.url), 'utf8');
const value = (name) => css.match(new RegExp(`${name}: ([^;]+);`))[1];

for (const [file, id] of [['design', 'app'], ['es/diseno', 'app'], ['eu/diseinua', 'aplikazioa']]) {
  test(`${file} documents the app's interface with the app's own values`, () => {
    const html = readFileSync(new URL(`../dist/${file}.html`, import.meta.url), 'utf8');
    assert.match(html, new RegExp(`<section class="ds-sec" id="${id}"`));
    const chapter = html.slice(html.indexOf(`<section class="ds-sec" id="${id}"`)).split('</section>')[0];
    for (const name of ['--radius-xs', '--radius-sm', '--radius', '--radius-lg', '--fs-xs', '--fs-lg']) assert.ok(chapter.includes(`${name}<br>${value(name)}`), name);
    assert.equal(chapter.match(/class="appui"/g).length, 2);
    assert.ok(chapter.includes(`--app-chrome:${value('--chrome')}`));
    assert.doesNotMatch(chapter, /undefined/);
  });
}
