import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VIEWS, scrollFor, viewAt } from '../src/scripts/window-steps.js';

const section = { top: 900, height: 2520 };

test('the window goes through its views while the section is held, and stays on the ends outside it', () => {
  const at = (scroll) => viewAt({ top: section.top - scroll, height: section.height }, 900);
  assert.deepEqual([0, 900, 1500, 2100, 2520, 9000].map(at), ['terminal', 'terminal', 'graph', 'files', 'files', 'files']);
});

test('choosing a view scrolls to where that view is the one shown', () => {
  for (const viewport of [761, 900, 1440]) for (const view of VIEWS) {
    const scroll = scrollFor(view, section, viewport);
    assert.equal(viewAt({ top: section.top - scroll, height: section.height }, viewport), view);
  }
});
