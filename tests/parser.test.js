import test from 'node:test';
import assert from 'node:assert/strict';

import { containsPrivateKeyMaterial, createEmptyDocument, parseSshConfig } from '../public/assets/js/ssh/parser.js';
import { renderConfig } from '../public/assets/js/ssh/renderer.js';
import { SAMPLES } from '../public/assets/js/data/samples.js';

const SAMPLE = SAMPLES.find((item) => item.id === 'jump-bastion').text;

test('parse a realistic config into structured hosts and globals', () => {
  const doc = parseSshConfig(SAMPLE);
  assert.equal(doc.hosts.length, 2);
  assert.equal(doc.global.options.find((option) => option.keyword === 'HashKnownHosts').value, 'yes');

  const sslh = doc.hosts[1];
  assert.equal(sslh.aliases, 'sslh');
  assert.equal(sslh.hostname, 'sslh.example.internal');
  assert.equal(sslh.user, 'roger');
  assert.equal(sslh.port, '22');
  assert.equal(sslh.proxyJump, 'jump');
  assert.equal(sslh.identities.length, 4);
  assert.equal(sslh.identities[0], '~/.ssh/backup_ed25519');
  assert.equal(sslh.identitiesOnly, 'yes');
  assert.equal(sslh.forwardAgent, 'no');
  assert.deepEqual(sslh.localForwards || [], []);
});

test('forwards and unknown directives are preserved', () => {
  const text = `Host tunnel
    HostName lab.example.internal
    LocalForward 127.0.0.1:3389:192.0.2.20:3389
    RemoteForward 127.0.0.1:9000:localhost:9000
    DynamicForward 127.0.0.1:1080
    CertificateFile ~/.ssh/id_ed25519-cert.pub
    LogLevel VERBOSE
`;
  const doc = parseSshConfig(text);
  const host = doc.hosts[0];
  assert.deepEqual(host.localForwards, ['127.0.0.1:3389:192.0.2.20:3389']);
  assert.deepEqual(host.remoteForwards, ['127.0.0.1:9000:localhost:9000']);
  assert.deepEqual(host.dynamicForwards, ['127.0.0.1:1080']);
  assert.equal(host.extraOptions.length, 2);
  assert.equal(host.extraOptions[0].keyword, 'CertificateFile');
});

test('global list and forward directives are normalised', () => {
  const doc = parseSshConfig(`IdentityFile ~/.ssh/a "~/.ssh/key with space"
LocalForward 127.0.0.1:3389 192.0.2.20:3389
RemoteForward 127.0.0.1:9000:localhost:9000
`);
  assert.deepEqual(
    doc.global.options.filter((option) => option.keyword === 'IdentityFile').map((option) => option.value),
    ['~/.ssh/a', '~/.ssh/key with space'],
  );
  assert.deepEqual(
    doc.global.options.filter((option) => option.keyword === 'LocalForward').map((option) => option.value),
    ['127.0.0.1:3389:192.0.2.20:3389'],
  );
  const output = renderConfig(doc);
  assert.match(output, /^IdentityFile "~\/\.ssh\/key with space"$/m);
  assert.match(output, /^LocalForward 127\.0\.0\.1:3389 192\.0\.2\.20:3389$/m);
});

test('keyword=value syntax is accepted and normalised', () => {
  const doc = parseSshConfig(`HashKnownHosts=yes
Host=eqhost
    HostName=eq.example.com
    User = deploy
    ProxyCommand=printf 'x=y'
`);
  assert.equal(doc.global.options[0].keyword, 'HashKnownHosts');
  assert.equal(doc.global.options[0].value, 'yes');
  assert.equal(doc.hosts[0].aliases, 'eqhost');
  assert.equal(doc.hosts[0].hostname, 'eq.example.com');
  assert.equal(doc.hosts[0].user, 'deploy');
  assert.equal(doc.hosts[0].proxyCommand, "printf 'x=y'");
});

test('modern two-argument forward syntax is normalised to the internal form', () => {
  const doc = parseSshConfig(`Host modern
    LocalForward 127.0.0.1:3389 192.0.2.20:3389
    RemoteForward 127.0.0.1:9000 localhost:9000
    DynamicForward 127.0.0.1:1080
`);
  const host = doc.hosts[0];
  assert.deepEqual(host.localForwards, ['127.0.0.1:3389:192.0.2.20:3389']);
  assert.deepEqual(host.remoteForwards, ['127.0.0.1:9000:localhost:9000']);
  assert.deepEqual(host.dynamicForwards, ['127.0.0.1:1080']);
});

test('Match blocks are preserved raw, including comments inside them', () => {
  const text = `Host web
    User deploy

Match host *.example.internal
    # internal only
    IdentityFile ~/.ssh/internal
    ProxyJump jump

Host after
    User ops
`;
  const doc = parseSshConfig(text);
  assert.equal(doc.hosts.length, 2);
  assert.equal(doc.matchBlocks.length, 1);
  assert.equal(doc.matchBlocks[0].header, 'Match host *.example.internal');
  assert.ok(doc.matchBlocks[0].rawLines.includes('    # internal only'));
  assert.ok(doc.matchBlocks[0].rawLines.includes('    ProxyJump jump'));
});

test('duplicate scalar options warn and the first value wins', () => {
  const doc = parseSshConfig(`Host duplicate
    User first
    User second
`);
  assert.equal(doc.hosts[0].user, 'first');
  assert.ok(doc.warnings.some((warning) => warning.message.includes('User appears more than once')));
});

test('private key material is treated as an error, never as a key path', () => {
  const text = `Host bad
    User roger
# -----BEGIN OPENSSH PRIVATE KEY-----
# not a real key, but the marker must be detected
`;
  assert.equal(containsPrivateKeyMaterial(text), true);
  const doc = parseSshConfig(text);
  assert.ok(doc.warnings.some((warning) => warning.severity === 'error' && warning.message.includes('Private key material')));
  assert.equal(containsPrivateKeyMaterial('IdentityFile ~/.ssh/id_ed25519'), false);
});

test('a hostile value cannot add a new Host line during parsing', () => {
  const doc = parseSshConfig(`Host good
    HostName example.com
    ProxyCommand printf 'x\\nHost evil'
`);
  assert.equal(doc.hosts.length, 1);
  assert.equal(doc.hosts[0].proxyCommand, "printf 'x\\nHost evil'");
});

test('empty documents and BOM/CRLF input are handled', () => {
  const empty = parseSshConfig('');
  assert.deepEqual(empty.hosts, []);
  assert.deepEqual(empty.global.options, []);
  const parsed = parseSshConfig('\uFEFFHost crlf\r\n    User roger\r\n');
  assert.equal(parsed.hosts[0].user, 'roger');
  assert.deepEqual(createEmptyDocument().hosts, []);
});
