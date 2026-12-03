import test from 'node:test';
import assert from 'node:assert/strict';

import { diffLines, renderDiff } from '../public/assets/js/ssh/diff.js';

test('identical text reports no differences', () => {
  const diff = diffLines('Host a\n    User x\n', 'Host a\n    User x\n');
  assert.equal(diff.added, 0);
  assert.equal(diff.removed, 0);
  assert.equal(diff.unchanged, 2);
});

test('added and removed lines are counted and aligned', () => {
  const diff = diffLines('Host a\n    User x\n', 'Host a\n    User y\n    Port 2222\n');
  assert.equal(diff.added, 2);
  assert.equal(diff.removed, 1);
  assert.equal(diff.rows.some((row) => row.type === 'del' && row.text.includes('User x')), true);
  assert.equal(diff.rows.some((row) => row.type === 'add' && row.text.includes('User y')), true);
});

test('diff rendering escapes hostile config text', () => {
  const html = renderDiff('Host a\n    ProxyCommand <script>alert(1)</script>\n', 'Host a\n', { oldLabel: 'Old <x>', newLabel: 'New' });
  assert.equal(html.includes('<script>'), false);
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('Old &lt;x&gt;'));
});
