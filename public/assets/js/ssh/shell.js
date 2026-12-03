/**
 * POSIX shell helpers for generated one-liners and .sh files.
 *
 * Every value that reaches a shell is quoted with shellQuote(). Arguments are
 * passed to ssh as argv, never concatenated into a command string. User input
 * is also validated before generation, but quoting is the last line of defence.
 */

import { containsControlCharacters, sanitizeSingleLine } from './tokenizer.js';

/** Quote a value for POSIX sh. Throws on NUL, which cannot be an argv byte. */
export function shellQuote(value) {
  const text = String(value ?? '');
  if (text.includes('\0')) throw new Error('NUL bytes are not valid in shell arguments.');
  if (text === '') return "''";
  return `'${text.replace(/'/g, `'\\''`)}'`;
}

/** A conservative filename for a downloaded artifact. */
export function safeFilename(value, fallback = 'ssh-connection.sh') {
  const base = String(value || '')
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/\.{2,}/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '')
    .slice(0, 72);
  if (!base || base === '.' || base === '..') return fallback;
  return base;
}

/** Create a comment line that cannot break out of its line. */
export function commentLine(value) {
  const clean = sanitizeSingleLine(value);
  return clean ? `# ${clean}` : '#';
}

/** Reject values that must never silently reach generated output. */
export function assertSingleLine(value, label = 'value') {
  if (containsControlCharacters(value)) {
    throw new Error(`${label} contains a newline or control character.`);
  }
}

/** Render an argv array as one shell command. */
export function argvToCommand(command, args) {
  return [command, ...args].map(shellQuote).join(' ');
}

/** Render an argv array as a readable shell command with continuations. */
export function argvToScriptLines(command, args, indent = '') {
  if (args.length === 0) return `${indent}${shellQuote(command)}`;
  return [
    `${indent}${shellQuote(command)} \\`,
    ...args.map((arg, index) => `${indent}  ${shellQuote(arg)}${index === args.length - 1 ? '' : ' \\'}`),
  ].join('\n');
}
