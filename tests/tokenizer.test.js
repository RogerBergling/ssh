import test from 'node:test';
import assert from 'node:assert/strict';

import {
  containsControlCharacters,
  formatComment,
  formatConfigValue,
  isSafeKeyword,
  sanitizeSingleLine,
  splitPatterns,
  tokenize,
} from '../public/assets/js/ssh/tokenizer.js';

test('tokenize honours double quotes and backslash escapes', () => {
  assert.deepEqual(tokenize('a "b c" d\\ e'), ['a', 'b c', 'd e']);
  assert.deepEqual(tokenize('"quoted"'), ['quoted']);
  assert.deepEqual(tokenize('""'), ['']);
  assert.deepEqual(tokenize('a "" b'), ['a', '', 'b']);
  assert.deepEqual(splitPatterns('web1 web2 *.example.internal'), ['web1', 'web2', '*.example.internal']);
});

test('formatConfigValue quotes whitespace, quotes, backslashes and hash once', () => {
  assert.equal(formatConfigValue('simple'), 'simple');
  assert.equal(formatConfigValue('with space'), '"with space"');
  assert.equal(formatConfigValue('a"b'), '"a\\"b"');
  assert.equal(formatConfigValue('a\\b'), '"a\\\\b"');
  assert.equal(formatConfigValue('a#b'), '"a#b"');
  assert.equal(formatConfigValue('  simple  '), 'simple');
  assert.equal(formatConfigValue('raw value', { raw: true }), 'raw value');
});

test('single-line sanitisation blocks directive injection', () => {
  const hostile = 'safe\nHost evil\r\0value\u001b[31m';
  const clean = sanitizeSingleLine(hostile);
  assert.equal(containsControlCharacters(clean), false);
  assert.equal(clean.includes('\n'), false);
  assert.equal(clean.includes('\r'), false);
  assert.equal(clean.includes('\0'), false);
  assert.equal(clean, 'safe Host evil value [31m');
});

test('bidi and zero-width formatting characters are removed', () => {
  assert.equal(sanitizeSingleLine('safe\u202eevil\u200btext'), 'safeeviltext');
});

test('comments, keywords and patterns reject dangerous shapes', () => {
  assert.equal(formatComment('# hello\nworld'), 'hello world');
  assert.equal(formatComment('\u001b]0;title'), ']0;title');
  assert.equal(isSafeKeyword('HostName'), true);
  assert.equal(isSafeKeyword('Proxy Command'), false);
  assert.equal(isSafeKeyword('-oProxyCommand'), false);
});
