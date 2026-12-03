import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildForwardSpec,
  parseForwardConfigValue,
  parseForwardSpec,
  renderForwardConfigValue,
} from '../public/assets/js/ssh/forwards.js';

test('local and remote forward specs parse with and without a bind address', () => {
  assert.deepEqual(parseForwardSpec('127.0.0.1:3389:192.0.2.20:3389'), {
    ok: true,
    value: { type: 'local', bind: '127.0.0.1', port: '3389', targetHost: '192.0.2.20', targetPort: '3389' },
  });
  assert.deepEqual(parseForwardSpec('3389:target.internal:3389', 'remote'), {
    ok: true,
    value: { type: 'remote', bind: '', port: '3389', targetHost: 'target.internal', targetPort: '3389' },
  });
});

test('IPv6 forward specs require and preserve brackets', () => {
  const parsed = parseForwardSpec('[::1]:8080:[2001:db8::1]:80');
  assert.equal(parsed.ok, true);
  assert.equal(parsed.value.bind, '[::1]');
  assert.equal(parsed.value.targetHost, '2001:db8::1');
  assert.equal(buildForwardSpec(parsed.value), '[::1]:8080:[2001:db8::1]:80');
});

test('dynamic forwards accept one or two segments', () => {
  assert.equal(parseForwardSpec('1080', 'dynamic').value.port, '1080');
  assert.equal(parseForwardSpec('127.0.0.1:1080', 'dynamic').value.bind, '127.0.0.1');
  assert.equal(parseForwardSpec('0.0.0.0:1080', 'dynamic').ok, true);
});

test('invalid forward specs are rejected with a useful reason', () => {
  for (const spec of ['', 'a:b', '0:host:80', '8080:target:99999', '8080:bad host:80', '1:2:3:4:5']) {
    const parsed = parseForwardSpec(spec);
    assert.equal(parsed.ok, false, spec);
    assert.ok(parsed.error.length > 0);
  }
});

test('config syntax accepts the modern two-argument form and renders it back', () => {
  assert.deepEqual(
    parseForwardConfigValue('127.0.0.1:3389 192.0.2.20:3389', 'local'),
    ['127.0.0.1:3389:192.0.2.20:3389'],
  );
  assert.deepEqual(
    parseForwardConfigValue('127.0.0.1:9000 localhost:9000', 'remote'),
    ['127.0.0.1:9000:localhost:9000'],
  );
  assert.deepEqual(
    parseForwardConfigValue('127.0.0.1:3389:192.0.2.20:3389', 'local'),
    ['127.0.0.1:3389:192.0.2.20:3389'],
  );
  assert.equal(renderForwardConfigValue('127.0.0.1:3389:192.0.2.20:3389', 'local'), '127.0.0.1:3389 192.0.2.20:3389');
  assert.equal(renderForwardConfigValue('[::1]:8080:[2001:db8::1]:80', 'local'), '[::1]:8080 [2001:db8::1]:80');
  assert.equal(renderForwardConfigValue('127.0.0.1:1080', 'dynamic'), '127.0.0.1:1080');
});

test('legacy Unix-socket forwards render as two arguments', () => {
  assert.equal(renderForwardConfigValue('/tmp/local.sock:/tmp/remote.sock', 'local'), '/tmp/local.sock /tmp/remote.sock');
  assert.equal(renderForwardConfigValue('/tmp/local.sock:target.internal:80', 'local'), '/tmp/local.sock target.internal:80');
  assert.equal(renderForwardConfigValue('/tmp/local.sock target.internal:80', 'local'), '/tmp/local.sock target.internal:80');
});

test('remote SOCKS forwarding is accepted as a one-argument RemoteForward', () => {
  const parsed = parseForwardSpec('127.0.0.1:1080', 'remote');
  assert.equal(parsed.ok, true);
  assert.equal(parsed.value.socks, true);
  assert.equal(renderForwardConfigValue('127.0.0.1:1080', 'remote'), '127.0.0.1:1080');
});
