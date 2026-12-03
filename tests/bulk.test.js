import test from 'node:test';
import assert from 'node:assert/strict';

import { parseSshConfig } from '../public/assets/js/ssh/parser.js';
import { renderConfig } from '../public/assets/js/ssh/renderer.js';
import { applyBulkEdit, bulkFieldGroups } from '../public/assets/js/ssh/bulk.js';

const SOURCE = `HashKnownHosts yes

Host app1
    HostName app1.example.com
    User deploy
    IdentityFile ~/.ssh/id_ed25519
    IdentitiesOnly yes

Host app2
    HostName app2.example.com
    User deploy
    IdentityFile ~/.ssh/id_ed25519
    IdentitiesOnly yes
`;

function doc() {
  return parseSshConfig(SOURCE);
}

test('add a key file to every Host block without mutating the source', () => {
  const source = doc();
  const before = JSON.stringify(source);
  const result = applyBulkEdit(source, {
    target: 'hosts',
    field: 'identities',
    operation: 'add',
    values: ['~/.ssh/id_ed25519_backup'],
  });
  assert.equal(result.ok, true);
  assert.equal(result.changedCount, 2);
  assert.deepEqual(result.affectedHosts.sort(), ['app1', 'app2']);
  assert.equal(JSON.stringify(source), before, 'source document must not mutate');
  for (const host of result.doc.hosts) {
    assert.deepEqual(host.identities, ['~/.ssh/id_ed25519', '~/.ssh/id_ed25519_backup']);
  }
  const output = renderConfig(result.doc);
  assert.equal((output.match(/IdentityFile ~\/\.ssh\/id_ed25519_backup/g) || []).length, 2);
});

test('adding the same key twice is idempotent per host', () => {
  const result = applyBulkEdit(doc(), {
    target: 'hosts',
    field: 'identities',
    operation: 'add',
    values: ['~/.ssh/id_ed25519'],
  });
  assert.equal(result.changedCount, 0);
  assert.deepEqual(result.doc.hosts[0].identities, ['~/.ssh/id_ed25519']);
});

test('remove a key from every host and replace/clear lists', () => {
  const removed = applyBulkEdit(doc(), {
    target: 'hosts',
    field: 'identities',
    operation: 'remove',
    values: ['~/.ssh/id_ed25519'],
  });
  assert.equal(removed.changedCount, 2);
  assert.deepEqual(removed.doc.hosts[0].identities, []);

  const replaced = applyBulkEdit(doc(), {
    target: 'hosts',
    field: 'identities',
    operation: 'replace',
    values: ['~/.ssh/new_a', '~/.ssh/new_b'],
  });
  assert.deepEqual(replaced.doc.hosts[1].identities, ['~/.ssh/new_a', '~/.ssh/new_b']);

  const cleared = applyBulkEdit(doc(), {
    target: 'hosts',
    field: 'identities',
    operation: 'clear',
  });
  assert.deepEqual(cleared.doc.hosts[0].identities, []);
});

test('scalar options can be set and cleared on every host', () => {
  const set = applyBulkEdit(doc(), {
    target: 'hosts',
    field: 'serverAliveInterval',
    operation: 'set',
    value: '45',
  });
  assert.equal(set.changedCount, 2);
  assert.equal(set.doc.hosts[0].serverAliveInterval, '45');
  assert.equal(set.doc.hosts[1].serverAliveInterval, '45');

  const cleared = applyBulkEdit(set.doc, {
    target: 'hosts',
    field: 'serverAliveInterval',
    operation: 'clear',
  });
  assert.equal(cleared.changedCount, 2);
  assert.equal(cleared.doc.hosts[0].serverAliveInterval, '');
});

test('forwards and custom directives can be applied to every host', () => {
  const forwarded = applyBulkEdit(doc(), {
    target: 'hosts',
    field: 'localForwards',
    operation: 'add',
    values: ['127.0.0.1:3389:192.0.2.20:3389'],
  });
  assert.deepEqual(forwarded.doc.hosts[0].localForwards, ['127.0.0.1:3389:192.0.2.20:3389']);
  assert.match(renderConfig(forwarded.doc), /LocalForward 127\.0\.0\.1:3389 192\.0\.2\.20:3389/);

  const custom = applyBulkEdit(doc(), {
    target: 'hosts',
    field: '__custom',
    keyword: 'LogLevel',
    operation: 'set',
    value: 'VERBOSE',
  });
  assert.equal(custom.changedCount, 2);
  assert.equal(custom.doc.hosts[0].extraOptions[0].keyword, 'LogLevel');
  assert.equal(custom.doc.hosts[0].extraOptions[0].value, 'VERBOSE');

  const removed = applyBulkEdit(custom.doc, {
    target: 'hosts',
    field: '__custom',
    keyword: 'LogLevel',
    operation: 'remove',
  });
  assert.equal(removed.changedCount, 2);
  assert.deepEqual(removed.doc.hosts[0].extraOptions, []);
});

test('global key files are additive and render as separate global directives', () => {
  const result = applyBulkEdit(doc(), {
    target: 'global',
    field: 'identities',
    operation: 'add',
    values: ['~/.ssh/global_ed25519', '~/.ssh/global with space'],
  });
  assert.equal(result.ok, true);
  assert.equal(result.globalChanged, true);
  const options = result.doc.global.options.filter((option) => option.keyword === 'IdentityFile');
  assert.deepEqual(options.map((option) => option.value), ['~/.ssh/global_ed25519', '~/.ssh/global with space']);
  const output = renderConfig(result.doc);
  assert.match(output, /^IdentityFile ~\/\.ssh\/global_ed25519$/m);
  assert.match(output, /^IdentityFile "~\/\.ssh\/global with space"$/m);
});

test('global scalar changes replace the existing global value', () => {
  const result = applyBulkEdit(doc(), {
    target: 'global',
    field: 'serverAliveInterval',
    operation: 'set',
    value: '60',
  });
  assert.equal(result.globalChanged, true);
  assert.deepEqual(
    result.doc.global.options.filter((option) => option.keyword === 'ServerAliveInterval').map((option) => option.value),
    ['60'],
  );
});

test('bulk validation rejects unsafe or ambiguous changes', () => {
  const invalid = applyBulkEdit(doc(), {
    target: 'hosts',
    field: 'identities',
    operation: 'add',
    values: [''],
  });
  assert.equal(invalid.ok, false);
  assert.match(invalid.errors[0], /at least one/i);

  const knownCustom = applyBulkEdit(doc(), {
    target: 'hosts',
    field: '__custom',
    keyword: 'IdentityFile',
    operation: 'set',
    value: '~/.ssh/id_ed25519',
  });
  assert.equal(knownCustom.ok, false);
  assert.match(knownCustom.errors[0], /curated option/i);

  const invalidHost = applyBulkEdit(doc(), {
    target: 'hosts',
    field: 'hostname',
    operation: 'set',
    value: 'bad host',
  });
  assert.equal(invalidHost.ok, false);

  const noHosts = applyBulkEdit(parseSshConfig(''), {
    target: 'hosts',
    field: 'identities',
    operation: 'add',
    values: ['~/.ssh/id_ed25519'],
  });
  assert.equal(noHosts.ok, false);
});

test('bulk field groups only expose supported editable options', () => {
  for (const group of bulkFieldGroups()) {
    for (const field of group.fields) {
      assert.equal(['aliases', 'comments'].includes(field), false);
    }
  }
});
