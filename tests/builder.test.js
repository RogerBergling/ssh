import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

import {
  buildHostBlock,
  buildHostObject,
  buildOneLiner,
  buildScript,
  buildSshInvocation,
  buildTlsProxyCommand,
  connectionFilename,
  defaultConnection,
  normalizeConnection,
} from '../public/assets/js/ssh/builder.js';
import { validateConnection } from '../public/assets/js/ssh/validation.js';

function base(overrides = {}) {
  return normalizeConnection({
    ...defaultConnection(),
    destination: { host: 'app.example.internal', port: '2222', user: 'deploy', identity: '~/.ssh/id_ed25519' },
    ...overrides,
  });
}

test('direct invocation places the destination last and explains every argument', () => {
  const invocation = buildSshInvocation(base());
  assert.equal(invocation.args.at(-1), 'deploy@app.example.internal');
  assert.deepEqual(invocation.args.slice(0, 2), ['-p', '2222']);
  assert.equal(invocation.oneLiner.startsWith("'ssh' "), true);
  assert.equal(invocation.oneLiner.includes("'-p' '2222'"), true);
  assert.ok(invocation.explanation.some((row) => row.args.includes('-i')));
  assert.ok(invocation.explanation.some((row) => row.args[0] === 'deploy@app.example.internal'));
});

test('ProxyJump is used when no jump-specific key is supplied', () => {
  const state = base({
    mode: 'jump',
    jump: { host: 'jump.example.com', port: '22', user: 'roger', identity: '' },
  });
  const invocation = buildSshInvocation(state);
  assert.ok(invocation.args.includes('-J'));
  assert.equal(invocation.args[invocation.args.indexOf('-J') + 1], 'roger@jump.example.com');
  assert.equal(invocation.oneLiner.includes('-J'), true);
});

test('a jump-specific key switches to a nested ssh ProxyCommand', () => {
  const state = base({
    mode: 'jump',
    jump: { host: 'jump.example.com', port: '2222', user: 'roger', identity: '~/.ssh/id_jump' },
  });
  const invocation = buildSshInvocation(state);
  assert.equal(invocation.args.includes('-J'), false);
  const proxy = invocation.args.find((arg) => arg.startsWith('ProxyCommand='));
  assert.ok(proxy.includes("ssh -W '%h:%p'"));
  assert.ok(proxy.includes("-p '2222'"));
  assert.ok(proxy.includes("-i '~/.ssh/id_jump'"));
});

test('TLS ProxyCommand verifies certificate and hostname by default, and warns when off', () => {
  const state = base({
    mode: 'tls',
    tls: { gatewayHost: 'ssh.edge.example.com', gatewayPort: '443', serverName: 'ssh.edge.example.com', verify: true },
  });
  const proxy = buildTlsProxyCommand(state.tls);
  assert.match(proxy, /-verify_return_error/);
  assert.match(proxy, /-verify_hostname 'ssh\.edge\.example\.com'/);
  assert.equal(validateConnection(state).counts.error, 0);

  const withCa = buildTlsProxyCommand({ ...state.tls, caFile: '/etc/ssl/private/example-ca.pem' });
  assert.match(withCa, /-CAfile '\/etc\/ssl\/private\/example-ca\.pem'/);

  const insecure = { ...state, tls: { ...state.tls, verify: false } };
  assert.equal(validateConnection(insecure).counts.error, 1);
  assert.ok(validateConnection(insecure).findings.some((finding) => finding.title.includes('verification is disabled')));
});

test('forwards become the right flags and survive quoting', () => {
  const state = base({
    forwards: [
      { id: 'a', type: 'local', bind: '127.0.0.1', port: '3389', targetHost: '192.0.2.20', targetPort: '3389' },
      { id: 'b', type: 'remote', bind: '127.0.0.1', port: '9000', targetHost: 'localhost', targetPort: '9000' },
      { id: 'c', type: 'dynamic', bind: '127.0.0.1', port: '1080', targetHost: '', targetPort: '' },
    ],
  });
  const args = buildSshInvocation(state).args;
  assert.ok(args.includes('-L'));
  assert.ok(args.includes('-R'));
  assert.ok(args.includes('-D'));
  assert.ok(args.includes('127.0.0.1:3389:192.0.2.20:3389'));
  assert.ok(args.includes('127.0.0.1:9000:localhost:9000'));
  assert.ok(args.includes('127.0.0.1:1080'));
});

test('scripts are valid POSIX shell, never embed secrets, and support reconnect loops', () => {
  const state = base({
    mode: 'jump',
    jump: { host: 'jump.example.com', port: '22', user: 'roger', identity: '' },
    forwards: [{ id: 'a', type: 'local', bind: '127.0.0.1', port: '3389', targetHost: '192.0.2.20', targetPort: '3389' }],
    options: { ...base().options, noShell: true, persistent: true },
  });
  const script = buildScript(state, { generatedAt: '2026-12-03T00:00:00Z' });
  assert.match(script, /^#!\/bin\/sh/);
  assert.match(script, /^set -eu$/m);
  assert.match(script, /^umask 077$/m);
  assert.match(script, /while :; do/);
  assert.match(script, /sleep "\$\{SSH_WORKBENCH_RETRY_SECONDS:-5\}"/);
  assert.equal(/BEGIN .*PRIVATE KEY/.test(script), false);
  assert.equal(script.includes('password='), false);
  execFileSync('sh', ['-n'], { input: script, encoding: 'utf8' });
});

test('one-liner shell syntax stays valid with apostrophes in user-controlled values', () => {
  const state = base({
    destination: { host: 'app.example.internal', port: '', user: 'deploy', identity: "~/.ssh/it's-a-key" },
    forwards: [{ id: 'x', type: 'local', bind: '127.0.0.1', port: '8080', targetHost: "target'name", targetPort: '80' }],
  });
  const command = buildOneLiner(state);
  // Validate syntax without executing ssh.
  execFileSync('sh', ['-n'], { input: `${command}\n`, encoding: 'utf8' });
  assert.ok(command.includes("'~/.ssh/it'\\''s-a-key'"));
});

test('generated Host block mirrors the command settings', () => {
  const state = base({
    alias: 'app-tunnel',
    mode: 'tls',
    tls: { gatewayHost: 'ssh.edge.example.com', gatewayPort: '443', serverName: 'ssh.edge.example.com', verify: true },
    forwards: [{ id: 'a', type: 'remote', bind: '127.0.0.1', port: '9000', targetHost: 'localhost', targetPort: '9000' }],
  });
  const host = buildHostObject(state);
  const block = buildHostBlock(state);
  assert.equal(host.aliases, 'app-tunnel');
  assert.equal(host.hostname, 'app.example.internal');
  assert.equal(host.remoteForwards[0], '127.0.0.1:9000:localhost:9000');
  assert.match(block, /^Host app-tunnel$/m);
  assert.match(block, /ProxyCommand openssl s_client/);
  assert.match(block, /RemoteForward 127\.0\.0\.1:9000 localhost:9000/);
});

test('normalisation coerces persisted booleans and filenames are safe', () => {
  const state = normalizeConnection({
    destination: { host: 'h.example.com' },
    tls: { verify: 'false' },
    options: { forwardAgent: 'true', identitiesOnly: 'false', noShell: 1 },
  });
  assert.equal(state.tls.verify, false);
  assert.equal(state.options.forwardAgent, true);
  assert.equal(state.options.identitiesOnly, false);
  assert.equal(state.options.noShell, false);
  assert.equal(connectionFilename(state), 'ssh-h.example.com.sh');
});
