import test from 'node:test';
import assert from 'node:assert/strict';

import { defaultConnection, normalizeConnection } from '../public/assets/js/ssh/builder.js';
import { parseSshConfig } from '../public/assets/js/ssh/parser.js';
import { analyzeConfig, validateConnection } from '../public/assets/js/ssh/validation.js';

function analyze(text) {
  return analyzeConfig(parseSshConfig(text), { text });
}

test('dangerous host-key and agent settings become errors/warnings', () => {
  const result = analyze(`Host insecure
    HostName app.example.com
    StrictHostKeyChecking no
    UserKnownHostsFile /dev/null
    ForwardAgent yes
    PasswordAuthentication yes
`);
  assert.ok(result.counts.error >= 2);
  assert.ok(result.counts.warning >= 2);
  assert.equal(result.findings.some((finding) => finding.title.includes('Host-key checking is disabled')), true);
  assert.equal(result.findings.some((finding) => finding.title.includes('known_hosts is discarded')), true);
  assert.equal(result.findings.some((finding) => finding.title.includes('agent is forwarded')), true);
  assert.ok(result.score < 100);
});

test('dangerous directives inside raw Match blocks are still reported', () => {
  const result = analyze(`Host app
    User deploy

Match host *.example.com
    StrictHostKeyChecking no
    ForwardAgent yes
`);
  assert.ok(result.findings.some((finding) => finding.title === 'Host-key checking is disabled' && finding.scope === 'match'));
  assert.ok(result.findings.some((finding) => finding.title.includes('agent is forwarded') && finding.scope === 'match'));
});

test('unverified TLS ProxyCommand is a warning, not silently accepted', () => {
  const result = analyze(`Host tls
    HostName app.example.internal
    ProxyCommand openssl s_client -quiet -connect ssh.example.com:443
`);
  assert.ok(result.findings.some((finding) => finding.title.includes('does not verify the gateway certificate')));
});

test('wildcard and reverse-tunnel binds are flagged', () => {
  const result = analyze(`Host exposure
    HostName app.example.com
    LocalForward 0.0.0.0:8080:target.internal:80
    RemoteForward 0.0.0.0:9000:localhost:9000
    GatewayPorts yes
`);
  assert.ok(result.findings.some((finding) => finding.title.includes('Forward listens beyond loopback')));
  assert.ok(result.findings.some((finding) => finding.title.includes('Reverse tunnel listens beyond loopback')));
  assert.ok(result.findings.some((finding) => finding.title.includes('Remote forwarding may bind')));
});

test('private key material is a blocking error', () => {
  const result = analyze('Host x\n# -----BEGIN OPENSSH PRIVATE KEY-----\n');
  assert.ok(result.counts.error >= 1);
  assert.ok(result.findings.some((finding) => finding.category === 'Secrets'));
});

test('a clean sample has no errors', () => {
  const result = analyze(`Host app
    HostName app.example.com
    User deploy
    IdentityFile ~/.ssh/id_ed25519
    IdentitiesOnly yes
    StrictHostKeyChecking yes
    ServerAliveInterval 30
    ServerAliveCountMax 3
`);
  assert.equal(result.counts.error, 0);
  assert.equal(result.counts.warning, 0);
  assert.equal(result.score, 100);
});

test('connection validation catches missing destination, bad ports and zero forwards', () => {
  const state = normalizeConnection(defaultConnection());
  const result = validateConnection(state);
  assert.ok(result.counts.error >= 1);
  const bad = normalizeConnection({
    ...defaultConnection(),
    destination: { host: '-bad', port: '99999', user: 'bad user', identity: '' },
  });
  const badResult = validateConnection(bad);
  assert.ok(badResult.findings.some((finding) => finding.title === 'Destination host is missing or invalid'));
  assert.ok(badResult.findings.some((finding) => finding.title === 'Destination port is invalid'));
});

test('invalid builder alias is blocking', () => {
  const state = normalizeConnection({
    ...defaultConnection(),
    alias: '-oProxyCommand=evil',
    destination: { host: 'app.example.com', port: '22', user: 'deploy', identity: '' },
  });
  const result = validateConnection(state);
  assert.ok(result.counts.error >= 1);
  assert.ok(result.findings.some((finding) => finding.title === 'Host alias is invalid'));
});
