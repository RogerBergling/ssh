/**
 * Deterministic ssh_config renderer.
 *
 * Values are always reduced to a single line before they are written. This is
 * defence in depth: validation reports hostile input, but rendering can never
 * turn a value into a new directive.
 */

import { HOST_OPTION_ORDER } from './catalog.js';
import { renderForwardConfigValue } from './forwards.js';
import {
  formatComment,
  formatConfigValue,
  isSafeKeyword,
  sanitizeSingleLine,
} from './tokenizer.js';

function renderComments(comments, indent = '') {
  return (comments || [])
    .map((comment) => `${indent}# ${formatComment(comment)}`.trimEnd())
    .filter((line) => line !== '#')
    .join('\n');
}

function renderOption(keyword, value, kind) {
  const cleanKeyword = isSafeKeyword(keyword) ? keyword : null;
  if (!cleanKeyword) return null;
  if (kind === 'raw') {
    const clean = sanitizeSingleLine(value);
    return clean ? `    ${cleanKeyword} ${clean}` : null;
  }
  const clean = sanitizeSingleLine(value);
  if (!clean) return null;
  return `    ${cleanKeyword} ${formatConfigValue(clean)}`;
}

export function hostToConfigLines(host) {
  const lines = [];
  const comments = renderComments(host.comments);
  if (comments) lines.push(comments);
  const aliases = sanitizeSingleLine(host.aliases);
  lines.push(`Host ${aliases}`.trimEnd());

  for (const [property, keyword, kind] of HOST_OPTION_ORDER) {
    const effectiveKind = property === 'userKnownHostsFile' ? 'raw' : kind;
    if (kind === 'forward') {
      const type = property === 'localForwards' ? 'local' : property === 'remoteForwards' ? 'remote' : 'dynamic';
      for (const item of host[property] || []) {
        const rendered = renderForwardConfigValue(item, type);
        if (rendered) lines.push(`    ${keyword} ${rendered}`);
      }
    } else if (kind === 'list') {
      for (const item of host[property] || []) {
        const line = renderOption(keyword, item, 'value');
        if (line) lines.push(line);
      }
    } else {
      const line = renderOption(keyword, host[property], effectiveKind);
      if (line) lines.push(line);
    }
  }

  for (const option of host.extraOptions || []) {
    const line = renderOption(option.keyword, option.value, 'raw');
    if (line) lines.push(line);
  }
  return lines;
}

export function renderHostBlock(host) {
  return `${hostToConfigLines(host).join('\n')}\n`;
}

const GLOBAL_FIELD_INFO = new Map(
  HOST_OPTION_ORDER.map(([property, keyword, kind]) => [keyword.toLowerCase(), { property, keyword, kind }]),
);

function renderGlobal(global) {
  const lines = [];
  const comments = renderComments(global.comments);
  if (comments) lines.push(comments);
  for (const option of global.options || []) {
    const keyword = sanitizeSingleLine(option.keyword);
    if (!isSafeKeyword(keyword)) continue;
    const value = sanitizeSingleLine(option.value);
    if (!value) {
      lines.push(keyword);
      continue;
    }
    const info = GLOBAL_FIELD_INFO.get(keyword.toLowerCase());
    if (info?.kind === 'forward') {
      const type = info.property === 'localForwards' ? 'local' : info.property === 'remoteForwards' ? 'remote' : 'dynamic';
      const rendered = renderForwardConfigValue(value, type);
      if (rendered) lines.push(`${keyword} ${rendered}`);
    } else if (info?.kind === 'raw') {
      lines.push(`${keyword} ${value}`);
    } else if (info) {
      lines.push(`${keyword} ${formatConfigValue(value)}`);
    } else {
      lines.push(`${keyword} ${value}`);
    }
  }
  return lines;
}

export function renderConfig(doc) {
  const sections = [];
  const globalLines = renderGlobal(doc?.global || {});
  if (globalLines.length > 0) sections.push(globalLines.join('\n'));

  // Host and Match blocks are order-sensitive in OpenSSH: the first obtained
  // value wins. Preserve the original section order instead of grouping them.
  const blocks = [
    ...(doc?.hosts || []).map((host, index) => ({
      kind: 'host',
      order: Number.isFinite(Number(host.order)) ? Number(host.order) : index,
      index,
      host,
    })),
    ...(doc?.matchBlocks || []).map((block, index) => ({
      kind: 'match',
      order: Number.isFinite(Number(block.order)) ? Number(block.order) : 10000 + index,
      index,
      block,
    })),
  ].sort((a, b) => (a.order - b.order) || (a.index - b.index));

  for (const entry of blocks) {
    if (entry.kind === 'host') {
      const lines = hostToConfigLines(entry.host).join('\n');
      if (lines) sections.push(lines);
      continue;
    }
    const lines = [];
    const comments = renderComments(entry.block.comments);
    if (comments) lines.push(comments);
    for (const rawLine of entry.block.rawLines || []) {
      const clean = sanitizeSingleLine(rawLine);
      if (clean) lines.push(clean);
    }
    if (lines.length > 0) sections.push(lines.join('\n'));
  }

  const body = sections.filter(Boolean).join('\n\n');
  return body ? `${body}\n` : '';
}

export function countDirectives(doc) {
  let count = (doc?.global?.options || []).length;
  for (const host of doc?.hosts || []) {
    count += hostToConfigLines(host).length - 1;
  }
  for (const block of doc?.matchBlocks || []) {
    count += Math.max(0, (block.rawLines || []).length - 1);
  }
  return count;
}
