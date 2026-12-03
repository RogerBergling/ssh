import test from 'node:test';
import assert from 'node:assert/strict';

import {
  isLoopbackBind,
  isWildcardBind,
  validateAliasPatterns,
  validateHostname,
  validatePort,
  validatePreferredAuthentications,
  validateProxyJump,
  validateUser,
} from '../public/assets/js/ssh/names.js';

test('hostnames and IP addresses are accepted; option injection is rejected', () => {
  for (const value of ['example.com', 'app.example.internal', '192.0.2.10', '[2001:db8::1]', '2001:db8::1']) {
    assert.equal(validateHostname(value), null, value);
  }
  for (const value of ['', 'bad host', '-oProxyCommand=evil', 'host;touch', 'host/../../x', 'host\nnext', '12:34', 'a'.repeat(300)]) {
    assert.notEqual(validateHostname(value, { allowEmpty: false }), null, value);
  }
});

test('users, ports and aliases validate conservatively', () => {
  assert.equal(validateUser('deploy_user'), null);
  assert.notEqual(validateUser('deploy;rm'), null);
  assert.equal(validatePort('22'), null);
  assert.equal(validatePort('65535'), null);
  assert.notEqual(validatePort('0'), null);
  assert.notEqual(validatePort('65536'), null);
  assert.notEqual(validatePort('abc'), null);
  assert.equal(validateAliasPatterns('web1 *.example.internal !db'), null);
  assert.notEqual(validateAliasPatterns('web;evil'), null);
  assert.notEqual(validateAliasPatterns('-oProxyCommand=x'), null);
});

test('ProxyJump accepts chains and validates each hop', () => {
  assert.equal(validateProxyJump('jump'), null);
  assert.equal(validateProxyJump('roger@jump:2222,deploy@[2001:db8::1]:22'), null);
  assert.notEqual(validateProxyJump('jump,,other'), null);
  assert.notEqual(validateProxyJump('jump bad'), null);
  assert.notEqual(validateProxyJump('jump:notaport'), null);
});

test('authentication method lists reject unknown values', () => {
  assert.equal(validatePreferredAuthentications('publickey,keyboard-interactive'), null);
  assert.notEqual(validatePreferredAuthentications('publickey,carrier-pigeon'), null);
  assert.notEqual(validatePreferredAuthentications('publickey;rm'), null);
});

test('bind helpers distinguish loopback and wildcard', () => {
  assert.equal(isLoopbackBind('127.0.0.1'), true);
  assert.equal(isLoopbackBind('::1'), true);
  assert.equal(isLoopbackBind('0.0.0.0'), false);
  assert.equal(isWildcardBind('0.0.0.0'), true);
  assert.equal(isWildcardBind('*'), true);
  assert.equal(isWildcardBind('127.0.0.1'), false);
});
