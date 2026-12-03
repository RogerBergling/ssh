/**
 * Bulk changes across every Host block or the global defaults.
 *
 * The function is pure: it clones the document, validates the request, applies
 * the change and returns the new document plus a preview of what changed.
 */

import { HOST_FIELDS, HOST_OPTION_ORDER } from './catalog.js';
import {
  parseForwardConfigValue,
  parseForwardSpec,
} from './forwards.js';
import {
  validateExtraKeyword,
  validateHostname,
  validateIdentityPath,
  validatePort,
  validatePreferredAuthentications,
  validateProxyJump,
  validateUser,
} from './names.js';
import { containsControlCharacters, sanitizeSingleLine } from './tokenizer.js';
import { hostLabel, newId } from './parser.js';

const FIELD_BY_PROPERTY = new Map(
  HOST_OPTION_ORDER.map(([property, keyword, kind]) => [property, { property, keyword, kind }]),
);
const KNOWN_KEYWORDS = new Map(
  HOST_OPTION_ORDER.map(([property, keyword, kind]) => [keyword.toLowerCase(), { property, keyword, kind }]),
);
const FORWARD_TYPES = {
  localForwards: 'local',
  remoteForwards: 'remote',
  dynamicForwards: 'dynamic',
};
const WARN_GLOBAL_OVERRIDE = [
  'Global scalar values are read before Host blocks. They can override an existing host-specific value under OpenSSH’s first-match-wins rule.',
];
const WARN_ALL_HOSTS = [
  'This will write the same value into every Host block. For HostName, User or Port, that is usually not what you want.',
];

function clone(value) {
  return typeof structuredClone === 'function'
    ? structuredClone(value)
    : JSON.parse(JSON.stringify(value));
}

function sanitizedValue(value, label) {
  const text = String(value ?? '').trim();
  if (!text) return { error: `${label} is empty.` };
  if (containsControlCharacters(text)) return { error: `${label} contains a newline or control character.` };
  return { value: sanitizeSingleLine(text) };
}

function fieldDefinition(request) {
  if (request.field === '__custom') {
    const keyword = sanitizeSingleLine(request.keyword);
    if (!keyword) return { error: 'Custom option name is empty.' };
    const keywordError = validateExtraKeyword(keyword);
    if (keywordError) return { error: keywordError };
    if (KNOWN_KEYWORDS.has(keyword.toLowerCase())) {
      return { error: `${keyword} is a curated option. Select it from the list instead of using a custom directive.` };
    }
    return { custom: true, keyword, kind: 'custom', type: 'custom', label: keyword };
  }
  const info = FIELD_BY_PROPERTY.get(request.field);
  const field = HOST_FIELDS[request.field];
  if (!info || !field || request.field === 'aliases' || request.field === 'comments') {
    return { error: 'Choose a supported option.' };
  }
  return {
    custom: false,
    property: info.property,
    keyword: info.keyword,
    kind: info.kind,
    type: field.type,
    label: field.label,
    field,
  };
}

function normalizeListValues(request, info) {
  const raw = Array.isArray(request.values)
    ? request.values
    : String(request.values ?? '').split('\n');
  const values = [];
  for (const item of raw) {
    const clean = String(item ?? '').trim();
    if (!clean) continue;
    if (containsControlCharacters(clean)) return { error: 'A bulk value contains a newline or control character.' };
    if (info.property === 'identities') {
      const error = validateIdentityPath(clean);
      if (error) return { error };
      values.push(sanitizeSingleLine(clean));
      continue;
    }
    const type = FORWARD_TYPES[info.property];
    const parsed = parseForwardConfigValue(clean, type);
    const canonical = parsed[0];
    if (!canonical) return { error: `Could not parse forward “${clean}”.` };
    if (!canonical.includes('/') && !canonical.includes(' ')) {
      const forwardError = parseForwardSpec(canonical, type);
      if (!forwardError.ok) return { error: forwardError.error };
    }
    values.push(canonical);
  }
  return { values };
}

function scalarError(info, value) {
  if (!value) return null;
  switch (info.property) {
    case 'hostname': return validateHostname(value, { allowEmpty: false });
    case 'user': return validateUser(value, { allowEmpty: false });
    case 'port': return validatePort(value, { allowEmpty: false });
    case 'proxyJump': return validateProxyJump(value);
    case 'preferredAuthentications': return validatePreferredAuthentications(value);
    default: return null;
  }
}

function applyHost(host, info, operation, values, scalar) {
  const before = JSON.stringify(host);
  if (info.custom) {
    const lower = info.keyword.toLowerCase();
    host.extraOptions = (host.extraOptions || []).filter((option) => String(option.keyword).toLowerCase() !== lower);
    if (operation === 'set' && scalar) {
      host.extraOptions.push({ id: newId('bulk'), keyword: info.keyword, value: scalar });
    }
    return before !== JSON.stringify(host);
  }
  if (info.property === 'identities' || FORWARD_TYPES[info.property]) {
    const current = host[info.property] || [];
    if (operation === 'clear') {
      host[info.property] = [];
    } else if (operation === 'replace') {
      host[info.property] = [...new Set(values)];
    } else if (operation === 'add') {
      host[info.property] = [...new Set([...current, ...values])];
    } else if (operation === 'remove') {
      const remove = new Set(values);
      host[info.property] = current.filter((value) => !remove.has(value));
    }
    return before !== JSON.stringify(host);
  }
  host[info.property] = operation === 'clear' ? '' : scalar;
  return before !== JSON.stringify(host);
}

function removeGlobalKeyword(options, keyword) {
  return options.filter((option) => option.keyword.toLowerCase() !== keyword.toLowerCase());
}

function applyGlobal(global, info, operation, values, scalar) {
  const before = JSON.stringify(global);
  const options = global.options || [];
  const keyword = info.keyword;
  if (info.custom || !(info.property === 'identities' || FORWARD_TYPES[info.property])) {
    global.options = removeGlobalKeyword(options, keyword);
    if (operation === 'set' && scalar) {
      global.options.push({ keyword, value: scalar });
    }
    return before !== JSON.stringify(global);
  }

  if (operation === 'clear') {
    global.options = removeGlobalKeyword(options, keyword);
    return before !== JSON.stringify(global);
  }
  if (operation === 'replace') {
    global.options = [
      ...removeGlobalKeyword(options, keyword),
      ...values.map((value) => ({ keyword, value })),
    ];
    return before !== JSON.stringify(global);
  }
  if (operation === 'add') {
    const existing = new Set(
      options
        .filter((option) => option.keyword.toLowerCase() === keyword.toLowerCase())
        .map((option) => option.value),
    );
    for (const value of values) {
      if (!existing.has(value)) {
        options.push({ keyword, value });
        existing.add(value);
      }
    }
    global.options = options;
    return before !== JSON.stringify(global);
  }
  if (operation === 'remove') {
    const remove = new Set(values);
    global.options = options.filter(
      (option) => option.keyword.toLowerCase() !== keyword.toLowerCase() || !remove.has(option.value),
    );
    return before !== JSON.stringify(global);
  }
  return false;
}

export function applyBulkEdit(doc, request) {
  const errors = [];
  const warnings = [];
  const target = request.target === 'global' ? 'global' : 'hosts';
  const info = fieldDefinition(request);
  if (info.error) return { ok: false, errors: [info.error], warnings: [], doc: null, changedCount: 0, affectedHosts: [], globalChanged: false };

  const isList = !info.custom && (info.property === 'identities' || Boolean(FORWARD_TYPES[info.property]));
  const allowed = isList
    ? ['add', 'remove', 'replace', 'clear']
    : info.custom
      ? ['set', 'remove']
      : ['set', 'clear'];
  const operation = String(request.operation || (isList ? 'add' : 'set'));
  if (!allowed.includes(operation)) return { ok: false, errors: [`Operation “${operation}” is not valid for this option.`], warnings: [], doc: null, changedCount: 0, affectedHosts: [], globalChanged: false };

  let values = [];
  let scalar = '';
  if (isList) {
    if (operation !== 'clear') {
      const normalized = normalizeListValues(request, info);
      if (normalized.error) return { ok: false, errors: [normalized.error], warnings: [], doc: null, changedCount: 0, affectedHosts: [], globalChanged: false };
      values = normalized.values;
      if (values.length === 0) return { ok: false, errors: ['Add at least one value.'], warnings: [], doc: null, changedCount: 0, affectedHosts: [], globalChanged: false };
    }
  } else if (['set'].includes(operation)) {
    const cleaned = sanitizedValue(request.value, info.label || info.keyword);
    if (cleaned.error) return { ok: false, errors: [cleaned.error], warnings: [], doc: null, changedCount: 0, affectedHosts: [], globalChanged: false };
    scalar = cleaned.value;
    if (!info.custom) {
      const error = scalarError(info, scalar);
      if (error) return { ok: false, errors: [error], warnings: [], doc: null, changedCount: 0, affectedHosts: [], globalChanged: false };
    }
  }

  if (target === 'hosts' && doc.hosts.length === 0) {
    return { ok: false, errors: ['There are no Host blocks to update.'], warnings: [], doc: null, changedCount: 0, affectedHosts: [], globalChanged: false };
  }
  if (target === 'global' && operation === 'set' && !isList) {
    warnings.push(...WARN_GLOBAL_OVERRIDE);
  }
  if (target === 'hosts' && ['hostname', 'user', 'port'].includes(info.property)) {
    warnings.push(...WARN_ALL_HOSTS);
  }

  const next = clone(doc);
  const affectedHosts = [];
  let globalChanged = false;
  if (target === 'global') {
    globalChanged = applyGlobal(next.global, info, operation, values, scalar);
  } else {
    for (const host of next.hosts) {
      if (applyHost(host, info, operation, values, scalar)) affectedHosts.push(hostLabel(host));
    }
  }

  const changedCount = target === 'global' ? (globalChanged ? 1 : 0) : affectedHosts.length;
  return {
    ok: true,
    doc: next,
    changedCount,
    affectedHosts,
    globalChanged,
    errors,
    warnings,
  };
}

export function bulkFieldGroups() {
  return [
    {
      id: 'identity',
      label: 'Identity and connection',
      fields: ['hostname', 'user', 'port', 'identities', 'identitiesOnly', 'addKeysToAgent', 'pubkeyAuthentication', 'passwordAuthentication', 'preferredAuthentications'],
    },
    {
      id: 'routing',
      label: 'Routing and transport',
      fields: ['proxyJump', 'proxyCommand'],
    },
    {
      id: 'reliability',
      label: 'Keepalive and reliability',
      fields: ['serverAliveInterval', 'serverAliveCountMax', 'connectTimeout', 'connectionAttempts', 'tcpKeepAlive', 'compression', 'exitOnForwardFailure'],
    },
    {
      id: 'forwarding',
      label: 'Forwarding and agent',
      fields: ['forwardAgent', 'localForwards', 'remoteForwards', 'dynamicForwards', 'forwardX11', 'forwardX11Trusted'],
    },
    {
      id: 'verification',
      label: 'Host verification',
      fields: ['strictHostKeyChecking', 'userKnownHostsFile'],
    },
    {
      id: 'session',
      label: 'Session and sharing',
      fields: ['requestTTY', 'remoteCommand', 'controlMaster', 'controlPath', 'controlPersist'],
    },
  ];
}
