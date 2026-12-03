/**
 * Validation for values that become part of config files, shell commands or
 * diagrams. These rules are deliberately conservative: a false warning is
 * cheaper than an injected directive or shell argument.
 */

import { containsControlCharacters, tokenize } from './tokenizer.js';

const HOST_LABEL = /^[A-Za-z0-9_](?:[A-Za-z0-9_-]{0,61}[A-Za-z0-9_])?$/;
const USER_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const ALIAS_PATTERN = /^[A-Za-z0-9_.:@%*?!\-[\]]+$/;
const IPV6_PATTERN = /^[0-9A-Fa-f:.]+(?:%[A-Za-z0-9_.-]+)?$/;
const KEY_VALUE_PATTERN = /^[A-Za-z0-9._:/@%+=,-]+$/;

export function validateHostname(value, { allowEmpty = true } = {}) {
  const host = String(value ?? '').trim();
  if (!host) return allowEmpty ? null : 'A host name is required.';
  if (containsControlCharacters(host)) return 'The host name contains a control character.';
  if (/\s/.test(host)) return 'The host name must not contain spaces. Use HostName for a single DNS name or IP address.';
  if (/[/\\"'`$;&|<>(){}]/.test(host)) return 'The host name contains characters that are not valid in a DNS name or IP address.';
  if (host.startsWith('-')) return 'The host name must not start with “-”; ssh could interpret it as an option.';

  let candidate = host;
  if (candidate.startsWith('[') && candidate.endsWith(']')) candidate = candidate.slice(1, -1);
  if (candidate.includes(':')) {
    return IPV6_PATTERN.test(candidate) && candidate.split(':').length >= 3
      ? null
      : 'This looks like an invalid IPv6 address. Use brackets only when a host:port form requires them.';
  }

  const withoutDot = candidate.endsWith('.') ? candidate.slice(0, -1) : candidate;
  if (withoutDot.length === 0 || withoutDot.length > 253) return 'The host name is empty or too long.';
  const labels = withoutDot.split('.');
  if (labels.some((label) => !HOST_LABEL.test(label))) {
    return 'The host name is not a valid DNS name. Letters, digits, dots, underscores and hyphens are allowed; use punycode for international names.';
  }
  return null;
}

export function validateUser(value, { allowEmpty = true } = {}) {
  const user = String(value ?? '').trim();
  if (!user) return allowEmpty ? null : 'A remote user name is required.';
  if (!USER_PATTERN.test(user)) return 'The user name may contain only letters, digits, dot, underscore and hyphen (1–64 characters).';
  return null;
}

export function validatePort(value, { allowEmpty = true, label = 'Port' } = {}) {
  const port = String(value ?? '').trim();
  if (!port) return allowEmpty ? null : `${label} is required.`;
  if (!/^\d{1,5}$/.test(port)) return `${label} must be a number between 1 and 65535.`;
  const number = Number(port);
  if (number < 1 || number > 65535) return `${label} must be between 1 and 65535.`;
  return null;
}

export function validateAliasPatterns(value) {
  const patterns = tokenize(value);
  if (patterns.length === 0) return 'Add at least one Host alias (the name you type after ssh).';
  for (const pattern of patterns) {
    if (!ALIAS_PATTERN.test(pattern)) {
      return `Host alias “${pattern}” contains characters that are not safe in an ssh_config Host line.`;
    }
    if (pattern.startsWith('-')) return 'A Host alias must not start with “-”.';
  }
  return null;
}

export function validateIdentityPath(value) {
  const path = String(value ?? '').trim();
  if (!path) return 'The key path is empty.';
  if (containsControlCharacters(path)) return 'The key path contains a control character.';
  if (path.length > 4096) return 'The key path is unreasonably long.';
  return null;
}

export function validateKeyValue(value, label = 'Value') {
  const text = String(value ?? '').trim();
  if (!text) return null;
  if (containsControlCharacters(text)) return `${label} contains a control character.`;
  if (text.length > 4096) return `${label} is unreasonably long.`;
  return null;
}

/**
 * Validate a ProxyJump value: [user@]host[:port][,[user@]host[:port]]…
 * Returns a short error string or null.
 */
export function validateProxyJump(value) {
  const clean = String(value ?? '').trim();
  if (!clean) return null;
  if (containsControlCharacters(clean)) return 'ProxyJump contains a control character.';
  if (/\s/.test(clean)) return 'ProxyJump must not contain spaces. Use commas between jump hosts.';
  const hops = clean.split(',');
  for (const hop of hops) {
    if (!hop) return 'ProxyJump contains an empty hop.';
    let rest = hop;
    const at = rest.lastIndexOf('@');
    if (at !== -1) {
      const user = rest.slice(0, at);
      const error = validateUser(user, { allowEmpty: true });
      if (error) return `ProxyJump user: ${error}`;
      rest = rest.slice(at + 1);
    }
    let host = rest;
    let port = '';
    if (rest.startsWith('[')) {
      const close = rest.indexOf(']');
      if (close === -1) return 'ProxyJump has an unmatched IPv6 bracket.';
      host = rest.slice(0, close + 1);
      const tail = rest.slice(close + 1);
      if (tail) {
        if (!tail.startsWith(':')) return 'ProxyJump has an invalid host:port form.';
        port = tail.slice(1);
      }
    } else if (rest.includes(':')) {
      const lastColon = rest.lastIndexOf(':');
      host = rest.slice(0, lastColon);
      port = rest.slice(lastColon + 1);
    }
    const hostError = validateHostname(host, { allowEmpty: false });
    if (hostError) return `ProxyJump host: ${hostError}`;
    if (port) {
      const portError = validatePort(port, { allowEmpty: false, label: 'ProxyJump port' });
      if (portError) return portError;
    }
  }
  return null;
}

export function validatePreferredAuthentications(value) {
  const clean = String(value ?? '').trim();
  if (!clean) return null;
  if (containsControlCharacters(clean)) return 'PreferredAuthentications contains a control character.';
  if (!/^[A-Za-z0-9_,-]+$/.test(clean)) return 'PreferredAuthentications must be a comma-separated list of method names.';
  const allowed = new Set([
    'publickey', 'password', 'keyboard-interactive', 'hostbased', 'gssapi-with-mic', 'none',
  ]);
  const unknown = clean.split(',').map((item) => item.trim()).filter((item) => item && !allowed.has(item));
  if (unknown.length > 0) return `Unknown authentication method${unknown.length === 1 ? '' : 's'}: ${unknown.join(', ')}.`;
  return null;
}

export function validateExtraKeyword(value) {
  const keyword = String(value ?? '').trim();
  if (!keyword) return 'The option name is empty.';
  if (!/^[A-Za-z][A-Za-z0-9]{0,63}$/.test(keyword)) return 'Option names must start with a letter and contain only letters and digits.';
  return null;
}

/** A bind value that is not loopback can expose a tunnel to a network. */
export function isLoopbackBind(value) {
  const bind = String(value ?? '').trim().toLowerCase();
  if (!bind) return true;
  return bind === 'localhost'
    || bind === '127.0.0.1'
    || bind === '::1'
    || bind === '[::1]'
    || /^127\./.test(bind);
}

export function isWildcardBind(value) {
  const bind = String(value ?? '').trim();
  return bind === '' || bind === '*' || bind === '0.0.0.0' || bind === '::' || bind === '[::]';
}

export function isKeyValueSafe(value) {
  return KEY_VALUE_PATTERN.test(String(value ?? ''));
}
