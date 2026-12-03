/** Parsing, validation and rendering for -L, -R and -D forwarding specs. */

import { containsControlCharacters, sanitizeSingleLine, tokenize } from './tokenizer.js';
import { validateHostname, validatePort } from './names.js';

function splitSpec(spec) {
  const parts = [];
  let current = '';
  let bracketed = false;
  for (const character of String(spec ?? '')) {
    if (character === '[') bracketed = true;
    if (character === ']') bracketed = false;
    if (character === ':' && !bracketed) {
      parts.push(current);
      current = '';
      continue;
    }
    current += character;
  }
  parts.push(current);
  return parts.map((part) => part.trim());
}

function stripBrackets(value) {
  const text = String(value ?? '').trim();
  return text.startsWith('[') && text.endsWith(']') ? text.slice(1, -1) : text;
}

function formatTargetHost(host) {
  const clean = sanitizeSingleLine(host);
  if (clean.includes(':') && !clean.startsWith('[')) return `[${clean}]`;
  return clean;
}

function formatListenSpec(bind, port) {
  const cleanBind = sanitizeSingleLine(bind);
  const cleanPort = sanitizeSingleLine(port);
  return cleanBind ? `${formatTargetHost(cleanBind)}:${cleanPort}` : cleanPort;
}

function formatTargetSpec(host, port) {
  return `${formatTargetHost(host)}:${sanitizeSingleLine(port)}`;
}

/** Parse the first argument of the modern two-argument forwarding syntax. */
export function parseListenSpec(value) {
  const clean = sanitizeSingleLine(value);
  const parts = splitSpec(clean);
  if (parts.length === 1) {
    const portError = validatePort(parts[0], { allowEmpty: false, label: 'Listen port' });
    return portError ? { ok: false, error: portError } : { ok: true, bind: '', port: parts[0] };
  }
  if (parts.length === 2) {
    const bindError = validateBind(parts[0]);
    if (bindError) return { ok: false, error: `Bind address: ${bindError}` };
    const portError = validatePort(parts[1], { allowEmpty: false, label: 'Listen port' });
    if (portError) return { ok: false, error: portError };
    return { ok: true, bind: parts[0], port: parts[1] };
  }
  if (clean.includes('/')) return { ok: false, error: 'Unix-socket forwarding is preserved raw and is not edited by the structured form.' };
  return { ok: false, error: 'Listen specification must be [bind_address:]port.' };
}

/** Parse the second argument of the modern two-argument forwarding syntax. */
export function parseTargetSpec(value) {
  const clean = sanitizeSingleLine(value);
  const parts = splitSpec(clean);
  if (parts.length !== 2) {
    if (clean.includes('/')) return { ok: false, error: 'Unix-socket forwarding is preserved raw and is not edited by the structured form.' };
    return { ok: false, error: 'Target specification must be host:hostport.' };
  }
  const targetError = validateHostname(stripBrackets(parts[0]), { allowEmpty: false });
  if (targetError) return { ok: false, error: `Target host: ${targetError}` };
  const portError = validatePort(parts[1], { allowEmpty: false, label: 'Target port' });
  if (portError) return { ok: false, error: portError };
  return { ok: true, host: stripBrackets(parts[0]), port: parts[1] };
}

function validateBind(value) {
  const bind = String(value ?? '').trim();
  if (!bind) return null;
  if (containsControlCharacters(bind)) return 'The bind address contains a control character.';
  if (bind === '*') return null;
  return validateHostname(stripBrackets(bind), { allowEmpty: true });
}

/**
 * Parse one forwarding specification.
 * @param {string} spec
 * @param {'local'|'remote'|'dynamic'} type
 */
export function parseForwardSpec(spec, type = 'local') {
  const clean = sanitizeSingleLine(spec);
  if (!clean) return { ok: false, error: 'The forwarding rule is empty.' };
  if (containsControlCharacters(spec)) return { ok: false, error: 'The forwarding rule contains a control character.' };
  if (/\s/.test(clean)) return { ok: false, error: 'Forwarding rules cannot contain spaces.' };

  const parts = splitSpec(clean);
  if (type === 'dynamic') {
    if (parts.length === 1) {
      const portError = validatePort(parts[0], { allowEmpty: false, label: 'SOCKS port' });
      if (portError) return { ok: false, error: portError };
      return { ok: true, value: { type, bind: '', port: parts[0], targetHost: '', targetPort: '' } };
    }
    if (parts.length === 2) {
      const bindError = validateBind(parts[0]);
      if (bindError) return { ok: false, error: `Bind address: ${bindError}` };
      const portError = validatePort(parts[1], { allowEmpty: false, label: 'SOCKS port' });
      if (portError) return { ok: false, error: portError };
      return { ok: true, value: { type, bind: parts[0], port: parts[1], targetHost: '', targetPort: '' } };
    }
    return { ok: false, error: 'DynamicForward syntax is [bind_address:]port.' };
  }

  // Modern RemoteForward may omit the target. In that mode ssh acts as a
  // remote SOCKS proxy; the listener specification is the whole value.
  if (type === 'remote' && (parts.length === 1 || parts.length === 2)) {
    const listen = parseListenSpec(clean);
    if (!listen.ok) return { ok: false, error: listen.error };
    return {
      ok: true,
      value: { type, bind: listen.bind, port: listen.port, targetHost: '', targetPort: '', socks: true },
    };
  }

  let bind = '';
  let port = '';
  let targetHost = '';
  let targetPort = '';
  if (parts.length === 3) {
    [port, targetHost, targetPort] = parts;
  } else if (parts.length === 4) {
    [bind, port, targetHost, targetPort] = parts;
  } else {
    return {
      ok: false,
      error: `${type === 'remote' ? 'RemoteForward' : 'LocalForward'} syntax is [bind_address:]port:host:hostport. Enclose IPv6 addresses in [brackets].`,
    };
  }

  const bindError = validateBind(bind);
  if (bindError) return { ok: false, error: `Bind address: ${bindError}` };
  const localPortError = validatePort(port, { allowEmpty: false, label: 'Listen port' });
  if (localPortError) return { ok: false, error: localPortError };
  const targetError = validateHostname(stripBrackets(targetHost), { allowEmpty: false });
  if (targetError) return { ok: false, error: `Target host: ${targetError}` };
  const targetPortError = validatePort(targetPort, { allowEmpty: false, label: 'Target port' });
  if (targetPortError) return { ok: false, error: targetPortError };

  return { ok: true, value: { type, bind, port, targetHost: stripBrackets(targetHost), targetPort } };
}

/**
 * Normalise a `LocalForward`/`RemoteForward` value as written in ssh_config.
 * OpenSSH's documented form is two arguments: listen and target. Older
 * configs also used one colon-joined argument; accept both and store the
 * canonical single-token TCP form that the rest of the app understands.
 */
export function parseForwardConfigValue(value, type = 'local') {
  const clean = sanitizeSingleLine(value);
  if (!clean) return [];
  const tokens = tokenize(clean);
  if (type === 'dynamic' || tokens.length === 1) return [clean];
  if (tokens.length === 2) {
    const listen = parseListenSpec(tokens[0]);
    const target = parseTargetSpec(tokens[1]);
    if (listen.ok && target.ok) {
      return [buildForwardSpec({
        type,
        bind: listen.bind,
        port: listen.port,
        targetHost: target.host,
        targetPort: target.port,
      })];
    }
  }
  if (type === 'remote' && tokens.length >= 1) {
    // Preserve an unparsed Unix-socket or advanced form rather than dropping it.
    return [clean];
  }
  return [clean];
}

/**
 * Render a stored single-token TCP forward into the documented two-argument
 * ssh_config form. Raw two-token or Unix values are preserved.
 */
export function renderForwardConfigValue(spec, type = 'local') {
  const clean = sanitizeSingleLine(spec);
  if (!clean) return null;
  if (/\s/.test(clean)) return clean;
  if (type === 'dynamic') return clean;
  if (clean.startsWith('/')) {
    // Legacy one-token Unix-socket form: local_socket:remote_socket or
    // local_socket:host:hostport. The modern form needs two arguments.
    const parts = splitSpec(clean);
    if (parts.length >= 2) return `${parts[0]} ${parts.slice(1).join(':')}`;
    return clean;
  }
  const parsed = parseForwardSpec(clean, type);
  if (!parsed.ok) return clean;
  if (parsed.value.socks) return clean;
  const listen = formatListenSpec(parsed.value.bind, parsed.value.port);
  const target = formatTargetSpec(parsed.value.targetHost, parsed.value.targetPort);
  return `${listen} ${target}`;
}

/** Build a canonical forwarding spec, used by the connection builder. */
export function buildForwardSpec({ type = 'local', bind = '', port = '', targetHost = '', targetPort = '' }) {
  const safeBind = sanitizeSingleLine(bind);
  const safePort = sanitizeSingleLine(port);
  const safeTarget = formatTargetHost(targetHost);
  const safeTargetPort = sanitizeSingleLine(targetPort);
  const prefix = safeBind ? `${formatTargetHost(safeBind)}:` : '';
  if (type === 'dynamic') return `${prefix}${safePort}`;
  return `${prefix}${safePort}:${safeTarget}:${safeTargetPort}`;
}

export function forwardKindLabel(type) {
  if (type === 'remote') return 'Remote (-R)';
  if (type === 'dynamic') return 'Dynamic SOCKS (-D)';
  return 'Local (-L)';
}
