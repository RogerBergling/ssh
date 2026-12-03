/**
 * OpenSSH-config token handling and safe re-serialisation.
 *
 * ssh_config uses whitespace-separated tokens with double-quote grouping and
 * backslash escapes. This file is deliberately dependency-free so the parser,
 * renderer and tests can share exactly the same rules.
 */

/** Remove NUL, CR, LF and all C0/C1 control characters. */
export function sanitizeSingleLine(value) {
  return String(value ?? '')
    .replace(/\0/g, '')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

export function containsControlCharacters(value) {
  return /[\u0000-\u001f\u007f-\u009f]/.test(String(value ?? ''));
}

/** Split an ssh_config value into tokens, honouring double quotes. */
export function tokenize(value) {
  const source = String(value ?? '');
  const tokens = [];
  let current = '';
  let started = false;
  let quoted = false;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (character === '\\') {
      if (index + 1 < source.length) {
        current += source[index + 1];
        index += 1;
      } else {
        current += '\\';
      }
      started = true;
      continue;
    }
    if (character === '"') {
      quoted = !quoted;
      started = true;
      continue;
    }
    if (!quoted && /\s/.test(character)) {
      if (started) {
        tokens.push(current);
        current = '';
        started = false;
      }
      continue;
    }
    current += character;
    started = true;
  }
  if (started) tokens.push(current);
  return tokens;
}

/** Render one config value. `raw` preserves values such as ProxyCommand. */
export function formatConfigValue(value, { raw = false } = {}) {
  const clean = sanitizeSingleLine(value);
  if (!clean) return '""';
  if (raw) return clean;
  if (/[\s"'\\#]/.test(clean) || clean.startsWith('!') || clean.startsWith('^')) {
    return `"${clean.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }
  return clean;
}

/**
 * Turn a value into a safe single-line comment body. Comments are never
 * parsed by ssh, but removing control characters keeps terminals and editors
 * safe and prevents generated-script comment escapes.
 */
export function formatComment(value) {
  return sanitizeSingleLine(value).replace(/^#+\s*/, '');
}

export function isSafeKeyword(value) {
  return /^[A-Za-z][A-Za-z0-9]*$/.test(String(value ?? ''));
}

/** Split a Host line's patterns while preserving wildcard and negation syntax. */
export function splitPatterns(value) {
  return tokenize(value);
}
