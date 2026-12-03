import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('index.html has no inline scripts or external assets', () => {
  const html = read('public/index.html');
  const scripts = [...html.matchAll(/<script\b([^>]*)>/gi)].map((match) => match[1]);
  for (const attributes of scripts) {
    assert.match(attributes, /\bsrc="\//, 'every script must be a local external file');
    assert.equal(/\b(?:on\w+)=/i.test(attributes), false);
  }
  assert.equal(/<script\b[^>]*>[^<]/i.test(html), false, 'no inline script bodies');
  assert.equal(/<(?:link|script)[^>]+(?:href|src)="https?:\/\//i.test(html), false);
  assert.equal(/\bon(?:click|submit|input|change|load|error)=/i.test(html), false);
});

test('static server defines the expected security headers', () => {
  const start = read('start.py');
  for (const marker of [
    'Content-Security-Policy',
    "script-src 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    'Referrer-Policy',
    'X-Content-Type-Options',
    'Cross-Origin-Opener-Policy',
    'Cross-Origin-Resource-Policy',
    'def list_directory',
    'server_version = "SSHWorkbench"',
    'sys_version = ""',
    'isprintable',
  ]) {
    assert.ok(start.includes(marker), `start.py missing ${marker}`);
  }
});

test('Compose and Dockerfile keep the runtime hardened', () => {
  const compose = read('compose.yaml');
  const dockerfile = read('Dockerfile');
  assert.match(compose, /read_only:\s*true/);
  assert.match(compose, /no-new-privileges:true/);
  assert.match(compose, /cap_drop:/);
  assert.match(compose, /"127\.0\.0\.1:8006:8080"/);
  assert.equal(/^\s*-\s*\/var\/run\/docker\.sock/m.test(compose), false);
  assert.equal(/^\s*watchtower:/m.test(compose), false);
  assert.match(dockerfile, /^USER\s+10001:10001$/m);
  assert.match(dockerfile, /HEALTHCHECK/);
});

test('browser code never uses eval or inline event declarations', () => {
  const files = [
    'public/assets/js/app.js',
    'public/assets/js/ui.js',
    'public/assets/js/pages/config.js',
    'public/assets/js/pages/connect.js',
    'public/assets/js/ssh/parser.js',
    'public/assets/js/ssh/builder.js',
    'public/assets/js/ssh/diagram.js',
  ];
  for (const file of files) {
    const source = read(file);
    assert.equal(/\beval\s*\(/.test(source), false, `${file} uses eval`);
    assert.equal(/new\s+Function\s*\(/.test(source), false, `${file} uses Function constructor`);
    assert.equal(/document\.write\s*\(/.test(source), false, `${file} uses document.write`);
  }
});
