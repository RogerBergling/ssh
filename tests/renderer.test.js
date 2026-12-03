import test from 'node:test';
import assert from 'node:assert/strict';

import { createEmptyDocument, createEmptyHost, parseSshConfig } from '../public/assets/js/ssh/parser.js';
import { renderConfig, renderHostBlock } from '../public/assets/js/ssh/renderer.js';
import { SAMPLES } from '../public/assets/js/data/samples.js';

test('rendering a sample round-trips its structure', () => {
  const source = SAMPLES.find((item) => item.id === 'jump-bastion').text;
  const first = parseSshConfig(source);
  const rendered = renderConfig(first);
  const second = parseSshConfig(rendered);
  assert.equal(second.hosts.length, first.hosts.length);
  assert.deepEqual(second.hosts.map((host) => host.aliases), first.hosts.map((host) => host.aliases));
  assert.deepEqual(second.hosts[1].identities, first.hosts[1].identities);
  assert.equal(second.hosts[1].proxyJump, 'jump');
  assert.match(rendered, /^Host jump$/m);
  assert.match(rendered, /^    IdentityFile ~\/\.ssh\/backup_ed25519$/m);
});

test('Host and Match section order is preserved', () => {
  const doc = parseSshConfig(`Host first
    User alice

Match host *.example.internal
    User match-user

Host second
    User bob
`);
  const output = renderConfig(doc);
  assert.ok(output.indexOf('Host first') < output.indexOf('Match host *.example.internal'));
  assert.ok(output.indexOf('Match host *.example.internal') < output.indexOf('Host second'));
  const reparsed = parseSshConfig(output);
  assert.equal(reparsed.hosts[0].order < reparsed.matchBlocks[0].order, true);
  assert.equal(reparsed.matchBlocks[0].order < reparsed.hosts[1].order, true);
});

test('renderer is deterministic and ends with one newline', () => {
  const doc = parseSshConfig(SAMPLES[0].text);
  const once = renderConfig(doc);
  const twice = renderConfig(doc);
  assert.equal(once, twice);
  assert.ok(once.endsWith('\n'));
  assert.equal(once.endsWith('\n\n'), false);
});

test('newlines in aliases and values cannot become new directives', () => {
  const doc = createEmptyDocument();
  const host = createEmptyHost('good\nHost evil');
  host.hostname = 'example.com\nHost controlled';
  host.proxyCommand = 'printf "x\nHost injected"';
  host.comments = ['note\nHost injected'];
  doc.hosts.push(host);
  const output = renderConfig(doc);
  assert.equal(output.includes('\nHost evil'), false);
  assert.equal(output.includes('\nHost controlled'), false);
  assert.equal(output.includes('\nHost injected'), false);
  assert.match(output, /^Host good Host evil$/m);
});

test('invalid extra option keywords are omitted rather than injected', () => {
  const doc = createEmptyDocument();
  const host = createEmptyHost('app');
  host.extraOptions.push({ id: 'x', keyword: 'Bad Keyword', value: 'x' });
  host.extraOptions.push({ id: 'y', keyword: 'LogLevel', value: 'VERBOSE' });
  doc.hosts.push(host);
  const output = renderConfig(doc);
  assert.equal(output.includes('Bad Keyword'), false);
  assert.match(output, /^    LogLevel VERBOSE$/m);
});

test('comments are rendered once and control characters are removed', () => {
  const doc = createEmptyDocument();
  const host = createEmptyHost('app');
  host.comments = ['line one', '\u001b[31mline two'];
  doc.hosts.push(host);
  const output = renderConfig(doc);
  assert.match(output, /^# line one$/m);
  assert.equal(output.includes('\u001b'), false);
});

test('renderHostBlock produces a copy-ready block', () => {
  const host = createEmptyHost('web');
  host.hostname = 'web.example.com';
  host.identities = ['~/.ssh/id_ed25519'];
  const block = renderHostBlock(host);
  assert.match(block, /^Host web$/m);
  assert.match(block, /HostName web\.example\.com/);
  assert.match(block, /IdentityFile ~\/\.ssh\/id_ed25519/);
});
