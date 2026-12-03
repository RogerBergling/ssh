import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

import { argvToCommand, safeFilename, shellQuote } from '../public/assets/js/ssh/shell.js';

const HOSTILE = "evil'; touch /tmp/pwn; #";
const QUOTED = "'evil'\\''; touch /tmp/pwn; #'";

test('shellQuote round-trips a hostile string through a real POSIX shell', () => {
  assert.equal(shellQuote(HOSTILE), QUOTED);
  const output = execFileSync('sh', ['-c', `printf '%s' ${QUOTED}`], { encoding: 'utf8' });
  assert.equal(output, HOSTILE);
});

test('shellQuote handles empty strings, newlines and backslashes', () => {
  assert.equal(shellQuote(''), "''");
  for (const value of ['', 'a b', "a'b", 'a\\b', 'a\nb', '$HOME', '`id`']) {
    const quoted = shellQuote(value);
    const output = execFileSync('sh', ['-c', `printf '%s' ${quoted}`], { encoding: 'utf8' });
    assert.equal(output, value);
  }
});

test('shellQuote rejects NUL bytes', () => {
  assert.throws(() => shellQuote('a\0b'), /NUL/);
});

test('argv rendering quotes every token, not a concatenated string', () => {
  assert.equal(argvToCommand('ssh', ['-o', 'ProxyCommand=a b', 'user@host']), "'ssh' '-o' 'ProxyCommand=a b' 'user@host'");
});

test('safeFilename strips path separators, traversal and unknown characters', () => {
  assert.equal(safeFilename('../../etc/passwd'), 'etc-passwd');
  assert.equal(safeFilename('ssh-host name.sh'), 'ssh-host-name.sh');
  assert.equal(safeFilename('...'), 'ssh-connection.sh');
  assert.equal(safeFilename('a/b\\c:d.sh'), 'a-b-c-d.sh');
});
