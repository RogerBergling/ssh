/**
 * OpenSSH client-config parser.
 *
 * This is intentionally a structural editor, not an ssh implementation. It
 * understands global directives, Host blocks and Match blocks, keeps unknown
 * directives as editable extras, and preserves Match blocks as raw text so
 * importing a sophisticated config never silently drops it.
 */

import {
  HOST_OPTION_ORDER,
} from './catalog.js';
import { parseForwardConfigValue } from './forwards.js';
import { tokenize } from './tokenizer.js';

const MAX_CONFIG_BYTES = 512 * 1024;

const FIELD_INFO = new Map();
for (const [property, keyword, kind] of HOST_OPTION_ORDER) {
  FIELD_INFO.set(keyword.toLowerCase(), { property, keyword, kind });
}
// Multiple known_hosts files are a list in OpenSSH; preserve the raw remainder.
FIELD_INFO.set('userknownhostsfile', { property: 'userKnownHostsFile', keyword: 'UserKnownHostsFile', kind: 'raw' });

export const HOST_DEFAULTS = Object.freeze({
  aliases: '',
  hostname: '',
  user: '',
  port: '',
  identities: Object.freeze([]),
  proxyJump: '',
  proxyCommand: '',
  forwardAgent: '',
  identitiesOnly: '',
  addKeysToAgent: '',
  pubkeyAuthentication: '',
  passwordAuthentication: '',
  preferredAuthentications: '',
  serverAliveInterval: '',
  serverAliveCountMax: '',
  connectTimeout: '',
  connectionAttempts: '',
  tcpKeepAlive: '',
  compression: '',
  exitOnForwardFailure: '',
  requestTTY: '',
  remoteCommand: '',
  localForwards: Object.freeze([]),
  remoteForwards: Object.freeze([]),
  dynamicForwards: Object.freeze([]),
  forwardX11: '',
  forwardX11Trusted: '',
  strictHostKeyChecking: '',
  userKnownHostsFile: '',
  controlMaster: '',
  controlPath: '',
  controlPersist: '',
});

let sequence = 0;

export function newId(prefix = 'id') {
  sequence += 1;
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${sequence.toString(36)}`;
}

export function createEmptyHost(aliases = '') {
  return {
    ...HOST_DEFAULTS,
    id: newId('host'),
    aliases,
    comments: [],
    identities: [],
    localForwards: [],
    remoteForwards: [],
    dynamicForwards: [],
    extraOptions: [],
  };
}

export function cloneHost(host) {
  return {
    ...host,
    id: newId('host'),
    identities: [...(host.identities || [])],
    localForwards: [...(host.localForwards || [])],
    remoteForwards: [...(host.remoteForwards || [])],
    dynamicForwards: [...(host.dynamicForwards || [])],
    comments: [...(host.comments || [])],
    extraOptions: (host.extraOptions || []).map((option) => ({ ...option, id: newId('opt') })),
  };
}

export function hostLabel(host) {
  const first = tokenize(host?.aliases || '')[0];
  return first || '(unnamed host)';
}

export function createEmptyDocument() {
  return {
    global: { comments: [], options: [] },
    hosts: [],
    matchBlocks: [],
    warnings: [],
  };
}

function commentText(line) {
  return line.trim().replace(/^#+\s?/, '');
}

function parseSimple(value) {
  const tokens = tokenize(value);
  if (tokens.length === 0) return '';
  if (tokens.length === 1) return tokens[0];
  return tokens.join(' ');
}

function splitDirective(line) {
  const trimmed = line.trim();
  // OpenSSH also accepts `Keyword=value` and `Keyword = value`.
  const equals = /^([A-Za-z][A-Za-z0-9]*)\s*=\s*(.*)$/.exec(trimmed);
  if (equals) return { keyword: equals[1], value: equals[2].trim() };
  const match = /^(\S+)(?:\s+(.*))?$/.exec(trimmed);
  if (!match) return null;
  return { keyword: match[1], value: (match[2] || '').trim() };
}

function addScalar(host, field, value, keyword, line, warnings) {
  if (host[field] !== '' && host[field] !== undefined) {
    warnings.push({
      line,
      severity: 'warning',
      message: `${keyword} appears more than once in this Host block. OpenSSH uses the first value; the editor keeps it and ignores the later one.`,
    });
    return;
  }
  host[field] = value;
}

function addParsedOption(host, info, value, line, warnings) {
  if (info.kind === 'list') {
    const items = tokenize(value);
    if (items.length === 0) return;
    host[info.property] = [...(host[info.property] || []), ...items];
    return;
  }
  if (info.kind === 'forward') {
    const type = info.property === 'localForwards' ? 'local' : info.property === 'remoteForwards' ? 'remote' : 'dynamic';
    const items = parseForwardConfigValue(value, type);
    if (items.length === 0) return;
    host[info.property] = [...(host[info.property] || []), ...items];
    return;
  }
  if (info.kind === 'raw') {
    if (host[info.property] !== '') {
      warnings.push({
        line,
        severity: 'warning',
        message: `${info.keyword} appears more than once in this Host block. OpenSSH uses the first value.`,
      });
      return;
    }
    host[info.property] = value.trim();
    return;
  }
  addScalar(host, info.property, parseSimple(value), info.keyword, line, warnings);
}

/** Parse an ssh_config document into the editor model. */
export function parseSshConfig(input) {
  const text = String(input ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (new TextEncoder().encode(text).length > MAX_CONFIG_BYTES) {
    throw new Error(`The configuration is larger than ${Math.round(MAX_CONFIG_BYTES / 1024)} KB.`);
  }

  const doc = createEmptyDocument();
  const warnings = doc.warnings;
  let current = null;
  let currentMatch = null;
  let pendingComments = [];
  let sawAnything = false;
  let sectionOrder = 0;

  const lines = text.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const lineNumber = index + 1;
    const rawLine = lines[index];
    const trimmed = rawLine.trim();

    if (!trimmed) continue;
    if (trimmed.startsWith('#')) {
      if (currentMatch) currentMatch.rawLines.push(rawLine.trimEnd());
      else pendingComments.push(commentText(trimmed));
      continue;
    }

    const directive = splitDirective(trimmed);
    if (!directive) {
      warnings.push({ line: lineNumber, severity: 'warning', message: 'This line could not be parsed and was ignored.' });
      continue;
    }

    const lower = directive.keyword.toLowerCase();
    sawAnything = true;

    if (lower === 'host' || lower === 'match') {
      if (lower === 'host') {
        const patterns = tokenize(directive.value);
        if (patterns.length === 0) {
          warnings.push({ line: lineNumber, severity: 'error', message: 'Host has no patterns; OpenSSH will reject this line.' });
        }
        currentMatch = null;
        current = createEmptyHost(patterns.join(' '));
        current.comments = pendingComments;
        current.order = sectionOrder;
        sectionOrder += 1;
        current._line = lineNumber;
        doc.hosts.push(current);
      } else {
        if (!directive.value) {
          warnings.push({ line: lineNumber, severity: 'error', message: 'Match has no condition; OpenSSH will reject this line.' });
        }
        current = null;
        currentMatch = {
          id: newId('match'),
          order: sectionOrder,
          header: `Match ${directive.value}`.trim(),
          comments: pendingComments,
          rawLines: [`Match ${directive.value}`.trim()],
        };
        sectionOrder += 1;
        doc.matchBlocks.push(currentMatch);
      }
      pendingComments = [];
      continue;
    }

    if (currentMatch) {
      currentMatch.rawLines.push(rawLine.replace(/\s+$/, ''));
      continue;
    }

    if (!current) {
      if (pendingComments.length > 0) {
        doc.global.comments.push(...pendingComments);
        pendingComments = [];
      }
      const globalInfo = FIELD_INFO.get(lower);
      if (globalInfo?.kind === 'list') {
        for (const item of tokenize(directive.value)) {
          doc.global.options.push({ keyword: globalInfo.keyword, value: item });
        }
      } else if (globalInfo?.kind === 'forward') {
        const type = globalInfo.property === 'localForwards' ? 'local' : globalInfo.property === 'remoteForwards' ? 'remote' : 'dynamic';
        for (const item of parseForwardConfigValue(directive.value, type)) {
          doc.global.options.push({ keyword: globalInfo.keyword, value: item });
        }
      } else if (globalInfo?.kind === 'raw') {
        doc.global.options.push({ keyword: globalInfo.keyword, value: directive.value.trim() });
      } else if (globalInfo) {
        const existing = doc.global.options.find(
          (option) => option.keyword.toLowerCase() === lower,
        );
        if (existing) {
          warnings.push({
            line: lineNumber,
            severity: 'warning',
            message: `Global ${directive.keyword} appears more than once. OpenSSH uses the first value.`,
          });
        } else {
          doc.global.options.push({ keyword: globalInfo.keyword, value: parseSimple(directive.value) });
        }
      } else {
        const existing = doc.global.options.find(
          (option) => option.keyword.toLowerCase() === lower && lower !== 'include',
        );
        if (existing) {
          warnings.push({
            line: lineNumber,
            severity: 'warning',
            message: `Global ${directive.keyword} appears more than once. OpenSSH uses the first value.`,
          });
        } else {
          doc.global.options.push({ keyword: directive.keyword, value: directive.value });
        }
      }
      if (lower === 'include') {
        warnings.push({
          line: lineNumber,
          severity: 'info',
          message: 'Include loads another file that this editor cannot inspect. The Include line is preserved, but included hosts are not shown.',
        });
      }
      continue;
    }

    if (pendingComments.length > 0) {
      current.comments.push(...pendingComments);
      pendingComments = [];
    }

    const info = FIELD_INFO.get(lower);
    if (info) {
      addParsedOption(current, info, directive.value, lineNumber, warnings);
    } else {
      current.extraOptions.push({
        id: newId('opt'),
        keyword: directive.keyword,
        value: directive.value,
      });
    }
  }

  if (pendingComments.length > 0) {
    doc.global.comments.push(...pendingComments);
  }

  if (!sawAnything && text.trim()) {
    warnings.push({ line: 1, severity: 'warning', message: 'No directives were recognised.' });
  }

  if (containsPrivateKeyMaterial(text)) {
    warnings.push({
      line: 1,
      severity: 'error',
      message: 'Private key material was found in this text. ssh_config must contain key file paths, never private key contents. Remove it and treat the key as exposed.',
    });
  }

  // Internal line marker is useful while editing but must not leak into output.
  for (const host of doc.hosts) delete host._line;

  return doc;
}

export function containsPrivateKeyMaterial(text) {
  return /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/.test(String(text ?? ''));
}

export const CONFIG_SIZE_LIMIT = MAX_CONFIG_BYTES;
